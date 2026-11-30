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
2. **Create the resource.** In the project and environment of your choice: **+ New → Public Repository**, repository `https://github.com/DecentralizedGeo/geo-index`, branch `production`, build pack **Docker Compose**, compose file `/compose.prod.yaml`.
3. **Set the domain.** On the `geo-index` service, set Domains to `https://indexer.decentralizedgeo.org:3000`. The `:3000` tells Coolify which container port to route to; the public URL stays on 443.
4. **Leave Coolify's own health check off.** The image's `HEALTHCHECK` probes `GET /health` from inside the container.
5. **Set the secrets** under Environment Variables. Both are required, and the deploy fails while either is unset.
   - `POSTGRES_PASSWORD`: letters and digits only, since it is placed in a connection URL. `openssl rand -hex 32` makes one.
   - `ADMIN_TOKEN`: the bearer secret for the admin routes. `openssl rand -hex 32` again.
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

At start the service runs discovery, then sync and reprocess, so a fresh database fills with onchain records within a minute or so. After that, sync runs every 10 minutes, and discovery and reprocess daily.

## The database

Migrations run at start, so a deploy that adds one applies it before the service listens. Nothing is backed up: every onchain record and schema is fetched again from EAS Scan, so a lost or reset database refills itself. Offchain attestations would not come back, which matters once offchain intake (v2) holds data.

To reset the database, stop the resource, delete its `db-data` volume (Persistent Storage tab, or `docker volume rm` on the server), and deploy again.
