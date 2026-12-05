# Adversarial review, round 1: onchain-listener report

Reviewed `report.md` and `notes/*.md` against main @ a57426e, GLOSSARY.md, ADRs 0001-0011, CODING_STANDARDS.md, docs/deploy.md, design §6/§8/§9/§16/§17, and eas-indexing-service `src/start.ts` and `src/utils.ts` (fetched through `gh api`, default branch, 2026-12-04).

Severity: **B** = blocking, **I** = important, **m** = minor.

## Blocking

### B1. A per-chain block cursor with a topic3 filter of stored schemas skips history
- **Claim** (report:60, 62): "eth_getLogs(... topic3 ∈ stored indexable schema UIDs) from a per-chain block cursor"; `Registered` events "add them to the topic3 filter".
- **Why it is wrong:** the block cursor is shared by every schema on the chain, so any (chain, schema) pair that enters the filter after the cursor has passed its attestations never gets them. Concrete cases:
  1. **Same poll window.** A schema is registered at block N and attested at N+1 (scripts commonly do both in one go), and both fall in one 15 s window. The topic3 list was fixed before the window, so the `Attested` log is filtered out and the cursor moves past it. EAS's own indexer avoids this: it reads registry and EAS logs unfiltered by schema and handles schemas first (eas-indexing-service `utils.ts`, `getAndUpdateAllRelevantLogs`: "Process schemas first (attestations may reference them)").
  2. **A schema stored later by another path.** These paths store a schema after its attestations exist: EAS Scan discovery (daily); reclassification under a new rule set (discovery.ts:11-15, design §9.1); the offchain submit lookup (design §9.3 step 4); and v2 `POST /v1/schema/register` followed by onchain use. The per-chain cursor is already past their history.
  3. **Schemas already registered on an RPC-only chain before launch** (the Arbitrum Sepolia 0.2 schema with its 7 attestations). Nothing seeds `schema_chains` or the filter, because discovery reads only `WHERE synced` chains (discovery.ts:25). The report gives no start block or deployment block. config/chains.json has no such field.
- **Why it matters:** design §8 (line 396) says "A new schema starts with an empty cursor, so its full history is ingested. This is the bug the research found in Astral's per-chain `MAX(timestamp)` cursor." The plan brings back that class of bug. The earlier RPC research proposed "a block cursor **per chain and schema**" (`docs/research/2026-11-18-rpc-ingestion-route.md:92`); the report narrows it without saying so. On the 18 EAS Scan chains the backstop hides the loss, but only while the backstop runs at full fidelity (report:64 plans to slow it). On Unichain, Blast and Arbitrum Sepolia the loss is permanent, which breaks ADR 0003 ("An attestation that was dropped or skipped would be lost"). That makes the report's claim that it "needs no ADR reversal" (report:10) false as designed.
- **Fix options:**
  - Per-(chain, schema) block cursors, where a new pair starts at the EAS deployment block. This needs a `deploy_block` per chain in config.
  - Or no topic3 filter: read address + topic0, filter on the client, and handle `Registered` before `Attested` within a window. Pair this with a backfill walk whenever a pair is newly stored.
  - Either way, state how an RPC-only chain's registry history is first read, and how a non-indexable schema found by `Registered` is seen again after a rule-set change. Today it is not stored (design §8:376), and nothing on RPC-only chains rereads the registry.

### B2. Product Q1 offers a latency choice that the confirmation defaults contradict
- **Claim** (report:90): the choice is "About 2 min (step 2 alone) or under ~1 min (needs step 3)"; also report:41: "~15–60 s on L2s".
- **Why it is wrong:**
  - The report's own defaults (report:67) put Ethereum at `latest − 20`, which is 20 × 12 s ≈ 4 min before the poll interval is added.
  - Sepolia holds **30 of the 52** (schema, chain) pairs (notes/current-ingestion.md:34), and the defaults name no testnet at all.
  - EAS Scan reads at `latest` with no depth (notes/eas-primary-sources.md:30).
  - So on most of today's data, step 3 is *slower* than the step 2 faster EAS Scan poll (~1–3 min), unless the depth on Sepolia and Ethereum is cut. Linea `latest − 20` (~40 s) and Scroll (~1 min) are also above "under ~1 min".
- **Why it matters:** this is the report's chief decision for the human, and the options as written are wrong. The depth defaults also trade latency against correctness, so they belong in the product question rather than in a "decision (mine)".

## Important

### I1. Per-chain advisory locks exhaust the pg pool and deadlock
- **Claim** (report:60): "a per-chain timer every ~15 s, under its own per-chain advisory lock".
- **Why it is wrong:** `runExclusively` holds a dedicated pool client for the whole run (jobs.ts:18, 29). The pool uses pg's default `max` of 10 (db.ts:6 sets none). With 21 chain timers, or even 10 of them firing at once, plus the sync, discover and reprocess sessions, every client is held by a lock session. Each run's inner `pool.query` then waits for a client that never frees. pg's default `connectionTimeoutMillis` is 0, so it waits forever, and HTTP reads starve too.
- **Fix:** use one RPC job that loops over chains under one lock, or short `pg_try_advisory_xact_lock` transactions, or size the pool explicitly.

### I2. The "≤ ~11 min" latency is a typical case, not a bound
- **Claim** (report:7).
- **Why it is wrong:**
  - A tick that finds a run in progress starts nothing (main.ts:29-32, scheduler.ts:9-11). A run longer than 10 min therefore pushes the next run out to the following tick, so the gap reaches ~20 min or more.
  - Chains are synced one after another under one lock (sync.ts:33-41).
  - `postWithRetry` makes up to 3 attempts with 1 s and 2 s waits (eas-scan.ts:113-129). Its `fetch` has **no timeout or AbortSignal** (eas-scan.ts:122), so a hung endpoint can hold the global lock for undici's default header/body timeouts (300 s each) on every attempt.
- **Also:** "up to ~24 h when its schema is new" also applies to an *already stored* schema first used on another chain. Sync iterates `schema_chains` for the chain (sync.ts:91-94), and that entry is added only by daily discovery (discovery.ts:44).
- **Consequence for step 2** (report:57): it keeps one global lock at a 1-min interval with no fetch timeout. One stalled endpoint then stalls every chain. Add a request timeout before shortening the interval.

### I3. Same-second cursor gap (report:34): real and correctly narrow, but the evidence and the fix need detail
- **The interleaving.** The open-source indexer is single-writer: `update()` is guarded by `running` (start.ts:16, 25-37), and log windows run one after another. Within a window, `timeCreated: dayjs().unix()` is stamped per row inside a `Promise.all` (utils.ts:218 and 429-431), then the whole batch commits in one `createMany` (utils.ts:445-448). A batch is therefore visible atomically, and the next batch's stamps are ≥ the previous commit's second.
- **So a skip needs exactly this sequence:**
  1. Batch k commits within second T, and its max (T, 0xff…) on schema S is our last row read.
  2. Batch k+1 is stamped in the same second T, with a row on S whose uid is below 0xff….
  3. Our next query `(timeCreated, id) > (T, 0xff…)` (eas-scan.ts:60-61) skips that row forever.
- **Cross-second skips are impossible** under the open-source code. The claim holds only if the hosted EAS Scan runs one writer per chain, which is technical Q4 and should be flagged as the dependency.
- **The overlap fix works.** Re-read from `(cursor_time − overlap, '')` with `DO NOTHING`, as revocations.ts:28 does; an overlap of a few seconds suffices, and ≥ 60 s covers the observed batch. It has side effects to state:
  - (a) Design §9.2 step 1 ("strictly greater") must change.
  - (b) `storePage` writes the cursor per page (sync.ts:188-189), so a run that fails after an overlap page leaves the cursor *behind* its old value. Re-reading makes that harmless, but `Cursor`'s doc ("the last stored attestation", eas-scan.ts:40) is no longer true mid-run.
  - (c) Every run sends already-stored rows in the window to a fresh engine. Filter out stored uids first.
  - (d) An oversized row in the window repeats the 30→15→7→3→1 halving plus a no-data fetch (6 requests) on every run, and is then discarded by `DO NOTHING`.

### I4. Filtering `Revoked` by *indexable* schemas drops revocations the sweep covers
- **Claim** (report:60).
- **Why it is wrong:** the sweep reads all stored schemas on the chain, indexable or not (revocations.ts:18-19; ADR 0004 consequences; design §8:376: "The revocation sweep still covers it"). On RPC-only chains, revocations on a de-classified schema would never arrive. The `Revoked` filter must use every stored schema, so it needs a separate topic3 list or a second call.
- **Checked and correct:** `Revoked`'s topic3 is the schema UID (notes/eas-primary-sources.md:11).
- **Not stated:** `RevokedOffchain` cannot be filtered by schema, since its topics are revoker, data and timestamp. The report's exclusion of it is consistent with design §3 and §9.3. But slowing the EAS Scan backstop also slows the only path for offchain revocations (EAS Scan sets `revocationTime` from `RevokedOffchain`, eas-primary-sources.md:33).

### I5. The ingestion seam (step 1) is mis-shaped for both of its intended new callers
- **RPC.** One `eth_getLogs` window spans many schemas plus revocations, under one chain-level block cursor. A seam that takes "a batch for one (chain, schema) plus an optional cursor in the same statement" cannot commit that cursor atomically with all of it.
  - Writing `chains`' block cursor and writing `sync_state` are different SQL, so `ingest` must know the cursor's kind. That contradicts "ingest knows no source" (report:56).
  - The per-record fallback (sync.ts:142-147) writes a cursor per record, which has no meaning for a block cursor.
  - Simpler: keep cursors out of `ingest`. Commit the block cursor after the window. A crash then replays the window, which is idempotent.
- **Offchain submit (§9.3).**
  - A submitted record takes its *domain's* chain, with no `chain_mismatch` (ADR 0005, consequences). The chain check is therefore the caller's, not the seam's.
  - `signature_status` is hard-coded in SQL (sync.ts:183).
  - The upgrade to `verified` must move `updated_at` (design §8:390).
  - `ON CONFLICT DO NOTHING` returns nothing for an existing row, so "inserted or already present" needs a follow-up read.
- **YAGNI.**
  - A standalone "refactor, no behaviour change" sub-issue (report:82) whose `conflict policy` argument has no caller until v2 intake conflicts with CODING_STANDARDS.md:11-13 ("Every line answers a red test"; "One caller, one concrete function"; "Out of scope means absent").
  - Design §6 does name a pipeline, which permits the seam. Build it in whichever ticket brings the second real caller, and add the `verified` upgrade policy with the submit route.
- **Ordering.** The report contradicts itself: report:9 and 54-56 put step 1 "first", while report:83 says sub-issue 2 should "ship first".

### I6. `getAttestation` against a public load-balanced RPC at depth 0 can return the zero struct
- With `latest − 0` (report:67), a node behind the one that served the log returns an empty attestation. EAS's indexer loops on `UID === HashZero` for exactly this reason (utils.ts, around lines 170-181).
- **Fix:** specify `eth_call` at the log's `blockHash` (EIP-1898) with a retry. Otherwise the result is an exception or a bogus record.

### I7. The webhook rejection misreads docs/deploy.md
- **Claim** (report:48): "Webhooks lose events while our service is down or deploying, and there is no automatic deploy that could replay them (`docs/deploy.md`...)".
- **Why it is wrong:**
  - deploy.md:11 says the *Coolify dashboard* is tailnet-only, so *GitHub's* deploy webhooks cannot reach it. The service itself is public at indexer.decentralizedgeo.org and can receive provider webhooks.
  - "Lose events" is overstated. QuickNode pauses and resumes from where it stopped, Goldsky retries forever, and Alchemy retries for 10 min (notes/providers.md:30, 40, 48).
- **The conclusion still holds** on coverage (no provider covers Telos) and on needing our own poll anyway. Drop the deploy.md argument.

### I8. Missed or misstated conflicts with the glossary, design and user decisions
- **"Synced chain" is a user decision,** not just wording. See design §17 O6 (line 583) and §8:368: "each one with an EAS Scan endpoint is synced". It is also encoded in `checkChainConfig` (chains.ts:25-30) and in `WHERE synced` plus `eas_scan_url` in sync.ts:28, discovery.ts:25 and reprocess.ts:30/53. Revisiting O6 is a product question.
- **Origin.** The "Origin" bullet (report:72) is garbled ("I propose reusing `eas_scan` → no; I propose `chain`"). It also misses three facts:
  - `schemas.origin` already has CHECK `('eas_scan','registered')` (migrations/0001_init.sql:33), so a migration is needed for `origin` too. The sub-issues (report:84) name only `source`.
  - `registered` is reserved for "registered with the index" (GLOSSARY.md:205-217), so the onchain `Registered` event must not map to it.
  - `chain` as both a Source and an Origin value sits awkwardly next to Type `onchain`; `rpc` is less ambiguous.
- **Other text the RPC source makes untrue** (not listed in the report):
  - design §9.3 step 3: "(The index has no RPC client, so 'registered onchain' is established through EAS Scan.)"
  - design §8:368: "`eas_address` is used only to verify offchain signatures"
  - design §3 non-goal: "ingests afresh from EAS Scan"
  - deploy.md:61: "every onchain record and schema is fetched again from EAS Scan, so a lost or reset database refills itself". This is false for RPC-only chains unless an RPC backfill exists (see B1).
  - GLOSSARY "Unfetchable": "EAS Scan could not return".
- **"First writer wins"** (report:71) makes a record's exposed `source` depend on a race. It is harmless only if no consumer filters by `source`. Ask.

### I9. RPC request and cost figures are undercounted
- The registry `Registered` log is on another address with no topic3, so it needs a second `eth_getLogs` per poll. EAS's indexer makes two calls (utils.ts, `getAndUpdateAllRelevantLogs`).
- Each `Attested` log adds a `getAttestation`.
- Alchemy Free caps `eth_getLogs` at 10 blocks (rpc-semantics.md:48). Arbitrum at ~0.25 s blocks means ~6 calls per 15 s poll on that chain alone.
- The "68 requests, 11–22 s" scan (report:48) relied on Arbitrum's own endpoint allowing 10,000,000-block ranges (2026-11-18 research:82). A backfill against a 10k-block cap would need orders of magnitude more requests. That matters once B1 adds backfills.

### I10. EAS 0.26 deployments: the plan does not say how it handles them
- `Registered` on 0.26 carries only the UID (report:32), so "classify new schemas at once" (report:62) needs a `getSchema(uid)` `eth_call` on those chains.
- Which chains run 0.26 is not stated. Ethereum and Sepolia (the main data chain) are likely among them; unverified.
- The 0.26 `getAttestation` ABI is also unverified.

## Minor

- **§2.1 references.** All check out except "Cursoring … `src/sync.ts:89-100`": that is the cursor *read*; the write is sync.ts:188-189. "Load today" omits that Polygon Amoy, Scroll Sepolia and Ink Sepolia also hold no schema: their discovery fails on 5xx, so only 10 chains are actually synced. RPC would reach those too, which strengthens product Q2.
- **Confirmation defaults (report:67).** "`latest − 0` with a 2-block margin" contradicts itself.
- **Reorged UIDs (report:50).** "Does not come back under the same UID" overstates it. The UID hashes the block `time`, and a re-inclusion in a block with the same timestamp yields the same UID. Say "may not".
- **Product Q2 (report:91).** "7 known attestations" covers Arbitrum Sepolia only. Unichain and Blast were never scanned.
- **Table C (report:42).** It omits OP Sepolia, which is wss-via-dRPC only (providers.md:110).
- **topic3 OR-list size.** Provider and geth caps on OR-lists are unverified. They are fine at 33 UIDs, but state it as unverified.
- **ADR 0003 and `info`.** ADR 0003 asks for engine `info` before each run. At 15 s × 21 chains, ask only when logs arrive; say so, to square it with tech Q5.

## Product vs technical split

- **Technical Q3 is a product question.** Whether a reorg orphan is kept or flagged decides what consumers see, and it falls under ADR 0003, which the user decided.
- **The confirmation depth per chain is product-facing** (see B2).
- **Missing product questions:**
  - Revisit O6: may a chain without an EAS Scan endpoint be "synced"?
  - Are testnets, Sepolia above all, inside the latency target?
  - Is it acceptable that RPC-only chains do not refill from EAS Scan after a database reset (deploy.md: no backups)?
  - Does anyone filter on `source`?
- **Missing technical questions:**
  - Cursor granularity and start blocks (B1).
  - Lock and pool design (I1).
  - Request timeouts (I2).
  - 0.26 handling (I10).
  - Handling `Registered` and `Attested` in the same window (B1.1).
