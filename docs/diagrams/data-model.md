# The index's data model

Read top to bottom: the tables first, then how a record is validated and how its state changes, then which route reads and writes which columns.

The code on `feat/2-geo-index-v1` is the truth: `migrations/`, `packages/index-engine/lib/src/`, and `src/`. The design doc (§7.3, §8, §9.2, §10) and the ADRs explain the intent. Where they disagree with the code, the disagreement is under [Open questions](#open-questions), not in a diagram. Terms are the ones in `GLOSSARY.md`.

---

## Part 1. Tables

### 1.1 Tables and keys

Which tables exist, what keys them, and how they relate. Only the key columns are shown. Every record and every sync cursor belongs to one chain and one schema.

```mermaid
erDiagram
    chains ||--o{ schema_chains : "has schemas registered on it"
    schemas ||--o{ schema_chains : "is registered on"
    chains ||--o{ records : "holds"
    schemas ||--o{ records : "decodes"
    chains ||--o{ sync_state : "has a cursor per schema"
    schemas ||--o{ sync_state : "has a cursor per chain"

    chains {
        bigint chain_id PK
        text name
        boolean testnet
        text eas_scan_url "null when not synced"
        boolean synced
        timestamptz revocation_cursor_time
        timestamptz last_synced_at "added by 0002"
        text last_sync_error "added by 0002"
    }
    schemas {
        text uid PK "keccak256 of string, resolver, revocable"
        text schema_string
        boolean indexable
        text generation "legacy, 0.1 or 0.2"
        jsonb problems
        text rules_version
        text origin "eas_scan or registered"
    }
    schema_chains {
        bigint chain_id PK, FK
        text uid PK, FK
    }
    records {
        bigint chain_id PK, FK
        text uid PK "attestation UID"
        text schema_uid FK
        text type "onchain or offchain"
        timestamptz time "attestation time"
        timestamptz revocation_time "null when not revoked"
        geometry geom "SRID 4326, GiST index"
        jsonb extras "GIN index"
        boolean location_valid
        boolean compliant
        jsonb issues
        timestamptz updated_at
    }
    sync_state {
        bigint chain_id PK, FK
        text schema_uid PK, FK
        timestamptz cursor_time "EAS Scan timeCreated"
        text cursor_id
    }
    schema_migrations {
        text name PK
        timestamptz applied_at
    }
```

There are no unique keys beyond the primary keys. Two links the diagram cannot show:

- `records` and `sync_state` each reference `chains` and `schemas` separately. Neither has a foreign key to `schema_chains`. Sync only writes `sync_state` and `records` for a pair it read from `schema_chains`, but the database does not enforce that.
- `records.uid` is not unique alone. The same attestation UID can exist on two chains (ADR 0005). That is why `GET /v1/record/{uid}` can answer 409.

| Table | Purpose |
|---|---|
| `chains` | Every supported chain, loaded from `config/chains.json` at start-up. It also holds the chain's revocation cursor and its last sync status. |
| `schemas` | Every indexable schema the index has stored, once per UID, whatever chain it is on. Holds its classification under one rule set. |
| `schema_chains` | Which chains a schema is registered on. Sync and the revocation sweep walk a chain's schemas through this table. |
| `records` | One record per attestation: its attestation fields, base fields, extras, raw data, geometry, flags and issues. |
| `sync_state` | The sync cursor for one schema on one chain: the `(timeCreated, id)` of the last attestation stored. |
| `schema_migrations` | Created by `src/db.ts`, not by a migration. Lists the migration files already applied. |

### 1.2 The columns of `records`, by who writes them

Which `records` columns each operation writes. A record has many columns, so they are grouped. "Sync" means the insert in `storeRecords`. A sync never changes a record that already exists (`ON CONFLICT DO NOTHING`).

| Group | Columns | Written by sync | Written by reprocess | Written by revocation sweep |
|---|---|---|---|---|
| Key | `chain_id`, `uid` | yes | no | no |
| Attestation fields | `schema_uid`, `type`, `source`, `attester`, `recipient`, `time`, `expiration_time`, `ref_uid`, `revocable`, `tx_hash` | yes. `type` is `offchain` when EAS Scan's `txid` is empty. `source` is always `eas_scan`. | no | no |
| Revocation | `revocation_time` | yes, from EAS Scan (EAS's 0 is stored as null) | no | yes |
| Base fields | `lp_version`, `srs`, `location_type`, `location` (jsonb) | yes | yes | no |
| Event time | `event_time` (read from the event-time fields, which stay in `extras`) | yes | yes | no |
| Extras | `extras` | yes | yes | no |
| Geometry | `geom`, `source_srid` | yes | yes | no |
| Raw data | `data_hex`, `signed_package` | yes | rewritten, but it changes only on a record that was unfetchable, or an offchain record whose package the engine had not read | no |
| Signature status | `signature_status` | `not_verified` when offchain, null when onchain | no | no |
| Flags and issues | `location_valid`, `compliant`, `issues` | yes | yes | no |
| Versions | `engine_version`, `rules_version` | yes | yes, on every record whose new result it stores | no |
| Times | `ingested_at`, `updated_at` | by default, `now()` | `updated_at = now()` only when the result differs | `updated_at = now()` |

### 1.3 The columns of `chains`, by who writes them

`chains` mixes configuration with job state. Several columns from `0001_init.sql` are never read or written by any code (see Open questions).

| Group | Columns | Written by | Read by |
|---|---|---|---|
| Configuration | `name`, `testnet`, `eas_address`, `schema_registry_address`, `eas_scan_url`, `explorer_url`, `synced` | `loadChains` at start-up. A chain no longer in the config keeps its row with `synced = false`. | chain list, list queries (`testnet`), every job (`synced`, `eas_scan_url`) |
| Sync status | `last_synced_at`, `last_sync_error` | sync, and the engine check before a reprocess. Discovery writes `last_sync_error` too. | chain list |
| Revocation cursor | `revocation_cursor_time` | revocation sweep | revocation sweep |
| Never used | `discovery_cursor_time`, `discovery_cursor_id`, `discovery_last_run_at`, `discovery_last_error`, `revocation_cursor_id`, `revocation_last_run_at`, `revocation_last_error` | nothing | nothing |

---

## Part 2. Validation

### 2.1 From attestation to stored record

What happens to one attestation between EAS Scan and the `records` table, and which paths skip validation. Only a record whose data decodes goes through the two passes. Every other path still stores a record, with both flags false and one issue (ADR 0003).

```mermaid
flowchart TD
    A([Attestation on an EAS Scan page]) --> B{EAS Scan returned its data?}
    B -->|no| U["unfetchable_data<br/>both flags false, no raw data"]
    B -->|yes| C[The engine: process]
    C --> D{Engine fault?}
    D -->|yes| E["engine_error<br/>both flags false, raw data kept"]
    D -->|no| F{"Data decodes against<br/>the schema string?"}
    F -->|no| G["undecodable_data<br/>both flags false, raw data kept"]
    F -->|yes| H["1. Location pass<br/>sets location-valid, derives geometry"]
    H --> I["2. Compliance pass<br/>adds compliance issues"]
    I --> J["Event-time reader<br/>affects neither flag"]
    J --> K["compliant = location-valid AND<br/>no issue that affects compliant"]
    K --> L["Node: chain_mismatch if a signed<br/>package names another chain"]
    G --> L
    L --> M{Postgres accepts the record?}
    M -->|no| E
    M -->|yes| S[(records)]
    U --> S
    E --> S
```

Notes from the code:

- The engine is sent a whole page as one batch. If the batch fails, it is tried once more, then item by item (`src/engine.ts`). Only an item that fails alone becomes `engine_error`. Its `detail` is the engine's error code, or null when the runner gave none.
- Data that holds U+0000 in a decoded string does not decode. Postgres cannot store that character in text or JSON (`decode` in `process.dart`).
- If Postgres refuses a page, each record is stored alone. A record Postgres refuses even alone is stored as `engine_error`, with a null `detail` (`storePage` in `sync.ts`).

### 2.2 Location pass: which reader a location gets

How the location pass picks a reader for a location. It runs first (ADR 0010). The reader is chosen by the location type, lower-cased. The record is location-valid when the pass adds no issue that affects location-valid.

```mermaid
flowchart TD
    S["Resolve the srs on the supported SRS list<br/>add unsupported_srs if it does not resolve"] --> T{"Schema types the<br/>location field address?"}
    T -->|yes| IL1[add invalid_location]
    T -->|no| LT{"Location type,<br/>lower-cased"}
    LT -->|a GeoJSON reading| GJ["Parse GeoJSON of the kind the type names<br/>a single Feature is unwrapped and gets<br/>location_wrapped_in_feature"]
    LT -->|wkt| WK["Parse WKT, axis order from the srs<br/>latitude first if the srs does not resolve"]
    LT -->|h3 or geohash| CE["Read the cell<br/>on WGS84 whatever the srs"]
    LT -->|a coordinate-pair reading| PR["Parse the pair: text pair, JSON pair,<br/>string array or scaledCoordinates"]
    LT -->|address| AD{Blank or not a string?}
    LT -->|anything else| UN[add unrecognised_location_type]
    GJ --> PL[["Place the shape (2.3)"]]
    WK --> PL
    PR --> PP[["Place the pair (2.4)"]]
    CE -->|not a cell| IL2[add invalid_location]
    AD -->|yes| IL3[add invalid_location]
    AD -->|no| NG["Location-valid, no geometry"]
```

A `bytes` location is read as the UTF-8 text it holds. The location types each reader takes, all matched after lower-casing:

| Reader | Location types | Axis order |
|---|---|---|
| GeoJSON | `geojson` (any of Point, LineString, Polygon), `geojson-point`, `point`, `geojson:point`, `geojson-line`, `line`, `linestring`, `geojson-polygon`, `polygon`, `geojson-feature` (any kind) | longitude first. Adds `axis_order_differs_from_srs` under a degree-based srs identifier that puts latitude first, such as `EPSG:4326`. |
| WKT | `wkt` | from the srs: latitude first under EPSG:4326, `gps`, `WGS84` or an srs that does not resolve; longitude first under CRS84 |
| Cell | `h3`, `geohash` (geometry from the first 12 characters) | fixed by the encoding |
| Pair, order fixed | `coordinate-decimal+lon-lat`, `coordinate-decimal+lat-lon`, `coordinate-decimal/lon-lat` (a `string[]`), `scaledcoordinates` (x is the longitude) | from the location type |
| Pair, order unknown | `decimaldegrees<string>`, `decimaldegrees`, `coordinate-decimal` | only the numbers can prove it |

### 2.3 Location pass: placing a shape

How a parsed GeoJSON or WKT shape becomes a geometry in CRS84, or does not. This is `_place` and `_toCrs84` in `process.dart`. A location can be location-valid and still get no geometry.

```mermaid
flowchart TD
    P0{Shape parsed?} -->|no| X1[add invalid_location]
    P0 -->|yes| P1{"srs resolves to a projected system?<br/>EPSG:3857 or a WGS84 UTM zone"}
    P1 -->|yes| P2{"Every value within<br/>plus or minus 180 and 90?"}
    P2 -->|yes| X2["add srs_contradicts_values<br/>location-valid, no geometry"]
    P2 -->|no| P3{"Within the system's<br/>own bounds?"}
    P3 -->|no| X3[add invalid_location]
    P3 -->|yes| G1[Transform to CRS84: geometry]
    P1 -->|no| P4{"srs does not resolve<br/>but gives an EPSG code?"}
    P4 -->|yes| X4["Location-valid, no geometry<br/>range not checked"]
    P4 -->|no| P5{"Range check: within<br/>plus or minus 180 and 90?"}
    P5 -->|no| X5[add invalid_location]
    P5 -->|yes| P6{srs resolves?}
    P6 -->|yes, degrees| G2[Geometry as parsed]
    P6 -->|"no, unreadable SRS"| X6["Location-valid, no geometry"]
```

### 2.4 Location pass: placing a coordinate pair

How a coordinate pair gets its axis order before it is placed. This is `_placePair` and `_placeDegrees`. A pair is degrees by its type, so its range is checked whatever the srs says.

```mermaid
flowchart TD
    Q0{Pair parsed?} -->|no| Y1[add invalid_location]
    Q0 -->|yes| Q1{"Location type<br/>fixes the axis order?"}
    Q1 -->|no| Q2{"Both values within plus or<br/>minus 90, and unequal?"}
    Q2 -->|yes| Y2["add axis_order_unknown<br/>location-valid, no geometry"]
    Q2 -->|no| Q3["A value above 90 is the longitude<br/>equal values: either order"]
    Q1 -->|yes| Q4[Order from the location type]
    Q4 -.-> Q7["add axis_order_differs_from_srs<br/>if a degree-based srs identifier<br/>puts the other axis first"]
    Q3 --> Q5{"Range check: within<br/>plus or minus 180 and 90?"}
    Q4 --> Q5
    Q5 -->|no| Y3[add invalid_location]
    Q5 -->|yes| Q6[["Place the shape (2.3)"]]
```

### 2.5 Compliance pass: the structure checks

Which checks the compliance pass runs, in order, after the location pass. It never stops early (ADR 0010). A record is judged by the version it claims (ADR 0009). A record with no version, or one the rule set does not list, is judged by every listed version, and keeps an issue only where all of them raise it.

```mermaid
flowchart TD
    C0["Read the version:<br/>lp_version, else specVersion"] --> C1["For each base field: add missing_base_field<br/>if its value is null, or the schema lacks the<br/>name the claimed version gives it"]
    C1 --> C2["Add unknown_lp_version if a version is<br/>given but the rule set does not list it<br/>listed: 0.1, 0.1.0, 0.2, 0.2.0"]
    C2 --> C3["Add mixed_base_field_names if the schema's<br/>base-field names come from two spec versions"]
    C3 --> C4{Version listed?}
    C4 -->|yes| C5["Value rules of that version"]
    C4 -->|"no, or none"| C6["Value rules of every listed version<br/>keep an issue only if all raise it"]
    C5 --> V[["Value rules (2.6)"]]
    C6 --> V
```

The names each listed version gives the base fields: 0.1 reads `srs`, `locationType`, `location`; 0.2.0 reads `srs`, `location_type`, `location`. Neither names the version field, so `lp_version` gets `missing_base_field` only when its value is null. Every legacy record has no version, so every legacy record gets it.

### 2.6 Compliance pass: the value rules

The value rules one version applies to the base fields that have a value. These are the only checks that differ between 0.1 and 0.2.0.

```mermaid
flowchart TD
    V0{srs has a value?} -->|yes| V1{"Is it an identifier?<br/>http or https URI, URN,<br/>or authority:code shorthand"}
    V1 -->|no| I1[add srs_not_an_identifier]
    V1 -->|yes| V2{"0.2.0 only: shorthand that<br/>does not resolve?"}
    V2 -->|yes| I2[add deprecated_srs]
    V0 -->|no| V3{location type has a value?}
    V2 -->|no| V3
    I1 --> V3
    I2 --> V3
    V3 -->|yes| V4{"In the version's location type registry?<br/>exact match, letter case included"}
    V4 -->|no| I3[add location_type_not_in_registry]
    V4 -->|yes| V5{"Type not one written as plain text,<br/>location field typed string,<br/>and the value is not JSON text?"}
    V5 -->|yes| I4[add location_not_json_text]
```

The registry is the same fourteen types for both versions. The location types whose value may be plain text are `h3`, `geohash`, `wkt` and `address`. 0.1 also allows `coordinate-decimal+lon-lat` and `coordinate-decimal+lat-lon`.

### 2.7 Event time

How the event time is read from the record's event-time fields ([ADR 0011](../adr/0011-event-time-is-parsed-from-extras.md)). It runs after both passes and its issues affect neither flag. Every field read stays in extras as attested, under the schema's own name.

```mermaid
flowchart LR
    F["Next listed field the schema types as an integer or string:<br/>event_timestamp, eventTimestamp, then actionDate, timestamp"] -->|none left| N[Event time null]
    F --> E0{Value?}
    E0 -->|"0, 0.0 or empty"| F
    E0 -->|"integer or numeric string"| E1["4 digits: a year<br/>negative: seconds<br/>else unit by digit count:<br/>up to 11 seconds, 12-14 ms, 15-17 µs, 18+ ns"]
    E0 -->|"date or date-time"| E2["gate in front of DateTime:<br/>shape, no rollover, offset within ±23:59"]
    E0 -->|"range or anything else"| U["add event_time_unreadable<br/>(date_range, unknown_format)"]
    E1 --> R{"Within what a<br/>timestamptz holds?"}
    E2 --> R
    E2 -.->|fails the gate| U
    R -->|no| U2["add event_time_unreadable<br/>(out_of_range)"]
    R -->|yes| OK["Event time set, rounded down to the second"]
    OK -.->|"not seconds, or no offset"| I["add event_time_read_as_<br/>milliseconds, microseconds, nanoseconds,<br/>year or date, or event_time_assumed_utc"]
    U --> F
    U2 --> F
```

### 2.8 What each issue does to a record

What a failure costs a record: which flag it turns false, and whether it keeps the record out of a default list query. A default list query returns only records that are mappable (have a geometry) and not revoked. A record that is not location-valid never has a geometry, so it is always kept out by default. Every issue is in the issue lookup table in `rule_set.dart`.

| Issue | Raised by | Flag it turns false | Geometry | Kept out of a default list query? |
|---|---|---|---|---|
| `unfetchable_data` | Node, before the engine | location-valid (so both) | none | yes |
| `engine_error` | Node, on an engine fault or a record Postgres refused | location-valid (so both) | none | yes |
| `undecodable_data` | engine, before both passes | location-valid (so both) | none | yes |
| `unrecognised_location_type` | location pass | location-valid (so both) | none | yes |
| `invalid_location` | location pass | location-valid (so both) | none | yes |
| `location_wrapped_in_feature` | location pass | compliant | derived | no |
| `unsupported_srs` | location pass | none | none for coordinates, a cell still gets one | yes, unless it is an `h3` or `geohash` cell |
| `srs_contradicts_values` | location pass | none | none | yes |
| `axis_order_unknown` | location pass | none | none | yes |
| `axis_order_differs_from_srs` | location pass | none | derived | no |
| `missing_base_field` | compliance pass | compliant | unaffected | no |
| `unknown_lp_version` | compliance pass | compliant | unaffected | no |
| `mixed_base_field_names` | compliance pass | compliant | unaffected | no |
| `srs_not_an_identifier` | compliance pass | compliant | unaffected | no |
| `deprecated_srs` | compliance pass, 0.2.0 only | compliant | unaffected | no |
| `location_type_not_in_registry` | compliance pass | compliant | unaffected | no |
| `location_not_json_text` | compliance pass | compliant | unaffected | no |
| `event_time_read_as_milliseconds`, `_microseconds`, `_nanoseconds`, `_year`, `_date`, `event_time_assumed_utc` | event-time reader | none | unaffected | no |
| `event_time_unreadable` | event-time reader | none | unaffected | no |
| `chain_mismatch` | Node, after the engine | none | unaffected | no |

"Kept out" never means dropped: every record is stored and can be fetched by its UID, or listed with `has_geometry=any`, `location_valid=false` or `issue=<code>`. A location-valid `address` record carries no issue, but it has no geometry, so it is kept out by default too.

### 2.9 How a record's judgement changes

How the judgement stored on a record moves through ingestion and reprocess. Sync creates the record once. Only a reprocess changes its judgement afterwards. A reprocess never replaces a stored result with an `engine_error` one (ADR 0003).

```mermaid
stateDiagram-v2
    direction TB
    [*] --> Unfetchable : sync, EAS Scan gave no data
    [*] --> EngineError : sync, engine fault or Postgres refusal
    [*] --> Undecodable : sync, data does not decode
    [*] --> Judged : sync, both passes ran

    Unfetchable --> Unfetchable : reprocess, fetch fails again
    Unfetchable --> Undecodable : reprocess, fetched, does not decode
    Unfetchable --> Judged : reprocess, fetched and decoded
    EngineError --> Undecodable : reprocess, engine now answers
    EngineError --> Judged : reprocess, engine now answers
    Undecodable --> Judged : reprocess, decoder changed
    Judged --> Undecodable : reprocess, decoder changed

    state Judged {
        NotLocationValid --> LocationValid : reprocess
        LocationValid --> NotLocationValid : reprocess
        LocationValid --> Compliant : reprocess
        Compliant --> LocationValid : reprocess
        NotLocationValid --> Compliant : reprocess
        Compliant --> NotLocationValid : reprocess
    }
```

In every state, a reprocess that hits an engine fault, or a record Postgres refuses, leaves the record exactly as stored, `engine_version` and `rules_version` included. A reprocess that stores a result rewrites both versions, but moves `updated_at` only when the base fields, event time, extras, geometry, `source_srid`, flags or issues differ.

### 2.10 How a record is revoked

How a record becomes revoked. This is independent of its judgement: neither sync of an existing record nor a reprocess touches `revocation_time`, and nothing un-revokes a record.

```mermaid
stateDiagram-v2
    [*] --> Live : sync, EAS revocationTime is 0
    [*] --> Revoked : sync, EAS Scan already reports a revocation
    Live --> Revoked : revocation sweep sets revocation_time and updated_at
    Revoked --> Revoked : sweep with a different time updates both
```

A revoked record is kept and served by its UID. List queries leave it out unless `revoked` is `true` or `any`, or `updated_since` is given. The same revocation applied again changes nothing, so it does not move `updated_at`.

---

## Part 3. Routes and the database

### 3.1 Read routes: query paths and tables

Which tables each read route touches, and which routes share a query path. The REST record list and both OGC item routes run the same `listRecords` query. Routes not shown touch no table: `/`, `/conformance` and `/openapi.json` build their answer in code, `GET /v1/issue/list` asks the engine for its issue lookup table, and `GET /health` runs `SELECT 1` and asks the engine for `info`.

```mermaid
flowchart LR
    subgraph REST
        R1["GET /v1/record/list"]
        R2["GET /v1/record/{uid}"]
        R3["GET /v1/schema/list<br/>GET /v1/schema/{uid}"]
        R4["GET /v1/stats"]
        R5["GET /v1/chain/list"]
    end
    subgraph OGC
        O1["GET /collections/{id}/items<br/>GET /collections/{id}/items/{featureId}"]
        O2["GET /collections/{id}"]
        O3["GET /collections"]
    end
    R1 --> LQ[[listRecords]]
    O1 --> LQ
    O1 --> IC[[isCollection]]
    O2 --> IC
    R3 --> SC[[schemaColumns]]
    LQ --> records[(records)]
    LQ --> chains[(chains)]
    IC --> records
    O3 --> records
    R2 --> records
    R4 --> records
    R5 --> chains
    SC --> schemas[(schemas)]
    SC --> schema_chains[(schema_chains)]
    SC --> records
```

### 3.2 Discovery and reprocess: tables

Which tables discovery and a reprocess read and write. Each admin route only starts its job, and the scheduler's timers call the same entry points. Each job runs under its own Postgres advisory lock, `pg_try_advisory_lock(hashtext('geo-index <job>'))`, so a second run of the same job answers 409 and runs nothing. Start-up, not a route, writes `schema_migrations` and the configuration columns of `chains`.

```mermaid
flowchart LR
    subgraph Discovery
        A1["POST /admin/schema/discover"] --> J1[discover]
        J1 -->|"reads, writes last_sync_error"| d_chains[(chains)]
        J1 -->|"reclassifies, inserts"| d_schemas[(schemas)]
        J1 -->|inserts| d_sc[(schema_chains)]
    end
    subgraph Reprocess
        A3["POST /admin/reprocess"] --> J3[reprocess]
        J3 -->|"reads, updates"| r_records[(records)]
        J3 -->|reads| r_schemas[(schemas)]
        J3 -->|"reads, writes last_sync_error"| r_chains[(chains)]
    end
```

### 3.3 Sync and the revocation sweep: tables

Which tables a sync run reads and writes. The revocation sweep has no route of its own: sync runs it on each chain it finishes, over every schema on that chain.

```mermaid
flowchart LR
    subgraph Sync
        A2["POST /admin/sync<br/>optional chain, schema"] --> J2[sync]
        J2 -->|"reads, writes last_synced_at, last_sync_error"| s_chains[(chains)]
        J2 -->|reads| s_sc[(schema_chains)]
        J2 -->|reads| s_schemas[(schemas)]
        J2 -->|"reads, upserts the cursor"| s_state[(sync_state)]
        J2 -->|inserts| s_records[(records)]
    end
    J2 -->|then, per chain| RS
    subgraph Sweep[Revocation sweep]
        RS[revocation sweep] -->|"reads, writes revocation_cursor_time"| v_chains[(chains)]
        RS -->|reads| v_sc[(schema_chains)]
        RS -->|"updates revocation_time, updated_at"| v_records[(records)]
    end
```

### 3.4 Route by table: columns read, filtered on and written

The columns behind each edge of 3.1 to 3.3. **R** is read into the response or the job, **F** is filtered or joined on, **W** is written. A blank cell means the route does not touch the table.

| Route | `chains` | `schemas` | `schema_chains` | `records` | `sync_state` |
|---|---|---|---|---|---|
| `GET /v1/chain/list` | **R** `chain_id`, `name`, `testnet`, `eas_address`, `schema_registry_address`, `eas_scan_url`, `explorer_url`, `synced`, `last_synced_at`, `last_sync_error` | | | | |
| `GET /v1/stats` | | | | **R** counts by `chain_id`, `schema_uid`, `type`, `source`, `location_valid`, `compliant`, `geom IS NULL`, `GeometryType(geom)`. No filter: revoked records are counted. | |
| `GET /v1/schema/list` | | **R** `uid`, `schema_string`, `indexable`, `generation`, `problems`, `rules_version`. **F** `generation`, `origin` | **R** `chain_id` (the `chains` array). **F** `chain_id` (`chain=`) | **R** count by `schema_uid` (`record_count`). **F** whether one exists (`has_records=`) | |
| `GET /v1/schema/{uid}` | | as above. **F** `uid` | **R** `chain_id` | **R** count by `schema_uid` | |
| `GET /v1/record/list`, `GET /collections/{id}/items` | **R** `testnet`. **F** `testnet`, join on `chain_id` | | | **R** every column but `data_hex`, `signed_package`, `source_srid`, `engine_version`, `rules_version`. Issues are reduced to their codes. **F** see 3.5 | |
| `GET /collections/{id}/items/{featureId}` | as above | | | as above. **F** `chain_id`, `uid`, and `schema_uid` unless the collection is `all`. The geometry and revocation defaults are lifted. | |
| `GET /v1/record/{uid}` | | | | **R** every column. Issues get their message and flag from the engine at request time. **F** `uid`, optional `chain_id`. More than one chain gives 409. | |
| `GET /collections` | | | | **R** distinct `schema_uid` | |
| `GET /collections/{id}` | | | | **F** `schema_uid` (does one record exist) | |
| `POST /admin/schema/discover` | **R** `chain_id`, `eas_scan_url`. **F** `synced`. **W** `last_sync_error`: set when EAS Scan fails, cleared on a chain with no schema | **F** `rules_version` other than the engine's. **W** reclassify: `indexable`, `generation`, `problems`, `rules_version`. **W** insert an indexable schema: `uid`, `schema_string`, `resolver`, `revocable`, `generation`, `problems`, `rules_version`, `origin = 'eas_scan'`. An existing UID is left alone. | **W** insert `(chain_id, uid)`, an existing pair left alone. **F** whether the chain has any | | |
| `POST /admin/sync` | **R** `chain_id`, `eas_scan_url`, `revocation_cursor_time`. **F** `synced`, `chain_id` (`chain=`). **W** `last_synced_at`, `last_sync_error`, `revocation_cursor_time` | **R** `uid`, `schema_string`, `indexable` (a schema no longer indexable is not synced) | **R** `chain_id`, `uid`. **F** `chain_id`, `uid` (`schema=`). The sweep reads every schema on the chain, whatever `schema=` says. | **W** insert every column of 1.2's sync group. An existing `(chain_id, uid)` is left alone. **W** sweep: `revocation_time`, `updated_at`. **F** `chain_id`, `uid`, `revocation_time` differs | **R** `cursor_time`, `cursor_id`. **W** upsert `cursor_time`, `cursor_id`, in the same statement as the page's records |
| `POST /admin/reprocess` | **R** `chain_id` where `synced` (to record an engine failure), `eas_scan_url`. **W** `last_sync_error` when the engine does not answer `info` | **R** `schema_string`. **F** join on `uid` | | **R** `chain_id`, `uid`, `type`, `signed_package` or else `data_hex`, `time`. **F** keyset `(chain_id, uid)`, 30 at a time. **W** 1.2's reprocess group | |
| Start-up (`buildApp`), not a route | **W** the configuration columns. **W** `synced = false` on a chain no longer in the config | | | | |

`schema_migrations` is read and written only at start-up, by `migrate` in `db.ts`.

### 3.5 List query parameters and the columns they filter

How each list query parameter becomes a condition in `listRecords`. The REST list and both OGC item routes take the same parameters. The OGC items route clamps `limit` to 1000 where the REST list refuses more than 1000.

| Parameter | Condition on `records r` (or `chains c`) | Default |
|---|---|---|
| `has_geometry` | `r.geom IS NOT NULL`, negated for `false` | `true`, but `any` when `issue` or `location_valid` is given |
| `revoked` | `r.revocation_time IS NOT NULL`, negated for `false` | `false`, but `any` when `updated_since` is given |
| `chain`, `type`, `source`, `signature_status`, `location_type`, `lp_version`, `location_valid`, `compliant` | equality on the column of the same name (`chain` is `r.chain_id`) | none |
| `testnet` | `c.testnet` | none |
| `schema`, `attester`, `recipient` | `r.schema_uid`, `r.attester`, `r.recipient` equal to the lower-cased value | none |
| `issue` | `r.issues` contains an element with that `code` | none |
| `geometry_type` | `GeometryType(r.geom)` is `POINT`, `LINESTRING`, or `POLYGON` or `MULTIPOLYGON` | none |
| `extras.<name>` | `r.extras -> name` is not an array and its text equals the value | none |
| `bbox` | `ST_Intersects(r.geom, envelope)`, split in two across the antimeridian. A 6-number box drops its heights. | none |
| `datetime` | `r.time` within the RFC 3339 interval | none |
| `event_time` | `r.event_time` within the RFC 3339 interval | none |
| `updated_since` | `r.updated_at >= to_timestamp(value)`. Also switches the order to oldest change first. | none |
| `cursor` | the order key after the last record of the previous page | none |

### 3.6 Sequence: a list query

How a list query gets from the request to the page, including the pieces that are easy to miss: the presence defaults, the cursor, and the extra row that decides whether there is a next page.

```mermaid
sequenceDiagram
    participant Client
    participant Route as Route in app.ts
    participant Read as readListQuery
    participant List as listRecords
    participant PG as Postgres

    Client->>Route: GET /v1/record/list or /collections/{id}/items
    opt OGC routes only
        Route->>PG: isCollection, unless id is all: SELECT FROM records WHERE schema_uid = id LIMIT 1
        PG-->>Route: a row, or none (404)
        Route->>Route: clamp limit to 1000
    end
    Route->>Read: query parameters
    Read->>Read: decode cursor, parse datetime and event_time, keep 4 of a 6-number bbox
    Read-->>Route: a list query, or the message of a 400
    opt a schema collection
        Route->>Route: add the filter schema = collection id
    end
    Route->>List: list query
    List->>List: presence defaults: has_geometry true unless issue or location_valid, revoked false unless updated_since
    List->>PG: SELECT ... FROM records r JOIN chains c, filters, ORDER BY time (or updated_at second), uid, chain_id, LIMIT limit + 1
    PG-->>List: up to limit + 1 rows
    List-->>Route: limit features, and a next cursor if the extra row came back
    Route-->>Client: FeatureCollection with a next link while records remain
```

`GET /collections/{id}/items/{featureId}` takes the same path with the filters `has_geometry=any`, `revoked=any`, the chain and UID from the feature id, and a limit of 1.

### 3.7 Sequence: `POST /admin/sync`

How one sync run writes the database: the lock, the engine check, the per-page statement that stores records and the cursor together, and the revocation sweep and chain status at the end of each chain.

```mermaid
sequenceDiagram
    participant Op as Operator
    participant Job as runExclusively
    participant Sync as syncAttestations
    participant EAS as EAS Scan
    participant Eng as The engine
    participant PG as Postgres

    Op->>Job: POST /admin/sync with optional chain and schema
    Job->>PG: pg_try_advisory_lock for sync
    alt lock held by another run
        Job-->>Op: 409 run_in_progress
    end
    Sync->>PG: SELECT chain_id, eas_scan_url FROM chains WHERE synced
    Sync->>Eng: info
    alt the engine does not answer
        Sync->>PG: UPDATE chains SET last_sync_error, on each chain, and stop
    end
    loop each synced chain
        Sync->>PG: SELECT schema_chains JOIN schemas LEFT JOIN sync_state for the cursor
        loop each indexable schema, page by page until a page is short
            Sync->>EAS: attestations after the cursor (timeCreated, id), 30 a page
            EAS-->>Sync: attestations, data null where it could not be returned
            Sync->>Eng: process the attestations that have data
            Eng-->>Sync: one result or error entry per item
            Sync->>PG: one statement: INSERT records ON CONFLICT DO NOTHING and upsert sync_state
            opt Postgres refuses the page
                Sync->>PG: each record alone, a refused one stored as engine_error
            end
        end
        Note over Sync,PG: Revocation sweep, on every schema of the chain
        Sync->>PG: SELECT uid FROM schema_chains, and revocation_cursor_time
        loop pages from one hour before the cursor
            Sync->>EAS: revocations after the cursor
            Sync->>PG: one statement: UPDATE records SET revocation_time, updated_at and UPDATE chains SET revocation_cursor_time
        end
        Sync->>PG: UPDATE chains SET last_synced_at = now(), last_sync_error = NULL
        Note over Sync,PG: Any error on the chain sets last_sync_error instead, and the next chain runs
    end
    Job->>PG: pg_advisory_unlock
    Job-->>Op: 204
```

A chain with no stored schema in scope is skipped entirely: no sweep and no status written.

### 3.8 Sequence: `POST /admin/reprocess`

How a reprocess rewrites stored records without ever making one worse, and when it moves `updated_at`.

```mermaid
sequenceDiagram
    participant Op as Operator
    participant Rep as reprocessRecords
    participant EAS as EAS Scan
    participant Eng as The engine
    participant PG as Postgres

    Op->>Rep: POST /admin/reprocess, under the reprocess advisory lock
    Rep->>PG: SELECT chain_id FROM chains WHERE synced
    Rep->>Eng: info
    alt the engine does not answer
        Rep->>PG: UPDATE chains SET last_sync_error, on each synced chain, and stop
    end
    loop 30 records at a time in (chain_id, uid) order, every chain
        Rep->>PG: SELECT records JOIN schemas JOIN chains: raw data, type, time, schema_string, eas_scan_url
        opt a record with no raw data (unfetchable)
            Rep->>EAS: fetch its data alone
            EAS-->>Rep: data, or a failure that leaves the record as stored
        end
        Rep->>Eng: process the records that have data
        Eng-->>Rep: results, an engine fault leaves its record as stored
        Rep->>PG: UPDATE records: base fields, event time, extras, geom, source_srid, flags, issues, versions, raw data where empty
        Note over Rep,PG: updated_at = now() only if the result differs from what was stored
        opt Postgres refuses the batch
            Rep->>PG: each record alone, a refused one left as stored
        end
    end
    Rep-->>Op: 204
```

---

## Open questions

Each item is a place where the code and the docs disagree. None of them is drawn above, since the diagrams follow the code.

1. **Columns from §8 that no code uses.** The design gives `chains` a discovery cursor and a revocation cursor, each with `last_run_at` and `last_error`. The code keeps no discovery cursor ("Discovery keeps no cursor", `discovery.ts`), and the revocation sweep writes only `revocation_cursor_time`. So `discovery_cursor_time`, `discovery_cursor_id`, `discovery_last_run_at`, `discovery_last_error`, `revocation_cursor_id`, `revocation_last_run_at` and `revocation_last_error` are never read or written. Discovery and revocation errors go to `last_sync_error` (added by `0002`) instead. Likewise `sync_state.last_run_at` and `sync_state.last_error` are never written: a failure is recorded on the chain, not on the schema's cursor. Should these columns be dropped, or should the code fill them?
2. **The revocation cursor is not a pair.** §9.2 says the cursor is `(revocationTime, id)`, so revocations in the same second are not skipped. The sweep pages by the pair within one run, but stores only `revocation_cursor_time`, and each sweep starts again from one hour before it with an empty `id`. Nothing is skipped thanks to the overlap, but `revocation_cursor_id` is never used.
3. **`schemas.field_map` is never stored.** §8 lists `field_map` (jsonb), and the engine's `classify-schema` returns `fieldMap`, but discovery does not write it, so it is always null. The glossary and §7.3 also say a schema's generation tells the index which field names to read. In the code, `process` never looks at the generation: it reads a fixed fallback (`lp_version` else `specVersion`, `location_type` else `locationType`). The two differ only on a schema with mixed base-field names, such as a legacy schema with `lp_version` and `locationType`. §7.3 says such a record's version is missing. The code reads its `lp_version`. Either way the record is not compliant, because of `mixed_base_field_names`.
4. **`schema_chains` holds only the pair.** §8 says each entry has `creator`, `registered_at` and `attestation_count`, as last reported by EAS Scan. Discovery inserts only `(chain_id, uid)`, so the three columns are always null.
5. **`engine_error` covers more than an engine fault.** The issue lookup table's message, and §7.1, say `engine_error` means the engine faulted on the item. Sync also stores `engine_error` (with a null `detail`) for a record Postgres refused even alone (`storePage` in `sync.ts`). A consumer filtering `issue=engine_error` cannot tell the two apart.
6. **Sync inserts, it does not upsert.** §9.2 step 6 says "Upsert records and advance the cursor". The code inserts with `ON CONFLICT (chain_id, uid) DO NOTHING`. A record that exists is never changed by sync, so a revocation or anything else EAS Scan reports later reaches the record only through the revocation sweep or a reprocess.
7. **Reprocess does not rewrite every record's versions.** §8 says `engine_version` and `rules_version` "are rewritten by every reprocess". The code skips a record the engine faults on, an unfetchable record whose fetch fails again, and a record Postgres refuses. Those keep their old versions. That keeps `rules_version` honest about which rules judged the record, but it is not what §8 says.
8. **Signature status in the record schema.** §8, the column's check and the `signature_status` filter allow `verified`, `failed` and `not_verified`. The response schema of `GET /v1/record/{uid}` (and so the OpenAPI document) allows only `not_verified` or null. In v1 only those two are ever written, so nothing breaks today, but the v2 work will need to widen it.
