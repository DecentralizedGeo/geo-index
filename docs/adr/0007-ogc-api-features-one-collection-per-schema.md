---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Records are served through OGC API Features, with one collection per schema across chains

The read API implements OGC API Features Part 1 Core, so that GIS tools such as QGIS can load the index directly as a layer (decided by the user). The REST routes are thin presentations of the same query layer. There is one collection, `all`, holding every record, plus one collection for each schema that has records. A schema's collection is identified by its schema UID and spans every chain the schema is used on. Testnet and mainnet records sit together, and callers filter by `chain` or `testnet`. A schema's collection can span chains because a schema has one UID on every chain.

## Consequences

- The service implements OGC API Features, not OGC API Records. Records is a separate standard, for metadata catalogues; "record" is only this project's word for what the API serves.
- What this project calls a record, OGC calls a feature.
- Related non-goals: a GraphQL API for clients (deferred until after v2) and route compatibility with Astral's `/api/v0`. The feature id has to include the chain ([ADR 0005](0005-records-keyed-by-chain-and-uid.md)).
