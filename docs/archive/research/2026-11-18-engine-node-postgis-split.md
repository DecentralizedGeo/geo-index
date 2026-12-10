# Where each piece of work runs: engine, Node or PostGIS

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Status:** research for the user. Nothing in the [design](../../design/2026-11-17-location-index-api-design.md) has been changed. Where this report disagrees with the design it says so and gives the section number (section 9 below collects them).
**Question:** for each step between "EAS Scan returns an attestation" and "the API returns a record", which component can do it, which should, and what does that choice mean for later moving the logic into the `location_protocol` Dart package?

## 1. Answer in short

**Recommended split: the engine judges, PostGIS transforms, Node carries.**

- The **engine** does everything that decides a flag or an issue about a value: decoding, classifying, mapping field names, parsing the location, resolving the `srs`, the axis rule, the range check, and deriving a geometry in the attestation's own `srs`, in x-then-y order.
- **PostGIS** does one thing to a location: `ST_Transform` to 4326. It also stores and queries.
- **Node** carries data between them, runs the transform one record at a time, checks the transform's result, and owns the two derivations that need something the engine cannot have: an H3 cell boundary (no usable Dart library) and geocoding an `address` (a network call).

Three things have to be added for this to work, and the design does not have them:

1. **CRS facts inside the engine.** The range check and the `wkt` axis rule need to know, for the record's `srs`, whether it is degree-based or projected and which axis comes first. No library examined supplies this for an arbitrary EPSG code in Dart, and PostGIS's own table does not hold the axis order of EPSG:4326. The recommendation is a small lookup behind an interface: a hand-written core set in the library, and a table generated from the PROJ database for the index.
2. **A check after the transform.** PostGIS returns wrong coordinates, or `Infinity`, without an error when values do not belong to the stated `srs`. Node must check the result.
3. **A way for Node to derive a geometry the engine could not** (H3, a geocoded address), which a reprocess must not erase.

Everything in the first bullet is a candidate for `location_protocol`. The transform, H3 boundaries and geocoding are index-only.

One finding weakens the reuse argument and the user should weigh it: `geo-notary` and ProofMode's bridge both turn the library's location validation **off** today (section 4.1). The reuse this split protects is intended, not current.

## 2. What was read

Observed facts in this report come from these sources, all read on 2026-11-18.

| Source | Version | How |
|---|---|---|
| Design, glossary, library-changes list | `main` at `87391da` | read in full. The design's working copy gained uncommitted edits from another session during this work; section 9 notes the one that touches this report |
| `location-protocol-dart` | `1549d7d`, `location_protocol` 0.1.0 | local checkout |
| `geo-notary` | `9ba112e` | local checkout, `/home/danny/Projects/geo-notary` |
| `proofmode-android` | `d6b60d69` (`dev-working`) | local checkout |
| `location-protocol-flutter-app` | `6759677` | local checkout |
| `geobase` | 1.5.0 (published 2025-03-11; still the latest on pub.dev; repository last pushed 2025-03-14) | source in the pub cache, plus a throwaway probe run with Dart 3.11.5 |
| `proj4dart` | 2.1.0 (what `geobase` 1.5.0 resolves to; 3.0.0 of 2025-11-06 is the latest) | source in the pub cache |
| PROJ database | PROJ 9.9.0, EPSG v13.102 (2026-08-27) | `/usr/share/proj/proj.db`, read-only SQL |
| PostGIS manual | "PostGIS 3.7.1dev Manual", <https://postgis.net/docs/> | read by a research agent |
| PostGIS source | `master` (3.8.0dev), github.com/postgis/postgis | read by a research agent |
| PostGIS behaviour | PostGIS 3.4.3 with PROJ 7.2.1 and GEOS 3.9.0 (image `postgis/postgis:16-3.4`, already on this machine) | throwaway container, since removed |
| npm and pub.dev packages | versions in section 4 | registry metadata and published tarballs, read and not executed |
| Real data | `docs/review/rules-vs-data/samples.ndjson` (1,742 rows), `tally.tsv` | read |

The probe script, its output and the PostGIS experiment SQL are kept outside the repository, in the sessions' shared notes folder under `engine-split-probe/`. They are throwaway.

**Limits.** The PostGIS experiments ran on PROJ 7.2.1, which is old. Error text for a failed transform on a current PostGIS with PROJ 9 was checked only through the PROJ command line, not through PostGIS. Package facts about npm and pub.dev were gathered by a research agent from registry pages and tarballs; I did not re-read each one. Nothing here was tried on the engine itself, because there is no engine yet.

## 3. The pipeline, step by step

"Could" lists every component able to do the step. "Reusable" means the logic would be useful to the mobile apps or `geo-notary`, so it is a candidate for `location_protocol`.

| # | Step | Needs to know | Could | Recommended | Reusable in Dart |
|---|---|---|---|---|---|
| 1 | Poll EAS Scan, page, retry, build source items | EAS Scan's GraphQL and its limits | Node | Node | no |
| 2 | Tell ABI hex from a signed package; take `sig.message.data` and the domain's chain id | the signed package's shape | engine, Node | engine (design 6, 7.2) | yes: reading a signed package |
| 3 | Parse the schema string | EAS schema syntax | engine, Node (EAS SDK) | engine | yes (L10) |
| 4 | Classify the schema, compute its UID, build the field map | generation rules | engine | engine | yes (L9, L14) |
| 5 | Decode ABI data | field types | engine (`on_chain`), Node (viem, EAS SDK) | engine | yes (L10) |
| 6 | Map legacy and 0.1 names onto the base fields | generation rules | engine | engine | yes |
| 7 | Judge `lp_version`, the `srs` form and the location type name | the spec | engine | engine | yes (L4, L5) |
| 8 | Resolve the `srs` string to an authority and code | the identifier forms (URI, URN, shorthand) | engine; Node; PostGIS only for `EPSG:n`-style names | engine | yes |
| 9 | **CRS facts for that code: degree-based or projected, first axis** | a CRS registry | PostGIS in part (kind by reading `srtext`; not the axis order of 4326); Node with a registry package; engine with a bundled table | engine, from a table behind an interface | the interface and a core set; the full table is index data |
| 10 | Parse the `location` under its type (GeoJSON, WKT, pair, array, object) | format syntax | engine (`geobase`), PostGIS, Node | engine | yes |
| 11 | Structural checks beyond parsing (ring closed, enough positions, right geometry kind, no `SRID=` prefix) | RFC 7946, D15, D18 | engine (own code), PostGIS in part, Node (`@turf/boolean-valid`) | engine | yes |
| 12 | Apply the axis rule (type decides; for `wkt` the `srs` decides) | steps 9 and 10 | engine | engine | yes (L16) |
| 13 | Range-check to ±180 and ±90 where the rule says to | steps 9 and 12 | any; no library does it | engine | yes |
| 14 | The `EPSG:3857`-over-degrees test | step 9, the numbers | engine | engine | index policy; keep in the engine's rule set |
| 15 | Text pairs: prove the order from the numbers | the numbers | engine | engine | index policy |
| 16 | Derive geometry for a geohash (cell rectangle) | the geohash algorithm | engine (about 30 lines, or `dart_geohash`), PostGIS (`ST_GeomFromGeoHash`), Node (`ngeohash`) | engine | yes |
| 17 | Derive geometry for an H3 cell (boundary) | the H3 library | Node (`h3-js`), PostGIS with the separate `h3-pg` extension; Dart only through FFI with a shipped native library | Node | no |
| 18 | Derive `event_time` | the unit rule (O9) | engine | engine | for readers, yes |
| 19 | Set `location_valid`, `compliant` and the value issues | all of the above | engine | engine | yes (L11) |
| 20 | Transform the geometry to 4326 | a projection engine with datum shifts | PostGIS; engine for 3857 and WGS84 UTM only (`geobase`), or with supplied definitions (`proj4dart`); Node (`proj4` with supplied definitions) | PostGIS, run by Node per record | no |
| 21 | Check the transform's result; raise `unsupported_srs` or `transform_failed` | PostGIS's errors and its silent failures | Node | Node | no |
| 22 | Geocode an `address` | an outside service | Node | Node, as a job after ingestion | no |
| 23 | Upsert the record, move the cursor | the data model | Node and Postgres | Node | no |
| 24 | Query (`bbox`, filters) and serialise | PostGIS | PostGIS and Node | PostGIS and Node | no |
| 25 | Serve the issue lookup table | the table | Node, from data the engine gives it | engine owns the table, Node serves it | the table, yes |

Steps 9, 17, 21 and 22 are where the design is silent or gives the knowledge to the wrong component. They are taken up in sections 5 and 9.

## 4. What each candidate can do

Each subsection separates **observed** facts from **inference**.

### 4.1 The library, `location_protocol` 0.1.0

Observed, from `/home/danny/Projects/location-protocol-dart` at `1549d7d`:

- `LocationValidator.validate(type, value)` throws `ArgumentError` on the first fault and knows nine types (`lib/src/lp/location_validator.dart:14-24`, `:46-58`).
- `coordinate-decimal+lon-lat` is the only type whose coordinates are range-checked, by four hand-written comparisons (`:106-113`).
- GeoJSON types are checked by `Point.parse`, `LineString.parse` and `Polygon.parse` from `geobase`, and by nothing else (`:116-156`). WKT is checked by trying those three parsers in turn (`:188-219`). Neither looks at the `srs`: `validate` is not given it.
- `h3` and `geohash` are regular expressions (`:10-11`); `address` is a non-empty trim (`:228`); `scaledCoordinates` requires three numeric keys (`:235-253`).
- `LPPayload` accepts any `srs` with a URI scheme and any `major.minor.patch` version (`lib/src/lp/lp_payload.dart:33-54`), and takes `validateLocation`, default true (`:28`).
- `geobase` is imported in this one file. The pin is `geobase: ^1.5.0` (`pubspec.yaml`), locked at 1.5.0.

Who calls it:

- `geo-notary` builds its payload with `validateLocation: false` (`packages/location-engine/lib/src/attestation_handler.dart:120-126`). It does its own range check before that, in its own code (`payload_builder.dart:11-21`), and writes `srs: 'WGS84'`, normalised to the URN form (`payload_builder.dart:59`, `attestation_handler.dart:652-659`).
- ProofMode Android's Flutter bridge also passes `validateLocation: false`, in both places it builds a payload (`flutter-location-protocol/lib/src/attestation_handler.dart:184-190`, `:559-565`). `geo-notary`'s code is a port of it.
- The Flutter demo app calls `LPPayload` with the default, so it is the only caller found that runs the validator (`lib/protocol/schema_config.dart`, `buildLPPayload`).
- No Dart caller was found in `proofmode-ios`; its native code was not searched.

Inference: the two production callers produce one shape only, a GeoJSON point in WGS84, and do not use the validator. I did not find the reason written down. A likely one is that ProofMode sends the bare type `geojson`, which the validator rejects as unknown. Whatever moves into the library is therefore reuse the apps would have to adopt, not reuse they are waiting for.

### 4.2 `geobase` 1.5.0

Paths are under `lib/` of the package. "Probe" means the throwaway script was run and printed this.

**Parsing.**

- WKT: parses `POINT`, `LINESTRING`, `POLYGON` and the multi types. Malformed text throws `FormatException` (probe: `POINT(1)`, `POINT(abc 2)`, trailing text, a `LINESTRING` given to `Point.parse`).
- It is lenient in ways the design's rules are not. All observed by probe:
  - Input is upper-cased first (`src/vector/formats/wkt/wkt_decoder.dart:30`), so `point(1 2)` parses.
  - An `SRID=…;` prefix is stripped and ignored (`wkt_decoder.dart:47-50`). D18 says EWKT is not accepted.
  - `POINT EMPTY` parses, to a position of `NaN, NaN`.
  - `POINT(1 2 3)` parses with a third ordinate.
  - A one-point `LINESTRING`, an unclosed polygon ring and a self-crossing ring all parse.
- GeoJSON: rejects a missing or wrongly cased `type`, a Feature given to `Point.parse`, a one-number position and string ordinates. It accepts an unclosed ring, a two-position ring, a one-position line, and a five-number position (keeping four). All by probe.
- No function that tests geometry validity (closure, self-intersection) was found in the package.

**Coordinate ranges.**

- A parsed position is not range-checked: `POINT(200 95)` and `[500, 95]` parse unchanged (probe).
- The `Geographic` class does not reject an out-of-range value either. It wraps longitude and clips latitude (`src/coordinates/geographic/geographic.dart:67-69`, `:93-96`): `Geographic(lat: 95, lon: 200)` becomes `-160, 90` (probe). Using it as a check would hide the fault.

**CRS knowledge.**

- `CoordRefSys` answers `isGeographic`, `axisOrder`, `epsgCode` and `swapXY` through a resolver. The class comment says it "does not yet provide very much CRS metadata" (`src/common/reference/coord_ref_sys.dart:20-21`).
- The built-in resolver knows seven identifiers: CRS84, CRS84h, and EPSG 4326, 4258, 3857, 3395 and 4978 (`src/common/reference/coord_ref_sys_resolver.dart:150-192`).
- It normalises only `EPSG:n` to the `http://www.opengis.net/def/crs/EPSG/0/n` form (`:138-147`). By probe, the URN form `urn:ogc:def:crs:EPSG::4326`, the `https` form, and `urn:ogc:def:crs:OGC:1.3:CRS84` are all unknown to it: `isGeographic` false, `axisOrder` null. The URN form is on 514 of the 1,568 decoded real records.
- For `EPSG:32633` it returns `isGeographic` false and `axisOrder` null (probe). `isGeographic` is also false for an unknown identifier, so it cannot tell "projected" from "never heard of it".
- A custom resolver can be installed with `CoordRefSysResolver.register` (`:127-128`). It replaces a static field, so it is global to the process.
- The GeoJSON decoder swaps x and y when given a CRS whose authority order is latitude first, unless the format is configured `geoJsonStrict` (`src/vector/formats/geojson/geojson_decoder.dart:37`; probe: `[-77, 38.9]` with `crs: EPSG_4326` comes back as `38.9, -77`). The library does not pass a CRS today, so it is unaffected. An engine that started passing the `srs` to `geobase` would silently flip every ProofMode point unless it also set that option.
- The WKT decoder accepts a CRS argument and does not use it to swap (no `swapXY` in `wkt_decoder.dart`; probe: `POINT(37.7 -122.4)` with `crs: EPSG_4326` stays x 37.7). So the `wkt` axis rule cannot be delegated to `geobase`.

**Transforms.**

- Built in: WGS84 to and from Web Mercator, WGS84 UTM zones, geocentric, and datum conversions (`src/projections/wgs84/wgs84.dart:36`, `:137`).
- None of them rejects values that do not belong (probe): degrees given to the Web Mercator inverse return `-0.0007, 0.0003`; degrees given to the UTM 33N inverse return `10.51, 0.0003`; an easting of 9,000,000 returns a point 67° of longitude away; latitude 95 forward gives a y of 119 million.
- Through `proj4dart`, any CRS for which a definition string is supplied. Without a definition only 4326, 4269, 3857 and its aliases resolve (`proj4dart` 2.1.0 `lib/src/globals/projection_store.dart:48-55`); `EPSG:32633` throws "Cannot resolve a projection" (probe).

**Not present:** geohash and H3 (no match in the source tree), an EPSG registry, areas of use.

Inference: `geobase` is a parser and a small projection kit. It does none of the `srs`-dependent checking the user hoped to hand to it (L16). It has had no release in 20 months.

### 4.3 Other Dart packages

Observed on pub.dev, by the research agent:

- **`proj4dart` 3.0.0** (2025-11-06, MIT, pure Dart). Built-in definitions for 4326, 4269 and 3857 only; others are added from a proj4 string or CRS WKT. It applies whatever axis order the definition gives. No kind or area-of-use API. `geobase` 1.5.0 depends on `^2.0.0`, so it cannot use 3.0.0.
- **H3.** No pure-Dart implementation was found. `h3_ffi` and `h3_dart` 0.8.0 (2026-11-05) wrap the C library through `dart:ffi`; the README has you build the native library and load it by path. `h3_core` 1.0.6 uses build hooks, and dart.dev's `dart compile` page says `dart compile exe` does not run build hooks and fails if they are present. `h3_flutter` needs Flutter.
- **Geohash.** `dart_geohash` 2.1.0 (2024-03-09, MIT, pure Dart) encodes, decodes and finds neighbours; no bounding-box method was seen in its listing.
- **Validity.** `dart_jts` 0.3.0+1 (2023-11-25) is a pure-Dart port of JTS with `IsValidOp`; its README calls it "an ongoing effort".
- **EPSG registry.** `dart_crs` 1.0.3 embeds the EPSG database but depends on `flutter` and `sqflite`. Nothing usable from a plain Dart command-line program was found.

Inference: with `dart compile exe`, an H3 boundary in the engine means compiling and shipping `libh3.so` beside the binary. That is workable but is more build work than calling `h3-js` from Node.

### 4.4 PostGIS and PROJ

Observed, from the manual, the source, and the 3.4.3 experiments:

**`spatial_ref_sys`.**

- Columns `srid`, `auth_name`, `auth_srid`, `srtext`, `proj4text`. The experiment's table held 6,184 EPSG rows and 2,315 ESRI rows.
- The manual says it "contains over 3000 of the most common spatial reference system definitions" and that there are many it does not contain ([managing spatial reference systems](https://postgis.net/docs/using_postgis_dbmanagement.html)). It is not the whole EPSG registry.
- When transforming, PostGIS prefers PROJ's own definition for `auth_name:auth_srid` and falls back to `srtext`, then `proj4text` (same page; `libpgcommon/lwgeom_transform.c`). So results depend on the PROJ version installed.

**Reading CRS facts from it.**

- Kind and units can be read by matching text: `GEOGCS` against `PROJCS` in `srtext`, `+proj=longlat` and `+units=` in `proj4text`.
- Axis order cannot be read for geographic systems: the `srtext` for 4326 has no `AXIS` clause. Projected rows do carry `AXIS` clauses (3857, 32618).
- `postgis_srs`, `postgis_srs_all`, `postgis_srs_codes` and `postgis_srs_search` (since 3.4.0, with PROJ 6 or later) return `auth_name`, `auth_srid`, `srname`, `srtext`, `proj4text`, and the corners of the area of use, `point_sw` and `point_ne`, in longitude and latitude ([postgis_srs](https://postgis.net/docs/postgis_srs.html)). For 32618 the corners are (-78, 0) and (-72, 84). There is no kind, units or axis column.
- No function that returns a CRS's kind, units or axis order was found.

**Axis order.**

- PostGIS always treats x as longitude and y as latitude, in `ST_GeomFromText`, `ST_GeomFromGeoJSON`, `ST_AsText`, `ST_AsGeoJSON` and `ST_Transform` (experiment; the project's [lon-lat tip](https://postgis.net/documentation/tips/lon-lat-or-lat-lon/); the source always applies PROJ's `proj_normalize_for_visualization`).
- `ST_FlipCoordinates` exists for swapping.
- `ST_GeomFromGeoJSON` uses a `crs` member only to set the SRID and never flips. An unknown name there silently gives SRID 0.
- Only the GML reader considers authority axis order, by a heuristic on the `srtext`.

**`ST_Transform` when things are wrong.**

- SRID 0: `ERROR: ST_Transform: Input geometry has unknown (0) SRID`.
- An SRID not in the table: `ERROR: Cannot find SRID (123456) in spatial_ref_sys`. `ST_GeomFromText('POINT(1 2)', 123456)` itself succeeds; the error comes at the transform.
- Latitude 95 from 4326 to UTM or 3857: an error on PROJ 7.2.1 (`latitude or longitude exceeded limits (-14)`). The PROJ 9.9.0 command line reports "Invalid latitude" and returns `inf`.
- **No error, wrong answer**, in every one of these:
  - degrees tagged as 3857, to 4326: `POINT(-0.00069 0.00034)`
  - degrees tagged as UTM 18N, to 4326: `(-79.489 0.00034)`
  - longitude and latitude swapped, 4326 to UTM: `(1843826 -10573364)`
  - very large UTM values to 4326: `POINT(Infinity Infinity)`, returned as a result
  - `NaN` in, `NaN` out
- The source raises an error only when PROJ sets its error number; no check for infinity or `NaN` was found. PROJ's documentation says failing points have their components set to `HUGE_VAL`.
- `ST_Transform` does not enforce the area of use.

**Validity and ranges.**

- `ST_IsValid` tests OGC topology in two dimensions, through GEOS ([ST_IsValid](https://postgis.net/docs/ST_IsValid.html)). It says nothing about coordinate range: `SRID=4326;POINT(500 500)` is valid, and a `geometry(Point, 4326)` column stores it.
- The `geography` type does not reject out-of-range values. It rewrites them with a NOTICE: (500 500) became (140 40).
- "By default, PostGIS does not check for validity when loading geometry" (manual, section 4).

**Parsing.**

- `ST_GeomFromText` rejects malformed WKT, an unclosed ring and a one-point line with an error. It accepts Z, M, `EMPTY`, and EWKT with a warning.
- `ST_GeomFromGeoJSON` takes a geometry only (a Feature is an error) and defaults the SRID to 4326 since 3.0.0 ([ST_GeomFromGeoJSON](https://postgis.net/docs/ST_GeomFromGeoJSON.html)). It silently accepted `["a","b"]` as `POINT(0 0)`, `[null, 2]` as `POINT(0 2)`, an unclosed ring, a two-position ring and a one-position line.
- An error in any row aborts the whole SQL statement. No "try" form of these functions was found.

**Cells.** `ST_GeomFromGeoHash`, `ST_PointFromGeoHash` and `ST_Box2dFromGeoHash` are built in (output SRID 0 in the experiment; an empty string silently gives the whole world). H3 needs the separate `h3-pg` extension (github.com/postgis/h3-pg, v4.5.0 of 2026-06-08), which the `postgis/postgis` image does not include.

Inference: PostGIS is the right place to transform, because it has real datum handling and nearly every EPSG code. It is a poor place to validate: it has no range check, it does not know EPSG:4326's axis order, its GeoJSON reader turns bad ordinates into zeros, and one bad row fails a batch. Its transform must be treated as unable to detect a wrong `srs`.

### 4.5 TypeScript packages

Observed on npm, by the research agent:

- **`proj4` 2.23.0** (2026-11-12, MIT). Built-in definitions: 4326, 4269, 3857 and its aliases, and the WGS84 UTM zones 32601 to 32660 and 32701 to 32760. No EPSG database; anything else needs a definition supplied. It ignores authority axis order unless `forward(coord, true)` is used, and its tracker has open issues about axis handling (numbers 305 and 343). It has no kind or area-of-use API, and does not recognise URN or URI names. Out-of-range input passes through; only `NaN` and infinity throw.
- **`epsg-index` 2.0.0** (2023-11-07, ISC): 8,112 codes with `kind`, `proj4`, `wkt`, `bbox` and `unit`. No axis order. The data is a 2023 snapshot.
- **PROJ itself in Node:** `proj-wasm` 0.1.0 (2026-10-01; its README says a release can still make breaking changes) and `gdal-async` 3.12.3 (a native addon with `isGeographic`, `isProjected` and `EPSGTreatsAsLatLong`).
- **WKT:** `wellknown` 0.5.0 (2016, described as unmaintained by its own author), `wkx` 0.5.0 (2020), `betterknown` 1.2.0 (2025-12-17, TypeScript), `@terraformer/wkt` 2.2.2 (2026-06-29).
- **GeoJSON checks:** `@turf/boolean-valid` 7.4.0 (2026-08-03) checks position length, ring length and closure, and hole placement. It has no range check. `@mapbox/geojsonhint` is archived.
- **Cells:** `h3-js` 4.5.0 (2026-07-01, Apache-2.0), pure JavaScript compiled from the C library, with `isValidCell` and `cellToBoundary`. `ngeohash` 0.6.4 for geohash boxes.

Inference: TypeScript has the better H3 option and a ready registry with kind and bounds. It has the same two holes as Dart: nothing does the ±180 and ±90 check, and authority axis order needs real PROJ.

### 4.6 The PROJ database as a source of CRS facts

Observed, by SQL on `/usr/share/proj/proj.db` (PROJ 9.9.0, EPSG v13.102):

- 8,004 EPSG coordinate systems in all. Among those not deprecated: 637 geographic 2D and 5,417 projected.
- Geographic 2D: 624 are north (latitude) first and 13 east first. 631 are in degrees and 6 in grads.
- Projected: 3,908 are east first and **1,419 are north first**. Another 90 start with a west, south or polar axis. North-first examples: EPSG:3035 (ETRS89 LAEA Europe), EPSG:2193 (New Zealand Transverse Mercator), EPSG:31467 (German Gauss-Krüger zone 3). East-first: 3857, 32633, 27700.
- Each system has an area of use as a latitude and longitude box: UTM 33N is 0 to 84 north, 12 to 18 east.

Inference: the facts the engine needs (kind, unit, first axis, and optionally the area-of-use box) for every EPSG code fit in a table of about 6,000 short rows, which can be generated from this database when the engine is built. The size of that table in the compiled binary was not measured.

## 5. The traces

Each trace names the component at every step and what crosses each boundary. "Real" means the record is in `samples.ndjson`; the line number is given. **No real record uses `wkt`, `h3`, `geohash`, the exact type `coordinate-decimal+lon-lat`, or a projected `srs` that holds projected values.** Those traces use made-up values and say so.

The common path, not repeated below: EAS Scan returns the row to **Node**; Node builds a source item with `data` as received and sends the page to the **engine** as one NDJSON line; the engine answers one result per item; Node writes the record.

### 5.1 A GeoJSON point under `urn:ogc:def:crs:EPSG::4326` (ProofMode)

Real, line 55: `location_type` `geojson`, `location` `{"type":"Point","coordinates":[-122.084,37.421998333333335]}`, `lp_version` `1.0.0`, `event_timestamp` `1792125030315`.

1. Engine: decodes; the schema is 0.2 generation, so no name mapping.
2. Engine: resolves the URN to EPSG 4326. `geobase` does not recognise the URN form (4.2), so this is the engine's own string rule.
3. Engine: the type fixes longitude first. EPSG:4326 is latitude first by authority, so the issue `axis_order_differs_from_srs` applies. **The engine needs the fact "4326 is latitude first".**
4. Engine: parses the point with `geobase`, without passing a CRS (4.2), and range-checks it, since 4326 is degree-based. **The engine needs the fact "4326 is degree-based".**
5. Engine returns: geometry `[-122.084, 37.42…]`, `geometry_srid` 4326, `location_valid` true, `compliant` false, and the issues `invalid_lp_version`, `deprecated_location_type`, `axis_order_differs_from_srs` and `event_timestamp_read_as_milliseconds`.
6. Node to PostGIS: the engine's GeoJSON with SRID 4326. Nothing to transform.

Unresolved: nothing beyond steps 3 and 4. For this record a hard-coded "4326" answers both.

### 5.2 `wkt` under an EPSG:4326 identifier

Made up: `POINT(37.7 -122.4)` under `urn:ogc:def:crs:EPSG::4326`.

1. Engine: `geobase` parses it as x 37.7, y -122.4. It does not swap for the CRS (4.2).
2. Engine: the `srs` decides the order for `wkt`. 4326 is latitude first, so the engine swaps to longitude -122.4, latitude 37.7, then range-checks.
3. Engine returns geometry `[-122.4, 37.7]`, SRID 4326.

Unresolved:

- `geobase` accepts things D18 does not: an `SRID=` prefix, `EMPTY`, lower case, a third ordinate (4.2). The engine has to refuse or allow each by its own code. The design is silent on `EMPTY`, on a Z ordinate and on case.
- The library today tries `Point`, `LineString`, `Polygon` in turn (4.1), which gives D18's three types without extra code.

### 5.3 `wkt` under a projected `srs`

Made up: `POINT(500000 4649776)` under `http://www.opengis.net/def/crs/EPSG/0/32633` (UTM zone 33N).

1. Engine: parses; resolves to EPSG 32633.
2. Engine: must know 32633 is **projected**, so that the degree check is skipped, and **east first**, so that no swap is made. `geobase` answers neither (4.2).
3. Engine returns geometry `[500000, 4649776]`, SRID 32633, `location_valid` true.
4. Node to PostGIS: `ST_Transform` gives about (15, 42).

Unresolved, in order of weight:

- **Where the engine learns step 2.** Without it the design's rule sends the value to the "cannot be resolved" branch: read latitude first and range-checked, where 500000 fails, and the record is wrongly not location-valid.
- **North-first projected systems.** Under EPSG:3035 the same rule ("the order is the one that system defines", design 7.3) means the first number is the northing. PostGIS wants easting first. The engine must swap, which needs the axis fact for 1,419 systems (4.6).
- **Degrees under a projected `srs`.** `POINT(15 42)` under 32633 is not caught by anything. The design's degree test applies only to 3857. PostGIS transforms it without error to a point near latitude 0 (4.4), and the record becomes mappable in the wrong place.
- **Values outside the system's domain** can come back as `Infinity` with no error (4.4). The design has `transform_failed` only for a transform that fails.

### 5.4 Coordinate pairs

**`coordinate-decimal/lon-lat` as a `string[]`.** Real, line 654: `["67","21"]` under `EPSG:4326`. Engine only: read longitude first by the type's name (O4), range-check always (D16), geometry `[67, 21]`. No library is involved and none is needed.

**A text pair whose order is proven.** Real, line 1: `"172.6775,-34.42656"` under `DecimalDegrees<string>`. Engine: 172.6775 is above 90, so it is the longitude; geometry `[172.6775, -34.42656]`.

**A text pair whose order is not proven.** Real, line 3: `"-8.13371, 38.7135"`, same type. Engine: both numbers fit either order; `location_valid` true, `geometry` null, issue `axis_order_unknown`. Node stores no geometry. PostGIS is not involved.

**A pair of degrees under `EPSG:3857`.** Real, line 706: `"40.7128,-74.0060"` under `coordinate-decimal+lat-lon`. Engine: the type is degrees by definition and passes the range check; the `srs` resolves to 3857; issue `srs_contradicts_values`, no geometry.

Unresolved: none about ownership. This is all index policy held in the engine's rule set, and all of it is plain arithmetic. "A library's job" (design 7.3) has nothing to attach to here.

### 5.5 An `h3` or `geohash` value

Made up; none in the data.

- **Geohash.** Engine: checks the characters, decodes the cell rectangle, returns a polygon with SRID 4326 whatever the `srs` says. This needs no library the engine lacks.
- **H3.** Engine: checks the pattern (D22), which is all `location_valid` needs. The boundary needs the H3 library. Section 14 of the design already allows it to be derived "in Node or PostGIS" as an exception.

Unresolved for H3:

- How Node learns that it should derive a geometry. The engine's result has only `geometry: null`. It needs to say "this is an H3 cell, derive its boundary".
- A reprocess returns `geometry: null` from the engine again. Something must stop that from erasing the boundary Node derived.
- A string that passes the pattern can still be an invalid cell. `h3-js` has `isValidCell`; D22 says the check is the pattern only. If Node finds the cell invalid, the record is location-valid with no geometry, and the design has no issue code for that.

### 5.6 An `address`

Real, line 1215: `"test-location-1773677707636"` under CRS84.

1. Engine: non-empty after trimming, so `location_valid` true, `geometry` null (D19).
2. Node stores the record with no geometry.
3. **Geocoding** cannot sit in the engine, which is stateless and makes no network calls, and cannot sit in PostGIS. It also cannot sit inside the page's transaction: the public Nominatim server allows one request a second (design 17), and a page is 30 records. It is a Node job that runs after ingestion over records of type `address` with no geometry.

Unresolved (the design says geocoding is not yet designed; these are the questions the data flow raises):

- The same reprocess problem as H3: the engine will keep returning `geometry: null`.
- Whether a geocoded geometry is marked as such. A caller cannot otherwise tell an attested position from one the index looked up.
- Whether a failed lookup gets an issue, and which component's table that code belongs to.
- What moves `updated_at` when a geometry arrives later.

### 5.7 A record under `EPSG:3857` that holds degrees

Real, line 705: type `Point`, `{"type":"Point","coordinates":[-71.098795,42.367141]}`, on the legacy schema.

1. Engine: `Point` is read as GeoJSON (O4); the `srs` resolves to 3857.
2. Engine: every coordinate lies within ±180 and ±90, so the value contradicts the `srs`: `geometry` null, issue `srs_contradicts_values`, `location_valid` true.
3. Node: nothing to transform.

If the engine did not do step 2, PostGIS would return a point under 100 metres from 0°N 0°E, with no error (4.4). This test has to run before the transform, and only the engine has the rule.

Unresolved: the test is specific to 3857. The same mistake under any other projected `srs` passes (5.3).

### 5.8 An undecodable record

Real, line 44: a legacy-schema attestation on Base Sepolia, one of the 135 that EAS Scan could not decode (design section 4 says 133 of them hold fewer than 32 bytes; this row's length was not checked).

1. Engine: `on_chain` throws a `RangeError`; the handler catches it and returns a normal result with null base fields and the issue `undecodable_data` (design 7.3).
2. Node: stores the record and files the raw data as `data_hex`.

Unresolved: none about ownership.

### 5.9 An offchain signed package

Real, line 1018: legacy schema on Sepolia, `geojson-point`, `[34.85, -2.25]`. Also real, line 91: a ProofMode package on Base Sepolia whose fields are shifted, so that `location_type` holds the GeoJSON text and `location` holds `1794952795591`.

1. Node: passes `data`, which is the package's JSON text, as received.
2. Engine: sees JSON, not hex; takes `sig.message.data` and the domain's chain id; decodes as usual.
3. Engine, line 91: the type string is not one it reads, so `unrecognised_location_type` and `location_valid` false.
4. Node: stores `signed_package` and sets `signature_status` to `not_verified`.

Unresolved:

- **Who compares the chains.** The design says `process` returns `domainChainId` and that a difference gives `chain_mismatch` (9.2), but not which component compares. The engine has both numbers, since the source item carries `chainId`.
- **Which copy of the package is stored.** The design has the engine return the package "unchanged" and requires the stored text to be byte for byte as received. Node already holds the original. Storing Node's own copy removes any risk from a round trip through two JSON encoders.

## 6. Three ways to draw the split

### Split A: the engine does everything, PostGIS only stores

The engine also transforms to 4326, with `geobase`'s built-in projections or `proj4dart`.

- **Cost.** Either the supported `srs` list is closed (4326, CRS84, 3857, WGS84 UTM zones: what `geobase` has built in), or the engine carries a proj4 definition for every code. `proj4dart` is a port of proj4js. My inference, not tested: without datum grid files, which it loads only when given them, results for some national systems would differ from PROJ's. The transforms fail as silently as PostGIS's (4.2).
- **Blocks.** Any EPSG code outside the list. The user's decision that PostGIS reprojects (design 7.3).
- **Reusable in Dart.** Everything, including reprojection. The apps have shown no need for reprojection.
- **For it.** On today's data it would lose nothing: of 1,568 decoded records, every `srs` is a form of 4326, CRS84 or 3857, and all 19 under 3857 hold degrees.

### Split B: the engine parses, PostGIS validates and transforms

The engine decodes, classifies and maps, and passes the location on as text. SQL parses it, checks it and transforms it.

- **Cost.** `location_valid` would be computed in SQL and Node, and `compliant` depends on it, so compliance is defined in two languages. That is an anti-goal of the design (section 3).
- **Blocks.** Reuse: none of the location logic would exist in Dart. It also does not work as hoped: PostGIS has no range check, does not know 4326's axis order, reads bad GeoJSON ordinates as zero, and one bad row aborts the statement (4.4). The checks would still be hand-written, only in SQL.
- **Reusable in Dart.** Decoding and schema classification only.
- **For it.** `ST_GeomFromText` is stricter than `geobase` about rings, and `ST_IsValid` is a real topology check that nothing in Dart matches.

### Split C: a TypeScript library in the middle

The engine decodes, classifies and judges the base fields. A TypeScript module parses and validates the location (`betterknown` or `@terraformer/wkt`, `@turf/boolean-valid`, `epsg-index` or `proj-wasm` for CRS facts, `h3-js`). PostGIS transforms.

- **Cost.** The same second definition as Split B, in TypeScript. Several of the packages are stale or declare themselves unstable (4.5), and none does the range check.
- **Blocks.** Reuse of location logic in Dart, which is the user's stated aim.
- **Reusable in Dart.** Decoding, classification, version and `srs`-form checks.
- **For it.** The quickest to build. `h3-js` and a registry with kind and bounding boxes are ready to use. If the mobile apps and `geo-notary` will only ever write WGS84 points, they need none of the location logic, and this split costs them nothing.

### Recommended: the engine judges, PostGIS transforms

This is the design's split with the three additions from section 1.

- **Engine:** steps 2 to 16, 18 and 19 of the table in section 3.
- **CRS facts:** an interface in Dart, "given an authority and code, return kind, unit and first axis, or unknown". Two implementations: a core set written by hand (4326, CRS84, 4258, 3857, the 120 WGS84 UTM zones by formula), and a table generated from `proj.db` when the engine is built. `geobase`'s own resolver hook (4.2) is one place to plug it in; because that hook is global, a plain interface owned by the engine may be simpler.
- **Node and PostGIS:** steps 20 and 21. One statement or savepoint per record, as the design already decided. After the transform Node checks that the result is finite and within ±180 and ±90, and can compare it with the system's area-of-use box from `postgis_srs`. A failure is `transform_failed`.
- **Node:** H3 boundaries with `h3-js`, and geocoding as a job.

Why this one:

- It keeps one definition of both flags, in one language, which is the design's first reason for existing.
- It puts the transform where the only complete, datum-correct implementation is.
- The work that cannot be delegated to any library (range check, axis rule) is a few lines once the CRS facts are there, so writing it in Dart costs little and is what the apps could reuse.

Evidence against it, which I looked for:

- **The reuse is not yet wanted** (4.1). If it never is, the Dart work on location parsing buys only "one definition", which Split C also loses but more cheaply.
- **A generated CRS table is a second copy of facts PostGIS also holds**, and the two can drift when their PROJ versions differ. Building the table from the same PROJ release as the database image, and a test that compares the two, contains this.
- **No real record needs it.** Nothing in the data uses a projected `srs` correctly. The full table is built for the user's decision that a UTM zone must work, not for data seen.
- **`geobase` is weaker and staler than assumed.** The engine will hand-write most structural checks whichever split is chosen.

**What would change the recommendation:**

- If the user decides the supported `srs` list is closed, the generated table is unnecessary, the core set is enough, and Split A becomes reasonable.
- If the user decides the apps and `geo-notary` will not adopt library validation, Split C is cheaper and loses nothing they use.
- If the spike finds the CRS table impractical in a compiled Dart binary, the fallback is for Node to read the facts once and pass them to the engine with each batch; the engine stays stateless either way.

## 7. What would be reusable, and what is index-only

Under the recommended split. Three layers are worth keeping apart, because only the first belongs in the library without argument.

**Spec rules and parsing: candidates for `location_protocol`**

- Schema-string parser, and decoding driven by it (L10).
- UID computation for any schema string (L9).
- Schema classifier: indexable, generation, problems, field map (L14).
- Reading a signed package: taking out the ABI data and the domain. In v2, verification without a signer (L12).
- Validation that returns issues instead of throwing (L11), with the issue codes that describe the spec.
- `srs` identifier parsing: URI, URN and shorthand forms to an authority and code, and the compliance judgement on the form (L4).
- The CRS-facts interface and its core set.
- The axis rule per location type, including `wkt` following the `srs` (L16), and the range check (S8).
- Parsing each location type to a geometry in a stated order. This is what lets an app draw an attestation it did not write.
- Structural GeoJSON and WKT checks beyond `geobase`'s parsing (D15, D18).
- Geohash cell rectangle.
- `coordinate-decimal+lat-lon` (L15), and the fixes L1 and L2.

**Index policy: Dart, in the engine's rule set, not the library**

These read other people's malformed data. A writer of attestations has no use for them, and they are decisions about this index.

- The lenient readings of type strings (O4) and non-string locations.
- Text pairs whose order must be proven (O5).
- `gps` and `WGS84` read as 4326, and the 3857-over-degrees test (O3).
- Event-time unit inference (O9).
- The codes for those cases.

**Index-only: not Dart, or not reusable**

- The NDJSON protocol, batching, and `engine_error` handling.
- The full generated CRS table, as data. It could be published as a separate optional package later.
- `ST_Transform`, the check after it, `unsupported_srs` and `transform_failed`.
- H3 cell boundaries.
- Geocoding.
- Storage, cursors, the read API and its defaults.

## 8. Blockers and unknowns for a spike, ranked

1. **CRS facts in the engine.** Generate the table from `proj.db`; measure its size in the compiled binary; confirm every SRID in the target PostGIS image's `spatial_ref_sys` has a row, and list those that differ. Until this exists the range check and the `wkt` axis rule cannot be written for anything but hard-coded systems. Before the spike, the user has one decision to make: is the supported `srs` list open (any EPSG code) or closed?
2. **`ST_Transform` on the image that will be deployed.** Everything in 4.4 was seen on PROJ 7.2.1. Repeat on current PostGIS with PROJ 9: the error text, whether `Infinity` can be stored in the `geom` column, the cost of one statement or savepoint per record across a page of 30, and whether the area-of-use comparison catches degrees under a projected `srs` without rejecting good records near a zone's edge.
3. **How much checking `geobase` leaves to write.** List each D15 and D18 rule against what `geobase` accepts (4.2 has the start), and decide whether `dart_jts` is worth a dependency for topology or whether topology is left unchecked. Decide the open cases: `EMPTY`, a Z ordinate, lower-case WKT.
4. **Geometry Node derives.** Settle the result shape that tells Node "derive an H3 boundary", and the rule that keeps a reprocess from erasing an H3 or geocoded geometry. Try `h3-js` against `h3-pg` and an FFI build once, only if H3 in the engine is still wanted.
5. **Number fidelity across the bridge.** The engine prints doubles as JSON, Node parses and re-sends them, and PostGIS parses again. Check that a coordinate survives unchanged, or send WKB.
6. **Why the apps turn validation off.** A question for the user, not a spike. The answer decides how much of section 7's first list is worth moving.
7. **`geobase`'s future.** No release since 2025-03-11, and its `proj4dart` pin excludes the current major version. Not urgent; it matters if the library leans on it more.

## 9. Where this report disagrees with the design

The design is not changed. Each item gives the section.

| Section | The design says | What the sources show |
|---|---|---|
| 7.3, "Validation is a library's job" | A geospatial library should know whether an `srs` is degree-based, its axis order and its valid range, and the index should not write its own coordinate checks. | No library examined does the ±180 and ±90 check: not `geobase`, PostGIS, `proj4` or Turf. `geobase`'s `Geographic` and PostGIS's `geography` silently alter out-of-range values instead of rejecting them. The CRS facts exist only in PROJ's database. Parsing and transforming can be delegated; the range check and the axis rule are the index's own code in any split, though short. |
| 7.3, SRS resolution and range check | The engine resolves the `srs` and range-checks "whenever the `srs` is degree-based or cannot be resolved"; a projected `srs` is not degree-checked. | The engine is given no way to know which EPSG codes are projected. `geobase` knows seven identifiers and none in URN form. As written, a correct UTM record is range-checked as degrees and fails. |
| 7.3, `wkt` axis order | Under a projected `srs` "the order is the one that system defines". | 1,419 projected EPSG systems are north first. PostGIS always takes x as easting. The engine must swap for those, which needs the same missing facts. `geobase`'s WKT decoder ignores the CRS. |
| 7.3, "These are the only issues Node raises" | At `87391da`: Node raises `unsupported_srs` and `transform_failed` only. | Node also creates the `engine_error` record (7.1) and the `unfetchable_data` record (9.2). An uncommitted edit to the design, made by another session while this report was being written, already narrows the sentence to issues "about a location" and names the issues about obtaining a record. What remains: under this report Node would also be the one to find an invalid H3 cell, a failed geocode and a transform whose result is wrong, and all three are about a location. |
| 7.3, `transform_failed` | Raised when PostGIS could not transform the geometry. | PostGIS often can transform a wrong value, and returns wrong numbers or `Infinity` with no error. A check on the result is needed, or these records are stored as mappable. |
| 7.3, the 3857 degree test | The test applies to an `srs` that resolves to 3857. | The same fault under any other projected `srs` passes through unnoticed. An area-of-use check after the transform would cover all of them; it is not in the design. |
| 7.2 and 7.3, issue lookup table | The table "lives in the engine's rule set and is served by `GET /v1/issue/list`". | No command returns it: `info` lists the engine version, library version, known location types and rule-set version. Node also needs the messages for the codes it raises itself. |
| 7.2, `signedPackage` | `process` returns the package text unchanged, and section 8 requires it stored byte for byte. | Node holds the original bytes. Storing Node's copy is safer than one that has crossed two JSON encoders. |
| 9.2, `chain_mismatch` | `process` returns the domain's chain id; a difference gives the issue. | Which component compares is not stated. The engine has both values. |
| 10.3, reprocess | Re-runs `process` and stores a differing result. | For a geometry Node derived (H3, a geocoded address) the engine's result will always be null, so a reprocess as described erases it. |
| D15 and D18 (section 17) | GeoJSON is checked against the full RFC 7946 structure; EWKT is not accepted. | `geobase`, which the library uses for both, accepts unclosed rings, short rings and an `SRID=` prefix. These rules need code beyond the parser. |
| 14, the H3 library | "If no Dart option is workable, derive H3 cell boundaries in Node or PostGIS." | Confirmed as the likely outcome: no pure-Dart H3 exists, and the FFI packages need a native library shipped beside the binary. |

The list of library gaps (L9 to L16 in the [changes list](../review/2026-11-18-spec-and-library-changes.md)) stands. This report adds one: the library has no notion of CRS facts at all, and L16 cannot be closed with `geobase` alone.

## 10. Follow-up: the user's library list, and transforming in the engine

Added on 2026-11-18 after the user read the report. The user made two points and named eight Dart packages. Package facts are from the pub.dev API and each package's repository, read the same day. The UTM results are from `probe2.dart` in the shared notes folder, run against `geobase` 1.5.0 on Dart 3.11.5.

### 10.1 "Parsing is our way to validate"

Agreed as the rule for the library: a location value enters through one parser per location type, and holding the parsed value means it is well-formed. It replaces "parse, then run checks" in steps 10 to 15 of section 3 with one step.

It does not remove the work in blocker 3 of section 8. It moves it. The rule only holds if the parser is strict, and `geobase`'s is not (4.2): it accepts an unclosed ring, `POINT EMPTY`, an `SRID=` prefix and latitude 95. So the door has to be the library's own: a type per location type in `location_protocol` whose only constructor calls `geobase` and then applies D15, D18, the axis rule and the range check. `geobase` stays the tokeniser behind that door.

The index needs one thing more than a mobile app does. An app can refuse a bad value. The index keeps the record and flags it, so the parse must return the reason it failed as an issue code, not only null or an exception.

### 10.2 Can `geobase` transform UTM? Yes

Observed (`probe2.dart`):

- `Utm(33, 'N', 500000, 4649776).toGeographic()` returns `15.0, 41.999998`. `Utm.fromGeographic` goes the other way. All 60 zones and both hemispheres work, and the class takes a datum: WGS84, ETRS89, ED50, NAD27, NAD83 and six others (`lib/src/geodesy/ellipsoidal/datum.dart:113-193`).
- It has a rough range check (`utm.dart:418-436`): easting 9,000,000, northing 9,500,000 in the north and zone 61 all throw `FormatException`.
- The check does not catch degrees tagged as UTM: `Utm(33, 'N', 12.5, 41.9)` returns `10.51, 0.0004` without error. Easting 900,000, which is outside the zone, also converts.

So section 4.2 already had this right and the recommendation undersold it. What `geobase` lacks is not the mathematics. It lacks two things:

- **The link from an `srs` to a zone.** Nothing turns `EPSG:32633` into "zone 33, north, WGS84". For the WGS84 zones that is a formula (326xx north, 327xx south). Other datums need a short table.
- **Any projected system that is not UTM or Web Mercator.** National grids and state plane systems need `proj4dart` with a definition string for each code.

### 10.3 What this changes in the recommendation

The choice between Split A and the recommended split now rests on one decision, the first open question in section 8: is the `srs` list closed or open?

- **Closed list** (4326, CRS84, 3857 and the UTM zones): the engine can transform with `geobase` alone. PostGIS stores and queries only. The transform becomes reusable in `location_protocol`, Node stops raising `unsupported_srs` and `transform_failed`, and the per-record savepoint goes away. The CRS facts table shrinks to a few lines, since every member of the list is known. This is Split A, and with a closed list it is the better split.
- **Open list** (any EPSG code): the recommendation in section 6 stands, because only PROJ has the definitions and the datum grids.

No real record uses a projected `srs` correctly (section 5), so a closed list loses no data seen so far. A record with an `srs` outside the list would be kept with no geometry and an `unsupported_srs` issue, as the design already does.

Two things remain in either case:

- **A check for values that do not fit the `srs`** (blocker 2). `geobase` accepts degrees as UTM metres just as PostGIS does. Inference, not tested: a tighter easting bound would catch it, since a real UTM easting lies between about 166,000 and 834,000 and no degree value exceeds 180.
- **Agreement with PROJ.** Before relying on `geobase` for stored geometry, compare its UTM and Web Mercator results with PROJ's for a spread of points.

### 10.4 The packages

| Package | Version, date, licence | What it is | Use for this work |
|---|---|---|---|
| [`h3_dart`](https://pub.dev/packages/h3_dart) | 0.8.0, 2026-11-05, Apache-2.0 | Not a Dart port. On the VM it delegates to `h3_ffi`, which loads a compiled copy of the C library by path (`H3Factory().byPath(...)`); the README has you build it with `scripts/build_h3.sh` and cmake. On the web it delegates to `h3_web`. Flutter apps use `h3_flutter`, which bundles the native library. | Usable, at the cost section 4.3 gave: the engine's image must build and ship `libh3.so` beside the binary. It would give a real `isValidCell` and the cell boundary in the engine. A pure-Dart `location_protocol` cannot depend on it directly, so H3 would sit behind an interface with the FFI version supplied by the engine and `h3_flutter` by an app. |
| [`geodata`](https://pub.dev/packages/geodata) | 1.3.0, 2024-11-10, BSD-3 | An HTTP client for GeoJSON files and OGC API Features services. Its "conformance" is `client.conformance()`, which reads the conformance classes a server declares. | None. It does not check a geometry against a standard. |
| [`minted_geography`](https://pub.dev/packages/minted_geography) | 1.2.0, 2026-09-21, BSD-3 | Value types built on "parse, don't validate": `GeoCoordinate` (latitude and longitude in range, parsed from ISO 6709 text or from two numbers), `Geohash` (with `bounds` and `centre`), Plus Codes and a bounding box. | The geohash cell rectangle and the alphabet check are what the geohash type needs (step 16), and `GeoCoordinate` is the range check of step 13 for a degree-based pair. Limits: it needs Dart `^3.13.0`, and `location_protocol` declares `^3.11.0` with 3.11.5 installed here; it refuses a CRS identifier by design, so it only covers degree-based values; it does not parse GeoJSON, WKT or a `lat, lon` text pair; it is new (5 versions, 39 downloads in 30 days, no likes). The idea is worth copying whether or not the package is used. |
| [`proj4dart`](https://pub.dev/packages/proj4dart) | 3.0.0, 2025-11-06, MIT | A port of proj4js. Already covered in 4.3. | Needed only for an open `srs` list, with a table of definition strings. `geobase` 1.5.0 pins `^2.0.0`. |
| [`turf`](https://pub.dev/packages/turf) | 0.0.14, 2026-09-24, MIT | A partial port of turf.js on its own GeoJSON types (`geotypes`), separate from `geobase`'s. It has `booleanValid`, `toMercator`, `toWgs84` and `cleanCoords`. | `booleanValid` covers part of D15 (position length, ring length, closure). Two cautions: its ring-closure test passes when the first and last positions share a longitude *or* a latitude (`lib/src/booleans/boolean_valid.dart`, `_checkRingsClose`), which accepts some unclosed rings; and it has no range check. The checks D15 needs are small enough to write against `geobase`'s types without a second geometry model. |
| [`geoengine`](https://pub.dev/packages/geoengine) | 1.1.1, 2026-06-09, MIT | A large toolkit: distances, UTM and MGRS, projections, and a `Geocoder` with Google, Nominatim, local and custom strategies. | It brings eleven dependencies, among them a data-frame and a mathematics library, and does not support the web platform. Too much for one HTTP call. |
| [`osm_nominatim`](https://pub.dev/packages/osm_nominatim) | 4.0.1, 2025-07-06, **GPL-3.0** | Nominatim search and reverse search over `http`. | The licence is the issue: `location_protocol` is BSD-3-Clause, and linking a GPL-3.0 package would bind anything distributed with it. |
| [`nominatim_api_client`](https://pub.dev/packages/nominatim_api_client) | 0.5.0, 2025-10-26, MIT | A small Nominatim client over `http`. | Usable. Little used (36 downloads in 30 days). |

On geocoding, the library choice is the small part. A Dart client makes it possible to geocode in Dart, and for a mobile app that is useful. For the index the reasons in trace 5.6 are unchanged whichever language makes the call: the public Nominatim server allows one request a second, results must be cached and attributed, and a lookup cannot sit inside the engine's batch or the page's transaction. Geocoding stays a job after ingestion. That job can call a Dart command or a Node function.

### 10.5 What to decide

1. **Closed or open `srs` list.** Closed moves the transform into the engine (10.3). **Decided by the user on 2026-11-18: closed**, to 4326, CRS84, 3857 and the UTM zones. Split A is therefore the split to build: the engine transforms with `geobase`, and PostGIS stores and queries. The design has not been changed to match.
2. **H3 in the engine or in Node.** In the engine it costs a native build step and an interface in the library; in Node it costs nothing to build and is not reusable.
3. **Raise `location_protocol`'s Dart floor to 3.13** if `minted_geography` is to be used, or copy the pattern and write the two types.

**Decided by the user on 2026-11-18, for items 2 and 3:** H3 goes in the engine, and `minted_geography` is used in the engine. Neither goes into `location_protocol` for now, so the library stays pure Dart on its 3.11 floor and `geo-notary` and ProofMode are not affected. The engine alone must build with Dart 3.13 or later (stable is 3.14.1; the machine used here has 3.11.5) and ship the compiled H3 library. Moving either into `location_protocol` later reopens the Dart floor and the H3 interface questions.

**Decided by the user on 2026-11-18, UTM codes:** the WGS84 zones only, EPSG 32601 to 32660 (north) and 32701 to 32760 (south). A record under a regional UTM family (NAD83, ETRS89 and others) is kept with `unsupported_srs` and no geometry until that family is added.

**The closed `srs` list is therefore:** EPSG:4326, CRS84, EPSG:3857 and the 120 WGS84 UTM zones.

## 11. The spec's SRS appendix and the `srs` table

Added on 2026-11-19 at the user's request. The appendix is [Spatial Reference Systems, URI Identifiers, and Coordinate Order](https://spec.decentralizedgeo.org/appendices/srs/), read that day through a page summary, not its raw source.

### 11.1 What the appendix asks for

Under "Accepting and normalizing CRS identifiers" and its reference pseudocode, three pieces:

1. Accept URI or URN identifiers. If shorthand such as `EPSG:4326` is accepted, normalise it to the canonical URI through a curated, documented mapping of a limited set of common codes.
2. Check the identifier's form (the pseudocode matches the `http://www.opengis.net/def/crs/{authority}/{version}/{code}` pattern).
3. Keep a list of latitude-first systems and swap their coordinates to longitude-first (the pseudocode lists EPSG:4326 only).

It also states the protocol's default: longitude, latitude for all coordinate data, with any other order declared in the CRS definition.

### 11.2 How it fits the decisions made

The closed `srs` list (10.5) is the appendix's curated mapping. One table in the engine serves every step that needs to know something about an `srs`: recognising it, the axis rule for `wkt`, the bounds check and the transform. It replaces the "CRS facts interface" of section 6, which was sized for an open list.

The design already covers the first two pieces. Section 7.3 takes an EPSG code from the HTTP URI, the URN or the shorthand, and treats the two CRS84 forms as 4326 with longitude first (design line 254). Its issue table raises `deprecated_srs` against `compliant` for any `authority:code` shorthand, and `srs_not_an_identifier` for a value that is neither an HTTP URI nor a URN.

### 11.3 Proposed table (recommendation)

| System | Accepted spellings | Unit | First axis by authority | Bounds for the check | Transform |
|---|---|---|---|---|---|
| EPSG:4326 | `http://www.opengis.net/def/crs/EPSG/0/4326` (also `https`), `urn:ogc:def:crs:EPSG::4326`, shorthand `EPSG:4326` | degrees | latitude | ±180 longitude, ±90 latitude | none |
| CRS84 | `http://www.opengis.net/def/crs/OGC/1.3/CRS84`, `urn:ogc:def:crs:OGC:1.3:CRS84`, shorthand `CRS:84` | degrees | longitude | ±180, ±90 | none |
| EPSG:3857 | the same three forms with code 3857 | metres | easting | about ±20,037,508 on each axis, and the existing degrees-under-3857 rule | `geobase` Web Mercator |
| WGS84 UTM zones | the same three forms with code 32601 to 32660 or 32701 to 32760; zone and hemisphere follow from the code | metres | easting | `geobase`'s own range check, plus a lower easting bound to catch degrees (untested, 10.3) | `geobase` `Utm` |

Shorthand resolves like the other forms and adds `deprecated_srs`. Any other `srs` gets `unsupported_srs` and no geometry. The exact bounds are for the spike to set.

### 11.4 Where the index must not follow the appendix literally

| Appendix | Problem for the index | What to do |
|---|---|---|
| The pseudocode swaps every coordinate under EPSG:4326. | ProofMode's real records are GeoJSON under `urn:ogc:def:crs:EPSG::4326`, already longitude-first (design line 133; samples line 55). A blanket swap would misplace all of them. | Use the "first axis" column for `wkt` only. Every other location type fixes its own order (user decision of 2026-11-18, design 7.3). |
| The validity pattern is the HTTP URI form. | 514 real records use the URN form (design line 127), which the appendix's text allows but its pattern would not match. | Accept both forms, as the design does. |
| Implementations should reject shorthand at the boundary. | The index keeps every record. 914 real records use `EPSG:4326` (design line 127). | Resolve it, map the record, raise `deprecated_srs`. |
| "A real implementation should parse the CRS definition to determine axis order." | That is the open-list problem, which needs a CRS database. | Not needed: with a closed list the table states the order for each row. |

Observation for the spec's owner: the appendix's default ("longitude, latitude for all coordinate data") and the decision that `wkt` follows the `srs` give different answers for a `wkt` value under EPSG:4326. The spec should say which holds.

### 11.5 `geobase`'s `CoordRefSysResolver` as the home for the table

Added on 2026-11-19. Observed in `geobase` 1.5.0 (`lib/src/common/reference/coord_ref_sys_resolver.dart`) and with `probe3.dart` in the shared notes folder.

- `geobase` has the right interface: `CoordRefSysResolver` with `normalizeId`, `isGeographic`, `axisOrder`, `swapXY`, `epsgCode` and `epsg`. `CoordRefSysResolver.register(...)` replaces the built-in registry for the whole process, and `CoordRefSys` objects then answer from it.
- The built-in registry is too small for the real data. It matches seven exact `http://www.opengis.net/def/crs/...` strings and turns `EPSG:n` into that form. Results from the probe:

| `srs` given | Axis order | EPSG code | Geographic |
|---|---|---|---|
| `http://www.opengis.net/def/crs/EPSG/0/4326` | `yx` | 4326 | true |
| `EPSG:4326` | `yx` | 4326 | true |
| `urn:ogc:def:crs:EPSG::4326` (ProofMode's form) | null | null | false |
| `https://www.opengis.net/def/crs/EPSG/0/4326` | null | null | false |
| `http://www.opengis.net/def/crs/OGC/1.3/CRS84` | `xy` | null | true |
| `urn:ogc:def:crs:OGC:1.3:CRS84` | null | null | false |
| `CRS:84` | null | null | false |
| `EPSG:32633` (UTM 33N) | null | 32633 | false |

- `isGeographic` returns false both for a projected system and for one it does not know, so it cannot tell UTM from an unrecognised value.

Recommendation: write the table of 11.3 as a class that implements `CoordRefSysResolver` and register it in the engine. The table's content is unchanged; it gains `geobase`'s types and its decoders honour it. Because `register` sets a process-wide value, the engine should register once at start-up.

### 11.6 Geohash package changed to `fast_geohash`, and the design updated

Added on 2026-11-19. The user replaced `minted_geography` (10.5, item 3) with [`fast_geohash`](https://pub.dev/packages/fast_geohash), since only the geohash part was wanted.

Observed from the pub.dev API and the package's repository that day: version 1.0.1 of 2026-01-11, MIT, no dependencies, Dart `^3.2.0`, two releases, 77 downloads in 30 days. `geohash.bounds(text)` returns the cell's minimum and maximum latitude and longitude, lower-cases the input, and throws `ArgumentError` for an empty string or a character outside the geohash alphabet (`lib/src/geohash_str.dart`). It sets no length limit on `bounds`, which matches D17. Not run here.

Consequences: the engine stays on Dart 3.11, and the coordinate range check is the engine's own code.

The [design](../../design/2026-11-17-location-index-api-design.md) was updated the same day to match the decisions in 10.5 and this section. Where this report's earlier sections recommend the PostGIS transform or `minted_geography`, the design now says otherwise.
