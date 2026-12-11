# Deploying to Coolify

The live service is `https://indexer.decentralizedgeo.org`. Coolify builds it from the `production` branch and runs [`compose.prod.yaml`](../compose.prod.yaml): the service image from the [Dockerfile](../Dockerfile), the API reference image from [`api-reference.Dockerfile`](../api-reference.Dockerfile) and PostGIS on a named volume, in one stack.

## Branches

- `main` is where pull requests land. CI runs the gate and the container smoke test on each pull request and each push to `main`, except when the change touches only Markdown or `docs/` (`paths-ignore` in [`ci.yml`](../.github/workflows/ci.yml)). A push to any other branch runs nothing until it has a pull request.
- `production` is what is live. It only ever moves to a `main` commit whose CI passed.

The Coolify dashboard is reachable only over the tailnet, so GitHub's webhooks cannot reach it, and nothing deploys on a push. A release is a push to `production`, then **Redeploy** in Coolify.

To release, check that CI passed on `main`'s tip:

```bash
gh run list --branch main --limit 1
```

Fast-forward `production` to it:

```bash
git fetch origin && git push origin origin/main:production
```

The push is refused if `production` is not an ancestor of `main`, so `production` never holds a commit `main` lacks. Then press **Redeploy** on the resource in Coolify, and check the deploy (below).

To roll back, push an earlier `main` commit, then press **Redeploy**:

```bash
git push --force-with-lease origin <commit>:production
```

## First-time setup

The repository is public, so Coolify clones it over HTTPS with no key or GitHub App.

1. **Point DNS at the server.** Add an `A` record for `indexer` pointing at the VPS's public IPv4 address, and wait until `dig +short indexer.decentralizedgeo.org` returns it. Let's Encrypt needs it to issue the certificate.
2. **Create the resource.** In the project and environment of your choice: **+ New → Public Repository**. The form reads only the default branch, so enter the repository as `https://github.com/DecentralizedGeo/geo-index/tree/production` and press **Check Repository**: Branch then shows `production`. Keep build pack **Docker Compose**, base directory `/`, and pick `compose.prod.yaml` as the compose file. The scan selects `compose.yaml` by default, which is the development stack.
3. **Set the domains.** Under **Manage Domains → Add domain**: service `geo-index`, protocol `https`, domain `indexer.decentralizedgeo.org`, port `3000` (type it; the greyed `3000` is only a placeholder). Leave Path empty, since the service serves its routes from the root. Then add a second: service `api-reference`, protocol `https`, domain `indexer.decentralizedgeo.org`, Path `/docs`, port `80`, which Coolify saves as `https://indexer.decentralizedgeo.org/docs`. Its proxy then sends `/docs` and everything under it to the API reference with the `/docs` prefix stripped, and every other path to the service. Leave prefix stripping on, as it is by default: the API reference serves its two files from its root.
4. **Leave Coolify's own health check off.** The image's `HEALTHCHECK` probes `GET /health` from inside the container.
5. **Set the secrets** under Environment Variables, in the Production rows. Both are required, and the deploy fails while either is unset. On each, turn **Buildtime** off and leave **Runtime** on: the image build doesn't need them.
   - `POSTGRES_PASSWORD`: letters and digits only, since it is placed in a connection URL. `openssl rand -hex 32` makes one.
   - `ADMIN_TOKEN`: the bearer secret for the admin routes. `openssl rand -hex 32` again, kept in a password manager.

   Leave the rest as they are: Coolify manages `SERVICE_URL_*` and `SERVICE_FQDN_*`, and `compose.prod.yaml` sets the others. The **Preview deployments** rows can stay empty, since a Public Repository resource gets no pull request webhooks. If they are ever filled, give them their own values, never the production ones: a preview runs a pull request's code.
6. **Deploy.** The first build compiles the Dart engine and the H3 C library, so it takes several minutes.

PostGIS reads `POSTGRES_PASSWORD` only when its volume is first created. To change the password later, change it in the database too (`ALTER USER geo_index PASSWORD '…'`), or reset the database.

## Checking a deploy

The container is healthy while `GET /health` answers 200 (the database and the engine both up), and Coolify shows that state. From outside:

```bash
curl -s https://indexer.decentralizedgeo.org/health
```

expects `{"status":"ok","database":"up","engine":"up"}`. Then check that links come back as `https://indexer.decentralizedgeo.org/…`, which shows `TRUST_PROXY` reading the proxy's headers:

```bash
curl -s https://indexer.decentralizedgeo.org/collections | grep -o '"href":"[^"]*"' | head -3
```

The rate limit (300 requests a minute per client) counts by the client's address, which `TRUST_PROXY` reads from `X-Forwarded-For`. Check that it is the real one: request any page, then find that request in the service's log in Coolify (the **Logs** tab). Its `remoteAddress` must be your own public IP (`curl -s https://ifconfig.me`), not a `10.x` or `172.x` address. A private address means the proxy is not trusted, and every client shares one budget.

Once, on the server, also check that Coolify's proxy configuration sets no `forwardedHeaders` options (no `insecure`, no `trustedIPs`) on its entry points. Either would let a client's own `X-Forwarded-For` through, so that it could choose its address.

Browser apps on other origins read the public routes through CORS. Check that a GET carries exactly one `Access-Control-Allow-Origin: *`, which shows that the proxy adds none of its own:

```bash
curl -sI -H 'Origin: https://example.org' https://indexer.decentralizedgeo.org/v1/stats | grep -ci '^access-control-allow-origin: \*'
```

expects `1`.

At start the service runs discovery, then sync and reprocess, so a fresh database begins filling with onchain records at once. After that each job runs on its timer (see [Operating](#operating)).

## The API reference

The interactive API reference is at `https://indexer.decentralizedgeo.org/docs/`, and the landing page links it as `service-doc`. It deploys with the stack: the `api-reference` image holds a page and the Scalar bundle, built by [`scripts/build-api-reference.ts`](../scripts/build-api-reference.ts), and nginx serves them. The page loads the service's own `/openapi.json` in the browser, so it shows the document of the running service, with nothing to publish after a deploy. Try-it-out calls the same host, since the document names no server.

The page sends no request to any host but `indexer.decentralizedgeo.org`: Scalar's telemetry, AI agent, developer tools and font CDN are all off. A bearer token typed for try-it-out is not kept in the browser's storage, but it is still sent to the live service, so an admin call made there is a real one.

After a deploy, check that both forms of the path answer, and that the bundle comes back as JavaScript:

```bash
for path in /docs /docs/ /docs/scalar.js; do curl -s -o /dev/null -w "$path %{http_code} %{content_type}\n" "https://indexer.decentralizedgeo.org$path"; done
```

expects `200 text/html` twice, then `200 application/javascript`.

**Moving the running resource from the hosted reference.** A resource set up before the API reference joined the stack has no `/docs` domain. When you deploy the release that adds it, add the `api-reference` domain as in [first-time setup](#first-time-setup) step 3, then **Redeploy**. Until then `/docs/` reaches the service, which answers 404, though the landing page already links there. Once the check above passes on the live host, unpublish the old hosted project on Scalar (`decentralizedgeo.apidocumentation.com`), which no longer updates.

## The database

Migrations run at start, so a deploy that adds one applies it before the service listens. Nothing is backed up: every onchain record and schema is fetched again from EAS Scan, so a lost or reset database refills itself. Offchain attestations would not come back, which matters once offchain intake (v2) holds data.

To reset the database, stop the resource, delete its `db-data` volume (Persistent Storage tab, or `docker volume rm` on the server), and deploy again.

## Operating

### The jobs

Three jobs keep the index current: **discovery** finds the indexable schemas on each synced chain, **sync** fetches new attestations on them and then sweeps for revocations, and **reprocess** runs every stored record through the engine again, so that records take the current rules and unfetchable data is retried. Each runs once at start, discovery first, and then on its timer: the intervals are `schedule` in [`src/main.ts`](../src/main.ts). A run has no time budget and goes on to its end; a tick that finds a run still under way starts nothing. Each job holds a Postgres advisory lock while it runs, so only one run of a job is under way at a time, across instances.

### Running a job by hand

The admin routes start a run now. They need `ADMIN_TOKEN` as a bearer token:

```bash
curl -s -w '%{http_code}\n' -X POST -H "Authorization: Bearer $ADMIN_TOKEN" \
  'https://indexer.decentralizedgeo.org/admin/sync?chain=84532'
```

- `POST /admin/schema/discover`, `POST /admin/sync` and `POST /admin/reprocess`. Sync takes `chain` (a chain id) and `schema` (a schema UID), each optional, to narrow the run; with neither it covers every synced chain and stored schema.
- The request **blocks until the run ends**, then answers `204`. A full run can take minutes, so narrow a sync where you can.
- `409 run_in_progress`: a run of that job is already under way, from a timer, at start or from another call. Wait for it to end.
- `401`: the token is wrong. `404`: the service has no `ADMIN_TOKEN`, which turns the admin routes off.

To rotate the token, set a new `ADMIN_TOKEN` in Coolify (Runtime only, as in first-time setup) and press **Redeploy**. Nothing in the database depends on it.

### Job status

There is no job-status endpoint and no alerting. Three things show how the jobs are going:

- `GET /v1/chain/list` gives each chain's `last_synced_at`, when a sync last finished on it, in Unix seconds, and `last_sync_error`, the error of the last sync or discovery that failed on it. A sync that finishes clears the error.

  ```bash
  curl -s https://indexer.decentralizedgeo.org/v1/chain/list | jq '.chains[] | select(.synced) | {chain_id, name, last_synced_at, last_sync_error}'
  ```

- The service log in Coolify (**Logs** tab) has a line `the scheduled <job> run failed` for a timer run that failed as a whole.
- `GET /health` answers `503` with `"status":"degraded"` when the database or the engine is down.

### Adding a chain

Chains are configured in [`config/chains.json`](../config/chains.json), one entry per chain: `chain_id`, `name`, `testnet`, `eas_address`, `schema_registry_address`, `eas_scan_url`, `explorer_url` and `synced`. The service reads the file only at start.

1. Add the chain's entry. Set `synced` to `true` only if it has an `eas_scan_url`: the service refuses to start with a synced chain that has none. A chain with no EAS Scan endpoint can be listed but not synced.
2. Land it on `main` through a pull request, then release and **Redeploy** as above.
3. At start the chain gets its row, discovery finds its schemas and sync fills its records. Check that it appears in `GET /v1/chain/list` with `last_synced_at` set and no `last_sync_error`.

A chain removed from the file keeps its row and its records, and is no longer synced.

### Failure modes

- **An EAS Scan endpoint fails.** Each request is tried 3 times with a growing wait (`src/eas-scan.ts`); a rate limit gets no special handling. A chain that still fails is skipped, its error goes to `last_sync_error`, and the other chains carry on. The next tick tries again.
- **EAS Scan's own behaviour.** Some responses arrive cut off as invalid JSON, probably because they are too large: sync asks for that page again at half the size. Several testnet endpoints answer `502` at times. EAS Scan's `decodedDataJson` is inconsistent, so the engine decodes the raw data itself. For an offchain attestation, `data` is the signed package as JSON, not ABI hex.
- **The engine does not start** (for example a missing `libh3.so`). `GET /health` reports `engine` down, and a sync or reprocess run stores nothing and records the error on every chain, rather than fill the index with `engine_error` records.
- **The database goes away.** `GET /health` reports `database` down. A run in progress fails, and its lock is freed with its session.
- **Rolling back past a migration.** Migrations only go forward. A release that added one leaves the newer schema in place on rollback, so check the migration first, or reset the database (above).
