# Issue draft: v2: onboard offchain attestations

> Draft only, not posted. One epic for `DecentralizedGeo/geo-index` plus seven sub-issues, and one issue to be filed in `location-protocol-dart` (section "Upstream issue"). Labels on posting: `enhancement`, `needs-triage`. Research: `docs/research/issue-38/offchain-onboarding/report.md` (round 2).

---

## Epic: v2: onboard offchain attestations

Refs #38 (item 4: "Develop a spec enabling users the ability to onboard Offchain attestations so they can be queryable").

### Problem and motivation

geo-index indexes the offchain attestations that EAS Scan happens to hold (`type = offchain`, `source = eas_scan`, 26 records today), but never verifies their signatures (`signature_status = not_verified` on all of them). An attester whose offchain attestations are not on EAS Scan has no way to get them indexed. The v2 intake routes are already designed (design §9.1 and §9.3) but not built.

Research found a flaw that has to be fixed first. EAS computes an offchain UID with the attester slot set to the zero address (eas-sdk `getOffchainUID`; `location-protocol-dart` `computeOffchainUID`, `offchain_signer.dart:469-470`). So anyone who has seen a package can sign the same message with their own key and get a valid package with the same UID on the same chain. Records are keyed by `(chain_id, uid)` and sync stores with `ON CONFLICT DO NOTHING` (`src/sync.ts:186`). Whichever copy arrives first therefore wins, and an anonymous submitter could make the index silently drop a genuine attestation, which breaks ADR 0003.

### Users and use cases

- **An attester or app that signs offchain** (ProofMode, geo-notary users, Astral SDK users, browser dapps): posts a signed package and gets a queryable, verified record back.
- **A third party holding someone else's package**: may submit it. The signature is the identity; the index tracks nothing about who submits.
- **A schema author** whose schema is not registered onchain on the attestation's chain: registers it with the index first.
- **A consumer of the read API** (GIS tools, the dashboard ETL): finds submitted records in the same collections, tells them apart by `source`, and trusts `signature_status = verified`.

Expected volume is low, one package per request (decided by the human).

### Goals

1. Anyone can submit one EAS offchain signed package (offchain version 1 or 2) over HTTP, from a server or a browser. It is verified in the engine and stored as a record in the same collections as every other record.
2. Every stored offchain record gets a `signature_status` of `verified` or `failed`, including the 26 found on EAS Scan.
3. Two signers of the same message are two records. Neither can displace the other.
4. Schemas can be registered with the index (`POST /v1/schema/register`).
5. Public write routes cannot be used to exhaust the engine or to amplify load onto EAS Scan.

### Non-goals

- Batch submit, pulling packages from a URL or IPFS, accepting EAS Scan share URLs.
- Offchain revocations that EAS Scan does not report, onchain timestamps, and expiry handling. A submitted record may show as live after its signer revoked it onchain.
- Publishing to IPFS, holding keys, signing.
- An RPC log source (a separate research issue).
- The shared rate-limit plugin, trusted-proxy setup and the CORS hook (owned by the API/OpenAPI epic).
- EIP-1271 (smart-contract wallet) signers: the EAS package format cannot carry them.

### Proposed solution (high level)

- **Engine:** a new `verify-offchain` command, built on a keyless verifier added upstream to `location_protocol` (ADR 0001: one definition, kept beside the library). Node sends the supported chains' `{chainId: easAddress}` map; the engine stays stateless.
- **Key:** records are keyed by `(chain_id, uid, attester)`. An offchain record whose signature verifies is keyed by the address recovered from it; one that fails keeps EAS Scan's `attester` field (a failed recovery yields a meaningless address). Offchain feature ids become `{chainId}:{uid}:{attester}`; onchain ids are unchanged.
- **Intake:** `POST /v1/attestation/check` (a dry run that stores nothing, schemas included) and `POST /v1/attestation/submit`. The body is the bare signed package. Steps: verify, find the schema (database, then EAS Scan on the domain's chain only), classify, process, store through an ingestion path shared with sync (`prepare` then `store`, extracted from `sync.ts`).
- **Refusals (ADR 0012):** a submission is refused, never stored, when its signature fails or its schema is unknown or not indexable. Records found on EAS Scan keep ADR 0003: they are stored, and get `signature_failed` if verification fails.
- **Read API:** same collections and routes. The marker is `source = geo_index`. The default list hides records dated more than 10 minutes in the future.

**ADR 0005 amendment (summary; full text in the implementing PR).** A record is identified by its chain, its UID and its attester. An onchain UID is unique on its chain, so for an onchain record the attester adds nothing. An offchain UID is not unique, because EAS hashes it with the attester slot set to zero: two signers of one message share a UID, and the index keeps both. Consequences: offchain feature ids name the attester; old two-part offchain ids return 404; the single-record route takes `attester` and lists the matches when a UID is ambiguous.

**ADR 0012 (summary; full text in the implementing PR).** A submission is refused when the index cannot establish that it is an attestation it can index: the signature does not verify, or the schema is unknown or not indexable. A refused submission was never stored, so ADR 0003 ("flagged, never dropped") is not broken, and the caller can fix it and retry.

### Requirements

1. `verify-offchain` accepts offchain versions 1 and 2 and refuses version 0 as `unsupported_version`. It recomputes the UID, recovers the signer and checks it against the package's `signer`. It checks the domain name, that the domain's chain is supported, and that `verifyingContract` is that chain's EAS address (case-insensitive). It takes the domain version from the package and accepts `chainId` as a string or a number.
2. Records are keyed by `(chain_id, uid, attester)`, with `attester` lower-case. Every path that assumes `(chain_id, uid)` is unique is changed (sub-issue 1).
3. `submit` returns `201` with the new record, or `200` on a repeat. The response carries the record's flags and issues. It returns `422` with a code for: a signature that fails, `schema_unknown` (with a pointer to `/v1/schema/register`), or `schema_not_indexable`.
4. A repeat (same `(chain, uid, recovered signer)`) never discards a valid signature. If the stored record is `verified`, it is returned. Otherwise the stored package is verified (a null stored package, as on an `unfetchable_data` record, counts as failed): if it passes it is set `verified`; if it fails, the submitted package replaces it. A replacement is one conditional `UPDATE` (only while the stored record is still unverified and its package unchanged; on 0 rows the route re-reads and answers from the stored record). It sets `source = geo_index` (the stored package now came from the submission), `signature_status = verified`, the freshly processed results (which clears `unfetchable_data`), and `updated_at = now()`. Two concurrent first submissions of one key both answer: the loser of the insert re-reads and returns `200`.
5. `check` performs verify, schema lookup and `process`, and writes nothing.
6. `POST /v1/schema/register` follows design §9.1: indexable schemas are stored with `origin = registered`, a repeat returns the existing entry, and a schema that is not indexable gets `422 schema_not_indexable`.
7. Limits: body 64 KiB; route-level limits of 60 per minute per IP on `submit` and `check` and 10 per hour per IP on `register` (env-tunable), set through the rate-limit plugin the API epic is adding (planned there: a global default of 300 per minute per IP, overridden per route through `config.rateLimit`; none of it exists in `src/` today). A global concurrency cap on engine calls from these routes returns `503` when exceeded. Unknown schema UIDs are looked up only on the domain's chain, under a global outbound concurrency cap and a short negative cache. Each stored submission is logged; there is no built-in alerting (the repo has none).
8. The three POST routes opt into the CORS hook and answer a JSON preflight.
9. The record response schema allows `signature_status` of `verified`, `failed`, `not_verified` or null.
10. The record list hides records dated more than 10 minutes ahead by default (sub-issue 6).
11. Submitter docs say: submitting publishes permanently; a submitted record may show as live after onchain revocation; key your copy by `(chain_id, uid, attester)`, not by parsing `id`.

### Acceptance criteria (epic)

- All 26 recorded offchain packages (fixtures and the live set) verify through the engine, and the EAS SDK verifies the packages the engine accepts.
- A package signed by key Y over a message already stored under signer X is stored as a second record. Both records are listed and paged without skips, both are fetchable by their own feature ids, and neither changes the other.
- A genuine EAS Scan row that arrives after a squatter's submission of the same UID is stored.
- Each refusal (bad signature, unknown schema, non-indexable schema, body over 64 KiB, over the rate limit) returns its documented status and stores nothing.
- `check` on a valid package returns the same flags and issues `submit` would return, and leaves the `records` and `schemas` tables unchanged.
- After a reprocess on v2, none of the 26 live offchain records is `not_verified`.
- A submission on a schema registered with the index (sub-issue 5) is accepted.
- A reprocess running while a submission replaces a stored package never writes the stale package or status back.
- A preflight from any origin to `submit` succeeds; admin routes still send no CORS headers.
- `mise run check` passes.

### Open risks

- **Browser submission weakens per-IP limits.** With CORS open on the POST routes, one web page can make many visitors' browsers submit, spreading load across many IPs. The engine concurrency cap still bounds CPU and process spawns, so reads and sync keep running, but genuine submitters get `503` during a flood. There is no alerting in the repo; the operator learns of a flood from the submission log and the 503s, so detection is manual. Neither limits how much junk is stored: each record is a valid signature from some key, attributable and filterable by `attester`, `schema` and `source`. The next lever, if needed, is an operator-set ceiling per schema or per attester; it is not built now.
- **T2: EAS Scan's `/offchain/store` is undocumented.** We do not know whether it verifies signatures or dedupes by UID. This changes only how often two signers of one UID, or rows whose `attester` field differs from the signer, turn up. The design handles both. If EAS Scan's `id` is unique per chain (likely, not checked), EAS Scan never serves two signers of one UID, and such pairs arise only through direct submission.
- **The upstream verifier is on the critical path.** If the `location-protocol-dart` release slips, sub-issues 2–4 wait. The engine does not fork the code.
- **Revocation is EAS Scan-dependent.** EAS Scan's indexer appears to mark an offchain revocation only when the revoking transaction's sender is the attester (read from its code, not tested), so relayed revocations are missed.
- **Public callers we cannot see.** The 26 old offchain feature ids return 404 after migration. No consumer was found under `~/Projects`, but anonymous public callers (a QGIS user, say) may hold one.
- **Keying depends on when a record was verified.** A record stored before v2 keeps the attester EAS Scan gave it; reprocess never re-keys, so if its package turns out to be signed by someone else it is `failed`, with the recovered address in the `signature_failed` detail. The same row first synced on v2 would be `verified` under the real signer. Moot for today's 26 (all match), but possible later.
- **A row keyed by a recovered signer that differs from EAS Scan's `attester` misses the faster poll's `(uid, attester)` pre-filter** and runs through the engine on every re-read. Harmless (`keep` stores nothing), but recurring.
- **Concurrency is guarded by conditional updates, not locks.** Sync, reprocess and submit run concurrently (`src/jobs.ts:16-26`); the guards in requirement 4 and sub-issue 3 are what keep a valid signature from being overwritten, and they need race tests.

### Dependencies

- **Upstream:** the `location-protocol-dart` issue below (keyless `OffchainVerifier`). Blocks sub-issue 2.
- **API/OpenAPI epic (#38 item 1):** the shared rate-limit plugin and trusted-proxy sub-issue, and the CORS opt-in hook sub-issue. Both block sub-issue 4. New routes appear in the generated OpenAPI document through the existing `@fastify/swagger` setup.
- **Faster EAS Scan poll (#38 item 5):** its re-read pre-filter (`SELECT uid FROM records WHERE chain_id = $1 AND uid = ANY($2)`) must match `(uid, attester)` pairs once sub-issue 1 lands, using EAS Scan's `attester` field. A row whose stored key uses a different recovered signer then just passes through the engine and hits `keep` (see Open risks). Whichever of that work and sub-issue 4 lands second rebases its store-path changes onto the other.

### Sub-issues

#### 1. Key offchain records by chain, UID and attester

**Scope.** ADR 0005 amendment. A migration of the `records` primary key to `(chain_id, uid, attester)`. Then every path that assumes `(chain_id, uid)` is unique:
- **Sync's insert:** its conflict target `ON CONFLICT (chain_id, uid)` (`src/sync.ts:186`) becomes `(chain_id, uid, attester)`. Without this, Postgres rejects the statement once the key changes and sync stops on every chain.
- **Reprocess:** its keyset, select and update join gain `attester` (`src/reprocess.ts:33`, `:36-38`, `:104`).
- **Item route:** the two-part id branch filters `type = 'onchain'`; the three-part branch requires an address and filters `type = 'offchain'` and the lower-cased attester (`src/app.ts:464-470`, `src/record-list.ts:188`, `:195`).
- **`self` links:** built from the record's canonical `id`.
- **`GET /v1/record/{uid}`:** gains `attester`, and its ambiguity error gains a `matches` field (`[{chain_id, attester}]`) while keeping `chains`; its message (`src/app.ts:362`, "choose one with chain") is reworded to name `chain` and `attester`.
- **Order key and cursor:** gain `attester` as the last tie-break. Old cursors still decode, reading the missing attester as `''` for the newest-first order and `'~'` for the `updated_since` order (before the migration no two records share chain, UID and time, so neither skips or repeats a record).
- **Revocation sweep:** matches the attester, and its EAS Scan query fetches it (`src/revocations.ts:45`, `src/eas-scan.ts:98`).
- **Refetch by UID:** checks the returned attester (`src/eas-scan.ts:83-90`).

**The 26 live offchain records.** The migration changes the key only. Their `attester` is already stored from EAS Scan, and the 2026-11-18 verification run found the recovered signer equal to it on all 26. **After migration, their old feature ids (`{chainId}:{uid}`) return 404**, with a message saying offchain ids name the attester. There is no alias and no redirect, so an old id can never point at the wrong record. **No consumer of geo-index feature ids was found under `~/Projects`.** All 26 are on testnets (Sepolia 24, Base Sepolia 2).

**Acceptance criteria.**
- After the migration, sync still stores a recorded EAS Scan page.
- Two offchain records with the same chain and UID and different attesters both store, list, page and fetch correctly.
- Reprocessing them writes each record's own results.
- A two-part id of an offchain record returns 404. A three-part id of an onchain record returns 404.
- A revocation for attester X does not change attester Y's record.
- The 26 migrated records keep every column.

**Blocked by:** none. **Blocks:** 4.

#### 2. Engine `verify-offchain`

**Scope.** A new engine command on the upstream `OffchainVerifier`, with `location_protocol` as a pinned runtime dependency. It takes a batch of packages plus the supported chains' EAS addresses and returns, per item: verified, uid, chainId, schemaUid, recovered address, the attestation fields, and a failure code and reason. `process` accepts a numeric `chainId` too (it faults today, `process.dart:393`). From v2, sync verifies offchain rows and keys each one that verifies by its recovered signer; a row that fails verification keeps EAS Scan's `attester` field as its key.

**Acceptance criteria.**
- All 26 recorded packages verify, version 1 included.
- Tampered message, UID, signature, chain and contract fixtures each fail with their own code.
- EAS-SDK-signed fixtures verify in the engine, and engine-accepted packages verify in the EAS SDK.
- An EAS Scan row whose `attester` field differs from its package's valid signer is stored under the signer; a row whose package fails is stored under EAS Scan's `attester`.

**Blocked by:** the upstream issue, 1. **Blocks:** 3, 4.

#### 3. Verify stored offchain packages on reprocess

**Scope.** Reprocess runs `verify-offchain` on every stored offchain record and sets `signature_status` to `verified` or `failed`. On failure it adds the issue `signature_failed` (affects no flag) and keeps the record. It verifies against the stored attester and never re-keys a record; on a mismatch the `signature_failed` detail holds the recovered address. Its `UPDATE` is guarded so it writes only if the stored `signed_package` is still the one it read (`AND r.signed_package IS NOT DISTINCT FROM n.data`), so a concurrent submission's replacement is never undone. `signature_status` joins the columns whose change moves `updated_at` (`src/reprocess.ts:88-93`). The record response schema is widened to all four `signature_status` values (`src/app.ts:663`).

**Acceptance criteria.**
- After a reprocess, no offchain record with a stored package is `not_verified` (records with `unfetchable_data` and no package are exempt).
- A tampered stored package becomes `failed` with `signature_failed` and stays listed.
- `updated_at` moves only for records whose status or results changed.
- A stored package changed between reprocess's read and its write is not overwritten.

**Blocked by:** 1, 2.

#### 4. Offchain intake routes

**Scope.** First, extract the store path from `sync.ts`, with sync as its first caller and no behaviour change, as two functions: `prepare(items)` runs the engine (and `withChainCheck`) and touches no database; `store(client, rows, source, onConflict, cursorAt?)` keeps today's single statement that writes the records and, when given, the cursor together (`src/sync.ts:161-191`), so sync's atomicity and its per-record fallback (`:139-148`) are unchanged and no transaction or savepoint is added. Source items carry `chainId`, `type` and `attester` explicitly. `onConflict` is `keep` (sync) or `repeat` (submit: the rule in requirement 4). Then build `POST /v1/attestation/check` and `/submit`, covering requirements 3–5, 7 and 8:
- body and route limits, the engine concurrency cap, and the bounded schema lookup;
- the repeat rule;
- the CORS opt-in;
- OpenAPI route schemas.

**Acceptance criteria.**
- The epic's refusal, repeat, squatting and `check` criteria.
- Concurrent submits beyond the engine cap return 503 without stalling reads.
- An unknown random schema UID triggers at most one EAS Scan request; the same unknown UID again within the negative-cache window triggers none.
- Two concurrent first submissions of one package: one `201`, one `200`, one record.
- A replacement racing a reprocess ends `verified` with the submitted package.
- The preflight succeeds.
- The sync suite passes unchanged after the seam extraction.

**Blocked by:** 1, 2, 3, ADR 0012 (sub-issue 7), and the API epic's rate-limit and CORS sub-issues.

#### 5. Schema registration with the index

**Scope.** `POST /v1/schema/register` per design §9.1. The engine computes the UID and classifies the schema. The route has its own rate limit (10 per hour per IP) and the CORS opt-in. `GET /v1/schema/list?origin=registered` lists registered schemas.

**Acceptance criteria.**
- An indexable schema returns its UID and is stored with `origin = registered`.
- A repeat returns the existing entry with its origin unchanged.
- A schema that is not indexable returns `422 schema_not_indexable` and stores nothing.
- (Once sub-issue 4 has merged, the epic's "submission on a registered schema" criterion covers the end-to-end path.)

**Blocked by:** the API epic's rate-limit and CORS sub-issues.

#### 6. Hide future-dated records from the default list

**Scope.** The default list (OGC items and `/v1/record/list`) adds `time <= now() + 10 minutes`. Giving `datetime` or `updated_since` lifts it. Lookups are exempt: the OGC item route goes through the same list query with an `id` (`src/app.ts:470`), so the filter is skipped whenever `id` is set, and `/v1/record/{uid}` never applies it. Nothing is stored, so the filter heals as the clock passes.

**Acceptance criteria.**
- A record dated 2100 is absent from the default list.
- It is present with `datetime=../..` and with `updated_since`, and fetchable through the OGC item route and `/v1/record/{uid}`.
- A record dated 5 minutes ahead is listed.

**Blocked by:** none.

#### 7. ADR 0012 and submitter docs

**Scope.** ADR 0012 (the refusal rule) and the ADR 0005 amendment text if sub-issue 1 has not already merged it. Public docs: submitting publishes permanently; the revocation caveat; keying by `(chain_id, uid, attester)`; `source=eas_scan` for consumers who want only EAS Scan's view.

**Acceptance criteria.**
- The ADRs are accepted.
- The docs are reachable from the API docs and state the four points above.

**Blocked by:** none. **Blocks:** 4.

---

## Upstream issue: to be filed in `location-protocol-dart`

**Title:** Keyless offchain verifier, offchain version 1, and tolerance of real EAS packages

**Problem.** `OffchainSigner.verifyOffchainAttestation` needs a `Signer` to construct, even though verification never uses it. It accepts offchain version 2 only (`constants.dart:23`). Its structural checks reject every real package that EAS Scan returns:
- `types` is compared against a map that includes `EIP712Domain`, which EAS Scan's packages omit (`offchain_signer.dart:420`, `:289`);
- domain equality is exact, so a string `chainId` and a differently cased `verifyingContract` both fail (`:271`);
- a malformed domain throws instead of returning a result.

geo-index needs a verifier it can run in its engine, and one definition of verification should live in this library.

**Scope.**
- An `OffchainVerifier` constructed from a chain id and EAS address, with no signer. It runs version, UID, structure and recovery checks and returns a `VerificationResult`.
- Offchain version 1 support: no salt, with its own UID packing and types.
- Accept `types` with or without `EIP712Domain`; compare `chainId` by value and addresses case-insensitively; return a failure, never throw, on malformed input.
- `OffchainSigner.verifyOffchainAttestation` delegates to the new verifier.

**Acceptance criteria.**
- The 26 recorded geo-index packages verify: 25 of version 2 and one of version 1, with domain versions `0.26` and `1.4.1-beta.3`.
- Packages signed by the EAS SDK verify.
- Each tampering fixture returns its own `VerificationFailure`.
- Existing signer tests still pass.
- Released and tagged, so that geo-index can pin it.
