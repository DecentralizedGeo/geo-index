# geo-index

Query geospatial records from any blockchain network, as long as they follow the base data model of the [Location Protocol](https://spec.decentralizedgeo.org/introduction/overview/). Search by area, time or attester, across every supported chain at once.

- **Geospatial first.** Each attestation's location becomes a geometry, so records can be searched by area and loaded straight into GIS tools through OGC API Features. A plain REST API offers the same queries.
- **Multi-chain.** Attestations are gathered from every supported network, mainnet and testnet, and can be queried together or filtered by chain.
- **A shared location model.** Every indexed record carries the same Location Protocol base fields, so records from different schemas can be queried side by side. Each record is flagged for whether it fully complies with the spec.
- **Independently verifiable.** Records keep their original attestation data, so anyone can discover them here and re-verify them without trusting the index. The index does not judge whether a claim is true; consumers decide which attesters and schemas they trust.

It is a Node/TypeScript server with PostGIS, and uses the [`location_protocol`](https://github.com/DecentralizedGeo/location-protocol-dart) Dart library, compiled to a native engine, for everything protocol-specific.

**Status: v1 built, in review.** The service discovers indexable schemas, syncs their attestations from EAS Scan on a schedule, judges each one with the Dart engine, and serves records through a REST API and OGC API Features. See the [design](docs/design/2026-11-17-location-index-api-design.md), the [glossary](GLOSSARY.md) and the rest of [docs/](docs/README.md).

## Development

Requires Node 24, pnpm 11, Dart 3.11, CMake, a C compiler, git and Docker with Compose. Node, pnpm, Dart and CMake are pinned in `mise.toml`, so with [mise](https://mise.jdx.dev/) installed, `mise install` sets them up. Then install the Node dependencies:

```bash
pnpm install
```

Run the full required gate (type-check, Dart analysis, formatting and tests, both Vitest suites):

```bash
mise run check
```

`mise run test` compiles the engine to `packages/index-engine/build/lp_engine`, with the H3 C library (`mise run engine:h3`, fetched from `uber/h3` and built with CMake) beside it as `libh3.so`, and runs the Vitest suites: `engine` runs the compiled binary, and `service` drives the HTTP routes against PostGIS, which it starts with `docker compose up --wait` and leaves running (`docker compose down` stops it). The engine's Dart tests load that `libh3.so` from the build folder, so `dart test` needs `mise run engine:h3` first; `mise run check` runs it. To run suites in several worktrees at once, give each its own `DB_PORT` (the database's host port, default 5432) and `COMPOSE_PROJECT_NAME`.

Start the service against the compose database:

```bash
docker compose up --detach --wait
```

```bash
DATABASE_URL=postgres://geo_index:geo_index@127.0.0.1:5432/geo_index ENGINE_PATH=packages/index-engine/build/lp_engine ADMIN_TOKEN=change-me mise run start
```

It listens on `HOST`:`PORT` (default `0.0.0.0:3000`) and serves its OpenAPI document at `/openapi.json`. Behind a reverse proxy, such as one that ends TLS, set `TRUST_PROXY=true`: the links the service writes, as in its OGC API Features documents, then take the scheme and host the proxy forwards in `X-Forwarded-Proto` and `X-Forwarded-Host`. Leave it off when clients reach the service directly, since they could then set those headers themselves. `GET /health` answers 200 when the database and the engine are both up, and 503 otherwise.

Or build the image and run it with PostGIS, on the host port `SERVICE_PORT` (default 3000):

```bash
docker compose up --build --detach --wait
```

`scripts/smoke.sh` does that and passes only when `GET /health` reports the database and the engine up; CI runs it beside `mise run check`. The admin routes need `Authorization: Bearer <ADMIN_TOKEN>` and are off when `ADMIN_TOKEN` is unset.

## Deployment

The live service runs on Coolify from the `production` branch, using `compose.prod.yaml`. [docs/deploy.md](docs/deploy.md) covers setup, releasing and rollback.
