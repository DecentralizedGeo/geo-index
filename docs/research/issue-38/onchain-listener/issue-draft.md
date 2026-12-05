# Issue drafts: onchain-listener (issue #38, item 5)

Two issues. Do not post until the human approves.

- Issue 1 is proposed with the labels `enhancement` and `needs-triage`.
- Issue 2 is proposed with `enhancement` and `needs-triage`, plus `ready-for-human` if the human agrees. It is research for the human, not an agent ticket.
- Issue 2 links to issue 1. There is no blocking edge between them, and none with the other #38 issues.

Source: [report.md](report.md) (rounds 1–3). Before posting: the relative links to `notes/` and `docs/research/` resolve on GitHub only once this folder is committed to `main`. Commit it first, or rewrite them as absolute `https://github.com/DecentralizedGeo/geo-index/blob/main/...` links.

---

## Issue 1

**Title:** Sync onchain attestations within minutes: faster EAS Scan sync with a safe cursor

Part of #38 (item 5).

### Problem and motivation

- **Slow arrival.** A new onchain attestation reaches the index typically 10–12 min after it is mined. A schema newly used on a chain waits up to 24 h.
  - Sync runs every 10 min (`src/main.ts:33`), on top of EAS Scan's own polling delay of up to 60 s.
  - Discovery runs daily.
- **A hung endpoint can stall every chain.** EAS Scan requests have no timeout (`src/eas-scan.ts:122`), so one endpoint that never answers holds up the whole run.
- **The sync cursor can skip a row for good.** EAS Scan stamps `timeCreated` with its own clock when it builds a row, and commits the row later. A row stamped in the same second as our cursor, with a lower `id`, can commit after we read, and our strict `(timeCreated, id) >` cursor never returns it.
  - It has not happened yet: a reconciliation on 2026-12-04 found 1,745 rows on EAS Scan and 1,745 records in the index.
  - Polling ten times as often makes it likelier.

### Users and use cases

- **API consumers** (dashboard ETL, MCP, third parties using `updated_since`): they see a new attestation within a few minutes.
- **Attesters:** they confirm their attestation is indexed shortly after making it.
- **Operators:** one failing endpoint no longer delays every other chain.

### Goals and non-goals

**Goals:**
- A new onchain attestation is indexed within about 1–3 min of being mined.
- A schema newly used on a chain is indexed within about 1 h.
- No row is skipped because of how EAS Scan stamps and commits rows.

**Non-goals:**
- Reading from the chain over RPC (see issue 2).
- Chains without an EAS Scan endpoint (design O6 stands).
- Pushing changes out to consumers.
- A scheduled reconciliation job.
- Backoff for failing endpoints.
- The shared ingestion seam (owned by the offchain-onboarding work).

### Proposed solution

Keep EAS Scan as the only source and make three changes:

1. **Poll faster.** Sync runs every minute and discovery every hour.
2. **Time out requests.** Each EAS Scan request gets a 15 s timeout.
3. **Re-read a short overlap behind the cursor.** Each sync re-reads a 120 s window behind a pair's cursor until the pair has been read once after every late row could have landed, then stops.

The existing advisory lock and the rule that a tick finding a run in progress starts nothing stay as they are. A run takes about 20–30 s, against about 62 small GraphQL requests per minute.

### Requirements

1. **Schedule** (`src/main.ts:33`): `sync` every 60 s, `discover` every 3,600 s, `reprocess` every 86,400 s (unchanged).
2. **Request timeout.**
   - `postWithRetry` passes `AbortSignal.timeout(requestTimeoutMs)` to every EAS Scan request, with a default of 15,000 ms. `requestTimeoutMs` is an `AppOptions` field, so tests can lower it.
   - A timeout counts as a failed attempt, so the existing 3 attempts with backoff apply. A chain given up records the timeout as its `last_sync_error`, and the run moves on to the next chain.
3. **No halving on a timeout.** `fetchAttestationPage` halves the page size only on a `SyntaxError`. A timeout or abort while the body is being read fails the chain for that run. Today it would be halved down to `unfetchable_data` rows.
4. **Overlap gate.** Each pair's loop starts at `(cursor_time − 120 s, '')` when `sync_state.last_run_at IS NULL OR last_run_at < cursor_time + 180 s`. Otherwise it starts at the stored cursor, as today.
   - The 180 s is the 120 s overlap plus 60 s for clock skew.
   - A completed loop sets `last_run_at` to the wall-clock time the loop started. It does this even when the loop fetched nothing.
5. **Cursors.**
   - The loop cursor advances to the last fetched row on every page.
   - The stored cursor is written as the greater of the stored cursor and the last fetched row, in the same statement as the records. NULL counts as less than any cursor, and ids compare with `COLLATE "C"`.
6. **Stored rows skip the engine.** Fetched rows already stored for that chain are dropped before the engine runs.
   - A page left empty by this skips the engine and still writes the cursor.
   - The end-of-pair test uses the fetched page's length.
   - Halving, the `unfetchable_data` fallback and the per-record retry act only on rows not yet stored.
7. **Fixtures.** Rearrange the recorded fixtures that the new first-page request changes. Note the arrangements in the fixtures README.

### Acceptance criteria

Each criterion is a service test against `test/support/fake-eas-scan.ts`, driven through the admin routes and checked through the read API, unless marked otherwise.

1. **Same-second gap** (fails on today's code):
   - Served rows have `timeCreated` set relative to now.
   - The first sync stores A at `(T, 0x9…)`.
   - The fake then also serves B at `(T, 0x1…)`.
   - After a second sync, `GET /v1/record/{B}` returns 200.
2. **Gap after downtime:** as in 1, but the sync after B appears fails for that chain (`fail()`). The first sync that succeeds after it stores B.
3. **Gap behind a full overlap:** as in 1, but with 31 or more stored rows inside the overlap ahead of B. B is stored.
4. **Idle pair** (regression guard): when a pair's last run started more than 180 s after its cursor, a sync sends the same attestation-page request as today. This needs a request log added to the fake.
5. **Re-read rows unchanged** (regression guard): after a sync whose overlap returns only stored rows, each record's `updated_at` and issues are unchanged.
6. **Timeout:**
   - Set `requestTimeoutMs` to 200 and hold one chain unanswered. This needs `hold()` to take a chain id.
   - The sync returns 204.
   - `GET /v1/chain/list` shows that chain's `last_sync_error` naming the timeout.
   - The other chain's records are stored in the same run.
7. **Timeout while the body is read:** no `unfetchable_data` record is stored, and the chain's error is recorded.
8. **Schedule:** the default schedule is 60 s, 3,600 s and 86,400 s, and the existing job-lock tests pass.
9. **Gate:** `mise run check` passes.
10. **Manual, after deploy:**
    - Run `docs/research/issue-38/onchain-listener/notes/reconcile-counts.mjs`. It shows equal counts for every (chain, schema) pair.
    - `GET /v1/chain/list` shows `last_synced_at` within 2 min on every chain whose endpoint is up.

### Open risks

- **Hosted EAS Scan may differ from the open-source indexer.** It may commit a row more than 120 s after stamping it, on either its log writer or its offchain writer. This cannot be checked from outside.
  - Mitigation: the post-deploy reconciliation.
  - Repair for a pair that does not match: delete that pair's `sync_state` row, then run `POST /admin/sync?chain=…&schema=…`.
- **Large pages are untimed.** Pages near the ~114 KB cut-off have not been timed against the 15 s limit. If real pages need longer, raise the constant. Halving on timeout is deliberately not added.
- **More load on EAS Scan.** Requests go up tenfold. EAS Scan documents no limit, but one may exist.
- **More 409s from manual sync.** `POST /admin/sync` returns `409 run_in_progress` more often, because a run is in progress during about 40% of each minute.

### Dependencies

- **docs-tightening (#38 item 3), afterwards:**
  - `docs/deploy.md`: the cadence text, plus the reconciliation and repair steps under "Checking a deploy".
  - The design: §9.1 (discovery hourly), §9.2 (overlap, timeout, and dropping "time budget" from step 7) and §14 (the values).
- **No blocking edges** with the other #38 work.
- **Related:** issue 2 (RPC research).

---

## Issue 2

**Title:** Research: an RPC log source for onchain attestations

Related to #38 (item 5) and to issue 1. This is research for the maintainer's own exploration, not an agent ticket.

### Question

Should the index read onchain attestations straight from each chain's RPC, alongside EAS Scan? If so, how?

Three gains could justify it:
- Latency under a minute.
- Coverage of chains with no EAS Scan endpoint: Unichain, Blast and Arbitrum Sepolia. Arbitrum Sepolia has 7 known attestations.
- New schemas found within seconds, from `Registered` events.

### What is known

- **Prior work.** The archived RPC research: [docs/research/2026-11-18-rpc-ingestion-route.md](../../2026-11-18-rpc-ingestion-route.md) and [docs/research/rpc-route/](../../rpc-route/). It verified the method byte for byte against EAS Scan: `Attested` log, then `getAttestation`, then `getSchema`.
- **The event filter.** `Attested` and `Revoked` index the schema UID as topic3. So `eth_getLogs`(EAS address, topic0, topic3 ∈ schemas) can filter exactly.
- **EAS Scan itself:**
  - It has no subscriptions or webhooks.
  - Its indexer polls every 60 s and has no reorg handling.

**Options compared** (details in [notes/providers.md](notes/providers.md)):

| Option | Verdict |
|---|---|
| `eth_getLogs` polling, with a block cursor per (chain, schema) | Recommended. Free on public RPCs, works on any chain with an RPC, and we control reorg depth. |
| `eth_subscribe` (WebSocket) | Wake-up hint only: missed logs are not replayed after a disconnect. |
| Alchemy, QuickNode Streams, Moralis, Goldsky webhooks | None covers Telos. Costs run from 5 free webhooks to $249/mo, and we would still need our own poll. |
| The Graph / Substreams | Missing chains (Telos, Nova, Blast, Ink), and no official EAS subgraph. |
| Ponder, rindexer, Envio | A second process writing beside the engine pipeline. |

**Sketched design** (from [notes/rpc-research-issue.md](notes/rpc-research-issue.md)):
- **Per-chain config:** `rpc_url`, `start_block` and `confirmations`.
- **Cursors:** a block cursor per (chain, schema).
  - Schemas at the chain head share one `getLogs`.
  - A schema that joins later catches up from `start_block`.
- **Fetching:** `getAttestation` is called at the log's block hash, with a retry if it comes back empty.
- **Revocations:** `Revoked` is read for all stored schemas.
- **Schema discovery:** `Registered` events, with `getSchema` on EAS 0.26.
- **One `listen` job** under one lock, every ~15 s.
- **EAS Scan stays** as the backstop, and as the only path for offchain rows.
- **New vocabulary values:** `source = chain` and `origin = chain`.

**Confirmation depths (draft):**

| Chains | Read up to |
|---|---|
| OP Stack, Arbitrum | `latest − 2` |
| Polygon | `finalized` |
| Ethereum and testnets | `latest − 3` |
| Linea, Scroll | `latest − 20` |
| Telos | `finalized` if supported, else `latest − 20` |

**Ingestion seam.** Now owned by the offchain-onboarding work: `ingest(client, info, items: SourceItem[], source)`, run on the caller's transaction. An RPC source would be its next caller.

### Open questions

**Product:**
- Is a dependency on an RPC provider acceptable: public endpoints by default, or a paid key at ~$0–50/mo?
- Who needs sub-minute freshness? Do testnets count toward the latency target?
- Should the index push changes out to consumers?
- Should a reorged-out record be kept or flagged?
- Should design O6 (synced chain = has an EAS Scan endpoint) be revisited?
- Can RPC-only chains refill after a database reset?

**Technical:**
- What are the real public-RPC rate and range limits per chain at a 15 s poll?
- Does a full-history `getLogs` from `start_block` work on free endpoints?
- What do `safe` and `finalized` mean on Telos and Scroll?
- How does the engine's one-spawn-per-batch behave under bursts?

### Suggested first spike

Run a throwaway poll loop for 24 h on all 21 chains' public RPCs, with no writes to the index, based on `docs/research/rpc-route/rpc-scan.mjs`. Record, per chain:
- errors and rate limits hit;
- the largest accepted `getLogs` range;
- latency from `latest` to `safe` and to `finalized`;
- logs seen, compared with EAS Scan's counts for the same window.

The result decides whether the sketched design is worth building.
