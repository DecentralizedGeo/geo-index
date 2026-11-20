# Glossary and ADR consistency check

**Date:** 2026-11-19
**Scope:** read-only review of `GLOSSARY.md` (uncommitted), `docs/adr/0001` to `0008` (uncommitted) and `docs/design/2026-11-17-location-index-api-design.md` (at `507ca7d`). Nothing was changed.

Citations: `G:n` is `GLOSSARY.md` line n. `D:n` is the design, line n. `A1:n` to `A8:n` are ADR 0001 to 0008, line n. Research notes are cited by path where a claim was traced beyond the design.

Severity: **blocker** would mislead a spec writer; **fix** is wrong but local; **nit** is small.

Two decisions made in the glossary pass are taken as the owner's and not questioned here: "mappable" means has a geometry whether or not the record is revoked, and "invalid" means only not location-valid.

---

## 1. Contradictions between the three

### 1.1 blocker: "Compliant" still says a record is judged by its stated version

- G:115 says a record is compliant when it "fully conforms to the Location Protocol spec for its stated version: … the values meet that version's rules, and the version is a real one".
- D:635 (D1) says `"0.2.0"` is the only compliant `lp_version`. D:636 (D3) says spec 0.1 records are never compliant and "This replaces the earlier rule that a 0.1 record is judged by the 0.1 spec." D:246 says a legacy record is never compliant. D:325 and D:327 are the issue codes that enforce this.
- The design is right: D1 and D3 were accepted by the user on 2026-11-18 (D:634). The glossary wording comes from §1.2 (D:44), which predates D3 and was not updated. Spec 0.1.0 is a real version (D:119), so a reader of G:115 would conclude that a 0.1 record meeting the 0.1 rules is compliant.
- No ADR states the rule. A4:14 says "never compliant" only for mixed-generation names, which makes the gap worse (see 4.1).

### 1.2 blocker: the glossary's flag invariant is stricter than the design's, and the rule that makes the design's work is missing

- G:206 says "Every false flag on a Record is explained by at least one Issue that affects it."
- D:316 says every false flag is explained by at least one issue, then narrows it: a record that is not location-valid carries an issue that affects `location_valid`; a *location-valid* record that is not compliant carries one that affects `compliant`. D:238 gives the reason: a record that is not location-valid is never compliant (also D:237), so one issue affecting `location_valid` accounts for both flags.
- A6:8 has the looser form ("every false flag is explained by at least one issue"), which matches the design.
- The glossary never says that a record that is not location-valid is never compliant. Without it G:206 is false for the glossary's own entries: G:145 and G:148 say undecodable and unfetchable records have both flags false, and each carries one issue that affects `location_valid` only (D:321, D:322). A spec writer would write a test that every `compliant = false` record has an issue affecting `compliant`, which fails for any record with only `invalid_location`.
- The design is right.

### 1.3 blocker: does an unsupported SRS always mean no geometry?

- A2:17: "An SRS outside the list is an unsupported SRS. It gives the record no geometry".
- G:89 points the same way: the supported SRS list is the systems "the index can derive a geometry from".
- D:251 says the `srs` decides the geometry only for location types that hold coordinates; an `h3` or `geohash` value gets its geometry "regardless". D:278 repeats it ("whatever the `srs` says"), and D:729 says `unsupported_srs` can sit on an `h3`, `geohash` or `address` record. So a record can have an unsupported SRS and a geometry.
- Ambiguous which side is right. The design's rule for `h3` and `geohash` is Claude's call and unreviewed (D:251, D:710). The user-accepted wording of D7 (D:637) says a record whose `srs` does not resolve "has no geometry", with no exception, as do D:248 and D:661. The ADR may have followed D7. The owner needs to say which holds; until then the ADR and the design give different geometry for the same record.

### 1.4 fix: the design defines "mappable" as also not revoked

- D:463: "A list query returns mappable records: those that have a geometry and are not revoked."
- G:112: mappable is "a record the index has a geometry for, whether or not it is revoked". A3:18 and A6:8 follow the glossary ("mappable records that are not revoked").
- The glossary is right (owner's decision in the glossary pass). D:653 already uses the glossary meaning. D:463 is stale.

### 1.5 fix: ADR 0002 defines an unsupported SRS by list membership, not by "resolves"

- A2:17: "An SRS outside the list is an unsupported SRS."
- G:96: an unsupported SRS is one "that does not resolve". G:93: `gps` and `WGS84` resolve. G:85: an SRS is the attested value.
- D:293 and D:570 (O3, decided by the user): `gps` and `WGS84` are read as WGS84 and get a geometry.
- The glossary is right. `gps` is an attested value that is not on any list of systems, yet it resolves. The ADR's sentence, read with G:85, makes it unsupported and contradicts O3.

### 1.6 fix: "Unreadable SRS" does not say the degree reading is for the range check only

- G:100: "The index reads coordinates under it as degrees."
- D:248 and D:680: the value is read as degrees and range-checked. D:651: "the latitude-first reading only decides whether the value passes; the record gets no geometry". D:272 says the same.
- G:96 (unsupported SRS) does not mention geometry at all, so nothing in the glossary says an unreadable SRS gives none for a coordinate type. A reader can take G:100 to mean a geometry is derived as if the SRS were 4326.

### 1.7 fix: the issue code `invalid_lp_version` breaks the glossary's rule for "invalid"

- G:109: "Use "invalid" only to mean not location-valid, never for a compliance failure."
- D:327: `invalid_lp_version` affects `compliant`. D:316 says the codes are part of the public API and are Claude's call.
- Ambiguous whether the rule reaches code names. If it does, the code needs a new name before the spec fixes it. D:44 and D:303 also say "the version is a valid one" and "which version strings are valid".

### 1.8 fix: "Sync" covers stored schemas; the design syncs only indexable ones

- G:41: "Fetching new attestations on stored schemas".
- D:410: "for the indexable schemas on it". D:365 and A4:24: a stored schema that no longer qualifies stays stored, and "syncing of new attestations stops".
- The design and ADR are right. "Stored schemas" is correct for the revocation sweep (D:424), not for sync.
- Related nit: G:163 says a synced chain is polled "for schemas and attestations", so "synced" covers discovery while "Sync" (G:41) does not; D:487 has `/admin/sync` run the revocation sweep too.

### 1.9 fix: the admin route is named with a word the glossary avoids

- G:38: Discovery, `_Avoid_: rescan, crawl`.
- D:486: `POST /admin/schema/rescan`: "run discovery now".
- No ADR covers admin routes. Ambiguous whether the route name stands: D:484 says the three endpoints were agreed with the user, but not their names.

### 1.10 nit: three different scopes for the engine

- G:18: the engine "holds all Location Protocol knowledge: it decodes attestation data, classifies schemas and validates records".
- A1:8: "all Location Protocol and EAS knowledge", and it also "derives geometry and (in v2) verifies offchain signatures".
- D:191: "schemas, ABI data, Location Protocol fields, coordinate systems and signatures".
- The glossary omits geometry and signatures, although ADR 0002 makes geometry the engine's job alone. "All EAS knowledge" in the ADR overstates: Node knows EAS Scan's API, treats EAS's `0` as "never" (D:381), files raw data by type (D:189) and raises `chain_mismatch` (D:285).

### 1.11 nit: the design still uses words the glossary now avoids

The spec will be written from the design, so these can leak:

- "unresolved `srs`" at D:294, D:651, D:727 (G:97, G:101 avoid "unresolved"). At D:650 and D:651 "cannot be resolved" means what the glossary now calls unreadable; the design says so only in a parenthesis.
- "the supported list" at D:247, D:248, D:255, D:334, D:680 and "closed list" at D:253, D:264, D:663 (G:90).
- "minimal schema fields" at D:44 (G:131).
- "the values are valid" at D:44 (G:109, G:117).

### 1.12 nit: "Reprocess" names only one of its triggers

- G:47: run "after the engine or the rule set changes".
- A3:8: "A reprocess tries the record again later" (for unfetchable, undecodable and engine-fault records). D:414 and D:488: a reprocess refetches unfetchable data. D:420: a v2 reprocess verifies stored packages.

### 1.13 nit: "Revoked" is defined by the attestation, not by what the index knows

- G:74: "Said of a record whose attestation has been revoked."
- D:105: "the record of a revoked offchain attestation may still show as live", because the index only learns of revocations EAS Scan reports (D:424).

### 1.14 nit: what a record stores for an issue

- G:154: "A record stores issue codes".
- D:238: a record stores `{code, field, detail}` for each issue.

### 1.15 nit: the `origin` values use the glossary's words crosswise

- G:183: origin is "found on EAS Scan, looked up for a submission, or registered with the index".
- D:362: the values are `eas_scan`, `registry` and `submitted`. `submitted` means registered with the index, and `registry` means looked up for a submission. The glossary keeps "submission" for attestations (G:63).

### 1.16 nit: inside the glossary, "compliant" is and is not only for records

- G:173: `_Avoid_: compliant (that word is for records)`.
- G:116: compliant is "Also said of a single base-field value".

### 1.17 nit: ADR dates follow no single rule

- A1:3 is 2026-11-17, but A1:19 (one fresh process per batch) is O2, decided 2026-11-18 (D:212, D:569); the design approved on 2026-11-17 had a pool of long-lived workers (D:214).
- A3:3, A5:3 and A7:3 are 2026-11-18. Their lead decisions (no approval, D:393; the `(chain_id, uid)` key, D:369; OGC API Features, D:453) carry no date in the design and are already in the first draft (commit `11cc766`, 2026-11-17) or the approved design (commit `15b16f8`).
- A2:3 and A8:3 match the design (D:253, D:458). Ambiguous whether `date` means first decided or last revised.

### 1.18 nit: the example for "the spec leaves a rule to implementers"

- G:116 gives "which `srs` forms are accepted" as a rule the spec leaves to implementers.
- D:626 says the spec pull request itself states which forms are accepted (HTTP URI and URN, shorthand deprecated); what is looser is its JSON Schema, so the index's check is stricter than the schema.
- The owner's decision that the rule set decides is not in question. Only the premise of the example differs from D:626.

---

## 2. Terms the ADRs use that the glossary does not define

### 2.1 fix: "flag"

Used in A3:6, A3:8, A6:6 and A6:8 as the name for location-valid and compliant. The glossary uses it the same way (G:28, G:55, G:145, G:148, G:206) but has no entry, and also uses it for something else: "a revocable flag" (G:169). The design adds "the `testnet` flag" (D:82). ADR 0006's title, "two flags", depends on the word being closed.

### 2.2 fix: the version (the fourth base-field value)

A4:8 says "A version field is optional". G:115 says "its stated version". Location, location type and SRS each have an entry for their attested value (G:76, G:80, G:84); `lp_version` has none, and "version" appears only under `_Avoid_` for Generation (G:177).

### 2.3 fix: an engine fault

A3:8 ("makes the engine fault"), A3:14, A3:19 and A3:20 (`engine_error` records). The glossary names the other two cases, undecodable (G:144) and unfetchable (G:147), but has no word for the third (D:205, D:206).

### 2.4 nit: "raw data" and "signed domain"

- "raw data": A3:8 (D:206, D:375). The glossary defines only the signed package (G:122).
- "signed domain": A5:8, A5:13, A5:18 (D:420, D:432).

### 2.5 nit: location nouns

- "axis order" and "axis-order rule": A2:8, A6:18 (D:247).
- "text pair": A6:18 (D:301).
- "projected SRS" and "regional system": A2:13, A2:17 (D:264).
- "transform": A2:8, A2:12. The glossary says only "derive" (G:104).
- "geocoding": A2:20 (D:656).

### 2.6 nit: operational nouns

- "run": A3:19. "batch" and "page": A1:19. "cursor": A3:14.
- "ingestion": A2:20. The glossary has Sync and "direct submission" but no word covering both.
- "refetch": A5:8, A5:13 (D:420).
- "maps generations": A1:8. A generation belongs to a schema (G:176); what is mapped is field names (D:233).

### 2.7 nit: API nouns

- "list query": A3:18, A6:8. The glossary uses it undefined (G:74, G:112). "single-record route": A5:17.
- "schema catalogue": A3:18 (D:398, D:474).
- "mainnet": A7:8. G:157 says "main network".
- "revocation time" and "expiration time": A8:8. Only attestation time and event time are defined (G:70, G:150).

### 2.8 nit: words from the `_Avoid_` lists

- **"closed list"** (G:90): A2:8 ("a closed list lets one Dart library…"), and "closed SRS list" in the title (A2:6) and file name. Ambiguous whether "(unqualified)" at G:90 covers "closed list" or only "supported list". A2:13 and A2:17 also say "the list" alone.
- **"check"** (G:25, and defined at G:31 as verify plus validate without storing): A2:8 uses "checks the coordinates" for a validation step. The design's "range check" and "bounds check" do the same.
- Seen and not problems, since each names a rejected option or another project's term: "tiers" (A4:18), "warning-level" (A6:12), "trusted … creators" (A3:12), "canonical" (A4:19), "feature" (A7:19).

---

## 3. ADRs that restate or contradict an owner decision

Every claim in each ADR was checked against the design. Claims that agree are not listed.

| ADR | Findings |
|---|---|
| 0001 | 3.1, 3.6, 3.7, 1.10, 1.17 |
| 0002 | 1.3, 1.5, 3.1, 3.8, 3.9 |
| 0003 | 3.1, 3.3, 3.10, 3.11 |
| 0004 | 3.1, 3.4, 3.12, 4.1 |
| 0005 | 3.1, 3.13 |
| 0006 | 3.1, 3.14 |
| 0007 | 3.1, 3.5, 3.15 |
| 0008 | 3.2, 3.16 |

### 3.1 fix (b): accepted ADRs record calls the design lists as Claude's and unreviewed

No ADR line says the user decided these. But every ADR is `status: accepted`, and they were written to record existing decisions, so a reader takes them as settled. The design says they are not. Ambiguous whether the owner picking the ADR counts as the review; if it does, section 18 of the design is now out of date instead.

| ADR line | Claim | Design |
|---|---|---|
| A1:10 | The engine does not use `decodedDataJson` | D:225 (my call); D:739 "never listed … not reviewed" |
| A2:8 | "checks the coordinates against the system's bounds" | D:280 (my call); D:724 not reviewed |
| A3:20 | A reprocess never replaces a good result with an `engine_error` one | D:488 (my call); D:708 not reviewed |
| A4:24 | The revocation sweep still covers a schema that stopped qualifying | D:365; D:720 not reviewed |
| A5:17 | An error listing the chains when a UID is on more than one | D:473 (my call); D:745 not reviewed |
| A6:8 | Asking for `location_valid` lifts the geometry default | D:462 "extended to `location_valid` when the default changed"; D:709 |
| A7:14, A7:15 | GraphQL deferred until after v2; no `/api/v0` compatibility | D:497, D:99 (my call); D:746, D:737 not reviewed |

### 3.2 fix (b): half of ADR 0008's titled decision is an unreviewed Claude call

- A8:6 (title) and A8:8: "time filters take RFC 3339"; "A time that is not set is `null`, never `0`."
- D:458 marks the RFC 3339 filters **(my call)**. D:731 lists them, and "an unset time is `null`", as made on 2026-11-19 and not reviewed.
- "(decided by the user)" at A8:8 sits on the first sentence only, which is accurate, but the title and the accepted status present both halves as one decision.

### 3.3 fix (c): ADR 0003 gives the list default a job the design does not give it

- A3:18: the catalogue holds test and junk schemas, and "The default list query … keeps the everyday view clean".
- D:398 answers junk schemas with the schema list's record count and its filter to schemas that have records. D:463 gives the list default a different reason: records that can be put on a map without a filter.
- The link is not in the design, and it does not hold: a junk schema's record with a geometry is returned by default.

### 3.4 fix (c): ADR 0004's rationale is not in the design

- A4:14: "We chose names alone so that the gate is cheap and predictable and never a judgement."
- D:41, D:42 and D:50 give only these: a version field is optional so legacy schemas qualify, this is the only gate, and generation and problems never block indexing. "Cheap", "predictable" and "never a judgement" appear nowhere in the design.

### 3.5 fix (c): ADR 0007 lists alternatives the design never considered

- A7:12, "OGC API Records": D:40 mentions it only as a naming note (the service implements Features, not Records). It is not recorded as an option.
- A7:13, "A collection per chain, or per schema and chain": D:455 states the collections as Claude's call, with no alternative. Nothing in `docs/review/` or `docs/research/` mentions one either.
- A7:14 and A7:15 (GraphQL, `/api/v0`) are non-goals (D:99, D:103), not alternatives to this decision.

### 3.6 nit (c): ADR 0001, "as geo-notary already does"

- A1:8: compliance has one definition, "kept beside the `location_protocol` Dart library, as geo-notary already does".
- D:57 says only that geo-notary uses a compiled binary of the Dart package. D:19 says the definition lives in this repository only. Ambiguous what the clause attaches to; the design does not say geo-notary holds a definition of compliance.

### 3.7 nit (d): ADR 0001, "Node carries the engine's results without judging them"

- A1:20.
- D:285: Node itself records three issues (`engine_error`, `unfetchable_data`, `chain_mismatch`). For the first two it writes both flags false with no engine result (D:206, D:414).

### 3.8 nit (c): ADR 0002, "a native or heavy dependency"

- A2:13 gives this as the reason against PROJ or `proj4dart`.
- D:663 says only that they "are not needed for a closed list". The research note calls `proj4dart` pure Dart (`docs/research/2026-11-18-engine-node-postgis-split.md:152`) and puts its cost as a definition string for every code (`:367`, `:533`).

### 3.9 nit: ADR 0002 calls `h3_ffi` the C library

- A2:19: "a compiled C library (`h3_ffi`)".
- D:278 and D:507: `h3_ffi` is the Dart package; it binds and loads the H3 C library.

### 3.10 nit (c): ADR 0003, the allowlist and the report's name

- A3:12: "An approval gate or an allowlist of trusted schema creators, as proposed in the earlier Astral research."
- D:393 and D:50 record only "no approval". The allowlist is in the research report (`docs/research/2026-11-17-schema-agnostic-redesign.md:206-212`), not the design. The design calls that report the "schema-agnostic redesign research" (D:7).

### 3.11 nit (d): ADR 0003, two loose restatements

- A3:19: "Before each run". D:207: "Before a sync or reprocess run". Discovery is not named.
- A3:8: a record whose values fail the rules is stored "with its flags false". D:44: a record can be location-valid while not compliant, so often one flag is false.

### 3.12 nit (c): ADR 0004, the research tiers

- A4:18 names tiers "name-variant, near-compliant, missing-required" and says they match names regardless of case and look at types.
- The design does not record this option; it says only that the report uses "tier" (D:7). The report lists six tiers with no `name-variant` (`docs/research/2026-11-17-schema-agnostic-redesign.md:193-198`). That name and the matching rule are in the crawl script (`docs/research/eas-crawl/classify.mjs:27-29`). "A judgement about quality" is not in either.

### 3.13 nit (d): ADR 0005, the two-chain error

- A5:17: the route "returns an error listing the chains when a UID exists on more than one".
- D:473: only when "no `chain` is given".

### 3.14 nit (d): ADR 0006 turns today's counts into a definition

- A6:18: location-valid records with no geometry "are addresses, text pairs whose axis order is not proven, and `EPSG:3857` over degree values".
- D:463 gives those three as what the default leaves out "On today's data". The design also has a record with an unsupported SRS (D:251) and degrees under a UTM zone (D:282).

### 3.15 nit (c): ADR 0007, "follows from"

- A7:8: "A collection per schema follows from a schema having one UID on every chain."
- D:359 and D:455 support that a schema's collection can span chains. They do not derive the choice of one collection per schema from it.

### 3.16 nit (c, d): ADR 0008, the rejected option and a consequence

- A8:12: "RFC 3339 throughout. First chosen for event time". D:307 and D:673 say RFC 3339 was first chosen for `event_time`; the design does not say it was considered for every time.
- A8:16: "The public documentation has to say so." D:464 requires documentation only for the `updated_since` overlap and lost geometries.

---

## 4. Glossary against design section 1.2

### 4.1 fix: "Descriptive only" lost the sentence that limited it

- D:42: generation and problems are "Descriptive only … They never block indexing."
- G:176 and G:180 keep "Descriptive only." and drop the rest.
- Alone, it reads as "has no effect". But generation and problems decide the compliant flag: `generation_not_compliant` for legacy and 0.1 (D:325, D:246, D:636) and `schema_problem` (D:326). A4:14 says a schema with `mixed_generation_names` has records that "are never compliant", which contradicts "descriptive only" as the glossary now reads. ADR 0004 itself never says legacy and 0.1 records are never compliant.

### 4.2 nit: "Generation" is defined with the word it avoids

- G:176: "Which version of the Location Protocol spec a schema's field names match: legacy, 0.1 or 0.2", then `_Avoid_: tier, version` (G:177).
- D:42 says "which spec generation". Legacy is not a spec version; it predates the spec (D:246).

### 4.3 nit: "Location-valid" dropped the `srs` clause

- D:43: "It is about the value and its type; the `srs` matters only where it fixes the axis order or the range of the numbers".
- G:108 says only "geospatially valid for its stated location type". Since 2026-11-19 the SRS also decides the bounds check (D:248, D:283), so the SRS can make a record not location-valid and the glossary gives no hint of it.

### Not drifted, but stale in both

"Compliant" (G:115) matches D:44 in meaning; both predate D1 and D3. See 1.1.

---

## Count by severity

| Severity | Count | Findings |
|---|---|---|
| blocker | 3 | 1.1, 1.2, 1.3 |
| fix | 15 | 1.4 to 1.9, 2.1 to 2.3, 3.1 to 3.5, 4.1 |
| nit | 27 | 1.10 to 1.18, 2.4 to 2.8, 3.6 to 3.16, 4.2, 4.3 |
| **total** | **45** | |
