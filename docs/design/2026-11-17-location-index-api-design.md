# Location index API: greenfield design

**Date:** 2026-11-17
**Status:** approved by the user on 2026-11-17. **Revised 2026-11-18 after four pre-plan checks** ([docs/review/](../review/)); an adversarial review of the revision was then run and its findings folded in. The user settled the nine decisions in section 17 on 2026-11-18. The revision as a whole has not been re-approved. No implementation plan yet; the user has not asked for one.
**Name:** `geo-index` (a sibling to `geo-notary`)
**Background:** [schema-agnostic redesign research](../research/2026-11-17-schema-agnostic-redesign.md). That report predates the [glossary](../../GLOSSARY.md) and uses older words ("indexer", "tier", "approved").

Lines marked **(my call)** are choices Claude made; the user approved those listed in section 18 on 2026-11-18. Any marked inline but not in that list, and the later ones listed there, are unreviewed. Section 17 records the nine decisions the review raised, all now settled by the user. Everything else under "Decided" came from the user.

---

## 1. Intent

Build a new service, from scratch, that indexes attestations carrying Location Protocol fields and serves them as records for spatial queries, without coupling to one EAS schema. It should be open and flexible:

- any schema that carries the Location Protocol fields can be indexed, not one hard-coded UID
- records come from every supported chain and are queried together
- there is one definition of "compliant", held in the Dart engine. In v1 that definition lives in this repository only. Sharing it with the mobile apps and geo-notary, by moving it into the `location_protocol` library, is the aim and is not yet planned (section 16).

The research report found that making the existing Astral API schema-agnostic is close to a rewrite of its ingestion pipeline and storage. This design is the alternative: start clean.

**The main goal (in the user's words) is downstream:** indexing and serving attestations so third parties can discover them and independently re-verify them.

### 1.1 Who uses it (from the user)

1. **The Garden Crawl Dashboard backend.** It was designed around the Astral API as its attestation gateway. The user expects to build an ETL pipeline that pulls from the geo-index API, transforms the records and stores them in the dashboard's own database; the dashboard then queries only that database, which adds review status, proofcheck results and media. geo-index populates that backend. It does not replace it. An ETL needs to ask "what changed since my last pull", including revocations (section 10.1).
2. **The Astral API MCP.** The user supplies the endpoint to query. Today the MCP calls Astral's `GET /api/v0/location-proofs` (with `chain`, `prover`, `limit`, `offset`), `/config` and `/health`, so it will need updating for this service.
3. **Someone querying directly** with curl or Postman: records for an area, a time range, or the latest N.

The read API is public and anonymous.

### 1.2 Terms (agreed with the user)

The full list is in [GLOSSARY.md](../../GLOSSARY.md).

| Term | Meaning |
|---|---|
| **Attestation** | The signed EAS object itself, onchain or offchain. |
| **Record** | The index's entry for one attestation: the attestation plus what the index derived from it (geometry and flags). The user chose "record" for what the API serves, because the indexed data are geospatial records. Note: this service implements OGC API Features, not OGC API Records, which is a separate standard for metadata catalogues. |
| **Indexable** (schema) | The schema string has fields named exactly `srs`, `location`, and `location_type` or `locationType` (case-sensitive whole names), whatever their data types. A version field is optional so that legacy schemas qualify. This is the only gate on what gets indexed. |
| **Generation**, **problems** (schema) | Descriptive only: which spec generation the schema's field names match, and how the schema deviates from it. They never block indexing. |
| **Location-valid** (record) | The record's `location` value is geospatially valid for its stated location type. It is about the value and its type, not the `srs`. A record that is not location-valid is stored and flagged. List queries leave it out unless the caller asks with `location_valid=false` or `location_valid=any`; `GET /v1/record/{uid}` always returns it (decided by the user, revised 2026-11-18). |
| **Compliant** (record) | One true-or-false flag: the record fully conforms to the Location Protocol spec for its stated version. The minimal schema fields are present with the correct data types, the values are valid, and the version is a valid one whose rules the schema and values meet. A record can be location-valid and queryable while not compliant. |
| **Type** (record) | Where the attestation lives: `onchain` or `offchain`. |
| **Source** (record) | Where the index got it: `eas_scan` or `geo_index` (submitted directly; v2). |
| **Verify**, **validate** | To verify is to confirm an attestation is authentic: its signature if offchain, the chain if onchain. To validate is to judge a record's location and its conformance to the spec, which produces the two flags. |
| **The index**, **EAS Scan** | "The index" is this service. "EAS Scan" is the service it reads attestations from. "Indexer" on its own is avoided, since it could mean either. |

There is no approval step and no first-class or second-class schema. Nothing is thrown away: every attestation on an indexable schema is stored, and the flags let queries filter.

**Generation is read from the field names (my call).** The rule is total: a schema with a `location_type` field is `0.2`; otherwise one with `locationType` and `specVersion` is `0.1`; otherwise it is `legacy`. A schema whose names mix generations (both type fields, or `locationType` with `lp_version`, or `location_type` with `specVersion`) still gets the generation this rule gives, plus a problem, `mixed_generation_names`, and its records are never compliant. In the review's data no indexable schema mixes names (26 are `0.2`, 7 are `0.1`, 17 are `legacy`).

## 2. Decided by the user

- Greenfield service, not a refactor of astral-api.
- Node.js server written in TypeScript, using a compiled binary of the Dart package, as geo-notary does.
- Scope: index onchain attestations **and** accept signed offchain attestations. The server holds no keys and never signs or submits anything. Accepting offchain submissions is v2 (section 2.1).
- **Engine-centred** split: Node handles HTTP, the database and scheduling. The Dart engine handles everything protocol-shaped.
- It lives in a **new repository**, not inside astral-api: [`DecentralizedGeo/geo-index`](https://github.com/DecentralizedGeo/geo-index), created as a private repository on 2026-11-18. The repo follows geo-notary's conventions (layout, CI, Docker), not astral-api's. geo-notary is a separate repository (`DecentralizedGeo/geo-notary`); a builder needs read access to it.

### 2.1 v1 and v2 (decided by the user, 2026-11-18)

The Garden Crawl Dashboard relies on onchain attestations and does not need schemas registered with the index, so both write routes move out of v1.

- **v1:** schema discovery from EAS Scan, ingestion of what EAS Scan holds, the flags, and the read API (OGC API Features plus the `/v1/record/` and `/v1/schema/` read routes), with the three admin job triggers.
- **v2:** `POST /v1/attestation/submit`, `POST /v1/attestation/check`, `POST /v1/schema/register`, and the engine's `verify-offchain` command. Sections 9.1 (registration) and 9.3 describe them and are kept as the v2 design.

Added by Claude, not decided by the user:

- **Also in v1 (my call):** `GET /v1/chain/list`, `GET /v1/stats` and `GET /health`.
- **Also in v1 (my call):** offchain attestations that EAS Scan already holds. They arrive through the same poll as onchain ones, as `type = offchain`, `source = eas_scan`. EAS Scan returns a signed package for each (section 4), so v1 stores it, which lets third parties re-verify these records. All 26 found on indexable schemas verify (section 4).
- **Decided by the user, 2026-11-18 (O1):** the index does not verify those packages itself in v1. `verify-offchain` stays in v2, and `signature_status` is `not_verified` on every offchain record until then.

Several columns and filters have only one possible value until v2 (`source` is always `eas_scan`; schema `origin` is always `eas_scan`). They are kept in v1 so the data model does not change when v2 lands.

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
4. Keep every record independently verifiable: a client can fetch the raw data or the signed package and verify it without trusting the index.
5. Keep all protocol knowledge in the Dart engine.

**Non-goals**

- Building, signing or submitting attestations (geo-notary's job).
- Migrating rows from the Astral database. The index ingests afresh from EAS Scan.
- Route compatibility with Astral's `/api/v0` **(my call)**.
- Changes to astral-sdk.
- Verifying proof recipes or hosting media.
- Publishing submitted offchain attestations to IPFS. The user wants this captured for after v2 (section 13).
- A GraphQL API for clients (section 10.4).
- Deleting, hiding or redacting records. Submitting an attestation publishes it; the docs must say so.
- Onchain timestamps of offchain attestations, finding revocations of offchain attestations that EAS Scan does not report, and any handling of expired attestations. The user has no user story for them; the record of a revoked offchain attestation may still show as live.

**Anti-goals** (these make it a failure even if it runs)

- Filling in defaults for missing fields, as Astral's decoder does (`srs='WGS84'`, `locationType='point'`).
- Dropping attestations that fail validation. They are stored with flags.
- A second definition of compliance in TypeScript.
- A schema UID or field list hard-coded outside the registry tables and engine. The chain list is configuration, loaded into the `chains` table (section 8).

## 4. Constraints

- `location_protocol` 0.1.0 covers the write side only. It has no schema-string parser, no schema classifier and no decoder of its own. Its validators throw `ArgumentError` instead of returning a result. `verifyOffchainAttestation` is an instance method on `OffchainSigner`.
- Of the library, only `SchemaField` was reusable in the spike. `SchemaDefinition` always prepends the four Location Protocol fields, so it cannot represent a legacy schema or any schema as registered, and `SchemaUID.compute` only accepts a `SchemaDefinition`. The engine needs its own UID computation until the library changes.
- A generic ABI decoder already exists in `on_chain`, a dependency of `location_protocol`: build a tuple parameter from the schema fields and decode. It rejects malformed data by throwing `Error` subclasses with raw messages, returns addresses in mixed-case checksum form, and does not export the address type from its main entry point. The spike's decoder does not handle tuple or struct fields.
- The library knows only the v0.2 field names (`lp_version`, `srs`, `location_type`, `location`). Three generations exist onchain (legacy Astral, spec 0.1.0, spec 0.2.0-rc.1); see Finding 1 of the research report.
- The spec is inconsistent about itself. No spec page states its own version number; every payload example in the 0.2 spec writes `"lp_version": "1.0.0"`; the EAS appendix gives `uint8 lp_version` where the data model says string. The user says `lp_version` is a string and will correct the spec page. See the [compliance rule draft](../review/2026-11-18-compliance-rules.md).
- **EAS Scan returns a signed package for offchain attestations.** For an offchain row, the `data` field is not ABI hex but a JSON string `{"sig": {domain, primaryType, types, signature, uid, message: {…, data: "0x…"}}, "signer": "0x…"}`. `txid` is empty on offchain rows. (An earlier version of this design said EAS Scan returns no signature. That was wrong: the check looked for a signature field and never read `data`.) How far this has been checked, all by Claude with ad hoc queries on 2026-11-18 that were not saved as scripts:
  - The spike found it on one legacy row.
  - 200 of 200 sampled offchain rows on each of the Ethereum mainnet and Base endpoints carry a signature and signer. Those rows are on other schemas, not indexable ones.
  - On the two main indexable schemas, all 23 offchain rows found carry a signature and signer: 21 on the legacy schema on Sepolia (20 with EAS offchain version 2, one with version 1) and 2 on `0xde87be8a…` on Base Sepolia.
  - **All 26 offchain packages on indexable schemas verify (one-off check, 2026-11-18).** The 23 above plus 3 on two other indexable schemas on Sepolia. Each was checked with the EAS SDK (2.10.0) and separately by plain EIP-712 recovery with ethers: the recovered address is the package's `signer` and the row's attester, the package's `uid` is the row's id, and the signed domain names the right chain and EAS contract. This covers 25 packages of offchain version 2 and one of version 1. The script and its output are in [docs/review/offchain-verify/](../review/offchain-verify/). It was run with the EAS SDK, not the engine: whether the Dart library verifies these packages, version 1 included, is still unchecked.
- **Real data, measured 2026-11-18** ([rules against data](../review/2026-11-18-rules-vs-data.md)). 1,742 attestations were fetched; 1,703 are on indexable schemas, and 1,568 of those were decoded by EAS Scan. The values come from EAS Scan's decoding, not the engine's.
  - 19 distinct location-type strings are in use, including `GeoJSON`, `GeoJSON:Point`, `geoJson`, `Point` and `DecimalDegrees<string>`.
  - `srs` values in use: `EPSG:4326` (914), `urn:ogc:def:crs:EPSG::4326` (514), `http://www.opengis.net/def/crs/OGC/1.3/CRS84` (67), `gps` (40), `EPSG:3857` (19), `WGS84` (14).
  - 135 legacy attestations (8%) have no decoded data on EAS Scan. 133 of them hold fewer than 32 bytes and cannot decode under any decoder; the other 2 were not tried with the engine's decoder.
  - `lp_version` `1.0.0` is on 548 records, not only ProofMode's.
  - Event timestamps are in seconds on some records and milliseconds on others within one schema.
  - `address` accepts any non-empty text, so strings such as `test-location-1773677707636` are location-valid. This follows the library.
  - Most of it is test data.
- A ProofMode offchain attestation supplied by the user (Sepolia, schema `0xde87be8a…`) is the reference fixture: `lp_version` `1.0.0`, `srs` `urn:ogc:def:crs:EPSG::4326`, bare `geojson`, a GeoJSON point in longitude-latitude order, an event timestamp in milliseconds. In v1 the engine uses its data; its signature is used in v2.
- EAS Scan limits: some responses arrive cut off as invalid JSON (the spike saw 5 of 7 requests for 50 legacy rows cut at exactly 114,429 bytes; two identical requests succeeded, so size is the likely cause, not a proven one). Keep schema pages to 300 rows and attestation pages to 30, and treat an unparseable response as "too large": halve the page size and retry. Several testnet endpoints return 502 at times. EAS Scan's `decodedDataJson` is inconsistent (a `uint256` is an object on some rows and a decimal string on others).
- geo-notary spawns its engine once per request, one item at a time. The spike measured its own binary run that way: about 3.5 ms per item, against about 8 ms for a whole batch of 30 in one process. geo-notary itself was not measured.
- The service is long-running (schedulers, a child process), so it runs as a container, not on Vercel.

## 5. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **1 (picked)** | **Engine-centred.** Node does HTTP, Postgres and scheduling. Dart does decoding, schema classification, generation mapping, validation and signature verification. | One definition of compliance. Costs more Dart work up front, and every attestation crosses a process bridge. |
| 2 | Split logic. TypeScript decodes and classifies from EAS Scan's decoded JSON; Dart only validates locations and verifies signatures. | Less Dart work. Compliance is defined twice, which is the drift the research found between astral-sdk and the spec. |
| 3 | All-Dart server. | No bridge. Dart's PostGIS, OGC and GraphQL tooling is thin, and it gives up the TypeScript base. |

The user picked approach 1. A throwaway spike (branch `claude/spike-engine-bridge-802c7e`, `spike/engine-bridge/FINDINGS.md`) showed the bridge works for decoding: 65 real attestations on two Sepolia schemas decoded and matched EAS Scan, at about 2.5 ms per batch of 30. Classification, validation, geometry and signatures were not part of the spike.

Also considered and dropped: a thin proxy over EAS Scan with no store of its own (cannot do spatial queries or hold offchain data).

## 6. Architecture

```mermaid
flowchart LR
    easscan["EAS Scan<br/>(GraphQL, one endpoint per chain)"]
    submitters["Clients submitting<br/>signed offchain JSON (v2)"]
    readers["Clients reading"]

    subgraph service["geo-index (one container)"]
        direction LR
        subgraph sources["Sources"]
            poll["EAS Scan poll"]
            intake["Offchain POST (v2)"]
            rpc["RPC logs (later)"]
        end
        pipeline["Pipeline<br/>batches source items,<br/>writes records"]
        engine["lp_engine<br/>Dart, compiled native<br/>decode, classify, map, validate, verify"]
        store[("Postgres + PostGIS")]
        subgraph api["Read API"]
            ogc["OGC API Features"]
            rest["REST"]
            gql["GraphQL (later)"]
        end
    end

    easscan --> poll
    submitters -.-> intake
    poll --> pipeline
    intake -.-> pipeline
    rpc -.-> pipeline
    pipeline <-->|"NDJSON over stdio"| engine
    pipeline --> store
    store --> api
    api --> readers
```

Components:

- **Sources.** Each source turns something external into a common **source item**: `{chainId, schemaUid, uid, type, source, attester, recipient, time, expirationTime, revocationTime, refUid, revocable, data, txHash?}`. v1 has one source, the EAS Scan poll. Offchain intake is a second source in v2. A source knows nothing about Location Protocol or EAS encodings: `data` is passed on exactly as received, whether it is ABI hex or a signed package. The engine tells them apart **(my call)**.
- **Pipeline.** Takes source items in batches, calls the engine, writes records.
- **Engine.** The only component that understands schemas, ABI data, Location Protocol fields and signatures.
- **Store.** Postgres with PostGIS.
- **Read API.** One query layer; OGC API Features and REST are thin presentations of it.
- **Scheduler.** In-process timers guarded by Postgres advisory locks, so a second instance cannot double-run a sync **(my call)**. Single instance is the expected deployment, as in geo-notary.

## 7. The engine

### 7.1 Process model

`lp_engine` is a Dart package in this repo (`packages/index-engine`) compiled with `dart compile exe`.

- Protocol: one JSON object per line on stdin, one per line on stdout, matched by `id`. Logs go to stderr.
  - Request: `{"id": "...", "cmd": "...", "input": {...}}`
  - Response: `{"id": "...", "ok": true, "result": {...}}` or `{"id": "...", "ok": false, "error": {"code": "...", "message": "..."}}`
- Commands that work on attestations take `items: [...]` and return `results: [...]` in the same order. One item never fails a batch. Data that does not decode is not an error: `process` returns a normal result for it (section 7.3). An **error entry** for an item means the engine itself faulted on it. The per-item handler must catch `Error` as well as `Exception`, and turn the decoder's raw messages into `LP_*` codes with their own wording.
- **Every source item becomes a record, whatever the engine does (my call).** If an item comes back as an error entry, or a batch still fails after its one retry, the pipeline sends that batch's items one at a time to find the item at fault. It stores that item as a record with its attestation fields and raw data, null canonical fields, both flags false and one issue, `engine_error`, carrying the code. The cursor then advances. A later reprocess tries the item again. Without this rule a single bad attestation would either be lost or block its schema's sync for good.
- The engine is stateless. Every command carries what it needs (schema string, chain id).
- Error codes keep geo-notary's `LP_*` naming.
- Batching is what matters for speed: one process per item costs about 106 ms per 30 items.

**How the process is run (decided by the user, 2026-11-18; O2).** Node starts a fresh engine process for each batch. There is no worker pool, no restart logic and no health reporting; a crash fails only its own batch, which is retried once. The spike measured about 8 ms to start a process and handle a batch of 30, against about 2.5 ms for a long-lived worker. Either is small beside the EAS Scan requests. These timings are for decoding only: `process` will also validate and derive geometry, and `verify-offchain` was not measured.

The original design kept a pool of long-lived workers. If v2's submit route needs faster single-item responses, a pool can be added without changing the protocol. The spike's lesson for that case: one request in flight per worker, because with several requests pipelined to one worker a bad request takes the others down with it.

### 7.2 Commands

| Command | Input | Result |
|---|---|---|
| `info` | none | engine version, `location_protocol` version, known location types, rule-set version |
| `classify-schema` | `schema` string, `resolver`, `revocable` | computed `uid`; `indexable` (true or false); `generation` (`legacy`, `0.1`, `0.2`, or null when not indexable); parsed `fields`; `fieldMap` from canonical name to the schema's actual field name; `problems` |
| `process` | `items`, each a source item plus its schema string | per item: `dataHex`, `signedPackage` when `data` was one, `canonical` fields, `extras`, `geometry`, the two flags and `issues` (see 7.3) |
| `verify-offchain` (v2) | `items`, each an EAS signed package | per item: `verified` (true or false), `uid`, `chainId`, `schemaUid`, `recoveredAddress`, the attestation fields, and on failure `code` and `reason` (the library's `VerificationFailure` values) |

`process` accepts `data` as ABI hex or as an EAS signed package. For a package it takes the ABI hex from `sig.message.data` and returns the package text unchanged as `signedPackage`. It then decodes the hex itself, using the schema string. It does not trust EAS Scan's `decodedDataJson` **(my call)**. That keeps onchain and offchain attestations on one decode path, and the spike found `decodedDataJson` inconsistent.

`classify-schema` computes the UID with the engine's own code (section 4). The schema-string parser must tolerate stray spaces, which two real legacy schemas have.

### 7.3 What `process` returns

- `canonical`: `lp_version`, `srs`, `location_type`, `location`, and `event_timestamp` when the schema has an integer field named `event_timestamp`, `eventTimestamp` or bare `timestamp` (the last decided by the user, 2026-11-18). Legacy and 0.1 field names are mapped onto these; the 0.1 `specVersion` maps onto `lp_version` **(my call)**. Values are exactly as attested, in JSON-safe form whatever the field's Solidity type (a `uint8` version of 1 is stored as `"1"`). A canonical field typed as something other than `string` is recorded as a schema problem. A field the attestation does not have is `null`. Nothing is invented.
- `extras`: every other decoded field, by its own name, with values in JSON-safe form (big integers as decimal strings, bytes as `0x` hex). Addresses are lower-cased **(my call)**.
- `geometry`: GeoJSON in the attestation's **own** SRS, plus `geometry_srid`, or `null` when none can be derived. The engine does not reproject. PostGIS does (section 8).
- `location_valid`: true when the `location` value is geospatially valid for its stated location type.
- `compliant`: true when the record fully conforms to the spec for its stated version (section 1.2). A record that is not location-valid is never compliant.
- `issues`: a list of `{code, field, affects, message}`. `affects` is `location_valid`, `compliant` or `none`, and says which flag the issue turns false. This replaces the earlier status and severity words; where the compliance rule draft says "warning-level", read `affects: none`.

**Rules already settled**

- Bare `geojson` as the location type (decided by the user): accepted, geometry is derived from the GeoJSON `type`, location-valid but not compliant (`deprecated_location_type`).
- The `EPSG:4326` short form of `srs` (decided by the user): kept as attested, not rewritten; not compliant (`deprecated_srs`).
- A version that is not a real spec version, such as `1.0.0`: not compliant. `1.0.0` was a ProofMode bug the user will fix, and it is also what the spec's own examples show.
- A legacy record has no version and predates the spec, so it is never compliant (my reading of the user's definition, which the user has seen).
- Axis order comes from the location type, never from the `srs` **(my call)**: GeoJSON and `wkt` are longitude first, and `coordinate-decimal+lon-lat` says its order in its name.
- **Undecodable data (my call).** When the data does not decode against the schema, `process` still returns a result and the record is stored: every canonical field is null, `extras` is empty, both flags are false, and there is one issue, `undecodable_data`. The raw data is kept. This covers the 135 legacy attestations found, a schema with an impossible type such as `unit8`, and any schema whose field types the engine's decoder does not support (the spike's did not handle tuple fields).
- **Location-valid without a geometry.** An `address` has no geometry. So does a record whose `srs` the engine cannot resolve (`unsupported_srs`, which affects neither flag unless the compliance rules say otherwise). Such a record is location-valid with `geometry: null`; non-spatial queries serve it and `bbox` results leave it out.

**SRS resolution.** The engine resolves `srs` to a PostGIS SRID and returns the geometry untouched; PostGIS reprojects to 4326 for the `geom` column (decided by the user). All spatial querying happens in PostGIS, never in the engine. The known spellings:

| `srs` as attested | SRID | Note |
|---|---|---|
| `http://www.opengis.net/def/crs/OGC/1.3/CRS84` | 4326 | CRS84 has no EPSG code; it is the same datum, longitude first. |
| `urn:ogc:def:crs:EPSG::4326`, `EPSG:4326` | 4326 | |
| `gps`, `WGS84` | 4326 | Decided by the user, 2026-11-18 (O3): read as WGS84, and the geometry is derived, with the issue `srs_not_an_identifier`. Neither is an identifier, but both name WGS84 and the values agree: all 54 real records are GeoJSON points in degrees. |
| `EPSG:3857` | 3857, or none | Decided by the user, 2026-11-18 (O3): when the values are degrees, the record gets no geometry and the issue `srs_contradicts_values`; it stays location-valid. All 19 real records with this value hold degrees, and reprojecting them would place them at 0°N 0°E. The test **(my call)**: every coordinate lies within ±180 and ±90. A true 3857 position that close to the origin would be misread, which is accepted. Otherwise the value is reprojected from 3857. |

**Rules that wait on decisions**

- **Which location-type strings are recognised (decided by the user, 2026-11-18; O4).** Geometry derivation was designed for the nine spec types plus bare `geojson`. Real data has 19 strings, and a type the engine does not recognise is not location-valid and is left out of list queries by default. Without more readings that would hide 432 records whose value parses cleanly (341 hold GeoJSON, 91 hold text pairs or string arrays), including 77% of Base mainnet's decodable records. The engine therefore also reads the strings in the O4 table in section 17. Those readings are for geometry only; none makes a record compliant.
- **The stated type is the authority (decided by the user, 2026-11-18; O4).** A few records hold a value that is readable, but not as the stated type (a text pair under `Point`, a Feature under `DecimalDegrees<string>`). They are not location-valid. The one exception is a single GeoJSON Feature under a GeoJSON type, which is unwrapped.
- **Text-pair types with no reliable axis order (decided by the user, 2026-11-18; O5).** `DecimalDegrees<string>` is used with both orders on the same schema, and the same holds for `DecimalDegrees` pairs in `bytes` and the 0.1 `decimalDegrees`. A geometry is derived only when the numbers prove the order: one value has an absolute value above 90, so it must be the longitude. Otherwise the record is location-valid with `geometry: null` and the issue `axis_order_unknown`. The index does not assume an order. Of the 321 legacy pairs, 39 are provably longitude first, 3 provably latitude first, and 279 get no geometry (97 of them on Base mainnet).
- **Locations that are not strings (decided by the user, 2026-11-18; O4).** Six indexable schemas type `location` as `bytes`, `string[]`, `uint40[]` or `int40[]`. A `bytes` value holding UTF-8 text is decoded and read under its type's rule. A `string[]` of two numbers under `coordinate-decimal/lon-lat` is read longitude first. `scaledCoordinates` as a bare integer array, and any other integer-array location, is not location-valid: the scale and order are not in the record.
- **The rules behind both flags (decided by the user, 2026-11-18; O7).** The [compliance rule draft](../review/2026-11-18-compliance-rules.md) lists 24 decisions. Some decide `compliant` (which version strings are valid, required data types, which `srs` spellings comply). Others decide `location_valid`, and therefore what is served: how deep the GeoJSON check goes, coordinate range checks, geohash length, which WKT is accepted, whether an address may be blank, the shape of `scaledCoordinates`, and whether a text pair is acceptable where the spec type expects JSON. The answers are listed under O7 in section 17. On today's data `compliant` is true for at most 33 records, all test data.

**Event time (decided by the user, 2026-11-18; O9).** Every field beyond the four base fields is an optional composable field, so nothing here affects either flag. The rule, recorded in full under gap 10 of the [rules against data](../review/2026-11-18-rules-vs-data.md) report:

- The canonical `event_timestamp` keeps the value exactly as attested. The derived `event_time` is a `timestamptz` holding that instant in whole seconds, in UTC; the API returns it in RFC 3339 with a `Z`.
- The unit is inferred per value from its size, since units vary within one schema: below 10^11 is seconds, below 10^14 milliseconds, below 10^17 microseconds, anything larger nanoseconds. Only 10-digit and 13-digit values, and zero, occur on indexable schemas today.
- Zero means unset, and `event_time` is null. An implausible result (before a floor such as the year 2000, or well after the attestation's own `time`) also leaves it null. The exact floor and margin are left to the builder.
- An informational issue records how the value was read, for example `event_timestamp_read_as_milliseconds`. It affects neither flag.
- Free-text fields such as `actionDate`, and a `timestamp` typed `string`, stay in `extras`.
- The index does not correct a wrong value. ProofMode Android wrote local time as if it were UTC until 2026-10-02, so `event_time` on its older records is off by the device's UTC offset (449 of the 513 fetched; measured in the report).

Geometry derivation in v1 covers `geojson-point/line/polygon`, bare `geojson`, `coordinate-decimal+lon-lat`, `wkt`, `geohash` (cell rectangle), `scaledCoordinates` in the spec's shape, and `h3` (cell boundary), plus whatever O4 adds.

### 7.4 What the engine adds to `location_protocol`

Four things the engine needs that the library lacks. They are written in `packages/index-engine`. Whether and when any moves upstream is deferred (section 16).

1. A schema-string parser, and decoding driven by it. The decoder itself is `on_chain`'s; the engine adds the parser, JSON-safe value conversion and error wording.
2. A schema classifier (indexable, generation, problems), with the generation rules as a data table, and UID computation for any schema string.
3. A reporting form of validation that returns issues instead of throwing.
4. Offchain verification that needs no signer or private key.

## 8. Data model

Postgres with PostGIS. Names are indicative.

**`chains`**: `chain_id` (pk), `name`, `testnet` (asked for by the user), `eas_address`, `eas_scan_url`, `enabled`, plus the chain's discovery cursor and revocation cursor with `last_run_at` and `last_error` for each. Loaded from a configuration file at start-up. The supported chains are those the Dart library knows, and each one with an EAS Scan endpoint is synced (decided by the user, 2026-11-18; O6, section 17). `eas_address` is used only to verify offchain signatures.

**`schemas`**: pk `uid` (agreed by the user). A schema UID is a hash of the schema string, resolver and revocable flag and does not include the chain, so one entry describes the schema wherever it is used. The schema string is always stored next to the UID.
- `schema_string`, `resolver`, `revocable`
- `indexable`, `generation`, `field_map` (jsonb), `problems` (jsonb), `rules_version`
- `origin`, descriptive only: `eas_scan` (found by discovery), `registry` (v2: looked up when a submission named it) or `submitted` (v2: registered with the index)
- `first_seen_at`

Only indexable schemas are stored **(my call)**. `indexable` exists for one case: a later rule set under which a stored schema no longer qualifies. Its entry and its records are kept and still served as before, its collection remains, `GET /v1/schema/list` shows it with `indexable` false, and syncing stops.

**`schema_chains`**: pk `(chain_id, uid)`. One entry per chain where the schema is registered onchain: `creator`, `registered_at`, `attestation_count` (as last reported by EAS Scan).

**`records`**: unique `(chain_id, uid)`.
- Attestation fields: `schema_uid`, `type` (`onchain` or `offchain`), `source` (`eas_scan` or `geo_index`), `attester`, `recipient`, `time`, `expiration_time`, `revocation_time`, `ref_uid`, `revocable`, `tx_hash`
- Canonical: `lp_version`, `srs`, `location_type`, `event_timestamp` (text, as attested), `location` (jsonb, holding the attested value whatever its Solidity type), `event_time` (derived, section 7.3)
- `geom` `geometry(Geometry, 4326)` with a GiST index, filled by `ST_Transform` from the engine's geometry and `geometry_srid`; `source_srid` keeps the original
- `extras` (jsonb, GIN index)
- `data_hex` (the raw ABI data) and `signed_package` (text, offchain only: the package exactly as received, byte for byte, so it can be re-verified)
- `signature_status`: `verified` when the index has verified the offchain signature itself, `failed` when it tried and the signature did not verify, `not_verified` when it has not tried, and null for onchain records
- `location_valid`, `compliant`, `issues` (jsonb), `engine_version`, `ingested_at`, `updated_at`

`updated_at` moves only when something stored about the record changes: first ingestion, revocation, or a reprocess whose result differs **(my call)**. `ingested_at` is when the index first stored the record and never changes. Both are returned on every record (decided by the user, 2026-11-18), so a consumer of `updated_since` can tell a new record (the two are equal) from a modified one. There is one change filter, not separate ones for added and modified.

**`sync_state`**: pk `(chain_id, schema_uid)`. The attestation cursor for one schema on one chain: `cursor_time`, `cursor_id`, `last_run_at`, `last_error`.

A new schema starts with an empty cursor, so its full history is ingested. This is the bug the research found in Astral's per-chain `MAX(timestamp)` cursor.

How a record with a good schema but bad values is stored (the user asked for this to be spelled out, and accepted it): the record is written in full. The canonical columns hold whatever decoded, `geom` is null, `location_valid` and `compliant` are false, and `issues` names each problem with its field. Nothing is dropped and nothing is filled in.

## 9. Ingestion

### 9.1 Schema discovery

Decided by the user: there is no approval. A schema that is indexable is indexed.

- A discovery run queries each enabled chain's EAS Scan endpoint for schemas whose string contains both `srs` and `location`, sends each schema string to `classify-schema`, and stores the indexable ones. They start syncing on the next run. The research's second filter, for schemas without `srs`, is dropped **(my call)**: under the agreed rule those are never indexable.
- A known consequence of the agreed rule: 12 real schemas with `location` and `locationType` but no `srs` (39 attestations, all holding coordinates) are not indexed.
- Discovery runs daily and on demand. A run with a new `rules_version` reclassifies every stored schema.
- The catalogue will contain empty and junk schemas (six `test_` schemas, one with the impossible type `unit8`). `GET /v1/schema/list` shows each schema's record count and can filter to schemas that have records **(my call)**.

**Registering a schema with the index (asked for by the user; v2).** `POST /v1/schema/register` takes the three inputs that define a schema: `{ "schema": "string lp_version,...", "resolver": "0x…", "revocable": true }`. The engine computes the UID and classifies the schema. An indexable one is stored with `origin = submitted` and the response returns its UID; one that is not indexable returns `422 schema_not_indexable`. A repeat returns the existing entry.

- Routes are named by the user: `/v1/schema/register` and `/v1/schema/list`, so each says what it does and more can be added under `/v1/schema/`.
- An offchain attestation for any enabled chain (Sepolia, say) can be submitted against a schema that is registered with the index only. Verifying the signature does not involve the schema registry, and decoding only needs the string. For EAS Scan to display the same attestation, the schema must also be registered onchain on that chain.
- This does **not** register the schema onchain. It records the schema so that offchain attestations against it can be decoded, and so that `GET /v1/schema/list` works as a catalogue of location schemas people can reuse or model new ones on. A schema registered with the index only has no `schema_chains` entries.
- It is needed because a schema string cannot be recovered from a UID or from attestation data. The UID is a one-way hash. The attestation data is ABI-encoded values only, with no field names and no reliable type information.
- It is public and anonymous like offchain intake, behind the same rate limit **(my call)**.

### 9.2 Attestations from EAS Scan

For each enabled chain, for the indexable schemas on it:

1. Query EAS Scan for attestations whose `(timeCreated, id)` pair is strictly greater than the cursor pair, ordered by `(timeCreated, id)`, 30 per page, selecting the raw `data`. Comparing the pair, not `timeCreated` alone, is what keeps attestations created in the same second from being skipped.
2. If the response does not parse, halve the page size and retry (section 4).
3. If a single-row page still does not parse, fetch that row again without `data` and store it as a record with the issue `unfetchable_data` **(my call)**, so one oversized attestation cannot block the schema.
4. Build source items, passing `data` on as received.
5. Send the page to `process`.
6. Upsert records and advance the cursor in one transaction. Every source item yields a record (section 7.1).
7. Repeat until a page is short or the run's time budget is used.

**Offchain attestations EAS Scan holds (my call to include them).** They are stored as `type = offchain`, `source = eas_scan`, with their `signed_package`, so that anyone can fetch a record and try to verify its signature independently. Their chain is the chain of the EAS Scan endpoint they came from; if the package's signed domain names a different chain, the record gets the issue `chain_mismatch` **(my call)**. The index does not verify them itself in v1 (decided by the user, O1): `signature_status` is `not_verified` on all of them until `verify-offchain` arrives in v2, when each becomes `verified` or `failed`. A failed verification adds an issue and does not drop the record.

An onchain record has no signature to verify: the transaction is the proof, and anyone can compare the record with the chain. Its `signature_status` is null.

**Revocations.** A sweep per chain asks EAS Scan for attestations on indexable schemas with `revocationTime` after the chain's revocation cursor, and updates the matching records, whatever their type. What is out of scope is finding offchain revocations that EAS Scan does not report.

Requests retry with backoff. A chain whose EAS Scan endpoint is down is skipped and its error recorded; other chains continue.

### 9.3 Offchain intake (v2)

`POST /v1/attestation/submit`. The body is the EAS signed package itself, with no wrapper **(my call)**: the `{ "sig": { domain, primaryType, types, signature, uid, message }, "signer": "0x…" }` JSON shown in the EAS docs' [verify example](https://docs.attest.org/docs/developer-tools/verify-attestation#example-attestation) and [raw-data download](https://docs.attest.org/docs/tutorials/storing-offchain-data#download-the-raw-data), which is also what `SignedOffchainAttestation.toJson` produces. A file downloaded from EAS Scan can be posted as it is.

**Which chain an offchain record belongs to:** the chain id in the attestation's signed EIP-712 domain. The verifier requires that domain to match a known chain's EAS address.

1. Enforce a body size limit and a per-IP rate limit. No account or API key is needed, and the index does not track who submits: the signature on the attestation is the identity (decided by the user).
2. `verify-offchain`. A failure returns `422` with the verification code.
3. Resolve the schema, in this order: the `schemas` table (which includes schemas registered with the index); then a lookup of the schema UID on EAS Scan for the attestation's chain, then for the other enabled chains. If it is in none of them, return `422 schema_unknown` with a pointer to `POST /v1/schema/register`. (The index has no RPC client, so "registered onchain" is established through EAS Scan.)
4. `classify-schema` on a newly resolved schema. Not indexable returns `422 schema_not_indexable` and stores nothing. Otherwise the schema is stored automatically.
5. `process`. The record is stored whatever its flags, and the issues are returned in the response.
6. Insert with `type = offchain`, `source = geo_index`, `signature_status = verified`. A repeat of the same `(chain_id, uid)` returns `200` with the existing record and never creates a duplicate; a new one returns `201`. If the existing record came from EAS Scan and was not yet verified, its `signature_status` becomes `verified` and its `source` stays `eas_scan`.

So a submission is refused for exactly three reasons: a signature that does not verify, a schema that cannot be resolved, or a schema that is not indexable.

`POST /v1/attestation/check` runs steps 2 to 5 and returns the result without storing anything: it verifies the signature and validates the values. It is named "check" because it does both.

Out of scope: onchain revocation of offchain attestations (`revokeOffchain`) and onchain timestamps of offchain UIDs.

## 10. Read API

All responses are JSON. An OpenAPI document is generated from the route schemas and served by the API.

### 10.1 OGC API Features

Part 1 Core with GeoJSON and OpenAPI 3.0 conformance: `/`, `/conformance`, `/collections`, `/collections/{id}`, `/collections/{id}/items`, `/collections/{id}/items/{featureId}`. It is in v1 so GIS tools such as QGIS can load the index directly as a layer (decided by the user).

- **Collections (my call).** `all` holds every record. Each schema that has at least one record is also a collection, identified by its schema UID. A schema's collection spans every chain the schema is used on, so `chain` and `testnet` work as filters inside it.
- **Feature id:** `{chainId}:{uid}`. OGC requires an id that is unique within a collection, and a UID alone is not guaranteed unique across chains.
- **Properties of each record (my call):** `uid`, `chain_id`, `testnet`, `schema_uid`, `type`, `source`, `attester`, `recipient`, `time`, `revocation_time`, the canonical fields, `event_time`, `compliant`, `location_valid`, `signature_status`, `ingested_at`, `updated_at`, and `extras` as a nested object. Extras are never flattened to top-level properties, so an extra field named `time` or `limit` cannot clash with anything. `issues` is on every returned record (decided by the user, 2026-11-18), each issue with its code, field and message. `data_hex` and `signed_package` are returned only by `GET /v1/record/{uid}`.
- **Standard parameters:** `bbox` (intersects), `datetime`, `limit` (default 100, maximum 1000). Paging uses opaque cursors through `next` links, not offsets.
  - `datetime` filters on attestation `time`, which every record has **(my call)**.
- **Order (my call):** newest first by `time`, then by `uid`. "The latest N" is `limit=N`.
- **Filters:** `chain`, `testnet`, `schema`, `attester`, `recipient`, `type`, `source`, `signature_status`, `location_type`, `event_time` (same syntax as `datetime`), `compliant`, `revoked` (`false` by default, `true`, or `any`), `location_valid` (`true` by default, `false`, or `any`), and `issue=<code>`, which returns records carrying that issue code. An extra field is filtered as `extras.<name>=<value>`, by equality on scalar values only.
- **Defaults:** revoked records are excluded, and so are records that are not location-valid. Either default is lifted with its filter. Compliant and non-compliant records are both returned unless `compliant` is given.
- **Changes since a point in time (my call).** `updated_since=<time>` returns every record matching the other filters whose `updated_at` is later, oldest change first, and includes revoked records, each carrying its `revocation_time`. That is how a pull-based consumer such as the dashboard's ETL learns of new and revoked records. `datetime` cannot serve this purpose: an attestation can be ingested or revoked long after its own timestamp.
- **Records that are not location-valid (decided by the user, 2026-11-18; O8).** The user first decided they were served only by UID, then revised it: a list query returns them when asked with `location_valid=false` or `location_valid=any`. The purpose is diagnosis: seeing which records fail the rules and why, with `issue=<code>` to pull every record failing for one reason. They have `geometry: null`. This also lets a consumer learn that a record stopped being location-valid after a reprocess: `updated_since=<time>&location_valid=any` returns it, because a reprocess whose result differs moves `updated_at` (section 8). The same filters apply to the OGC routes and the REST list route **(my call)**; `/collections/{id}/items/{featureId}` returns such a record like any other.
- Records with no geometry are returned with `geometry: null`. A `bbox` filter excludes them.

### 10.2 REST

| Route | Purpose |
|---|---|
| `GET /v1/record/list` | Query many records. Same parameters, properties, order and defaults as the OGC `all` collection, and the same query code. Returns a GeoJSON FeatureCollection with a `next` link. |
| `GET /v1/record/{uid}` | One record in full: everything in the list properties plus `issues`, `data_hex`, and `signed_package` for offchain records. Enough for a client to re-verify it independently. It returns a record whether or not it is location-valid. The chain is not part of the route (decided by the user); it is the optional filter `?chain=`. If the same UID exists on two chains and no `chain` is given, the response is an error that lists the chains to choose from **(my call)**. |
| `GET /v1/schema/list`, `GET /v1/schema/{uid}` | The catalogue of schemas, filterable by `chain`, `generation`, `origin` and whether the schema has records. Each is shown with its schema string, its problems, its record count and the chains it is registered on. |
| `GET /v1/chain/list` | Enabled chains, whether each is a testnet, and when each last synced. Named in the user's route style **(my call)**. |
| `GET /v1/stats` | Counts by chain, schema, type, source and each flag. Records that are not location-valid, and undecodable ones, are counted here and can be listed with `location_valid=false`. |
| `GET /health` | Liveness, database, and whether the engine binary answers `info`. |
| `POST /v1/schema/register` (v2) | Register a schema with the index (section 9.1). |
| `POST /v1/attestation/submit`, `POST /v1/attestation/check` (v2) | Offchain intake and dry-run (section 9.3). These keep "attestation" in the route because an attestation is what is submitted (agreed by the user). |

### 10.3 Admin

Agreed with the user: v1 has three endpoints, and each only starts a job. None changes what a schema or record is. They sit outside `/v1` on purpose: they are operator tools, not part of the public API **(my call)**.

- `POST /admin/schema/rescan`: run discovery now.
- `POST /admin/sync`: run attestation sync and the revocation sweep now, optionally for one chain or schema.
- `POST /admin/reprocess`: re-run `process` over stored records after an engine or rule-set upgrade. This works because `data_hex` is kept.

**Sign-in.** One long random secret is set in the server's environment (`ADMIN_TOKEN`). A caller sends it as `Authorization: Bearer <secret>`, and the server compares it with its own copy. There are no users, roles or login flow: whoever holds the secret can call all three endpoints. If the variable is unset, the admin routes are off. There is no dev-mode bypass.

### 10.4 GraphQL

Two different things share the name:

- **geo-index as a GraphQL client of EAS Scan.** This is how ingestion reads schemas and attestations (section 9). It is in v1.
- **geo-index offering a GraphQL API to its own clients.** Astral has one. Here it is deferred to after v2, as a read-only layer over the same query code **(my call)**. None of the three clients in section 1.1 needs it.

## 11. Technology

All **(my call)**, following geo-notary where it has a precedent:

- Node 24, TypeScript run directly through type stripping, Vitest.
- Fastify for HTTP, with JSON-schema validation that also generates the OpenAPI document.
- Postgres 16+ with PostGIS, accessed through parameterized SQL. Plain SQL migration files.
- Dart 3.11 for the engine, pinned `location_protocol` version. The spike's `pubspec.yaml` pointed at a local clone by absolute path; the real package must depend on a published or git-pinned version.
- Multi-stage Dockerfile as in geo-notary: a Dart stage compiles `lp_engine`, a Node stage runs the server. `docker compose` brings up the service with PostGIS for local development.

## 12. Testing

- **Engine (Dart).** Unit tests for the parser, classifier, generation mapping, validation and geometry. Classifier tests use real schema strings from the research crawl ([classified.tsv](../research/eas-crawl/classified.tsv)). Decoder tests round-trip against `AbiEncoder`. Validation tests use the measured values in [rules-vs-data](../review/rules-vs-data/), including the undecodable ones.
- **Cross-check (Node).** Decode the same fixtures with viem or the EAS SDK and compare with the engine, as geo-notary's `abi-crosscheck` test does. With `verify-offchain` (v2): verify EAS-SDK-signed offchain attestations with the engine, and engine-accepted ones with the EAS SDK.
- **Pipeline.** Recorded EAS Scan responses replayed against a real PostGIS: paging across a same-second boundary, a response cut off mid-JSON, an offchain row carrying a signed package, a new schema on a chain with existing records, revocation.
- **API.** Route tests against a seeded database, plus the OGC API Features conformance suite.

## 13. Build order

1. Engine: protocol, `info`, `classify-schema`, `process`, with tests.
2. Node engine runner, database schema, chain and schema registry, discovery.
3. Ingestion from EAS Scan and the revocation sweep.
4. OGC Features and REST read routes.
5. **v2:** offchain intake, `/v1/attestation/check` schema registration and `verify-offchain`.
6. Later: GraphQL, CQL2 filtering, an onchain RPC log source, offchain revocations and timestamps, and publishing submitted offchain attestations to IPFS as [EAS does](https://docs.attest.org/docs/tutorials/storing-offchain-data#publishing-to-ipfs), so they persist beyond the index's own database. The IPFS idea is captured here to discuss after v2; it needs a pinning service, and it makes publication permanent. (An earlier draft also planned to fetch EAS Scan's offchain attestations from IPFS in order to verify them. That is no longer needed, because EAS Scan returns the signed package.)

Each step is usable on its own. v1 is steps 1 to 4. After them the service is intended to feed the Garden Crawl Dashboard's ETL; that is unconfirmed until the ETL's pulls are written down (section 16). The read API has not been compared query by query with Astral's.

## 14. Left to the builder

- Repository layout beyond `packages/index-engine` and `src/`.
- Batch size, timeouts and time budgets; sync intervals for attestations and revocations.
- Cursor encoding, rate-limit numbers (including whether the public read routes are rate-limited), body size limit.
- Error body shape and status codes for the read API.
- `bbox` behaviour at the antimeridian.
- Index choices beyond the ones named.
- The H3 library. If no Dart option is workable, derive H3 cell boundaries in Node or PostGIS and record that as the one exception to "geometry comes from the engine".
- Whether `verify-offchain` uses an upstream keyless verifier or constructs an `OffchainSigner` with a throwaway signer until that lands.
- Limits on hostile input to the decoder (array length, data size), which the spike did not set.

## 15. Spec questions, answered by the user

- **`lp_version` type:** a string. The user will update the spec page.
- **Canonical v0.2 UID:** dropped. With every indexable schema indexed, nothing here depends on one UID being "the" v0.2 schema.
- **Bare `geojson` as a `location_type`:** accepted, flagged as not compliant.
- **`EPSG:4326` short form of `srs`:** not rewritten. Kept as attested and flagged as deprecated.
- **Legacy data:** in scope. Everything that carries the location fields is indexed, whatever the generation.

## 16. Deferred by the user

Not blockers, by the user's direction:

- **Upstream work** (section 7.4). What moves into `location_protocol` is decided after a working prototype shows what is reusable.
- **The dashboard ETL's exact pulls and the MCP's updated tool set** have not been written down. Section 10 assumes the ETL pulls by schema with `updated_since`.
- **Reading attestations straight from the chain over RPC** (noted 2026-11-18, not a requirement). An onchain attestation can be recovered without EAS Scan: the `Attested` event gives its UID, `getAttestation` on the EAS contract returns the record, and `getSchema` on the schema registry returns the schema string. This would cover chains with no EAS Scan endpoint, either by importing one attestation or by syncing a schema from its events. Tested on real data: a scan of Arbitrum Sepolia found 7 attestations on the 0.2 schema that v1 cannot reach. See the [research note](../research/2026-11-18-rpc-ingestion-route.md).

## 17. Open decisions from the 2026-11-18 review

The reports are in [docs/review/](../review/): [cold read](../review/2026-11-18-cold-read.md), [rules against data](../review/2026-11-18-rules-vs-data.md), [compliance rule draft](../review/2026-11-18-compliance-rules.md). The spike's findings are on branch `claude/spike-engine-bridge-802c7e`.

The adversarial review of this revision is summarised in the conversation that produced it, not saved as a file.

| | Decision | Claude's recommendation |
|---|---|---|
| **O1** | Does the index verify the signatures of EAS Scan's offchain attestations itself in v1? | **Decided by the user, 2026-11-18:** no. `verify-offchain` stays in v2. A one-off check with the EAS SDK was run first, and all 26 packages verify (section 4). |
| **O2** | Long-lived engine workers, or one engine process per batch? | **Decided by the user, 2026-11-18:** one process per batch (section 7.1). |
| **O3** | What happens when the `srs` cannot be taken at its word? Two cases: `EPSG:3857` over degree values (19 records), and the non-identifiers `gps` and `WGS84` (54 records). | **Decided by the user, 2026-11-18:** the two are split. `gps` and `WGS84` are read as WGS84 and get a geometry, with an issue. `EPSG:3857` over degrees gets no geometry, with an issue, and stays location-valid. The table in section 7.3 has the rule. |
| **O4** | Which location-type strings beyond the spec's does the engine read, and how? | **Decided by the user, 2026-11-18:** all eight readings in the list below. |
| **O5** | Text-pair types with no reliable axis order: `DecimalDegrees<string>` (322 records), `DecimalDegrees` in `bytes` (5), and 0.1 `decimalDegrees` (17). | **Decided by the user, 2026-11-18:** a geometry only when the numbers prove the order. Otherwise location-valid with no geometry, and an issue (section 7.3). |
| **O6** | Which chains does the index support? | **Decided by the user, 2026-11-18:** every chain the Dart library knows (`chain_config.dart`, 21 chains). Each one whose EAS Scan endpoint exists is enabled for syncing; one whose endpoint is down is skipped and retried, as section 9.2 already says. A chain with no endpoint (Arbitrum Sepolia, Unichain and Blast today) is listed with syncing off. Celo Sepolia waits until the library adds it. Detail below. |
| **O7** | The 24 decisions in the compliance rule draft (numbered D1 to D23, with a D3a). They settle both flags, not only `compliant` (section 7.3). | **Decided by the user, 2026-11-18:** all answered, listed below. Two wait on spec changes the user will make (D21, and D11 with it). |
| **O8** | How does a consumer learn that a record stopped being location-valid? | **Decided by the user, 2026-11-18:** list queries take `location_valid` (`true` by default, `false`, `any`) and `issue=<code>`, and every returned record carries its issues. This revises the earlier rule that such records are served only by UID. `updated_since` with `location_valid=any` then reports the change (section 10.1). |
| **O9** | How is the unit of an event timestamp decided? | **Decided by the user, 2026-11-18:** inferred per value from its size, with zero and implausible values giving null. The rule is in section 7.3. |

**O4 in detail.** Counts are records on indexable schemas. In every case the reading is for geometry only; none of these is compliant.

| Group | Records | Reading (decided) |
|---|---|---|
| GeoJSON under another spelling: `GeoJSON`, `geoJson`, `GeoJSON:Point`, `Point`, `Polygon`, `LineString`, `point`, `polygon` | 340 | Read as GeoJSON, matching the type string without regard to case. |
| `geojson-feature`, and a single Feature under a GeoJSON type | 2 | Unwrap the Feature and use its geometry. |
| A FeatureCollection under any type | 1 | Not location-valid. |
| `coordinate-decimal+lat-lon` (text pair) | 15 | Read latitude first, as the name says. |
| `coordinate-decimal/lon-lat` (a `string[]` of two numbers) | 53 | Read longitude first, as the name says. |
| `location` typed `bytes` holding UTF-8 text | 22 | Decode as text, then apply the type's rule. |
| `scaledCoordinates` as a bare integer array, and other `uint40[]` or `int40[]` locations | 25 | Not location-valid: the scale and order are not in the record. |
| A value readable as a different type than the one stated | 2 | The stated type is the authority: not location-valid. |

**O6 in detail.** Two lists, both read from the user's local checkouts and not from the hosting sites: ProofMode Android's `SUPPORTED_CHAINS` (`origin/lgtm-main-lp-updates`, commit `4243475e`, 2026-11-12), which the user says are the chains where they created the 0.2 schema; and `location-protocol-dart`'s `ChainConfig` (`main`, commit `1549d7d`, tag `v0.1.0`). Each chain's EAS Scan endpoint was probed on 2026-11-18 with a read-only query for schemas containing both `srs` and `location`. Host names for chains outside the research crawl were guessed from EAS Scan's naming pattern; a name that does not resolve may only mean the guess was wrong.

| Chain | Chain id | Testnet | In ProofMode's list | In the library | EAS Scan endpoint | Location schemas there |
|---|---|---|---|---|---|---|
| Ethereum | 1 | no | yes | yes | works | 1 |
| Optimism | 10 | no | yes | yes | works | 4 |
| Base | 8453 | no | yes | yes | works | 2 |
| Arbitrum One | 42161 | no | yes | yes | works | 2 |
| Celo | 42220 | no | yes | yes | works, though ProofMode lists no EAS Scan site for it | 2 |
| Scroll | 534352 | no | yes | yes | works | 1 (no attestations) |
| Ink | 57073 | no | yes | yes | works | 1 (1 attestation) |
| Telos | 40 | no | no | yes | works | 0 |
| Polygon | 137 | no | no | yes | works | 0 |
| Arbitrum Nova | 42170 | no | no | yes | works | 0 |
| Linea | 59144 | no | no | yes | works | 0 |
| Soneium | 1868 | no | no | yes | works | 0 |
| Unichain | 130 | no | no | yes | `unichain.easscan.org` does not resolve | unreachable |
| Blast | 81457 | no | no | yes | `blast.easscan.org` does not resolve | unreachable |
| Sepolia | 11155111 | yes | yes | yes | works | 30 |
| Optimism Sepolia | 11155420 | yes | yes | yes | works | 4 |
| Base Sepolia | 84532 | yes | yes | yes | works | 5 |
| Ink Sepolia | 763373 | yes | yes | yes | host exists, returned HTTP 502 | unknown |
| Polygon Amoy | 80002 | yes | no | yes | host exists, returned HTTP 502 | unknown |
| Scroll Sepolia | 534351 | yes | no | yes | host exists, returned HTTP 502 | unknown |
| Arbitrum Sepolia | 421614 | yes | yes | yes | `arbitrum-sepolia.easscan.org` does not resolve | unreachable |
| Celo Sepolia | 11142220 | yes | yes | no | none: no host, and ProofMode lists none | unreachable |

- Scroll and Ink were not in the research crawl, so their records were not part of the real-data review.
- v1 ingests only from EAS Scan (section 9.2), so it cannot ingest a chain with no endpoint. Reading such a chain over RPC is possible and deferred (section 16). There is no shared GraphQL service: each chain's EAS Scan site serves its own at `/graphql`.
- EAS's documentation (`developer-tools/api.md` in `eas-docs-site`, read 2026-11-18) lists GraphQL endpoints for 12 chains: Ethereum, Arbitrum One, Arbitrum Nova, Base, Base Sepolia, Celo, Linea, Optimism, Optimism Sepolia, Polygon, Scroll and Sepolia. It is behind the live sites: Ink, Soneium and Telos answer and are not listed. It lists none for Arbitrum Sepolia, Unichain, Blast or Celo Sepolia.
- **A fault found in passing.** The library gives Base Sepolia's EAS version as `1.2.0`. The contract's `version()` returned `1.4.1-beta.3` on 2026-11-18, and the two real Base Sepolia packages are signed with that. A verifier that builds the signing domain from the library's table would reject them. This matters for `verify-offchain` in v2: the domain must come from the package or the chain, or the table must be corrected. Other chains' versions were not checked.

**O7 in detail (2026-11-18).** The decision text and sources are in the [compliance rule draft](../review/2026-11-18-compliance-rules.md); this list records only what the user has said.

- **D4 and D5 (answered).** The user will update the spec through [location-protocol-spec pull request 13](https://github.com/DecentralizedGeo/location-protocol-spec/pull/13), open as of 2026-11-18. It states that the HTTP URI form and the URN form of an `srs` are both accepted and that shorthand codes such as `EPSG:4326` are deprecated. So the URN form is compliant, and the rule is "an HTTP URI or a URN". The pull request keeps `format: uri` in the JSON Schema, which `EPSG:4326` passes, so the index's check must be stricter than the JSON Schema to keep the user's earlier decision that the shorthand is not compliant. Accepting `https` as well as `http` is **my call**.
- **D12 (answered).** Array and object locations must be JSON text in the EAS string field.
- **D14 (answered).** Optional composable fields do not affect `compliant`.
- **ProofMode (noted by the user).** The user will update ProofMode so that the attestations it writes are spec compliant. Its existing records stay as attested: `lp_version` `1.0.0`, and so not compliant.
- **D11 (answered).** All four base fields must be EAS type `string` to be compliant. All eight schema-chain pairs found with a non-string `location` are legacy generation, which is never compliant, so this changes no record's flag today. If the spec change for `scaledCoordinates` (D21) makes it a native integer array in EAS, D11 is revised with it.
- **D21 (direction given, detail open).** The user intends to change the spec so that `scaledCoordinates` is an array of integers that can also express lines and polygons, a polygon being a sequence whose last coordinate equals its first. The JSON Schema at commit `84653d1` defines it as one object with integer members `x`, `y` and `scale`. The user also said the scale is meant to state the granularity and must not be inferred from the integers. Not yet defined: where the scale is carried in an array form, the axis order, how a closed line is told from a polygon, and whether the EAS field is JSON text in a `string` or a native integer array (which is D11). Until the spec changes, the index follows the published schema (decided by the user, 2026-11-18): one object with `x`, `y` and `scale`, read as a single point. That longitude is `x / scale` and latitude `y / scale` is the draft's recommendation and **my call** until the spec says. No real record uses the object form today.

- **The rest (accepted by the user as the draft recommends, 2026-11-18).**
  - D1: `"0.2.0"` is the only compliant `lp_version` today. D2: it means the text tagged `v0.2.0-rc.1`.
  - D3: spec 0.1 records are never compliant, like legacy. This replaces the earlier rule that a 0.1 record is judged by the 0.1 spec. D3a does not apply.
  - D6: every non-URI `srs` value is not compliant. D7: a well-formed `srs` the engine cannot resolve is still compliant, and the record has no geometry. D8: a longitude-first type with an EPSG:4326 identifier is compliant, with a warning-level issue, and is read longitude first. D9: for `h3`, `geohash` and `address`, any compliant `srs` is accepted.
  - D10: custom and `community.*` location types are not compliant. D23: type names and field names are matched exactly for compliance, though the engine reads other spellings for geometry (O4).
  - D13: field order and extra fields do not affect compliance.
  - D15: GeoJSON is checked against the full RFC 7946 geometry structure. D16: `coordinate-decimal+lon-lat` is range-checked to ±180 and ±90. D17: geohash length is unlimited. D18: WKT must parse as `POINT`, `LINESTRING` or `POLYGON`. D19: an `address` must be non-empty after trimming. D20: `scaledCoordinates` members are integers with `scale` above zero. D22: `h3` is checked by pattern only.
  - D17 and D20 differ from what the Dart library enforces today, so the library changes to match.
- The draft file records the same answers under each decision.

## 18. Calls Claude made in this revision

**Approved by the user on 2026-11-18**, as listed here. Each is marked **(my call)** where it appears. Calls made after this list was written are in the second list below and have not been reviewed.

- Generation is read from field names by a total rule (1.2).
- `GET /v1/chain/list`, `GET /v1/stats` and `GET /health` are in v1 (2.1).
- The engine, not the source, tells ABI hex from a signed package (6, 7.2).
- Every source item becomes a record, including on an engine fault (`engine_error`) or data that cannot be fetched (`unfetchable_data`) or decoded (`undecodable_data`) (7.1, 7.3, 9.2).
- `specVersion` maps onto `lp_version`; axis order comes from the location type (7.3).
- Only indexable schemas are stored, and the second discovery filter is dropped (8, 9.1).
- `updated_at` moves only on a stored change (8).
- A schema's collection spans chains and is identified by schema UID; extras are never flattened; default order, limits and the property list (10.1).
- Admin routes sit outside `/v1` (10.3).

**Made on 2026-11-18 while recording the user's decisions, and not reviewed:**

- The test for `EPSG:3857` over degrees is that every coordinate lies within ±180 and ±90 (7.3).
- The issue codes `srs_not_an_identifier`, `srs_contradicts_values` and `axis_order_unknown` (7.3).
- The floor and margin for an implausible event time are left to the builder (7.3).
- `https` is accepted as well as `http` in a compliant `srs` (17, O7).
- For `scaledCoordinates`, longitude is `x / scale` and latitude `y / scale` (17, O7).
- The `location_valid` and `issue` filters apply to the OGC routes as well as the REST list route (10.1).
