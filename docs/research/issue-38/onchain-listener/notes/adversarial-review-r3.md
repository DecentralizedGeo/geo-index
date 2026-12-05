# Adversarial review, round 3 (the gated overlap)

Scope: `report.md` §3 item 3 and acceptance criteria 1–4 only. Read against `src/{sync,eas-scan,scheduler,main,engine}.ts`, `migrations/0001_init.sql` (`sync_state`), `test/support/fake-eas-scan.ts`, `compose.yaml` and `notes/adversarial-review-r2.md`.

## Is the window itself right?

Yes, for a single read. Say a read at EAS Scan time R stores cursor A, stamped T_A ≤ R. Row B is missed only if B commits after R. Under the 120 s assumption, T_B ≥ commit − 120 > R − 120 ≥ T_A − 120. So B always falls strictly inside `(T_A − 120, '')`. A row stamped just before T_A − 120 must already have been visible at R. A run that fails mid-pair is also safe: each page's stored cursor covers only rows that were read in order.

## Blocking

**B1. The gate asks about the wrong thing.** The overlap has to run at least once after `cursor_time + 120 s` has passed. The gate instead asks whether `cursor_time` is near our clock. Any stretch of 10 min or more with no successful run of the pair, starting right after an attestation, therefore loses B for good. Example:
1. A run at T + 5 s stores A at T.
2. B, stamped T − 30 s with a lower id, commits at T + 60 s.
3. The pair then gets no successful run until T + 11 min, for any of these reasons:
   - a deploy or restart;
   - a Postgres outage;
   - the chain failing every run, from 502s or 48 s timeouts;
   - an engine `info` failure, which aborts every run;
   - a lock left by a hung run.
4. At T + 11 min the gate is shut, so the run uses strict `>`, and B is skipped for good.

"At least eight runs" counts ticks. It does not count successful runs.

Fix: use the `sync_state.last_run_at` column, which exists and is unused.
- When a pair's loop completes, set it to the time that pair's first request was sent.
- Overlap while `last_run_at IS NULL OR last_run_at < cursor_time + 120 s + skew` (skew of about 60 s).
- That drops the 10-min constant. An idle pair still stops re-reading after one run, and downtime no longer matters.

## Important

**I1. Clock skew.** `timeCreated` uses EAS Scan's clock, and `now` uses ours. If our clock runs ahead, the window shrinks by that amount. Fix: B1's skew term makes the margin explicit. EAS Scan's own "now" cannot be observed cheaply on a quiet chain, so do not try to compare against it.

**I2. A long pair loop eats the margin.** The window is measured from the last page's cursor. A pair whose loop runs for more than about 110 s can leave B outside the next overlap. That happens when it keeps getting full pages while timeouts and retries slow each request. Fix: subtract the loop's duration as well. Alternatively, record this limit next to technical question 1.

**I3. Acceptance criteria 1–2 cannot go green with recorded stamps.** The Base Sepolia rows are months old, so the gate never opens. Fix: rewrite `timeCreated` in the served rows relative to `Date.now()` at test time, and say so in the fixtures README. A test of the downtime case needs either an injected `now` that the spec names, or the B1 gate.

**I4. Acceptance criterion 3 has nothing to observe.** Served rows answer every request, and the fake has no request log. Fix: add a request log to the fake. Label criteria 3 and 4 as regression guards, since both already pass on today's code.

## Minor

- **Rows with a NULL cursor.** `(NULL, NULL) < (…)` evaluates to NULL, so a `sync_state` row whose cursor was nulled would never advance. Fix: add `sync_state.cursor_time IS NULL OR` to the WHERE.
- **Id ordering.** Ids are lowercase hex in all 547 recorded ids, so `en_US` order matches the fake's JavaScript `<` today. Fix: add `COLLATE "C"` to the comparison anyway.
- **Dropping stored rows is sound,** since data is immutable and the sweep handles revocations. Three conditions:
  - The end-of-pair test keeps using the length of the page as fetched.
  - A page left empty after the drop skips the engine but still writes the cursor.
  - The fallback indexes the filtered page.
