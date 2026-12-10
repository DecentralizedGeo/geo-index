# Onchain listener: faster EAS Scan sync (round 2, gate revised in round 3)

Workstream `onchain-listener`, issue #38 item 5. Research only.

This round narrows scope to the human's answers, relayed on 2026-12-04:

- About 1–3 min of latency is enough.
- EAS Scan stays the only source, and design O6 stands.
- The RPC source becomes a separate research issue.
- The ingestion seam moves to `offchain-onboarding`.

Round 1 is in [rounds/round-1.md](../rounds/round-1.md). The notes are in [notes/](../notes/).

## 1. Summary

- **One issue: faster EAS Scan sync.**
  - Sync every 1 min (today 10) and discovery every hour (today daily).
  - A 15 s timeout on each EAS Scan request. A timeout fails the chain for that run instead of being mistaken for a page that is too large.
  - A **120 s cursor overlap, used until a pair has been read since its last possible late row**, which closes a confirmed same-second skip.
- **Latency:** a new attestation then reaches the index in about 1–3 min, and a schema newly used on a chain in about 1 h.
- **Cost:** at most ~62 small GraphQL requests per minute, the same requests a run makes today, every minute instead of every 10. No pair re-reads old history, and rows already stored never reach the engine.
- **The RPC log source** is recorded as a separate research issue, not ready-for-agent: [notes/rpc-research-issue.md](../notes/rpc-research-issue.md).
- **Open:** 0 product questions. 2 technical questions, each with a decision taken.

## 2. Findings

### 2.1 Today (detail: [notes/current-ingestion.md](../notes/current-ingestion.md))

- **Schedule:** sync every 10 min, discovery and reprocess daily (`src/main.ts:33`), driven by `setInterval` (`src/scheduler.ts:22`).
- **Locking:** one advisory lock per job across all chains (`src/jobs.ts:16-27`). A tick that finds a run still going starts nothing (`src/scheduler.ts:9-11`). There is no time budget (`src/main.ts:29-32`).
- **Chain loop:** chains are synced one after another, and a failing chain is recorded and skipped (`src/sync.ts:33-41`).
- **Requests:** `postWithRetry` makes 3 attempts, with 1 s and then 2 s backoff (`src/eas-scan.ts:113-130`). It passes no `signal`, so only Node's own fetch defaults (300 s) bound a hung endpoint.
- **Body parsing:** `fetchAttestationPage` reads the body outside the retry loop and treats *any* parse failure as a page that is too large, which it halves (`src/eas-scan.ts:75`).
- **Cursor:** one cursor `(timeCreated, id)` per (chain, schema), compared with strict `>` (`src/eas-scan.ts:60-61`). It is read at `src/sync.ts:89-100` and written in the same statement as the records (`:188-189`), which use `ON CONFLICT DO NOTHING` (`:186`).
- **Typical latency today:** 10–12 min. Discovery adds up to 24 h for a schema not yet stored on that chain.

### 2.2 The cursor gap ([notes/eas-primary-sources.md](../notes/eas-primary-sources.md); [notes/adversarial-review-r2.md](../notes/adversarial-review-r2.md) I1–I2)

- **How the open-source EAS Scan indexer writes rows** (`eas-indexing-service` @ 9490bfa, `utils.ts:119,218`, `start.ts`):
  - Its log batches run one at a time.
  - Each row's `timeCreated` is stamped with wall-clock time as the row is built.
  - The batch is committed by one `createMany` at the end.
- **The hosted service also writes offchain rows by a second path**, which is not in the open-source repo and which v1 indexes. So two writers can interleave.
- **How a row is skipped:**
  1. We read a row `(T, id_high)` and store it as the cursor.
  2. Afterwards a row stamped in the same second commits with `id_low < id_high`. This can be another batch or the offchain writer.
  3. Our strict `>` never returns it.
- **What overlap closes it:** a row can land behind our cursor only within the time between its stamp and its commit.
  - If every writer commits atomically within a second or so, re-reading the cursor's own second suffices.
  - If a large batch is split into several commits, the overlap must cover the batch's whole build time.
  - 120 s covers both cases with margin. The round's earlier "1 s" covered neither.
- **Measured:** a count reconciliation over all 33 schemas and 52 pairs compared EAS Scan's `aggregateAttestation { _count }` with the index's `record_count`. It found **1,745 = 1,745** ([notes/reconcile-counts.mjs](../notes/reconcile-counts.mjs), run 2026-12-04: 52 requests, about 10 s). The gap is real but has not occurred yet. A tenfold tighter cadence makes it likelier.

### 2.3 Run cost at a 1-min cadence (measured 2026-12-04)

- **Request times:** a quiet attestation-page request takes 0.1–0.9 s (Base 0.11 s, Sepolia 0.37 s, Base Sepolia 0.86 s).
- **Run time:** 52 pairs, about 10 revocation pages and an engine `info` spawn add up to roughly 20–30 s per run.
- **Failing endpoints:** the three testnet endpoints that fail today (502) hold no stored pairs, so sync never calls them; only the hourly discovery does.
- **Start-up:** a first backfill on an empty database takes about 1–2 min, so the first tick after start is skipped. That is harmless.
- **Rate limits:** EAS Scan documents none and asks for no key.

## 3. Recommendation: the faster-sync issue

All values below are my decisions. They are constants in code, as today's are, except the one test option in item 2.

1. **Intervals** (`src/main.ts:33`):
   - `sync: minute`, `discover: hour`, `reprocess: day` (reprocess unchanged).
   - The revocation sweep stays inside sync. Its 3,600 s re-read is idempotent (`src/revocations.ts:45`).
   - Below 1 min there is no gain: EAS Scan's indexer polls every 60 s and also wakes on new logs (lag measured at 0–60 s).
2. **Request timeout.**
   - `postWithRetry` passes `signal: AbortSignal.timeout(requestTimeoutMs)`, with a default of 15,000 ms. The signal also covers reading the body.
   - A timeout inside the request counts as a failed attempt, so the existing retries apply. The worst case is about 48 s before the chain is given up for that run, with `last_sync_error` recording the timeout.
   - **`fetchAttestationPage` halves only on a `SyntaxError`** (`src/eas-scan.ts:75`). A timeout or abort while reading the body now fails the chain for the run. Today it would be mistaken for a page that is too large, and the chain would end with rows stored as `unfetchable_data`. That is a latent bug the timeout would otherwise trigger (review I3).
   - `requestTimeoutMs` is an `AppOptions` field the tests set, for example to 200 ms. This issue names it, so it meets CODING_STANDARDS ("arrives when the spec names it").
   - Why 15 s: the slowest quiet request measured 0.86 s. Pages near the ~114 KB cut-off (design §4) are untimed (technical question 2).
3. **Cursor overlap, gated on recency.** For each pair:
   - **When to overlap (revised after review r3, B1):** the gate is "has this pair been read since every late row could have landed". `sync_state.last_run_at` exists but is unused (`migrations/0001_init.sql:84-92`). Each completed pair loop sets it to the wall-clock time at which that loop *started*. The first query starts at `(cursor_time − 120 s, '')` when `last_run_at IS NULL OR last_run_at < cursor_time + 180 s`; otherwise it starts at the stored cursor, with the strict `>` as today.
     - 180 s is the 120 s overlap plus 60 s for skew between EAS Scan's clock and ours.
     - Using the loop's start time also covers a long loop (review r3, I2).
     - A pair stays in overlap mode until one loop completes after the cursor's last possible late commit. Deploys, outages, chain failures and held locks therefore cannot age a row out of reach, as a wall-clock gate could.
     - Idle pairs, which are almost all of them, re-read nothing.
     - Every existing pair (with `last_run_at` NULL) overlaps once after deploy.
   - **The loop cursor advances to the last fetched row on every page,** even a page whose rows were all stored already, so paging through the overlap ends.
   - **The stored cursor is written as the greater of stored and last fetched,** in the existing single statement (`ON CONFLICT … DO UPDATE … WHERE sync_state.cursor_time IS NULL OR (sync_state.cursor_time, sync_state.cursor_id COLLATE "C") < (excluded.cursor_time, excluded.cursor_id)`).
     - A page left empty after the drop skips the engine but still writes the cursor.
     - The end-of-pair test uses the fetched page's length, not the filtered page's.
     - When the loop ends, `last_run_at` is written, with an empty fetch included.
   - **Rows already stored are dropped before the engine,** by one `SELECT uid … WHERE chain_id = $1 AND uid = ANY($2)` per page. Re-read rows therefore cost no engine spawn and never touch `updated_at`. ADR 0003 holds, since each was already stored once.
   - Halving, the `unfetchable_data` single-row fallback and the per-record retry in `storePage` are unchanged. They now run only on rows not yet stored.
   - **Cost:**
     - Only a pair with a new row re-reads anything: at most its last 120 s of rows, usually for about 3 runs, until a loop starts 180 s after the cursor.
     - Each pair gets one extra small `UPDATE` per run for `last_run_at`.
   - **If the hosted EAS Scan differs** (writers that commit more than 120 s after stamping), the cheap check is the count reconciliation (§2.2), run once after deploy.
     - A mismatch on a pair is repaired by deleting that pair's `sync_state` row and running `POST /admin/sync?chain=…&schema=…`. That is idempotent, and with the greater-of write the cursor ends at the head.
     - A scheduled reconciliation is not built now (YAGNI): there is no mismatch today.
4. **Lock and skipped ticks: unchanged.**
   - A normal run of 20–30 s ends before the next tick.
   - A run slowed by a hung endpoint can take up to about 1.5 min. The next tick then starts nothing, and that minute's latency is about 2 min, within target.
   - Discovery and reprocess hold their own locks and can overlap a sync, as today.
   - `POST /admin/sync` will answer `409 run_in_progress` more often, during roughly 40% of each minute.
5. **Engine spawns:**
   - Sync spawns about 1,440 `info` runs a day, one per run (`src/sync.ts:31`), plus one `process` run per page that has new rows.
   - Discovery spawns about 480 a day: the `info` call, the reclassify batch and one classify batch per chain, each hour.
   - Each spawn takes milliseconds (design §4), so this is negligible.

**Considered and dropped:**
- **An event-driven trigger:** EAS Scan has none.
- **A faster interval without the overlap:** raises the odds of a skip.
- **An ungated overlap:** it re-reads every pair's tail every run forever (review r2, B1).
- **A gate on our wall clock against `cursor_time`:** it loses rows after downtime (review r3, B1).
- **Re-reading the overlap as ids only:** an extra request per pair per run. The gate is cheaper.
- **Per-chain backoff for 5xx endpoints:** the failing endpoints hold no pairs. The timer and an unscoped admin sync cannot be told apart in code (both call `jobs.sync({})`, `src/app.ts:38,512`), and nothing names it (YAGNI, review I4).
- **A lock per chain:** not needed at 20–30 s per run.

**Doc changes this brings (for `docs-tightening`):**
- `docs/deploy.md`:
  - Change the cadence line to "sync every minute, discovery hourly, reprocess daily".
  - Add the reconciliation check and the `sync_state` repair to "Checking a deploy".
- Design:
  - §9.1: discovery runs hourly.
  - §9.2 step 1: add the gated overlap, the drop of stored rows and the greater-of cursor write.
  - §9.2 step 7: drop "or the run's time budget is used", which the code already lacks.
  - Requests: add the 15 s timeout.
  - §14: record the values.
- The comment at `src/main.ts:29-32`.
- No glossary or ADR change.

## 4. Proposed scope

**In:** items 1–3 above, their tests, and rearranging the recorded fixtures that the new first-page request changes. The doc changes go to `docs-tightening`.

**Out:**
- The RPC log source, chains without EAS Scan and per-chain listener state (all in the research issue).
- The ingestion seam (`offchain-onboarding`).
- A scheduled reconciliation, endpoint backoff and outbound push.
- Moving the reconciliation script into the repo.

**Breakdown:** two issues.
- **One ticket:** *Sync onchain attestations within minutes: faster EAS Scan sync with a safe cursor.* Splitting out the timeout would leave the 1-min cadence exposed to hung endpoints in between.
- **A linked research issue, not ready-for-agent, owned by the human:** *Research: an RPC log source for onchain attestations.*

**Acceptance criteria.** All are service tests against `test/support/fake-eas-scan.ts`, driven through the admin routes and asserted through the read API, except those marked.

1. **Same-second gap** (red on today's code). Arranged from recorded Base Sepolia ProofMode rows, beside `sync-cursor.test.ts`, with the arrangement noted in the fixtures README. The served rows' `timeCreated` is set relative to `Date.now()`, because the recorded stamps are months old (review r3, I3).
   - The first sync stores row A at `(T, 0x9…)`.
   - The fake then also serves row B at `(T, 0x1…)`.
   - After a second sync, `GET /v1/record/{B}` answers 200.
2. **Gap after downtime** (red on a wall-clock gate): as in 1, but the second sync runs only after the pair's earlier run fails (`fail()` on that chain). B is still stored by the first sync that succeeds.
3. **Gap behind a full overlap:** as in 1, but with 31 or more stored rows inside the overlap ahead of B. B is stored after the second sync.
4. **Idle pair** (regression guard): when a pair's cursor is old and its last run started more than 180 s after the cursor, a sync makes the same attestation-page request as today. This needs a request log added to the fake.
5. **No reprocessing of re-read rows** (regression guard): after a second sync whose overlap returns only stored rows, each record's `updated_at` and issues are unchanged.
6. **Timeout:** with `requestTimeoutMs` set to 200 and one chain held unanswered, a sync returns 204. That chain's `last_sync_error` on `GET /v1/chain/list` names the timeout, and the other chain's records are stored in the same run. This needs `hold()` in the fake extended to take a chain id.
7. **Timeout while reading the body** stores no `unfetchable_data` record: the page is not halved, and the chain's error is recorded.
8. **Schedule:** the default schedule is 60 s, 3,600 s and 86,400 s. The existing job-lock tests pass.
9. **Gate:** `mise run check` passes.
10. **Manual, after deploy:**
   - Running `notes/reconcile-counts.mjs` shows equal counts on every pair.
   - `GET /v1/chain/list` shows `last_synced_at` within 2 min on every chain whose endpoint is up.

## 5. Unknowns and questions

**Product questions:** none open. The human answered the latency target, chains without EAS Scan, and O6. The RPC dependency, freshness consumers and testnet weighting are recorded as open in the research issue.

**Technical questions** (each has a decision; the PM can overrule):
1. **Does the hosted EAS Scan stamp and commit within 120 s on both writers?** It cannot be confirmed from outside. *Decision:* the gated 120 s overlap plus a one-off reconciliation after deploy. A mismatch reopens this.
2. **How long do the largest EAS Scan pages take?** Untimed. *Decision:* 15 s. A page that times out on all three attempts fails its chain for the run, and the next run tries again. If real large pages turn out to need longer, the implementer raises the constant; halving on timeout is not added.

## 6. Confidence and what was verified

- **Verified by me:**
  - Every `file:line` in §2.1 and §3.
  - Live request timings on 7 endpoints.
  - The count reconciliation (1,745 = 1,745).
  - `/admin/sync` takes a query string (`src/app.ts:502-511`).
  - The fake EAS Scan has `fail()`, `hold()` and served rows (`test/support/fake-eas-scan.ts:13-26`). `hold()` holds every chain today.
- **Adversarial review (Opus, high effort)**, [notes/adversarial-review-r2.md](../notes/adversarial-review-r2.md), read the open-source indexer @ 9490bfa. It found 2 blocking and 5 important issues, all addressed:
  - B1: the overlap is gated.
- **Third pass (Opus), [notes/adversarial-review-r3.md](../notes/adversarial-review-r3.md), on the gate alone:** it found that a wall-clock gate loses rows after 10 min with no successful run. The gate now uses `last_run_at` with a 60 s skew allowance. The NULL cursor, the `COLLATE "C"` ordering, the criteria that could never pass and the missing request log are also fixed.
  - B2: the loop cursor and the stored cursor are split.
  - I1, I2: second writer and overlap reasoning.
  - I3: halve only on `SyntaxError`.
  - I4: backoff dropped.
  - I5: criteria reworked to cross seams.
  - Its minor points (the discovery spawn count, the query string, the 60 s "floor") are fixed.
- **Not verified:** the hosted EAS Scan's internals; large-page timings; days of running at the new cadence. The `last_run_at` gate came from the third review's fix, and was not reviewed again.
