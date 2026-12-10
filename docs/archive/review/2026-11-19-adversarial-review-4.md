# Adversarial review 4 of the location index API design

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-19
**Reviewed:** `docs/design/2026-11-17-location-index-api-design.md` at commit `e7d9eab` (741 lines, read in full), with `git diff 42868b0..e7d9eab -- docs/design/`, against `GLOSSARY.md`, the compliance rule draft, the spec-and-library-changes list, sections 9 to 11 of the engine, Node and PostGIS research and sections 6 and 7 of the dashboard research.
**Stance:** fault-finding only, limited to what the two unreviewed changes touched (the move of all location work into the engine, and the API changes of 2026-11-19). No file other than this one was changed. No code was run and no library behaviour was re-checked.

**Verdict.** Yes, the design is ready for implementation plans, once one decision is taken and three short passages are corrected. The move into the engine was carried through cleanly: no text still has Node or PostGIS transforming, `transform_failed` and `geometry_srid` survive only in passages marked as history, and the change to Unix seconds is consistent everywhere it appears. The decision needed first is C1: the closed `srs` list changed what "an `srs` that cannot be resolved" covers, and a correct record under a projected system outside the list is now marked not location-valid, which contradicts D7. The three corrections are B1 (no engine command returns the issue lookup table), C2 (whether `CRS:84` resolves) and C3 (what `source_srid` holds when there is no geometry). C4 and the stale details can be fixed in the same pass and do not hold up planning.

"Design" with a line number means the design file.

---

## 1. Blockers

### B1. No engine command returns the issue lookup table that Node must serve

- Design 316: the table "lives in the engine's rule set and is served by `GET /v1/issue/list`".
- Design 285 (added 2026-11-19): "all three codes are in the engine's lookup table", said of the issues Node itself records.
- Design 220, the `info` result: "engine version, `location_protocol` version, known location types, rule-set version". No other command in 7.2 returns the table.
- Node needs every code's message and affected flag for `GET /v1/issue/list` and for the full issues on `GET /v1/record/{uid}` (design 473, 476). With no command to get them, the builder must keep a second copy of the table in TypeScript, which is the drift the design forbids. The engine research raised this (its section 9, row "7.2 and 7.3, issue lookup table") and the 2026-11-19 revision did not pick it up.
- **Smallest fix:** add the issue table (code, message, affects) to the `info` result in 7.2, or add one command that returns it.

---

## 2. Contradictions

### C1. A correct record under a projected `srs` outside the closed list is not location-valid, against D7

- Design 248: "GeoJSON and `wkt` values are checked whenever the `srs` is degree-based or cannot be resolved. A value that fails is not location-valid (`invalid_location`)".
- Design 272, step 1: "If it does not resolve, the value is still parsed and checked as the rules above say, and the record gets `unsupported_srs` and no geometry."
- Design 264: "A regional UTM family (NAD83, ETRS89 and others) and any other projected system do not resolve."
- Against these, design 251: a record whose `srs` the engine cannot resolve gets "`unsupported_srs`, which affects neither flag; D7 ... Such a record is location-valid with `geometry: null`". Design 637, D7: "a well-formed `srs` the engine cannot resolve is still compliant, and the record has no geometry." The compliance rule draft, line 162, says the same.
- Before 2026-11-19 the engine took any EPSG code from the `srs` and "cannot be resolved" meant a string with no code in it, where reading the numbers as degrees was a fair guess. With the closed list, "cannot be resolved" now also covers every real projected system outside the list. A correct NAD83 UTM or British National Grid record holds metres, fails the degree check, and gets `invalid_location`. It is then not location-valid, and so never compliant (design 237), where D7 says it is both. When the list is later extended (design 264), such records change flags on a reprocess.
- No real record is affected today. The builder still has to code one branch or the other, and the test fixtures follow from it.
- **Smallest fix (a decision for the user, since the range check under an unresolved `srs` was the user's):** split the unresolved case in two. When an EPSG code can be read from the `srs` and the code is not in the list, parse the value and skip the range check: location-valid, `unsupported_srs`, no geometry. When no code can be read (free text, an unknown URI), keep the degree check as written. Otherwise, keep the rule as it is and amend 251 and D7 to say a correct record under an unlisted projected system is not location-valid.

### C2. Whether the shorthand `CRS:84` resolves

- Design 266: "The two CRS84 forms, `http://www.opengis.net/def/crs/OGC/1.3/CRS84` and `urn:ogc:def:crs:OGC:1.3:CRS84`, resolve to 4326. Anything else, apart from the two exceptions in the table below, does not resolve and is `unsupported_srs`, whatever its form."
- Design 268: "shorthand is resolved and flagged where the appendix would reject it", and the engine supplies its own table because `geobase`'s registry "does not know the URN forms, `https`, `CRS:84` or the UTM zones".
- Design 328 names `CRS:84` as an example of `deprecated_srs`. The research the list was taken from (engine research 11.3) lists `CRS:84` as an accepted spelling of CRS84 and says "Shorthand resolves like the other forms and adds `deprecated_srs`."
- By 266 a `CRS:84` record gets no geometry and two issues; by 268 and the research it gets a geometry and one. The table of accepted spellings is the first thing the builder writes.
- **Smallest fix:** add `CRS:84` to the CRS84 forms in 266, or say in 268 that the EPSG shorthand is the only shorthand that resolves.

### C3. What `source_srid` holds when the `srs` resolves and the record has no geometry

- Design 235: "`source_srid` is the EPSG code the `srs` resolved to, or `null`." Design 373: "`source_srid` keeps the EPSG code of the record's own `srs`".
- Design 294 and 295, column "SRID": "3857, or none" and "32633, or none", where "none" is the case of degrees under a projected `srs`. Row 295 was written on 2026-11-19.
- "Or none" is the old `geometry_srid` meaning (the SRID of a geometry that does not exist). Under the new meaning the `srs` still resolved, so the value is 3857 or 32633. The builder has to pick one for a stored column that `GET /v1/record/{uid}` returns.
- The same loose end, one step along: design 334 raises `unsupported_srs` when "the `srs` is not in the supported list", with no condition, while step 1 (272) runs only "for a location type that holds coordinates" and pairs the issue with "no geometry". Whether an `h3`, `geohash` or `address` record with an unlisted `srs` carries `unsupported_srs` (and a `source_srid`) is not said, and `issue=unsupported_srs` returns different records either way.
- **Smallest fix:** in 294 and 295 say the "or none" is about the geometry, not `source_srid`; and add one sentence to 251 or 278 saying whether `srs` resolution, with its issue and `source_srid`, runs for every location type or only for those that hold coordinates.

### C4. The Node fallback for H3 undoes two statements made the same day

- Design 537: "If it proves unworkable, derive H3 cell boundaries in Node and record that as the one exception to 'geometry comes from the engine'."
- Design 285: "Node carries the engine's result to the database unchanged and raises no issue about a location." Design 488: reprocess is "re-run `process` over stored records".
- If the fallback is taken, Node changes the engine's result for every `h3` record, and it must do so on reprocess as well as on sync, or a reprocess stores the engine's null geometry over the boundary (the engine research, section 9, row "10.3, reprocess", makes this point). Node, not the engine, would also be the component that learns an `h3` value is not a real cell (design 538), which is a finding about a location.
- This matters only if the build fails, but the engine is build step 1 (design 519) and the H3 build is untried (design 669), so the plan for step 1 depends on the answer.
- **Smallest fix:** add to 537 that under the fallback Node derives the boundary inside the pipeline for both sync and reprocess, and that a value that is not a real cell gets the same outcome as 538 decides. Better: have the spike try the H3 build before the engine plan is written, so that only one path is planned.

---

## 3. Stale details

### S1. The definition of location-valid still says it does not depend on the `srs`

- Design 43: "It is about the value and its type, not the `srs`." Design 236 is worded the same way.
- Design 283: "a coordinate outside the system's own range is not location-valid (`invalid_location`)". The `wkt` rule (design 247, 248) already made the flag depend on the `srs`; the bounds check extends that to GeoJSON.
- **Smallest fix:** drop "not the `srs`" from 43, or replace it with "the `srs` matters only where it fixes the axis order or the range of the numbers".

### S2. The status line's list of changed sections is incomplete

- Design 5 lists "sections 7.3, 7.4, 8, 11, 14 and 17" and names only the location decision.
- The 2026-11-19 changes also touched sections 6, 7.2, 10.1, 10.2, 12 and 18, and include the decisions on response times, the chain list and lower-cased addresses (design 671 to 676).
- **Smallest fix:** add the missing sections and one clause on the API decisions; after this review, change "have not been through an adversarial review".

### S3. Who decided that the address filters ignore case

- Design 457: "`attester` and `recipient` are returned lower-cased, and the `attester` and `recipient` filters match whatever case the caller gives (decided by the user, 2026-11-19)."
- Design 676: "That the filters ignore case is Claude's addition."
- The call is also missing from the 2026-11-19 unreviewed list in section 18 (design 718 to 726).
- **Smallest fix:** mark the filter half of 457 **(my call)** and add it to the list.

### S4. The spec-and-library-changes list still calls the `wkt` axis work "not settled"

- `docs/review/2026-11-18-spec-and-library-changes.md` line 101, L16: "Not settled ... either in the library with the geobase package ... or by a TypeScript library in the index. Where in the data flow this happens is decided once the data flow is designed."
- Design 660 and 666 settled it on 2026-11-19: in the engine, not in the library and not in TypeScript. Section 2.4 of the same file ("Gaps the index fills itself") does not list the location work that design 351 adds to the engine.
- **Smallest fix:** update L16 and add one row to section 2.4.

---

## 4. The four calls of 2026-11-19 (design 720 to 724)

1. **Degrees under a UTM zone are location-valid with no geometry and `srs_contradicts_values`.** Coherent. It is the user's O3 rule for `EPSG:3857` applied unchanged, the issue-table row (335) names both systems, and the claim that no real UTM position is misread holds, since an easting is never below 180. One narrow case goes the other way under both systems: a `wkt` value written latitude first in degrees with a longitude beyond ±90 fails the "every coordinate within ±180 and ±90" test, is taken as metres and, if inside the system's bounds, is mapped next to 0°N 0°E. No real record does this.
2. **A projected coordinate outside its system's range is `invalid_location`.** Coherent with the issue table (324, "is out of range") and with the invariant that every false flag has an issue. It is the reason for S1. The bounds themselves are left to the builder (design 283, 539) although they decide a public flag; the rule set should record the values chosen.
3. **An unresolved `srs` is still parsed and range-checked.** Coherent with the user's range-check decision as it read on 2026-11-18, and not coherent with D7 once the list is closed. This is C1.
4. **The Node fallback for H3 boundaries.** Coherent as a contingency only with the additions in C4.

---

## 5. Not checked

- Library behaviour: whether `geobase` 1.5, `fast_geohash` and `h3_dart` do what the design says, and the H3 build. The design lists these for the spike (design 669).
- Anything reviews 2 and 3 covered that the two commits did not touch, including sections 1 to 5, 9.1, 9.3, 10.3, 10.4, 15 and 16, and the counts from the real data.
- The research reports beyond the sections named above, the cold read and the rules-against-data report.
- Whether the OGC conformance suite accepts integer times in feature properties or expects RFC 3339 in collection metadata.

---

## 6. What was done (2026-11-19)

Every finding is fixed in the design, uncommitted at the time of writing.

- **B1:** `info` returns the issue lookup table (design 7.2). Claude's call.
- **C1:** decided by the user: a readable EPSG code that is not in the supported list skips the degree range check. The record is location-valid with `unsupported_srs` and no geometry, so D7 stands. An `srs` that cannot be read at all is still read as degrees and checked (design 7.3, 17).
- **C2:** `CRS:84` is named among the CRS84 forms that resolve.
- **C3:** the table's SRID column gives the resolved code alone. The `srs` is resolved for every location type, so `unsupported_srs` can sit on an `h3`, `geohash` or `address` record. Claude's call.
- **C4:** the Node fallback is dropped. The spike tries the H3 build before the engine's plan is written; if it fails, the question returns to the user.
- **S1 to S4:** corrected as proposed. L16 is updated and L17 added to the spec-and-library-changes list.

Not acted on: the narrow reverse case in section 4, item 1 (no real record), and the note that the rule set should record the bounds chosen, which is for the builder.
