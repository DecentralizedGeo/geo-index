# Compliance rule table (draft for the spec author)

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Status:** the spec author answered every decision in section 4 on 2026-11-18. All but one were answered as recommended: D21 is answered only for now, because the spec will change, and accepting `https` under D4 remains Claude's call. So the rules in sections 1 to 3 that carry a D number now stand. **Revised 2026-11-19:** the user superseded D1, reversed D3 to (b) and answered D3a ([ADR 0009](../../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)); the answers below are marked. The same day the user accepted V0 to V8, the rules for records claiming 0.1 (section 4, "Spec 0.1"), and the two-pass check of design section 7.3. Later the same day the user loosened several rules for 0.1 and 0.2.0 and stopped using the JSON Schema for both (design section 17); the affected answers are marked. Two will be revisited when the spec changes (D11, D21). The rules without a D number, and those marked **(inferred)**, have not been reviewed line by line.
**Scope:** the rules behind the `compliant` flag on a record ([design](../../design/2026-11-17-location-index-api-design.md) sections 1.2 and 7.3). It does not plan the engine.

How to read it:

- Every rule cites a source key from the list below, with the page and section.
- **(inferred)** marks a rule I derived that no source states outright.
- **D1 … D23** (and D3a) point at the decision list in section 4. Every D-numbered decision is now answered: a rule that carries a D number is the user's answer, and the dated notes under each answer show what changed later.
- "Compliant" and "location-valid" are used as in [GLOSSARY.md](../../../GLOSSARY.md). A record that is not location-valid is never compliant (design 7.3), so the per-type value rules in section 2 feed both flags (the design now says so in section 7.3).

## Sources

| Key | What | Where | Read |
|---|---|---|---|
| **S02** | Spec 0.2: tag `v0.2.0-rc.1`, commit `568add2` (2026-02-13). `main` (`84653d1`) has the identical tree. | Live site <https://spec.decentralizedgeo.org/> and <https://github.com/DecentralizedGeo/location-protocol-spec/tree/v0.2.0-rc.1> | Cloned and read in full 2026-11-18. Live site spot-checked the same day on five pages for marker strings (`uint8 lp_version`, the `0xedd6b005…` UID, the URI rule, the nine types); not diffed line by line. |
| **S02-schema** | The 0.2 JSON Schema, `json-schema/schema.json` at the same commit. It is included into the Schemas page. | <https://spec.decentralizedgeo.org/specification/schemas/> | Read in full. |
| **S01** | Spec 0.1: tag `0.1.0`, commit `ba8539f` (2025-09-09). | <https://github.com/DecentralizedGeo/location-protocol-spec/tree/0.1.0>. The live site no longer serves it. | Base-field pages, location types, schemas, EAS appendix and `docs/location-protocol-spec.md` read; other pages searched for the base fields only. |
| **BR** | Unmerged spec branch `feature/srs-urn-documentation`, commit `07b787c` (2026-05-14). Not published. | Same repository | Diff against `main` read for the data model and schema. |
| **DART** | `location_protocol` 0.1.0, commit `1549d7d`. | `/home/danny/Projects/location-protocol-dart` (`lib/src/lp/`, `lib/src/schema/`, `test/lp/`) | Validators and schema definition read in full. |
| **CRAWL** | Values seen in real attestations, from the research crawl. Secondary; not re-run by me. | [values.out](../research/eas-crawl/values.out) | Read. |

Two facts about the sources shape everything below:

1. **No spec page states its own version number.** "0.1.0" and "0.2.0-rc.1" exist only as git tags (plus `version = "0.2.0"` in the spec repository's `pyproject.toml`). Every payload example in S02 writes `"lp_version": "1.0.0"`.
2. **`location-protocol-dart/doc/spec/` holds no copy of the spec.** It contains the library's own plans and implementation notes. The library's rules are in its code, cited as DART.

---

## 1. Base fields, per spec version

### 1.1 Spec 0.2 (claimed version `0.2` or `0.2.0`)

A record is judged by this table when it claims `0.2` or `0.2.0`, whatever its schema's generation. A record whose version the rule set does not list is judged by no table: pass 1 stops at `unknown_lp_version`, or at `missing_base_field` when there is no version field (design 7.3).

| Field | Required | EAS data type | Accepted value | Sources |
|---|---|---|---|---|
| `lp_version` | Required. S02 Data model, "Field Definitions and Constraints"; S02-schema `required`. | `string`. S02 Data model says Type `string`; DART `SchemaDefinition.lpFields`; user decision. **Contradicted** by S02 EAS appendix "Schema Registration", which gives `uint8 lp_version`. | Matches `^\d+\.\d+\.\d+$` (S02 Data model; S02-schema `definitions.lp_version`; DART `LPVersion.semverPattern`) **and** is a version the rule set lists (section 3; ADR 0009). Loosened on 2026-11-19: `major.minor` is accepted too. | as cited |
| `srs` | Required. Same sections. | `string`. S02 EAS appendix base schema; DART `lpFields`. | "MUST be a valid HTTP URI or URN" (S02 Data model, `srs` constraints). "SHOULD use the OGC URI format `http://www.opengis.net/def/crs/{authority}/{version}/{code}`" (same). Shorthand codes are deprecated (S02 Data model note; S02 SRS appendix "Deprecation of Legacy Shorthand Codes", which says URI or URN is **required**). As a testable rule **(inferred, D4)**: the value parses as a URI whose scheme is `http`, `https` or `urn`. Loosened on 2026-11-19: shorthand that resolves on the supported SRS list is also compliant for now; other shorthand gets `deprecated_srs`, and a non-identifier such as `gps` gets `srs_not_an_identifier` (D6). | as cited |
| `location_type` | Required. Same sections. | `string`. S02 EAS appendix base schema; DART `lpFields`. | Exactly one of the fourteen compliant identifiers: the spec's nine, plus bare `geojson`, `point`, `line`, `polygon` and `coordinate-decimal+lat-lon` (D10; V4; 2026-11-19). Bare `coordinate-decimal` is not compliant. S02 Data model: "MUST correspond to an identifier in the official Location Type Registry"; S02-schema `definitions.location_type.enum`; DART `LocationValidator.knownLocationTypes`. Exact, case-sensitive match **(inferred from the enum; D23)**. | as cited |
| `location` | Required. Same sections. | `string` in S02's EAS appendix base schema and DART `lpFields` ("all typed as `string` since the LP payload is serialized before ABI encoding"). The rule, since 2026-11-19: any EAS type except `bool` and `address` (D11). Neither can hold a location value, so a `location` of either type is not location-valid (`invalid_location`). | The value for its `location_type`, section 2.1. S02 Data model: "MUST be valid according to the format specified by `location_type`". For array and object types held in an EAS string, the string holds JSON text (DART `LocationSerializer`; the spec is silent; decided by the user, D12). | as cited |

Rules on the schema itself:

| Rule | Sources |
|---|---|
| The four field names are exactly `lp_version`, `srs`, `location_type`, `location`. A schema that mixes generations (for example `lp_version` with `locationType`) is not a 0.2 schema. | S02 Schemas, "Naming Conventions": core fields "MUST use `snake_case`". |
| Field order does not matter and extra fields are allowed. | **(inferred, D13.)** S02 EAS appendix lists `srs` first and `lp_version` last; DART puts `lp_version` first. S02 EAS appendix: a schema "can be extended with composable fields". |
| Composable fields (`event_timestamp`, `media_data`, …) do not decide `compliant`. | **(inferred, D14.)** The user's definition names "the minimal schema fields" (design 1.2). |
| No leading or trailing whitespace in string values; nothing is trimmed before comparison. | S02 Encoding, "String and Number Purity". Applying it to compliance is **(inferred)**. |

### 1.2 Spec 0.1 (claimed version `0.1` or `0.1.0`)

Spec 0.1 contradicts itself on three of the four fields, so this table lists each reading. A record claiming 0.1 is judged by the readings V1 to V8 pick (section 4, "Spec 0.1").

| Field | Required | EAS data type | Accepted value | Sources |
|---|---|---|---|---|
| `specVersion` | Required. S01 Data model, "Field Definitions and Constraints". | `uint8`: S01 EAS appendix "Schema Registration" (`string srs, string locationType, string location, uint8 specVersion`) and S01 `docs/location-protocol-spec.md` "Base fields". **Contradicted** by S01 Data model, Type `string`. Two examples in `location-protocol-spec.md` use `uint40 specVersion`. | Three readings: (a) string `major.minor`, `^\d+\.\d+$`, example `"1.0"` (S01 Data model); (b) string `^\d+\.\d+\.\d+$`, example `"1.0.0"` (S01 Schemas, JSON Schema); (c) the integer `1` (S01 Location types examples; S01 EAS appendix payload). Onchain, reading (c): 13 records with `1` (CRAWL, Sepolia `0xcb0405c0…`). Rule in force: a `string`, `0.1` or `0.1.0` (V1). | as cited |
| `srs` | Required. S01 Data model. | `string`. S01 EAS appendix. | "SHOULD be a standardized identifier", `authority:code` recommended, example `EPSG:4326` (S01 Data model). JSON Schema pattern `^EPSG:\d+$` (S01 Schemas). For GeoJSON it "MUST be `EPSG:4326`" (S01 GeoJSON alignment). `location-protocol-spec.md` footnote 1 also allows an OGC URN or "a well-known identifier". Rule in force: an `authority:code` shorthand, an HTTP or HTTPS URI, or a URN; the GeoJSON `EPSG:4326` MUST is not enforced (V3). | as cited |
| `locationType` | Required. S01 Data model. | `string`. S01 EAS appendix. | Registry: `coordinate-decimal` (with `+lon-lat` or `+lat-lon`), `geojson` / `geojson-point`, `h3`, `geohash`, `wkt`, `address`, `scaledCoordinates` (S01 Location types, "Location Type Registry"). **Contradicted** by the S01 Schemas JSON Schema enum `coordinate-decimal.lon-lat`, `geojson.point`, `h3.index`, which matches none of the registry names. `location-protocol-spec.md` lists more (`dms`, `geoJson`, `placeNames`, `w3w`, `mgrs`, `utm`, `spcs`). | as cited |
| `location` | Required. S01 Data model. | `string` (S01 EAS appendix). `location-protocol-spec.md` "Base fields" also allows `int40[2]`, `int40[2][]`, `int40[2][][]`, and one example uses `uint40[2][]`. | "MUST be valid according to the format specified by `locationType`" (S01 Data model). Per type, section 2.2. | as cited |

### 1.3 Legacy Astral (generation `legacy`)

> **Superseded in part (2026-11-20).** Since [ADR 0010](../../adr/0010-both-passes-run-every-check-location-pass-first.md), pass 1 no longer stops at `missing_base_field` or `unknown_lp_version`: every check runs, and a record with no listed version is checked against every listed version (design 7.3). Where this review says pass 1 "stops", read it as of 2026-11-18.

No version field. Never compliant (user decision; design 7.3). No rule table is needed: pass 1 stops at `missing_base_field`, and a legacy record is location-valid whenever its location parses.

---

## 2. Location types

### 2.1 Spec 0.2: the nine types, and five the user added

"Spec value" is what S02 requires. "Dart" is what DART `LocationValidator` enforces, shown only where it differs. Under "`srs` pairing", S02 gives one general rule and almost nothing per type: the protocol "defaults to the `longitude, latitude` order for all coordinate data" and a different order "must be explicitly declared in the CRS definition" (S02 SRS appendix, "Coordinate Order").

| `location_type` | Spec value | Where Dart differs | `srs` pairing |
|---|---|---|---|
| `coordinate-decimal+lon-lat` | JSON array of exactly two numbers, `[lon, lat]`. S02-schema `locationCoordinateDecimal`; S02 Location types example. | Also requires lon in [-180, 180] and lat in [-90, 90] (`_validateCoordinateList`). D16. | Spec example uses CRS84. Any compliant `srs` **(inferred, D8)**; the type name fixes the order as lon, lat. DART's own test pairs it with `…/EPSG/0/4326`. |
| `geojson-point` | JSON object with `type` = `Point`, conforming to RFC 7946. S02-schema `oneOf` branch; S02 Location types note ("must conform to the GeoJSON specification defined in RFC 7946"). | Parses the whole geometry with `geobase` (`Point.parse`), so bad coordinates fail. S02-schema checks only `type`. D15. | "SHOULD be `http://www.opengis.net/def/crs/OGC/1.3/CRS84`" (S02 GeoJSON alignment, "Standards Mapping"). Coordinates are always lon, lat (S02 GeoJSON alignment, "Coordinate Order"). Another `srs` is not forbidden: D8. |
| `geojson-line` | Same, `type` = `LineString`, two or more positions. S02-schema; S02 Location types registry. | Same as above (`LineString.parse`). | Same as `geojson-point`. |
| `geojson-polygon` | Same, `type` = `Polygon`. First and last positions of a ring "MUST contain identical values". S02 Location types registry. | Same as above (`Polygon.parse`). | Same as `geojson-point`. |
| `h3` | String matching `^[89ab][0-9a-f]{14}$`. S02-schema `locationH3`. | Same pattern. Neither checks that the index is a real H3 cell. D22. | Spec is silent. `srs` is still required. Any compliant `srs`, not checked against the type **(inferred, D9)**. |
| `geohash` | String matching `^[0123456789bcdefghjkmnpqrstuvwxyz]+$`: one or more characters, no upper limit. S02-schema `locationGeohash`. | Caps the length at 12 (`^[0-9b-hjkmnp-z]{1,12}$`). D17. | As `h3` (D9). |
| `wkt` | Any string. S02-schema `locationWKT`. Registry text: "a Well-Known Text (WKT) representation of a geometric object". | Non-empty, and must parse as a WKT `Point`, `LineString` or `Polygon` (`_validateWkt`). D18. | Spec is silent. Any compliant `srs`; coordinates are in that SRS **(inferred)**. |
| `address` | Any string. S02-schema `locationAddress`. | Non-empty after trimming (`_validateAddress`). D19. | As `h3` (D9). |
| `scaledCoordinates` | JSON object with integer `x`, `y`, `scale`; `scale` > 0. S02-schema `locationScaledCoordinates`. | Accepts any number for all three and does not require `scale` > 0 (`_validateScaledCoordinatesMap`). D20. | Spec is silent, including on what `x`, `y` and `scale` mean. D21. |
| `coordinate-decimal+lat-lon` | Not in the spec. Compliant by the user's decision of 2026-11-18 (D10): a JSON array of exactly two numbers, `[lat, lon]`. | Not a known type in Dart. The index range-checks it like its sibling, latitude first. | Any compliant `srs`; the type name fixes the order as lat, lon. |
| `geojson`, `point`, `line`, `polygon` | Not in the spec's registry. Compliant by the user's decision of 2026-11-19: GeoJSON as JSON text in a string field. Bare `geojson` admits a Point, LineString or Polygon; `point`, `line` and `polygon` must hold that kind. | Not known types in Dart. | Any compliant `srs`. |

Not in the 0.2 registry, so not compliant: `coordinate-decimal` without the modifier, and any custom or `community.*` type (D10). Bare `geojson` was listed here until the user made it compliant on 2026-11-19, together with `point`, `line` and `polygon`, which hold GeoJSON of that kind.

Added after the third adversarial review (user decisions, 2026-11-18; design section 7.3): GeoJSON and `wkt` coordinates are range-checked to ±180 and ±90 whenever the `srs` is degree-based or cannot be resolved (now: unreadable), and a value that fails is not location-valid. A `wkt` value under an `srs` that cannot be resolved (now: unreadable), or under `gps` or `WGS84`, is read latitude first.

### 2.2 Spec 0.1

D3 was answered this way on 2026-11-19, so this table applies. V4 to V7 pick its readings.

| `locationType` | Value | `srs` pairing | Sources |
|---|---|---|---|
| `coordinate-decimal` (not compliant, V5), `coordinate-decimal+lon-lat`, `coordinate-decimal+lat-lon` | The prose example is a string, `"-103.771556, 44.967243"`. The JSON Schema says an array of two numbers. Default order without a modifier is "latitude, longitude" in the registry table but "longitude then latitude" in `location-protocol-spec.md` footnote 2. | Examples use `EPSG:4326`. | S01 Location types (registry and example); S01 Schemas `locationCoordinateDecimal`; S01 `location-protocol-spec.md`. |
| `geojson`, `geojson-point` | GeoJSON object; "the current specification shows usage for `Point` geometries". The JSON Schema allows `Point` only. Compliant for a Point, LineString or Polygon since 2026-11-19 (V6). | "MUST be `EPSG:4326`", coordinates lon, lat. Not enforced: any compliant 0.1 `srs` is accepted (V3). | S01 Location types; S01 Schemas `locationGeoJSON`; S01 GeoJSON alignment. |
| `geojson-line`, `geojson-polygon`, `point`, `line`, `polygon` | Not in the 0.1 pages. Compliant under 0.1 by the user's decision of 2026-11-19: GeoJSON of the kind named, as JSON text in a string field. | As `geojson`. | Design section 17. |
| `h3` | String `^[89ab][0-9a-f]{14}$`. | Silent. | S01 Schemas `locationH3`. |
| `geohash`, `wkt`, `address`, `scaledCoordinates` | Named in the registry with a one-line description. No value rule anywhere in the spec pages. `location-protocol-spec.md` gives `int40[2]` arrays for `scaledCoordinates`. | Silent. | S01 Location types registry; S01 `location-protocol-spec.md` "Supported location types". |

---

## 3. Accepted `lp_version` strings

What the sources say:

- The sources say the value must match `^\d+\.\d+\.\d+$` (S02 Data model; S02-schema; DART `LPVersion.semverPattern`). Loosened on 2026-11-19: the rule set lists `0.1`, `0.1.0`, `0.2` and `0.2.0` (V1). `1.0.0`, `0.2.0-rc.1`, `v0.2.0` and `1` are not listed.
- No spec page says which string a 0.2 payload should carry. All S02 examples write `"1.0.0"`.
- DART sets `LPVersion.current = '0.2.0'` but accepts any string matching the pattern.
- Onchain (CRAWL): `1.0.0` on 532 sampled records, `0.2.0` on 23 (Sepolia `0x7e142d0c…`).
- The design records that `1.0.0` is not a version the rule set lists and is not compliant, with `unknown_lp_version` (design 4 and 7.3).

**Proposed accepted set (D1): exactly `"0.2.0"`.** Its rules are the S02 text (D2). Spec 0.1 never used the field name `lp_version`, so `"0.1.0"` is not in the set. **Superseded on 2026-11-19:** each record is judged against the version it claims, for any version the rule set lists; 0.1 records are judged by the 0.1 spec through their `specVersion` ([ADR 0009](../../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). **Listed today:** `"0.2.0"`, `"0.2"`, `"0.1"` and `"0.1.0"` (V1, loosened on 2026-11-19).

---

## 4. Decision list

Each item is a yes-or-no or pick-one question. "Rec." is my recommended answer. Each is followed by the user's answer.

### Versions

**D1. Is `"0.2.0"` the only `lp_version` string a compliant record may carry today?** No spec page names its own version; the tag is `v0.2.0-rc.1`; DART uses `0.2.0`; the spec's examples use `1.0.0`. **Rec.: yes.** `1.0.0` stays not compliant even though the spec's own examples show it.

> **Answered:** yes. `"0.2.0"` is the only compliant `lp_version`. Decided by the user on 2026-11-18 (design section 17, O7). The user will update ProofMode, which writes `1.0.0`, to be spec compliant.
>
> **Superseded on 2026-11-19:** a record is judged against the version it claims, for any version the rule set lists (0.1 and 0.2.0 today, 0.3.0 when released). `1.0.0` is still not compliant: it is not a listed version, and carries `unknown_lp_version` ([ADR 0009](../../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)).

**D2. Does `"0.2.0"` mean the text tagged `v0.2.0-rc.1` (the live site today)?** There is no final 0.2.0 tag. **Rec.: yes**, and the rule set carries the commit hash so a later 0.2.0 final can replace it.

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7).
>
> **Revised 2026-11-19:** instead of a commit hash, the rule set pairs each version it lists with the URL of the spec's JSON Schema at that version's tag; for `0.2.0`, `json-schema/schema.json` at `v0.2.0-rc.1`. Dropped later the same day: no JSON Schema is used for 0.1 or 0.2.0, and the rules are hand-written in the rule set (V2).

**D3. How are spec 0.1 records (schemas with `specVersion`) judged? Pick one.**
- (a) Never compliant, like legacy.
- (b) Judged by the 0.1 text in sections 1.2 and 2.2, where `EPSG:4326` and bare `geojson` are the recommended values.
- (c) Judged by 0.1 field names and types but 0.2 value rules.

**Rec.: (a).** Spec 0.1 gives three formats for `specVersion`, two types for it, and a JSON Schema enum that matches none of its own type names, so there is no single 0.1 rule set to conform to. About 22 such attestations exist, all on Sepolia (research Finding 1). This changes design 7.3, which currently reads "a 0.1 record is judged by the 0.1 spec".

> **Answered:** (a), never compliant. Decided by the user on 2026-11-18 (design section 17, O7). The design has been changed to match.
>
> **Reversed on 2026-11-19:** (b). 0.1 records are judged by the 0.1 spec ([ADR 0009](../../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md)). Where the 0.1 spec contradicts itself the rule set picks one reading, starting with D3a.

**D3a. Only if D3 is (b) or (c): which `specVersion` form is compliant? Pick one:** `uint8` with value `1` (EAS appendix and examples; what is onchain), or `string` matching `major.minor` (data model). **Rec.: `uint8` value `1`**, since the EAS appendix is the part that governs EAS records.

> **Answered:** does not apply, since D3 is (a).
>
> **Answered on 2026-11-19, after D3 was reversed:** the `string` form. The user accepted the 0.1 spec as written: a `specVersion` field typed `uint8` is not compliant, since the version field must be a `string` (D11). Every 0.1 attestation found onchain has a `uint8` version (six of the seven 0.1 schemas type it `uint8`; the seventh types it `unit8` and has no attestations), so no 0.1 record is compliant today. Each carries `unknown_lp_version`, since the value 1 is not a string the rule set lists (V8).

### `srs`

**D4. Is the testable `srs` rule "parses as a URI with scheme `http`, `https` or `urn`", checked on form only?** S02 says "valid HTTP URI or URN" in prose and `format: uri` in the JSON Schema. `EPSG:4326` passes `format: uri` (scheme `EPSG`) and passes DART's check (`Uri.tryParse(...).hasScheme`), so both let through the form the spec deprecates. **Rec.: yes**, with a scheme allow-list. Including `https` is my inference; the spec's examples are all `http`.

> **Answered:** yes. The rule is "an HTTP URI or a URN". Decided by the user on 2026-11-18 (design section 17, O7). The user will update the spec through [pull request 13](https://github.com/DecentralizedGeo/location-protocol-spec/pull/13), which states that both forms are accepted and that shorthand codes are deprecated. The pull request keeps `format: uri` in the JSON Schema, which `EPSG:4326` passes, so the index's check is stricter than the JSON Schema. Accepting `https` remains Claude's call. **Loosened on 2026-11-19:** see D6; under 0.2.0, shorthand that resolves on the supported SRS list is also compliant, so the check is no longer stricter than the JSON Schema for it.

**D5. Is the URN form (`urn:ogc:def:crs:EPSG::4326`, `urn:ogc:def:crs:OGC:1.3:CRS84`) compliant under 0.2.0?** The published text allows "HTTP URI or URN" but shows only HTTP examples. The URN form is spelled out only on the unmerged branch BR. All 508 sampled records on the main v0.2 schema use it (CRAWL). **Rec.: yes.**

> **Answered:** yes, the URN form is compliant. Decided by the user on 2026-11-18 (design section 17, O7). Pull request 13 says implementations must accept either form.

**D6. Are all non-URI `srs` values treated like `EPSG:4326`: stored as submitted, not compliant?** That covers `EPSG:3857`, `CRS:84`, `gps`, `WGS84`. The user's decision named only `EPSG:4326`. **Rec.: yes.**

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7). For geometry only, the user also decided that `gps` and `WGS84` are read as WGS84, and that `EPSG:3857` over degree values gets no geometry (design O3). Neither changes compliance. **Loosened by the user on 2026-11-19:** under 0.2.0, shorthand that resolves on the supported SRS list (`EPSG:4326`, `CRS:84`, `EPSG:3857`, the WGS84 UTM zones) is compliant for now, its resolution being the internal normalization the spec's SRS appendix requires of an implementation that accepts shorthand. Other shorthand, and `gps` or `WGS84`, stay not compliant.

**D7. Is a well-formed `srs` the engine cannot resolve to an EPSG code still compliant?** The spec allows other registries "as long as they provide stable, resolvable, and machine-readable definitions" (S02 SRS appendix, "Canonical URI Patterns"). **Rec.: yes.** The record gets `geometry: null` and an `unsupported_srs` warning (design 7.3), and stays compliant.

> **Answered:** yes, still compliant. Decided by the user on 2026-11-18 (design section 17, O7). The record has no geometry because the engine cannot place it; that is the index's limit, not a fault in the record. Narrowed by the user on 2026-11-19: this applies to location types that hold coordinates. An `h3` or `geohash` location gets its geometry whatever the `srs`.

**D8. Is a lon-lat location type (`geojson-*`, `coordinate-decimal+lon-lat`) paired with an EPSG:4326 identifier compliant?** `…/EPSG/0/4326` formally means latitude first (S02 Data model), while GeoJSON is always longitude first (S02 GeoJSON alignment). CRS84 is only a SHOULD. This is the pairing on every ProofMode record (design 4). **Rec.: yes, compliant**, with a warning-level issue, and the coordinates are always read as lon, lat for these types.

> **Answered:** yes, compliant, with a warning-level issue. Decided by the user on 2026-11-18 (design section 17, O7).
>
> **This does not extend to `wkt`.** The user decided later the same day that WKT axis order is defined by the `srs`: under an EPSG:4326 identifier the coordinates are latitude then longitude. That matches the `wkt` row of the table in section 2.1.

**D9. For `h3`, `geohash` and `address`, is any compliant `srs` accepted without checking it against the type?** These values are not coordinates, yet `srs` is required and the spec says nothing about what to put there. **Rec.: yes.**

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7).

### `location_type`

**D10. Are custom and `community.*` location types not compliant?** S02 Location types calls the protocol "extensible by design" and describes a `<namespace>.<type>.v<major>` convention, but the data model and the JSON Schema enum admit only the nine registry identifiers. **Rec.: yes, not compliant.** (They are also not location-valid under design 7.3, since the engine cannot read them.)

> **Answered:** yes, not compliant. Decided by the user on 2026-11-18 (design section 17, O7).
>
> **One addition, decided by the user later the same day:** `coordinate-decimal+lat-lon` is compliant, though the spec does not list it, because its name states the order of the pair. Its value is JSON text of a two-number array, `[lat, lon]`; the bare text form is not compliant (D12). So there are ten compliant location types, not nine, and the line under the table in section 2.1 that lists `coordinate-decimal+lat-lon` as not compliant no longer holds. On 2026-11-19 the user added bare `geojson`, `point`, `line` and `polygon` as well, making fourteen (V4). The bare text form is not compliant under 0.2.0 only; under 0.1 a text pair is compliant (V5).

**D23. Are `location_type` values and field names matched exactly, with no case folding?** `GeoJSON`, `Point` and `geoJson` appear onchain (CRAWL). **Rec.: yes, exact match.** The engine's lookup table may still read them for geometry.

> **Answered:** yes, exact match for compliance. Decided by the user on 2026-11-18 (design section 17, O7). The engine still reads other spellings for geometry (design O4).

### EAS encoding

**D11. Must all four base fields be EAS type `string` in a 0.2 schema?** This follows from the user's `lp_version` decision plus the S02 EAS appendix and DART for the other three. A schema with `uint8 lp_version`, which is what the EAS appendix prints, would make every record on it not compliant. Spec 0.1's `int40[2]`-style `location` types do not appear in S02. **Rec.: yes.**

> **Answered:** yes, all four base fields must be EAS type `string`. Decided by the user on 2026-11-18 (design section 17, O7). The user asked what allowing a non-string `location` would change: all seven indexable schema-chain pairs found with one are legacy generation, which is never compliant, so no record's flag changes either way. If the spec change for `scaledCoordinates` (D21) makes it a native integer array in EAS, this answer is revised with it. **Loosened on 2026-11-19:** `location` may be of any EAS type except `bool` and `address`, under 0.1 and 0.2.0; the other three base fields must still be `string`. A `bool` or `address` value cannot be a location, so such a record is not location-valid (`invalid_location`) and therefore not compliant.

**D12. For array and object location types, must the EAS `location` string be JSON text?** For example `"[-103.77,44.96]"` or `"{\"type\":\"Point\",…}"`. The spec never says how a non-string value goes into a `string` field. DART JSON-encodes it. The S02 EAS appendix example instead writes `"-103.771556, 44.967243"` for `coordinate-decimal+lon-lat`, which is not the two-number array the JSON Schema requires. **Rec.: yes, JSON text**, so the appendix's bare `"lon, lat"` string is not compliant. Whether the engine still derives a geometry from it is a separate, location-valid question.

> **Answered:** yes. Decided by the user on 2026-11-18 in the rules-vs-data session and relayed to this one; see [rules-vs-data](2026-11-18-rules-vs-data.md). The user's words as relayed: "The spec for coordinate decimal is defined as an array (and also the `scaledCoordinates`). So the bare form would not be compliant."
>
> - `coordinate-decimal+lon-lat`: `"[-103.771556,44.967243]"` is compliant; the bare `"-103.771556, 44.967243"` is not.
> - `scaledCoordinates`: JSON text of the object `{"x":…,"y":…,"scale":…}`.
> - `geojson-*`: JSON text of the geometry object.
> - `h3`, `geohash`, `wkt`, `address`: plain strings, unaffected.
> - This decides `compliant` only. A bare-form record can still be location-valid if the engine can read it without guessing.
>
> **Narrowed on 2026-11-19:** this applies to 0.2.0 only; under 0.1 a `coordinate-decimal+lon-lat` or `+lat-lon` text pair is compliant (V5). It also applies only to a `location` held in a string field, since D11 now allows other EAS types.

**D13. Do field order and extra fields leave compliance unaffected?** **Rec.: yes.**

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7).

**D14. Do composable fields leave `compliant` unaffected?** S02 defines `event_timestamp` as a positive integer in Unix seconds (S02 Composable fields; S02-schema), yet three S02 examples give it an ISO 8601 string (Encoding, GeoJSON alignment, Examples), and ProofMode writes milliseconds (design 4). **Rec.: yes, unaffected.** Deviations are reported as warning-level issues only.

> **Answered:** yes, unaffected. The user said on 2026-11-18 that every field beyond the four base fields is an optional composable field and is not judged strictly. The `event_time` rule that follows is in design 7.3.

### Per-type values

**D15. How deep is the GeoJSON check for `geojson-point`, `-line` and `-polygon`? Pick one:** (a) full RFC 7946 geometry structure, including closed polygon rings, as DART does; (b) only the `type` member, as the JSON Schema does. **Rec.: (a).** The registry note says they "must conform" to RFC 7946.

> **Answered:** (a), the full RFC 7946 structure. Decided by the user on 2026-11-18 (design section 17, O7).

**D16. Is the range check lon in [-180, 180], lat in [-90, 90] part of `coordinate-decimal+lon-lat`?** DART enforces it; the spec does not mention it. The registry calls the type "decimal degree coordinates". **Rec.: yes.**

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7).

**D17. Geohash length: pick one:** (a) one or more characters with no upper limit, as the JSON Schema says; (b) 1 to 12 characters, as DART enforces. **Rec.: (a)**, and DART is changed to match.

> **Answered:** (a), no upper limit. Decided by the user on 2026-11-18 (design section 17, O7). DART changes to match.

**D18. Which WKT is accepted? Pick one:** (a) any non-empty string, as the JSON Schema says; (b) must parse as `POINT`, `LINESTRING` or `POLYGON`, as DART enforces; (c) must parse as any WKT geometry, including `MULTI*`. **Rec.: (b)**, matching the three GeoJSON types. EWKT with an `SRID=` prefix is not accepted **(inferred)**.

> **Answered:** (b), `POINT`, `LINESTRING` or `POLYGON`. Decided by the user on 2026-11-18 (design section 17, O7).

**D19. Must an `address` be non-empty after trimming?** DART enforces it; the JSON Schema accepts any string. **Rec.: yes.**

> **Answered:** yes. Decided by the user on 2026-11-18 (design section 17, O7).

**D20. `scaledCoordinates`: integers with `scale` > 0, as the JSON Schema says, or any numbers, as DART accepts?** **Rec.: the JSON Schema's rule**, and DART is changed to match.

> **Answered:** the JSON Schema's rule: integers, with `scale` above zero. Decided by the user on 2026-11-18 (design section 17, O7). DART changes to match.

**D21. Does `scaledCoordinates` mean longitude = `x / scale` and latitude = `y / scale`, for a single point?** The spec gives no meaning for the three members. The registry says the type represents "points, lines, or polygons" but the JSON Schema allows one `x`, `y` pair. Design 7.3 expects a geometry from it. **Rec.: yes**, a single point, with axis order taken as x = first axis in lon-lat order.

> **Answered for now:** the index follows the published JSON Schema, one object with `x`, `y` and `scale`, read as a single point. Decided by the user on 2026-11-18 (design section 17, O7). That longitude is `x / scale` and latitude `y / scale` is Claude's call until the spec says. **The spec will change:** the user intends to redefine `scaledCoordinates` as an array of integers that can also express lines and polygons, a polygon being a sequence whose last coordinate equals its first, and said the scale states the granularity and must not be inferred from the integers. Where the scale is carried in that form is not yet defined.

**D22. Is the `h3` check the pattern only, without testing that the index is a real H3 cell?** The pattern admits first characters `9`, `a` and `b`, which I believe no H3 cell index has (from the H3 bit layout; not checked against an H3 library). **Rec.: yes, pattern only**, since the spec and DART agree on it. A string that passes the pattern but is not a real cell would be compliant with `geometry: null`.

> **Answered:** yes, pattern only. Decided by the user on 2026-11-18 (design section 17, O7).

### Spec 0.1 (V0 to V8)

D3 was reversed on 2026-11-19, so a record claiming 0.1 is judged by the 0.1 spec. Sections 1.2 and 2.2 list where 0.1 contradicts itself; these decisions pick one reading. The user accepted every one as recommended on 2026-11-19. The rule set holds hand-written rules for 0.1, with no JSON Schema (V2).

All 22 attestations on 0.1-generation schemas are on Sepolia, and every one has a `uint8` version of 1, `srs` `EPSG:4326`, and the location type `decimalDegrees` (17) or `geoJson` (5) ([rules-vs-data tally](rules-vs-data/tally.tsv)). None is compliant under any answer below; the decisions matter only for new 0.1 attestations.

**V0. Is location-valid the same judgement for every version?** **Rec.: yes.** D15 to D22 decide location-valid for 0.1 records too, in pass 2. The rules below decide `compliant` only.

> **Answered:** yes. Accepted by the user on 2026-11-19.

**V1. Which `specVersion` strings identify spec 0.1?** (a) `"0.1"` only: the tag's version in S01 Data model's `major.minor` form. (b) `"0.1"` and `"0.1.0"`. (c) `"1.0"`, S01 Data model's example. **Rec.: (a).** D1 chose the tag's version over the examples, and the data model's pattern is a MUST. Taking examples as versions would also make `1.0.0` a listed version.

> **Answered:** (a), then loosened by the user the same day: `0.1` and `0.1.0` both identify 0.1, as `0.2` and `0.2.0` both identify 0.2.0. The value must still be EAS type `string`.

**V2. Where S01 Schemas and the S01 Data model text disagree, which wins?** **Rec.:** follow S01 Schemas, except where it contradicts a MUST in the S01 Data model text; there the text wins. So `specVersion` follows the text's `major.minor` (V1), `srs` follows the schema's `^EPSG:\d+$` (V3), `locationType` follows the registry, not the schema's enum (V4), and each type's `location` format comes from the registry text, narrowed by the schema where it covers that type (V5, V6).

> **Answered:** as recommended, then superseded by the user the same day: no JSON Schema is used for 0.1 or 0.2.0 until the spec's are hardened, so the S01 Data model text and the decisions here decide alone.

**V3. Which `srs` values are compliant under 0.1?** (a) `^EPSG:\d+$` (S01 Schemas). (b) Any `authority:code`. (c) Any non-empty string. **Rec.: (a)**, by V2. `EPSG:4326` is compliant under 0.1. A URI is not. A well-formed `EPSG:<code>` the engine cannot resolve is compliant with no geometry, as D7 says.

> **Answered:** (a), then changed by the user the same day, once the JSON Schema it came from was dropped (V2): (b), any `authority:code` form, such as `EPSG:4326` or `CRS:84`. **Widened and made testable by the user later on 2026-11-19:** a 0.1 `srs` is compliant when it is an `authority:code` shorthand (one authority, one colon, one code, matching `^[A-Za-z][A-Za-z0-9.-]*:[A-Za-z0-9.-]+$`), an HTTP or HTTPS URI, or a URN, since the 0.1 overview's footnote 1 allows an OGC URN. A non-identifier such as `gps` is not compliant (`srs_not_an_identifier`). Under 0.1, unlike 0.2.0, shorthand that does not resolve, such as `EPSG:2263`, stays compliant, with no geometry (D7).
>
> **GeoJSON pairing, decided by the user on 2026-11-19:** the 0.1 GeoJSON alignment's "MUST be `EPSG:4326`" is not enforced. A GeoJSON location type under 0.1 accepts any compliant 0.1 `srs`, as under 0.2.0. GeoJSON is always read longitude first (D8), so the `srs` does not change its geometry.

**V4. Which location types are compliant under 0.1?** **Rec.:** the registry's identifiers in S01 Location types, matched exactly (D23): `coordinate-decimal`, `coordinate-decimal+lon-lat`, `geojson`, `geojson-point`, `h3`, `geohash`, `wkt`, `address`, `scaledCoordinates`. Not compliant: the schema enum's dotted names, the proposed `lp.*.v1` names and custom types.

> **Answered:** as recommended, then amended by the user the same day after the 0.1 overview (`docs/location-protocol-spec.md`) was read: `coordinate-decimal+lat-lon`, which the overview names, is compliant; bare `coordinate-decimal` is not, because the two 0.1 pages disagree on its order (V5). The compliant set is `coordinate-decimal+lon-lat`, `coordinate-decimal+lat-lon`, `geojson`, `geojson-point`, `h3`, `geohash`, `wkt`, `address` and `scaledCoordinates`. Later the same day the user also made `geojson-line` and `geojson-polygon` compliant under 0.1, so the 0.1 set is the same eleven types as 0.2.0's. The user then added `point`, `line` and `polygon`, holding GeoJSON of that kind, for both versions, which makes fourteen.

**V5. What form must a `coordinate-decimal` location take?** (a) A text pair, as S01 Location types' example writes it. (b) JSON text of a two-number array, as S01 Schemas describes. (c) Either. **Rec.: (c).** Bare `coordinate-decimal` is latitude first and `+lon-lat` is longitude first (S01 Location types); both are range-checked like D16. D12 does not apply to the text pair.

> **Answered:** (c), for `coordinate-decimal+lon-lat` and `coordinate-decimal+lat-lon`, each read in the order its name gives. Amended by the user on 2026-11-19: S01 Location types says bare `coordinate-decimal` is latitude first, and the overview says its preferred order is longitude first, so bare `coordinate-decimal` is not compliant under 0.1 (`location_type_not_in_registry`). Pass 2 reads it like any text pair, with a geometry only when the numbers prove the order.

**V6. Which GeoJSON geometries are compliant under 0.1?** **Rec.: a Point only**, for both `geojson` and `geojson-point`, by V2: S01 Schemas narrows the text without contradicting a MUST. The value is JSON text in the string field. A bare `geojson` Polygon stays location-valid but is not compliant under 0.1.

> **Answered:** as recommended, then superseded by the user the same day: bare `geojson` and its suffixed forms are compliant under 0.1 and 0.2.0, for a Point, LineString or Polygon. `geometry_kind_not_allowed` is dropped.

**V7. What about `h3`, `geohash`, `wkt`, `address` and `scaledCoordinates`?** **Rec.:** `h3` uses the pattern of S01 Schemas, the same as D22. The other four have no 0.1 rule beyond location-valid.

> **Answered:** as recommended, with one addition by the user on 2026-11-19: under 0.1 a `scaledCoordinates` location may be EAS `int40[2]`, `int40[2][]` or `int40[2][][]`, as the 0.1 overview allows. This is an exception to D11 for 0.1 only. Such a record is still not location-valid, because O4 rules an integer-array location not location-valid (its scale and order are not in the record), so it is not compliant either. Superseded later the same day by the general rule that `location` may be of any EAS type except `bool` and `address` (D11).

**V8. Which issue codes explain a 0.1 compliance failure?** **Rec.:**
- `srs_not_an_identifier` means "the `srs` is not in a form the claimed version accepts": under 0.1, not an `authority:code` shorthand, an HTTP or HTTPS URI, or a URN (V3). `deprecated_srs` is a 0.2.0 code, covering since 2026-11-19 only shorthand that does not resolve.
- `location_type_not_in_registry` reads against the 0.1 registry. (`deprecated_location_type` was a 0.2.0 code; it is dropped, since bare `geojson` is compliant.)
- `location_not_json_text` applies under 0.1 as well, except to a `coordinate-decimal` text pair (V5).
- A new code, `geometry_kind_not_allowed`, was to cover a GeoJSON geometry other than a Point (V6); it is dropped with V6.
- A `uint8 specVersion` of 1 is not a string the rule set lists, so the record gets `unknown_lp_version` and pass 1 stops (design 7.3).

> **Answered:** as recommended, with the last item updated for the two-pass check of 2026-11-19. Accepted by the user on 2026-11-19.

What stays the same for 0.1: field order and extra fields do not affect compliance (D13), so `eventTimestamp`, `mediaData`, `mediaType`, `proof` and `extensions` are extras; and an axis-order disagreement between type and `srs` affects neither flag (D8).

### Count

24 decisions: D1, D2, D3, D3a, D4 to D23. D3a applies only if D3 is not (a). **All answered on 2026-11-18.** D3a did not apply then; on 2026-11-19 D1 was superseded, D3 reversed to (b) and D3a answered (section 4). The 0.1 rules add V0 to V8, all accepted on 2026-11-19. D11 and D21 will be revisited when the spec's definition of `scaledCoordinates` changes. The answers are also listed in design section 17 under O7.

### Spec corrections these findings point to

Not decisions; listed for the spec author. I have not edited the spec.

- S02 EAS appendix prints `uint8 lp_version` in three places and gives `lp_version` the value `1`.
- S02 EAS appendix quotes schema UID `0xedd6b005…` for the 0.2 base schema string. S01 quotes the same UID for the 0.1 string. A UID is a hash of the schema string, so it cannot belong to both.
- Every S02 payload example writes `"lp_version": "1.0.0"`, which is where ProofMode's value appears to come from **(inferred)**.
- S02 Data model, `location` constraint, still says "if `location_type` is `geojson`".
- S02 GeoJSON alignment, migration step 3, tells readers to set `geojson-point` for any GeoJSON Feature geometry.
- S02 Examples (TypeScript) still validates `p.specVersion` and `p.locationType`.
- S02 Schemas says validation checks "`format` for … `event_timestamp`", but the field is an integer with no format.

---

## 5. How the user's decisions map onto the table

| Decision already made | Where it lands | Effect |
|---|---|---|
| `lp_version` is a string. | Section 1.1, `lp_version` row, EAS data type. Extended to `srs` and `location_type` in D11; since 2026-11-19 `location` may be any EAS type except `bool` and `address`. | A 0.2 schema with `uint8 lp_version` yields records that are not compliant. The value must also match the pattern and be a version the rule set lists (ADR 0009). |
| Bare `geojson` as a location type is accepted and, since 2026-11-19, compliant. | Section 2.1, last paragraph. | Record is location-valid when the value is RFC 7946 geometry, and compliant if its other fields are. On the main v0.2 schema that is 496 of 508 sampled records (CRAWL), all still not compliant because they claim `1.0.0`. |
| The `EPSG:4326` short form of `srs` is not compliant (changed on 2026-11-19: compliant under 0.1 and 0.2.0). | Section 1.1, `srs` row, and D6. | Stored as submitted and resolved internally to EPSG 4326; location-valid; compliant if the record's other fields are. Under 0.2.0 only shorthand that does not resolve keeps `deprecated_srs`. |
| Legacy Astral records (no `lp_version`) are never compliant. | Section 1.3. | No rule table; pass 1 stops at `missing_base_field`. Spec 0.1 records are judged by the 0.1 rules instead (D3 reversed; V0 to V8). |
| (From design 4 and 7.3) `lp_version` `1.0.0` is not a version the rule set lists. | Section 3 and D1. | Not compliant, with `unknown_lp_version`; pass 1 stops there. |

**What would be compliant today, if every recommendation is accepted (inferred from CRAWL, not re-checked):** only the 23 Sepolia records on schema `0x7e142d0c…`, which carry `lp_version` `0.2.0`, a CRS84 URI and `geojson-point`. (The later fetch in the rules-vs-data report found 33 such records on five schemas; 23 is the older crawl's figure.) Every other sampled record fails on `lp_version` (`1.0.0`), on `location_type` (bare `geojson`), on `srs` (short form), or by having no version field (legacy). Since 2026-11-19 bare `geojson` and resolving shorthand no longer fail, but every such record also claims `1.0.0`. That matches the design's expectation in section 7.3 that almost all existing records are queryable but not compliant. After the rules were loosened on 2026-11-19 the count is 37: the four records on schema `0x3902cc7b…` that claim `0.2` with `EPSG:4326` and `point` or `polygon` now pass.
