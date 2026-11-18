# Location index API: greenfield design

**Date:** 2026-11-17
**Status:** approved by the user on 2026-11-17, after two rounds of review. Revised 2026-11-18 at the user's direction: v1 is cut to onchain indexing and reading (section 2.1), and the record flags and terms changed (section 1.2). No implementation plan yet; the user has not asked for one. Section 16 lists what is still open.
**Name:** `geo-index` (a sibling to `geo-notary`)
**Background:** [schema-agnostic redesign research](../research/2026-11-17-schema-agnostic-redesign.md)

Lines marked **(my call)** are choices Claude made. The user went through each of them before approving and raised one comment, on the attestation routes, which is resolved in section 10.2. Everything else under "Decided" came from the user.

---

## 1. Intent

Build a new service, from scratch, that does what the Astral API does (index Location Protocol attestations and serve them for spatial queries) without the Astral API's coupling to one EAS schema. It should be more open and flexible than Astral:

- any schema that carries the Location Protocol fields can be indexed, not one hard-coded UID
- signed offchain attestations can be submitted directly, so the index can serve data EAS Scan never sees
- one definition of "compliant" is shared with the mobile apps and geo-notary, because it lives in the `location_protocol` Dart library

The research report found that making the existing API schema-agnostic is close to a rewrite of its ingestion pipeline and storage. This design is the alternative: start clean.

**The main goal (in the user's words) is downstream:** indexing and serving attestations so third parties can discover them and independently re-verify them.

### 1.1 Who uses it (from the user)

1. **The Garden Crawl Dashboard backend.** It was designed around the Astral API as its attestation gateway. The user expects to build an ETL pipeline that pulls from the geo-index API, transforms the records and stores them in the dashboard's own database; the dashboard then queries only that database, which adds review status, proofcheck results and media. geo-index populates that backend. It does not replace it. An ETL needs to ask "what changed since my last pull", including revocations (section 10.1).
2. **The Astral API MCP.** The user supplies the endpoint to query. Today the MCP calls Astral's `GET /api/v0/location-proofs` (with `chain`, `prover`, `limit`, `offset`), `/config` and `/health`, so it will need updating for this service.
3. **Someone querying directly** with curl or Postman: location attestations for an area, a time range, or the latest N.

The read API is public and anonymous.

### 1.2 Terms (agreed with the user)

The full list is in [GLOSSARY.md](../../GLOSSARY.md).

| Term | Meaning |
|---|---|
| **Attestation** | The signed EAS object itself, onchain or offchain. |
| **Record** | The index's entry for one attestation: the attestation plus what the index derived from it (geometry and flags). The user chose "record" for what the API serves, because the indexed data are geospatial records. Note: this service implements OGC API Features, not OGC API Records, which is a separate standard for metadata catalogues. |
| **Indexable** (schema) | The schema string has the location fields (`srs`, `location`, and `location_type` or `locationType`; `lp_version` is optional so that legacy schemas qualify) under any generation's names, whatever their data types. This is the only gate on what gets indexed. |
| **Generation**, **problems** (schema) | Descriptive only: which spec generation the schema matches (`legacy`, `0.1`, `0.2`) and how it deviates from it. They never block indexing. |
| **Location-valid** (record) | The record's `location` value is geospatially valid. A record that is not location-valid is stored and flagged, and is not served by queries. |
| **Compliant** (record) | One true-or-false flag: the record fully conforms to the Location Protocol spec for its stated version. The minimal schema fields are present with the correct data types, the values are valid, and `lp_version` is a valid version whose rules the schema and values meet. A record can be location-valid and queryable while not compliant. |
| **Type** (record) | Where the attestation lives: `onchain` or `offchain`. |
| **Verify**, **validate** | To verify is to confirm an attestation is authentic: its signature if offchain, the chain if onchain. To validate is to judge a record's location and its conformance to the spec, which produces the two flags. |
| **The index**, **EAS Scan** | "The index" is this service. "EAS Scan" is the service it reads attestations from. "Indexer" on its own is avoided, since it could mean either. |
| **Source** (record) | Where the index got it: `eas_scan` (EAS Scan) or `geo_index` (submitted directly; v2). |

There is no approval step and no first-class or second-class schema. Nothing is thrown away: everything that carries the location fields is stored, and the flags let queries filter.

These two flags replace the earlier three-value validation status. They carry the same information: old `valid` is compliant; old `valid_with_warnings` is location-valid but not compliant; old `invalid` is not location-valid.

## 2. Decided by the user

- Greenfield service, not a refactor of astral-api.
- Node.js server written in TypeScript, using a compiled binary of the Dart package, as geo-notary does.
- Scope: index onchain attestations **and** accept signed offchain attestations. The server holds no keys and never signs or submits anything. Accepting offchain submissions is v2 (section 2.1).
- **Engine-centred** split: Node handles HTTP, the database and scheduling. The Dart engine handles everything protocol-shaped.
- It lives in a **new repository**, not inside astral-api. It is [`DecentralizedGeo/geo-index`](https://github.com/DecentralizedGeo/geo-index), created as a private repository on 2026-11-18 (owner and visibility chosen by the user). The repo follows geo-notary's conventions (layout, CI, Docker), not astral-api's. "This repo" below means this one.

### 2.1 v1 and v2 (decided by the user, 2026-11-18)

The Garden Crawl Dashboard relies on onchain attestations and does not need schemas registered with the index, so both write routes move out of v1.

- **v1:** schema discovery from EAS Scan, ingestion of what EAS Scan holds, the flags, and the read API (OGC API Features plus the `/v1/record/` and `/v1/schema/` read routes), with the three admin job triggers.
- **v2:** `POST /v1/attestation/submit`, `POST /v1/attestation/check`, `POST /v1/schema/register`, and the engine's `verify-offchain` command. Sections 9.1 (registration) and 9.3 describe them and are kept as the v2 design.
- **Still in v1 (my call):** offchain attestations that EAS Scan already holds. They arrive through the same poll as onchain ones at no extra cost, and are served as `type = offchain`, `source = eas_scan`, with a note that this service has not checked their signature.

### 2.2 Assumptions of the system (stated by the user)

- **Everything in the index is public and permanent.** Anything onchain is already public; the index is a mirror of that, focused on geospatial data. There is no takedown or hiding, and anyone holding a signed offchain attestation may submit it.
- **The index does not judge truth.** It is a trustless environment: consumers decide which attesters and schemas they trust and verify what they need. The flags describe form, never whether a claim is true.
- **Chains are mixed.** Testnet and mainnet records sit in the same collections; callers filter by chain or by the `testnet` flag.
- **An offchain attestation's time is whatever its signer wrote.** Only an onchain timestamp of it could say otherwise, and that is out of scope.

## 3. Goals, non-goals, anti-goals

**Goals**

1. Index attestations from every indexable schema on every configured chain.
2. Accept signed offchain attestations over HTTP, verify them, and index them alongside onchain ones (v2).
3. Serve spatial, temporal and attribute queries over a standards-based read API.
4. Keep every record independently verifiable: a client can fetch the raw data or signed envelope and check it without trusting this service.
5. Keep all protocol knowledge in the Dart engine, and move the reusable parts upstream into `location_protocol`.

**Non-goals**

- Building, signing or submitting attestations (geo-notary's job).
- Migrating rows from the Astral database. The new index re-ingests from the chain.
- Route compatibility with Astral's `/api/v0` **(my call)**.
- Changes to astral-sdk.
- Verifying proof recipes or hosting media.
- Publishing submitted offchain attestations to IPFS in v1. The user wants this captured for after v1 (section 13).
- A GraphQL API for clients in v1 (section 10.4).
- Deleting, hiding or redacting records. Submitting an attestation publishes it; the docs must say so.
- Onchain timestamps of offchain attestations, revocation of offchain attestations, and any handling of expired attestations. The user has no user story for them; a revoked offchain attestation will still show as live.

**Anti-goals** (these make it a failure even if it runs)

- Filling in defaults for missing fields, as Astral's decoder does (`srs='WGS84'`, `locationType='point'`).
- Dropping records that fail validation. They are stored with flags.
- A second definition of compliance in TypeScript.
- A schema UID, field list or chain list hard-coded outside the registry tables and engine.

## 4. Constraints

- `location_protocol` 0.1.0 covers the write side only. It has no ABI decoder, no schema-string parser and no compliance classifier. Its validators throw `ArgumentError` instead of returning a result. `verifyOffchainAttestation` is an instance method on `OffchainSigner`.
- The library knows only the v0.2 field names (`lp_version`, `srs`, `location_type`, `location`). Three generations exist onchain (legacy Astral, spec 0.1.0, spec 0.2.0-rc.1); see Finding 1 of the research report.
- About 98% of attestations on the main v0.2 schema use `location_type: "geojson"`, which is not one of the library's nine types.
- The spec's EAS appendix contradicts itself on the type of `lp_version`. The user says it is a string and will correct the spec page. The classifier rules are still data, so they are easy to change.
- EAS Scan does not return a signature for offchain attestations (checked 2026-11-17 on its Sepolia and mainnet endpoints: the `Attestation` type has no signature field, and `txid` is empty on every offchain row, so there is no transaction to check against). Most offchain rows do carry an `ipfsHash` (2,241 of 2,253 on Sepolia; 13,254 of 13,771 on mainnet).
- A ProofMode offchain attestation supplied by the user (Sepolia, schema `0xde87be8a…`, EAS offchain version 2 with a salt) decodes to `lp_version` `1.0.0`, `srs` `urn:ogc:def:crs:EPSG::4326`, `location_type` bare `geojson`, a GeoJSON point in longitude-latitude order, and an integer timestamp field in **milliseconds** (the envelope `time` is in seconds). So the engine must read a third spelling of the SRS, must not apply EPSG:4326's formal latitude-first axis order to GeoJSON, and must know each generation's timestamp unit. Decoded by hand from the file; the engine's fixtures should include it. The `1.0.0` is a ProofMode bug the user will fix, but attestations already signed with it stay as they are, so the engine stores the value as submitted and flags an `lp_version` it does not recognise with a warning **(my call)**.
- EAS Scan limits: responses over about 100 KB truncate. Keep schema pages to 300 rows and attestation pages to 30. Use `timeCreated` plus `id` as the cursor. Several testnet endpoints return 502 at times.
- geo-notary spawns the engine once per request. That does not suit bulk ingestion.
- The service is long-running (workers, schedulers, a child process), so it runs as a container, not on Vercel.

## 5. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **1 (picked)** | **Engine-centred.** Node does HTTP, Postgres and scheduling. Dart does decoding, schema classification, generation mapping, validation and signature verification. | One definition of compliance, shared with mobile and geo-notary. Costs more Dart work up front, and every record crosses a process bridge. |
| 2 | Split logic. TypeScript decodes and classifies from EAS Scan's decoded JSON; Dart only validates locations and checks signatures. | Less Dart work, faster ingestion. Compliance is defined twice, which is the drift the research found between astral-sdk and the spec. |
| 3 | All-Dart server. | No bridge. Dart's PostGIS, OGC and GraphQL tooling is thin, and it gives up the TypeScript base. |

The user picked approach 1. The shared definition of compliance is what the current stack lacks, and batching keeps the bridge cost manageable.

Also considered and dropped: a thin proxy over EAS Scan with no store of its own (cannot do spatial queries or hold offchain data).

## 6. Architecture

```mermaid
flowchart LR
    indexers["EAS Scan<br/>(GraphQL, one endpoint per chain)"]
    submitters["Clients submitting<br/>signed offchain JSON"]
    readers["Clients reading"]

    subgraph service["geo-index (one container)"]
        direction LR
        subgraph sources["Sources"]
            poll["EAS Scan poll"]
            intake["Offchain POST"]
            rpc["RPC logs (later)"]
        end
        pipeline["Pipeline<br/>batches envelopes,<br/>writes records"]
        engine["lp_engine worker pool<br/>Dart, compiled native, long-lived<br/>built on location_protocol<br/>decode, classify, map, validate, verify"]
        store[("Postgres + PostGIS")]
        subgraph api["Read API"]
            ogc["OGC API Features"]
            rest["REST"]
            gql["GraphQL (later)"]
        end
    end

    indexers --> poll
    submitters --> intake
    poll --> pipeline
    intake --> pipeline
    rpc -.-> pipeline
    pipeline <-->|"NDJSON over stdio"| engine
    pipeline --> store
    store --> api
    api --> readers
```

Components:

- **Sources.** Each source turns something external into a common envelope: `{chainId, schemaUid, uid, attester, recipient, time, expirationTime, revocationTime, refUid, revocable, dataHex, source, txHash?, signedEnvelope?}`. v1 has two: the EAS Scan poller and the offchain intake endpoint. A source knows nothing about Location Protocol.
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
| `classify-schema` | `schema` string, `resolver`, `revocable` | computed `uid`; `indexable` (true or false); `generation` (`legacy`, `0.1`, `0.2`, `none`); parsed `fields`; `fieldMap` from canonical name to the schema's actual field name; `problems` |
| `process` | `items`, each an envelope plus its schema string | per item: `canonical` fields, `extras`, `geometry`, the two flags and `issues` (see 7.3) |
| `verify-offchain` (v2) | `items`, each an EAS offchain attestation JSON object | per item: `valid`, `uid`, `chainId`, `schemaUid`, `recoveredAddress`, the envelope fields, and on failure `code` and `reason` (the library's `VerificationFailure` values) |

`process` decodes `dataHex` itself, using the schema string. It does not trust EAS Scan's `decodedDataJson` **(my call)**. That keeps onchain and offchain records on one decode path and removes a dependency on EAS Scan's decoder.

### 7.3 What `process` returns

- `canonical`: `lp_version`, `srs`, `location_type`, `location`, and `event_timestamp` when the schema has one. Legacy and 0.1 field names are mapped onto these. A field the record does not have is `null`. Nothing is invented.
- `extras`: every other decoded field, by its own name, with values in JSON-safe form (big integers as decimal strings, bytes as `0x` hex).
- `geometry`: GeoJSON in the record's **own** SRS, plus `geometry_srid` (the EPSG code that SRS resolves to), or `null` when none can be derived (for example `address`, or an `srs` value the engine does not recognise). The engine does not reproject. PostGIS does (section 8).
- `location_valid`: true when the `location` value is geospatially valid for its location type.
- `compliant`: true when the record fully conforms to the spec for its stated `lp_version` (section 1.2). A record that is not location-valid is never compliant.
- `issues`: a list of `{code, field, severity, message}` that explains both flags.

Examples:

- Bare `geojson` as the location type (decided by the user): accepted, geometry is still derived from the GeoJSON `type`, and the record is location-valid but **not compliant** (`deprecated_location_type`).
- The `EPSG:4326` short form of `srs` (decided by the user): stored as submitted, not rewritten; location-valid but **not compliant** (`deprecated_srs`).
- An `lp_version` that is not a real spec version, such as ProofMode's `1.0.0`: not compliant.
- An unrecognised location type, or a location that does not parse: not location-valid, so not served by queries.

**What this means for today's data.** About 98% of attestations on the main v0.2 schema use bare `geojson`, and the ProofMode attestations also carry `lp_version` `1.0.0`. Under the user's definition almost all existing records are therefore queryable but not compliant. That is the intended reading of the flag, not a fault.

**Older generations (my reading of the user's definition).** Compliance is judged against the spec for the record's stated version. A 0.1 record is judged by the 0.1 spec. A legacy Astral record has no `lp_version` and predates the spec, so it is never compliant; it is location-valid whenever its location parses.

- Old names are mapped onto the canonical field names. Old values are **interpreted, not rewritten**: the engine holds a lookup table per generation that tells it how to read old `srs` and location-type values (for example `EPSG:4326`, `gps`, and the legacy Astral location types such as `DecimalDegrees<string>`) so geometry can be derived. The stored canonical values stay exactly as submitted, and the issue reports how the value was read. This table is internal to the engine. It is not a whitelist.
- The legacy Astral schema `0xba4171…` is indexable with generation `legacy`, so it is indexed like any other. Step 1's fixtures include legacy and 0.1 attestations sampled from EAS Scan.

**Location-valid without a geometry.** Some valid locations give no geometry: an `address`, or an `srs` the engine cannot resolve. Such a record is location-valid with `geometry: null`; it is served by non-spatial queries and left out of `bbox` results.

Geometry derivation in v1 covers `geojson-point/line/polygon`, bare `geojson`, `coordinate-decimal+lon-lat`, `wkt`, `geohash` (cell rectangle), `scaledCoordinates` and `h3` (cell boundary).

**SRS handling (decided by the user).** The engine resolves the record's `srs` value to an EPSG code and returns the geometry untouched. PostGIS reprojects it to EPSG:4326 for the `geom` column, so a legacy `EPSG:3857` record gets a queryable geometry. An `srs` value that resolves to no known code gives `geometry: null` with an `unsupported_srs` warning. All spatial querying happens in PostGIS, never in the engine.

### 7.4 What moves upstream

The engine needs four things `location_protocol` lacks. They are written in `packages/index-engine` first so this project is not blocked on library releases, and each is then offered upstream as its own PR **(my call)**:

1. A generic ABI decoder, the inverse of `AbiEncoder`, driven by a schema string.
2. A schema-string parser and compliance classifier, with the generation rules as a data table.
3. A reporting form of validation that returns issues instead of throwing.
4. Offchain verification that needs no signer or private key.

Once upstream, the engine package shrinks to the worker loop, the command handlers and geometry derivation.

## 8. Data model

Postgres with PostGIS. Names are indicative.

**`chains`**: `chain_id` (pk), `name`, `testnet` (true or false; asked for by the user so testnet data can be told apart and filtered), `eas_address`, `schema_registry_address`, `eas_scan_url`, `enabled`. Seeded from the engine's `info` output plus the EAS Scan URLs.

**`schemas`**: pk `uid` (proposed by Claude, agreed by the user). A schema UID is a hash of the schema string, resolver and revocable flag and does not include the chain, so one row describes the schema wherever it is used. The schema string is always stored next to the UID.
- `schema_string`, `resolver`, `revocable`
- `indexable`, `generation`, `field_map` (jsonb), `problems` (jsonb), `rules_version`
- `origin`, descriptive only: `eas_scan` (found by discovery), `registry` (looked up onchain when an offchain submission named it) or `submitted` (registered with this service through `POST /v1/schema/register`)
- `first_seen_at`

**`schema_chains`**: pk `(chain_id, uid)`. One row per chain where the schema is registered onchain: `creator`, `registered_at`, `attestation_count` (as last reported by EAS Scan). A schema registered only with this service has no rows here, and the read API shows it as not registered onchain.

**`records`**: unique `(chain_id, uid)`.
- Envelope: `schema_uid`, `type` (`onchain` or `offchain`), `source` (`eas_scan` or `geo_index`), `attester`, `recipient`, `time`, `expiration_time`, `revocation_time`, `ref_uid`, `revocable`, `tx_hash`
- Canonical: `lp_version`, `srs`, `location_type`, `location` (jsonb), `event_time`
- `geom` `geometry(Geometry, 4326)` with a GiST index, filled by `ST_Transform` from the engine's geometry and `geometry_srid`; `source_srid` keeps the original code
- `extras` (jsonb, GIN index)
- `data_hex` (the raw ABI data), and `signed_envelope` (jsonb, offchain only: exactly what was submitted)
- `location_valid`, `compliant`, `issues` (jsonb), `engine_version`, `ingested_at`, `updated_at`

**`sync_state`**: pk `(chain_id, schema_uid, kind)` where `kind` is `attestations` or `revocations`. Holds `cursor_time`, `cursor_id`, `last_run_at`, `last_error`. A separate row per chain with `kind = schemas` tracks discovery.

A new schema starts with an empty cursor, so its full history is ingested. This is the bug the research found in Astral's per-chain `MAX(timestamp)` cursor.

How a record with a good schema but bad values is stored (the user asked for this to be spelled out): the row is written in full. The canonical columns hold whatever decoded, `geom` is null, `location_valid` and `compliant` are false, and `issues` names each problem with its field. Nothing is dropped and nothing is filled in. The user accepted this as the starting point.

## 9. Ingestion

### 9.1 Schema discovery

Decided by the user: there is no approval. A schema that is indexable is indexed.

- A discovery run queries each enabled chain's EAS Scan endpoint with the two `contains` filters from the research (one on `srs` + `location`, one on `locationType` / `location_type` / `lp_version`), sends each schema string to `classify-schema`, and upserts into `schemas`. Indexable schemas start syncing on the next run.
- A schema can also enter the registry when an offchain submission names one that is registered onchain but not yet known here (section 9.3), or by being registered with this service (below). No admin step is involved.
- Discovery runs daily and on demand.

**Registering a schema with this service (asked for by the user; v2).** `POST /v1/schema/register` takes the three inputs that define a schema: `{ "schema": "string lp_version,...", "resolver": "0x…", "revocable": true }`. The engine computes the UID and classifies the schema. An indexable one is stored with `origin = submitted` and the response returns its UID; one that is not indexable returns `422 schema_not_indexable`. A repeat returns the existing row.

- Routes are named by the user: `/v1/schema/register` and `/v1/schema/list`, so each says what it does and more can be added under `/v1/schema/`.
- An offchain attestation for any enabled chain (Sepolia, say) can be submitted against a schema that is registered only here. Verifying the signature does not involve the schema registry, and decoding only needs the string. For the same attestation to validate on EAS Scan, the schema must also be registered onchain on that chain.
- This does **not** register the schema onchain. It records the schema here so that offchain attestations against it can be decoded, and so that `GET /v1/schema/list` works as a catalogue of location schemas people can reuse or model new ones on.
- It is needed because a schema string cannot be recovered from a UID or from attestation data. The UID is a one-way hash. The attestation data is ABI-encoded values only, with no field names and no reliable type information. The string has to come from the onchain registry or from someone who knows it.
- It is public and anonymous like offchain intake, behind the same rate limit **(my call)**. A registered schema makes no claim about anyone: the UID either matches the string or it does not.

### 9.2 Onchain attestations

For each enabled chain, for the indexable schemas on it:

1. Query EAS Scan for attestations with `timeCreated` after the cursor, ordered by `(timeCreated, id)`, 30 per page, selecting the raw `data`.
2. Send the page to `process`.
3. Upsert records and advance the cursor in one transaction.
4. Repeat until a page is short or the run's time budget is used.

**Offchain attestations EAS Scan already holds (my call).** EAS Scan also returns offchain attestations that were published to it (`isOffchain: true`). These are ingested, because Astral shows them today, as `type = offchain`, `source = eas_scan`, with `signed_envelope` null.

What "signature-verified" means here: verifying an offchain attestation needs the whole signed object (the `sig` and `signer` in the EAS JSON). A submission to `POST /v1/attestation/submit` carries it, so this service checks the signature itself. An EAS Scan row does not (section 4): it has the decoded fields but no signature and no transaction, so this service is taking EAS Scan's word that the attestation was signed. The read API says so on those records. Two ways such a record becomes verified:

- In v2, the same `(chain_id, uid)` is submitted to `POST /v1/attestation/submit` with its signed object. The envelope is stored and the record is marked as checked.
- After v1 (decided by the user): the row's `ipfsHash` is used to fetch the published object and verify it, as part of the IPFS publishing work in section 13. Most offchain rows have one. **Not confirmed:** one fetch was tried on 2026-11-17 and no public gateway served the file, so it is unverified that the IPFS object contains the signature, or that the files are still retrievable.

This applies to offchain attestations only. An onchain attestation has no signature to check: the transaction is the proof, and anyone can check the record against the chain.

A separate sweep per chain picks up revocations (`revocationTime` after the revocation cursor) and updates existing records. Requests retry with backoff. A chain whose EAS Scan endpoint is down is skipped and its error recorded; other chains continue.

### 9.3 Offchain intake (v2)

`POST /v1/attestation/submit`. The body is the EAS offchain attestation object itself, with no wrapper **(my call)**: the `{ "sig": { domain, primaryType, types, signature, uid, message }, "signer": "0x…" }` JSON shown in the EAS docs' [verify example](https://docs.attest.org/docs/developer-tools/verify-attestation#example-attestation) and [raw-data download](https://docs.attest.org/docs/tutorials/storing-offchain-data#download-the-raw-data), which is also what `SignedOffchainAttestation.toJson` produces. A file downloaded from EAS Scan can be posted as it is. An earlier draft wrapped it with an optional schema; `POST /v1/schema/register` (section 9.1) replaces that.

**Which chain an offchain record belongs to:** the chain id in the attestation's signed EIP-712 domain. The verifier already requires that domain to match a known chain's EAS address.

1. Enforce a body size limit and a per-IP rate limit. No account or API key is needed, and the service does not track who submits: the signature on the attestation is the identity (decided by the user).
2. `verify-offchain`. A failure returns `422` with the verification code.
3. Resolve the schema, in this order: the `schemas` table (which includes schemas registered with this service); the onchain registry on the attestation's chain, then on the other enabled chains. If it is in none of them, that is, not registered onchain on any enabled chain and not registered here, return `422 schema_unknown` with a pointer to `POST /v1/schema/register`.
4. `classify-schema` on a newly resolved schema. Not indexable returns `422 schema_not_indexable` and stores nothing. Otherwise the schema is added to `schemas` automatically.
5. `process`. The record is stored whatever its flags, and the issues are returned in the response.
6. Insert with `type = offchain`, `source = geo_index`. A repeat of the same `(chain_id, uid)` returns `200` with the existing record and never creates a duplicate; a new one returns `201`.

So a submission is refused for exactly three reasons: a bad signature, a schema that cannot be resolved, or a schema that is not indexable.

`POST /v1/attestation/check` runs steps 2 to 5 and returns the result without storing anything: it verifies the signature and validates the values. It is named "check" because it does both.

Out of scope: onchain revocation of offchain attestations (`revokeOffchain`) and onchain timestamps of offchain UIDs. Both are later sources that update existing records.

## 10. Read API

All responses are JSON. An OpenAPI document is generated from the route schemas and served by the API.

### 10.1 OGC API Features

Part 1 Core with GeoJSON and OpenAPI 3.0 conformance: `/`, `/conformance`, `/collections`, `/collections/{id}`, `/collections/{id}/items`, `/collections/{id}/items/{featureId}`.

- **Collections.** `all` holds every record. Each indexable schema is also a collection, identified by `{chainId}-{schemaUid}`.
- **Feature id:** `{chainId}:{uid}`. OGC requires an id that is unique within a collection, and a UID alone is not guaranteed unique across chains. The plain routes in 10.2 use the bare UID.
- **Properties.** In `all`: the envelope and canonical fields, with `extras` nested as an object. In a schema's collection: the same, with that schema's extra fields flattened to top-level properties.
- **Standard parameters:** `bbox`, `datetime`, `limit`. Paging uses opaque cursors through `next` links, not offsets.
  - `datetime` filters on attestation `time`, which every record has **(my call)**. `event_time` is filterable separately.
- **Changes since a point in time (my call).** `updated_since` returns records ingested, revoked or reprocessed after the given time, ordered by that time, with revoked records included. It exists for pull-based consumers such as the dashboard's ETL, which `datetime` cannot serve: an attestation can be ingested or revoked long after its own timestamp.
- **Extra filters:** `chain`, `testnet`, `attester`, `recipient`, `type`, `source`, `location_type`, `event_time`, `compliant`, `revoked`. In a schema's collection, any extra field can be filtered by equality (`?memo=...`).
- **Defaults:** revoked records are excluded; `revoked=any` includes them **(my call)**. Records that are not location-valid are not served by these queries (decided by the user). Compliant and non-compliant records are both returned unless `compliant` is given.
- Records with no geometry are returned with `geometry: null`. A `bbox` filter excludes them.

### 10.2 REST

| Route | Purpose |
|---|---|
| `GET /v1/record/list` | Query many records. Every filter is a query parameter: `chain`, `testnet`, `schema`, `attester`, `recipient`, `type`, `source`, `location_type`, `bbox`, `datetime`, `event_time`, `updated_since`, `compliant`, `revoked`, `limit`. Returns a GeoJSON FeatureCollection with a `next` link. It runs the same query code, with the same defaults, as the OGC routes in 10.1. Both are in v1 (decided by the user); the OGC routes are there so GIS tools such as QGIS can load the index directly as a layer. |
| `GET /v1/record/{uid}` | One record in full: envelope, canonical fields, extras, both flags and their issues, `data_hex`, and `signed_envelope` where the index holds one. Enough for a client to re-verify it independently. This is the only route that returns a record that is not location-valid (decided by the user), so flagged records can still be inspected. The chain is not part of the route (decided by the user); it is the optional filter `?chain=`. A UID is a hash that does not include the chain, so the same UID can in principle exist on two chains. If it does and no `chain` is given, the response is an error that lists the chains to choose from **(my call)**. |
| `GET /v1/schema/list`, `GET /v1/schema/{uid}` | The catalogue of schemas, filterable by `chain`, `generation`, `origin`. Each is shown with its schema string, its problems and the chains it is registered on. |
| `POST /v1/schema/register` (v2) | Register a schema with this service (section 9.1). |
| `GET /v1/chains` | Enabled chains and their sync state. |
| `GET /v1/stats` | Counts by chain, schema, type, source and each flag, read from the database. This is where records that are not location-valid can be counted. |
| `POST /v1/attestation/submit`, `POST /v1/attestation/check` (v2) | Offchain intake and dry-run (section 9.3). These keep "attestation" in the route because an attestation is what is submitted (agreed by the user). |
| `GET /health` | Liveness, database, engine pool. |

### 10.3 Admin

Agreed with the user: the MVP has three endpoints, and each only starts a job. None changes what a schema or record is.

- `POST /admin/schemas/rescan`: run discovery now.
- `POST /admin/sync`: run attestation sync now, optionally for one chain or schema.
- `POST /admin/reprocess`: re-run `process` over stored records after an engine or rule-set upgrade. This works because `data_hex` is kept.

Dropped: adding a schema by hand, and approving, rejecting or naming one. With no approval step there is nothing for them to do.

**Sign-in.** One long random secret is set in the server's environment (`ADMIN_TOKEN`). A caller sends it as `Authorization: Bearer <secret>`, and the server compares it with its own copy. There are no users, roles or login flow: whoever holds the secret can call all three endpoints. If the variable is unset, the admin routes are off. There is no dev-mode bypass.

### 10.4 GraphQL

Two different things share the name:

- **geo-index as a GraphQL client of EAS Scan.** This is how ingestion reads schemas and attestations (section 9). It is in v1.
- **geo-index offering a GraphQL API to its own clients.** Astral has one. Here it is deferred to after v1, as a read-only layer over the same query code **(my call)**. None of the three clients in section 1.1 needs it, and a third surface triples the test matrix before the core is proven.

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
- **Pipeline.** Recorded EAS Scan responses replayed against a real PostGIS: paging across a same-second boundary, a truncated response, a new schema on a chain with existing records, revocation.
- **API.** Route tests against a seeded database, plus the OGC API Features conformance suite.

## 13. Build order

1. Engine: worker protocol, `info`, `classify-schema`, `process`, with tests.
2. Node engine pool, database schema, chain and schema registry, discovery.
3. Onchain ingestion and revocation sweep.
4. OGC Features and REST read routes.
5. **v2:** `verify-offchain`, offchain intake, `/v1/attestation/check` and schema registration.
6. Later: GraphQL, CQL2 filtering, an onchain RPC log source, offchain revocations and timestamps, upstream PRs to `location_protocol`, and publishing submitted offchain attestations to IPFS as [EAS does](https://docs.attest.org/docs/tutorials/storing-offchain-data#publishing-to-ipfs), so they persist and anyone can verify them. The IPFS idea is captured here to discuss after v1; it needs a pinning service, and it makes publication permanent.

Each step is usable on its own. v1 is steps 1 to 4, after which the service matches Astral's read functionality and can feed the Garden Crawl Dashboard's ETL.

## 14. Left to the builder

- Repository layout beyond `packages/index-engine` and `src/`.
- Engine pool size, batch size, timeouts and time budgets.
- The exact classifier rule table, guided by the research report and section 1.2.
- The H3 library. If no Dart option is workable, derive H3 cell boundaries in Node or PostGIS and record that as the one exception to "geometry comes from the engine".
- Cursor encoding, rate-limit numbers, body size limit.
- Index choices beyond the ones named.
- Whether `verify-offchain` uses an upstream keyless verifier or constructs an `OffchainSigner` with a throwaway signer until that lands.

## 15. Spec questions, answered by the user

- **`lp_version` type:** a string. The user will update the spec page.
- **Canonical v0.2 UID:** dropped. With every indexable schema indexed, nothing here depends on one UID being "the" v0.2 schema.
- **Bare `geojson` as a `location_type`:** accepted, flagged as not fully compliant.
- **`EPSG:4326` short form of `srs`:** not rewritten. Stored as submitted and flagged as deprecated.
- **Legacy data:** in scope. Everything that carries the location fields is indexed, whatever the generation.

## 16. Still open

- **Upstream work** (section 7.4). The user wants to decide what moves into `location_protocol` after a working prototype shows what is reusable. Section 7.4's "each offered upstream as its own PR" is therefore a proposal, not a plan.
- **The dashboard ETL's exact pulls and the MCP's updated tool set** have not been written down. Section 10 now assumes the ETL pulls by schema with `updated_since`.

Settled since the first review: IPFS verification of offchain attestations held by EAS Scan is left out of v1 and folded into the later IPFS publishing work (section 13); status plus an issue list is accepted as the starting point for validation storage (section 8).
