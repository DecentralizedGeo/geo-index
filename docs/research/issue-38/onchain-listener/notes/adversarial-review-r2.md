# Adversarial review, round 2 (faster EAS Scan sync)

Reviewed: `report.md` (round 2) against `src/{main,scheduler,jobs,sync,eas-scan,revocations,discovery}.ts`, `src/app.ts:30-60,480-530`, `test/support/fake-eas-scan.ts`, `test/service/{sync-cursor,job-locks}.test.ts`, ADR 0003/0004, design §4, §9, §10.3, §14, `docs/deploy.md`, `notes/current-ingestion.md`, `notes/eas-primary-sources.md`, and `eas-indexing-service` @ 9490bfa (`start.ts`, `utils.ts`, `graph.ts`, fetched with `gh api` on 2026-12-04).

## Blocking

**B1. The overlap re-reads every pair's tail on every run, forever, not "only pairs with attestations in the last 120 s" (§3 item 3, Cost).** The window is `cursor_time − 120`, and `cursor_time` is the last stored row's `timeCreated`, which is the schema's history, not wall-clock time. `(cursor_time − 120, '')` always includes the cursor row itself. So every one of the 52 pairs gets a non-empty first page with `data` every minute, plus one dedupe `SELECT` per pair. That holds even for a pair idle for months.
- A pair whose last 120 s of history holds 30 or more rows (bulk or `multiAttest` ingestion; same-second clusters exist in the fixtures, `sync-cursor.test.ts:13-15`) makes 2 or more extra page requests every run, indefinitely.
- A tail row that once needed halving or the `unfetchable_data` fallback replays the whole cascade (30→15→7→3→1→no-data, 6 requests, `eas-scan.ts:73-80`) every minute, indefinitely. "Dropped like any other" is true of storage, not of request cost.
- Fix options: apply the 120 s overlap only while `cursor_time > now − 120 − skew margin`, and otherwise start at `(cursor_time, '')`. Or read the overlap ids without `data`, then fetch only the missing rows.

**B2. Loop cursor and persisted cursor are conflated (§3 item 3, AC 3).** "The cursor never moves backward" must apply only to the stored `sync_state`. Inside `syncChain` (`sync.ts:100-106`), the loop cursor must advance to the last *fetched* row of each page, including pages whose rows were all dropped.
- If the loop instead took max(stored, page last), a busy window would jump straight to the stored cursor and never re-read the rows right behind it. Those are exactly the gap rows.
- If a page whose rows were all dropped writes no cursor, the repair path in §3.3 (delete `sync_state`, re-sync) leaves the cursor at the last *new* row. Every later run then re-reads all the history after it. Every page must write `max(stored, last fetched)`.
- The single statement can do that: `ON CONFLICT … DO UPDATE SET … WHERE (sync_state.cursor_time, sync_state.cursor_id) < (excluded.cursor_time, excluded.cursor_id)`.
- No AC covers "a missing row after 30 or more stored rows in the window is still found".

## Important

**I1. The §2.2 model omits a second writer.** v1 indexes EAS Scan's offchain rows (design §9.2; 26 on indexable schemas, fixtures `base-sepolia-proofmode-page-2`, `sepolia-0x3902cc7b-page-1`). The open-source indexer never creates offchain attestations: `utils.ts` has no such path. They arrive through the hosted service's own upload path (`graph.ts` exposes admin `createOne/ManyAttestation`), concurrent with the log batches. So the claim that there is only "one way to skip" a row is incomplete. 120 s likely still covers single-row inserts, but say so.

**I2. Which overlap is needed, as I checked it.** In `createAttestationsForLogs` (`utils.ts:403-456`), rows are stamped (`dayjs().unix()`, `:218`) inside `Promise.all` with p-limit 20, at different times. The batch then commits with one `createMany`. `update()` is guarded by `running` (`start.ts:25-37`), so batches run one at a time. Under an atomic `createMany` the report's conclusion holds. But the minimum fix is `(cursor_time, '')` with no seconds subtracted at all: resetting `id` to `''` alone closes the same-second gap. If Prisma splits a large `createMany` into several statements (more than about 1,900 rows, by the bind-parameter limit) without a transaction, rows in a later chunk can carry *lower* stamps than an already-visible chunk. The needed overlap is then the batch build duration, which is seconds to tens of seconds during catch-up. 120 s covers both cases. The "1 s" rationale is wrong in both directions.

**I3. Timeout × body read (§3 item 2, technical question 2).** The 15 s signal also aborts `response.json()`, which runs *outside* `postWithRetry`. In `fetchAttestationPage`, `.catch(() => undefined)` (`eas-scan.ts:75`) turns that abort into "too large → halve". A trickling endpoint can then take 6 × 15 s = 90 s per page and store each row as `unfetchable_data`. That is a slow network passed off as an oversized row. Catch only `SyntaxError`, and rethrow `AbortError` and `TimeoutError`. Technical question 2 says the opposite of what this code would do: a slow body *does* reach halving. The signal must also be created per attempt, not once per `postWithRetry` call. `fetchSchemas`, `fetchRevocationPage` and `fetchAttestationData` would throw on a body abort with no retry. Also, "fetch has no timeout" is not quite right: undici's default dispatcher has 300 s headers and body timeouts, so the worst case is about 15 min per request, not an endless stall.

**I4. Backoff solves a problem sync does not have today (§3 item 4).** The three failing endpoints (Polygon Amoy, Scroll Sepolia, Ink Sepolia) hold no stored pair (`current-ingestion.md:34-36`). Sync never requests them (`syncChain` returns false before any fetch), and their `last_sync_error` comes from discovery. "About 150 failing runs a day, not 1,440" does not apply today, and the arithmetic is off anyway: capped at 30 min, that is 48 runs a day, or about 144 *requests* at 3 attempts each.
- The code cannot tell a timer run from an admin run: the timer calls `jobs.sync()` and the unscoped admin route calls `jobs.sync({chain: undefined, schema: undefined})` (`app.ts:38,510`). A flag is needed.
- An unscoped `POST /admin/sync` would silently skip chains in backoff and still answer 204. That conflicts with design §10.3.
- Backoff must also say whether engine or DB errors count. A DB error would back off a healthy endpoint.
- The design names "requests retry with backoff" (§9.2), not per-chain run backoff. Under YAGNI, keep the timeout and drop backoff until a synced chain actually fails. The timeout alone bounds a hung chain to about 48 s.

**I5. The ACs do not fit the existing harness.**
- `hold()` holds *every* request on every chain (`fake-eas-scan.ts:20-24`), not one chain, so AC 4 needs a fake change. With a 15 s constant, AC 4 takes about 48 s, so the timeout must be injectable, which is a test-only option.
- AC 2's alternative, "unchanged `updated_at`", already passes on today's code (`ON CONFLICT DO NOTHING`, `sync.ts:186`), so it cannot go red. Counting spawns needs a new stub engine.
- AC 2 and AC 3 assert the stored `sync_state` cursor, which no interface exposes. That breaks "Tests cross a seam". Assert the request variables the fake receives instead.
- AC 5's injected clock and AC 6's default constants in `main.ts` are not behind any tested seam.
- Existing fixtures use recorded requests matched by deep equality on their variables (`fake-eas-scan.ts:110`). Every second-run request (`base-sepolia-proofmode-after-cut`) changes under the overlap, and so do first runs unless `0 − 120` is clamped. They need re-arranging, and the scope does not count that work.
- AC 8 needs the reconciliation script moved into the repo, which "In: items 1–5" leaves out.

## Minor

- §3 options says "EAS Scan's own 60 s tick is the floor", and item 3 says "twice EAS Scan's 60 s polling tick". The indexer also runs on `provider.on(filter) → go()` (`start.ts:68-72`), and the measured lag is 0–1 s typical (`eas-primary-sources.md` §5), so 60 s is a ceiling, not a floor. The same goes for "10–12 min" today.
- §3 item 6 says "about 24 discovery classify batches a day". Discovery spawns `engineInfo`, a reclassify batch, and one `classifySchemas` per chain reached (`discovery.ts:22-35`): about 20 spawns per run, about 480 a day.
- AC 5 writes `POST /admin/sync {"chain": …}`, but the route takes a query string (`?chain=`, `app.ts:500-506`).
- The 20–30 s run estimate is plausible from quiet timings (Sepolia's 30 pairs at 0.37 s ≈ 11 s, Base Sepolia's 5 at 0.86 s ≈ 4 s, plus 10 revocation pages), but B1 makes most first pages carry data. Retime with tail rows. A start-up backfill of 1,745 rows on an empty DB is about 60 or more pages plus 52 closing requests ≈ 1–2 min, which skips a tick or two. That is harmless, but say so.
- ADR 0003 is not breached: the dropped rows are already stored, and the filter is keyed by `(chain_id, uid)` (ADR 0005). After filtering, `storePage`'s per-record retry must index the *filtered* page (`sync.ts:142-147` uses `page[i]`).
