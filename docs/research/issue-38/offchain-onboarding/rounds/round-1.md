# Offchain onboarding — report, round 1

Workstream `offchain-onboarding`, item 4 of #38. Senior developer's report to the PM. Raw notes: [notes/](../notes/).

## 1. Summary

- Most of this is already designed. Design §9.3 specifies `POST /v1/attestation/submit` and `/check`, §9.1 `POST /v1/schema/register`, and §2.1 puts all three, with the engine's `verify-offchain`, in **v2**. v1 already indexes offchain attestations that EAS Scan holds, unverified.
- Recommendation: ship v2 intake as designed (one signed package per request, verified in the engine, keyed by the signed domain's chain, `source = geo_index`, same collections), and close the gaps the design leaves: UID squatting, future-dated `time`, an ADR for refusing submissions, `/check` storing nothing, the v1 offchain package, how the engine learns EAS addresses, the store path shared with sync, and abuse controls behind the proxy.
- New risk: an offchain UID does not commit to its signer, so an anonymous caller can make the index drop a genuine attestation. Fix: key offchain records by attester too, an ADR 0005 amendment (P4).
- Proposed as an epic with seven sub-issues; the key fix and verifying the 26 stored packages can ship before intake.
- 4 product questions, 3 technical questions.

## 2. Findings

**Already designed (settled, not reopened).**
- Intake flow, body shape, refusal reasons, repeat handling: [design §9.3](../../../../design/2026-11-17-location-index-api-design.md) (lines 439-456). The body is the bare EAS signed package, so an EAS Scan download posts as is.
- v1/v2 split and decision O1 (no verification in v1): design §2.1, lines 66-80.
- Public, permanent, anonymous; "the signature is the identity"; no takedown: design §2.2 (line 84) and §9.3 step 1 (line 445).
- Non-goals: offchain revocations EAS Scan does not report, onchain timestamps, expiry, IPFS publishing: design §3, lines 106-109.
- Keying: [ADR 0005](../../../../adr/0005-records-keyed-by-chain-and-uid.md) consequence: a direct submission takes the chain its signed package names.
- Schema registration with the index: design §9.1, line 411; `schemas.origin` already allows `registered` (`migrations/0001_init.sql`).

**What the code has today** (full map: [notes/code-map.md](../notes/code-map.md)).
- Offchain rows from EAS Scan are stored with `type = offchain`, `source = 'eas_scan'`, `signature_status = 'not_verified'`, `signed_package` byte for byte: `src/sync.ts:176-183`. Offchain is detected by `txid = ''`.
- The store path is `storeRecords` (`src/sync.ts:154-192`): insert `ON CONFLICT (chain_id, uid) DO NOTHING` plus the cursor advance, in one statement. Node, not the engine, adds `chain_mismatch` (`withChainCheck`, `src/sync.ts:198-202`).
- The engine has `info`, `classify-schema`, `process` only (`packages/index-engine/lib/src/handler.dart:76-85`). `process` already unwraps a signed package (`lib/src/process.dart:386-394`); it parses `domain.chainId` as a string, so a package with a numeric chainId faults into `engine_error`.
- No verifier anywhere at runtime. `location_protocol` 0.1.0 is a dev dependency only. Its `OffchainSigner.verifyOffchainAttestation` is an instance method that needs a signer, and it accepts **offchain version 2 only** (`location-protocol-dart/lib/src/eas/constants.dart:23`). One real v1 package is stored and in the fixtures (`test/fixtures/eas-scan/sepolia-legacy-offchain-v1.json`).
- DB is ready for v2: `source IN (eas_scan, geo_index)`, `signature_status IN (verified, failed, not_verified)`. No migration is needed for the values.
- The record response schema allows only `signature_status ∈ {not_verified, null}` (`src/app.ts:663`); `verified`/`failed` would break serialisation. Filters already accept all three (`src/app.ts:707`).
- HTTP: Fastify 5 with `@fastify/swagger` (`src/app.ts:64-84`); no rate limiting, no `bodyLimit` override (1 MiB default), no CORS; only POSTs are admin routes.
- Revocation sweep reads EAS Scan only and updates by `(chain_id, uid)` whatever the type (`src/revocations.ts`).
- Prior verification evidence: [docs/review/offchain-verify/](../../../../archive/review/offchain-verify/): all 26 offchain packages on indexable schemas verify with the EAS SDK 2.10.0 and with plain ethers EIP-712 recovery (25 of version 2, one of version 1; domain versions `0.26` and `1.4.1-beta.3`). Not tried with the Dart library.

**EAS primary sources** ([notes/eas-offchain-primary-sources.md](../notes/eas-offchain-primary-sources.md)): all claims there are pinned to commits (SDK `9ebc43f`, contracts `e6e9702`, indexer `9490bfa`); live queries are 2026-12-04 point-in-time.
- **The offchain UID does not commit to the signer, the chain or the contract**: the attester slot is hard-coded to the zero address ([eas-sdk offchain.ts](https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/src/offchain/offchain.ts); same in `location-protocol-dart/lib/src/eas/offchain_signer.dart:469`). Anyone who has seen a package's message (salt included) can sign an identical message with their own key and get **the same UID** on the same chain. See 3.3, "UID squatting".
- Versions: v0 (legacy, three type shapes), v1 (adds `uint16 version`), v2 (adds `bytes32 salt`). In a 1000-row EAS Scan mainnet sample, ~99% were v2, 6 were v1, none v0.
- The domain `version` varies by deployment and is not readable onchain everywhere: mainnet's contract answers `VERSION()` = `0.26`, Base answers `version()` = `1.4.1-beta.3`, `eip712Domain()` reverts on both; mainnet rows carry `0.26`, `1.0.1` and `1.2.0`. The SDK's domain check ignores `version`. Taking it from the package (design line 368) is right.
- No EIP-1271: a package holds only `r, s, v`, so a smart-contract-wallet attester cannot make a verifiable offchain package. ECDSA only.
- Offchain revocation is onchain: `revokeOffchain(uid)` stores `_revocationsOffchain[msg.sender][uid]` and emits `RevokedOffchain(revoker, uid, timestamp)`; anyone can revoke any UID under their own address, so only `revoker == attester` counts. EAS Scan marks offchain rows `revoked` only when the revoking **transaction sender** equals the attester (indexer `utils.ts:495-523`, read from code, not tested), so relayed revocations are missed. 32 offchain revocations against 13 775 offchain attestations on 2026-12-04.
- EAS Scan's `POST /offchain/store` (publish to IPFS and index) is undocumented; no published size or rate limits. `ipfsHash` is empty on about half of recent rows.
- Private-data attestations are ordinary attestations with a `bytes32 privateData` schema; such a schema is never indexable, so no special case.

## 3. Recommendation

### 3.1 Who submits, and how

Anyone holding a signed package: the attester, the app that made it (ProofMode, geo-notary users, Astral SDK users), or a third party. No account; the signature is the identity (settled).

| Path | Verdict |
|---|---|
| 0. Publish to EAS Scan; the v1 sync picks it up | Exists. Document it as the zero-work path. Needs the schema registered onchain on that chain. |
| A. `POST /v1/attestation/submit`, one package per request | **Build** (design §9.3). |
| B. Batch: a JSON array of up to 30 packages (one engine batch), per-item results | Defer behind product question P1 (volume). Cheap to add later because the engine already works in batches of 30. |
| C. Pull from a URL, IPFS or other store | **Reject.** The index would fetch arbitrary URLs (SSRF, unbounded fetches), depend on third-party availability, and decide which store to trust. IPFS publishing is already deferred after v2. |
| D. EAS Scan share-URL form (`#attestation=` payload) | Defer. The payload sits in the URL fragment, so no fetch is needed, but a client can decode it with the EAS SDK and post the package. |

### 3.2 Verification and integrity (engine)

New engine command `verify-offchain` (design line 227), in the engine per ADR 0001.
- Checks: offchain version supported; UID recomputed from the message (attester slot zero, as EAS defines it) equals `sig.uid`; address recovered from the EIP-712 signature equals the package's `signer`, which becomes the record's `attester`; `primaryType`/`types` are EAS's; domain `name` is EAS's; domain `chainId` is a supported chain and `verifyingContract` is that chain's EAS address; domain `version` taken from the package (settled, design line 368).
- **Decision:** the engine stays stateless; Node sends the supported chains' `{chainId: easAddress}` with each batch, and the engine judges. Chain facts stay with their owner (`config/chains.json`), verification judgement stays in the engine.
- **Decision:** support offchain versions 1 and 2, because one stored real package is version 1. Version 0 is refused as `unsupported_version` (none in a 1000-row sample; add when a real one appears). The library supports only 2, so this needs either an upstream change or the engine's own EIP-712 code; see T1.
- **Decision:** accept `domain.chainId` as a JSON string or number in both `process` and `verify-offchain`; today a number faults.
- Cross-check test: the engine verifies the 26 recorded packages and EAS-SDK-signed fixtures; the EAS SDK verifies engine-accepted ones (design §12).
- Smart-contract-wallet (EIP-1271) signers: out. The package format cannot carry them (Findings).

### 3.3 Keying and flags

- **The offchain UID does not identify an attestation on its own.** It ignores the signer (Findings), so anyone can copy a published package's message (EAS Scan, IPFS, a share URL, or geo-index's own `signed_package`), sign it with their own key, and get the same UID on the same chain. Under today's key that is a squatting attack: sync stores with `ON CONFLICT DO NOTHING` (`src/sync.ts:186`), so a squatter's submission that lands first makes the index silently discard the genuine EAS Scan row, which breaks ADR 0003. Any first-come or replace-on-conflict rule fails one way round: whoever is stored second is dropped, and either side may be the genuine one (a squatter can publish to EAS Scan too). Two signers make two attestations (glossary "Attestation"), so the index must be able to hold both.
- **Recommend: key offchain records by `(chain_id, uid, attester)`. This changes [ADR 0005](../../../../adr/0005-records-keyed-by-chain-and-uid.md); proposed as an amendment (P4).** It mirrors how EAS itself keys offchain revocation (`revoker`, `uid`). In practice: primary key `(chain_id, uid, attester)` for every record (an onchain UID has one attester, so nothing changes for onchain records); the OGC feature id of an offchain record becomes `{chainId}:{uid}:{attester}` (onchain stays `{chainId}:{uid}`), which changes the ids of the 26 offchain records live today; `GET /v1/record/{uid}` gains an `attester` filter and reuses ADR 0005's rule of returning an error that lists the matches when a UID is ambiguous. Options rejected: first-come with `409` (lets a squatter on EAS Scan win), sync replacing a submitted record whose attester differs (lets a squatter on EAS Scan displace a genuine submission), a contested-UID issue on one record (still loses the second attestation).
- Chain = the signed domain's chain for a submission (ADR 0005 consequence). The chain need not be synced: Unichain, Blast and Arbitrum Sepolia packages are accepted. A package whose EAS Scan copy carries `chain_mismatch` is stored a second time under the domain's chain; accepted, noted.
- Same collections, same flags (ADR 0006), same compliance rules (ADR 0009): `process` runs unchanged on the package. `type = offchain`, `source = geo_index`, `signature_status = verified`.
- **Repeats (tightens design §9.3 step 6).** A repeat of a stored key returns 200 with the stored record. An unverified EAS Scan record is upgraded to `verified` only when the submitted package is byte-equal to the stored `signed_package`; otherwise the index verifies the stored package itself and sets `verified` or `failed` from that. With the attester in the key, a squatter's package can never upgrade the genuine record.
- **ADR conflict: propose ADR 0012, "a submission is refused when it is not an attestation the index can index".** [ADR 0003](../../../../adr/0003-every-attestation-gets-a-record-flagged-never-dropped.md) says every attestation on an indexable schema gets a record. §9.3 refuses submissions whose signature fails or whose schema is unknown or not indexable. That is consistent only if a package that does not verify is not an attestation, which nothing written says. ADR 0012 states it: a refused submission was never stored, so nothing is dropped and the caller can retry. Records found on EAS Scan keep ADR 0003 (stored, `signature_failed` on failure).
- **Future-dated `time`: flag, do not refuse (my call, revised after review).** The signer writes `time` (design §2.2, line 87), and the default order is newest first by `time` (§10.1), so a package dated 2100 would sit on top of `all` for good, from either path (anyone can publish one to EAS Scan too). Store it with a new issue `time_in_future` (affects no flag) when `time` is more than 10 minutes past the moment it is processed, and have the default list leave such records out the way it leaves out revoked ones, lifted by a filter. A reprocess clears the issue once the time has passed. This keeps ADR 0003 and covers both paths. The sync cursor is safe: it runs on EAS Scan's `timeCreated`, which is EAS Scan's receive time, not the signer's (8 Sepolia offchain rows checked live on 2026-12-04: `timeCreated` is 9–219 s after `time`).

### 3.4 Revocation and updates

- Offchain attestations are immutable; an "update" is a new attestation with a new UID (optionally pointing at the old one with `refUID`). The index stores both. No update route.
- Revocation is an onchain `revokeOffchain` by the attester's own address. The v1 sweep already applies EAS Scan's offchain `revoked`/`revocationTime` to any record with a matching `(chain, uid)`, so a submitted package that EAS Scan also holds is covered, subject to EAS Scan's indexer requiring the revoking transaction's sender to equal the attester (read from indexer code, not tested). A package EAS Scan never saw cannot be found revoked.
- With the attester in the key, the sweep (`src/revocations.ts:45`, which matches `(chain_id, uid)` only) must also match the attester, so one signer's revocation never lands on another's record. The revocation query must fetch `attester`.
- Recommendation: keep offchain revocation a non-goal for the intake epic (settled in design §3), and document that a submitted record of a revoked offchain attestation can show as live. If `onchain-listener` builds an RPC log listener on the EAS contract, the `RevokedOffchain` event is a small add there (see overlaps). Product question P3.
- A v2 reprocess verifies every stored package, so the 26 EAS Scan records become `verified` or `failed` (+ new issue `signature_failed`, affects none; settled, design line 431).

### 3.5 Abuse, spam and limits

Signing is free, so anyone can mint unlimited valid junk with fresh keys. The index does not judge truth; consumers filter by `attester`, `schema`, `source`. Controls, all Node-side:
- These are the first public POST routes; today's only POSTs are the admin ones behind a bearer token (`src/app.ts:483-520`).
- Per-IP rate limit on `submit`, `check` and `schema/register` (`check` counts too: it is a free verifier, which is fine within budget). IPv6 keyed by /64. Needs `@fastify/rate-limit` through dependency vetting, and Fastify `trustProxy` set to the Coolify proxy hop, or the limit keys on the proxy and becomes global (T3). Numbers (my call, env-tunable): 60 per minute per IP; `schema/register` 10 per hour per IP.
- No global hard ceiling: one attacker with free keys could use it to lock out every genuine submitter. Instead, an alert on the submission rate.
- A global concurrency cap on engine calls from these routes: each call starts a fresh Dart process (`src/engine.ts:144-146`) and a submit needs up to three (`verify-offchain`, `classify-schema`, `process`). Excess requests wait briefly, then get 503.
- Body limit 64 KiB on these routes (the recorded fixture packages are 2.1–3.3 KB; polygons will be larger). Engine input limits (array length, data size) are an open item already (design §14).
- Schema lookup for an unknown schema UID: ask EAS Scan on the domain's chain only, with a global cap on concurrent outbound lookups, and a short negative cache. Not every synced chain: a schema UID is the same on every chain, but asking 18 endpoints per request turns random UIDs into an 18× amplifier. A schema registered onchain only on another chain is then reached by `POST /v1/schema/register` first. This narrows design §9.3 step 3.
- `schema/register` spam: junk schemas that are indexable would each become an OGC collection (ADR 0007) once they have records; the schema list already filters to schemas with records (design §9.1), and collections exist only for schemas with records, so empty junk stays out of sight. Its own lower limit above.
- `time_in_future` (3.3); dedupe by key (settled).
- Nothing stored about the submitter (settled): logs keep the IP only as long as the rate limiter needs it.

### 3.6 Read API

Same collections (ADR 0007), same routes. The marker is `source = geo_index` (with `type` and `signature_status`), already a property and filter on every list route and counted in `/v1/stats`. No new read route. Changes: widen `signature_status` in the record response schema (`src/app.ts:663`); offchain feature ids and the `attester` filter on `GET /v1/record/{uid}` (3.3); the default list leaves out `time_in_future` records, lifted by a filter (3.3). Public docs say a submission publishes permanently, and that `source=eas_scan` excludes direct submissions for consumers (the dashboard ETL) that want only EAS Scan's view.

### 3.7 Where each piece lives (ADR 0001, split research)

| Piece | Engine (Dart) | Node | PostGIS |
|---|---|---|---|
| Parse package, verify signature, recompute UID, check domain against given EAS addresses | `verify-offchain` | sends the chain map | — |
| Decode, classify, validate, geometry | `process`, `classify-schema` (unchanged) | — | — |
| `time_in_future` issue | — | Node, like `chain_mismatch` (`withChainCheck`, `src/sync.ts:198-202`): it compares an attestation field with the clock, not a protocol rule | — |
| Routes, limits, schema lookup (DB → EAS Scan on the domain's chain), responses | — | new | — |
| Store, dedupe, `signature_status` upgrade | — | the shared ingestion seam | migration: primary key `(chain_id, uid, attester)` |
| Reprocess verification of stored packages | `verify-offchain` | reprocess job | — |

`/check` runs verify, schema lookup and `process` but **stores nothing, schemas included**. The design contradicts itself here (§9.3 step 4 stores a newly found schema; `/check` "runs steps 2 to 5 … without storing anything", lines 448 and 456); decided: nothing.

**Shared path with `onchain-listener`.** Their round-1 report ([onchain-listener/report.md](../../onchain-listener/report.md), Recommendation step 1) proposes extracting `storePage`/`storeRecords` from `sync.ts` into one ingestion seam that takes a batch of source items for one (chain, schema), a `source`, an optional cursor, and an explicit conflict policy (`keep`, or the submit route's upgrade), and returns each item's stored result. That fits intake as is; I reuse it. Three points for them:
1. **Conflict target changes** to `(chain_id, uid, attester)` if P4 is accepted, for every caller of the seam.
2. **The upgrade policy needs the byte-equality rule** (3.3): upgrade to `verified` only when the submitted package equals the stored one.
3. **Intake calls `verify-offchain` before the seam**, and `/check` does not call the seam at all. No change to their shape.
Their scope also keeps `RevokedOffchain` events out, which matches P3.

## 4. Proposed scope

**In:** `verify-offchain` (v1 and v2 packages); reprocess verification of stored packages; the key change (ADR 0005 amendment); `POST /v1/attestation/check` and `/submit` (one package per request); `POST /v1/schema/register`; ADR 0012; `time_in_future`; abuse controls in 3.5; `signature_status` schema widening; public docs for submitters.

**Out:** batch submit (P1), URL/IPFS pull, share-URL form, offchain revocation and timestamps (P3), expiry, IPFS publishing, any key-holding or signing, the onchain listener and the ingestion seam itself (owned by `onchain-listener`).

**Candidate breakdown: epic "v2: onboard offchain attestations" (refs #38)**
1. **Offchain record key includes the attester** — ADR 0005 amendment, migration of the primary key, sync and revocation sweep matching the attester, offchain feature id, `attester` filter on the single-record route. Closes the squatting hole; also lets the index hold two EAS Scan rows that share a UID under different signers, should EAS Scan ever return both. Blocks 4.
2. **Engine `verify-offchain`** — versions 1 and 2, chain map input, numeric or string `chainId`, cross-check against the EAS SDK on the 26 recorded packages. Blocks 3 and 4.
3. **Verify stored offchain packages on reprocess** — `signature_status` verified/failed, issue `signature_failed`, widen the response enum. Ships value alone: the 26 live records get a status.
4. **Offchain intake routes** — `/check` then `/submit`: limits, engine concurrency cap, schema lookup, store through the shared seam with the repeat rule, OpenAPI via the existing swagger plugin (`api-swagger` picks them up). Depends on 1, 2, ADR 0012 and the seam (`onchain-listener` step 1).
5. **Schema registration with the index** — `POST /v1/schema/register` (design §9.1), its own rate limit. Independent; needed before 4 is useful for schemas not registered onchain on the domain's chain (P2).
6. **`time_in_future` issue and default** — engine issue kind, Node check on both paths, list default. Independent; small.
7. **ADR 0012 and submitter docs** — the refusal rule; "submission publishes permanently"; revocation caveat.

## 5. Unknowns and questions

**Product questions (for the human)**
- **P1. Who submits first, and how many?** ProofMode backfilling thousands, or a handful of geo-notary users? Thousands changes the answer on batch submit (B) and the rate-limit numbers. Assumed: low volume, one package per request.
- **P2. Is schema registration with the index in this epic?** It lets an app use a schema never registered onchain, and with the narrowed lookup (3.5) it is also how a schema registered on another chain is reached. Assumed: yes, sub-issue 5.
- **P3. Should offchain revocation stay out?** A revoked offchain attestation that EAS Scan does not report shows as live (glossary "Revoked"). Assumed: stays out; a later add-on through the RPC log source.
- **P4. Accept the ADR 0005 amendment: offchain records keyed by chain, UID and attester?** Without it, an anonymous caller can make the index drop a genuine attestation (3.3). Cost: offchain feature ids change shape, including the 26 live ones.

**Technical questions (not settled this round)**
- **T1.** Verifier source: extend `location_protocol` upstream (keyless verifier, offchain v1) or write EIP-712 recovery in the engine? Needs the library owner's view; the design left it open (line 551).
- **T2.** Whether EAS Scan's `/offchain/store` verifies signatures or dedupes by UID (undocumented, source not public). It matters only for how often two signers of one UID will turn up.
- **T3.** Real client IP through Coolify: which proxy hops to trust.

## 6. Confidence and what was verified

- **High** on the code findings: an Opus adversarial reviewer re-checked every `file:line` claim against source (`src/sync.ts`, `src/app.ts`, `handler.dart`, `process.dart`, migrations, chains config, the Dart library) and found all correct. It also confirmed that `computeOffchainUID` zeroes the attester slot (`offchain_signer.dart:469-470`) and that the squatting attack works against today's `DO NOTHING`.
- **Changed by that review:** my first squatting fix (replace on conflict) let a squatter on EAS Scan displace a genuine submission; the repeat-upgrade rule let a squatter mark a genuine record verified; refusing future-dated packages was an exception to ADR 0003 and missed the sync path; `/check` storing schemas; abuse controls beatable by random schema UIDs, process spawning and a global ceiling. All fixed above.
- **Checked by me:** the reviewer's worry that sync's cursor uses the signer's `time` is unfounded: `timeCreated` differs from `time` on 8 live Sepolia offchain rows (2026-12-04). Fixture package sizes (2.1–3.3 KB).
- **Medium** on EAS facts: pinned to commits by a research agent, not re-read by me; EAS SDK zeroing the attester (as the Dart library does), the indexer's `tx.from` revocation match, and the 1000-row version sample were not independently checked.
- **Not verified:** that the Dart library verifies the 26 real packages (never run); the revised 3.3–3.7 has not had a second adversarial pass; rate-limit numbers are judgement, not measurement.
