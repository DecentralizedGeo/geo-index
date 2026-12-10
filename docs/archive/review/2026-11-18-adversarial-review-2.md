# Adversarial review 2 of the location index API design

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Reviewed:** `docs/design/2026-11-17-location-index-api-design.md` (582 lines, read in full), against `GLOSSARY.md`, `README.md`, `docs/README.md`, the compliance rule draft, the rules-vs-data report and its data files, the cold read, the spec-and-library-changes list, the RPC research note and `docs/review/offchain-verify/`.
**Stance:** fault-finding only. No file other than this one was changed. No network requests were made.

"Design" with a line number means the design file. Other files are named. Ranks, most serious first: **breaks a user decision**, **contradiction**, **builder blocked**, **stale or inaccurate**, **minor**.

What was recomputed from the data files (`tally.tsv`, `indexable.tsv`, `samples.ndjson`, `tally-summary.txt`, `offchain-verify/result.ndjson`, the library's `chain_config.dart`) is listed in section 6.

---

## 1. Breaks a user decision

### A1. `GET /v1/chain/list` cannot show what O6 says is listed

- Design 492 (O6, decided by the user): "A chain with no endpoint (Arbitrum Sepolia, Unichain and Blast today) is listed with syncing off."
- Design 400: "`GET /v1/chain/list` | Enabled chains, whether each is a testnet, and when each last synced."
- Design 286 gives `chains` one flag, `enabled`, and O6 says "Each one whose EAS Scan endpoint exists is enabled for syncing". So a chain with no endpoint is not enabled, and the only chain route lists enabled chains only. Nothing lists the three supported-but-unsynced chains.
- Related: design 329 and 362 (v2) say "any enabled chain" and "the other enabled chains" for offchain submission. Under O6 an offchain attestation for Arbitrum Sepolia (supported, not enabled) has no stated outcome.
- **Smallest fix:** change 400 to "Every supported chain, whether it is a testnet, whether it is synced, and when it last synced", and say in 286 whether `enabled` means "synced" or "supported".

### A2. D12's scope ("decides `compliant` only") was dropped, and the design now points the other way

- Compliance draft 195 (inside the user's D12 answer): "This decides `compliant` only. A bare-form record can still be location-valid if the engine can read it without guessing."
- Design 545: "**D12 (answered).** Array and object locations must be JSON text in the EAS string field." No scope given.
- Design 260 lists, among the decisions that "decide `location_valid`": "whether a text pair is acceptable where the spec type expects JSON."
- Design 257 (O4): "The stated type is the authority ... A few records hold a value that is readable, but not as the stated type ... They are not location-valid."
- Result: a `coordinate-decimal+lon-lat` record holding `"-103.77, 44.96"` (the spec appendix's own example form, compliance draft 187) is location-valid by the draft and, read through 257 and 260, not location-valid by the design. The O4 table (504) reads a text pair for `+lat-lon` but says nothing for `+lon-lat`.
- **Smallest fix:** add to 545 "This decides `compliant` only", remove the text-pair clause from 260, and add one row to the O4 table stating whether a text pair under `coordinate-decimal+lon-lat` is read (longitude first) or not.

---

## 2. Contradictions

### C1. D16's range check collides with O3's "otherwise reproject from 3857"

- Design 557 (D16): "`coordinate-decimal+lon-lat` is range-checked to ±180 and ±90." Design 260 says "coordinate range checks" decide `location_valid`.
- Design 252 (O3): "when the values are degrees, the record gets no geometry ... Otherwise the value is reprojected from 3857."
- Design 42: location-valid "is about the value and its type, not the `srs`."
- A `coordinate-decimal+lon-lat` record with true metre values under `EPSG:3857` fails D16 and is not location-valid, so the "otherwise reprojected" branch can never apply to it. For GeoJSON types D15 (RFC 7946 structure) names no range, so the same metres are location-valid and reprojected. The design does not say whether that asymmetry is meant, nor whether GeoJSON coordinates are range-checked at all (the rules-vs-data report did range-check them: report 254).
- **Smallest fix:** one sentence in 7.3 saying which types are range-checked and whether the check is skipped when the `srs` resolves to a projected SRID.

### C2. The issue shape differs between the engine, the API and O8

- Design 233: "`issues`: a list of `{code, field, affects, message}`."
- Design 383: "`issues` is on every returned record (decided by the user, 2026-11-18), each issue with its code, field and message." `affects` is gone.
- Glossary 68: "**Issue**: One finding about a record's values, saying which flag it affects, if any."
- **Smallest fix:** add `affects` to 383, or say it is not served.

### C3. `GET /v1/record/{uid}` still describes `issues` as something only it returns

- Design 398: "everything in the list properties plus `issues`, `data_hex`, and `signed_package`".
- Design 383: `issues` is on every returned record; "`data_hex` and `signed_package` are returned only by `GET /v1/record/{uid}`."
- **Smallest fix:** delete "`issues`," from 398.

### C4. "One issue" turns two flags false, but `affects` names one flag

- Design 233: "`affects` is `location_valid`, `compliant` or `none`, and says which flag the issue turns false."
- Design 204: "both flags false and one issue, `engine_error`". Design 242: "both flags are false, and there is one issue, `undecodable_data`."
- No value of `affects` covers both. The same holds for any location-invalid record: `compliant` is false (232) with no issue that says so.
- **Smallest fix:** state that `affects: location_valid` implies `compliant` false, or allow a list.

### C5. Who decided that legacy records are never compliant

- Design 240: "A legacy record ... is never compliant (my reading of the user's definition, which the user has seen)."
- Compliance draft 67: "Never compliant (user decision; design 7.3)." Draft 264 lists it under "Decision already made".
- Design 553 (D3, user) leans on it: "never compliant, like legacy."
- Design 240 is not bold-marked **(my call)** and is in neither list of section 18, so by design 8 it is neither approved nor flagged as unreviewed.
- **Smallest fix:** get the user's yes or no and mark 240 and draft 67 the same way.

### C6. Whether the library changes for D17 and D20 are decided

- Design 558: "D17 and D20 differ from what the Dart library enforces today, so the library changes to match." Draft 217 and 229: "DART changes to match."
- Changes list 15 and 81 to 86 file them (L1, L2) under "Follows from a decision ... Whether to change the spec or library to match is the user's call", not under "Decided".
- **Smallest fix:** move L1 and L2 to a "Decided" table, or soften design 558.

### C7. `updated_at` and `engine_version`

- Design 307: "`updated_at` moves only when something stored about the record changes: first ingestion, revocation, or a reprocess whose result differs."
- Design 305 stores `engine_version` on the record. A reprocess after an engine upgrade changes it on every record, which is "something stored about the record".
- Read one way, every reprocess re-sends the whole index to an `updated_since` consumer; read the other, it does not.
- **Smallest fix:** say `engine_version` is not part of "the result".

### C8. Batch size is both fixed and left open

- Design 338 and 342: "30 per page" and "Send the page to `process`." Design 133: "attestation pages to 30".
- Design 454: "Batch size, timeouts and time budgets" are left to the builder.
- **Smallest fix:** drop "Batch size" from 454 or say a batch is a page.

### C9. Offchain chain identity differs between v1 ingestion and v2 intake

- Design 346: "Their chain is the chain of the EAS Scan endpoint they came from; if the package's signed domain names a different chain, the record gets the issue `chain_mismatch`."
- Design 358: "**Which chain an offchain record belongs to:** the chain id in the attestation's signed EIP-712 domain."
- Records are unique on `(chain_id, uid)` (298), so a mismatched package ingested in v1 and submitted in v2 becomes two records. v2 only, but 365 assumes the pair matches.
- **Smallest fix:** one rule for both paths.

---

## 3. Builder blocked

### B1. There is no list of issue codes, and the codes are public API

- Design 387: "`issue=<code>`, which returns records carrying that issue code."
- Codes named anywhere: `engine_error`, `undecodable_data`, `unfetchable_data`, `chain_mismatch`, `deprecated_location_type`, `deprecated_srs`, `unsupported_srs`, `srs_not_an_identifier`, `srs_contradicts_values`, `axis_order_unknown`, `event_timestamp_read_as_milliseconds`.
- No code, and no `affects` value, is given for: an unrecognised location type (256); a value that does not parse for its type (257); a version that is not `0.2.0` (239, 552); a legacy or 0.1 generation (240, 553); a mixed-generation or non-string-typed schema (51, 548); a non-URI `srs` other than `EPSG:4326`, such as `EPSG:3857` (554 D6); the D8 "warning-level issue" (554); a not-in-registry type such as `coordinate-decimal+lat-lon` (555 D10); a failed signature (346: "adds an issue"). `chain_mismatch`, `unfetchable_data` and `srs_not_an_identifier` have no stated `affects`.
- O8's purpose (390: "seeing which records fail the rules and why") needs every false flag to be explained by an issue. The design never states that invariant.
- Section 14 does not leave the codes to the builder.
- **Smallest fix:** one table: code, when raised, `affects`. Or one line in section 14 handing it to the builder, with the invariant stated.

### B2. `issue=<code>` returns nothing for most codes unless a second filter is added

- Design 388: "revoked records are excluded, and so are records that are not location-valid. Either default is lifted with its filter."
- Design 390: "with `issue=<code>` to pull every record failing for one reason."
- `issue=undecodable_data` alone runs with `location_valid=true` and matches no record. The design does not say whether `issue` lifts the default.
- **Smallest fix:** say `issue=<code>` implies `location_valid=any` unless `location_valid` is given, or say it does not.

### B3. `process` does not return what section 8 stores

- Design 219 (result of `process`): "`dataHex`, `signedPackage` when `data` was one, `canonical` fields, `extras`, `geometry`, the two flags and `issues`".
- Design 264: "The derived `event_time` is a `timestamptz`". Design 230: "plus `geometry_srid`".
- `event_time` is not in the result list, yet its rule (unit by size, floor, comparison with the attestation's `time`, an informational issue in `issues`) is protocol logic and the issue must come from the engine. `geometry_srid` is in 230 but not in 219.
- **Smallest fix:** add `event_time` and `geometry_srid` to the `process` row in 7.2.

### B4. SRS resolution is a table of six spellings with no general rule

- Design 245: "The engine resolves `srs` to a PostGIS SRID ... The known spellings:" followed by six rows (249 to 252), all taken from the data.
- Not covered: `http://www.opengis.net/def/crs/EPSG/0/4326`, the form the spec's SHOULD pattern produces and the one D8 is about (compliance draft 163); any other EPSG code in URI, URN or shorthand form; `urn:ogc:def:crs:OGC:1.3:CRS84` (draft 151).
- If the table is exhaustive, a compliant record with the spec's recommended EPSG URI gets `unsupported_srs` and no geometry. If it is examples, the pattern rule is missing.
- Also unstated: whether an `h3` or `geohash` record, whose geometry does not depend on the `srs` (D9), still gets `geometry: null` when the `srs` is unresolvable (243) or is `EPSG:3857`.
- **Smallest fix:** state the patterns (`…/def/crs/EPSG/0/{n}`, `urn:ogc:def:crs:EPSG::{n}`, `EPSG:{n}` resolve to `n`; the two CRS84 forms resolve to 4326) and the h3/geohash case.

### B5. An `engine_error` record has nowhere to put its raw data; an `unfetchable_data` record has no shape and no way back

- Design 204: "It stores that item as a record with its attestation fields and raw data".
- Design 187: "A source knows nothing about Location Protocol or EAS encodings ... The engine tells them apart".
- Design 303: "`data_hex` (the raw ABI data) and `signed_package` (text, offchain only ...)".
- When the engine faults, Node holds `data` without knowing which column it belongs in. (It could use the source item's `type`, but the design does not say so, and 187 forbids the source from interpreting `data`.)
- Design 340: "fetch that row again without `data` and store it as a record with the issue `unfetchable_data`". Flags and canonical fields are not stated.
- Design 412: reprocess "works because `data_hex` is kept." An `unfetchable_data` record has no data and its cursor has advanced (343), so neither reprocess nor sync ever fills it.
- **Smallest fix:** say Node routes raw `data` by `type` on an engine fault; give `unfetchable_data` the same shape as `undecodable_data`; say what retries the fetch.

### B6. A failed engine turns every attestation into an `engine_error` record and advances every cursor

- Design 204: "or a batch still fails after its one retry, the pipeline sends that batch's items one at a time ... It stores that item as a record ... The cursor then advances."
- Design 209: "no restart logic and no health reporting".
- No case separates "this item breaks the engine" from "the engine is broken" (binary missing, bad deploy). In the second case the whole index fills with `engine_error` records, all served to `updated_since` consumers as new, and recovery depends on someone running reprocess.
- **Smallest fix:** one rule, for example: if every item of a batch fails singly, stop the run and do not advance the cursor.

### B7. Where the chain list comes from

- Design 286: "Loaded from a configuration file at start-up. The supported chains are those the Dart library knows".
- Design 217: `info` returns "engine version, `location_protocol` version, known location types, rule-set version". No chains.
- Design 110: "The chain list is configuration".
- Two sources (a config file; the library's `ChainConfig`) with no stated link. `eas_address` exists in both. Design 540 records that the library's table is wrong for Base Sepolia's EAS version, and `chains` has no column for that version.
- **Smallest fix:** say the config file is the single source and is written by hand from the library's 21 chains, or add chains to `info`.

### B8. Cases in the location rules with no stated outcome

- **Text pair with a value out of range.** Design 258: "one value has an absolute value above 90, so it must be the longitude." Not stated: both above 90, or one above 180.
- **`0,0`.** Two real pairs are `0,0` (`tally.tsv`). Under 258 they get `axis_order_unknown` and no geometry, though the point is the same in either order. Not stated.
- **Geometry kind under a named type.** Design 501 reads `Point`, `Polygon`, `LineString`, `GeoJSON:Point` "as GeoJSON". Not stated: whether a Polygon under `Point` or `GeoJSON:Point` is location-valid. The report asked this (report 192: "whether the suffix after `:` must match the geometry").
- **What bare `geojson` admits.** Design 237: "geometry is derived from the GeoJSON `type`". Not stated: `MultiPoint`, `MultiPolygon`, `GeometryCollection`.
- **Case folding.** Design 501: "matching the type string without regard to case." Not stated: whether that applies to the nine spec names too (`GeoJSON-Point`).
- **`string[]` locations.** Design 259 covers "A `string[]` of two numbers under `coordinate-decimal/lon-lat`" only. Other lengths and other types are not stated.
- **Two timestamp fields.** Design 228: "an integer field named `event_timestamp`, `eventTimestamp` or bare `timestamp`". Not stated: which wins when a schema has two.
- **Smallest fix:** one line each in 7.3.

### B9. Columns stored and never served; a version the records lack

- Design 299 stores `expiration_time`, `ref_uid`, `revocable`, `tx_hash`; 301 stores `source_srid`; 305 stores `engine_version`.
- Design 383 (list properties) and 398 (single record) return none of them.
- Design 348 says of an onchain record "the transaction is the proof", and goal 4 (90) is independent verification. The transaction hash is not returned. Recomputing an EAS UID needs `expiration_time`, `ref_uid` and `revocable`.
- Design 290 gives schemas a `rules_version`; records have only `engine_version` (305), while 412 reprocesses "after an engine or rule-set upgrade". Which records were judged under which rule set cannot be told.
- **Smallest fix:** add the four attestation fields to the single-record response; say whether `rules_version` is part of `engine_version`.

### B10. `signature_status` cannot be filtered for its null value

- Design 304: "null for onchain records". Design 387 lists `signature_status` as a filter with no way to ask for null.
- **Smallest fix:** say `type=onchain` is how to ask.

---

## 4. Stale or inaccurate

### Inside the design

- **S1. Heading.** Design 254: "**Rules that wait on decisions**". All five bullets under it read "decided by the user". Fix: rename.
- **S2. Heading and column.** Design 479: "## 17. Open decisions from the 2026-11-18 review"; 485: column "Claude's recommendation" whose every cell begins "**Decided by the user**". Design 8 and 4 say all nine are settled. Fix: rename both.
- **S3. A user decision filed under "not decided by the user".** Design 68: "Added by Claude, not decided by the user:" and, in that list, 72: "**Decided by the user, 2026-11-18 (O1):** the index does not verify those packages itself in v1." Fix: move 72 above 68.
- **S4. Hedge left from before D7.** Design 243: "`unsupported_srs`, which affects neither flag unless the compliance rules say otherwise". D7 is answered (554: "still compliant"). Fix: delete the clause.
- **S5. Left from before O4.** Design 271: "plus whatever O4 adds." O4 is decided; O5's types are also missing from the sentence. Fix: name them or point at 256 to 259.
- **S6. Left from before O8 and D1.** Design 260: "Others decide `location_valid`, and therefore what is served" (now: what is served by default). Same line: "`compliant` is true for at most 33 records". With D1 to D8 answered the measured number is 33, not a bound.
- **S7. Left from before O2.** Design 135: "The service is long-running (schedulers, a child process)". Under O2 (209) there is no standing child process.
- **S8. Diagram.** Design 165: engine label "decode, classify, map, validate, verify". `verify` is v2 (66, 72); the other v2 parts of the diagram are marked.
- **S9. "both write routes".** Design 63: "so both write routes move out of v1." Design 66 moves three POST routes.
- **S10. Garbled step.** Design 446: "offchain intake, `/v1/attestation/check` schema registration and `verify-offchain`." A comma is missing after `check`.
- **S11. "exactly three reasons".** Design 367: "a submission is refused for exactly three reasons". Step 1 (360) also refuses on body size and rate limit.
- **S12. Section 18 does not list all of Claude's calls.** Design 563: "Each is marked **(my call)** where it appears." Marked inline and in neither list: 71 (EAS Scan's offchain attestations in v1), 97 (no `/api/v0` compatibility), 192 (advisory locks), 222 (do not trust `decodedDataJson`), 229 (lower-cased addresses), 324 (record count and filter on the schema list), 332 (rate limit on registration), 346 (`chain_mismatch`), 356 (unwrapped body), 385 (`datetime` filters on `time`), 389 (`updated_since`), 398 (ambiguous-UID error), 421 (GraphQL deferred), 425 (all of section 11). Design 8 says these are "unreviewed", so the text is consistent, but a re-approver has no list of them. `updated_since` is the mechanism O8 and the ETL rest on. Fix: add them to the second list.
- **S13. An unsaved review is cited as done.** Design 4: "an adversarial review of the revision was then run and its findings folded in." Design 483: "summarised in the conversation that produced it, not saved as a file." Nothing in the repository supports the claim. Fix: say so in line 4, or drop it.
- **S14. "every supported chain".** Design 17: "records come from every supported chain". Under O6, three supported chains have no endpoint and three returned 502 (526 to 534). `README.md` 6 repeats it.

### Numbers (recomputed; see section 6)

- **N1.** Design 51: "no indexable schema mixes names (26 are `0.2`, 7 are `0.1`, 17 are `legacy`)". Those are schema-chain rows (50). Distinct indexable schemas are 33: 15, 7 and 11. Fix: say "rows" or give 15, 7, 11.
- **N2.** Design 502: "`geojson-feature`, and a single Feature under a GeoJSON type | 2". `tally.tsv` has one such record (`geojson-feature`, Celo). The other Feature is under `DecimalDegrees<string>` and is counted in row 508. Design 256's "341 hold GeoJSON" is 340 + 1, which agrees with 1.
- **N3.** Design 491 (O5): "`DecimalDegrees<string>` (322 records), `DecimalDegrees` in `bytes` (5), and 0.1 `decimalDegrees` (17)." It leaves out 15 `DecimalDegrees<string>` pairs held in `bytes` (schema `0xd928da08`), which the same rule governs. Design 258's "279 get no geometry" covers schema `0xba4171c9` only; across all O5 types I count 307 (279 + 10 + 5 + 13), plus the two `0,0` pairs.
- **N4.** Design 548 and draft 185: "All eight schema-chain pairs found with a non-string `location` are legacy generation". `indexable.tsv` has seven indexable pairs (six schemas). The eighth, `0x5a50d5b3`, has no `srs`, is not indexable, and so has no generation.
- **N5.** Report 232: "Zero means unset: `event_time` is null (34 records)." `tally-summary.txt` and my count from `samples.ndjson` both give 20 zero values on indexable schemas. Design 262 points at this passage as the rule "recorded in full".
- **N6.** Compliance draft 267: "only the 23 Sepolia records on schema `0x7e142d0c…`" would be compliant. Design 260 and report 58 say 33, on five schemas (29 + 1 + 1 + 1 + 1 in `tally.tsv`). The draft's figure is from the older crawl and was not updated.

### Other documents against the design

- **R1. `README.md` 12:** "**Status: design approved, nothing built yet.**" Design 4: "The revision as a whole has not been re-approved."
- **R2. `docs/README.md` 3 and 7:** "Nothing here is approved for building" and "Approved design for the service: a schema-agnostic Location Protocol index with offchain intake". The two lines disagree with each other, and offchain intake is v2 (design 66).
- **R3. `README.md` 10:** "uses the `location_protocol` Dart library, compiled to a native engine, for everything protocol-specific." Design 115: "Of the library, only `SchemaField` was reusable in the spike"; 7.4 writes the parser, classifier, validation and verification in the engine. Overstated.
- **R4. `README.md` 5:** "Each attestation's location becomes a geometry". Not for `address`, the 307 order-unknown pairs, the 19 `EPSG:3857` records, or any record that is not location-valid.
- **R5. `GLOSSARY.md` 61 to 62:** "**Canonical fields**: The Location Protocol base fields of a record". Design 228 puts `event_timestamp` among the canonical fields, and 262 calls it an optional composable field "beyond the four base fields".
- **R6. `GLOSSARY.md` 67 to 68:** "**Issue**: One finding about a record's values". `engine_error`, `unfetchable_data` and `chain_mismatch` are not about values.
- **R7. Compliance draft 4:** "answered every decision in section 4 on 2026-11-18, each as recommended". D21 was answered differently from its recommendation (draft 233: "Answered for now ... **The spec will change**"), and `https` in D4 "remains Claude's call" (149).
- **R8. Compliance draft 12:** "**(inferred: the design does not say which rule set decides location-valid)**". Design 260 now says it.
- **R9. Rules-vs-data report 16 and 228:** "a proposed rule for `event_time`" and "**Proposed rule (decided by the user, 2026-11-18; not yet in the design doc)**". It is in the design (262 to 269).

### The spec-and-library-changes list, row by row

Rows not named here agree with the draft and the design.

- **X1. Missing: ProofMode writes bare `geojson`.** Changes list 119 to 122 names four ProofMode points and omits the location type. Report 140: "`geojson` ... 501 ProofMode". Design 237: bare `geojson` is "location-valid but not compliant". Fixing `lpVersion` alone leaves 501-style records not compliant. The user's stated aim (design 547) is that ProofMode's attestations be "spec compliant".
- **X2. Missing rows for D13, D23 and D2.** D13 (field order and extra fields) and D23 (exact, case-sensitive names) are both "**(inferred)**" in the draft (50, 42) because the spec does not say; they belong in table 1.3 by that table's own test ("the spec text is silent"). D2 (draft 128: "There is no final 0.2.0 tag") implies tagging one; S3 covers the version string only.
- **X3. L1 and L2 status.** See C6.
- **X4. S2 listed as "Decided".** Changes list 14: "**Decided:** the user said they will make this change." Design 549: "**D21 (direction given, detail open).** The user intends to change the spec". Stronger than the source.
- **X5. S10 adds a rule the design does not carry.** Changes list 55: "and that EWKT with an `SRID=` prefix is not accepted." Draft 219 marks that "**(inferred)**". Design 557 (D18) does not mention EWKT, so the engine rule and the spec suggestion differ.
- **X6. S11 loses "after trimming".** Changes list 56: "An `address` must be non-empty (D19)" with the fix "Add `minLength: 1`". D19 (draft 223, design 557) is "non-empty after trimming"; `minLength: 1` passes a string of spaces.
- **X7. Section 1.2 overstates the axis order.** Changes list 37: "The legacy records put latitude first." Report 200: latitude first "fits the one `int40[]` record"; the other 24 are `[28377200,81570700]`, which fits either order (`tally.tsv`: "either-order-fits").
- **X8. Section 2.3 omits the schema classifier.** Design 278 (7.4 item 2): "A schema classifier (indexable, generation, problems)". Design 114: the library has "no schema classifier". L9 to L13 do not list it.
- **X9. S15 presents spec text as a decision.** Changes list 60, "Decision" column: "`event_timestamp` is integer Unix seconds." That is the spec's definition (draft 201), not something the user decided; the user's decision (O9) is to infer the unit.

---

## 5. Minor

- **M1.** Design 402: `GET /health` reports "whether the engine binary answers `info`"; design 209 says "no health reporting". Probably different senses; one word would settle it.
- **M2.** Design 266 leaves "The exact floor and margin" to the builder; section 14 (451 to 461) does not list it. Section 18 (579) does.
- **M3.** Design 294: for a schema that stops being indexable, "syncing stops" and its records are "still served as before". The revocation sweep covers "indexable schemas" (350), so those records stop receiving revocations. Not stated.
- **M4.** Design 123, 487: "one-off check", "Each was checked with the EAS SDK" where the glossary's word is "verify" (glossary 21: avoid "check"). Carried over from cold-read finding L1.
- **M5.** Design 300: "`lp_version`, `srs`, `location_type`, `event_timestamp` (text, as attested)". It is unclear whether "(text ...)" covers all four or only the last.

Sections 1.1, 2 (apart from S3), 2.2, 5, 9.1, 10.3, 10.4, 11, 12, 15 and 16: no fault found.

**Cold read:** its contradictions C1 to C21, questions Q1 to Q12 and scope items D1 to D7 are addressed in the revision. What remains of it: part of Q1 (B7 here), part of Q2 (B1 here: which issue a schema-level failure puts on the record), and L1 (M4).

**Offchain verification:** `result.ndjson` supports design 122 to 123 as written (26 of 26; 25 version 2 and 1 version 1; 21 + 2 + 2 + 1 by schema; both Base Sepolia domains `1.4.1-beta.3`). The design states the limits itself.

**RPC note:** agrees with design 477 and 492 (7 attestations, four chains without endpoints, 21 chains).

---

## 6. What was recomputed

| Claim | Where | Result |
|---|---|---|
| 1,742 fetched, 1,703 indexable, 135 undecodable, 1,568 decoded | design 124, 127 | Confirmed (`samples.ndjson`, `tally-summary.txt`). |
| `srs` counts 914, 514, 67, 40, 19, 14 | design 126 | Sum to 1,568. Confirmed by group in `tally.tsv` for 3857 (19), `gps` (40), `WGS84` (14), CRS84 (67), URN (514). |
| 19 location-type strings | design 125, 256 | Confirmed: 20 distinct values, one a misplaced location. |
| `1.0.0` on 548 | design 128 | Confirmed (514 + 24 + 10). |
| 33 compliant candidates | design 260 | Confirmed (29 + 1 + 1 + 1 + 1). |
| 340, 15, 53, 22, 25, 2, 1 in the O4 table | design 501 to 508 | Confirmed, except the Feature row (N2: 1, not 2). |
| 432 = 341 + 91; 77% of Base mainnet | design 256 | Confirmed (326 of 423). |
| 321 pairs: 39, 3, 279; 97 of the 279 on Base | design 258 | Confirmed. |
| 54 `gps`/`WGS84` records, all GeoJSON points | design 251, 489 | Confirmed. |
| 26, 7, 17 by generation | design 51 | Rows, not schemas (N1). |
| Eight non-string pairs | design 548 | Seven indexable (N4). |
| 527 millisecond values, 11 bare `timestamp` values | report 226, 235 | Confirmed. |
| 34 zero timestamps | report 232 | 20 (N5). |
| 449 of 513 ProofMode records | design 269 | 513 rows in `proofmode-time-gap.tsv`; the 449 split was not recomputed. |
| 26 of 26 packages verify | design 123 | Confirmed from `result.ndjson`. |
| 21 chains in the library; Base Sepolia present | design 492 | Confirmed in `location-protocol-dart` at `1549d7d`. |
| "Location schemas there" per chain | design 514 to 530 | Match `indexable.tsv` for the eight crawled chains. |
| 106 ms per 30 items | design 207 | 30 × 3.5 ms = 105; consistent with 134. |

---

## 7. Uncertain

- **U1. The ProofMode fixture's chain.** Design 132: "A ProofMode offchain attestation supplied by the user (Sepolia, schema `0xde87be8a…`)". The only offchain rows found on that schema are on Base Sepolia (122). It may simply not be on EAS Scan. The fixture file would settle it.
- **U2. WKT axis order.** Design 241: "GeoJSON and `wkt` are longitude first". Compliance draft 85 (wkt row): "coordinates are in that SRS **(inferred)**", which for an EPSG:4326 identifier formally means latitude first. D8 names only `geojson-*` and `coordinate-decimal+lon-lat`. The user saying whether D8 extends to `wkt` would settle it.
- **U3. User attributions with no document behind them.** Design 245 ("PostGIS reprojects ... (decided by the user)"), 307 ("Both are returned on every record (decided by the user, 2026-11-18)"), 383 (`issues` on every record). None is contradicted; none can be checked against the review files. The user would have to confirm.
- **U4. Three claims in the changes list that need the network.** "closes issue 12" (changes 29), "The pull request's test plan already names this as a possible follow-up" (49), "Open as spec issue 7" (58). Not checked.
- **U5. v2 back-verification.** Design 346: in v2 "each becomes `verified` or `failed`". Design 365 only verifies on resubmission. Whether v2 sweeps the stored packages is not stated; it may be deliberate deferral.

---

## 8. Count and verdict

| Rank | Findings |
|---|---|
| Breaks a user decision | 2 (A1, A2) |
| Contradiction | 9 (C1 to C9) |
| Builder blocked | 10 (B1 to B10) |
| Stale or inaccurate | 38 (S1 to S14, N1 to N6, R1 to R9, X1 to X9) |
| Minor | 5 (M1 to M5) |
| Uncertain | 5 (U1 to U5) |

**Verdict.** The document is not fit to be re-approved as it stands. No user decision has been reversed outright: the nine decisions and the 24 spec answers are each recorded, and the reversal on location-valid records (O8) was carried through sections 1.2, 7.3, 10.1, 10.2 and the glossary with only one leftover (C3). What blocks approval is narrower. Two decisions are weakened in passing: O6's "listed with syncing off" has no route that does it (A1), and D12 lost its "compliant only" scope while section 7.3 now implies the opposite (A2). Two user decisions, D16 and O3, meet in a case the design does not resolve (C1). And the diagnosis feature the user asked for in O8 rests on issue codes that are never listed (B1) and on a filter that returns nothing by default (B2). The remaining builder gaps (B3 to B8) are each one or two sentences to close, and the stale text is mechanical. Most of the fixes are small edits; A2, C1, C5, B1 and B4 need an answer from the user or a deliberate call first. The companion files need the same pass: both READMEs misstate the status, and the spec-and-library list omits the change ProofMode most needs (X1).

---

## 9. What was done about these findings

Added by the session that maintains the design, on 2026-11-18, after the review above was written. The review text itself is unchanged.

- **Fixed in the design:** A1, A2, C1 to C4, C7 to C9, B1 to B10, S1 to S14, N1 to N4, M1 to M5, and U5. Where a fix needed a choice, it is marked **(my call)** in the design and listed in its section 18 as not yet reviewed by the user. The larger ones: the issue-code table (B1), the general `srs` resolution rule (B4), which types are range-checked (C1), the new O4 row for a text pair under `coordinate-decimal+lon-lat` (A2), and the single rule for an offchain record's chain (C9).
- **N3 was fixed differently.** A recount for this pass did not reproduce the review's 307, nor the report's 17 for `decimalDegrees`, so the design now gives only the tally for the main legacy schema (39, 3 and 279 of 321) and says the other schemas were not tallied the same way.
- **C5:** the design now says the user confirmed "legacy is never compliant" by answering D3 as "never compliant, like legacy". The user then confirmed it directly.
- **C6, X1 to X9:** fixed in the spec-and-library-changes list. **R2, R5 to R9, N5, N6:** fixed in `docs/README.md`, the glossary, the compliance draft and the rules-vs-data report.
- **Not changed:** `README.md` (R1, R3, R4, and the same wording as S14). Its text was chosen by the user, so these are raised with the user instead.
- **U1** is settled: the fixture's signed domain names Sepolia (chain id 11155111), as the design says. It is simply not among the rows EAS Scan returned.
- **U4** is settled: pull request 13's description says it closes issue 12 and names the pattern follow-up in its test plan, and issue 7 is open (checked with the GitHub CLI on 2026-11-18).
- **U2** is settled by the user: D8 does not extend to `wkt`, whose axis order follows the `srs` (latitude first under EPSG:4326). The design's section 7.3 is changed to match.
- **U3 is open.** The three attributions were made in conversation with the user and have no document behind them.

