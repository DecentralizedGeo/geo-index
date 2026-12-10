# Deploying to Coolify

The live service is `https://indexer.decentralizedgeo.org`. Coolify builds it from the `production` branch and runs [`compose.prod.yaml`](../compose.prod.yaml): the service image from the [Dockerfile](../Dockerfile) and PostGIS on a named volume, in one stack.

## Branches

- `main` is where pull requests land. CI runs the gate and the container smoke test on every push.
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
3. **Set the domain.** Under **Manage Domains → Add domain**: service `geo-index`, protocol `https`, domain `indexer.decentralizedgeo.org`, port `3000` (type it; the greyed `3000` is only a placeholder). Leave Path empty, since the service serves its routes from the root.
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

At start the service runs discovery, then sync and reprocess, so a fresh database fills with onchain records within a minute or so. After that, sync runs every 10 minutes, and discovery and reprocess daily.

## The API reference

The interactive API reference is hosted on Scalar's Free plan at `https://decentralizedgeo.apidocumentation.com/geo-index`, and the landing page links it as `service-doc`. Nothing publishes it automatically, so it shows the document as it was last uploaded. Re-publish after any deploy that changes the OpenAPI document: a route, parameter, response or description added or changed.

1. Once the deploy is checked, export the live service's document:

   ```bash
   mise run openapi:export
   ```

   It writes `dist/openapi.json`: the service's own `/openapi.json`, with `servers` set to `https://indexer.decentralizedgeo.org` so that try-it-out calls the live service. The service's own `/openapi.json` names no server. To export from another running service, pass its URL: `mise run openapi:export -- http://127.0.0.1:3000`.
2. In the Scalar dashboard, upload `dist/openapi.json` as a new version of the `geo-index` API in the team's Registry (`@default-team-8w9fj/apis/geo-index`). The Docs project shows that Registry API as its `geo-index` tab. Check that the hosted page shows the new version; if the tab is pinned to a Registry version, move it to the new one.

Use only what the Free plan includes: the OpenAPI reference, themes, the landing page and the free subdomain. Do not turn on Pro features (Markdown/MDX guide pages, a custom domain, Git Sync or CI publishing, custom HTML/CSS/JS, version deploys). Consumer prose belongs in the document's own descriptions, which the Free plan renders. In the project settings, turn off the AI agent and telemetry where the plan allows it.

The hosted page is a third party's: anything typed into it, such as an admin bearer token for try-it-out, is entered on Scalar's site. Never enter the production `ADMIN_TOKEN` there.

## The database

Migrations run at start, so a deploy that adds one applies it before the service listens. Nothing is backed up: every onchain record and schema is fetched again from EAS Scan, so a lost or reset database refills itself. Offchain attestations would not come back, which matters once offchain intake (v2) holds data.

To reset the database, stop the resource, delete its `db-data` volume (Persistent Storage tab, or `docker volume rm` on the server), and deploy again.
