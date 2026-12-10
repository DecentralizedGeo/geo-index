# Changes to make to the spec and the Dart library

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Status:** a list for the user, who maintains both. Nothing here has been changed in either repository.
**Where it comes from:** the design review of 2026-11-18. The decisions are recorded in the [design](../../design/2026-11-17-location-index-api-design.md), section 17, and the sources behind each are in the [compliance rule draft](2026-11-18-compliance-rules.md) and the [rules against data](2026-11-18-rules-vs-data.md) report.

What was read:

- **Spec:** `location-protocol-spec` at commit `84653d1` (`main`, the same tree as tag `v0.2.0-rc.1`), plus open [pull request 13](https://github.com/DecentralizedGeo/location-protocol-spec/pull/13).
- **Library:** `location-protocol-dart` at commit `1549d7d` (`main`, tag `v0.1.0`), from the user's local checkout. If the checkout is behind GitHub, some items below may already be fixed.

Each item says where it stands:

- **Decided:** the user said they will make this change, or accepted a recommendation that includes it.
- **Intended:** the user gave the direction; the detail is not settled.
- **Follows from a decision:** the user decided how the index judges records, and the spec or library says something different or nothing. Whether to change the spec or library to match is the user's call.
- **Correction:** an error or contradiction found in passing.
- **Gap:** something the index needs that the library does not have. Optional upstream work.

D numbers refer to the compliance rule draft. O numbers refer to design section 17.

---

## 1. Spec

### 1.1 Decided or intended

| # | Change | Detail |
|---|---|---|
| S1 | **Decided.** Document the URN form of `srs` alongside the HTTP URI form. | [Pull request 13](https://github.com/DecentralizedGeo/location-protocol-spec/pull/13), open, closes issue 12. Settles D4 and D5. |
| S21 | **Decided.** Add `coordinate-decimal+lat-lon` as a location type. | The user decided on 2026-11-18 that it is compliant, because its name states the order of the pair. The registry and the JSON Schema enum list only `coordinate-decimal+lon-lat`. Its value is a two-number array, `[lat, lon]`. |
| S22 | **Decided.** State that WKT axis order is defined by the `srs`. | The user's decision of 2026-11-18: under an EPSG:4326 identifier, WKT coordinates are latitude then longitude. The spec is silent on WKT. Where the `srs` cannot be resolved, the index reads WKT latitude first (also decided 2026-11-18). This differs from GeoJSON and the `coordinate-decimal` types, whose order is fixed by the type (S12). |
| S2 | **Intended.** Redefine `scaledCoordinates` as an array of integers that can also express lines and polygons. | Today the JSON Schema defines one object with integer members `x`, `y` and `scale`. The user's intent: a polygon is a sequence whose last coordinate equals its first, and the scale states the granularity and is never inferred from the integers. Open points are in 1.2. |

### 1.2 What S2 has to define

The 25 real `scaledCoordinates` records hold a bare pair such as `[28377200, 81570700]` with no scale, and cannot be read. A new definition avoids repeating that only if it settles:

- **Where the scale is carried.** A bare array of integers has no place for it. Options raised: keep an object with the coordinates as an array inside it (`{"scale": 1000000, "coordinates": [[x, y], …]}`); a fixed position in the array; or one scale fixed by the spec, which gives up choosing the granularity.
- **Axis order.** Whether the first integer is longitude. All 25 real records hold a value that fits either order once scaled; one, `[40712800,-74006000]`, is recognisably New York written latitude first.
- **Shape.** Nested pairs or a flat array, and how a closed line is told from a polygon. If "last equals first" means polygon, a closed line cannot be expressed.
- **EAS encoding.** JSON text in a `string` field, as D12 says for every other array and object type, or a native integer array. The second would make `scaledCoordinates` an exception to D11, which requires all four base fields to be `string`.
- **Negative values.** An unsigned EAS integer type cannot hold a negative coordinate. One real schema uses `uint40[]`.

### 1.3 Follows from a decision

The index will judge records by these rules. In each case the spec text is silent or says something else.

| # | Decision | What the spec says today | Suggested change |
|---|---|---|---|
| S3 | `"0.2.0"` is the only compliant `lp_version` (D1). | No page states the spec's own version. Every payload example, and the JSON Schema's `examples`, write `"1.0.0"`. | State the version string a 0.2 payload carries, and change the examples to it. The JSON Schema on the pull request's branch (commit `07b787c`) still gives `"1.0.0"` as the example. |
| S4 | A compliant `srs` is an HTTP URI or a URN; shorthand such as `EPSG:4326` is not (D4, D6). | The JSON Schema uses `format: uri`, which `EPSG:4326` passes because `EPSG` reads as a URI scheme. Pull request 13 keeps `format: uri`. | Add a `pattern` covering both canonical forms. The pull request's test plan already names this as a possible follow-up. Say whether `https` is accepted; the index accepts it as Claude's call. |
| S5 | All four base fields are EAS type `string` (D11). | The EAS appendix prints `uint8 lp_version` in three places. | Correct the appendix (also C1). |
| S6 | Array and object locations go into the EAS `string` field as JSON text (D12). | The spec never says how. The EAS appendix example writes `"-103.771556, 44.967243"` for `coordinate-decimal+lon-lat`, which is not the two-number array the JSON Schema requires. | State the rule, and fix the example to `"[-103.771556,44.967243]"`. |
| S7 | GeoJSON values are checked against the full RFC 7946 geometry structure (D15). | The JSON Schema checks only the `type` member. The registry note says they "must conform" to RFC 7946. | Say in the schema description, or tighten the schema, that the whole geometry must be valid. |
| S8 | `coordinate-decimal+lon-lat` and `coordinate-decimal+lat-lon` are range-checked to ±180 and ±90 (D16). So are GeoJSON and `wkt` coordinates whenever the `srs` is degree-based (decided by the user, 2026-11-18). | Not mentioned. | State the ranges. |
| S9 | Geohash has no upper length limit (D17). | Already so in the JSON Schema. | None in the spec; see L1. |
| S10 | `wkt` must be a `POINT`, `LINESTRING` or `POLYGON` (D18). | Any string. | State the three accepted geometry types. The index also refuses EWKT with an `SRID=` prefix, which is Claude's call, not part of the user's answer; say whether the spec agrees. |
| S11 | An `address` must be non-empty after trimming (D19). | Any string, including an empty one. | Say so in prose, or add a pattern that requires a non-space character. `minLength: 1` alone would pass a string of spaces. |
| S12 | A longitude-first type paired with an EPSG:4326 identifier is compliant and read longitude first (D8). | EPSG:4326 formally means latitude first; GeoJSON is always longitude first; CRS84 is only a SHOULD. | State which wins. Every ProofMode record has this pairing. |
| S13 | For `h3`, `geohash` and `address`, any compliant `srs` is accepted (D9). | `srs` is required, and nothing says what to put there for values that are not coordinates. | Open as spec issue 7. |
| S14 | Custom and `community.*` location types are not compliant (D10). | "Extensible by design", with a naming convention for custom types, but the data model and JSON Schema admit only the nine registry identifiers. | Say whether a payload with a custom type conforms. |
| S15 | Optional composable fields do not affect compliance (D14). | The spec defines `event_timestamp` as integer Unix seconds, yet three examples give it an ISO 8601 string. | Fix the examples. |
| S16 | The `h3` check is the pattern only (D22). | The pattern admits first characters `9`, `a` and `b`. Claude believes no H3 cell index starts with those, from the H3 bit layout; this was not checked against an H3 library. | Check, and tighten the pattern if so. |
| S18 | Field order and extra fields do not affect compliance (D13). | Not stated. The EAS appendix and the library list the base fields in different orders. | Say so. |
| S19 | Type names and field names are matched exactly, case included (D23). | Not stated. `GeoJSON`, `Point` and `geoJson` appear onchain. | Say that identifiers are case-sensitive. |
| S20 | `"0.2.0"` means the text tagged `v0.2.0-rc.1` (D2). | There is no final 0.2.0 tag. | Tag a final 0.2.0 when the changes in this list are in. |
| S17 | Spec 0.1 records are never compliant (D3). | 0.1 gives three formats and two types for `specVersion`, and a JSON Schema enum that matches none of its own type names. | Nothing required. A note that 0.1 is superseded would make the status plain. |

### 1.4 Corrections

| # | Where | What is wrong |
|---|---|---|
| C1 | 0.2 EAS appendix | Prints `uint8 lp_version` in three places and gives `lp_version` the value `1`. |
| C2 | 0.2 EAS appendix | Quotes schema UID `0xedd6b005…` for the 0.2 base schema string. The 0.1 spec quotes the same UID for the 0.1 string. A UID is a hash of the schema string, so it cannot belong to both. |
| C3 | Every 0.2 payload example | Writes `"lp_version": "1.0.0"`. ProofMode's Flutter bridge hard-codes the same value. |
| C4 | 0.2 Data model, `location` constraint | Still says "if `location_type` is `geojson`", a type that is not in the 0.2 registry. |
| C5 | 0.2 GeoJSON alignment, migration step 3 | Tells readers to set `geojson-point` for any GeoJSON Feature geometry. |
| C6 | 0.2 Examples (TypeScript) | Still validates `p.specVersion` and `p.locationType`, the 0.1 names. |
| C7 | 0.2 Schemas | Says validation checks "`format` for … `event_timestamp`", but the field is an integer with no format. |
| C8 | Location-type registry, `scaledCoordinates` | Says the type represents "points, lines, or polygons", while the JSON Schema can hold one `x`, `y` pair. S2 resolves this. |

---

## 2. Dart library

### 2.1 Decided

The user accepted the recommendations for D17 and D20, each of which says the library changes to match.

| # | Decision | What the library does today | Change |
|---|---|---|---|
| L1 | Geohash has no upper length limit (D17). | Caps the length at 12 (`^[0-9b-hjkmnp-z]{1,12}$`). | Remove the cap. |
| L2 | `scaledCoordinates` members are integers, with `scale` above zero (D20). | Accepts any number for all three and does not require `scale` above zero (`_validateScaledCoordinatesMap`). | Enforce both. |

### 2.2 Follows from a decision

| # | Decision | What the library does today | Change |
|---|---|---|---|
| L15 | `coordinate-decimal+lat-lon` is a compliant type (S21). | Not a known location type. | Add it, validated like its sibling with latitude first. |
| L16 | WKT axis order follows the `srs` (S22). | Parses WKT without regard to the `srs`. | None in the library for now. The user decided on 2026-11-19 that the engine does this work itself, with `geobase` (design sections 7.3 and 7.4); see L17. It was first left open between the library and a TypeScript library in the index. |
| L3 | `scaledCoordinates` will be redefined (S2). | Requires a map with named keys. | Follow the spec once S2 is written. |
| L4 | A compliant `srs` is an HTTP URI or a URN (D4). | Accepts anything with a URI scheme (`Uri.tryParse(...).hasScheme`), so `EPSG:4326` passes. | Decide whether the library rejects shorthand or only the index does. If the library keeps accepting it, payloads it builds can be non-compliant. |
| L5 | `"0.2.0"` is the only compliant `lp_version` (D1). | `LPVersion.current` is `'0.2.0'`, but any string matching `major.minor.patch` is accepted. | Same question as L4. |

### 2.3 Corrections

| # | Where | What is wrong |
|---|---|---|
| L6 | `ChainConfig`, Base Sepolia (84532) | `easVersion` is `'1.2.0'`. The contract's `version()` returned `1.4.1-beta.3` on 2026-11-18, and both real Base Sepolia offchain attestations found are signed with that domain version. The file's own comment says a wrong version produces attestations that standard EAS tooling rejects. |
| L7 | `ChainConfig`, every other chain | Not checked. L6 suggests the table should be compared with each contract's `version()`. |
| L8 | `ChainConfig` | Celo Sepolia (11142220) is in ProofMode's chain list and not in the library's. The index supports the library's list (O6), so Celo Sepolia is unsupported until it is added. |

### 2.4 Gaps the index fills itself

The design (section 7.4) writes these in the engine. Moving any of them into the library is optional and deferred.

| # | Gap | Why the index needs it |
|---|---|---|
| L9 | `SchemaDefinition` always prepends the four Location Protocol fields, so it cannot represent a legacy schema or any schema as registered. `SchemaUID.compute` accepts only a `SchemaDefinition`. | The index classifies arbitrary schema strings and must compute their UIDs. |
| L10 | No parser for a schema string, and no decoding driven by one. The decoder itself exists in the `on_chain` dependency. | The index decodes attestations on schemas it has never seen. |
| L14 | No schema classifier: nothing says whether a schema string is indexable, which generation it is, or what is wrong with it. | The index classifies every schema it discovers. |
| L11 | Validation throws on the first fault. | The index reports every issue on a record without rejecting it. |
| L12 | Offchain verification needs a signer or private key. | Needed in v2, when the index verifies signed packages it did not sign. |
| L13 | Whether the library verifies EAS offchain version 1 packages is unchecked. | One of the 26 real offchain packages is version 1. All 26 verify with the EAS SDK ([offchain-verify](offchain-verify/)). |
| L17 | No `srs` table (accepted spellings, unit, first axis), no `srs`-aware parsing or bounds check, no transform to 4326, and no geometry for `h3` or `geohash` cells. | The index gives every record with coordinates a 4326 geometry. Decided by the user on 2026-11-19: written in the engine, with `geobase`, `fast_geohash` and `h3_ffi`. |

One behaviour of `on_chain` to know about: malformed data makes it throw `Error` subclasses such as `RangeError`, not only exceptions, with raw messages. Anything that decodes untrusted data with it must catch both.

---

## 3. ProofMode, for reference

Not part of the spec or the library. The user said on 2026-11-18 that they will update ProofMode to be spec compliant. What the review found, read from the user's local checkout of `proofmode-android` (branch `dev-working`, commit `d6b60d69`, and `origin/lgtm-main-lp-updates`, commit `4243475e`):

- The Flutter bridge hard-codes `lpVersion: '1.0.0'`. A compliant record carries `0.2.0`.
- It writes the bare location type `geojson`, which is not in the 0.2 registry and so is not compliant. A compliant record carries `geojson-point`, `geojson-line` or `geojson-polygon`. This matters as much as the version: fixing the version alone leaves its records not compliant.
- `eventTimestamp` is passed through in milliseconds. The spec defines `event_timestamp` as seconds. This does not affect compliance (D14); the index reads the unit from the value's size.
- Its chain list gives Celo no EAS Scan link, but `celo.easscan.org` answers.
- The `srs` it writes, `urn:ogc:def:crs:EPSG::4326`, is compliant (D5).
