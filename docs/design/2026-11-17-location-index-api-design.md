# Location index API: greenfield design

> **Frozen, point-in-time.** This is the design v1 was built from. It is not maintained, and it stays at this path only so that the `design §N` comments in the code still resolve. Where it disagrees with the code, the code wins. Decisions live in the [ADRs](../adr/README.md), words in the [glossary](../../GLOSSARY.md), tables and record states in the [data model](../diagrams/data-model.md), and running the service in [deploy.md](../deploy.md).
>
> Known stale sections:
> - **§8, data model:** the `chains` discovery and revocation cursor columns with their `last_run_at` and `last_error`, `schemas.field_map`, the `schema_chains` metadata and `sync_state.last_*` are never written. Chain status is `last_synced_at` and `last_sync_error` (`migrations/0002_chain_sync_status.sql`). Names are fixed by `migrations/`. See [#74](https://github.com/DecentralizedGeo/geo-index/issues/74), [#69](https://github.com/DecentralizedGeo/geo-index/issues/69), [#70](https://github.com/DecentralizedGeo/geo-index/issues/70).
> - **§9.1, discovery:** there is no discovery cursor; every run reads each chain's whole schema list (`src/discovery.ts`). The v2 register route is carried by the offchain onboarding epic, [#50](https://github.com/DecentralizedGeo/geo-index/issues/50).
> - **§9.2, steps 6 and 7:** sync inserts and never updates a stored record ([#72](https://github.com/DecentralizedGeo/geo-index/issues/72)), and a run has no time budget. The revocation cursor stores only its time ([#68](https://github.com/DecentralizedGeo/geo-index/issues/68)).
> - **§9.3, offchain intake:** superseded by [#50](https://github.com/DecentralizedGeo/geo-index/issues/50).
> - **§10.3, admin:** each admin route blocks until its run ends, and answers 409 while one is under way.
> - **§14, left to the builder:** decided in code. Job intervals are in `src/main.ts`.
>
> Content that lived only here was carried out before the freeze: the v2 intake design and the Base Sepolia EAS version fault to [#50](https://github.com/DecentralizedGeo/geo-index/issues/50), geocoding and IPFS publishing to [#75](https://github.com/DecentralizedGeo/geo-index/issues/75), and EAS Scan's behaviour to [deploy.md](../deploy.md#failure-modes).

**Date:** 2026-11-17
**Status:** approved by the user on 2026-11-17. **Revised 2026-11-18 after four pre-plan checks** ([docs/archive/review/](../archive/review/)); a first adversarial review of the revision was run and its findings folded in (it was not saved as a file). The user settled the nine decisions in section 17 on 2026-11-18. A [second adversarial review](../archive/review/2026-11-18-adversarial-review-2.md) then read the whole document, and its findings are folded in too. A [third](../archive/review/2026-11-18-adversarial-review-3.md) checked those fixes; its section 9 says which of its findings are fixed and which remain.
**Revised 2026-11-19:** the user decided where a location is validated and transformed, after the [engine, Node and PostGIS research](../archive/research/2026-11-18-engine-node-postgis-split.md). The engine now transforms geometry to 4326 itself, for the supported SRS list, and PostGIS only stores and queries (sections 6, 7.2, 7.3, 7.4, 8, 11, 12, 14, 17 and 18). After the [dashboard research](../archive/research/2026-11-18-dashboard-data-model-vs-read-api.md) the user also decided that responses give every time in Unix seconds, that the chain list returns each chain's details and that addresses are returned lower-cased (sections 8, 10.1 and 10.2). A [fourth adversarial review](../archive/review/2026-11-19-adversarial-review-4.md) read these changes for blockers, contradictions and stale details; its findings are folded in.
**Revised 2026-11-19, after the [glossary](../../GLOSSARY.md) and [ADRs](../adr/) were settled:** the user decided that a record is judged against the spec version it claims, 0.1 included ([ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)); replaced `invalid_lp_version` with two codes; added an `lp_version` filter; renamed the discovery route; and approved every call in section 18. Wording was brought in line with the glossary throughout (sections 1.2, 3, 4, 7, 8, 9, 10, 17 and 18).
**Revised 2026-11-20, while writing the v1 spec ([issue 2](https://github.com/DecentralizedGeo/geo-index/issues/2)):** the user renamed `mixed_generation_names` and `schema_problem` to `mixed_base_field_names`, ran the location pass before the compliance pass, and removed the compliance pass's early stops ([ADR 0010](../adr/0010-both-passes-run-every-check-location-pass-first.md); sections 1.2, 7.3, 8, 12 and 17).
**Revised 2026-12-04 ([issue 39](https://github.com/DecentralizedGeo/geo-index/issues/39)):** the user reworked event time: the attested value stays in `extras` under the schema's own name, `event_time` is read from an ordered list of fields by a stricter parser, and there is no plausibility check ([ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md); sections 7.1, 7.2, 7.3, 8, 9.2, 10.1, 14 and 17).
**Built 2026-11-20 to 2026-12-02:** v1 was specified in [issue 2](https://github.com/DecentralizedGeo/geo-index/issues/2) and built through its sub-issues, [3](https://github.com/DecentralizedGeo/geo-index/issues/3) to [28](https://github.com/DecentralizedGeo/geo-index/issues/28), all closed. Remaining v1 work is tracked in [issue 38](https://github.com/DecentralizedGeo/geo-index/issues/38). Where this document and the code disagree, the code is the truth.
**Name:** `geo-index` (a sibling to `geo-notary`)
**Background:** [schema-agnostic redesign research](../archive/research/2026-11-17-schema-agnostic-redesign.md). That report predates the [glossary](../../GLOSSARY.md) and uses older words ("indexer", "tier", "approved").

Lines marked **(my call)** are choices Claude made; the user approved those listed in section 18 on 2026-11-18. The later ones listed there, and those marked inline but never listed, were approved by the user on 2026-11-19. Section 17 records the nine decisions the review raised, all now settled by the user. Everything else under "Decided" came from the user.

---

## 1. Intent

Build a new service, from scratch, that indexes attestations carrying Location Protocol fields and serves them as records for spatial queries, without coupling to one EAS schema. It should be open and flexible:

- any schema that carries the Location Protocol fields can be indexed, not one hard-coded UID
- records come from every synced chain and are queried together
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
| **Generation**, **problems** (schema) | Which spec generation the schema's field names match, which tells the engine which names to read, and how the schema departs from the spec. They never block indexing. Only base-field names drawn from more than one spec version stop a schema's records from being compliant; every other compliance check is made on each record (section 7.3). |
| **Location-valid** (record) | The record's `location` value is geospatially valid for its stated location type. It is about the value and its type; the `srs` matters only where it fixes the axis order or the range of the numbers (section 7.3). A record that is not location-valid is stored and flagged. It is the only judgement the index makes about a location. Whether the index also has a geometry for the record is a separate fact, shown by `geometry` being present or `null`: an `address`, or a text pair whose axis order is not proven, is location-valid with no geometry. List queries return only records that have a geometry unless the caller asks otherwise (decided by the user, 2026-11-18; section 10.1); `GET /v1/record/{uid}` always returns the record. |
| **Compliant** (record) | One true-or-false flag: the record conforms to the Location Protocol spec version it claims, where that version is one the rule set lists (0.1 and 0.2.0 today; [ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). The record passes every check that version makes: its base fields are present under that version's names, the version is one the rule set lists, the base-field values are written as that version requires and meet its rules, and the record is location-valid (section 7.3). A legacy record has no version field, so it is never compliant. A record can be location-valid and queryable while not compliant. |
| **Type** (record) | Where the attestation lives: `onchain` or `offchain`. |
| **Source** (record) | Where the index got it: `eas_scan` or `geo_index` (submitted directly; v2). |
| **Verify**, **validate** | To verify is to confirm an attestation is authentic: its signature if offchain, the chain if onchain. To validate is to judge a record's location and its conformance to the spec, which produces the two flags. |
| **The index**, **EAS Scan** | "The index" is this service. "EAS Scan" is the service it reads attestations from. "Indexer" on its own is avoided, since it could mean either. |

There is no approval step and no first-class or second-class schema. Nothing is thrown away: every attestation on an indexable schema gets a record, and the flags let queries filter.

**Generation is read from the field names (my call).** The rule is total: a schema with a `location_type` field is `0.2`; otherwise one with `locationType` and `specVersion` is `0.1`; otherwise it is `legacy`. A schema whose base-field names come from more than one spec version (both type fields, or `locationType` with `lp_version`, or `location_type` with `specVersion`) still gets the generation this rule gives, plus a problem, `mixed_base_field_names`, and its records carry the issue of the same name and are never compliant (renamed by the user from `mixed_generation_names` and `schema_problem`, 2026-11-20). In the review's data no indexable schema mixes names (of the 50 indexable schema-chain rows, 26 are `0.2`, 7 are `0.1` and 17 are `legacy`; that is 15, 7 and 11 distinct schemas).

## 2. Decided by the user

- Greenfield service, not a refactor of astral-api.
- Node.js server written in TypeScript, using a compiled binary of the Dart package, as geo-notary does.
- Scope: index onchain attestations **and** accept signed offchain attestations. The server holds no keys and never signs or submits anything. Accepting offchain submissions is v2 (section 2.1).
- **Engine-centred** split: Node handles HTTP, the database and scheduling. The Dart engine handles everything protocol-shaped.
- It lives in a **new repository**, not inside astral-api: [`DecentralizedGeo/geo-index`](https://github.com/DecentralizedGeo/geo-index), created as a private repository on 2026-11-18. The repo follows geo-notary's conventions (layout, CI, Docker), not astral-api's. geo-notary is a separate repository (`DecentralizedGeo/geo-notary`); a builder needs read access to it.

### 2.1 v1 and v2 (decided by the user, 2026-11-18)

The Garden Crawl Dashboard relies on onchain attestations and does not need schemas registered with the index, so the write routes move out of v1.

- **v1:** schema discovery from EAS Scan, ingestion of what EAS Scan holds, the flags, and the read API (OGC API Features plus the `/v1/record/` and `/v1/schema/` read routes), with the three admin job triggers.
- **v2:** `POST /v1/attestation/submit`, `POST /v1/attestation/check`, `POST /v1/schema/register`, and the engine's `verify-offchain` command. Sections 9.1 (registration) and 9.3 describe them and are kept as the v2 design.

Decided by the user on 2026-11-18 (O1): the index does not verify EAS Scan's offchain packages itself in v1. `verify-offchain` stays in v2, and `signature_status` is `not_verified` on every offchain record until then.

Added by Claude, not decided by the user:

- **Also in v1 (my call):** `GET /v1/chain/list`, `GET /v1/stats` and `GET /health`.
- **Also in v1 (my call):** offchain attestations that EAS Scan already holds. They arrive through the same poll as onchain ones, as `type = offchain`, `source = eas_scan`. EAS Scan returns a signed package for each (section 4), so v1 stores it, which lets third parties re-verify these records. All 26 found on indexable schemas verify (section 4).

Several columns and filters have only one possible value until v2 (`source` is always `eas_scan`; schema `origin` is always `eas_scan`). They are kept in v1 so the data model does not change when v2 lands.

### 2.2 Assumptions of the system (stated by the user)

- **Everything in the index is public and permanent.** Anything onchain is already public; the index is a mirror of that, focused on geospatial data. There is no takedown or hiding, and anyone holding a signed offchain attestation may submit it.
- **The index does not judge truth.** It is a trustless environment: consumers decide which attesters and schemas they trust and verify what they need. The flags describe form, never whether a claim is true.
- **Chains are mixed.** Testnet and mainnet records sit in the same collections; callers filter by chain or by `testnet`.
- **An offchain attestation's time is whatever its signer wrote.** Only an onchain timestamp of it could say otherwise, and that is out of scope.

## 3. Goals, non-goals, anti-goals

**Goals**

1. Index attestations from every indexable schema on every synced chain.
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
- A schema UID or field list hard-coded outside the `schemas` and `chains` tables and the engine. The chain list is configuration, loaded into the `chains` table (section 8).

## 4. Constraints

- `location_protocol` 0.1.0 covers the write side only. It has no schema-string parser, no schema classifier and no decoder of its own. Its validators throw `ArgumentError` instead of returning a result. `verifyOffchainAttestation` is an instance method on `OffchainSigner`.
- Of the library, only `SchemaField` was reusable in the spike. `SchemaDefinition` always prepends the four base fields, so it cannot represent a legacy schema or any schema as registered, and `SchemaUID.compute` only accepts a `SchemaDefinition`. The engine needs its own UID computation until the library changes.
- A generic ABI decoder already exists in `on_chain`, a dependency of `location_protocol`: build a tuple parameter from the schema fields and decode. It rejects malformed data by throwing `Error` subclasses with raw messages, returns addresses in mixed-case checksum form, and does not export the address type from its main entry point. The spike's decoder does not handle tuple or struct fields.
- The library knows only the v0.2 field names (`lp_version`, `srs`, `location_type`, `location`). Three generations exist onchain (legacy Astral, spec 0.1.0, spec 0.2.0-rc.1); see Finding 1 of the research report.
- The spec is inconsistent about itself. No spec page states its own version number; every payload example in the 0.2 spec writes `"lp_version": "1.0.0"`; the EAS appendix gives `uint8 lp_version` where the data model says string. The user says `lp_version` is a string and will correct the spec page. See the [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md).
- **EAS Scan returns a signed package for offchain attestations.** For an offchain row, the `data` field is not ABI hex but a JSON string `{"sig": {domain, primaryType, types, signature, uid, message: {…, data: "0x…"}}, "signer": "0x…"}`. `txid` is empty on offchain rows. (An earlier version of this design said EAS Scan returns no signature. That was wrong: the check looked for a signature field and never read `data`.) How far this has been checked, all by Claude with ad hoc queries on 2026-11-18 that were not saved as scripts:
  - The spike found it on one legacy row.
  - 200 of 200 sampled offchain rows on each of the Ethereum mainnet and Base endpoints carry a signature and signer. Those rows are on other schemas, not indexable ones.
  - On the two main indexable schemas, all 23 offchain rows found carry a signature and signer: 21 on the legacy schema on Sepolia (20 with EAS offchain version 2, one with version 1) and 2 on `0xde87be8a…` on Base Sepolia.
  - **All 26 offchain packages on indexable schemas verify (one-off run, 2026-11-18).** The 23 above plus 3 on two other indexable schemas on Sepolia. Each was verified with the EAS SDK (2.10.0) and separately by plain EIP-712 recovery with ethers: the recovered address is the package's `signer` and the row's attester, the package's `uid` is the row's id, and the signed domain names the right chain and EAS contract. This covers 25 packages of offchain version 2 and one of version 1. The script and its output are in [docs/archive/review/offchain-verify/](../archive/review/offchain-verify/). It was run with the EAS SDK, not the engine: whether the Dart library verifies these packages, version 1 included, has not been tried.
- **Real data, measured 2026-11-18** ([rules against data](../archive/review/2026-11-18-rules-vs-data.md)). 1,742 attestations were fetched; 1,703 are on indexable schemas, and 1,568 of those were decoded by EAS Scan. The values come from EAS Scan's decoding, not the engine's.
  - 19 distinct location-type strings are in use, including `GeoJSON`, `GeoJSON:Point`, `geoJson`, `Point` and `DecimalDegrees<string>`.
  - `srs` values in use: `EPSG:4326` (914), `urn:ogc:def:crs:EPSG::4326` (514), `http://www.opengis.net/def/crs/OGC/1.3/CRS84` (67), `gps` (40), `EPSG:3857` (19), `WGS84` (14).
  - 135 legacy attestations (8%) have no decoded data on EAS Scan. 133 of them hold fewer than 32 bytes and cannot decode under any decoder; the other 2 were not tried with the engine's decoder.
  - `lp_version` `1.0.0` is on 548 attestations, not only ProofMode's.
  - Event timestamps are in seconds on some records and milliseconds on others within one schema.
  - `address` accepts any non-empty text, so strings such as `test-location-1773677707636` are location-valid. This follows the library.
  - Most of it is test data.
- A ProofMode offchain attestation supplied by the user (Sepolia, schema `0xde87be8a…`) is the reference fixture: `lp_version` `1.0.0`, `srs` `urn:ogc:def:crs:EPSG::4326`, bare `geojson`, a GeoJSON point in longitude-latitude order, an event timestamp in milliseconds. In v1 the engine uses its data; its signature is used in v2.
- EAS Scan limits: some responses arrive cut off as invalid JSON (the spike saw 5 of 7 requests for 50 legacy rows cut at exactly 114,429 bytes; two identical requests succeeded, so size is the likely cause, not a proven one). Keep schema pages to 300 rows and attestation pages to 30, and treat an unparseable response as "too large": halve the page size and retry. Several testnet endpoints return 502 at times. EAS Scan's `decodedDataJson` is inconsistent (a `uint256` is an object on some rows and a decimal string on others).
- geo-notary spawns its engine once per request, one item at a time. The spike measured its own binary run that way: about 3.5 ms per item, against about 8 ms for a whole batch of 30 in one process. geo-notary itself was not measured.
- The service is long-running (it runs schedulers and starts the engine for each batch), so it runs as a container, not on Vercel.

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
        engine["lp_engine<br/>Dart, compiled native<br/>decode, classify, map, validate,<br/>transform (verify in v2)"]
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

- **Sources.** Each source turns something external into a common **source item**: `{chainId, schemaUid, uid, type, source, attester, recipient, time, expirationTime, revocationTime, refUid, revocable, data, txHash?}`. v1 has one source, the EAS Scan poll. Offchain intake is a second source in v2. A source knows nothing about Location Protocol or EAS encodings: `data` is passed on exactly as received, whether it is ABI hex or a signed package. The engine tells them apart **(my call)**. The one thing Node does with `data` on its own is file it when the engine faults or the data could not be fetched: by the source item's `type`, into `data_hex` for an onchain item and `signed_package` for an offchain one.
- **Pipeline.** Takes source items in batches, calls the engine, writes records.
- **Engine.** The only component that understands schemas, ABI data, Location Protocol fields, coordinate systems and signatures.
- **Store.** Postgres with PostGIS. It stores geometry already in 4326 and answers spatial queries; it does not transform (2026-11-19).
- **Read API.** One query layer; OGC API Features and REST are thin presentations of it.
- **Scheduler.** In-process timers guarded by Postgres advisory locks, so a second instance cannot double-run a sync **(my call)**. Single instance is the expected deployment, as in geo-notary.

## 7. The engine

### 7.1 Process model

`lp_engine` is a Dart package in this repo (`packages/index-engine`) compiled with `dart compile exe`.

- Protocol: one JSON object per line on stdin, one per line on stdout, matched by `id`. Logs go to stderr.
  - Request: `{"id": "...", "cmd": "...", "input": {...}}`
  - Response: `{"id": "...", "ok": true, "result": {...}}` or `{"id": "...", "ok": false, "error": {"code": "...", "message": "..."}}`
- Commands that work on attestations take `items: [...]` and return `results: [...]` in the same order. One item never fails a batch. Data that does not decode is not an error: `process` returns a normal result for it (section 7.3). An **error entry** for an item means the engine itself faulted on it. The per-item handler must catch `Error` as well as `Exception`, and turn the decoder's raw messages into `LP_*` codes with their own wording.
- **Every source item becomes a record, whatever the engine does (my call).** If an item comes back as an error entry, or a batch still fails after its one retry, the pipeline sends that batch's items one at a time to find the item at fault. It stores that item as a record with its attestation fields and raw data, null base fields, no extras and no event time, both flags false and one issue, `engine_error`, whose `detail` is the engine's error code. The cursor then advances. A later reprocess tries the item again. Without this rule a single bad attestation would either be lost or block its schema's sync for good.
- **A broken engine is caught before the run (decided by the user, 2026-11-18, on Claude's recommendation).** Before a sync or reprocess run, Node asks the engine for `info`. If the engine cannot be started or does not answer, the run does not start: nothing is stored, no cursor moves and the error is recorded as the run's last error. Otherwise a bad deploy would fill the index with `engine_error` records. Once a run is under way there is no exception to the rule above: every item the engine faults on becomes an `engine_error` record, a page of one bad attestation included. (An earlier version inferred a broken engine from a batch whose items all failed, which blocked a schema on a single bad attestation.)
- The engine is stateless. Every command carries what it needs (schema string, chain id).
- Error codes keep geo-notary's `LP_*` naming.
- Batching is what matters for speed: one process per item costs about 106 ms per 30 items.

**How the process is run (decided by the user, 2026-11-18; O2).** Node starts a fresh engine process for each batch. There is no worker pool, no restart logic and no tracking of worker health; a crash fails only its own batch, which is retried once. The spike measured about 8 ms to start a process and handle a batch of 30, against about 2.5 ms for a long-lived worker. Either is small beside the EAS Scan requests. These timings are for decoding only: `process` will also validate and derive geometry, and `verify-offchain` was not measured.

The original design kept a pool of long-lived workers. If v2's submit route needs faster single-item responses, a pool can be added without changing the protocol. The spike's lesson for that case: one request in flight per worker, because with several requests pipelined to one worker a bad request takes the others down with it.

### 7.2 Commands

| Command | Input | Result |
|---|---|---|
| `info` | none | engine version, rule-set version, the spec versions the rule set lists, and the issue lookup table of section 7.3 (every code with its message and the flag it affects) **(my call)**. Node serves the table from this result and keeps no copy of its own. The `location_protocol` version and the known location types were dropped while building (2026-11-20): the engine does not use `location_protocol` at run time, and nothing reads the type list. |
| `classify-schema` | `schema` string, `resolver`, `revocable` | computed `uid`; `indexable` (true or false); `generation` (`legacy`, `0.1`, `0.2`, or null when not indexable); parsed `fields`; `fieldMap` from each base field's current name to the schema's actual field name; `problems` |
| `process` | `items`, each a source item's data plus its schema string | per item: `dataHex`, `signedPackage` and `domainChainId` (the chain id in its signed domain) when `data` was a package, `base` fields, `extras`, `geometry` (in 4326) with `source_srid`, `event_time`, the two flags and `issues` (see 7.3) |
| `verify-offchain` (v2) | `items`, each an EAS signed package | per item: `verified` (true or false), `uid`, `chainId`, `schemaUid`, `recoveredAddress`, the attestation fields, and on failure `code` and `reason` (the library's `VerificationFailure` values) |

`process` accepts `data` as ABI hex or as an EAS signed package. For a package it takes the ABI hex from `sig.message.data` and returns the package text unchanged as `signedPackage`. It then decodes the hex itself, using the schema string. It does not trust EAS Scan's `decodedDataJson` **(my call)**. That keeps onchain and offchain attestations on one decode path, and the spike found `decodedDataJson` inconsistent.

`classify-schema` computes the UID with the engine's own code (section 4). The schema-string parser must tolerate stray spaces, which two real legacy schemas have.

### 7.3 What `process` returns

- `base`: the four Location Protocol base fields, `lp_version`, `srs`, `location_type` and `location`. They were called the "canonical fields" until the user renamed them on 2026-11-18. Only these fields decide `compliant`.
- How both are filled: legacy and 0.1 field names are mapped onto the current names; the 0.1 `specVersion` maps onto `lp_version` **(my call)**. Values are exactly as attested, in JSON-safe form whatever the field's Solidity type (a `uint8` version of 1 is stored as `"1"`). A base field other than `location` typed as something other than `string` is recorded as a schema problem, for the catalogue; each record is still judged on its own values (below). Where a schema has both a current and an older name for a field, the current name is read. A field the attestation does not have is `null`. Nothing is invented.
- `extras`: every other decoded field, by its own name, event-time fields included (decided by the user, 2026-12-04, [ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md)), with values in JSON-safe form (big integers as decimal strings, bytes as `0x` hex). Addresses are lower-cased **(my call)**.
- `geometry`: GeoJSON in CRS84 (WGS84, longitude first; stored under SRID 4326), or `null` when none can be derived. The engine transforms it from the record's own `srs` (decided by the user, 2026-11-19; see "How a location is processed" below). `source_srid` is the SRID the `srs` resolved to (4326 for CRS84, which has no EPSG code of its own), or `null`. (Until 2026-11-19 the engine returned the geometry in the record's own `srs` with a `geometry_srid`, and PostGIS reprojected it.)
- `location_valid`: true when the location pass below finds the `location` value geospatially valid for its stated location type.
- `compliant`: true when the compliance pass below finds nothing wrong for the version the record claims and the record is location-valid, as section 1.2 defines it.
- `issues`: a list of `{code, field, detail}`, holding every issue that applies to the record, not only the first found (decided by the user, 2026-11-18; with no early stops since 2026-11-20). `detail` is an optional value specific to the record, such as the `LP_*` code of an engine fault or the chain named by a mismatched package; it is null for most issues **(my call)**. The `message` and `affects` of an issue are not stored on the record: they are fixed per code and come from the issue lookup table at the end of this section. `affects` is `location_valid`, `compliant` or `none`, and says which flag the issue turns false. Because a record that is not location-valid is never compliant, an issue that affects `location_valid` accounts for both flags being false. `field` is null for an issue that is not about one field. This replaces the earlier status and severity words; where the compliance rule draft says "warning-level", read `affects: none`. The codes are listed at the end of this section.
- `event_time`: read from the record's event-time fields by the event-time rule below, or null.

**How the two flags are set (decided by the user, 2026-11-19; order and early stops changed by the user, 2026-11-20, [ADR 0010](../adr/0010-both-passes-run-every-check-location-pass-first.md)).** The engine walks every record whose data decodes through two passes, following the spec's validation flow. Both always run on such a record, and neither stops early: every check runs and every issue found is recorded. An undecodable, unfetchable or engine-fault record goes through neither: it carries only its one issue, with both flags false (below, and 7.1).

1. **The location pass.** Whether the location gives a valid geometry, judged the same way for every version and read leniently: the spellings in the O4 table count here, though never for compliance (D23). It sets `location_valid` and derives the geometry, which makes the record mappable. It runs first, so a record's location issues are captured before the compliance checks, and it judges and maps every record whatever the compliance pass finds ([ADR 0003](../adr/0003-every-attestation-gets-a-record-flagged-never-dropped.md)).
2. **The compliance pass.** The spec's flow for the version the record claims, checked strictly, in this order. The version is read from the version field its schema's generation names; if there is none, as on a legacy schema, the record gets `missing_base_field`. If the value is not a string the rule set lists, the record gets `unknown_lp_version`. If any other base field is absent under that version's names (as with `0.2.0` on a 0.1-generation schema), the record gets `missing_base_field` for that field. If the schema's base-field names come from more than one spec version, the record gets `mixed_base_field_names`. Then every other rule is checked on the base fields that are present: the `srs` form, the location type in the registry, how the location is written, and the location itself under its exact type name. None of these findings stops the pass. When the version is listed, its rules alone apply. When the version is missing or not listed, the other values are read under the names the schema's generation gives and checked against every version the rule set lists, and an issue is raised only where the value fails under all of them: `gps` gets `srs_not_an_identifier`, while `EPSG:2263`, which 0.1 accepts, gets no `srs` issue (decided by the user, 2026-11-20). A base field other than `location` whose value is not a string fails its field's check (D11): `unknown_lp_version` for the version, `srs_not_an_identifier` for `srs`, `location_type_not_in_registry` for `location_type`; `location` may be of any EAS type except `bool` and `address`. Those two cannot hold a location value, so the location pass finds a `location` of either type not location-valid (`invalid_location`), which also makes the record not compliant (decided by the user, 2026-11-19). Until 2026-11-20 this pass ran first and stopped at a missing base field or an unlisted version, leaving the record with that one compliance issue.

A record is compliant when the compliance pass records no issue that affects `compliant` **and** the location pass finds it location-valid. The compliance pass checks how the location is written for its exact type; the range and bounds checks are the location pass's (V0), so a record can pass the compliance pass and still fail the location pass. Either way a compliant record is always location-valid. The value rules are kept per version. A rule below given without a version is the 0.2.0 rule; the 0.1 rules are in the [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md)'s 0.1 section.

**Rules already settled**

- Bare `geojson` as the location type (decided by the user): accepted, geometry is derived from the GeoJSON `type`, location-valid, and compliant under 0.1 and 0.2.0 (decided by the user, 2026-11-19). Bare `geojson` admits `Point`, `LineString` and `Polygon`, the three the spec's types cover; any other GeoJSON type under it is not location-valid **(my call)**, apart from a single Feature, which is unwrapped first (O4). The suffixes in `geojson-point`, `geojson-line` and `geojson-polygon` are labels for the geometry kind; a suffixed type must still hold that kind. `point`, `line` and `polygon` are compliant location types too (decided by the user, 2026-11-19): each holds GeoJSON of that kind, as its `geojson-` form does. They are matched exactly, so `Point` stays a reading for geometry only (O4).
- The `EPSG:4326` short form of `srs` (decided by the user): kept as attested, not rewritten. It is compliant under 0.1, and under 0.2.0 too since the user loosened the rule on 2026-11-19: shorthand that resolves on the supported SRS list is accepted, and resolving it to its EPSG code is the internal normalization the spec's SRS appendix requires of an implementation that accepts shorthand.
- A version the rule set does not list, such as `1.0.0`: not compliant (`unknown_lp_version`), and the other base fields are checked against every listed version (2026-11-20). `1.0.0` was a ProofMode bug the user will fix, and it is also what the spec's own examples show.
- A legacy record has no version field and predates the spec, so it is never compliant (`missing_base_field`). This began as Claude's reading of the user's definition; the user confirmed it on 2026-11-18, first by answering D3 as "never compliant, like legacy" and then directly. D3 itself was reversed on 2026-11-19, so 0.1 records are now judged by the 0.1 spec; legacy records stay never compliant ([ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)).
- **Axis order.** For GeoJSON and the `coordinate-decimal` types it comes from the location type, never from the `srs`: GeoJSON is longitude first, and `coordinate-decimal+lon-lat` and `coordinate-decimal+lat-lon` say their order in their names. For `wkt` it comes from the `srs` (decided by the user, 2026-11-18): under an EPSG:4326 identifier, in any of its forms, the coordinates are latitude then longitude; under CRS84 they are longitude then latitude. The engine returns geometry longitude first either way. Under a projected `srs` the order is the one that system defines (x then y for `EPSG:3857`, easting then northing for a UTM zone). Under any `srs` that cannot be read, and under `gps` and `WGS84`, a `wkt` value is read latitude then longitude, the most common form (decided by the user, 2026-11-18). That reading decides whether the value passes the range check below. Under a readable EPSG code that is not on the supported SRS list no order is applied, since the value is not range-checked and gets no geometry. Whether the record gets a geometry is a separate question, settled by SRS resolution: `gps` and `WGS84` resolve to 4326 (O3), and an `srs` that does not resolve gives none for a type that holds coordinates (D7), though never for `h3` or `geohash`.
- **Range check (decided by the user, 2026-11-18).** Coordinates are checked to ±180 for longitude and ±90 for latitude, in the order the axis rule gives. The `coordinate-decimal` types are always checked (D16). GeoJSON and `wkt` values are checked whenever the `srs` is degree-based or cannot be read. They are not checked when the `srs` gives an EPSG code that is not on the supported SRS list (decided by the user, 2026-11-19): the engine does not know that system's units, so a correct record under NAD83 UTM, for example, is location-valid with `unsupported_srs` and no geometry, as D7 says. "Cannot be read" means no EPSG code and no CRS84 form can be taken from the `srs`, as with free text or an unknown URI; those values are read as degrees. A value that fails is not location-valid (`invalid_location`): `POINT(-122.4 37.7)` under `EPSG:4326` is read as latitude -122.4 and fails. Under a projected `srs`, a UTM zone for example, the degree check does not apply: the coordinates are in that system's units and are transformed to 4326 like any other (decided by the user, 2026-11-18). They are checked against that system's own bounds instead (the bounds check below; 2026-11-19).
- **Validation is a library's job, and its detail is scoped later (decided by the user, 2026-11-18).** The index should not write its own coordinate checks where a geospatial library already does them: parsing a geometry, knowing whether an `srs` is degree-based or projected, its axis order and its valid range, and transforming between systems. The rules in this section say what outcome is wanted. Which library does each part, and where in the data flow it runs, was scoped on 2026-11-19 and is recorded under "How a location is processed" below: everything runs in the engine. Geocoding an `address` is the one exception, a separate step after ingestion (section 17).
- **Undecodable data (my call).** When the data does not decode against the schema, `process` still returns a result and the record is stored: every base field is null, there is no event time, `extras` is empty, both flags are false, and there is one issue, `undecodable_data`. The raw data is kept. This covers the 135 legacy attestations found, a schema with an impossible type such as `unit8`, and any schema whose field types the engine's decoder does not support (the spike's did not handle tuple fields).
- **Location-valid without a geometry.** An `address` has no geometry from the engine; geocoding with Nominatim is planned to give it one after ingestion (section 17). A location that holds coordinates under an `srs` the engine cannot resolve has none either (`unsupported_srs`, which affects neither flag; D7). Such a record is location-valid with `geometry: null`; it is returned when the caller asks for records without a geometry (section 10.1), and `bbox` results leave it out. The `srs` is resolved for every location type, so any record whose `srs` does not resolve carries `unsupported_srs` and a null `source_srid` (Claude's call, agreed by the user on 2026-11-19). It decides the geometry only for types that hold coordinates: an `h3` or `geohash` value is a cell on the WGS84 globe whatever the `srs` says, so it gets its geometry regardless (decided by the user, 2026-11-19).

**SRS resolution (decided by the user, 2026-11-19).** The engine resolves the `srs` against the supported SRS list and transforms the geometry to 4326 itself. PostGIS stores the result and answers spatial queries; it no longer transforms. This replaces the decision of 2026-11-18 that PostGIS reprojects. The reasons: with the list closed, the Dart library `geobase` can do every transform needed, so the per-record `ST_Transform` in Node, its savepoint and the issues Node raised about a location all go away, and the whole path from a record's values to its geometry sits in one place that can later move into `location_protocol`.

**The supported SRS list (decided by the user, 2026-11-19).** Four systems resolve:

| System | EPSG code | Unit | First axis the authority defines | Transform |
|---|---|---|---|---|
| EPSG:4326 | 4326 | degrees | latitude | none |
| CRS84 | none (stored as 4326) | degrees | longitude | none |
| EPSG:3857, Web Mercator | 3857 | metres | easting | `geobase` |
| The WGS84 UTM zones | 32601 to 32660 (north), 32701 to 32760 (south) | metres | easting | `geobase` |

A regional UTM family (NAD83, ETRS89 and others) and any other projected system do not resolve. One can be added to the list when real data calls for it. No real record uses a projected `srs` correctly today, so closing the list loses nothing seen so far.

The general rule **(my call)**: an EPSG code `n` is taken from `http://www.opengis.net/def/crs/EPSG/0/n` (also with `https`), `urn:ogc:def:crs:EPSG::n` or the shorthand `EPSG:n`. It resolves when `n` is in the list, and the engine returns `n` as the `source_srid`. The CRS84 forms, `http://www.opengis.net/def/crs/OGC/1.3/CRS84`, `urn:ogc:def:crs:OGC:1.3:CRS84` and the shorthand `CRS:84`, resolve to 4326. Anything else, apart from the two exceptions in the table below, does not resolve and is `unsupported_srs`, whatever its form. Resolution is also how shorthand is normalized internally: under 0.2.0, shorthand that resolves is compliant and other shorthand is not (`deprecated_srs`).

The list is one table in the engine, holding for each system its accepted spellings, unit, first axis and transform. It follows the curated mapping that the spec's [SRS appendix](https://spec.decentralizedgeo.org/appendices/srs/) asks for, with three differences the real data forces: the URN form is accepted, shorthand that resolves is accepted and other shorthand gets `deprecated_srs`, where the appendix would reject all of it, and the first-axis column is used for `wkt` only. `geobase` has an interface for such a table (`CoordRefSysResolver`), but its built-in registry does not know the URN forms, `https`, `CRS:84` or the UTM zones, so the engine supplies its own. Whether the table implements that interface or stands alone is left to the builder.

**How a location is processed (decided by the user, 2026-11-19).** The engine runs five steps for a location type that holds coordinates:

1. **Resolve the `srs`** against the list. If it does not resolve, the value is still parsed, and the record gets `unsupported_srs` and no geometry. It is range-checked as degrees only when the `srs` cannot be read at all; under a readable EPSG code that is not in the list, steps 3 to 5 are skipped (the range check above).
2. **Parse the `location`** with a strict parser for its location type. Parsing is the validation: a value that comes through the parser is well-formed, and one that does not is not location-valid (`invalid_location`). `geobase` reads GeoJSON and WKT, but it accepts values the rules reject (an unclosed ring, `POINT EMPTY`, an `SRID=` prefix), so the engine's parser applies D15 and D18 on top of it.
3. **Decide the axis order**, by the axis rule above.
4. **Check the numbers against the system's bounds** (below).
5. **Transform to 4326**, for EPSG:3857 and the UTM zones. EPSG:4326 and CRS84 need none.

The other location types skip most of this. A `geohash` value is checked and turned into its cell rectangle with the `fast_geohash` package. An `h3` value is checked by pattern (D22) and turned into its cell boundary with the `h3_ffi` package, which binds the H3 C library. Both give a geometry in 4326 whatever the `srs` says. An `address` is checked to be non-empty (D19) and gets no geometry from the engine.

**The bounds check under a projected `srs` (my call, extending O3).** Degrees written under a projected `srs` transform without any error to a point near 0°N, in `geobase` as in PostGIS, so the engine must catch them before step 5.

- If every coordinate lies within ±180 and ±90, the values are taken to be degrees: the record gets no geometry and the issue `srs_contradicts_values`, and stays location-valid. This is the user's O3 rule for `EPSG:3857`, applied to the UTM zones as well. No real UTM position is misread by it, since a UTM easting is never that small.
- Otherwise, a coordinate outside the system's own range is not location-valid (`invalid_location`), as a degree value outside ±180 or ±90 is. The exact bounds are left to the builder (section 14): about ±20,037,508 metres on each axis for Web Mercator, and for a UTM zone at least the range `geobase` itself enforces.

**What Node does (2026-11-19).** Node carries the engine's result to the database unchanged and raises no issue about a location. It still records the three issues about obtaining a record, which the engine cannot see: `engine_error`, `unfetchable_data` and `chain_mismatch`. None of the three decides `compliant` from a record's values, so compliance is still defined in the engine alone, and all three codes are in the engine's lookup table. Geocoding an `address`, when it is designed, will be a Node job that fills a geometry after ingestion (section 17).

The spellings found in real data, the two decided exceptions, and a UTM example:

| `srs` as attested | SRID | Note |
|---|---|---|
| `http://www.opengis.net/def/crs/OGC/1.3/CRS84` | 4326 | CRS84 has no EPSG code; it is the same datum, longitude first. |
| `urn:ogc:def:crs:EPSG::4326`, `EPSG:4326` | 4326 | |
| `gps`, `WGS84` | 4326 | Decided by the user, 2026-11-18 (O3): read as WGS84, and the geometry is derived. Neither is an identifier, but both name WGS84 and the values agree: all 54 real records are GeoJSON points in degrees. Not being an identifier is a compliance failure under every listed version, so a record with either value also gets `srs_not_an_identifier`. All 54 real records are legacy; they carry it beside `missing_base_field` (since 2026-11-20, when the compliance pass stopped stopping early). |
| `EPSG:3857` | 3857 | Decided by the user, 2026-11-18 (O3): when the values are degrees, the record gets no geometry and the issue `srs_contradicts_values`; it stays location-valid. All 19 real records with this value hold degrees, and reprojecting them would place them at 0°N 0°E. The test **(my call)**: every coordinate lies within ±180 and ±90. A true 3857 position that close to the origin would be misread, which is accepted. Otherwise the value is reprojected from 3857. That branch can apply only to GeoJSON and `wkt` values: a `coordinate-decimal` value is degrees by its type, so metres under it fail the range check and are not location-valid. The degree test applies to every form of `srs` that resolves to 3857. Under a degree-based or unreadable `srs`, GeoJSON and `wkt` coordinates are range-checked (see the range check above). |
| `http://www.opengis.net/def/crs/EPSG/0/32633`, in any of the three forms | 32633 | A WGS84 UTM zone (2026-11-19): zone 33, north. The values are transformed to 4326, or get no geometry by the bounds check above. No real record uses a UTM zone. |

**Rules decided in the 2026-11-18 review**

- **Which location-type strings are recognised (decided by the user, 2026-11-18; O4).** Geometry derivation was designed for the nine spec types plus bare `geojson`. Real data has 19 strings, and a type the engine does not recognise is not location-valid and is left out of list queries by default. Without more readings that would hide 432 records whose value parses cleanly (341 hold GeoJSON, 91 hold text pairs or string arrays), including 77% of Base mainnet's decodable records. The engine therefore also reads the strings in the O4 table in section 17. Those readings are for geometry only; none makes a record compliant, since compliance needs an exact match to one of the fourteen compliant types (D23).
- **The stated location type is the authority (decided by the user, 2026-11-18; O4).** A few records hold a value that is readable, but not as the stated location type (a text pair under `Point`, a Feature under `DecimalDegrees<string>`). They are not location-valid. The one exception is a single GeoJSON Feature under a GeoJSON type, which is unwrapped. By the same rule, a type string that names a geometry kind (`Point`, `GeoJSON:Point`, `geojson-polygon` and the like) must hold that kind: a Polygon under `Point` is not location-valid **(my call, following the decision)**.
- **Text-pair types with no reliable axis order (decided by the user, 2026-11-18; O5).** `DecimalDegrees<string>` is used with both orders on the same schema, and the same rule applies to `DecimalDegrees` pairs in `bytes`, the 0.1 `decimalDegrees`, and bare `coordinate-decimal`, whose order the two 0.1 pages disagree on (V5). A geometry is derived only when the numbers prove the order: one value has an absolute value above 90, so it must be the longitude. Otherwise the record is location-valid with `geometry: null` and the issue `axis_order_unknown`. The index does not assume an order. Edge cases **(my call)**: a pair that fits neither order (both values above 90, or one above 180) is not location-valid; a pair whose two values are equal, such as `0,0`, is the same point in either order and gets a geometry. Of the 321 pairs on the main legacy schema, 39 are provably longitude first, 3 provably latitude first, one has two equal values and gets a geometry, and 278 get none (97 of them on Base mainnet). Across every type under this rule, 306 pairs get no geometry: those 278, plus 10 `DecimalDegrees<string>` pairs held in `bytes`, 5 `DecimalDegrees` pairs and 13 `decimalDegrees` pairs.
- **Locations that are not strings (decided by the user, 2026-11-18; O4).** Six indexable schemas type `location` as `bytes`, `string[]`, `uint40[]` or `int40[]`. A `bytes` value holding UTF-8 text is decoded and read under its type's rule. A `string[]` of two numbers under `coordinate-decimal/lon-lat` is read longitude first; a `string[]` of any other length, or under any other type, is not location-valid **(my call)**. `scaledCoordinates` as a bare integer array, and any other integer-array location, is not location-valid: the scale and order are not in the record.
- **The rules behind both flags (decided by the user, 2026-11-18; O7).** The [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md) lists 24 decisions. Some decide `compliant` (which version strings are compliant, required data types, which `srs` spellings comply). Others decide `location_valid`, and therefore what list queries return by default: how deep the GeoJSON check goes, coordinate range checks, geohash length, which WKT is accepted, whether an address may be blank, and the shape of `scaledCoordinates`. D12 (JSON text in the string field) decides `compliant` only. The answers are listed under O7 in section 17. On today's data `compliant` is true for 37 records, 35 on testnets and 2 on Optimism mainnet (33 before the rules were loosened on 2026-11-19).

**Event time (decided by the user, 2026-11-18, O9; reworked 2026-12-04, [ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md)).** Every field beyond the four base fields is an optional composable field, so nothing here affects either flag. The event timestamp stays in `extras` under the schema's own name, as attested. `event_time` is a `timestamptz` holding one instant in whole seconds, in UTC; the API returns it as an integer in Unix seconds, like every other time (section 10.1, "Times"). The rule, from [issue 39](https://github.com/DecentralizedGeo/geo-index/issues/39):

- **Which field.** A strict list in spec order (`event_timestamp`, `eventTimestamp`), then a loose list sorted alphabetically (`actionDate`, `timestamp`). A field counts when the schema types it as an integer of any width or as `string`. The first field present whose value gives one instant wins. A listed field whose value gives none leaves `event_time_unreadable` (with `detail` `date_range`, `unknown_format` or `out_of_range`) and the next is tried. An unset value (`0`, a decimal zero such as `0.0`, or an empty string) is passed over with no issue. A field the schema repeats under another type, whose value is not text, is passed over too. No issue names the source on a clean read: it is the first listed name in `extras` without an `event_time_unreadable` issue.
- **Integers**, and numeric strings: exactly 4 digits is a year, 00:00 UTC on 1 January; otherwise the unit comes from the digit count (up to 11 digits seconds, 12–14 milliseconds, 15–17 microseconds, 18 or more nanoseconds), since units vary within one schema. A negative integer is always seconds. A decimal string is seconds.
- **Strings** are trimmed and read without regard to letter case. An ISO 8601 extended date and time with `Z` or an offset is converted to UTC; without an offset it is read as UTC. A date alone is 00:00 UTC that day. A calendar part that rolls over (Feb 30, hour 25, second 60) or an offset beyond ±23:59 is not read. Date ranges (two dates, date-times or 4-digit years joined by `~`, `/`, `to`, or `-` with a space on each side; other numbers joined so are an unknown format) and every other form are not read.
- Fractions round down. The only range limit is what a `timestamptz` holds. No rule reads the clock or the locale, so every reprocess gives the same result.
- There is no plausibility check: the index does not compare the attester's value with the attestation's own `time`. (Until 2026-12-04 a value before 2000-01-01, or more than a day after `time`, left `event_time` null with `event_timestamp_implausible`.)
- An informational issue records each reading other than plain seconds or a date-time with an offset: `event_time_read_as_milliseconds` (and `_microseconds`, `_nanoseconds`), `event_time_read_as_year`, `event_time_read_as_date`, `event_time_assumed_utc`. None affects either flag.
- The index does not correct a wrong value. ProofMode Android wrote local time as if it were UTC until 2026-10-02, so `event_time` on its older records is off by the device's UTC offset (449 of the 513 fetched; measured in the report).

Geometry derivation in v1 covers `geojson-point/line/polygon`, `point`, `line`, `polygon`, bare `geojson`, `coordinate-decimal+lon-lat`, `coordinate-decimal+lat-lon`, `wkt`, `geohash` (cell rectangle), `scaledCoordinates` in the spec's shape, and `h3` (cell boundary), plus the readings in the O4 table (section 17) and the text pairs whose order is proven (O5), bare `coordinate-decimal` included.

**Issue lookup table (decided by the user, 2026-11-18; the codes themselves are my call).** One table maps each code to its message and to the flag it affects. It lives in the engine's rule set and is served by `GET /v1/issue/list` **(my call)**. List responses show only an issue's code; `GET /v1/record/{uid}` shows the full message for each (section 10). The table below is that lookup table, with "Raised when" standing for the message until the wording is written. The codes are part of the public API, because `issue=<code>` filters on them. A record carries every issue that applies; neither pass stops early (decided by the user, 2026-11-20). A record claiming 0.2.0 with `EPSG:4326` and bare `geojson` carries only `axis_order_differs_from_srs`, which affects neither flag; with `EPSG:2263` it would instead carry `deprecated_srs` and `unsupported_srs`, and no axis-order issue. A legacy record with `EPSG:4326` and bare `geojson` carries `axis_order_differs_from_srs`, from the location pass, and `missing_base_field`, since it has no version field; both values are compliant under every listed version, so it carries no other compliance issue. With `EPSG:2263` the legacy record carries `unsupported_srs` and `missing_base_field`, and no `deprecated_srs`, since 0.1 accepts that shorthand. A code marked (0.2.0) or (0.1) is raised only on a record claiming that version. The invariant: every false flag is explained by at least one issue. A record that is not location-valid carries an issue that affects `location_valid`; a location-valid record that is not compliant carries one that affects `compliant`.

| Code | Raised when | Affects |
|---|---|---|
| `engine_error` | The engine faulted on the item (7.1). | `location_valid` |
| `undecodable_data` | The data does not decode against the schema. | `location_valid` |
| `unfetchable_data` | EAS Scan could not return the item's data (9.2). | `location_valid` |
| `unrecognised_location_type` | The location type is not one the engine reads. | `location_valid` |
| `invalid_location` | The value is not valid for its stated type: it does not parse, is another type's value, is out of range, is an integer array, or is held in an EAS `bool` or `address` field. | `location_valid` |
| `missing_base_field` | A base field is absent under the names of the version the record claims, as with `0.2.0` on a 0.1-generation schema, or the schema has no version field at all, as a legacy schema does. | `compliant` |
| `unknown_lp_version` | `lp_version` (a 0.1 record's `specVersion`) is not a string the rule set lists, such as `1.0.0`, or a `uint8` version of 1. | `compliant` |
| `mixed_base_field_names` | The schema's base-field names come from more than one spec version. | `compliant` |
| `deprecated_srs` | (0.2.0) `srs` is an `authority:code` shorthand that does not resolve, such as `EPSG:2263`. Shorthand that resolves (`EPSG:4326`, `CRS:84`, `EPSG:3857`, a WGS84 UTM zone) is compliant. | `compliant` |
| `srs_not_an_identifier` | `srs` is not in a form the claimed version accepts: under 0.2.0, anything else that is not an HTTP URI or a URN (D4), such as `gps` or a URI with another scheme; under 0.1, anything that is not an `authority:code` shorthand (one colon, such as `EPSG:2263`), an HTTP or HTTPS URI, or a URN (V3). | `compliant` |
| `location_type_not_in_registry` | The location type is not one of the fourteen the rule set accepts for 0.1 and 0.2.0: the 0.2 spec's nine, bare `geojson`, `point`, `line`, `polygon` and `coordinate-decimal+lat-lon`. Bare `coordinate-decimal` is not among them. | `compliant` |
| `location_not_json_text` | An array or object written in a string field is not JSON text (D12). A `coordinate-decimal` text pair is accepted under 0.1 (V5), and a `location` of another EAS type, such as an integer array, is accepted under both versions. | `compliant` |
| `location_wrapped_in_feature` | The value is a GeoJSON Feature, which was unwrapped to read its geometry (O4). The type calls for a bare geometry. | `compliant` |
| `unsupported_srs` | The `srs` does not resolve to a system on the supported SRS list. | `none` |
| `srs_contradicts_values` | A projected `srs` (3857 or a UTM zone) over degree values (O3). | `none` |
| `axis_order_unknown` | A text pair whose order the numbers do not prove (O5). | `none` |
| `axis_order_differs_from_srs` | The type fixes an axis order other than the one the `srs` defines: a longitude-first type with an EPSG:4326 identifier (D8), or `coordinate-decimal+lat-lon` with CRS84. The type's order is used. | `none` |
| `event_time_read_as_milliseconds` (and `_microseconds`, `_nanoseconds`), `event_time_read_as_year`, `event_time_read_as_date`, `event_time_assumed_utc` | How the event time was read. | `none` |
| `event_time_unreadable` | An event-time field holds a value the index does not read, so it was skipped (`detail`: `date_range`, `unknown_format` or `out_of_range`). | `none` |
| `chain_mismatch` | An offchain package's signed domain names a chain other than its endpoint's (9.2). | `none` |
| `signature_failed` (v2) | The index tried to verify an offchain signature and it did not verify. | `none` |

### 7.4 What the engine adds to `location_protocol`

Four things the engine needs that the library lacks. They are written in `packages/index-engine`. Whether and when any moves upstream is deferred (section 16).

1. A schema-string parser, and decoding driven by it. The decoder itself is `on_chain`'s; the engine adds the parser, JSON-safe value conversion and error wording.
2. A schema classifier (indexable, generation, problems), with the generation rules as a data table, and UID computation for any schema string.
3. A reporting form of validation that returns issues instead of throwing.
4. Offchain verification that needs no signer or private key.

The location work of section 7.3 is also written in the engine (decided by the user, 2026-11-19): the `srs` table, the strict parsers, the bounds check and the transform, with `geobase`, `fast_geohash` and `h3_ffi` as the engine's own dependencies. None of it goes into `location_protocol` for now, so the library stays pure Dart and its other users are unaffected. All but the H3 boundary could move upstream later; H3 needs a compiled C library, which a pure-Dart package cannot carry.

## 8. Data model

Postgres with PostGIS. Names are indicative.

**`chains`**: `chain_id` (pk), `name`, `testnet` (asked for by the user), `eas_address`, `schema_registry_address`, `eas_scan_url`, `explorer_url`, `synced`, plus the chain's discovery cursor and revocation cursor with `last_run_at` and `last_error` for each. Loaded from a configuration file at start-up. The supported chains are those the Dart library knows, and each one with an EAS Scan endpoint is synced (decided by the user, 2026-11-18; O6, section 17). The configuration file is the single source **(my call)**: it is written by hand from the library's 21 chains, one entry each, with `synced` true where an EAS Scan endpoint exists. Every supported chain has a row; `synced` says whether the index polls it. `eas_address` is used only to verify offchain signatures (v2). The signing domain's version is taken from the package, not from a table **(my call)**, because the library's table is wrong for at least one chain (section 17, O6).

**`schemas`**: pk `uid` (agreed by the user). A schema UID is a hash of the schema string, the resolver and whether its attestations are revocable and does not include the chain, so one entry describes the schema wherever it is used. The schema string is always stored next to the UID.
- `schema_string`, `resolver`, `revocable`
- `indexable`, `generation`, `field_map` (jsonb), `problems` (jsonb), `rules_version` (the rule set it was last classified under)
- `origin`, descriptive only: `eas_scan` (found on EAS Scan, by discovery or by the lookup for a submitted attestation) or `registered` (v2: registered with the index). It records how the index first learned of the schema and never changes.
- `first_seen_at`

Only indexable schemas are stored **(my call)**. `indexable` exists for one case: a later rule set under which a stored schema no longer qualifies. Its entry and its records are kept and still served as before, its collection remains, `GET /v1/schema/list` shows it with `indexable` false, and syncing of new attestations stops. The revocation sweep still covers it, so its records keep receiving revocations.

**`schema_chains`**: pk `(chain_id, uid)`. One entry per chain where the schema is registered onchain: `creator`, `registered_at`, `attestation_count` (as last reported by EAS Scan).

**`records`**: unique `(chain_id, uid)`.
- Attestation fields: `schema_uid`, `type` (`onchain` or `offchain`), `source` (`eas_scan` or `geo_index`), `attester`, `recipient`, `time`, `expiration_time`, `revocation_time`, `ref_uid`, `revocable`, `tx_hash`
- Base fields, each as attested: `lp_version`, `srs` and `location_type` as text, and `location` as jsonb (holding the attested value whatever its Solidity type)
- `event_time` (read from the event-time fields, which stay in `extras`; section 7.3)
- `geom` `geometry(Geometry, 4326)` with a GiST index, filled from the engine's geometry, which is already in 4326; `source_srid` keeps the SRID the record's own `srs` resolved to
- `extras` (jsonb, GIN index)
- `data_hex` (the raw ABI data) and `signed_package` (text, offchain only: the package exactly as received, byte for byte, so it can be re-verified)
- `signature_status`: `verified` when the index has verified the offchain signature itself, `failed` when it tried and the signature did not verify, `not_verified` when it has not tried, and null for onchain records
- `location_valid`, `compliant`, `issues` (jsonb), `engine_version`, `rules_version`, `ingested_at`, `updated_at`

`updated_at` moves only when something stored about the record changes: first ingestion, revocation, or a reprocess whose result differs **(my call)**. "Result" means the base fields, extras, geometry, event time, flags, issues and (in v2) `signature_status`. `engine_version` and `rules_version` are rewritten by every reprocess and do not count, so an engine upgrade that changes nothing about a record does not re-send it to `updated_since` consumers. `ingested_at` is when the index first stored the record and never changes. Both are returned on every record (decided by the user, 2026-11-18), so a consumer of `updated_since` can tell a new record (the two are equal) from a modified one. There is one change filter, not separate ones for added and modified.

Every time column (`time`, `expiration_time`, `revocation_time`, `event_time`, `ingested_at`, `updated_at`, `first_seen_at`, and the times on `chains`, `schema_chains` and `sync_state`) is a `timestamptz`, and the database session's time zone is UTC. EAS's `0` for "never revoked" or "never expires" is stored as null. Section 10.1 says how they are returned.

**`sync_state`**: pk `(chain_id, schema_uid)`. The attestation cursor for one schema on one chain: `cursor_time`, `cursor_id`, `last_run_at`, `last_error`.

A new schema starts with an empty cursor, so its full history is ingested. This is the bug the research found in Astral's per-chain `MAX(timestamp)` cursor.

How a record with a good schema but bad values is stored (the user asked for this to be spelled out, and accepted it): the record is written in full. The base-field columns hold whatever decoded. `compliant` is false when the compliance pass finds a failure. `location_valid` and `geom` come from the location pass: a record that fails only the compliance pass, on its version or `srs` for example, can still be location-valid with a geometry, and `geom` is null when the location is not location-valid or gives no geometry. `issues` names each issue with its field. Nothing is dropped and nothing is filled in.

## 9. Ingestion

### 9.1 Schema discovery

Decided by the user: there is no approval. A schema that is indexable is indexed.

- A discovery run queries each synced chain's EAS Scan endpoint for schemas whose string contains both `srs` and `location`, sends each schema string to `classify-schema`, and stores the indexable ones. They start syncing on the next run. A schema it finds that is already stored, such as one registered with the index and later registered onchain with the same three inputs, keeps its entry and its `origin`, and gains a `schema_chains` entry for that chain (decided by the user, 2026-11-19). A schema registered onchain with any input changed has a different UID and is a separate schema. The research's second filter, for schemas without `srs`, is dropped **(my call)**: under the agreed rule those are never indexable.
- A known consequence of the agreed rule: 12 real schemas with `location` and `locationType` but no `srs` (39 attestations, all holding coordinates) are not indexed.
- Discovery runs daily and on demand. A run with a new `rules_version` reclassifies every stored schema and starts discovery again from an empty cursor, so that a schema the old rules kept out is seen again **(my call)**.
- The catalogue will contain empty and junk schemas (six `test_` schemas, one with the impossible type `unit8`). `GET /v1/schema/list` shows each schema's record count and can filter to schemas that have records **(my call)**.

**Registering a schema with the index (asked for by the user; v2).** `POST /v1/schema/register` takes the three inputs that define a schema: `{ "schema": "string lp_version,...", "resolver": "0x…", "revocable": true }`. The engine computes the UID and classifies the schema. An indexable one is stored with `origin = registered` and the response returns its UID; one that is not indexable returns `422 schema_not_indexable`. A repeat returns the existing entry and does not change its `origin`, so `origin = registered` lists only the schemas the index first learned of by registration.

- Routes are named by the user: `/v1/schema/register` and `/v1/schema/list`, so each says what it does and more can be added under `/v1/schema/`.
- An offchain attestation for any supported chain (Sepolia, say) can be submitted against a schema that is registered with the index only. Verifying the signature does not involve the schema registry, and decoding only needs the string. For EAS Scan to display the same attestation, the schema must also be registered onchain on that chain.
- This does **not** register the schema onchain. It records the schema so that offchain attestations against it can be decoded, and so that `GET /v1/schema/list` works as a catalogue of location schemas people can reuse or model new ones on. A schema registered with the index only has no `schema_chains` entries.
- It is needed because a schema string cannot be recovered from a UID or from attestation data. The UID is a one-way hash. The attestation data is ABI-encoded values only, with no field names and no reliable type information.
- It is public and anonymous like offchain intake, behind the same rate limit **(my call)**.

### 9.2 Attestations from EAS Scan

For each synced chain, for the indexable schemas on it:

1. Query EAS Scan for attestations whose `(timeCreated, id)` pair is strictly greater than the cursor pair, ordered by `(timeCreated, id)`, 30 per page, selecting the raw `data`. Comparing the pair, not `timeCreated` alone, is what keeps attestations created in the same second from being skipped.
2. If the response does not parse, halve the page size and retry (section 4).
3. If a single-row page still does not parse, fetch that row again without `data` and store it as a record with the issue `unfetchable_data` **(my call)**, so one oversized attestation cannot block the schema. The record has the same shape as an undecodable one: null base fields, no extras and no event time, both flags false, and no raw data. A reprocess fetches such a record's data again, alone, and processes it if the fetch now succeeds.
4. Build source items, passing `data` on as received.
5. Send the page to `process`. A page is a batch.
6. Upsert records and advance the cursor in one transaction. Every source item yields a record (section 7.1).
7. Repeat until a page is short or the run's time budget is used.

**Offchain attestations EAS Scan holds (my call to include them).** They are stored as `type = offchain`, `source = eas_scan`, with their `signed_package`, so that anyone can fetch a record and try to verify its signature independently. Their chain is the chain of the EAS Scan endpoint they came from (decided by the user, 2026-11-18, on Claude's recommendation), so the revocation sweep and a refetch always find them and a record's key never changes. `process` returns the chain id in the package's signed domain; if it differs from the endpoint's chain, the record gets the issue `chain_mismatch`, whose `detail` is the domain's chain id. A submitted attestation (v2) has no endpoint and takes the domain's chain (section 9.3). All 26 real packages name their endpoint's chain. The index does not verify them itself in v1 (decided by the user, O1): `signature_status` is `not_verified` on all of them until `verify-offchain` arrives in v2. A v2 reprocess then verifies each stored package, so each becomes `verified` or `failed` **(my call)**. A failed verification adds the issue `signature_failed` and does not drop the record.

An onchain record has no signature to verify: the transaction is the proof, and anyone can compare the record with the chain. Its `signature_status` is null.

**Revocations.** A sweep per chain asks EAS Scan for attestations on stored schemas with `revocationTime` after the chain's revocation cursor, and updates the matching records, whatever their type. The cursor is the pair `(revocationTime, id)`, compared and paged as in step 1 above, so revocations in the same second are not skipped. Each sweep starts a little before its cursor, by an overlap the builder chooses, to pick up a revocation EAS Scan indexed late; applying a revocation twice changes nothing **(my call)**. What is out of scope is finding offchain revocations that EAS Scan does not report.

Requests retry with backoff. A chain whose EAS Scan endpoint is down is skipped and its error recorded; other chains continue.

### 9.3 Offchain intake (v2)

`POST /v1/attestation/submit`. The body is the EAS signed package itself, with no wrapper **(my call)**: the `{ "sig": { domain, primaryType, types, signature, uid, message }, "signer": "0x…" }` JSON shown in the EAS docs' [verify example](https://docs.attest.org/docs/developer-tools/verify-attestation#example-attestation) and [raw-data download](https://docs.attest.org/docs/tutorials/storing-offchain-data#download-the-raw-data), which is also what `SignedOffchainAttestation.toJson` produces. A file downloaded from EAS Scan can be posted as it is.

**Which chain an offchain record belongs to:** the chain id in the attestation's signed EIP-712 domain. The verifier requires that domain to match a supported chain's EAS address. A supported chain need not be synced: an offchain attestation for a chain with no EAS Scan endpoint is accepted.

1. Enforce a body size limit and a per-IP rate limit. No account or API key is needed, and the index does not track who submits: the signature on the attestation is the identity (decided by the user).
2. `verify-offchain`. A failure returns `422` with the verification code.
3. Find the schema, in this order: the `schemas` table (which includes schemas registered with the index); then a lookup of the schema UID on EAS Scan for the attestation's chain, then for the other synced chains. If it is in none of them, return `422 schema_unknown` with a pointer to `POST /v1/schema/register`. (The index has no RPC client, so "registered onchain" is established through EAS Scan.)
4. `classify-schema` on a newly found schema. Not indexable returns `422 schema_not_indexable` and stores nothing. Otherwise the schema is stored automatically, with `origin = eas_scan` and a `schema_chains` entry for the chain it was found on, and syncing of it starts on the next run.
5. `process`. The record is stored whatever its flags, and the issues are returned in the response.
6. Insert with `type = offchain`, `source = geo_index`, `signature_status = verified`. A repeat of the same `(chain_id, uid)` returns `200` with the existing record and never creates a duplicate; a new one returns `201`. If the existing record came from EAS Scan and was not yet verified, its `signature_status` becomes `verified` and its `source` stays `eas_scan`.

So, beyond the size and rate limits, a submission is refused for three reasons: a signature that does not verify, a schema that cannot be found, or a schema that is not indexable.

`POST /v1/attestation/check` runs steps 2 to 5 and returns the result without storing anything: it verifies the signature and validates the values. It is named "check" because it does both.

Out of scope: onchain revocation of offchain attestations (`revokeOffchain`) and onchain timestamps of offchain UIDs.

## 10. Read API

All responses are JSON. An OpenAPI document is generated from the route schemas and served by the API.

### 10.1 OGC API Features

Part 1 Core with GeoJSON and OpenAPI 3.0 conformance: `/`, `/conformance`, `/collections`, `/collections/{id}`, `/collections/{id}/items`, `/collections/{id}/items/{featureId}`. It is in v1 so GIS tools such as QGIS can load the index directly as a layer (decided by the user).

- **Collections (my call).** `all` holds every record. Each schema that has at least one record is also a collection, identified by its schema UID. A schema's collection spans every chain the schema is used on, so `chain` and `testnet` work as filters inside it.
- **Feature id:** `{chainId}:{uid}`. OGC requires an id that is unique within a collection, and a UID alone is not guaranteed unique across chains.
- **Properties of each record (my call):** `uid`, `chain_id`, `testnet`, `schema_uid`, `type`, `source`, `attester`, `recipient`, `time`, `revocation_time`, `expiration_time`, `ref_uid`, `revocable`, `tx_hash`, the four base fields, `event_time`, `compliant`, `location_valid`, `signature_status`, `ingested_at`, `updated_at`, and `extras` as a nested object. `attester` and `recipient` are returned lower-cased (decided by the user, 2026-11-19); the `attester` and `recipient` filters match whatever case the caller gives **(my call)**. Extras are never flattened to top-level properties, so an extra field named `time` or `limit` cannot clash with anything. `issues` is on every returned record (decided by the user, 2026-11-18). In a list response it is the list of issue codes only, so that the same message text is not repeated on every record (decided by the user, 2026-11-18); the full form is on the single-record route, and the meaning of every code is in `GET /v1/issue/list`. `data_hex` and `signed_package` are returned only by `GET /v1/record/{uid}`. The four remaining attestation fields (`expiration_time`, `ref_uid`, `revocable`, `tx_hash`) are in list responses (decided by the user, 2026-11-18) so that a consumer storing the whole attestation, such as the dashboard's ETL, needs no second request per record; see the [dashboard research note](../archive/research/2026-11-18-dashboard-data-model-vs-read-api.md), section 7.
- **Times (decided by the user, 2026-11-19).** Every time in a response is an integer in Unix seconds, so that all times read the same way: `time`, `revocation_time`, `expiration_time`, `event_time`, `ingested_at`, `updated_at`, and the times on the chain, schema and stats routes. A time that is not set is `null`, never `0`. An event timestamp as attested is not one of the index's times: it is in `extras`, in whatever unit or form the attester wrote ([ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md)). `updated_since` takes Unix seconds. `datetime` and `event_time` as filters take RFC 3339, the format the OGC API Features standard fixes for `datetime` **(my call)**.
- **Standard parameters:** `bbox` (intersects), `datetime`, `limit` (default 100, maximum 1000). Paging uses opaque cursors through `next` links, not offsets.
  - `datetime` filters on attestation `time`, which every record has **(my call)**.
- **Order (my call):** newest first by `time`, then by `uid`, then by `chain_id`, since a UID can exist on two chains. "The latest N" is `limit=N`.
- **Filters:** `chain`, `testnet`, `schema`, `attester`, `recipient`, `type`, `source`, `signature_status` (its null value has no filter; `type=onchain` selects those records), `location_type`, `lp_version` (exact match on the version as stored, so a 0.1 record's `uint8` version of 1 matches `lp_version=1`, and a record with no version is not matched; decided by the user, 2026-11-19), `event_time` (same syntax as `datetime`), `compliant`, `revoked` (`false` by default, `true`, or `any`), `has_geometry` (`true` by default, `false`, or `any`), `location_valid` (no default; `true` or `false`), `geometry_type` (`point`, `line` or `polygon`; no default, so all three are returned; it matches only records with a geometry; decided by the user, 2026-11-19), and `issue=<code>`, which returns records carrying that issue code. When `issue` or `location_valid` is given and `has_geometry` is not, `has_geometry` defaults to `any`, so that asking for an issue, or for records that are not location-valid, never returns nothing merely because those records have no geometry (Claude's call, agreed by the user on 2026-11-18 for `issue`; extended to `location_valid` when the default changed). An extra field is filtered as `extras.<name>=<value>`, by equality on scalar values only.
- **Defaults (decided by the user, 2026-11-18).** A list query returns records that are mappable (have a geometry) and not revoked. A caller of a geospatial service should get records that can be put on a map without adding a filter to every query. Each default is lifted with its filter: `has_geometry=false` or `has_geometry=any`, and `revoked=true` or `revoked=any`. Giving `issue` or `location_valid` also lifts the geometry default (see Filters above). A record that is not location-valid never has a geometry, so the default leaves those out too. Compliant and non-compliant records are both returned unless `compliant` is given. On today's data the default leaves out, beside the records that are not location-valid, 343 location-valid records with no geometry: 18 addresses, 306 text pairs with no proven order and 19 `EPSG:3857` records holding degrees.
- **Changes since a point in time (my call).** `updated_since=<time>` returns every record matching the other filters whose `updated_at` is at or after it, oldest change first, and includes revoked records, each carrying its `revocation_time`. That is how a pull-based consumer such as the dashboard's ETL learns of new and revoked records. The comparison includes the given second because times are whole seconds: a consumer that pulls again from the largest `updated_at` it has seen gets that second's records a second time and none of them is skipped. The index does not promise that a record committed late cannot fall behind a consumer's position, so a consumer pulls again with an overlap and upserts (decided by the user, 2026-11-18, as the consumer's concern). The geometry default still applies: a record that loses its geometry on a reprocess gets a new `updated_at` but is no longer returned, so a consumer that must hear of it pulls with `has_geometry=any` and discards what it does not keep (agreed by the user, 2026-11-19). The public API documentation must say both things. `datetime` cannot serve this purpose: an attestation can be ingested or revoked long after its own timestamp.
- **Records that are not location-valid (decided by the user, 2026-11-18; O8).** The user first decided they were served only by UID, then revised it: a list query returns them when asked with `location_valid=false` (or with `has_geometry=any`, which returns everything). The purpose is diagnosis: seeing which records fail the rules and why, with `issue=<code>` to pull every record failing for one reason. They have `geometry: null`. This also lets a consumer learn that a record stopped being location-valid after a reprocess: `updated_since=<time>&has_geometry=any` returns it, because a reprocess whose result differs moves `updated_at` (section 8). The same filters apply to the OGC routes and the REST list route **(my call)**; `/collections/{id}/items/{featureId}` returns such a record like any other.
- A record with no geometry, when asked for, is returned with `geometry: null`. A `bbox` filter never matches one.

### 10.2 REST

| Route | Purpose |
|---|---|
| `GET /v1/record/list` | Query many records. Same parameters, properties, order and defaults as the OGC `all` collection, and the same query code. Returns a GeoJSON FeatureCollection with absolute `self` and `next` links, as the OGC items route does. |
| `GET /v1/record/{uid}` | One record in full: everything in the list properties, with each issue given in full (its code, field, detail, the flag it affects and its message from the lookup table), plus `data_hex`, `signed_package` for offchain records, `source_srid`, `engine_version` and `rules_version`. Enough for a client to re-verify it independently. It returns a record whether or not it is location-valid. The chain is not part of the route (decided by the user); it is the optional filter `?chain=`. If the same UID exists on two chains and no `chain` is given, the response is an error that lists the chains to choose from **(my call)**. |
| `GET /v1/schema/list`, `GET /v1/schema/{uid}` | The catalogue of schemas, filterable by `chain`, `generation`, `origin` and whether the schema has records. Each is shown with its schema string, its problems, its record count and the chains it is registered on. |
| `GET /v1/chain/list` | Every supported chain: `chain_id`, `name`, `testnet`, `eas_address`, `schema_registry_address`, `eas_scan_url`, `explorer_url`, `synced`, and when it last synced. The user wants this route to become the one source for chain details that applications hard-code today, such as the dashboard's viewer links (2026-11-19). `schema_registry_address` and `explorer_url` (the block explorer, for links from a `tx_hash`) are additions **(my call)**. Named in the user's route style **(my call)**. |
| `GET /v1/issue/list` | The issue lookup table: every issue code with its message and the flag it affects (section 7.3) **(my call)**. |
| `GET /v1/stats` | Counts by chain, schema, type, source and each flag, by whether the record has a geometry, and by geometry type (point, line, polygon). Records that are not location-valid, and undecodable ones, are counted here and can be listed with `location_valid=false`. |
| `GET /health` | Liveness, database, and whether the engine binary answers `info`. |
| `POST /v1/schema/register` (v2) | Register a schema with the index (section 9.1). |
| `POST /v1/attestation/submit`, `POST /v1/attestation/check` (v2) | Offchain intake and dry-run (section 9.3). These keep "attestation" in the route because an attestation is what is submitted (agreed by the user). |

### 10.3 Admin

Agreed with the user: v1 has three endpoints, and each only starts a job. None changes what a schema or record is. They sit outside `/v1` on purpose: they are operator tools, not part of the public API **(my call)**.

- `POST /admin/schema/discover`: run discovery now (renamed from `rescan` by the user on 2026-11-19).
- `POST /admin/sync`: run attestation sync and the revocation sweep now, optionally for one chain or schema.
- `POST /admin/reprocess`: re-run `process` over stored records after an engine or rule-set upgrade. This works because `data_hex` and `signed_package` are kept. It also retries records whose data could not be fetched (section 9.2). If the engine faults on a record that already has a stored result, that result is kept and the fault is logged; a good record is never overwritten by an `engine_error` one **(my call)**.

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
- Engine packages beyond `location_protocol` (decided by the user, 2026-11-19): `geobase` 1.5 for parsing and for the Web Mercator and UTM transforms, `fast_geohash` for geohash cells, and `h3_ffi` for H3 cell boundaries (first `h3_dart`, which only adds a browser implementation the engine never uses; changed by the user, 2026-11-19). None needs a Dart newer than 3.11. `h3_ffi` loads a compiled copy of the H3 C library, so the Dart stage of the Dockerfile builds it and the image ships it beside `lp_engine`.
- Multi-stage Dockerfile as in geo-notary: a Dart stage compiles `lp_engine`, a Node stage runs the server. `docker compose` brings up the service with PostGIS for local development.

## 12. Testing

- **Engine (Dart).** Unit tests for the parser, classifier, generation mapping, validation and geometry. Classifier tests use real schema strings from the research crawl ([classified.tsv](../../test/fixtures/real-data/classified.tsv)). Decoder tests round-trip against `AbiEncoder`. Validation tests use the measured values in [rules-vs-data](../archive/review/rules-vs-data/), including the undecodable ones. The two passes are tested separately: the compliance pass per listed version (0.1 and 0.2.0, in each written form), and on a record with a missing base field, a legacy record and an unlisted-version record, each still carrying every later issue under the every-listed-version rule; the location pass with the O4 spellings. Two invariants are checked on every fixture: a compliant record is always location-valid, and every false flag is explained by an issue. On the rules-vs-data sample, 37 records are compliant.
- **Cross-check (Node).** Decode the same fixtures with viem or the EAS SDK and compare with the engine, as geo-notary's `abi-crosscheck` test does. Transform a spread of Web Mercator and UTM points with the engine and with PostGIS `ST_Transform`, and compare; `geobase`'s results have not yet been checked against PROJ. With `verify-offchain` (v2): verify EAS-SDK-signed offchain attestations with the engine, and engine-accepted ones with the EAS SDK.
- **Pipeline.** Recorded EAS Scan responses replayed against a real PostGIS: paging across a same-second boundary, a response cut off mid-JSON, an offchain row carrying a signed package, a new schema on a chain with existing records, revocation.
- **API.** Route tests against a seeded database, plus the OGC API Features conformance suite. They include the `geometry_type` filter on a mix of points, lines and polygons, and the `lp_version` filter's exact match (`0.2` and `0.2.0` are different values).

## 13. Build order

1. Engine: protocol, `info`, `classify-schema`, `process`, with tests.
2. Node engine runner, database schema, the `chains` and `schemas` tables, discovery.
3. Ingestion from EAS Scan and the revocation sweep.
4. OGC Features and REST read routes.
5. **v2:** offchain intake, `/v1/attestation/check`, schema registration and `verify-offchain`.
6. Later: GraphQL, CQL2 filtering, an onchain RPC log source, offchain revocations and timestamps, and publishing submitted offchain attestations to IPFS as [EAS does](https://docs.attest.org/docs/tutorials/storing-offchain-data#publishing-to-ipfs), so they persist beyond the index's own database. The IPFS idea is captured here to discuss after v2; it needs a pinning service, and it makes publication permanent. (An earlier draft also planned to fetch EAS Scan's offchain attestations from IPFS in order to verify them. That is no longer needed, because EAS Scan returns the signed package.)

Each step is usable on its own. v1 is steps 1 to 4. After them the service is intended to feed the Garden Crawl Dashboard's ETL; that is unconfirmed until the ETL's pulls are written down (section 16). The read API has not been compared query by query with Astral's.

## 14. Left to the builder

- Repository layout beyond `packages/index-engine` and `src/`.
- Timeouts and time budgets; sync intervals for attestations and revocations. (A batch is a page of 30, section 9.2.)
- Cursor encoding, rate-limit numbers (including whether the public read routes are rate-limited), body size limit.
- Error body shape and status codes for the read API.
- `bbox` behaviour at the antimeridian.
- Index choices beyond the ones named.
- The H3 build (tried on 2026-11-19; [spike note](../archive/research/2026-11-19-h3-build-spike.md)): it works. The H3 C library, version 4.5.0, compiles in the `dart:3.11.5` stage with cmake, and an engine built with `dart compile exe` loads `libh3.so` from its own folder in the `node:24-slim` stage. A fallback that derived the boundaries in Node was dropped after the fourth review and is not needed. A Linux arm64 build also works, under emulation. The spike ran with `h3_dart` and again with `h3_ffi` alone, which needs four packages in place of eight; the user chose `h3_ffi`. Left to the builder: cells that cross the antimeridian. `h3_core` is a second workable package: it compiles the C source itself through build hooks, but needs `dart build cli`, which is still in preview, in place of `dart compile exe`.
- What an `h3` value gets when it passes the pattern (D22) but is not a real cell. The library's `isValidCell` tells the two apart (confirmed by the spike).
- The exact bounds for the Web Mercator and UTM checks, and whether the `srs` table implements `geobase`'s `CoordRefSysResolver` (section 7.3).
- A very long `geohash` (D17 sets no limit) decodes to a rectangle too small to tell from a point; whether to cap the precision used for the geometry.
- Whether `verify-offchain` uses an upstream keyless verifier or constructs an `OffchainSigner` with a throwaway signer until that lands.
- Limits on hostile input to the decoder (array length, data size), which the spike did not set.

## 15. Spec questions, answered by the user

- **`lp_version` type:** a string. The user will update the spec page.
- **Canonical v0.2 UID:** dropped. With every indexable schema indexed, nothing here depends on one UID being "the" v0.2 schema.
- **Bare `geojson` as a `location_type`:** accepted and compliant (changed by the user on 2026-11-19).
- **`EPSG:4326` short form of `srs`:** not rewritten. Kept as attested, and compliant under 0.1 and 0.2.0 (loosened by the user on 2026-11-19; it is resolved internally to EPSG 4326).
- **Legacy data:** in scope. Everything that carries the location fields is indexed, whatever the generation.

## 16. Deferred by the user

Not blockers, by the user's direction:

- **Upstream work** (section 7.4). What moves into `location_protocol` is decided after a working prototype shows what is reusable.
- **The dashboard ETL's exact pulls and the MCP's updated tool set** have not been written down. Section 10 assumes the ETL pulls by schema with `updated_since`.
- **Reading attestations straight from the chain over RPC** (noted 2026-11-18, not a requirement). An onchain attestation can be recovered without EAS Scan: the `Attested` event gives its UID, `getAttestation` on the EAS contract returns the record, and `getSchema` on the schema registry returns the schema string. This would cover chains with no EAS Scan endpoint, either by importing one attestation or by syncing a schema from its events. Tested on real data: a scan of Arbitrum Sepolia found 7 attestations on the 0.2 schema that v1 cannot reach. See the [research note](../research/2026-11-18-rpc-ingestion-route.md).

## 17. Decisions from the 2026-11-18 review

The reports are in [docs/archive/review/](../archive/review/): [cold read](../archive/review/2026-11-18-cold-read.md), [rules against data](../archive/review/2026-11-18-rules-vs-data.md), [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md), [changes to make to the spec and the Dart library](../archive/review/2026-11-18-spec-and-library-changes.md). The spike's findings are on branch `claude/spike-engine-bridge-802c7e`.

The first adversarial review of this revision is summarised in the conversation that produced it, not saved as a file. The second, run after the decisions below were recorded, is [saved](../archive/review/2026-11-18-adversarial-review-2.md).

| | Decision | Outcome |
|---|---|---|
| **O1** | Does the index verify the signatures of EAS Scan's offchain attestations itself in v1? | **Decided by the user, 2026-11-18:** no. `verify-offchain` stays in v2. The 26 real packages were first verified once with the EAS SDK, and all verify (section 4). |
| **O2** | Long-lived engine workers, or one engine process per batch? | **Decided by the user, 2026-11-18:** one process per batch (section 7.1). |
| **O3** | What happens when the `srs` cannot be taken at its word? Two cases: `EPSG:3857` over degree values (19 records), and the non-identifiers `gps` and `WGS84` (54 records). | **Decided by the user, 2026-11-18:** the two are split. `gps` and `WGS84` are read as WGS84 and get a geometry; on a record whose compliance checks reach the `srs` they also get `srs_not_an_identifier` (every such record since 2026-11-20, [ADR 0010](../adr/0010-both-passes-run-every-check-location-pass-first.md)). `EPSG:3857` over degrees gets no geometry, with an issue, and stays location-valid. The table in section 7.3 has the rule. |
| **O4** | Which location-type strings beyond the spec's does the engine read, and how? | **Decided by the user, 2026-11-18:** all eight readings in the table below; a ninth row was added later as Claude's call. |
| **O5** | Text-pair types with no reliable axis order: `DecimalDegrees<string>` (322 records as text, 15 more held in `bytes`), `DecimalDegrees` in `bytes` (5), and 0.1 `decimalDegrees` (17). | **Decided by the user, 2026-11-18:** a geometry only when the numbers prove the order. Otherwise location-valid with no geometry, and an issue (section 7.3). |
| **O6** | Which chains does the index support? | **Decided by the user, 2026-11-18:** every chain the Dart library knows (`chain_config.dart`, 21 chains). Each one whose EAS Scan endpoint exists is synced; one whose endpoint is down is skipped and retried, as section 9.2 already says. A chain with no endpoint (Arbitrum Sepolia, Unichain and Blast today) is listed with syncing off: it has a `chains` row with `synced` false and appears in `GET /v1/chain/list`. Celo Sepolia waits until the library adds it. Detail below. |
| **O7** | The 24 decisions in the compliance rule draft (numbered D1 to D23, with a D3a). They settle both flags, not only `compliant` (section 7.3). | **Decided by the user, 2026-11-18:** all answered, listed below. One waits on a spec change the user will make (D21). |
| **O8** | How does a consumer learn that a record stopped being location-valid? | **Decided by the user, 2026-11-18:** list queries take `location_valid` (`true` by default, `false`, `any`) and `issue=<code>`, and every returned record carries its issues (as codes in a list response and in full on the single-record route, decided later the same day). This revises the earlier rule that such records are served only by UID. `updated_since` with `has_geometry=any` then reports the change (section 10.1). Revised again later the same day: the default is now `has_geometry=true`, which also leaves out records that are not location-valid, and `location_valid` is a filter with no default of its own (section 10.1). |
| **O9** | How is the unit of an event timestamp decided? | **Decided by the user, 2026-11-18:** inferred per value from its size, with zero and implausible values giving null. **Reworked by the user, 2026-12-04 ([ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md)):** a 4-digit value is a year, and there is no implausibility check. The rule is in section 7.3. |

**O4 in detail.** Counts are records on indexable schemas. In every case the reading is for geometry only. Compliance is separate and needs an exact match: of the spellings below, `point`, `polygon` (since 2026-11-19), `coordinate-decimal+lat-lon` and `coordinate-decimal+lon-lat` are compliant location types; the others are readings only.

| Group | Records | Reading (decided) |
|---|---|---|
| GeoJSON under another spelling: `GeoJSON`, `geoJson`, `GeoJSON:Point`, `Point`, `Polygon`, `LineString`, `point`, `polygon` | 340 | Read as GeoJSON. For reading, every type string is compared without regard to case, the fourteen compliant types included; compliance still needs the exact spelling (D23). A string that names a geometry kind must hold that kind. |
| `geojson-feature`, and a single Feature under a GeoJSON type | 1 | Unwrap the Feature and use its geometry. |
| A FeatureCollection under any type | 1 | Not location-valid. |
| `coordinate-decimal+lat-lon` (text pair) | 15 | Read latitude first, as the name says. The type itself is compliant (decided by the user, 2026-11-18; see O7), but only as a JSON array, so under 0.2.0 these text pairs are location-valid and not compliant; under 0.1 a text pair is compliant (V5). |
| `coordinate-decimal+lon-lat` holding a text pair such as `"-103.77, 44.96"`, not the JSON array the spec defines | none found | Read longitude first, as the name says. Location-valid, and not compliant under 0.2.0 (D12); compliant under 0.1 (V5). This row is **my call**, added after the second adversarial review; it follows the row above and the user's D12 answer that a bare-form record can still be location-valid. |
| `coordinate-decimal/lon-lat` (a `string[]` of two numbers) | 53 | Read longitude first, as the name says. |
| `location` typed `bytes` holding UTF-8 text | 22 | Decode as text, then apply the type's rule. |
| `scaledCoordinates` as a bare integer array, and other `uint40[]` or `int40[]` locations | 25 | Not location-valid: the scale and order are not in the record. |
| A value readable as a different type than the one stated | 2 | The stated location type is the authority: not location-valid. |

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

**O7 in detail (2026-11-18).** The decision text and sources are in the [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md); this list records only what the user has said.

- **D4 and D5 (answered).** The user will update the spec through [location-protocol-spec pull request 13](https://github.com/DecentralizedGeo/location-protocol-spec/pull/13), open as of 2026-11-18. It states that the HTTP URI form and the URN form of an `srs` are both accepted and that shorthand codes such as `EPSG:4326` are deprecated. So the URN form is compliant, and the rule is "an HTTP URI or a URN". The pull request keeps `format: uri` in the JSON Schema, which `EPSG:4326` passes, so the index's check must be stricter than the JSON Schema to keep the user's earlier decision that the shorthand is not compliant. Accepting `https` as well as `http` is **my call**. (Loosened on 2026-11-19: under 0.2.0, shorthand that resolves on the supported SRS list is compliant for now, and other shorthand gets `deprecated_srs`. No JSON Schema is used, so the index's own rule decides.)
- **D12 (answered).** Array and object locations must be JSON text in the EAS string field. (Since 2026-11-19 this applies only to a `location` held in a string field: with D11 loosened, a `location` of another EAS type, except `bool` and `address`, is accepted.) This decides `compliant` only: a bare-form record can still be location-valid when the engine can read it without guessing.
- **D14 (answered).** Optional composable fields do not affect `compliant`.
- **The spec's updated `srs` definition** (commit `07b787c` on the pull request's branch, pointed to by the user) gives four examples: the HTTP URI and URN forms of CRS84 and of EPSG:4326. All four resolve under the rule in section 7.3.
- **ProofMode (noted by the user).** The user will update ProofMode so that the attestations it writes are spec compliant. Its existing records stay as attested and are not compliant. `lp_version` `1.0.0` is not a listed version, so its records carry `unknown_lp_version`. Only the version has to change for new records to be compliant: bare `geojson` is compliant since 2026-11-19.
- **D11 (answered).** All four base fields must be EAS type `string` to be compliant. **Loosened by the user on 2026-11-19 for `location`:** it may be of any EAS type except `bool` and `address`, under 0.1 and 0.2.0, since the spec types it `string | number[] | object`. The other three must still be `string`. A `bool` or `address` value cannot be a location, so such a record is not location-valid (`invalid_location`). O4 still makes an integer-array location not location-valid, since its scale and order are not in the record. All seven indexable schema-chain pairs found with a non-string `location` are legacy generation, which has no version field, so their records carry `missing_base_field`, are never compliant, and this changes no record's flag today. A native integer array for `scaledCoordinates` (D21) would already pass D11; only its location-valid reading under O4 would need revisiting.
- **D21 (direction given, detail open).** The user intends to change the spec so that `scaledCoordinates` is an array of integers that can also express lines and polygons, a polygon being a sequence whose last coordinate equals its first. The JSON Schema at commit `84653d1` defines it as one object with integer members `x`, `y` and `scale`. The user also said the scale is meant to state the granularity and must not be inferred from the integers. Not yet defined: where the scale is carried in an array form, the axis order, how a closed line is told from a polygon, and whether the EAS field is JSON text in a `string` or a native integer array (either passes D11 since 2026-11-19). Until the spec changes, the index follows the published schema (decided by the user, 2026-11-18): one object with `x`, `y` and `scale`, read as a single point. That longitude is `x / scale` and latitude `y / scale` is the draft's recommendation and **my call** until the spec says. No real record uses the object form today.

- **The rest (accepted by the user as the draft recommends, 2026-11-18).**
  - D1: `"0.2.0"` is the only compliant `lp_version` today. **Superseded on 2026-11-19:** a record is judged against the version it claims, for any version the rule set lists ([ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). D2: it means the text tagged `v0.2.0-rc.1`. The rule set first paired each version with a reference to its JSON Schema; the user dropped that later on 2026-11-19 (see the 2026-11-19 decisions below).
  - D3: spec 0.1 records are never compliant, like legacy. This replaced the earlier rule that a 0.1 record is judged by the 0.1 spec. **Reversed by the user on 2026-11-19:** 0.1 records are judged by the 0.1 spec ([ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). D3a, which did not apply under the first answer, now does, and the user answered it: a `specVersion` field typed `uint8` is not compliant, so only the `string` form can be. Every 0.1 attestation found onchain has a `uint8` version (six of the seven 0.1 schemas type it `uint8`; the seventh types it `unit8` and has no attestations), so no 0.1 record is compliant today. The 0.1 rules are V0 to V8 in the [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md)'s 0.1 section, accepted by the user on 2026-11-19.
  - D6: every non-URI `srs` value is not compliant under 0.2.0. Loosened by the user on 2026-11-19: shorthand that resolves on the supported SRS list is compliant under 0.2.0, for now. D7: a well-formed `srs` the engine cannot resolve is still compliant, and the record has no geometry if its location type holds coordinates (an `h3` or `geohash` location gets its geometry whatever the `srs`; decided by the user, 2026-11-19). D8: a longitude-first type with an EPSG:4326 identifier is compliant, with an issue that affects neither flag, and is read longitude first. D8 does not extend to `wkt`, whose axis order follows the `srs` (decided by the user, 2026-11-18; section 7.3). D9: for `h3`, `geohash` and `address`, any compliant `srs` is accepted.
  - D10: custom and `community.*` location types are not compliant. Bare `geojson` is compliant since 2026-11-19. One addition, decided by the user on 2026-11-18: `coordinate-decimal+lat-lon` is compliant, though the spec does not list it, because its name states the order of the pair. Its value is a JSON array of two numbers, `[lat, lon]`, like its sibling; the bare text form is not compliant under 0.2.0 (D12), though it is under 0.1 (V5). It is range-checked like its sibling (D16), latitude first **(my call)**. D23: type names and field names are matched exactly for compliance, though the engine reads other spellings for geometry (O4).
  - D13: field order and extra fields do not affect compliance.
  - D15: GeoJSON is checked against the full RFC 7946 geometry structure. D16: `coordinate-decimal+lon-lat` is range-checked to ±180 and ±90, whatever the `srs`, since the type is decimal degrees by definition. D17: geohash length is unlimited. D18: WKT must parse as `POINT`, `LINESTRING` or `POLYGON`; EWKT with an `SRID=` prefix is not accepted (the draft's inference, **my call**). D19: an `address` must be non-empty after trimming. D20: `scaledCoordinates` members are integers with `scale` above zero. D22: `h3` is checked by pattern only.
  - D17 and D20 differ from what the Dart library enforces today, so the library changes to match.
- The draft file records the same answers under each decision.

**Decided after the third adversarial review (2026-11-18).** The [third review](../archive/review/2026-11-18-adversarial-review-3.md) found faults in several of Claude's unreviewed calls. The user decided these, the first four on Claude's recommendation:

- **A broken engine** is caught by an `info` check before a run. Within a run every engine fault becomes an `engine_error` record (section 7.1).
- **An offchain record from EAS Scan** is stored under the endpoint's chain. A different chain in its signed domain gives `chain_mismatch` (section 9.2).
- **Node transforms each geometry on its own** and raises `unsupported_srs` or `transform_failed` when PostGIS cannot do it. These are the only issues Node raises about a location (section 7.3). **Superseded on 2026-11-19:** the engine transforms, and Node raises no issue about a location (see the 2026-11-19 decisions below).
- **`srs` issue codes:** `deprecated_srs` covers any `authority:code` shorthand (since 2026-11-19, under 0.2.0, only shorthand that does not resolve), and `srs_not_an_identifier` covers every other value that is not an HTTP URI or a URN. Any HTTP URI or URN stays compliant (D4, D5). (Both are 0.2.0 rules since 2026-11-19; under 0.1, `srs_not_an_identifier` covers a value that is not an `authority:code` shorthand, an HTTP or HTTPS URI, or a URN.)
- **`wkt` axis order:** the `srs` decides it, and under `gps`, `WGS84` or an `srs` that cannot be resolved (now: unreadable), the value is read latitude then longitude. This applies to `wkt` only; GeoJSON and the `coordinate-decimal` types keep the order their type fixes.
- **Range check:** GeoJSON and `wkt` coordinates are checked to ±180 and ±90 whenever the `srs` is degree-based or cannot be resolved (now: unreadable), and a value that fails is not location-valid. Under an unresolved (now: unreadable) `srs` the latitude-first reading only decides whether the value passes; the record gets no geometry (D7). Coordinates under a projected `srs`, such as a UTM zone, are not degree-checked and are transformed like any other. (Narrowed on 2026-11-19, below: "cannot be resolved" in these two rules now means an `srs` that cannot be read at all. A readable EPSG code outside the supported SRS list is not range-checked.)
- **Location validation is not to be over-built.** A geospatial library should do the parsing, the range and axis knowledge and the transforms; the index does not recreate them. The detail of the location-valid checks is scoped after this stage of the design (section 7.3).
- **Mappable records are the default.** List queries return only records that have a geometry, unless the caller gives `has_geometry=false` or `has_geometry=any`. There is no second flag: `location_valid` is the one judgement about a location, and whether a record has a geometry is read from the geometry itself. (A `geometry_valid` flag was added and removed the same day, as confusing.)
- **`issue=<code>` lifts the geometry default:** agreed, so that asking for an issue never returns nothing by default (section 10.1).
- **Spec changes:** the user will add `coordinate-decimal+lat-lon` and the WKT axis rule to the spec itself.
- **Street addresses (planned by the user, not yet designed):** the user plans a geocoding step that turns an `address` into coordinates, so that its geometry can be stored. An address that geocodes gets a geometry and so appears in default queries; one that does not (a wrong or unknown address) stays location-valid with no geometry. The user will use [Nominatim](https://nominatim.org/) for it (said 2026-11-18, after first naming Mapbox, whose permanent geocoding has no free tier; confirmed 2026-11-19). The public Nominatim server's usage policy allows at most 1 request per second, and 4 per minute for a script that runs at regular intervals; it requires an identifying User-Agent, cached results and OpenStreetMap attribution, and its data is under the ODbL. Self-hosting Nominatim removes the rate limits. Which version it belongs to is not decided, and it is the first place the index would call an outside service to derive a location. Until then every `address` record has no geometry.

**Decided on 2026-11-19, after the [engine, Node and PostGIS research](../archive/research/2026-11-18-engine-node-postgis-split.md).** That report's sections 10 and 11 hold the evidence. The user decided:

- **The engine does all location work.** It resolves the `srs`, parses the value, applies the axis rule, checks the numbers and transforms to 4326. PostGIS only stores and queries. Node raises no issue about a location (section 7.3).
- **The `srs` list is closed:** EPSG:4326, CRS84, EPSG:3857 and the 120 WGS84 UTM zones (EPSG 32601 to 32660 and 32701 to 32760). Anything else is `unsupported_srs`. Regional UTM families are left out until real data needs one.
- **Parsing is the validation.** A value enters through one strict parser per location type, and what comes through is well-formed.
- **The transform uses `geobase`,** which handles Web Mercator and the UTM zones without help. `proj4dart` and PROJ are not needed once the supported SRS list is closed.
- **H3 is in the engine,** through `h3_ffi` (first `h3_dart`; changed by the user later the same day, after the build spike) and a compiled copy of the H3 C library. It does not go into `location_protocol`.
- **Geohash uses `fast_geohash`,** a small MIT package with no dependencies that needs no newer Dart. The user chose it over `minted_geography`, which would have needed Dart 3.13 for the geohash part alone. The coordinate range check is the engine's own code.
- **None of this goes into `location_protocol` for now.** It is written in the engine, so `geo-notary` and ProofMode are unaffected.
- **Geocoding still uses Nominatim.** It is a step after ingestion, run by Node, because of the public server's rate limit and the need to cache results. It is still not designed. A reprocess must not erase a geometry that geocoding produced, since the engine will always return none for an `address`; the geocoding design has to settle how.

Not yet checked, and for the spike: `geobase`'s transforms against PROJ; the exact bounds for the projected systems. The H3 build inside the engine's image was tried on 2026-11-19 and works (section 14).

**Decided on 2026-11-19, after the [dashboard research](../archive/research/2026-11-18-dashboard-data-model-vs-read-api.md).** The user decided:

- **Every time in a response is an integer in Unix seconds** (10.1), stored as `timestamptz` in UTC (8). This reverses the RFC 3339 form first chosen for `event_time`.
- **`GET /v1/chain/list` returns the chain's details,** so that the index can replace what applications hard-code (10.2).
- **A consumer of `updated_since` handles overlap and lost geometries itself;** the index's part is to document them (10.1).
- **`attester` and `recipient` are returned lower-cased** (10.1). That the filters ignore case is Claude's addition.

**Decided on 2026-11-19, after the [fourth adversarial review](../archive/review/2026-11-19-adversarial-review-4.md).** The user decided:

- **A readable EPSG code that is not on the supported SRS list skips the degree range check** (7.3). The record is parsed, and is location-valid with `unsupported_srs` and no geometry, which keeps D7 true now that the list is closed. An `srs` that cannot be read at all is still read as degrees, latitude first for `wkt`, and range-checked.

**Decided on 2026-11-19, while settling the [glossary](../../GLOSSARY.md) and [ADRs](../adr/).** The user decided:

- **A record is judged against the spec version it claims,** for any version the rule set lists: 0.1 and 0.2.0 today, with 0.3.0 added when it is released ([ADR 0009](../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). A record stays compliant when a newer version is released. This supersedes D1 and reverses D3; D3a is answered above.
- **No JSON Schema is used for 0.1 or 0.2.0** until the spec's JSON Schemas are hardened. The rules are written by hand in the engine's rule set, from the spec's text and the decisions in this section. Earlier the same day each version was paired with a reference to its JSON Schema; that pairing is dropped. `info` returns the listed versions.
- **`invalid_lp_version` is replaced** by `unknown_lp_version` and `missing_base_field`, since "invalid" now means only not location-valid (7.3). `lp_version_schema_mismatch` and `generation_not_compliant`, used for part of the same day, are covered by `missing_base_field`.
- **An `lp_version` filter** is added to list queries (10.1).
- **`h3` and `geohash` get their geometry whatever the `srs`.** D7's "no geometry" applies to location types that hold coordinates (7.3).
- **An `srs` names the system a location's coordinates are written in, never a system to transform into.** Geometry is stored and served in CRS84. A spatial query that needs metres, such as a radius search, converts the stored geometry for that query, never each record's attested `srs`. No such query is designed yet.
- **The discovery route is `POST /admin/schema/discover`** (10.3).
- **A schema's `origin` has two values,** `eas_scan` and `registered` (8). A schema looked up on EAS Scan for a submitted attestation is `eas_scan`, as discovery would have found it there too; the separate `registry` value is dropped, and `submitted` is renamed `registered`.
- **Discovery finding a stored schema** keeps its entry and `origin`, and adds a `schema_chains` entry for the chain it was found on (9.1).
- **Compliance is loosened for 0.1 and 0.2.0** (decided by the user later on 2026-11-19): `location` may be of any EAS type except `bool` and `address` (D11); a version may be written `major.minor` or `major.minor.patch`, so `0.1`, `0.1.0`, `0.2` and `0.2.0` are listed, still as EAS `string`; bare `geojson` is compliant, and the `-point`, `-line` and `-polygon` suffixes label the geometry kind; `point`, `line` and `polygon` are compliant types holding GeoJSON of that kind; `coordinate-decimal+lat-lon` is compliant under both. A 0.1 `srs` must be an `authority:code` shorthand, an HTTP or HTTPS URI, or a URN, and the 0.1 rule that a GeoJSON location's `srs` must be `EPSG:4326` is not enforced (V3). Under 0.2.0, `srs` shorthand that resolves on the supported SRS list is compliant for now, its resolution being the internal normalization the spec's SRS appendix requires; other shorthand keeps `deprecated_srs`. Later versions decide this afresh. On today's data the compliant count rises from 33 to 37: the four records on schema `0x3902cc7b…` that claim `0.2` with `EPSG:4326` and `point` or `polygon` now pass. The 499 bare-`geojson` records still claim `1.0.0`.
- **A `geometry_type` filter** (`point`, `line` or `polygon`) is added to list queries (10.1). The `records` table keeps one generic geometry column, which holds all three kinds; the user first proposed a table per kind.
- **Each record is checked in two passes** (7.3): a strict pass for the version it claims, which records the compliance issues and stops only at a missing base field or an unlisted version, and a lenient location pass, which always runs and sets `location_valid` and the geometry. A record is compliant when the strict pass finds nothing and the record is location-valid. Generation now only says which field names to read; each base field's type is checked on the record's value against its claimed version. (Changed on 2026-11-20, below: the location pass runs first and neither pass stops early.)
- **The 0.1 rules** are V0 to V8 in the [compliance rule draft](../archive/review/2026-11-18-compliance-rules.md)'s 0.1 section.
- **Every call listed in section 18 is approved** ([record](../archive/review/2026-11-19-section-18-approvals.md)).

**Decided on 2026-11-20, while writing the v1 spec ([issue 2](https://github.com/DecentralizedGeo/geo-index/issues/2)).** The user decided:

- **`mixed_base_field_names`** replaces the schema problem `mixed_generation_names` and the record issue `schema_problem`: one name for both, since "generation" did not describe the fault ([ADR 0004](../adr/0004-indexable-and-generation-are-read-from-field-names.md)).
- **The location pass runs before the compliance pass,** so that issues about the base fields' values are captured before the deeper compliance checks (7.3, [ADR 0010](../adr/0010-both-passes-run-every-check-location-pass-first.md)).
- **Neither pass stops early.** Every check runs and every issue found is recorded. This replaces the stops at `missing_base_field` and `unknown_lp_version` (7.3).
- **A record whose version is missing or not listed** has its other base-field values checked against every listed version, with an issue only where all of them reject the value (7.3). Claude recommended this over checking under the newest version, which ADR 0006 had rejected, and over the version the schema's generation suggests, which gives a legacy schema none.
- No record's flags change; legacy and unlisted-version records carry more issues. The 54 legacy records with `gps` or `WGS84` gain `srs_not_an_identifier`.

## 18. Calls Claude made in this revision

**Approved by the user on 2026-11-18**, as listed here. Each is marked **(my call)** where it appears. Calls made after this list was written are in the lists below; the user approved all of them on 2026-11-19 ([record](../archive/review/2026-11-19-section-18-approvals.md)).

- Generation is read from field names by a total rule (1.2).
- `GET /v1/chain/list`, `GET /v1/stats` and `GET /health` are in v1 (2.1).
- The engine, not the source, tells ABI hex from a signed package (6, 7.2).
- Every source item becomes a record, including on an engine fault (`engine_error`) or data that cannot be fetched (`unfetchable_data`) or decoded (`undecodable_data`) (7.1, 7.3, 9.2).
- (The "canonical fields" were renamed "base fields" by the user on 2026-11-18, with `event_timestamp` moved out beside them.)
- `specVersion` maps onto `lp_version`; axis order comes from the location type (7.3). The user later decided that `wkt` is the exception: its order comes from the `srs`.
- Only indexable schemas are stored, and the second discovery filter is dropped (8, 9.1).
- `updated_at` moves only on a stored change (8).
- A schema's collection spans chains and is identified by schema UID; extras are never flattened; default order, limits and the property list (10.1).
- Admin routes sit outside `/v1` (10.3).

**Made on 2026-11-18 while recording the user's decisions; approved by the user on 2026-11-19:**

- The test for `EPSG:3857` over degrees is that every coordinate lies within ±180 and ±90 (7.3).
- The issue codes `srs_not_an_identifier`, `srs_contradicts_values` and `axis_order_unknown` (7.3).
- The floor and margin for an implausible event time are left to the builder (7.3). (Withdrawn 2026-12-04: there is no plausibility check, [ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md).)
- `https` is accepted as well as `http` in a compliant `srs` (17, O7).
- For `scaledCoordinates`, longitude is `x / scale` and latitude `y / scale` (17, O7).
- The `location_valid` and `issue` filters apply to the OGC routes as well as the REST list route (10.1).
- Superseded by the user's decisions after the third review (section 17): the rule for an offchain record's chain, the broken-engine rule, "GeoJSON and `wkt` are not range-checked", and the `wkt` axis order under other systems.
- Node files raw `data` by the item's `type` when the engine faults; an `unfetchable_data` record's shape; reprocess retries the fetch (6, 9.2, 10.3).
- The issue-code table and its invariant (7.3).
- Made while fixing the third review's findings: the `detail` member of an issue and `GET /v1/issue/list`; `invalid_lp_version` only on 0.2 records (replaced on 2026-11-19 by `unknown_lp_version` and `missing_base_field`); the codes `location_wrapped_in_feature` and `axis_order_differs_from_srs` (renamed from `lon_lat_type_with_lat_lon_srs`); the revocation cursor pair and its overlap; a reprocess never overwrites a good record with an `engine_error` one; a new rule set restarts discovery; `chain_id` in the default order; `coordinate-decimal+lat-lon` is range-checked; the signing domain's version comes from the package (7.3, 8, 9.1, 9.2, 10).
- `issue=<code>` lifts the default that hides records (10.1). Agreed by the user on 2026-11-18; the default it lifts is now `has_geometry`, and giving `location_valid` lifts it too.
- The general `srs` resolution rule, and that `h3` and `geohash` geometry ignores the `srs` (7.3).
- The issue code `transform_failed`, and the wording of `deprecated_srs` and `srs_not_an_identifier` (7.3). (`transform_failed` was removed on 2026-11-19, when the transform moved into the engine.)
- A type string naming a geometry kind must hold that kind; bare `geojson` admits three kinds; type strings are read case-insensitively (7.3, 17).
- Edge cases for text pairs and `string[]` locations; precedence between timestamp fields (7.3).
- A text pair under `coordinate-decimal+lon-lat` is read longitude first (17, O4).
- EWKT is not accepted (17, O7).
- `rules_version` on records; `engine_version` and `rules_version` do not move `updated_at` (8).
- The single-record route also returns `source_srid` and the two versions (10.2). It first returned `tx_hash`, `expiration_time`, `ref_uid` and `revocable` as well; the user moved those four into list responses on 2026-11-18 (10.1).
- The configuration file is the single source of the chain list; `synced` replaces `enabled` (8).
- A v2 reprocess verifies stored offchain packages (9.2).
- The revocation sweep covers every stored schema (8, 9.2).

**Made on 2026-11-19 while recording the user's decisions; approved by the user on 2026-11-19:**

- `srs_contradicts_values` also covers degrees under a UTM zone, and a projected coordinate outside its system's range is `invalid_location` (7.3).
- The issue code `transform_failed` is removed, and `unsupported_srs` is raised by the engine alone (7.3).
- The engine's result carries `source_srid` in place of `geometry_srid`, since its geometry is now always in 4326 (7.2, 7.3).
- The five-step order (7.3). That an unresolved (now: unsupported) `srs` is still parsed and checked was narrowed by the user on 2026-11-19: see section 17.
- The builder items on H3, bounds and long geohashes (14). A Node fallback for H3 boundaries was listed here and dropped after the fourth review.
- `info` returns the issue lookup table (7.2). `CRS:84` resolves like the other shorthand. The `srs` is resolved for every location type, so `unsupported_srs` can sit on an `h3`, `geohash` or `address` record (7.3).
- The `attester` and `recipient` filters ignore case (10.1).
- The `datetime` and `event_time` filters keep RFC 3339 although responses use Unix seconds; an unset time is `null`; `updated_since` includes the given second (8, 10.1).
- `schema_registry_address` and `explorer_url` on each chain (8, 10.2).

**Marked (my call) inline before 2026-11-18 and never listed here; approved by the user on 2026-11-19:**

- EAS Scan's offchain attestations are in v1 (2.1, 9.2).
- No route compatibility with Astral's `/api/v0` (3).
- Advisory locks guard the scheduler (6).
- `decodedDataJson` is not trusted (7.2).
- Addresses are lower-cased (7.3).
- The schema list shows record counts and can filter to schemas with records (9.1).
- Schema registration is rate-limited like offchain intake (9.1).
- The submit body is the bare signed package (9.3).
- `datetime` filters on attestation `time`; `updated_since` (10.1).
- The error when a UID exists on two chains (10.2).
- GraphQL for clients is deferred (10.4).
- Everything in section 11.
