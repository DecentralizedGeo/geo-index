# Onchain listener: near-real-time ingestion of onchain attestations — round 1

Workstream `onchain-listener`, issue #38 item 5. Research only, nothing built. Raw notes are in [notes/](../notes/), and the adversarial review is in [notes/adversarial-review-r1.md](../notes/adversarial-review-r1.md).

## 1. Summary

- **Today:** a new onchain attestation typically reaches the index **10–12 min** after it is mined. That is our 10-min EAS Scan poll plus EAS Scan's own 60 s poll, and slow or failing endpoints can make it longer. A schema not yet stored on that chain waits **up to 24 h** for discovery. Three chains with EAS contracts (Unichain, Blast, Arbitrum Sepolia) are not reached at all.
- **Options:** no push provider covers all 21 chains (Telos is the gap), there is no official EAS subgraph, and EAS Scan has no subscriptions or webhooks.
- **Recommendation:**
  1. Ship a cheap **faster EAS Scan poll** that also fixes the cursor (~1–3 min, no new dependency).
  2. If the human wants sub-minute latency or the chains without EAS Scan, add an **RPC log source**. It polls `eth_getLogs` with one block cursor per (chain, schema) and a shallow confirmation depth per chain, and keeps EAS Scan sync as the backstop.
  3. Webhooks, subgraphs, WebSockets and a separate indexer process are not adopted.
- **Shared seam:** the ingestion seam that `offchain-onboarding` reuses is extracted in whichever ticket first brings a second caller.
- **Open:** 7 product questions and 4 technical questions.

## 2. Findings

### 2.1 How ingestion works today (detail: [notes/current-ingestion.md](../notes/current-ingestion.md))

| Aspect | What the code does |
|---|---|
| Route | Only EAS Scan GraphQL, one endpoint per chain (`src/eas-scan.ts:1-2`, `:122`). There is no RPC client. Design §6 draws "RPC logs (later)" but it is not built (`docs/design/2026-11-17-location-index-api-design.md:168`). |
| Schedule | An in-process `setInterval` (`src/scheduler.ts:22`) runs discovery daily, sync every 10 min and reprocess daily (`src/main.ts:33`). Each job also runs at start. `POST /admin/sync {chain?, schema?}` triggers sync by hand (`src/app.ts:497-515`). A run has no time budget, and a tick that finds the run still going is skipped (`src/main.ts:29-32`). `fetch` has no timeout (`src/eas-scan.ts:122`). |
| Exclusion | One advisory lock per job across all chains, held on a dedicated pool session for the whole run (`src/jobs.ts:16-27`). Chains are synced one after another (`src/sync.ts:33-41`). |
| Cursoring | One `(timeCreated, id)` cursor per (chain, schema) in `sync_state`. It is read at `src/sync.ts:89-100` and written at `:188-189`. Pages hold 30 rows and are halved on bad JSON (`src/eas-scan.ts:71-81`). |
| Write | One statement inserts the page `ON CONFLICT (chain_id, uid) DO NOTHING` and upserts the cursor (`src/sync.ts:154-192`). Replaying a page is idempotent, but a second source can never update a record this way. `source` is hard-coded `'eas_scan'` (`:176`), and the CHECK allows only `('eas_scan','geo_index')` (`migrations/0001_init.sql:51`). |
| Engine | `processAttestations(binary, {schema, data}[])` (`src/engine.ts:114-134`) does not depend on the source. Design §6's "pipeline" is fused into `sync.ts`: `storePage`/`storeRecords` are private and take EAS Scan's row shape and a cursor. |
| Revocations | After each chain's sync, one sweep over all stored schemas, indexable or not, by `(revocationTime, id)`. It re-reads 3,600 s before the cursor (`src/revocations.ts:8`, `:17-35`), and the update is idempotent (`:45`). |
| Discovery | Daily, reading every chain's schema list from the start (`src/discovery.ts:21-53`). |
| Reorgs | Not handled. The index stores what EAS Scan returns and never deletes a record. |
| Load | 18 synced chains, 33 schemas, 52 (schema, chain) pairs (30 of them on Sepolia), 1,745 records, about 62 GraphQL requests per run. Five synced chains hold no schema. Three testnet endpoints answer HTTP 5xx (live `GET /v1/chain/list`, 2026-12-04). |

### 2.2 Upstream behaviour (primary sources: [notes/eas-primary-sources.md](../notes/eas-primary-sources.md))

- **EAS events** (`eas-contracts` `IEAS.sol`, `ISchemaRegistry.sol`):
  - `Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)`, and `Revoked` has the same shape. So `eth_getLogs` can filter on the EAS address, topic0, and topic3 = schema UID, with OR-lists.
  - `getAttestation(uid)` returns the whole record (`EAS.sol:376`). Only `revocationTime` ever changes.
  - The `Registered` event carries the schema record from EAS 1.0. On 0.26 it carries only `(uid, registerer)`, so `getSchema` is needed there.
- **EAS Scan** (open-source `eas-indexing-service`):
  - It polls `getLogs` on a 60 s timer and has **no confirmation depth and no reorg handling**.
  - `timeCreated` is its **wall-clock insert time** (`dayjs().unix()`, `utils.ts:119,218`), not block time. In a sample of 5 rows on Base, `timeCreated − time` was 0–60 s.
  - There are no GraphQL subscriptions (`subscriptionType: null`), no webhooks and no key.
- **A cursor gap exists today (confirmed by the review, I3).** Two of EAS Scan's insert batches can land in the same second, and a row in the later batch can have a lower uid than our cursor's id. That row is then skipped for good, because our filter is strictly `(timeCreated, id) > cursor`. Under the open-source code a gap across seconds is impossible. The revocation sweep already guards against this with an overlap; attestation sync does not.

### 2.3 Trigger options compared ([notes/providers.md](../notes/providers.md), [notes/rpc-semantics.md](../notes/rpc-semantics.md))

| Option | Latency | Cost | Reorg / finality | Gap recovery | All 21 chains? | Ops on our Coolify deploy |
|---|---|---|---|---|---|---|
| A. Faster EAS Scan poll (1 min) | ~1–3 min | Free | EAS Scan's (none) | Cursor | No: 18, with flaky testnet endpoints | None new |
| B. RPC `eth_getLogs` poll | Block time + poll interval + our depth: ~15–60 s with the depths in §3 | Free on public RPCs. At ~3 calls per chain per 15 s, Alchemy's free tier (30M CU, 10-block `getLogs` cap) is far too small | Our choice of `finalized` or `latest − N` per chain | Block cursors | Yes, given an RPC URL (Telos only via public, dRPC or Ankr) | Config per chain, an optional key as a secret; runs in-process |
| C. `eth_subscribe` (wss) | Seconds | Free public wss | `removed: true` | **None**: no replay after a disconnect, so B is needed anyway | Mostly (Telos and Soneium via dRPC only) | Long-lived sockets; ethers v6 does not reconnect |
| D. Push webhooks (Alchemy, QuickNode Streams, Moralis, Goldsky) | Seconds | Alchemy: 5 free webhooks for 18 needed. QuickNode: $249/mo, billed per block. Moralis: $149/mo. Goldsky: ~$84/mo per pipeline | None documented (Alchemy); restream on paid plans (QuickNode); append-only (Goldsky) | Provider retries; replay varies | **No.** None covers Telos. Alchemy also lacks Nova; QuickNode also lacks Blast and Scroll Sepolia; Moralis misses 10 | New public ingress route, a signature secret, a vendor account per chain |
| E. The Graph / Substreams | Minutes (poll a subgraph) | $2 per 100k queries, plus deploy | Handled | Built in | No (Telos, Nova, Blast, Ink); no official EAS subgraph | We would write and run our own subgraph |
| F. Self-hosted indexer (Ponder, rindexer, Envio) | Seconds | RPC cost | Built in | Built in | Via RPC (HyperSync lacks Telos and some testnets) | A second process writing beside our pipeline, so the engine is bypassed or bridged |

**Why not D, E or F.** The deciding reason is chain coverage: none of them covers every chain. So we would keep our own poll anyway, plus a vendor or a second process, for about 1,700 records. Webhooks are technically possible, since the service is public (`compose.prod.yaml`). Only Coolify is tailnet-only, so the earlier "would lose events" was overstated. Delivery would still depend on provider retries while a manual Redeploy is under way (`docs/deploy.md`).

**Finality.** Practical reorg risk at `latest` by chain:

- Practically nil on OP Stack (Optimism, Base, Ink, Soneium, Unichain, Celo) and on Arbitrum while the sequencer behaves.
- Polygon PoS reaches `finalized` in about 2–5 s.
- Ethereum L1 has occasional 1–2 block reorgs.
- Scroll documents reorgs up to 17 blocks.
- Telos is unconfirmed.

A reorged-out attestation does not come back under the same UID, because the UID hashes the block `time`. An orphan record would remain.

## 3. Recommendation

1. **Faster EAS Scan sync and cursor fix (ship first, small).**
   - Sync every 1 min and discovery every hour.
   - Give `fetch` a timeout, so a hung endpoint cannot stall every chain.
   - Re-read attestation pages from a short overlap before the cursor, 120 s by my decision. This closes the gap in §2.2 and is idempotent under `DO NOTHING`.
   - Cost: re-read rows go through the engine again, about 52 extra small requests per run. Design §9.2 step 1 changes to match.
   - Latency becomes ~1–3 min on the 18 chains. This alone may meet the need.
2. **RPC log source (if product Q1 or Q2 says yes).**
   - **Config:** `rpc_url`, `start_block` (the EAS deployment block) and `confirmations` per chain in `config/chains.json`. A keyed URL can come from an env override held as a Coolify secret.
   - **Cursors:** one block cursor per (chain, schema), matching design §8's per-schema cursor (review B1). A schema whose cursor is at the chain's head shares one `eth_getLogs` per poll: EAS address, topic0 ∈ {Attested, Revoked}, topic3 ∈ those schemas. A schema that joins later (discovery, rule-set change, offchain submit, registration) starts at `start_block` and catches up alone in windows sized to the provider, then joins the shared poll. No history is skipped.
   - **Revocations:** `Revoked` is filtered on **all** stored schemas, indexable or not, as the sweep is today (ADR 0004).
   - **Fetch:** each `Attested` UID is read with `getAttestation` at the log's block hash. An empty result is retried, and the cursor does not move past it (review I6). The result becomes a source item for the ingestion seam.
   - **Schedule:** one `listen` job with one advisory lock, ticking every ~15 s and polling chains concurrently inside the run. One lock per chain would hold up to 21 pool sessions against `pg`'s default of 10 (review I1).
   - **New schemas:** the SchemaRegistry's `Registered` logs are read in the same poll (a second `getLogs`, plus `getSchema` on EAS 0.26 chains). Each is classified at once and, if indexable, stored with its cursor at `start_block`. On RPC-only chains, the first run reads `Registered` from `start_block`, which is that chain's discovery.
   - **Confirmation depths (my decision, kept in config):**

     | Chains | Read up to |
     |---|---|
     | OP Stack, Arbitrum | `latest − 2` |
     | Polygon | `finalized` |
     | Ethereum, Sepolia, other testnets | `latest − 3` (~40 s) |
     | Linea, Scroll | `latest − 20` (≤ ~1 min) |
     | Telos | `finalized` if supported, else `latest − 20` |

     Every chain is then under a minute, which answers review B2.
   - **EAS Scan sync stays.** It is the backstop for onchain records and the **only** path for offchain attestations held by EAS Scan. Its interval can grow once RPC is proven.
3. **The ingestion seam (owned here, reused by `offchain-onboarding`).** It is extracted inside the first ticket that brings a second caller (RPC source or offchain submit), not as a refactor-only ticket (CODING_STANDARDS: an interface arrives with its second caller).
   - **Shape:** `ingest(client, info, items: SourceItem[], source)`, where `SourceItem` is design §6's `{chainId, schemaUid, schema string, uid, type, attester, …, data, txHash?}`. It runs the engine's `process` and stores one record per item under ADR 0003 and 0005. It returns each item's result: inserted or already present, flags and issues, which the submit route needs for its response.
   - **Transaction:** it runs on the caller's transaction client, so the caller writes its own cursor in the same transaction. That replaces today's single statement and lets the EAS Scan cursor, the RPC block cursor and the submit route (no cursor) all use one path.
   - **Left to `offchain-onboarding`:** submit-specific behaviour, namely which chain an offchain record belongs to, upgrading `signature_status` on an existing EAS Scan record, and `updated_at`. They choose that conflict policy; this seam only exposes inserted vs existing.
4. **Not adopted:** D, E and F (above), and WebSockets (C). C remains a later optional wake-up on top of B.

**Vocabulary and design changes the RPC source brings (no ADR reversed; a new ADR records the choice):**
- **GLOSSARY:**
  - "Sync", "Discovery" and "Revoked" ("only from EAS Scan") change to say EAS Scan *or the chain*.
  - "Synced chain" ("has an EAS Scan endpoint") was the user's own decision (design O6), so its redefinition is product Q5.
  - "Source" gains `chain`.
  - "Origin" gains `chain`, for a schema first seen in a `Registered` event. It is a new CHECK value; `registered` stays reserved for "registered with the index".
- **Design and docs:** §3, §8 (cursor tables), §9.2, §9.3 step 3 ("the index has no RPC client"), §16, and `docs/deploy.md` ("a lost database refills from EAS Scan" becomes "from EAS Scan and RPC"). These go to `docs-tightening` once this lands.

## 4. Proposed scope

**In:** faster EAS Scan sync and the cursor overlap fix; the RPC log source for attestations, revocations and schema registrations; the ingestion seam; per-chain listener state on `GET /v1/chain/list` (last block read, last error); the glossary, design and ADR updates above.

**Out:**
- Offchain intake (`offchain-onboarding` reuses the seam).
- `RevokedOffchain` and `Timestamped` events (design §9.3).
- Push notifications out to consumers.
- Webhooks, subgraphs and WebSockets.
- The docs rewrite (`docs-tightening`).

**Candidate breakdown:** an epic with three sub-issues.
1. *Faster EAS Scan sync, fetch timeout, attestation cursor overlap.* Independent; ship first.
2. *RPC log source for onchain attestations and revocations, with the ingestion seam.* Config, block cursors, a migration for `source`, the `listen` job, and recorded `eth_getLogs` fixtures. It extracts the seam unless offchain submit lands first; whichever lands second reuses it.
3. *Schema discovery from `Registered` events on RPC chains*, including the full-history read on RPC-only chains. Blocked by 2.

A day-long spike that measures public RPC limits on all 21 chains (technical Q1) should precede sub-issue 2.

## 5. Unknowns and questions

**Product questions (for the human)**
1. What latency counts as "near-real-time"? About 2 min (sub-issue 1 only, small) or under 1 min on every chain (sub-issues 2–3, substantial)?
2. Should the index cover chains with no EAS Scan endpoint (Unichain, Blast, Arbitrum Sepolia, 7 known attestations today)?
3. Is a dependency on RPC providers acceptable? The plan uses public endpoints by default and a paid key (~$0–50/mo) only if limits bite.
4. Who needs the freshness: the dashboard ETL, the MCP, third parties? Is outbound push wanted (out of scope here)? And do testnets (Sepolia holds 30 of 52 pairs) count toward the latency target?
5. Design O6 defined a synced chain as one with an EAS Scan endpoint. Should "synced" now mean "has EAS Scan or an RPC URL"?
6. If an onchain record's attestation is later reorged out, keep it as is (ADR 0003), or flag it with a new issue after a `getAttestation` check?
7. Chains read only over RPC refill after a database reset only if their RPC serves full history. Is that acceptable, or should the reset story (`docs/deploy.md`) promise less?

**Technical questions (unsettled)**
1. Real rate and range limits of public RPCs per chain at a 15 s poll, including whether full-history `getLogs` from `start_block` works on free endpoints. Unmeasured; this is the spike.
2. Telos EVM and Scroll semantics for `safe` and `finalized`: unconfirmed.
3. Does the hosted EAS Scan run the open-source indexer's `timeCreated` logic? It is inferred from the repo only, so the 120 s overlap's sufficiency rests on it.
4. How the engine's one-spawn-per-batch behaves under a burst at a 15 s cadence: not measured.

## 6. Confidence and what was verified

- **Verified by me:** the current code (every `file:line` in §2.1, also re-checked by the reviewer, with one location corrected) and the live chain and schema counts.
- **From primary sources via subagents:**
  - EAS event shapes and `getAttestation` (eas-contracts source).
  - EAS Scan internals (open-source code, one live sample of 5 rows).
  - No subscriptions (live introspection).
  - Provider coverage and prices (provider docs, 2026-12-04). Several of those pages were JS-rendered, and the notes mark those items UNCONFIRMED.
- **Adversarial review (Opus, high effort)** found 2 blocking and 10 important issues. All are addressed above:
  - B1: per-schema RPC cursor and `start_block`.
  - B2: depths under a minute, with testnets in.
  - I1: one lock.
  - I3: cursor gap confirmed.
  - I4: revocations on all stored schemas.
  - I5: seam reshaped, no refactor-only ticket.
  - I6: read at the block hash.
  - I7: webhook reasoning corrected.
  - I8–I10: glossary and docs list, call counts, `getSchema`.
- **Not verified:** public RPC limits under a sustained poll; Alchemy webhook reorg behaviour; the QuickNode Webhooks chain list; the revised plan itself, which had no second adversarial pass this round.
