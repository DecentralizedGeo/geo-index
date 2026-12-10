# The design's rules applied to real EAS data

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Design checked:** [2026-11-17-location-index-api-design.md](../../design/2026-11-17-location-index-api-design.md), sections 1.2 and 7.3
**Data:** [docs/research/eas-crawl/](../research/eas-crawl/) plus a fresh read-only fetch from EAS Scan (described under "What was fetched")
**Scripts and outputs:** [rules-vs-data/](rules-vs-data/). All throwaway analysis, not product code.

Each statement below is marked **measured** (counted from the data) or **inferred** (my reading of a rule the design leaves open).

## Summary

- The saved crawl could not answer the flag and geometry questions: `values.out` has no `location` values and covers 8 of the 39 schema-chain pairs that hold attestations. I fetched all 1,742 attestations on the candidate schemas from EAS Scan and judged every one.
- The indexable rule works as written. It admits 50 of the 62 rows (33 of 45 distinct schemas) and matches the crawl's classification exactly.
- The two record flags do not work as written. The main reason is that "recognised location type" is defined by a lookup table the design only gives three examples of, and the real data has 20 distinct type strings.
- Four findings would produce wrong or missing results if built as designed. They are the first four below.
- Added after discussion with the user on 2026-11-18: optional (composable) fields are not judged strictly, and the rule for `event_time` is recorded under gap 10 (it is now in design section 7.3), with what was found about ProofMode's timestamps.

## Findings, most consequential first

### 1. `EPSG:3857` records hold degrees, so reprojecting them puts them at 0°N 0°E

Section 7.3 says a legacy `EPSG:3857` record "gets a queryable geometry" because PostGIS reprojects it.

- **Measured:** all 19 records with `srs = EPSG:3857` carry coordinates in the degree range, for example `[-71.098795,42.367141]` and `"40.7128,-74.0060"`. None holds metre values.
- **Inferred:** read as EPSG:3857 metres and transformed to 4326, every one lands within about 100 m of 0°N 0°E. A `bbox` query over Boston or New York would miss them and a query over the Gulf of Guinea would return them.
- The `srs` value on these records is wrong, and the engine cannot tell that from the value alone. The design needs a rule for an `srs` that contradicts the coordinates (for example: coordinates inside ±180/±90 under a projected SRS give `geometry: null` and an issue).

### 2. `DecimalDegrees<string>` has no fixed axis order, so its geometry cannot be derived reliably

Section 7.3 names `DecimalDegrees<string>` as a type the lookup table makes readable.

- **Measured**, on the legacy schema `0xba4171c9…` (321 non-zero coordinate pairs under this type):
  - 39 are longitude-first for certain (first number above 90, such as `"172.6775,-34.42656"`).
  - 3 are latitude-first for certain (second number above 90).
  - 279 fit either order. They include `"40.7128,-74.0060"` (New York, latitude first) and `"4.403013…, 50.843642…"` (Brussels, longitude first, 40 copies).
- So one type string on one schema is used with both orders. A per-generation table entry cannot fix this. Whichever order the engine picks, some records are placed wrongly and still flagged location-valid.
- The 0.1 type `decimalDegrees` looks consistent: 4 of 17 are latitude-first for certain and none is longitude-first for certain. That is thin evidence.
- This type is 322 of the 1,568 decodable records, and 97 of the 423 on Base mainnet.

### 3. The lookup table's examples miss most legacy type strings, including the largest mainnet group

Section 7.3 says an unrecognised location type is not location-valid and is not served. The design's examples of recognised legacy values are `DecimalDegrees<string>`, `EPSG:4326` and `gps`.

- **Measured:** 432 records (25% of all indexable records) use a type string that is neither one of the nine spec types, nor bare `geojson`, nor `DecimalDegrees<string>`, and whose location value parses cleanly. They are listed in the flags table.
- The largest are `GeoJSON` (286, capital letters) and `GeoJSON:Point` (40), both only on Base mainnet. Together they are 326 of the 423 decodable Base mainnet records.
- **Inferred:** if the table holds only what the design names, 77% of Base mainnet's decodable records are hidden from every query, though each is a valid GeoJSON point. The table has to be built from the measured list, and the design should say whether type matching is case-sensitive (`geojson`, `GeoJSON` and `geoJson` all occur).

### 4. 135 legacy attestations cannot be decoded, and the design has no record shape for them

- **Measured:** 135 attestations on `0xba4171c9…` have an empty `decodedDataJson` on EAS Scan: 133 on Base mainnet and 2 on Base Sepolia.
  - 55 have empty `data` (`0x`), 78 have 1 to 31 bytes of data, and the 2 on Base Sepolia have 384 bytes that do not decode against the schema.
  - They come from 76 distinct attesters. That is 24% of the legacy schema's Base mainnet attestations (133 of 556).
- Section 7.1 says a bad item returns an error entry. Section 8 says nothing is dropped and describes a record whose "canonical columns hold whatever decoded". Neither says what is stored when nothing decodes. The design should state it: all canonical fields null, both flags false, an issue such as `undecodable_data`.
- **Not checked:** whether the engine's own decoder would also fail on the 2 Base Sepolia rows. The 133 short ones cannot decode under any decoder.

### 5. "Compliant" is true for at most 33 records, and whether it is 33 or 0 is undecided

- **Measured:** 33 records have a 0.2 schema, `lp_version = "0.2.0"`, `srs = http://www.opengis.net/def/crs/OGC/1.3/CRS84`, type `geojson-point` and a valid point. All 33 hold the same test coordinates `[-122.4194,37.7749]`.
- **Inferred:** they are compliant only if `0.2.0` counts as "a valid version". The live spec is `0.2.0-rc.1`, which the library's own semver pattern (`^\d+\.\d+\.\d+$`) rejects, and the library README's example uses `0.1.0`. The design never lists the valid versions.
- Every other record is not compliant on any reading: 548 state `1.0.0`, 4 state `0.2`, 961 have no version field and 22 state the 0.1 `specVersion` as the integer 1 (see gap 6).
- So `compliant=true` returns between 0% and 1.9% of the index, and all of it is test data. This matches section 7.3's expectation, with a smaller number than "almost all".

### 6. Type strings and location values disagree in ways the rules do not cover

**Measured**, all on indexable schemas:

- A type that says one thing with a value that is another: `geojson-point` with the text `test-location-<n>` (5), `geojson-polygon` holding a FeatureCollection (1), `DecimalDegrees<string>` holding a GeoJSON Feature (1), `Point` holding `"40.7128,-74.0060"` (1).
- GeoJSON Features where a geometry is expected: `geojson-feature` (1), plus the two above.
- One offchain record on `0xde87be8a…` (Base Sepolia) has its fields shifted: `location_type` holds the GeoJSON point and `location` holds `1794952795591`.
- `location` is not a string in six indexable schemas: `bytes` (22 records, UTF-8 text of a coordinate pair, 2 of them a single number), `string[]` (53), `uint40[]` (24) and `int40[]` (1).
- `scaledCoordinates` appears only as an integer array such as `[28377200,81570700]` (25 records). The library's validator requires a map with named keys. The scale and the order are not in the record; a sibling schema's type string says "latitude, longitude tuple (scaled by 1,000,000)". `uint40[]` cannot hold a negative coordinate at all.

### 7. Event timestamps do not follow the generation

**Revised 2026-11-18 after the user's clarification:** every field beyond the four base fields is an optional [composable field](https://spec.decentralizedgeo.org/specification/composable-fields/). The spec defines those names so the framework can recognise them, and the index does not need to be strict about them. So nothing here bears on the compliant flag. What is left is a practical question for the `event_time` filter only: which field names fill it, and how a value is read.

The spec page defines `event_timestamp` as an integer in Unix seconds. Section 4 says the engine "must know each generation's timestamp unit".

- **Measured:** the legacy-shaped schema `0x509c17cf…` holds both 10-digit (1) and 13-digit (14) values. The 0.2 schema `0x7e142d0c…` holds 10-digit values (14) and zero (15). ProofMode's `0xde87be8a…` holds 13-digit values (513) and zero (1). The unit varies by attester, not by generation.
- The field's name also varies: `eventTimestamp` (including inside 0.2 schemas), `event_timestamp`, `timestamp` (as `uint256`, `uint64` and `string`) and `actionDate` (free text). The design does not say which of these map to canonical `event_timestamp`.

### 8. The indexable rule itself holds up

Details in table 1. Nothing got in that is plainly not location data. What is kept out is real location data without an `srs` field.

## Table 1: indexable

Rule (section 1.2): the schema string has fields named `srs`, `location`, and `location_type` or `locationType`, whatever their types. Applied by [indexable.mjs](rules-vs-data/indexable.mjs) with exact, case-sensitive names; a second pass ignoring case, `_` and `-` gave the same answer for every row. Per-row output: [indexable.tsv](../../../test/fixtures/real-data/indexable.tsv).

**Measured result:** 50 of 62 rows are indexable (33 of 45 distinct UIDs), holding 1,701 attestations by the crawl's counts. 12 rows (12 UIDs, 39 attestations, all Sepolia) are not.

**Against the crawl's classification:** identical. Every row the crawl tiered `compliant-*` (42) or `near-compliant` (8) is indexable, and every `missing-required` row (12) is not. The crawl's `near-compliant` tier is where the rule's "whatever their data types" clause does its work.

| Group | Distinct UIDs | Indexable | Attestations | Notes |
|---|---|---|---|---|
| Legacy names, all strings: `0xba4171c9`, `0x1ca39632`, `0x2df21f77`, `0x935eea8a`, `0x509c17cf` | 5 | yes | 996 | `0xba4171c9` is on 6 chains. Two have stray spaces in the string, which the parser must tolerate. |
| Legacy names, `location` not a string: `0x9efcbaa4`, `0xd928da08` (`bytes`); `0x5894dbce` (`uint40[]`); `0xe26f07e6` (`int40[]`); `0xe5ea0fa9`, `0xfce370fc` (`string[]`) | 6 | yes | 100 | Admitted only because types are ignored. The last two are a reef-restoration schema with 16 fields, where the location fields sit in the middle. |
| 0.1 names with `uint8 specVersion`: `0xedd6b005`, `0xe15c5223`, `0x9c5d0ada`, `0xca290b5e`, `0x99c882bb`, `0xcb0405c0` | 6 | yes | 22 | |
| 0.1 names with `unit8 specVersion` (a typo): `0xe1fc7653` | 1 | yes | 0 | **Surprise.** `unit8` is not a Solidity type, so no attestation on it can ever be encoded or decoded. It is indexable and will sit in the catalogue. |
| 0.2 names: `0xde87be8a`, `0x3902cc7b`, `0x7e142d0c`, `0xcc156a6e`, `0xe1ec9a50`, `0x7a48b7a4`, `0xe1708456`, `0x13db952d`, `0xc6d48224`, and six `…,string test_<number>` schemas | 15 | yes | 583 | The six `test_` schemas have no attestations. `0xc6d48224` is a vote (`voteId, isYesVote, comment`) that carries the location fields. |
| `location` and `locationType` but no `srs` | 12 | **no** | 39 | **Location schemas kept out.** All 39 attestations hold a coordinate pair, typed `decimalDegrees`, `coordinates` or "latitude, longitude tuple (scaled by 1,000,000)". `0x70c5eb2c` has 30 of them. Three use type names that cannot be decoded (`Proof[]`, `proofs[]`, `tuple[]`). |

**Surprises:**

- **Got in, not plainly location schemas:** none. The vote schema, a ticket schema (`0xe15c5223`: `eventId, ticketId`) and the reef schema are other things that carry the location fields on purpose, which is what the rule intends. The six empty `test_` schemas and the `unit8` schema are noise in `GET /v1/schema/list`.
- **Kept out:** the 12 no-`srs` schemas above. Beyond the crawl, Sepolia has 161 schemas whose string contains `location` (measured by one count query; see "What was fetched"), against 42 in the crawl's candidate list. I did not inspect the other 119; most are likely a lone `location` field.
- **Generation:** every indexable row matched exactly one generation by its field names. No schema mixed 0.1 and 0.2 names for the location fields. Several 0.2 schemas use legacy camelCase for other fields (`eventTimestamp`, `recipeType`).

## Table 2: flags

Counts are **measured** over the 1,703 fetched attestations on indexable schemas; the two verdict columns are **inferred** from sections 1.2 and 7.3. Grouped output: [tally.tsv](rules-vs-data/tally.tsv).

"Depends" means the design does not settle it; the reason is in the last column.

### By `srs` value (1,568 decodable records)

| `srs` | Count | Bars location-valid? | Bars compliant? | Notes |
|---|---|---|---|---|
| `EPSG:4326` | 914 | no | yes (`deprecated_srs`, section 7.3) | |
| `urn:ogc:def:crs:EPSG::4326` | 514 | no | **depends** | Section 4 calls it "a third spelling" but no section says whether it is compliant. All ProofMode records. |
| `http://www.opengis.net/def/crs/OGC/1.3/CRS84` | 67 | no | no | The only form I take to be compliant. It is not an EPSG code (gap 4). `values.out` shows it cut to `…/OGC/1.3/C`. |
| `gps` | 40 | no | yes | Legacy, never compliant anyway. Base mainnet only. |
| `EPSG:3857` | 19 | **should** (finding 1) | yes | Legacy. |
| `WGS84` | 14 | no | yes | Legacy. **Not in the design at all.** |

### By version value

| Version | Count | Compliant possible? | Notes |
|---|---|---|---|
| no version field (legacy) | 961 | no | Section 7.3: never compliant. |
| `lp_version = "1.0.0"` | 548 | no | 514 ProofMode, 24 on `0x3902cc7b`, 10 on `0xe1ec9a50`. Not only ProofMode writes it. |
| `lp_version = "0.2.0"` | 33 | **depends** | On whether `0.2.0` is a valid version (finding 5). |
| `specVersion = 1` (`uint8`) | 22 | **depends**, no on a literal reading | The 0.1 spec says a string matching `^\d+\.\d+$`; the stored value is the integer 1. |
| `lp_version = "0.2"` | 4 | no | Not semver. |

### By location type and what the value actually is

| Location type | Value is | Count | Location-valid | Compliant | Why |
|---|---|---|---|---|---|
| `geojson` | valid GeoJSON Point or Polygon | 634 | yes | no | Section 7.3 (`deprecated_location_type`). 501 ProofMode, 118 legacy, 15 on `0x509c17cf`. |
| `geojson-point` | valid Point | 105 | yes | 33 **depend**, 72 no | The 33 are finding 5. The rest state `1.0.0` or are legacy. |
| `geojson-polygon` | valid Polygon | 6 | yes | no | Legacy. |
| `address` | free text (`test-location-<n>`, `wait-for-att…`) | 18 | yes, no geometry | no | Any non-empty string passes. States `1.0.0`. |
| `DecimalDegrees<string>` | text pair `a,b` | 322 | **depends** | no | Named in the design, but the order is unknowable (finding 2). One is `0,0`. |
| `DecimalDegrees<string>` | `bytes` holding a text pair | 15 | **depends** | no | Also needs a rule for `bytes location`. |
| `DecimalDegrees<string>` | `bytes` holding one number; `","`; a GeoJSON Feature | 4 | no | no | Do not parse as a pair. |
| `scaledCoordinates` | integer array of 2 | 25 | **depends** | no | Spec type, wrong shape, no scale (finding 6). |
| `GeoJSON` | valid Point | 286 | **depends** | no | Not in the design. Base mainnet. |
| `GeoJSON:Point` | valid Point | 40 | **depends** | no | Not in the design (the crawl README mentions it). Base mainnet. |
| `geoJson` | valid Point | 5 | **depends** | no | 0.1 schemas. |
| `Point`, `Polygon`, `LineString` | matching valid geometry | 5 | **depends** | no | Not in the design. |
| `point`, `polygon` | matching valid geometry | 4 | **depends** | no | On the minimal 0.2 schema, with `lp_version = "0.2"`. |
| `geojson-feature` | Feature wrapping a Point | 1 | **depends** | no | Not in the design. |
| `Point` | text pair | 1 | **depends** | no | Type and value disagree. |
| `decimalDegrees` | text pair | 17 | **depends** | no (`specVersion` type) | 0.1 schemas. Not in the design. |
| `DecimalDegrees` | `bytes` holding a text pair | 5 | **depends** | no | Not in the design. |
| `coordinate-decimal+lat-lon` | text pair | 15 | **depends** | no | Not a spec type (the spec's is `+lon-lat`). All 15 also say `EPSG:3857`. |
| `coordinate-decimal/lon-lat` | `string[]` of 2 numbers | 53 | **depends** | no | Slash, not plus. Reef schema. 38 are longitude-first for certain, none latitude-first. |
| `geojson-point` | text `test-location-<n>` | 5 | no | no | Value does not parse for its type. |
| `geojson-polygon` | FeatureCollection | 1 | no | no | Not a Polygon geometry. |
| (a GeoJSON string) | a number | 1 | no | no | Shifted fields. |
| (none) | undecodable data | 135 | **undefined** | no | Finding 4. |

### Totals

| Outcome under the design as written | Records | Share of 1,703 |
|---|---|---|
| Location-valid for certain (spec type or bare `geojson`, value parses) | 763 | 45% |
| Type named by the design, reading undefined (`DecimalDegrees<string>` pairs, `scaledCoordinates` arrays) | 362 | 21% |
| Type the design does not name, value parses cleanly | 432 | 25% |
| Not location-valid on any reading | 11 | 0.6% |
| Undecodable | 135 | 8% |
| Compliant | 0 or 33 | 0% or 1.9% |

Other measured facts:

- 26 of the 1,703 are offchain rows held by EAS Scan. None is revoked.
- 582 are on mainnets (Base 556, of which 133 are undecodable; Optimism 13; Arbitrum 8; Celo 3; Ethereum 2). The rest are testnet.
- The data is mostly test data: the 1,568 decodable records hold 596 distinct location values, and three values account for 444 of them.

## Table 3: geometry

**Inferred** from the values measured above. "Design covers" refers to the v1 derivation list and the SRS rule in section 7.3.

### By location type

| Location type | Can a geometry be derived? | What the engine needs to know | Design covers? |
|---|---|---|---|
| `geojson-point`, `geojson-polygon` | Yes | Parse the GeoJSON; check the geometry `type` matches the suffix. | Yes |
| `geojson` | Yes | Take the geometry from the GeoJSON `type`. | Yes |
| `GeoJSON`, `geoJson` | Yes | That type matching ignores case, or an alias per spelling. | **No** |
| `GeoJSON:Point` | Yes | An alias; whether the suffix after `:` must match the geometry. | **No** |
| `Point`, `Polygon`, `LineString`, `point`, `polygon` | Yes, when the value is GeoJSON | That a bare geometry name means GeoJSON. One `Point` record holds a text pair instead. | **No** |
| `geojson-feature`, and Features or FeatureCollections under other types | Yes, by unwrapping | Whether to unwrap a Feature, and what to do with a FeatureCollection of several features. | **No** |
| `DecimalDegrees<string>` | **Not reliably** | The axis order, which the data shows is not fixed; the separator (`,` with or without a space). | Named, but not derivable as described |
| `DecimalDegrees` | Not reliably | As above, plus that `bytes` is UTF-8 text. | **No** |
| `decimalDegrees` (0.1) | Probably (latitude first) | The 0.1 spec's order; 4 of 17 confirm it and none contradicts. | **No** |
| `coordinate-decimal+lat-lon` | Yes (latitude first, by name) | An alias with swapped order; text `a,b`, not a JSON array. | **No** (only `+lon-lat` is listed) |
| `coordinate-decimal/lon-lat` | Yes (longitude first, by name) | An alias for the slash spelling; that the value is a `string[]` of numeric strings. | **No** |
| `scaledCoordinates` as an integer array | Only by assumption | Scale factor (1,000,000 fits) and order (latitude first fits the one `int40[]` record, `[40712800,-74006000]`). Neither is in the record. | Listed, but for the spec's map shape |
| `address` | No | Nothing; `geometry: null`. | Yes |
| `wkt`, `h3`, `geohash`, `geojson-line`, `coordinate-decimal+lon-lat` | Not seen in the data | | Listed, untested here |

### By `srs` value

| `srs` | Resolves to | Can it be used? | Design covers? |
|---|---|---|---|
| `EPSG:4326` | EPSG:4326 | Yes. With GeoJSON the order is longitude first; with text pairs the `srs` does not settle the order. | Yes |
| `urn:ogc:def:crs:EPSG::4326` | EPSG:4326 | Yes. The engine must ignore the URN's formal latitude-first order for GeoJSON, as section 4 says. All 514 are GeoJSON. | Yes (section 4) |
| `http://www.opengis.net/def/crs/OGC/1.3/CRS84` | OGC:CRS84, which has no EPSG code | Yes, as SRID 4326 in PostGIS (same datum, longitude first). The engine needs that mapping stated. | **No**: section 7.3 says `srs` resolves "to an EPSG code" |
| `gps` | EPSG:4326 by convention | Yes. All 40 are GeoJSON points in degrees. | Named as an example |
| `WGS84` | EPSG:4326 by convention | Yes. All 14 are GeoJSON points in degrees (10 of them `[0,0]`). | **No** |
| `EPSG:3857` | EPSG:3857 | **No.** All 19 hold degrees. Transforming them is wrong (finding 1). | Covered, wrongly |

## Gaps in the design's rules

1. **No rule for an `srs` that contradicts the coordinates.** `EPSG:3857` over degree values (19 of 19). Section 7.3's worked example fails on every real record.
2. **The legacy lookup table is not specified, and its three examples cover a minority of legacy type strings.** 20 distinct type strings exist (one is a misplaced location value). Whether matching is case-sensitive is not said. "It is not a whitelist" (section 7.3) conflicts with "an unrecognised location type is not location-valid": for serving purposes the table is the whitelist.
3. **No rule for a type whose axis order is ambiguous in practice** (`DecimalDegrees<string>`). Options the user would need to choose between: pick an order and accept wrong placements; derive geometry only when the range proves the order; or location-valid with `geometry: null`.
4. **`srs` resolution assumes an EPSG code.** CRS84, the form the spec recommends, has none. `WGS84` is unlisted. Whether `urn:ogc:def:crs:EPSG::4326` is compliant is not stated.
5. **No stored shape for an attestation whose data does not decode** (135 records, 8%).
6. **The set of valid `lp_version` values is not listed**, and the rule for the 0.1 `specVersion` stored as `uint8 1` is not given. This decides whether any record at all is compliant.
7. **"Whatever their data types" admits schemas the engine cannot read as written.** `bytes`, `string[]`, `uint40[]` and `int40[]` locations need per-type reading rules; `unit8` can never decode. The design does not say what `canonical.location` holds for a non-string location, or whether a non-string location can be location-valid.
8. **No rule for a value that is valid for a different type than the one stated** (a Feature under `DecimalDegrees<string>`, a text pair under `Point`), or for GeoJSON Features and FeatureCollections generally. Is the type string or the value the authority?
9. **`scaledCoordinates` in the wild is not the spec's shape.** No scale or order travels with the record.
10. **Canonical `event_timestamp`: no name mapping and no unit rule that fits the data.** Units vary within one schema; zero is common; some schemas use `timestamp` or a free-text `actionDate`. Per the user (2026-11-18), composable fields are optional and not judged strictly, so this does not affect compliance. It matters only for what the `event_time` filter can find: the spec says seconds, and 527 records (513 of them ProofMode) hold milliseconds. The same leniency means legacy `recipeType` / `mediaType` and 0.2 `recipe_type` / `media_type` stay in `extras` under their own names, so a filter on one spelling will not match the other.

    **The rule (decided by the user, 2026-11-18; now in design section 7.3):**
    - The derived column and API filter keep the name `event_time`, with data type `timestamptz`. It holds the event time normalised to whole seconds, the unit the spec defines.
    - The value as submitted is kept untouched under the spec's name, `event_timestamp`. Section 8 lists only `event_time`, so this needs its own column.
    - The unit is inferred per value from its size, not per generation: below 10^11 is seconds, below 10^14 milliseconds, below 10^17 microseconds, anything larger nanoseconds. Only 10-digit and 13-digit values (and zero) occur on indexable schemas today.
    - Zero means unset: `event_time` is null (20 records on indexable schemas, by `tally-summary.txt`; this line first said 34).
    - An implausible result (before a floor such as the year 2000, or well after the attestation's own `time`) leaves `event_time` null.
    - An informational issue records how the value was read, for example `event_timestamp_read_as_milliseconds`. It affects neither flag.
    - `event_time` is filled from an integer field named `event_timestamp`, `eventTimestamp` or bare `timestamp` (the last decided by the user; two indexable schemas, 11 records, all 10-digit). Free-text fields such as `actionDate`, and a `timestamp` typed `string`, stay in `extras`.
    - `event_time` is UTC. A Unix timestamp is a count from 1970-01-01T00:00:00Z, so an integer value is an absolute instant with no time zone to detect. `timestamptz` stores that instant in UTC; the API returns it in RFC 3339 with a `Z` suffix, and the database session time zone is set to UTC so nothing is shifted on output. An attester who encoded local wall-clock time as if it were UTC cannot be detected from the value.
    - **This has happened (measured).** ProofMode Android wrote its "Proof Generated" string in local time with a literal `Z` until commit `57262e5d` (2026-10-02), and the Location Protocol plugin parses that string as UTC. Of the 513 ProofMode records with a 13-digit `event_timestamp`, 449 were attested before 2026-10-02: none has an event time within 15 minutes of its attestation `time`, and 359 are about 4 hours earlier (the US Eastern summer offset). Of the 64 attested on or after that date, 51 are within 15 minutes. The index stores these as submitted and does not correct them, since the device's offset is not in the record; `event_time` on older ProofMode records is therefore wrong by the device's UTC offset. Every row with its gap is in [proofmode-time-gap.tsv](rules-vs-data/proofmode-time-gap.tsv). That the 4-hour gap is the Eastern offset is inferred; the records do not say where the phone was.
    - **Where ProofMode's values come from (read from the user's local checkout of proofmode-android, branch `dev-working`, commit `d6b60d69`; not compared with GitLab `main`).** The Kotlin helper sends a legacy-shaped payload (`srs = "WGS84"`, `locationType = "geojson"`, `eventTimestamp` in milliseconds, no version). The Flutter bridge, `flutter-location-protocol/lib/src/attestation_handler.dart`, then hard-codes `lpVersion: '1.0.0'` (lines 185 and 560), turns any `srs` without a `:` into `urn:ogc:def:crs:EPSG::4326` (`_normalizeSrs`, line 650), passes the timestamp through unchanged, and JSON-encodes the recipe and media arrays into single strings. This matches all 514 fetched ProofMode records. The `1.0.0`, SRS and unit fixes all belong in that repo, not in the index.
11. **`address` accepts any non-empty string**, so `test-location-1773677707636` is location-valid. This follows the library; noting it because 18 of the 67 CRS84 records are this.
12. **`location` + `locationType` schemas without `srs` are excluded** (12 schemas, 39 attestations, all holding coordinates). This is the rule working as agreed; it is listed so the exclusion is a known choice.
13. **Empty and junk schemas are indexable and will appear in the schema catalogue** (six `test_` schemas, one `unit8` schema, several with zero attestations). The design has no way to tell them from schemas in use other than `attestation_count`.

## What was fetched

All requests were read-only GraphQL queries to EAS Scan's public endpoints on 2026-11-18. Nothing was written anywhere but this directory.

1. **Attestations** ([fetch.mjs](rules-vs-data/fetch.mjs), log in [fetch.log](rules-vs-data/fetch.log)): every attestation on each of the 39 schema-chain pairs in `classified.tsv` with a non-zero count, 30 rows per page, 87 pages, 1,742 rows. Fields: `id`, `decodedDataJson`, `isOffchain`, `revoked`, `time`. Hosts: `arbitrum`, `base-sepolia`, `base`, `celo`, `optimism-sepolia`, `optimism`, `sepolia` (all `.easscan.org`) and `easscan.org`. Fetched counts equal the crawl's except Base Sepolia `0xde87be8a…` (38 now, 36 then). The location-field values are saved in [samples.ndjson](../../../test/fixtures/real-data/samples.ndjson); other fields were dropped.
2. **Undecodable rows** ([undecoded.mjs](rules-vs-data/undecoded.mjs), output in [undecoded.out](rules-vs-data/undecoded.out)): the raw `data` and attester of the 135 rows with an empty `decodedDataJson`, 30 ids per request, 6 requests, plus one single-attestation lookup.
3. **Schema counts** ([kept-out-counts.txt](rules-vs-data/kept-out-counts.txt)): 15 `aggregateSchema` count queries (schema string contains `location`, `latitude`, `geohash`, `coordinates`, `h3`) on the Sepolia, Base and Optimism hosts. Counts only; no schema strings were read.

## Limits of this check

- Values come from EAS Scan's `decodedDataJson`, not from decoding `data` as the engine will (section 7.2). For the 1,607 rows EAS Scan decoded I assumed its decoding is right.
- "Valid" here means: parses as the stated kind of value, coordinates inside ±180/±90, polygon rings closed. I did not test self-intersection or winding order, which PostGIS or the library may judge differently.
- I did not read the 0.1.0 spec text. Statements about what 0.1 allows come from the research report's summary of it.
- Whether `http://www.opengis.net/def/crs/OGC/1.3/CRS84` is the compliant `srs` form is taken from the library's README example, not from the spec page.
- Schemas with zero attestations (23 rows) were judged on their strings only.
- The ProofMode statements come from a local checkout on a working branch. I did not trace which app build made each attestation.
