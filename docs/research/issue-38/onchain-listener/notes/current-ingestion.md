# Current ingestion, as built (read 2026-12-04, main @ a57426e)

## Schedule and triggers
- `src/main.ts:33` — `schedule: { discover: day, sync: 10 * minute, reprocess: day }`. Each job also runs at start; discovery first (`src/scheduler.ts:26-30`).
- `src/scheduler.ts:22` — plain `setInterval`; a tick that finds the job running starts nothing.
- `src/jobs.ts:16-40` — `runExclusively`: one Postgres advisory lock per job name (`geo-index sync`), held by a dedicated session for the whole run. One lock for *all* chains: a sync of chain A blocks a sync of chain B.
- `src/app.ts:37-38` — `jobs.sync(scope)` is the single entry point for timer and `POST /admin/sync` (`src/app.ts:497-515`), which can narrow to `{chain, schema}`. Returns 409 `run_in_progress` while locked.
- No time budget: `src/main.ts:29-32` comment ("A run has no time budget"). Design §9.2 step 7 mentions one; the code dropped it.

## Sync (attestations)
- `src/sync.ts:26-42` — loops synced chains in order; per chain: `syncChain`, then `sweepRevocations`, then `last_synced_at`. A chain error is recorded (`last_sync_error`) and the loop continues.
- `src/sync.ts:74-109` — per stored indexable schema on the chain: cursor from `sync_state` (`(cursor_time, cursor_id)`), page loop until short page.
- `src/eas-scan.ts:60-81` — GraphQL `attestations(where: schemaId = X AND (timeCreated, id) > cursor) orderBy timeCreated, id take 30`. Halving on unparsable JSON; single-row fallback without `data` → `unfetchable_data`.
- `src/sync.ts:118-151` — `storePage`: engine `process` on the page, map results to records, then `storeRecords`; on DB refusal, store one by one; a refused record becomes `engine_error`.
- `src/sync.ts:154-192` — `storeRecords`: ONE statement inserts records `ON CONFLICT (chain_id, uid) DO NOTHING` and upserts the cursor. Idempotent: replaying a page is harmless; but a second source can never update an existing record through this path.
- `type` derived in SQL from `txid = ''` (`src/sync.ts:176`); `source` hard-coded `'eas_scan'`. `migrations/0001_init.sql:51` — `source CHECK (source IN ('eas_scan','geo_index'))`.
- Cursor is EAS Scan's `timeCreated` (`src/eas-scan.ts:40-44`), not a block number. Whether `timeCreated` is block time or indexer wall-clock decides whether late-indexed rows can be skipped — see eas-primary-sources.md.

## Revocations
- `src/revocations.ts:8` — `overlapSeconds = 3600`; `:17-35` sweep per chain over all stored schemas by `(revocationTime, id)`, cursor stored in `chains.revocation_cursor_time` only (the `_id` column is never written, `:47`). Idempotent `UPDATE … WHERE revocation_time IS DISTINCT FROM` (`:45`).
- Runs only after a successful `syncChain`, inside the sync lock (`src/sync.ts:36`).

## Discovery
- `src/discovery.ts:21-53` — daily; every chain's schema list from scratch (no cursor), `classify-schema`, store indexable. A brand-new schema's attestations wait up to 24 h for discovery, then ≤10 min for sync.

## Reorgs
- Not handled anywhere: the index trusts whatever EAS Scan returns. A record from a reorged-out attestation would stay. No code deletes records.

## Engine seam
- `src/engine.ts:114-134` — `processAttestations(binary, items: {schema, data}[])`: spawns a fresh engine per batch. Source-agnostic already.
- Design §6 (`docs/design/2026-11-17-location-index-api-design.md:155-195`) already names a "source item" and a "pipeline"; in code the pipeline is fused into `sync.ts` (`storePage`/`storeRecords` are private and take EAS Scan's `Attestation` shape plus a cursor).

## Live state (GET https://indexer.decentralizedgeo.org/v1/chain/list and /v1/schema/list, 2026-12-04 ~21:10 UTC)
- 18 synced chains; 33 stored schemas, 1,745 records; 52 (schema, chain) pairs: Sepolia 30, Base Sepolia 5, Optimism 4, Optimism Sepolia 4, Base 2, Arbitrum 2, Celo 2, Ethereum 1, Ink 1, Scroll 1.
- Telos, Polygon, Soneium, Arbitrum Nova, Linea: no stored schema → never synced (`last_synced_at` null).
- Polygon Amoy, Scroll Sepolia, Ink Sepolia: `last_sync_error` HTTP 5xx from EAS Scan.
- A sync run therefore makes roughly 52 attestation-page requests + ~10 revocation requests every 10 minutes.
