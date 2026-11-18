# Location index API: greenfield design

**Date:** 2026-11-17
**Status:** draft, research phase. Not approved; no implementation plan yet.
**Working name:** `geo-index` (a sibling to `geo-notary`; rename freely)
**Background:** [schema-agnostic redesign research](../research/2026-11-17-schema-agnostic-redesign.md)

Lines marked **(my call)** are choices Claude made that the user has not explicitly agreed to. Everything else under "Decided" came from the user.

---

## 1. Intent

Build a new service, from scratch, that does what the Astral API does (index Location Protocol attestations and serve them for spatial queries) without the Astral API's coupling to one EAS schema. It should be more open and flexible than Astral:

- any Location Protocol compliant schema can be indexed, not one hard-coded UID
- signed offchain attestations can be submitted directly, so the index can serve data the EAS indexers never see
- one definition of "compliant" is shared with the mobile apps and geo-notary, because it lives in the `location_protocol` Dart library

The research report found that making the existing API schema-agnostic is close to a rewrite of its ingestion pipeline and storage. This design is the alternative: start clean.

## 2. Decided by the user

- Greenfield service, not a refactor of astral-api.
- Node.js server written in TypeScript, using a compiled binary of the Dart package, as geo-notary does.
- Scope: index onchain attestations **and** accept signed offchain attestations. The server holds no keys and never signs or submits anything.
- **Engine-centred** split: Node handles HTTP, the database and scheduling. The Dart engine handles everything protocol-shaped.
- It lives in a **new repository**, not inside astral-api. Name and organisation are not settled: this doc assumes `DecentralizedGeo/geo-index` **(my call)**. The repo follows geo-notary's conventions (layout, CI, Docker), not astral-api's. "This repo" below means this one.

## 3. Goals, non-goals, anti-goals

**Goals**

1. Index attestations from every approved Location Protocol schema on every configured chain.
2. Accept signed offchain attestations over HTTP, verify them, and index them alongside onchain ones.
3. Serve spatial, temporal and attribute queries over a standards-based read API.
4. Keep every record independently verifiable: a client can fetch the raw data or signed envelope and check it without trusting this service.
5. Keep all protocol knowledge in the Dart engine, and move the reusable parts upstream into `location_protocol`.

**Non-goals**

- Building, signing or submitting attestations (geo-notary's job).
- Migrating rows from the Astral database. The new index re-ingests from the chain.
- Route compatibility with Astral's `/api/v0` **(my call)**.
- Changes to astral-sdk.
- Verifying proof recipes or hosting media.
- Deleting or redacting submitted records in v1. Submitting an attestation publishes it; the docs must say so.

**Anti-goals** (these make it a failure even if it runs)

- Filling in defaults for missing fields, as Astral's decoder does (`srs='WGS84'`, `locationType='point'`).
- Dropping records that fail validation. They are stored with a status.
- A second definition of compliance in TypeScript.
- A schema UID, field list or chain list hard-coded outside the registry tables and engine.

## 4. Constraints

- `location_protocol` 0.1.0 covers the write side only. It has no ABI decoder, no schema-string parser and no compliance classifier. Its validators throw `ArgumentError` instead of returning a result. `verifyOffchainAttestation` is an instance method on `OffchainSigner`.
- The library knows only the v0.2 field names (`lp_version`, `srs`, `location_type`, `location`). Three generations exist onchain (legacy Astral, spec 0.1.0, spec 0.2.0-rc.1); see Finding 1 of the research report.
- About 98% of attestations on the main v0.2 schema use `location_type: "geojson"`, which is not one of the library's nine types.
- The spec's EAS appendix contradicts itself (`lp_version` string vs `uint8`; which UID is canonical). The classifier rules must be data, easy to change when the spec authors answer.
- EAS indexer limits: responses over about 100 KB truncate. Keep schema pages to 300 rows and attestation pages to 30. Use `timeCreated` plus `id` as the cursor. Several testnet endpoints return 502 at times.
- geo-notary spawns the engine once per request. That does not suit bulk ingestion.
- The service is long-running (workers, schedulers, a child process), so it runs as a container, not on Vercel.

## 5. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **1 (picked)** | **Engine-centred.** Node does HTTP, Postgres and scheduling. Dart does decoding, schema classification, generation mapping, validation and signature verification. | One definition of compliance, shared with mobile and geo-notary. Costs more Dart work up front, and every record crosses a process bridge. |
| 2 | Split logic. TypeScript decodes and classifies from the indexer's decoded JSON; Dart only validates locations and checks signatures. | Less Dart work, faster ingestion. Compliance is defined twice, which is the drift the research found between astral-sdk and the spec. |
| 3 | All-Dart server. | No bridge. Dart's PostGIS, OGC and GraphQL tooling is thin, and it gives up the TypeScript base. |

The user picked approach 1. The shared definition of compliance is what the current stack lacks, and batching keeps the bridge cost manageable.

Also considered and dropped: a thin proxy over the EAS indexers with no store of its own (cannot do spatial queries or hold offchain data).

## 6. Architecture

```
                 ┌────────────────────────── geo-index (one container) ──────────────────────────┐
 EAS indexers ──▶│ Sources            Pipeline                 Store              Read API        │
 (GraphQL)       │ ┌──────────────┐   ┌──────────────────┐   ┌──────────────┐   ┌─────────────┐  │
                 │ │ indexer poll │──▶│ engine: decode,  │──▶│ Postgres +   │──▶│ OGC Features│──┼─▶ clients
 clients ───────▶│ │ offchain POST│   │ classify, map,   │   │ PostGIS      │   │ REST        │  │
 (signed JSON)   │ │ (later: RPC) │   │ validate, verify │   │              │   │ (GraphQL)   │  │
                 │ └──────────────┘   └────────┬─────────┘   └──────────────┘   └─────────────┘  │
                 │                             │ NDJSON over stdio                               │
                 │                     ┌───────▼────────┐                                        │
                 │                     │ lp_engine      │  Dart, compiled native, long-lived     │
                 │                     │ (worker pool)  │  built on location_protocol            │
                 │                     └────────────────┘                                        │
                 └───────────────────────────────────────────────────────────────────────────────┘
```

Components:

- **Sources.** Each source turns something external into a common envelope: `{chainId, schemaUid, uid, attester, recipient, time, expirationTime, revocationTime, refUid, revocable, dataHex, source, txHash?, signedEnvelope?}`. v1 has two: the EAS indexer poller and the offchain intake endpoint. A source knows nothing about Location Protocol.
- **Pipeline.** Takes envelopes in batches, calls the engine, writes records. The same code path serves both sources.
- **Engine.** The only component that understands schemas, ABI data, Location Protocol fields and signatures.
- **Store.** Postgres with PostGIS.
- **Read API.** One query layer; OGC API Features and REST are thin presentations of it.
- **Scheduler.** In-process timers guarded by Postgres advisory locks, so a second instance cannot double-run a sync **(my call)**. Single instance is the expected deployment, as in geo-notary.

## 7. The engine

### 7.1 Process model

`lp_engine` is a Dart package in this repo (`packages/index-engine`) compiled with `dart compile exe`. Unlike geo-notary's `location_signer`, it is **long-lived**: Node starts a small pool of engine processes and keeps them running.

- Protocol: one JSON object per line on stdin, one per line on stdout, matched by `id`. Logs go to stderr.
  - Request: `{"id": "...", "cmd": "...", "input": {...}}`
  - Response: `{"id": "...", "ok": true, "result": {...}}` or `{"id": "...", "ok": false, "error": {"code": "...", "message": "..."}}`
- Commands that work on attestations take `items: [...]` and return `results: [...]` in the same order. A bad item produces an error entry for that item, not a failed batch.
- Node restarts a worker that exits or times out and retries its in-flight batch once.
- The engine is stateless. Every command carries what it needs (schema string, chain id).
- Error codes keep geo-notary's `LP_*` naming.

### 7.2 Commands

| Command | Input | Result |
|---|---|---|
| `info` | none | engine version, `location_protocol` version, supported chains, known location types, classifier rule-set version |
| `classify-schema` | `schema` string, `resolver`, `revocable` | computed `uid`; `generation` (`legacy`, `0.1`, `0.2`, `none`); `tier` (`compliant`, `near-compliant`, `missing-required`, `non-compliant`); parsed `fields`; `fieldMap` from canonical name to the schema's actual field name; `problems` |
| `process` | `items`, each an envelope plus its schema string | per item: `canonical` fields, `extras`, `geometry`, `validation` (see 7.3) |
| `verify-offchain` | `items`, each an EAS offchain attestation JSON object | per item: `valid`, `uid`, `chainId`, `schemaUid`, `recoveredAddress`, the envelope fields, and on failure `code` and `reason` (the library's `VerificationFailure` values) |

`process` decodes `dataHex` itself, using the schema string. It does not trust the indexer's `decodedDataJson` **(my call)**. That keeps onchain and offchain records on one decode path and removes a dependency on the indexer's decoder.

### 7.3 What `process` returns

- `canonical`: `lp_version`, `srs`, `location_type`, `location`, and `event_timestamp` when the schema has one. Legacy and 0.1 field names are mapped onto these. A field the record does not have is `null`. Nothing is invented.
- `extras`: every other decoded field, by its own name, with values in JSON-safe form (big integers as decimal strings, bytes as `0x` hex).
- `geometry`: GeoJSON in CRS84, or `null` when none can be derived (for example `address`, or an SRS the engine cannot handle).
- `validation`:
  - `status`: `valid`, `valid_with_warnings` or `invalid`
  - `issues`: a list of `{code, field, severity, message}`

  Examples: bare `geojson` location type is a warning (`deprecated_location_type`) and geometry is still derived from the GeoJSON `type`; the `EPSG:4326` short form is a warning (`deprecated_srs`); an unparseable location is an error.

**Older generations are judged by their own rules (my call).** Validation is per generation, not v0.2 rules applied to everything:

- A legacy or 0.1 record is never `invalid` only because it is old. A missing `lp_version` on a legacy record is expected, and the record gets one informational issue, `legacy_generation` or `spec_0_1_generation`.
- Old values are normalised as well as old names. The engine holds an alias table per generation that maps old `srs` and location-type values (for example `EPSG:4326`, and the legacy Astral location types) onto v0.2 equivalents, so geometry can be derived. The original values stay in `data_hex` and are reported in the issue.
- A legacy or 0.1 record whose location parses is `valid_with_warnings`, so it is visible in the read API by default. One whose location cannot be parsed is `invalid`, as for v0.2.
- The legacy Astral schema `0xba4171…` classifies as generation `legacy`, tier `compliant`, and is pinned in the default config, so it is approved on day one. Step 1's fixtures include legacy and 0.1 attestations sampled from the indexers.

Geometry derivation in v1 covers `geojson-point/line/polygon`, bare `geojson`, `coordinate-decimal+lon-lat`, `wkt`, `geohash` (cell rectangle), `scaledCoordinates` and `h3` (cell boundary). Only CRS84 / EPSG:4326 are reprojected (that is, passed through); other SRS values give `geometry: null` with an `unsupported_srs` warning.

### 7.4 What moves upstream

The engine needs four things `location_protocol` lacks. They are written in `packages/index-engine` first so this project is not blocked on library releases, and each is then offered upstream as its own PR **(my call)**:

1. A generic ABI decoder, the inverse of `AbiEncoder`, driven by a schema string.
2. A schema-string parser and compliance classifier, with the generation rules as a data table.
3. A reporting form of validation that returns issues instead of throwing.
4. Offchain verification that needs no signer or private key.

Once upstream, the engine package shrinks to the worker loop, the command handlers and geometry derivation.

## 8. Data model

Postgres with PostGIS. Names are indicative.

**`chains`**: `chain_id` (pk), `name`, `eas_address`, `schema_registry_address`, `indexer_url`, `enabled`. Seeded from the engine's `info` output plus the indexer URLs.

**`schemas`**: pk `(chain_id, uid)`.
- `schema_string`, `resolver`, `revocable`, `creator`, `registered_at`
- `generation`, `tier`, `field_map` (jsonb), `problems` (jsonb), `rules_version`
- `status`: `discovered`, `approved`, `rejected`
- `origin`: `indexer` or `manual`
- `attestation_count` (as last reported by the indexer)

**`records`**: unique `(chain_id, uid)`.
- Envelope: `schema_uid`, `source` (`onchain`, `offchain`, `offchain_indexed`), `attester`, `recipient`, `time`, `expiration_time`, `revocation_time`, `ref_uid`, `revocable`, `tx_hash`
- Canonical: `lp_version`, `srs`, `location_type`, `location` (jsonb), `event_time`
- `geom` `geometry(Geometry, 4326)` with a GiST index
- `extras` (jsonb, GIN index)
- `data_hex` (the raw ABI data), and `signed_envelope` (jsonb, offchain only: exactly what was submitted)
- `validation_status`, `validation_issues` (jsonb), `engine_version`, `ingested_at`

**`sync_state`**: pk `(chain_id, schema_uid, kind)` where `kind` is `attestations` or `revocations`. Holds `cursor_time`, `cursor_id`, `last_run_at`, `last_error`. A separate row per chain with `kind = schemas` tracks discovery.

A new schema starts with an empty cursor, so its full history is ingested. This is the bug the research found in Astral's per-chain `MAX(timestamp)` cursor.

Notes:

- We need to discuss some of the validation logic in more detail. For example, if an attestation has a valid schema but if any of the values are invalid (for example, a non recognized `location_type` or `location` that is not parseable), what are some of the different ways of storing that info and how it's flagged as far as status.

## 9. Ingestion

### 9.1 Schema discovery and approval

- A discovery run queries each enabled chain's indexer with the two `contains` filters from the research (one on `srs` + `location`, one on `locationType` / `location_type` / `lp_version`), sends each schema string to `classify-schema`, and upserts into `schemas`.
- New rows are `discovered`. A row is approved automatically when its tier is `compliant` and either its UID is pinned in config or its creator is on a trusted-creator list. Everything else waits for an admin.
- An admin can add a schema by its string without it being registered onchain (`origin = manual`). The engine computes the UID. This is what lets offchain-only schemas be indexed.
- Discovery runs daily and on demand.

Notes:

- If a schema is not registered or manually added by an admin, can an offcahin attestation still be submitted to the indexer? I'm trying to understand if the schema needs to be registered on the indexer is a requirement for an offchain attestation to be submitted.
- Any schemas that are registered onchain and pass compliant checks should automatically be approved for indexing and ingesting attestations that match that schema. I don't think we need to add in a first class / second class approvals flags that elevates the "status" of a schema.  If it's compliant it's kosher. It's totally kosher to add more descriptive metadata in the indexer table like how it was registered but I assume that is already accounted for.
- Actually, is it even necessary to register a schema that is not indexed. Why not just register a schema from a registered offchain attestation? If the schema doesn't exist for a registered schema, we can go ahead and register the schema. Obviously, it needs to go through all the validation checks before it can automatically be registered for indexing. For example, any attestation that doesn't meet the minimum compliance requirements would not be indexed.We can still define if a schema is "compliant" or not based on the rules in the classifier.
- Are we making the assumption here that non-compliant schemas cannot be indexed? I think we need to flesh out and build a glossary of agreed upon terminology so it's used consistently across the design. For example, I see `tier` (`compliant`, `near-compliant`, `missing-required`, `non-compliant`) and `status`: `discovered`, `approved`, `rejected` so let's start there and getting on the same page on what they mean and how they related to each other and used.

### 9.2 Onchain attestations

For each enabled chain, for the approved schemas on it:

1. Query the indexer for attestations with `timeCreated` after the cursor, ordered by `(timeCreated, id)`, 30 per page, selecting the raw `data`.
2. Send the page to `process`.
3. Upsert records and advance the cursor in one transaction.
4. Repeat until a page is short or the run's time budget is used.

**Offchain attestations the indexer already holds (my call).** The EAS indexers also return offchain attestations that were published to easscan (`isOffchain: true`). These are ingested, because Astral shows them today, but as a third source value, `offchain_indexed`, with `signed_envelope` null. The read API marks them as not signature-verified by this service. If the same `(chain_id, uid)` later arrives through `POST /v1/attestations` with a valid signature, the record is upgraded to `offchain` and the envelope stored.

A separate sweep per chain picks up revocations (`revocationTime` after the revocation cursor) and updates existing records. Requests retry with backoff. A chain whose indexer is down is skipped and its error recorded; other chains continue.

Notes:

- What does "If the same `(chain_id, uid)` later arrives through `POST /v1/attestations` with a valid signature, the record is upgraded to `offchain` and the envelope stored." really mean? How would an attestation not be "signature-verified" if we can verify the attestation object? We can verify the RAW data of an offchain attestation by passing it through a validator.  if the offchain object was tweaked with a different signer, the signature would fail.  So what exactly is a "valid signature" in this context? Are we saying that if an offchain attestation was was published to our indexing service, it would be marked as "not signature-verified" but if submitted and published through EASScan, our index would pick it up and then mark that attestation as "signature-verified"?
- As noted about above about registering schemas, if an offchain attestation is submitted attestation and doesn't meet the minimum compliance requirements, the attestation is not indexed.

- We should also look into publishing offchain attestations to IPFS, similar to what [EAS can do](https://docs.attest.org/docs/tutorials/storing-offchain-data#publishing-to-ipfs). That way, an offchain attestation can persist and be verified by anyone.

### 9.3 Offchain intake

`POST /v1/attestations` with this body **(my call)**:

```json
{
  "attestation": { "...": "EAS offchain attestation JSON, as the EAS SDK and SignedOffchainAttestation.toJson produce" },
  "schema": { "schema": "string lp_version,...", "resolver": "0x…", "revocable": true }
}
```

`schema` is optional. It only matters when the schema is not yet in the registry.

**Which chain an offchain record belongs to:** the chain id in the attestation's signed EIP-712 domain. The verifier already requires that domain to match a known chain's EAS address. `schemas` stays keyed `(chain_id, uid)`, and approval is per chain. `POST /admin/schemas` takes the schema string, resolver, revocable flag and a list of chain ids (or `all` for every enabled chain) and creates one row per chain.

1. Enforce a body size limit and a per-IP rate limit. No account or API key is needed: the signature is the proof of authorship **(my call)**.
2. `verify-offchain`. A failure returns `422` with the verification code.
3. Look up `(chainId, schemaUid)` in `schemas`. Not found or not approved returns `422 schema_not_approved`. If the request included `schema` and its computed UID matches, the schema is recorded as `discovered` on that chain for an admin to review.
4. `process`. Status `invalid` returns `422` with the issues and stores nothing **(my call)**: unlike an onchain record, the submitter can fix and resubmit. `valid_with_warnings` is accepted and the warnings are returned.
5. Insert with `source = offchain`. A repeat of the same `(chain_id, uid)` returns `200` with the existing record; a new one returns `201`.

`POST /v1/verify` runs steps 2 to 4 and returns the result without storing anything. It gives clients a free compliance check.

Out of scope for v1: onchain revocation of offchain attestations (`revokeOffchain`) and onchain timestamps of offchain UIDs. Both are later sources that update existing records.

## 10. Read API

All responses are JSON. An OpenAPI document is generated from the route schemas and served by the API.

### 10.1 OGC API Features (the main surface)

Part 1 Core with GeoJSON and OpenAPI 3.0 conformance: `/`, `/conformance`, `/collections`, `/collections/{id}`, `/collections/{id}/items`, `/collections/{id}/items/{featureId}`.

- **Collections.** `all` holds every record. Each approved schema is also a collection, identified by `{chainId}-{schemaUid}`, with an optional human-readable alias set by an admin.
- **Feature id:** `{chainId}:{uid}`.
- **Properties.** In `all`: the envelope and canonical fields, with `extras` nested as an object. In a schema's collection: the same, with that schema's extra fields flattened to top-level properties.
- **Standard parameters:** `bbox`, `datetime`, `limit`. Paging uses opaque cursors through `next` links, not offsets.
  - `datetime` filters on attestation `time`, which every record has **(my call)**. `event_time` is filterable separately.
- **Extra filters:** `chain`, `attester`, `recipient`, `source`, `location_type`, `event_time`, `validation`, `revoked`. In a schema's collection, any extra field can be filtered by equality (`?memo=...`).
- **Defaults:** revoked records are excluded, and `invalid` records are excluded. `validation=any` and `revoked=any` include them **(my call)**.
- Records with no geometry are returned with `geometry: null`. A `bbox` filter excludes them.

### 10.2 REST

| Route | Purpose |
|---|---|
| `GET /v1/records/{chainId}:{uid}` | The full record: envelope, canonical fields, extras, validation issues, `data_hex`, and `signed_envelope` for offchain records. Enough for a client to verify it independently. |
| `GET /v1/schemas`, `GET /v1/schemas/{chainId}/{uid}` | The registry, filterable by `chain`, `generation`, `tier`, `status`. Near-compliant schemas are visible here with their problems. |
| `GET /v1/chains` | Enabled chains and their sync state. |
| `GET /v1/stats` | Counts by chain, schema, source and validation status, read from the database. |
| `POST /v1/attestations`, `POST /v1/verify` | Offchain intake and dry-run (section 9.3). |
| `GET /health` | Liveness, database, engine pool. |

### 10.3 Admin

Protected by a bearer token from the environment. No dev-mode bypass.

- `POST /admin/schemas/rescan`: run discovery now.
- `POST /admin/schemas`: add a schema by string.
- `PATCH /admin/schemas/{chainId}/{uid}`: approve, reject, set an alias.
- `POST /admin/sync`: run attestation sync now, optionally for one chain or schema.
- `POST /admin/reprocess`: re-run `process` over stored records after an engine or rule-set upgrade. This works because `data_hex` is kept.

Notes:

- I think we need to better scope the MVP admin endpoints. I don't see a need for `PATCH /admin/schemas/{chainId}/{uid}` at this time, actually I don't think I understand the original idea behind this endpoint.  I see a note about an "alias table" which sounds like a form for whitelisting.
- How are we going to handle admin authentication and authorization? I don't fully understand authentication schemes and implementing these types of designs so I need more clarity on how this is going to work.

### 10.4 GraphQL

Astral has a GraphQL API. Here it is deferred to after v1, as a read-only layer over the same query code **(my call)**. OGC Features plus REST cover the same queries, and a third surface triples the test matrix before the core is proven.

- Isn't GraphQL how EAS attestations are queried from the EAS indexers? Isn't that necessary so we can query the attestations and cache them on our own indexer? I think we need to clarify the purpose of GraphQL in this design. Is it just for clients to query the indexed data, or is it also for the service to query EAS attestations?

## 11. Technology

All **(my call)**, following geo-notary where it has a precedent:

- Node 24, TypeScript run directly through type stripping, Vitest.
- Fastify for HTTP, with JSON-schema validation that also generates the OpenAPI document.
- Postgres 16+ with PostGIS, accessed through parameterized SQL. Plain SQL migration files.
- Dart 3.11 for the engine, pinned `location_protocol` version.
- Multi-stage Dockerfile as in geo-notary: a Dart stage compiles `lp_engine`, a Node stage runs the server. `docker compose` brings up the service with PostGIS for local development.

## 12. Testing

- **Engine (Dart).** Unit tests for the decoder, classifier, generation mapping, validation and geometry. Classifier tests use real schema strings from the research crawl ([classified.tsv](../research/eas-crawl/classified.tsv)). Decoder tests round-trip against `AbiEncoder`.
- **Cross-check (Node).** Decode the same fixtures with viem or the EAS SDK and compare with the engine, as geo-notary's `abi-crosscheck` test does. Verify EAS-SDK-signed offchain attestations with the engine, and engine-accepted ones with the EAS SDK.
- **Pipeline.** Recorded indexer responses replayed against a real PostGIS: paging across a same-second boundary, a truncated response, a new schema on a chain with existing records, revocation.
- **API.** Route tests against a seeded database, plus the OGC API Features conformance suite.

## 13. Build order

1. Engine: worker protocol, `info`, `classify-schema`, `process`, `verify-offchain`, with tests.
2. Node engine pool, database schema, chain and schema registry, discovery, admin approval.
3. Onchain ingestion and revocation sweep.
4. OGC Features and REST read routes.
5. Offchain intake and `/v1/verify`.
6. Later: GraphQL, CQL2 filtering, an onchain RPC log source, offchain revocations and timestamps, upstream PRs to `location_protocol`.

Each step is usable on its own. After step 4 the service matches Astral's read functionality.

## 14. Left to the builder

- Repository layout beyond `packages/index-engine` and `src/`.
- Engine pool size, batch size, timeouts and time budgets.
- The exact classifier rule table, guided by the research report's tiers and the spec authors' answers.
- The H3 library. If no Dart option is workable, derive H3 cell boundaries in Node and record that as the one exception to "geometry comes from the engine".
- Cursor encoding, rate-limit numbers, body size limit.
- Index choices beyond the ones named.
- Whether `verify-offchain` uses an upstream keyless verifier or constructs an `OffchainSigner` with a throwaway signer until that lands.

## 15. Open questions for the spec authors

These come from the research report and affect the classifier's rules, not the architecture:

- Is `lp_version` a string or `uint8`? This should be a string. I will need update the spec page to reflect this.
- Which schema UID is canonical for v0.2? Not sure what "canonical" means in this context. Is it the schema UID of the four fields that are required for v0.2?
- Is bare `geojson` an accepted `location_type`? Yeah, let's accept it, but we can note that it isn't fully compliant with the spec like invalid `location_type` values.
- Should the `EPSG:4326` short form of `srs` be normalized? No, let's not normalize it. We can just note that it is deprecated and not fully compliant with the spec.

Notes:

- I think all attestations that (ones that are queried from EAS Scan or manual offchain submissions) should all be indexed.  The main purpose for that is so we can have a complete history of all attestations that have been submitted and contain the schema field names (srs, location_type, location, and optionally lp_version for legacy schemas) regardless of the data types. That way, we get a wider breadth of data to analyze. It's cheap enough to store and flag with the indexer data model that can be used to filter out invalid records when a user queries the indexer for location attestations.

What the handoff flags as open questions:

- Users and queries: you haven’t said who uses this API or what they need to query; the draft filled that in with assumptions. The first candidate app for the read API is for the garden crawl dashboard; see /home/danny/Projects/garden-crawl-dashboard/frontend/. The second candidate is the Astral [API MCP](https://github.com/DecentralizedGeo/astral-api-mcp). The third candidate is a user who's making a geospatial query via the API endpoint (i.e. curl or Postman) to get location attestations for a given area, time range, or latest x attestations, etc. The draft assumes the API is public and anonymous, and that the queries are spatial, temporal and attribute-based. The draft also assumes that the API is read-only, and that the offchain intake is separate from the read API.
- Legacy data: whether the roughly 950 legacy Astral attestations are in scope, or only v0.2 data going forward. We're gonna go with all attestations that contain the required fields, regardless of schema version. See my comment above
- Offchain intake: whether it is anonymous and public, and whether submitting should mean publishing for location data. We won't be tracking who submits offchain attestations. The identify is defined by the signature on the attestation.
- Schema approval: a curated index with an admin gate, or open ingestion of anything compliant. See my comments in section 9.1 above.
- Compatibility: whether Astral route compatibility or GraphQL matters to anyone. See my comments in section 10.4 above.
- Upstream work: how much should land in location_protocol versus stay here. This is something that we can identify after we have a working prototype and can see what is reusable and what is not. We can also identify what is needed to be added to the location_protocol library to support the indexer.
- Design gap: the draft only passes CRS84 / EPSG:4326 through, so legacy EPSG:3857 records would get no geometry. The indexer should still derive that geometry and store it, so queries can find it.
- Geospatial queries: Shouldn't that be done at the database level or at the very least via some geospatial typescript library? As I understand it, the Dart engine is only responsible for decoding and validating the attestations, not for doing geospatial queries.
