# Adversarial review 3 of the location index API design

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-18
**Reviewed:** `docs/design/2026-11-17-location-index-api-design.md` at commit `f0d9a04` (647 lines, read in full), against `GLOSSARY.md`, `README.md`, `docs/README.md`, the compliance rule draft, the spec-and-library-changes list, the rules-vs-data report and its data files, and review 2 with its section 9.
**Stance:** fault-finding only. No file other than this one was changed. No network requests were made. The repository state matched the handoff: `main` at `f0d9a04`, clean, two commits ahead of `origin/main`.

**What this review was for.** Review 2's fixes were applied in one pass with no read-through, and four user decisions came after it. This review checks those fixes and decisions. It does not repeat findings that review 2 raised and that are now fixed.

"Design" with a line number means the design file. Ranks, most serious first: **breaks a user decision**, **contradiction**, **builder blocked**, **stale or inaccurate**, **minor**. The user's decisions (design section 17, and the first list of section 18) are treated as fixed.

---

## 1. Breaks a user decision

### A1. The broken-engine rule blocks a schema on one bad attestation, which the approved rule exists to prevent

- Design 205 (approved call, section 18 first list): "Every source item becomes a record, whatever the engine does" and "Without this rule a single bad attestation would either be lost or block its schema's sync for good."
- Design 206 (unreviewed call): "If every item of a batch fails when sent singly ... the fault is the engine's. The run stops for that schema, nothing is stored, the cursor does not move".
- A batch is a page (design 372). A page of one item is the normal case for a schema that gains one new attestation between runs, and step 2 of section 9.2 halves pages down to one. If that one item makes the engine fault, "every item of the batch" has failed, so the run stops and the cursor stays. Every later run fetches the same item and stops again. That is the outcome 205 says cannot happen.
- The same holds for any short page whose items are all bad (two bad attestations created together).
- **Smallest fix:** decide the engine is broken from something that does not depend on the batch, for example: the engine fails `info`, or fails a known-good item, before the run is stopped. Otherwise store the `engine_error` records.

---

## 2. Contradictions

### C1. "Canonical field" where "base field" is meant, and the literal reading breaks D14

- Design 230: "`canonical`: `lp_version`, `srs`, `location_type`, `location`, and `event_timestamp` when the schema has an integer field named ..." and, in the same bullet, "A canonical field typed as something other than `string` is recorded as a schema problem."
- Design 288: `schema_problem` covers "a base field that is not `string`" and affects `compliant`.
- `event_timestamp` is canonical (230; glossary 61 to 62, changed in the last commit) and is an integer by its own definition. Read literally, every schema with a timestamp has a schema problem, and its records are not compliant. That contradicts D14 (design 578: "Optional composable fields do not affect `compliant`") and would make 32 of the 33 compliant records not compliant (their schemas have `uint256 eventTimestamp`).
- The sentence was right before the glossary fix for R5 widened "canonical"; the two fixes were not reconciled.
- **Smallest fix:** change "A canonical field" to "A base field" in 230.

### C2. A Feature under bare `geojson`: line 240 says not location-valid, the O4 decision says unwrap

- Design 240 (my call): bare `geojson` "admits `Point`, `LineString` and `Polygon` ... any other GeoJSON type under it is not location-valid".
- Design 262 and 533 (decided by the user, O4): "a single GeoJSON Feature under a GeoJSON type, which is unwrapped".
- A Feature's GeoJSON type is `Feature`. If bare `geojson` is "a GeoJSON type", the two lines give opposite outcomes for the same record.
- **Smallest fix:** add to 240 "apart from a single Feature, which is unwrapped first (O4)".

### C3. The issue table does not meet its own invariant

- Design 278: "every false flag is explained by at least one issue."
- Cases where `compliant` is false and no listed code applies:
  - **An unwrapped Feature under a compliant type.** Design 528: "none of these is compliant", and D15 (590) requires the RFC 7946 geometry structure. A 0.2 record with `geojson-point` holding a Feature is location-valid, not compliant, and has no issue. `location_not_json_text` (294) does not fit: the value is JSON text.
  - **A non-URI `srs` that is not `EPSG:n` and not free text.** D6 (587) says "every non-URI `srs` value is not compliant", and the draft names `CRS:84` (draft 155). `deprecated_srs` (290) is "the shorthand `EPSG:n`" only. `srs_not_an_identifier` (291) is "neither a URI, a URN nor the shorthand"; `CRS:84` and `OGC:CRS84` parse as URIs with a scheme, as the draft itself notes for `EPSG:4326` (draft 147).
  - **A URI with another scheme**, such as `ipfs://…`. D4 allows `http`, `https` and `urn` only (576). It is "a URI", so 291 does not apply, and nothing else does.
- Related, in the same rows: design 250 says of `srs` resolution "Anything else is `unsupported_srs`", while 295 raises that code only when "the `srs` is well formed". For `srs = "foo"` or an empty string the two lines disagree on whether the record gets the code.
- **Smallest fix:** widen `deprecated_srs` to any `authority:code` shorthand; define `srs_not_an_identifier` as "fails the D4 rule and is not shorthand"; add a code for a location-valid value that is not the type's geometry form, or state that `location_not_json_text` covers it; make 250 and 295 say the same thing.

### C4. "Not range-checked" meets the new WKT rule, and a provably mis-ordered WKT gets a geometry

- Design 257 (my call): "GeoJSON and `wkt` coordinates are not range-checked, because their valid range depends on the `srs`".
- Design 244 (decided by the user): for `wkt` under an EPSG:4326 identifier "the coordinates are latitude then longitude".
- Design 263 (decided by the user, O5): for text pairs, a value above 90 "must be the longitude", and the engine acts on that.
- `POINT(-122.4 37.7)` under `EPSG:4326`, the most common way to write WKT, is read as latitude -122.4. Nothing rejects it: the record is location-valid and gets a geometry with a latitude outside ±90, which goes into `geom` as it is (4326 to 4326 is no transform). The reason given in 257 does not hold once the `srs` has resolved to 4326 or CRS84, where the range is known. The same holds for GeoJSON `[500, 100]` under CRS84.
- The rules-vs-data report counted validity with the range check (report 254), so the measured counts in the design assume a check the design now says is not made.
- **Smallest fix:** say what happens to a GeoJSON or `wkt` value whose coordinates are out of range for a degree-based `srs`: not location-valid, or location-valid with no geometry and an issue. This needs the user's answer, since it applies their WKT decision.

### C5. The single rule for an offchain record's chain breaks the sweep, the refetch and the record's key

- Design 376 (my call, the fix for review 2's C9): "Their chain is the chain id in the package's signed domain ... If that differs from the chain of the EAS Scan endpoint the package came from, the record gets the issue `chain_mismatch`".
- Design 380: "A sweep per chain asks EAS Scan for attestations on stored schemas ... and updates the matching records". Records are unique on `(chain_id, uid)` (328). A record stored under chain B but reported by chain A's endpoint is not matched by `(A, uid)`.
- Design 370: "A reprocess fetches such a record's data again". No column records which endpoint a record came from, so a mismatched record cannot be refetched.
- An `unfetchable_data` or `engine_error` record of an offchain item has no readable package, so it can only be stored under the endpoint's chain. When a later reprocess succeeds, the rule moves it to the domain's chain: its key and its feature id (`{chainId}:{uid}`, 412) change, or a second record appears.
- No real package is mismatched (376: "All 26 real packages name their endpoint's chain"), so this costs nothing today, but the rule as written cannot be built consistently.
- **Smallest fix:** either keep the record under the endpoint's chain in v1 and let `chain_mismatch` carry the domain's chain, or add a column for the endpoint chain and say the sweep and refetch use it.

---

## 3. Builder blocked

### B1. `process` does not return the signed domain's chain

- Design 188: the source builds the source item, including `chainId`, and "knows nothing about ... EAS encodings".
- Design 221 (`process` result): "`dataHex`, `signedPackage` ..., `canonical` fields, `extras`, `geometry` with `geometry_srid`, `event_time`, the two flags and `issues`". No chain.
- Design 376 needs the package's domain chain to choose the record's `chain_id`, and needs to know whether that chain is supported. Only the engine reads the package (190), and it holds no chain list (207).
- `verify-offchain` returns `chainId` (222), but that command is v2.
- **Smallest fix:** add the domain's chain id to the `process` result for a package, and say Node decides "supported" from the `chains` table.

### B2. "When PostGIS knows that SRID" cannot be decided by the engine, and a failed transform has no outcome

- Design 250: an EPSG code "resolves to SRID `n` when PostGIS knows that SRID ... Anything else is `unsupported_srs`."
- Design 207: "The engine is stateless." It has no database. Design 190 makes the engine the only component that understands the protocol, and `issues` is part of its result (221).
- So for `urn:ogc:def:crs:EPSG::99999` the engine returns a geometry with `geometry_srid` 99999, and `ST_Transform` fails inside the transaction that upserts the page and advances the cursor (373). One such record blocks its schema.
- The same failure can come from a known SRID with coordinates outside the projection's domain, which is reachable because GeoJSON and `wkt` are not range-checked (257).
- **Smallest fix:** say who raises `unsupported_srs` (Node, after asking PostGIS, as the one stated exception; or the engine from a list of SRIDs passed in), and that a transform error stores the record with no geometry and an issue.

### B3. WKT axis order has no rule for `gps` and `WGS84`, and "the order it knows" is not a list

- Design 244: under an EPSG:4326 identifier latitude first, under CRS84 longitude first; "For `wkt` under any other `srs`, the engine uses the order it knows for that system (x then y for `EPSG:3857`) and otherwise derives no geometry".
- Design 256 (decided by the user, O3): `gps` and `WGS84` are "read as WGS84, and the geometry is derived". Neither is an EPSG:4326 identifier or CRS84. The design does not say which order a `wkt` value under them has; if the answer is `axis_order_unknown`, that goes against O3's "get a geometry".
- "The order it knows for that system" names one system. EPSG axis order is not in PostGIS's `spatial_ref_sys` in a usable form, so the builder cannot derive the rest.
- Design 257 states the O3 rule for the string `EPSG:3857` only. Whether `http://www.opengis.net/def/crs/EPSG/0/3857` and the URN form get the same degree test is not said.
- **Smallest fix:** one line each: the order for `wkt` under `gps` and `WGS84`; "the engine knows 3857 only" (or the list); "the degree test applies to any form that resolves to 3857".

### B4. What a reprocess does when the engine faults on a record it once processed

- Design 205: an `engine_error` record has "null canonical fields, both flags false". Design 442: reprocess re-runs `process` "after an engine or rule-set upgrade".
- Not stated: whether a fault during reprocess overwrites a good record with an `engine_error` one (which then moves `updated_at` and reaches every `updated_since` consumer), or leaves the stored result. Nor whether the broken-engine rule (206) applies to a reprocess run.
- **Smallest fix:** one sentence in 10.3.

### B5. The revocation cursor compares time alone

- Design 368 makes a point of comparing the `(timeCreated, id)` pair, because comparing the time alone skips attestations "created in the same second".
- Design 380: the sweep asks for "`revocationTime` after the chain's revocation cursor". It is a time alone, with no tie-break and no paging rule, so the fault 368 avoids is present here. A revocation that EAS Scan indexes late, with a `revocationTime` before the cursor, is never seen.
- **Smallest fix:** state the cursor pair and paging for the sweep, or have the sweep re-read an overlap window.

### B6. Whether a record carries every issue that applies, or the first

- Design 278 requires "at least one issue" per false flag. Design 343 says `issues` "names each problem with its field".
- A legacy record with `EPSG:4326` and bare `geojson`: does it carry `generation_not_compliant` alone, or also `deprecated_srs`, `deprecated_location_type` and `invalid_lp_version` (its `lp_version` is null, which "is not `0.2.0`", 289)? `issue=deprecated_srs` returns 914 records one way and far fewer the other. The codes are public API (278).
- **Smallest fix:** say "every issue that applies", or say which checks are skipped for a generation that is never compliant.

---

## 4. Stale or inaccurate

### Inside the design

- **S1. Section 18's approved list still states the rule the user replaced.** Design 602: "axis order comes from the location type (7.3)". Design 244 now takes the `wkt` order from the `srs`, by the user's decision. Fix: add "except `wkt`".
- **S2. `axis_order_unknown` is raised in a case its table row omits.** Design 297: "A text pair whose order the numbers do not prove (O5)." Design 244 also raises it for `wkt` under an `srs` whose order the engine does not know. Fix: add the second case to the row.
- **S3. "Nine" where there are now ten compliant types.** Design 532: "every type string is compared without regard to case, the spec's nine included; compliance still needs the exact spelling". `coordinate-decimal+lat-lon` is the tenth and is read the same way. Design 261's "designed for the nine spec types" is history and reads correctly. Fix: "the ten compliant types included".
- **S4. Goal 1 names the wrong set of chains.** Design 88: "every indexable schema on every configured chain." All 21 supported chains are configured (316); three are not synced. Review 2's S14 fixed the same wording at line 17. Fix: "every synced chain".
- **S5. A claim about two types that the data does not support.** Design 263: "`DecimalDegrees<string>` is used with both orders on the same schema, and the same holds for `DecimalDegrees` pairs in `bytes` and the 0.1 `decimalDegrees`". In `tally.tsv` the five `DecimalDegrees` pairs all fit either order, and `decimalDegrees` has 4 provably latitude first and none longitude first (report 37: "looks consistent"). The rule applies to them by the user's decision; the stated reason does not. Fix: "the same rule applies to".
- **S6. Where `issue=<code>` changes the default is said in one place of four.** Design 417 says `issue` makes `location_valid` default to `any`. Design 42, 418 and 525 (O8) state the default with no exception, and glossary 47 says "unless the caller asks for it". Fix: add the clause to 418.
- **S7. "Enabled" survives in O6.** Design 523: "is enabled for syncing". Design 630 says "`synced` replaces `enabled`". The meaning is clear; the word is the old one.
- **S8. Two unmarked calls.** Design 316: "The signing domain's version is taken from the package, not from a table". Design 588: "It is range-checked like its sibling (D16), latitude first", which follows a sentence attributed to the user and was not part of what the user said about the type. Neither is marked **(my call)** or listed in section 18.

### Numbers (recomputed; see section 6)

- **N1. The "unresolved" text-pair count resolves, and the design's hedge is wrong.** Design 263: "The other schemas using these types were not tallied the same way, so the total without a geometry is somewhat higher." They were tallied the same way, in `tally.tsv`. Review 2's 307 is 279 + 10 + 5 + 13 and reproduces from that file. The report's 17 for `decimalDegrees` also reproduces. The recount that gave 45 counted the 28 `decimalDegrees` pairs on schemas that are not indexable (`0x70c5eb2c` 27, `0x2664864f` 1): 17 + 28 = 45. Section 9 of review 2 ("N3 was fixed differently") rests on that miscount.
- **N2. 279 should be 278 under the design's own edge rule.** Design 263: "a pair whose two values are equal ... gets a geometry" and "279 get no geometry". One of the 279 is `"88.3791706, 88.3791706"` (Sepolia, `0xba4171c9`), which the equal-values rule gives a geometry. So on the main legacy schema 278 pairs get none, and across every O5 type the total is 306 (278 + 10 + 5 + 13). With a geometry: 39 + 3 + 2 equal pairs on the main schema, 3 + 1 + 1 equal in `bytes`, 4 on 0.1.

### Other documents against the design

- **R1. `README.md` 12:** "**Status: design approved, nothing built yet.**" Still wrong: design 4 says the revision "has not been re-approved". Reported again as the handoff asks; not edited.
- **R3. `README.md` 10:** "uses the `location_protocol` Dart library ... for everything protocol-specific." Still overstated against design 116 and 7.4.
- **R4. `README.md` 5:** "Each attestation's location becomes a geometry". Still not true of `address`, the 306 order-unknown pairs, the 19 `EPSG:3857` records, or any record that is not location-valid.
- **R10. `README.md` 3 and 6:** "across every supported chain" and "gathered from every supported network". Under O6 three supported chains are not synced. Same wording review 2 raised as S14.
- **R11. Compliance draft, more "nine" than the one known line.** The handoff notes draft 89. Also stale: draft 42 ("Exactly one of the nine identifiers"), the heading at 73 ("the nine types"), and 266 ("not one of the nine identifiers"). The table in 2.1 has no row for `coordinate-decimal+lat-lon`, so its value rule and range check are stated only in the D10 answer (179). Design 592 says the draft "records the same answers under each decision"; its rule tables do not.
- **R12. Glossary has no entry for "supported" or "synced" chain.** The design now rests on the distinction (316, 388, 430, 523). `AGENTS.md` makes the glossary the source of terms.

### The spec-and-library-changes list

Rows not named here agree with the design and the draft. Review 2's X1 to X9 and C6 are fixed as its section 9 says.

- **X10. Section 1.2 now overstates the other way.** Changes list 40: "Of the 25 real records, one fits only latitude first; the other 24 hold a value that fits either order." The one `int40[]` record is `[40712800,-74006000]`; scaled, both 40.71 and -74.01 are within ±90, so it fits either order too. `tally.tsv` marks all 25 "either-order-fits". This is the correction made for review 2's X7. Fix: "all 25 fit either order; one is recognisably New York, latitude first".
- **X11. S8 and S12 name only the longitude-first sibling.** Changes list 56 (S8) states the range check for `coordinate-decimal+lon-lat`; S21 adds `+lat-lon` without it. Design 588 range-checks both.

---

## 5. Minor

- **M1.** Design 416: "newest first by `time`, then by `uid`." In the `all` collection a UID can exist on two chains (412 says so), so the order and any cursor built on it are not total. Add `chain_id`.
- **M2.** Design 337 lists what counts as a changed "result". `signature_status` is not in it, so a v2 change from `not_verified` to `verified` does not move `updated_at`. v2 only.
- **M3.** Design 298 (`lon_lat_type_with_lat_lon_srs`) covers a longitude-first type under EPSG:4326. Now that `coordinate-decimal+lat-lon` is compliant, the mirror case (a latitude-first type under CRS84) has no stated outcome.
- **M4.** Design 205: an `engine_error` issue is "carrying the code", but the issue shape (235) is `{code, field, affects, message}` with `code` already `engine_error`. Where the `LP_*` code goes is not said.
- **M5.** Design 324 handles a stored schema that stops being indexable. A rule set that widens what is indexable is not handled: schemas that were not indexable are not stored (324) and the discovery cursor (316) has passed them.
- **M6.** Design 512 lists the review reports and omits the spec-and-library-changes list, which O7 produced.

Sections 1.1, 2, 2.2, 5, 10.3, 10.4, 11, 12, 13, 15 and 16: no fault found.

---

## 6. What was recomputed

From `samples.ndjson`, `indexable.tsv`, `tally.tsv`, `tally-summary.txt` and `proofmode-time-gap.tsv`, with a throwaway script that was not saved to the repository.

| Claim | Where | Result |
|---|---|---|
| 1,742 fetched, 1,703 indexable, 135 undecodable, 1,568 decoded | design 125, 128 | Confirmed. |
| 50 indexable rows: 26, 7, 17; 15, 7, 11 distinct schemas | design 51 | Confirmed (33 distinct). |
| 19 location-type strings | design 126, 261 | Confirmed: 20 distinct values, one a misplaced location. |
| `srs` counts 914, 514, 67, 40, 19, 14 | design 127 | Confirmed. |
| `1.0.0` on 548; 33 with `0.2.0` | design 129, 265 | Confirmed. |
| 33 compliant, on five schemas, all four base fields `string` | design 265 | Confirmed (29 + 1 + 1 + 1 + 1). Unchanged by the ten-types decision. |
| 19 `EPSG:3857` records; 54 `gps` and `WGS84`, all GeoJSON | design 256, 257 | Confirmed (2 + 2 + 15; 40 + 14). |
| O4 table: 340, 1, 1, 15, 53, 22, 25, 2 | design 532 to 540 | Confirmed. |
| 432 = 341 + 91; 326 of 423 on Base mainnet | design 261 | Confirmed. |
| O5: 322 as text, 15 in `bytes`, 5, 17 | design 522 | Confirmed. |
| 321 pairs: 39, 3, 279; 97 on Base | design 263 | 39 and 3 confirmed. 278 without a geometry under the equal-values rule (N2). |
| Total without a geometry "somewhat higher" | design 263 | 306 by the design's rule; 307 by `tally.tsv`'s grouping (N1). |
| Seven indexable pairs with a non-string `location`, six schemas, all legacy | design 264, 581 | Confirmed. |
| 26 offchain rows: 21, 2, 2, 1 | design 123, 124 | Confirmed by schema and chain. |
| 20 zero timestamps; 11 bare `timestamp` values on two schemas | report 232, 235 | Confirmed. |
| 449 of 513 ProofMode records before 2026-10-02 | design 274 | Confirmed (449 and 64). |
| "one fits only latitude first" | changes list 40 | Not confirmed (X10). |

Not recomputed: the offchain verification results, the chain probes in the O6 table, and anything that needs the network.

---

## 7. Uncertain

- **U1. Does `issue=<code>` changing the default fit O8?** O8 as recorded (525) is "`location_valid` (`true` by default, `false`, `any`) and `issue=<code>`". Design 417 makes the default `any` when `issue` is given. It serves the purpose O8 names, and it is listed as unreviewed (620). It changes a default the user set, so it needs the user's yes.
- **U2. S21 and S22 are marked "Decided" in the changes list.** The list's own key (changes 14) reserves that for "the user said they will make this change". The design records that the user decided how the index judges these records (588, 244), not that the spec will change. If the user said so in conversation, the rows are right. This is the same class as review 2's X4.
- **U3. L16 attributes an intention to the user.** Changes list 101: "the user intends to use the geobase package for them." No document supports it. Same class as the three open attributions in review 2's U3, which remain open.
- **U4. Whether GeoJSON under a degree-based `srs` should be range-checked at all.** C4 above reads the missing check as a fault because of the WKT decision. For GeoJSON alone it may be a deliberate, if unreviewed, choice (622).

---

## 8. Count and verdict

| Rank | Findings |
|---|---|
| Breaks a user decision | 1 (A1) |
| Contradiction | 5 (C1 to C5) |
| Builder blocked | 6 (B1 to B6) |
| Stale or inaccurate | 18 (S1 to S8, N1 and N2, R1, R3, R4, R10 to R12, X10, X11) |
| Minor | 6 (M1 to M6) |
| Uncertain | 4 (U1 to U4) |

**Verdict.** The document is close, and not yet fit to be re-approved. Review 2's fixes were, with few exceptions, actually made: the fixes its section 9 lists were looked for while reading the design in full, and none was found missing or half-applied apart from the leftovers in section 4 (they were not ticked off one by one against a checklist); the ten-types change reached the issue table, the derivation list and D10, and the recomputed numbers hold. The faults that remain are concentrated in three of Claude's unreviewed calls, which is where the handoff expected them. The broken-engine rule (A1) undoes an approved rule in the ordinary case of a one-item page. The issue table (C3) does not meet the invariant it states, and one sentence beside it (C1) reads as making every timestamped schema non-compliant. The single rule for an offchain record's chain (C5, B1) cannot be built as written. The user's WKT decision is recorded correctly but meets an unreviewed "no range check" call (C4) and leaves the `gps` and `WGS84` case open (B3); both need the user's answer. A1, C1, C2, S1 to S7 and the numbers are one-line edits. C3, C4, C5, B2 and B3 need a decision first. The count that the handoff calls unresolved is resolved (N1): the earlier total was right, and the recount had included schemas that are not indexable.

---

## 9. What was done about these findings

Added on 2026-11-18, after the user read the review. The review text above is unchanged.

- **Fixed in the design, at the user's instruction:** C1, C2, S1, S3, S4, S5, S6, S7, N1 and N2.
- **Closed by the user as nitpicks:** R1 and R3 (`README.md`).
- **Decided by the user and written into the design** (listed at the end of its section 17):
  - A1: an `info` check before a run replaces the broken-engine rule; within a run every engine fault becomes an `engine_error` record.
  - C5 and B1: an offchain record from EAS Scan is stored under the endpoint's chain, and `process` returns the signed domain's chain id.
  - B2: Node transforms each geometry on its own and raises `unsupported_srs` or `transform_failed`.
  - C3, in part: `deprecated_srs` and `srs_not_an_identifier` are reworded so every non-compliant `srs` has a code. The unwrapped Feature under a compliant type still has no code.
  - C4 and B3: for `wkt` the `srs` decides the order, and an unrecognised `srs`, `gps` and `WGS84` are read latitude first. GeoJSON and `wkt` are range-checked to ±180 and ±90 whenever the `srs` is degree-based or not recognised, and a value that fails is not location-valid. Coordinates under a projected `srs`, such as a UTM zone, are not degree-checked and are transformed like any other. The user also decided that a geospatial library should do this work, and that the detail of the location-valid checks is scoped after this stage.
  - S2 no longer applies: `axis_order_unknown` is raised for text pairs only.
- **R4:** the user said street addresses will need a library that converts them to coordinates. It is noted in design section 17 as not yet designed.
- **Fixed in a second pass, at the user's instruction (2026-11-18):**
  - B6: a record carries every issue that applies. By the user's decision, list responses show issue codes only, the single-record route shows each issue in full, and one issue lookup table maps each code to its message (served by `GET /v1/issue/list`, Claude's call).
  - B5: the revocation cursor is the pair `(revocationTime, id)`, with a small overlap on each sweep.
  - B4: a reprocess never overwrites a good record with an `engine_error` one.
  - The Feature case of C3: new code `location_wrapped_in_feature`.
  - M1 to M6, S8, R11, R12, X10 and X11, in the design, glossary, compliance draft and changes list. M3 renamed `lon_lat_type_with_lat_lon_srs` to `axis_order_differs_from_srs`.
  - U4 is settled by the user's range-check decision.
- **Settled by the user in a third pass (2026-11-18):** U1 (the `issue=<code>` default is agreed); U2 (the user will add `coordinate-decimal+lat-lon` and the WKT axis rule to the spec, so S21 and S22 stand as "Decided"); the L16 part of U3 (`srs`-dependent checks will use `geobase` in the Dart library or a TypeScript library, not yet settled). "Canonical fields" was renamed "base fields", with the event timestamp moved out beside them. A second flag, `geometry_valid`, was added and then removed as confusing; instead the user decided that list queries return only records with a geometry by default (`has_geometry`).
- **Closed by the user:** R10 and R4 (`README.md`). For R4 the user plans a geocoding step for addresses, noted in design section 17.
- **Review 2's U3:** the user confirmed that both `ingested_at` and `updated_at` are returned on every record. The other two attributions (PostGIS does the reprojection; issues on every record) were re-decided by the user in this session. Nothing from this review remains open.
