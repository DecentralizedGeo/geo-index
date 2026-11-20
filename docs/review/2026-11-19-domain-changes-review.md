# Domain changes review

**Date:** 2026-11-19
**Scope:** read-only adversarial review of the changes on `docs/domain-model` since `507ca7d` (commits `738403f`, `ccd14bb`, `8fed659`): the design, `GLOSSARY.md`, ADRs 0001 to 0009 and the compliance rule draft, each read against the unchanged text around it. Nothing else was changed and nothing was committed.

Citations: `D:n` is the design (`docs/design/2026-11-17-location-index-api-design.md`), line n, at `8fed659`. `G:n` is `GLOSSARY.md`. `A1:n` to `A9:n` are ADR 0001 to 0009. `C:n` is the compliance rule draft (`docs/review/2026-11-18-compliance-rules.md`). `P:n` is the approvals record (`docs/review/2026-11-19-section-18-approvals.md`).

Severity: **blocker** would mislead a spec writer; **fix** is wrong but local; **nit** is small.

Taken as the owner's and not questioned: every line marked "decided by the user", ADR 0009 included. Such a decision is reported only where other text contradicts it, where it leaves a case undefined, or where it was recorded inaccurately.

Known and not reported: the compliance draft has no rule table for 0.1 records yet (which `srs` forms, location type names and `specVersion` string 0.1 accepts). Findings 1.1, 1.2 and 3.1 touch it and say where.

Not reviewed: `docs/review/2026-11-19-compliance-rules-0.1.md` appeared in the working tree, untracked, while this review ran. It is a draft of that missing 0.1 table. It is not part of the commits under review and no finding relies on it.

One fact was checked outside the repository, read-only, on 2026-11-19: the file list of the spec repository at its tag `0.1.0` (finding 1.2).

---

## 1. Contradictions

### 1.1 blocker: the value rules and the issue table are still written for 0.2 only

- A9:19: "The same value can be compliant in one record and not in another. Under 0.1, `EPSG:4326` and bare `geojson` are the recommended values; under 0.2 they are deprecated." G:125 says a base-field value is compliant when it "meets the rule for its field in the record's claimed version". G:137 says a location type is compliant only if it is in "the registry of the record's claimed version".
- The design states the same rules with no version:
  - D:244: bare `geojson` is "location-valid but not compliant (`deprecated_location_type`)".
  - D:245: the `EPSG:4326` short form is "not compliant (`deprecated_srs`)". D:267: "the shorthand resolves and is still not compliant".
  - D:330 to D:334: `deprecated_srs`, `srs_not_an_identifier`, `deprecated_location_type`, `location_type_not_in_registry` ("outside the ten compliant types") and `location_not_json_text` are raised on the shape of the value alone, and each affects `compliant`.
  - D:550, D:551 (section 15), D:639 (D6: "every non-URI `srs` value is not compliant"), D:651.
  - C:277 and C:278 say the same in the draft's section 5.
- D:239 says an issue's `affects` is "fixed per code" and "says which flag the issue turns false". So a code cannot turn `compliant` false under 0.2.0 and leave it alone under 0.1.
- Walk: a 0.1-generation schema with `string specVersion`; a record that claims 0.1, with `srs` `EPSG:4326`, location type `geojson` and a valid GeoJSON point. By A9:19 it is compliant. By D:330 and D:332 it carries `deprecated_srs` and `deprecated_location_type`, both of which affect `compliant`, so it is not.
- ADR 0009 is the owner's decision, so the design rows are the stale side. Each row needs its version ("under 0.2.0"), or the codes need splitting. No stored record is affected today (no 0.1 record can be compliant, D:638), but the spec will be written from these rows.
- Smaller, same cause: `axis_order_differs_from_srs` (D:339) would sit on every 0.1 GeoJSON record that uses the `srs` 0.1 requires (C:61: "MUST be `EPSG:4326`"). It affects neither flag.
- What the 0.1 rows should say waits on the known gap.

### 1.2 blocker: the pairing of each version with a JSON Schema does not hold for 0.1

- D:687: "The rule set pairs each version with its JSON Schema, the URL of the spec's `json-schema/schema.json` at that version's tag. The JSON Schema fixes a version's structure; the D rules go beyond it." D:637, A9:9, A9:21, G:133 and C:137 say the same more loosely.
- Recorded inaccurately for 0.1. The spec repository at tag `0.1.0` has no `json-schema/` folder: its tree has 39 paths and none is under `json-schema/`. The 0.1 JSON Schema exists only inline in `docs/spec-page/specification/schemas.md`. The draft's own source list shows the difference: C:19 names a file for 0.2, C:20 names none for 0.1.
- That inline schema cannot "fix the structure" of 0.1 as the rest of the documents read it:
  - It requires `specVersion` to match `^\d+\.\d+\.\d+$` (C:60, reading (b)). The rule set lists `0.1` (D:45, A9:9, G:133), which fails that pattern, and D3a was answered with the `major.minor` string form (C:150, C:154).
  - Its `locationType` enum is `coordinate-decimal.lon-lat`, `geojson.point`, `h3.index`, "which matches none of the registry names" (C:62). A9:19 calls bare `geojson` a recommended 0.1 value.
- For 0.2.0 the relation is not only "beyond" either. `coordinate-decimal+lat-lon` is compliant (D:640, G:137) although the 0.2 schema's enum does not have it (C:42, C:88). So a record can fail the JSON Schema and be compliant; A9:21 names only the other direction.
- Ambiguous: what the engine does with the URL. Nothing says whether it is a label in the rule set or an input the engine validates against. D:209 says the engine is stateless and D:221 does not return the pairs.
- Questions for the owner: what 0.1 is paired with; which side wins where the 0.1 schema and the 0.1 text disagree; whether the JSON Schema is a reference or a check. A spec writer following D:687 as written would validate 0.1 records against a schema no registry type passes.

### 1.3 fix: D7's "no geometry" is not narrowed everywhere for `h3` and `geohash`

- Decided: an `h3` or `geohash` location gets its geometry whatever the `srs` (D:639, D:690, A2:18, G:105).
- D:252 still marks that rule "(my call)". Its next sentence, "Such a record is location-valid with `geometry: null`", now follows the `h3` sentence directly and reads as its result. It refers to the records of the earlier sentences, those whose coordinates sit under an `srs` that does not resolve.
- A6:19: "An unsupported SRS or degrees under a UTM zone also leave a record with no geometry", with no exception.
- C:170: "The record gets `geometry: null`". C:172: "The record has no geometry because the engine cannot place it". The draft's D7 answer was not amended, though D:644 says the draft "records the same answers under each decision".

### 1.4 fix: the design's preface still calls the later calls unreviewed

- D:10: "Any marked inline but not in that list, and the later ones listed there, are unreviewed."
- D:6, D:695, D:699, D:712, D:737 and D:749 say the user approved every call in section 18 on 2026-11-19.
- D:10 is stale.

### 1.5 fix: section 1.2 still calls generation and problems "descriptive only"

- D:43: "**Generation**, **problems** (schema) | Descriptive only: which spec generation the schema's field names match, and how the schema deviates from it. They never block indexing."
- G:199: generation "bounds compliance: legacy records are never compliant, and a record is compliant only if its schema's generation matches the version it claims". G:203: "some problems rule out compliance". A4:24 says the same, and D:326, D:327 and D:329 are the issues that do it.
- The glossary dropped "descriptive only" after the earlier review; the design's term table kept it. Under ADR 0009 the generation decides more than before, not less.

### 1.6 nit: "every 0.1 schema found onchain types it `uint8`"

- D:638 and C:154: "Every 0.1 schema found onchain types it `uint8`".
- Six of the seven do. The seventh types it `unit8` (`docs/review/rules-vs-data/indexable.tsv:33`, schema `0xe1fc7653…`, no attestations), the impossible type D:251 and D:400 mention.
- A9:22 says "All 0.1 attestations found onchain use `uint8`", which is accurate. The conclusion (no 0.1 record is compliant today) is unaffected.

---

## 2. Stale text

### 2.1 fix: the compliance draft marks the changed answers but not the rule text that depends on them

C:4 says "the answers below are marked". These lines outside the answers still state the rules as they were before ADR 0009:

- C:36: a record is judged by the 0.2 table "when its schema has the 0.2 field names and its `lp_version` value is in the accepted set". Under ADR 0009 it is judged by that table when it claims 0.2.0. As written, a `1.0.0` record is judged by no table (see 3.1).
- C:40: `lp_version` must be "in the accepted set in section 3 (design 1.2; D1)". D1 is superseded (C:131).
- C:56: "my recommendation is that they cannot, which would make this table descriptive only". C:96: "Only needed if D3 is answered…". D3 is now (b), so both tables are the rules; each still lists contradictory readings (the known gap).
- C:276: "be in the accepted set (D1)". C:279: "D3 asks whether spec 0.1 records get the same treatment." C:282: records fail "by generation", which now covers legacy only (D:326).
- C:92: "whenever the `srs` is degree-based or cannot be resolved". This commit annotated the same two rules in the design with "(now: unreadable)" (D:652, D:653) and left the draft.
- C:170 and C:172 are in 1.3.

### 2.2 nit: "not a real spec version"

- D:246: "A version that is not a real spec version, such as `1.0.0`: not compliant." C:115 and C:280 use the same words.
- D:328 and G:133: the test is whether the rule set lists the version. `0.3.0` on the day it is released is a real spec version and still `unknown_lp_version` until the rule set adds it (A9:18).

### 2.3 nit: the approvals record cites design lines that have moved

- P:10 says "Lines are design lines". Its numbers match the design before `ccd14bb`. In section 18 each is now 15 lower than the line it means: P:12 cites 699 for the `EPSG:3857` test, which is D:714; P:50 cites 736 to 747, now D:751 to D:762. P:13 cites 649 (now D:651) and P:18 cites 316 (now D:317).
- D:695 and D:699 point to the record as the evidence of approval.

### 2.4 nit: two leftover words

- D:522: "chain and schema registry". D:113 was changed in this revision from "the registry tables" to "the `schemas` and `chains` tables"; the build order was not. "Schema registry" elsewhere means the EAS contract (G:213, D:359).
- D:5: "a closed list of `srs` values". G:99 avoids "closed list"; the body was reworded (D:254, D:265), the header was not.

---

## 3. Undefined edge cases

Each probe was walked through the rules. "Flags" assumes the location itself is valid for its type.

| Record | Issues that decide `compliant` | Flags | Answered? |
|---|---|---|---|
| 0.1-generation schema (`string specVersion`), value `0.2.0` | `lp_version_schema_mismatch` (D:329) | location-valid, not compliant | Yes for the flags. Whether its values are judged by 0.1 or 0.2.0 rules: no (3.1). |
| 0.1-generation schema, `uint8 specVersion`, value 1 (all 22 real 0.1 records) | Stored as `"1"` (D:234). `schema_problem` (D:327, A9:22) and `unknown_lp_version` (D:328) | location-valid, not compliant | Yes for the flags. A9:22 and C:154 name only `schema_problem`. Value rules: no (3.1). |
| 0.2-generation schema, `lp_version` `0.1` | `lp_version_schema_mismatch`, if `0.1` is the string the rule set lists | not compliant | Yes for the flags; value rules no (3.1). |
| 0.2-generation schema, `lp_version` `0.3.0`, before the rule set lists it | `unknown_lp_version` | not compliant | Yes for the flags; value rules no (3.1). |
| The same, after the rule set lists 0.3.0 with 0.2's field names | none, if the values meet 0.3.0's rules | compliant, once reprocessed (A9:18) | Mostly. Generation stays `0.2` (G:199, A9:18). See 3.4 and 4.2. |
| Schema with `mixed_generation_names` | `schema_problem`; also `generation_not_compliant` when the rule makes it `legacy` | not compliant | Yes for the flags (D:53). Which fields fill the base fields: no (3.3). |
| 0.2-generation schema with no version field | none clearly | not compliant | No (3.2). |
| `lp_version` filter on a 0.1 record | n/a | n/a | Yes: it matches the stored text, `1` for every real 0.1 record (3.5). |
| Schema `origin` with discovery, registration and reclassification | n/a | n/a | Yes, with two small gaps (3.6). |
| `h3` or `geohash` record, well-formed `srs` that does not resolve | `unsupported_srs` (affects none) | location-valid, compliant if the other fields are (D7, D9, D:639) | Yes. Geometry is the cell; `source_srid` is null (D:252); a default list query and `bbox` return it. If the `srs` is not an HTTP URI or URN it also carries `srs_not_an_identifier` and is not compliant. Stale wording: 1.3. |

**The invariant** (D:317, G:235). A location-valid record that is not compliant is explained in these cases: legacy generation (`generation_not_compliant`), mixed names or a non-string base field (`schema_problem`), an unlisted version (`unknown_lp_version`), a listed version on the wrong schema (`lp_version_schema_mismatch`), and a value that breaks a 0.2 rule (D:330 to D:335). It is not shown to hold in two: a 0.2-generation record with no version (3.2), and a value that breaks a 0.1 rule no code describes, such as an `srs` 0.1 does not accept (1.1, and the known gap).

### 3.1 blocker: no rule says which version's value rules judge a record that claims no listed version

- ADR 0009 ties every value rule to "the version it claims" (D:45, G:125, G:137, A9:9). Three kinds of record have no such version, or two candidates:
  - a legacy record, which claims none (D:317, A9:9);
  - a record with `unknown_lp_version`: `1.0.0` (548 attestations, D:131), `"1"` (every real 0.1 record), `0.3.0` before it is listed;
  - a record with `lp_version_schema_mismatch`, where the claimed version and the schema's generation point to different rules.
- The documents imply an answer by example and contradict it by rule:
  - D:317: "a legacy record with `EPSG:4326` and bare `geojson` carries `generation_not_compliant`, `deprecated_srs`, `deprecated_location_type`". That applies 0.2's rules to a record that claims no version. C:67 says of legacy: "No rule table is needed".
  - D:632: ProofMode's records are not compliant "for two reasons: `lp_version` `1.0.0`, and the bare location type `geojson`". That applies 0.2's rules to a record whose version is unknown. C:36 says a record is judged by the 0.2 table only when its `lp_version` "is in the accepted set".
- Both examples predate ADR 0009 and were not revisited. D:317 also says "A record carries every issue that applies", so the answer changes the issue list of nearly every stored record: all legacy records, the 548 with `1.0.0`, and the 22 on 0.1 schemas, which all carry version `1` and `EPSG:4326` (`docs/review/rules-vs-data/tally.tsv`, the seven rows of generation `0.1`). Issue codes are public API (`issue=<code>`, D:317).
- No flag depends on it; these records are not compliant either way.
- Question for the owner: for a record with no listed version, or a mismatched one, are value issues raised under the rules of its schema's generation, under the newest listed version, or not at all? And for legacy, which has no spec?

### 3.2 fix: a 0.2-generation schema with no version field has no issue that clearly explains `compliant` false

- `string srs, string location_type, string location` is indexable (D:42: "A version field is optional") and is generation `0.2` with no mixed names (D:53, A4:11). Its records have `lp_version` null (D:234).
- `generation_not_compliant` is for legacy only (D:326). `schema_problem` lists two causes, neither a missing field (D:327). `unknown_lp_version` is raised when `lp_version` "is not a version the rule set lists, such as `1.0.0`" (D:328); D:317 withholds it from a legacy record because that record "claims no version", which is equally true here.
- Before this change the case was covered: `invalid_lp_version` meant "`lp_version` is not `0.2.0`" on any 0.2-generation record.
- Ambiguous. Question for the owner: is a missing version `unknown_lp_version`, or a schema problem? No real schema is in this state (all 26 indexable 0.2 rows have `string lp_version`).

### 3.3 fix: for mixed-generation names, nothing says which fields fill the base fields

- D:53 lists the mixes and says their records are never compliant. D:234 says only that "the 0.1 `specVersion` maps onto `lp_version`"; G:133 and D:328 say "a 0.1 schema's `specVersion`".
- Undefined:
  - `locationType` with `lp_version` and no `specVersion` is `legacy` by the rule. Does `lp_version` fill the base field? If so, "a legacy record, which claims no version" (D:317, A9:9, D:247) is false for it.
  - `location_type` with `specVersion` and no `lp_version` is `0.2`. Is `specVersion` mapped, or is `lp_version` null?
  - `locationType`, `specVersion` and `lp_version` together is `0.1`. Which one is the version?
  - Both type fields. Which one is the location type, and so decides location-valid?
- The flags are settled except in the last case. What changes is the stored `lp_version`, what the new `lp_version` filter returns, and whether `unknown_lp_version` or `lp_version_schema_mismatch` is raised beside `schema_problem`. The version mapping mattered less before this change; now it selects the rules and feeds a filter.
- No real schema mixes names (D:53).

### 3.4 fix: with two versions in one generation, problems are still defined per generation

- A9:18 and G:199: a new spec version makes a new generation "only if" it renames fields. So 0.3.0 can share generation `0.2` with 0.2.0.
- D:45 and A9:9 require "the base fields typed as that version requires": a rule per version.
- G:203 defines a problem as a deviation "from its generation's spec", one spec per generation. D:234 records a non-string base field as a schema problem, and `classify-schema` sees only the schema string (D:222), not the version a record claims. D:327 raises `schema_problem` from it with no version.
- D:633 already expects the type rule to change with the spec (D11 "is revised" if `scaledCoordinates` becomes a native integer array). After that, the same `0.2`-generation schema would have a problem for a record claiming 0.2.0 and none for one claiming 0.3.0.
- Ambiguous. Question for the owner: are type problems judged per schema, as now, or per record against its claimed version? Smaller, same cause: "the 0.2 registry" (G:137) names a registry by generation where the rule is by version.

### 3.5 nit: the `lp_version` filter cannot ask for "0.1 records" or for records with no version

- D:464: "`lp_version` (exact match on the attested version)". A `uint8` version of 1 is stored as `"1"` (D:234).
- So `lp_version=0.1` returns none of the real 0.1 records and `lp_version=1` returns all of them. This is unambiguous, but A9:20 points consumers to `lp_version` to tell versions apart without saying so.
- A legacy record's `lp_version` is null, and the filter has no null value. D:464 says this outright for `signature_status` and is silent for `lp_version`.

### 3.6 nit: two gaps around schema `origin`

The walk: discovery stores a schema with `origin = eas_scan` (D:364). Registration stores one with `registered` and no `schema_chains` entry (D:402, D:406). Discovery finding a stored schema keeps both and adds a `schema_chains` entry (D:397). A new `rules_version` reclassifies every stored schema and restarts discovery (D:399), which finds each stored schema again and changes neither its `origin` nor its entry. These agree with G:206 and D:693.

- The submit lookup stores a newly found schema with `origin = eas_scan` (D:439) but does not say it writes a `schema_chains` entry or starts syncing. D:369 has one entry per chain where the schema is registered onchain, and sync runs over "the indexable schemas on it" (D:412). As written the schema waits for the next discovery run, which D:397 then covers.
- Registering a schema the index already stores from EAS Scan: D:402 says "A repeat returns the existing entry". Its `origin` stays `eas_scan` (D:364: "never changes"), so `origin=registered` (D:476) does not list every schema that is registered with the index in the sense of G:216.

### 3.7 nit: nothing serves the list of versions the rule set judges

- A9:20: "`compliant` does not say which version a record complies with."
- `info` returns the known location types, the rule-set version and the issue table (D:221); `GET /v1/issue/list` serves the table (D:478). Neither returns the listed versions or their JSON Schema URLs, so a consumer cannot learn what `compliant=true` covers at a given `rules_version`.

---

## 4. Glossary against the design

### 4.1 fix: "text pair" is narrower in the glossary than in the design

- G:91: "A location written as two numbers in text, under a location type that does not fix their order. The index derives a geometry only when the numbers prove the order." G:88 builds on it.
- The design uses the word for the form of the value, whatever the type:
  - D:587: "`coordinate-decimal+lat-lon` (text pair) … Read latitude first, as the name says".
  - D:588 and D:729: a text pair under `coordinate-decimal+lon-lat` "is read longitude first".
  - D:301: "a text pair under `Point`".
- For those the type fixes the order, or the value is not location-valid, and no proof from the numbers is involved. Either the glossary's second sentence is too broad or the design needs another word for these.
- The design's uses at D:44, D:302, D:338 and D:465 match the glossary.

### 4.2 nit: "Version" says a record becomes compliant when the rule set adds its version

- G:133: "a record claiming one is not compliant until the rule set adds that version."
- A9:18: "not compliant until a reprocess under the new rule set". A reprocess is an operator's job (D:490); only discovery reacts to a new `rules_version` on its own (D:399).

### 4.3 nit: the geometry is "in CRS84" in the glossary and "in EPSG:4326" in the design

- G:113 and D:691: stored and served "in CRS84".
- D:236: "GeoJSON in EPSG:4326, longitude first". D:375: `geometry(Geometry, 4326)`. D:193 and A2:9 say 4326 too.
- The design's own table tells the two apart by first axis (D:260, D:261: latitude for EPSG:4326, longitude for CRS84). One name should be used for the stored form.

### 4.4 nit: "raw data" includes the signed package in the glossary, not in the design

- G:140: raw data is "ABI-encoded data for an onchain attestation, the signed package for an offchain one".
- D:93: "the raw data or the signed package", as two things. D:377: "`data_hex` (the raw ABI data) and `signed_package`". An offchain record stores both (D:223, D:226), and by G:140 its `data_hex` is not raw data.

### 4.5 nit: "ingestion" covers schema discovery in the design

- G:50: "Storing a record for an attestation, whether it came by sync or by direct submission."
- D:391: section 9, "Ingestion", opens with 9.1 "Schema discovery". D:498: "This is how ingestion reads schemas and attestations".

### 4.6 nit: the `origin` value `registered` is the word the glossary says not to use alone

- G:217: "Registered with the index … _Avoid_: registered (unqualified)". G:213 defines "registered onchain".
- D:364 and D:693: the value is `registered` (renamed from `submitted` by the user). A schema with `origin = eas_scan` is one registered onchain; a schema with `origin = registered` need not be.
- The rename is the owner's. Reported only because the value and G:217 pull in opposite directions; the earlier review raised the same question for a code name (its 1.7).

### Entries that agree

List query (G:222; D:465, D:467), the record sense of Compliant (G:124; D:45, A9:9), Origin (G:206; D:364, D:693), Location-valid (G:117; D:44), SRS (G:94; D:252, D:691), Unsupported SRS (G:105; D:252, D:336, A2:18) and Axis order (G:88; D:248, as a summary: it leaves out the latitude-first default for `wkt` under an unreadable SRS).

---

## 5. Checked, no finding

- Counts: 24 decisions (D:304, D:576, C:256), nine O decisions (D:10), four systems (D:256), three Node issues (D:286), 33 compliant records (D:304; still right, since no 0.1 record can be compliant).
- Section 7.3's table has no `invalid_lp_version` row; the code survives only in history notes (D:6, D:688, D:723).
- Section 10: the `lp_version` filter is in the filter list (D:464) and reaches the REST list route through "same parameters" (D:474). The discovery route is renamed in D:488 with no `rescan` left.
- Sections 12 and 14 name nothing the changes made stale. Section 13 only in 2.4.
- No `registry` or `submitted` origin value is left (D:364, D:402, D:439, D:693).
- ADRs 0001 to 0008 agree with the changed design text, apart from A6:19 (1.3).

---

## Count by severity

| Severity | Count | Findings |
|---|---|---|
| blocker | 3 | 1.1, 1.2, 3.1 |
| fix | 8 | 1.3, 1.4, 1.5, 2.1, 3.2, 3.3, 3.4, 4.1 |
| nit | 12 | 1.6, 2.2, 2.3, 2.4, 3.5, 3.6, 3.7, 4.2 to 4.6 |
| **total** | **23** | |
