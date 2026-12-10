# geo-index

Query geospatial records from any blockchain network that follows the base data model of the [Location Protocol](https://spec.decentralizedgeo.org/introduction/overview/). Search by area, time or attester, across every supported chain at once.

- **Geospatial first.** Each attestation's location becomes a geometry, searchable by area and loadable into GIS tools through OGC API Features. A plain REST API offers the same queries.
- **Multi-chain.** Attestations from every supported network, mainnet and testnet, can be queried together or filtered by chain.
- **One location model.** Every record carries the same Location Protocol base fields, so records from different schemas sit side by side. Each is flagged for whether it fully complies with the spec.
- **Independently verifiable.** Records keep their original attestation data, so anyone can re-verify them without trusting the index. The index does not judge whether a claim is true.

It is a Node/TypeScript server on PostGIS. Protocol logic lives in the [`location_protocol`](https://github.com/DecentralizedGeo/location-protocol-dart) Dart library, compiled to a native engine.

## Development

Requires [mise](https://mise.jdx.dev/) (pins Node, pnpm, Dart and CMake), a C compiler, git and Docker with Compose.

```bash
mise install
pnpm install
mise run check   # the required gate: type-check, Dart analysis and tests, Vitest suites
```

The tests start PostGIS with Docker Compose and leave it running; `docker compose down` stops it.

Run the service locally. Start only the `db` service: a bare `docker compose up` also starts the containerized service on port 3000, and `mise run start` then fails with `EADDRINUSE`. `mise run engine:build` compiles the engine that `ENGINE_PATH` names; `mise run test` builds it too.

```bash
mise run engine:build
docker compose up --detach --wait db
DATABASE_URL=postgres://geo_index:geo_index@127.0.0.1:5432/geo_index \
ENGINE_PATH=packages/index-engine/build/lp_engine \
ADMIN_TOKEN=change-me \
mise run start
```

Or run the whole stack in Docker with `docker compose up --build --detach --wait`.

The OpenAPI document is at `/openapi.json` and `GET /health` reports whether the database and engine are up.

| Variable | Purpose |
|---|---|
| `HOST`, `PORT` | Listen address (default `0.0.0.0:3000`) |
| `ADMIN_TOKEN` | Bearer token for the admin routes; unset turns them off |
| `TRUST_PROXY` | The proxies to trust, as a proxy-addr trust list (`uniquelocal` behind a proxy on a private network): client addresses and links then come from their `X-Forwarded-*` headers |
| `SERVICE_PORT` | Host port for the Docker stack (default 3000) |
| `DB_PORT`, `COMPOSE_PROJECT_NAME` | Set per worktree to run test suites in parallel |

## Deployment

The live service runs on Coolify from the `production` branch. See [docs/deploy.md](docs/deploy.md).

## Glossary

The project's terms are defined in [GLOSSARY.md](GLOSSARY.md).
