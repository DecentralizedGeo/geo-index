# Audit: README.md, docs/deploy.md, docs/README.md (operator + first-contact)

Checked against src/, config, compose files, Dockerfile, CI, smoke.sh, mise.toml, and a live read-only probe (one GET each).

## Verified accurate
- Cadence: main.ts schedule = discover 24h, sync 10 min, reprocess 24h. Start order: discover first (awaited), then sync and reprocess (scheduler.ts). Matches deploy.md.
- Health body `{"status":"ok","database":"up","engine":"up"}` matches code, smoke.sh and live (200). 503 shape also exists (healthBody) but is undocumented.
- Live: `/` links, `/conformance` (3 OGC classes), `/openapi.json` (3.0.3, version "0.1.0"), `/v1/stats`, `/v1/chain/list` all 200 and consistent with the README. Collection links come back as https://indexer..., so TRUST_PROXY works.
- ADMIN_TOKEN unset gives 404 on admin routes (README: "unset turns them off"). Correct.
- Branch/deploy flow: origin/production exists. CI runs on PR and main push; `paths-ignore` skips docs and *.md, so docs-only changes run no CI. deploy.md says "CI runs ... on every push" to main; that is imprecise for docs-only pushes. No workflow runs on `production`, as the ci.yml comment says.
- "Nothing is backed up": true. compose.prod.yaml has only the `db-data` volume and no backup job. The claim that onchain data refills from EAS Scan holds in design only. Unchanged from code: only chains with eas_scan_url and synced=true refill (Unichain, Blast, Arbitrum Sepolia are synced:false), and Telos is synced=true but has 0 records live.
- Commands: `mise run check|start`, `pnpm install`, `docker compose up --build --detach --wait`, `gh run list` all exist. No stale commands found. README's `mise run start` needs the engine built first (engine:build isn't a dependency of `start`). The README example uses ENGINE_PATH=packages/index-engine/build/lp_engine, which exists only after `mise run test` or `engine:build`, and the README never says so.

## Env vars (grep process.env: src/main.ts only)
| Var | Default | Documented |
|---|---|---|
| DATABASE_URL | required | README run example, compose files; not in the README table |
| ENGINE_PATH | required (Dockerfile sets /app/engine/lp_engine) | example only; not in the table |
| ADMIN_TOKEN | unset = admin off | yes |
| HOST / PORT | 0.0.0.0 / 3000 | yes |
| TRUST_PROXY | false | yes |
| SERVICE_PORT, DB_PORT, COMPOSE_PROJECT_NAME | compose only | yes |
| POSTGRES_PASSWORD | required in prod compose | deploy.md only, not the README table (fine) |
No stale vars. Gaps: the README table omits DATABASE_URL and ENGINE_PATH, both required (the process exits 1 if either is missing). The Dockerfile HEALTHCHECK reads PORT. SERVICE_URL_*/FQDN_* are Coolify's.
Not configurable by env: job intervals (hardcoded in main.ts), log level (logger: true, Fastify defaults, stdout JSON), EAS Scan retries (3 attempts, 1s then 2s backoff).

## Admin routes (undocumented outside code comments; README mentions only "admin routes")
All `POST`, `Authorization: Bearer <ADMIN_TOKEN>`, constant-time compare. 401 on a bad token, 404 when the token is unset, 409 `run_in_progress` if the job's Postgres advisory lock is held (works across instances), 204 on success. The request is synchronous: the response returns only when the run finishes (no time budget), so a long run will hold the connection and may hit proxy timeouts.
- `POST /admin/schema/discover`
- `POST /admin/sync?chain=<id>&schema=<uid>` (both optional, narrow the run)
- `POST /admin/reprocess`
No docs state any of this. The admin routes are in the OpenAPI document, but the ops semantics (blocking, 409) are not.

## Failure and observability (code-only)
- EAS Scan: postWithRetry, 3 attempts, 1s/2s backoff, any non-2xx throws. No special 429 handling or Retry-After. A failing chain is skipped, its message goes to chains.last_sync_error (visible in `GET /v1/chain/list`), and other chains continue. Cleared on success. The next tick retries after 10 min.
- A broken engine at run start (`engine info` fails) means no chain is synced and the error is recorded on every chain (ADR 0003).
- A scheduled job that throws is logged via Fastify at error level (`the scheduled <job> run failed`, with job name) and the next tick continues. Reprocess logs a warn per record it could not store.
- A DB session lost mid-run releases the advisory lock; the run fails.
- Removing a chain from config keeps its row but sets synced=false. Config is read at boot only (readChainConfig in main.ts, loadChains), so adding or changing a chain needs a redeploy.
- Monitoring signals existing: /health, Docker HEALTHCHECK (30s), last_synced_at and last_sync_error in /v1/chain/list, and stdout logs. None of these is described in the docs apart from /health.

## Gaps and discrepancies in the docs
1. deploy.md "sync runs every 10 minutes": true, but sync and reprocess "within a minute or so" at start is unverified. Reprocess and sync have no time budget, so first fill time depends on EAS Scan.
2. README says "mainnet and testnet" and "every supported chain" but never lists them or says which are not synced: 3 of 22 configured chains have synced:false (Unichain, Blast, Arbitrum Sepolia), and live data has records on only 9 chains (Telos, Polygon, etc. have 0).
3. README says the service is "Node/TypeScript on PostGIS" and links to `location_protocol-dart`. The live OpenAPI version is "0.1.0". The README states no version or release; I found no README claim about a version.
4. README "Deployment" says it runs from the `production` branch, but never says that a push does not auto-deploy (only deploy.md does).
5. docs/README.md says deploy.md covers "deploying to Coolify, releasing and rollback". It also covers first-time setup, health checks and DB reset. Fine, but the index does not mention the docs/agents folder is for contributors only. Accurate otherwise.
6. deploy.md rollback uses `--force-with-lease` to rewind `production`; this contradicts the "production only ever moves to a main commit" claim only in the sense that it is an intentional exception. It is stated, so fine.

## MISSING operator documentation
- Triggering sync, discover, reprocess manually: curl examples with the bearer token, the blocking behavior and 409 meaning, the chain/schema scoping on sync.
- Job status: how to see it (`/v1/chain/list` last_synced_at and last_sync_error; Coolify logs for job-failure lines; there is no job-status endpoint).
- Adding a chain: not documented anywhere (grep "add a chain" finds nothing in README, deploy.md or ADRs). Steps from code: add an entry to config/chains.json (chain_id, name, testnet, eas_address, schema_registry_address, eas_scan_url, explorer_url, synced), set synced:true only with an eas_scan_url (otherwise boot fails in checkChainConfig), redeploy, then discovery finds the chain's schemas (or `POST /admin/schema/discover`). Chains with no EAS Scan deployment cannot be synced (RPC ingest is out of scope).
- Rotating ADMIN_TOKEN: change it in Coolify and redeploy (runtime env only; no DB state). Not written. deploy.md covers only the POSTGRES_PASSWORD change.
- Restore/reset: reset is covered. No restore: no backup exists, offchain data (v2) would be lost. Suggest saying how to take a pg_dump if desired.
- Upgrading: migrations run at start (stated). Missing: no down migrations or rollback story for schema changes (rollback of code after a migration, e.g. 0003_drop_event_timestamp, would break); and `chain_sync_status` migration implies a data change. A code rollback past a migration needs a DB restore.
- Monitoring: no guidance on alerting on /health, last_sync_error, or stale last_synced_at.
- Known failure modes: EAS Scan outage or rate limit, engine not loadable (libh3.so), DB lost session, reprocess retries of unfetchable records, 409 overlap, long synchronous admin calls behind a proxy.
- Build time note exists (several minutes); resource sizing is not documented.

## API consumer first-contact gaps (README has none)
README gives only "/openapi.json" and "/health". A newcomer lacks:
- A base URL: the live URL appears only in deploy.md, not the README.
- Example curls: `/v1/record/list?bbox=w,s,e,n` (4 or 6 numbers, lat within +-90), `datetime=` or `event_time=` as an RFC 3339 instant or range (`start/end`), attester and chain filters, `limit`, and `cursor` via the `rel:next` link in the response (opaque base64url cursor; the response returns only `next`, with no total), `updated_since`. Also `/collections/all/items` and per-schema collections (id = schema UID).
- Meaning of the record flags (compliant, location-valid), `time` vs `event_time`, `extras`, original attestation data, `lp_version`, `srs`. These are defined in the glossary, but the README does not map them to response fields. Live sample: properties include uid, chain_id, schema_uid, attester, time, event_time, location (stringified GeoJSON), extras, and more.
- QGIS: how to add the service as an OGC API Features source (Layer > Add Layer > Add WFS / OGC API - Features; URL = the base URL; pick the `all` collection), and the fact that the data is paged (limit) and that the conformance is Core, GeoJSON and OAS30 only (no CQL, no bbox-crs).
- Statement that data is public and permanent with no takedown (it appears only in the OpenAPI description), and that the index is read-only plus the data lag (10 min sync).
