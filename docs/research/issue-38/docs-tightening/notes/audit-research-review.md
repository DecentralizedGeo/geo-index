# Audit: docs/research and docs/review (read-only, 2026-12-04)

## Headline facts
- No broken relative links in any docs/**/*.md or root *.md (scripted check of every `](target)` outside code fences; 0 broken).
- `docs/review/2026-11-19-compliance-rules-0.1.md` does NOT exist (not in tree, not in git history). The only mention is docs/review/2026-11-19-domain-changes-review.md:14 ("appeared untracked ... not part of the commits under review"). Nothing links it. Treat the mention as stale prose.
- No reference to docs/research or docs/review from .claude, mise.toml, compose, CI, package.json, Dockerfiles, GLOSSARY.md, README.md, CODING_STANDARDS.md (all zero hits). Only docs/README.md:8-9 (folder table), 3 ADRs, the design doc, and the code/test/fixture files below.
- Only sizes: research 208K (6 md + 2 subfolders), review 1.3M (10 md + 2 subfolders; samples.ndjson is 800K of it).

## NON-DOC REFERENCES (these break on a move)
Hard runtime (path opened as a file):
- packages/index-engine/test/handler_test.dart:288 `../../docs/research/eas-crawl/classified.tsv`; :290 `../../docs/review/rules-vs-data/indexable.tsv` (tests read both; they zip rows by index, so the two files must move together and stay row-aligned)
- packages/index-engine/tool/build_rules_vs_data_sample.dart:15 `_review = '../../docs/review/rules-vs-data'` (reads indexable.tsv :44, samples.ndjson :50); :1-2 comment
Comment/prose only (stale but not breaking):
- packages/index-engine/tool/build_h3.sh:5 (cites docs/research/2026-11-19-h3-build-spike.md)
- packages/index-engine/test/handler_test.dart:286-287 (comment); process_test.dart:1156; test/service/event-time.test.ts:51; test/service/rules-vs-data.test.ts:4 (cites eas-crawl/README.md? only as basename match; text is a fixtures README path)
- test/fixtures/rules-vs-data/README.md:3 (markdown links: ../../../docs/review/2026-11-18-rules-vs-data.md, .../rules-vs-data/samples.ndjson, indexable.tsv) -> link rot on move
- test/fixtures/eas-scan/README.md:47 (samples.ndjson), :62,:82 (offchain-verify/result.ndjson), :88 (rules-vs-data/undecoded.out link), :98 and :113 (rules-vs-data.md) -> link rot on move
- Self-relative .mjs (inside the moved dirs): docs/review/rules-vs-data/fetch.mjs:7, indexable.mjs:5, tally.mjs:7 use `../../research/eas-crawl/classified.tsv`. If research/eas-crawl and review/rules-vs-data move to different depths or apart, these break. Others use cwd-relative names (`samples.ndjson`, `crawl/`), so need to be run from their own dir; no change on move. They are record-of-method only (README says not re-run).
- ADR 0004:19 cites `docs/research/eas-crawl/classify.mjs` as code path (doc, but a path citation).

## PER-ITEM

### research/
1. 2026-11-17-schema-agnostic-redesign.md (24K, 298L): pre-design research of astral-api/sdk; says itself it predates glossary and uses old words. Captured: the design doc (section 1 background, line 25 summarizes its finding), ADR 0003 rejects its approval-gate. Only-home facts: none verified beyond history (it cites /tmp scratchpad paths, :294-298, dead). Inbound: ADR 0003:13, design:11,:25(prose), eas-crawl/README.md:3, review/cold-read.md:4, review/glossary-adr-check.md:255,:265. Code refs: none. Fate: ARCHIVE (or DELETE). 
2. 2026-11-18-dashboard-data-model-vs-read-api.md (40K, 333L): maps Astral dashboard's data model to the read API ("Gap 2"). Captured: design sections 8/10 (units, chain list, lower-case addresses) per design:5,:681; GLOSSARY. Possible only-home: the field-by-field dashboard mapping table (:79-89) and ProofMode local-time bug facts (:145-146, :329) -> check ADR 0011 / design covers it; mapping table is the likeliest EXTRACT candidate, but only useful if a dashboard consumer is built. Inbound: design:5,:468,:681. No code refs. Fate: ARCHIVE.
3. 2026-11-18-engine-node-postgis-split.md (64K, 625L): engine/Node/PostGIS responsibility split with traces. Captured: design sections 6-8, 11-12, 14, 17 (revised 2026-11-19, design:5,:668 says sections 10-11 "hold the evidence"). Also ADR 0001-0002 likely (not re-read). Only-home: the evidence for the split and the L-gap list addition (:485). Inbound: design:5,:668; review/glossary-adr-check.md:245. No code refs. Fate: ARCHIVE (largest; design:668 explicit pointer needs a banner-aware link update).
4. 2026-11-18-rpc-ingestion-route.md (8K, 102L): idea recorded for later (read attestations over RPC; Attested logs, getLogs scan). Captured only as a one-paragraph summary at design:568. ONLY HOME of the how-to (event signature, scan approach, measured numbers :58,:71) and the scripts in rpc-route/. Status "not a requirement". Inbound: design:568; links to rpc-route/* at :58,:71. Fate: KEEP if RPC route remains a v2 option (move to docs/design/ or a future-ideas doc); else ARCHIVE together with rpc-route/. Recommend ARCHIVE with its folder (small, self-contained) but EXTRACT one line to design:568 stating "see archive".
5. 2026-11-19-h3-build-spike.md (12K, 152L): spike showing H3 4.5.0 builds in dart:3.11.5 Docker stage and loads from `dart compile exe`. Design:547 has a summary; packages/index-engine/tool/build_h3.sh:5 cites it ("from the H3 build spike"). Probably ONLY HOME of the build recipe rationale/pins (verify build_h3.sh already embeds the steps: its header says the script is derived from the spike). Fate: EXTRACT (fold rationale and any not-in-script pins into a header in build_h3.sh or deploy.md/ADR), then ARCHIVE. Edit build_h3.sh:5 comment.
6. eas-crawl/ (40K): see items below.
   - classified.tsv (16K): crawl result, one row per candidate LP schema (chain, uid, count, tier, notes, schema string). TEST INPUT: handler_test.dart:288 iterates every row as a classifier test case. Also read by rules-vs-data/{fetch,indexable,tally}.mjs. Not reproducible (raw crawl dumps not kept, README:14). KEEP data; must move together with review/rules-vs-data/indexable.tsv (row-aligned; handler_test.dart:287-290).
   - README.md (4K): explains the folder; says tiers are not the engine's classifier. Also linked by many reviews. Moves with folder.
   - summary.json, values.out (4K each): evidence only. values.out cited by review/compliance-rules.md:23 (link) and rules-vs-data.md:12,:121 (links).
   - crawl.mjs, classify.mjs, values.mjs (4K each): method record, never re-run. classify.mjs cited by ADR 0004:19. Evidence only. If a copy of the data stays as test input, scripts could be deleted, but the cheap path is to move all.
   Fate for folder: MOVE as a unit (it is a test fixture source). Recommend relocating to test fixtures (e.g. test/fixtures/eas-crawl/ or packages/index-engine/test/fixtures/) rather than docs/archive, since code reads it; keep a banner README.
7. rpc-route/ (20K): rpc-route.mjs, rpc-scan.mjs + .out files; evidence for item 4 only; referenced only at rpc-ingestion-route.md:58,:71 (links). No code refs. Fate: ARCHIVE with item 4.

### review/
8. 2026-11-18-adversarial-review-2.md (36K, 321L): second adversarial review of design rev; recomputes data. Findings folded into design ("Decided after..." lists; design:4,:574). Inbound: design:4,:574 only. Fate: ARCHIVE/DELETE. Its refs to data files are prose only.
9. 2026-11-18-adversarial-review-3.md (32K, 242L): third review; design:4,:654. Fate: ARCHIVE/DELETE.
10. 2026-11-18-cold-read.md (24K, 201L): cold read of design. Inbound: design:572. Fate: ARCHIVE/DELETE.
11. 2026-11-18-compliance-rules.md (48K, 339L): the compliance rule draft: 24 decisions D1-D24, rule sets S/V0-V8 for spec 0.1, 0.2.0 text, with source table. LIKELY ONLY HOME of the rule-by-rule text and its sourcing (ADR 0009:23 points to "V0 to V8 in the compliance rule draft"; design:124,:249,:313,:634,:646,:706 point to it; pieces marked "Superseded" inline :67,:135). Code is the current truth for the rules; this doc is the rationale. Inbound: ADR 0009:23, design 8 lines, review/spec-and-library-changes.md:5, domain-changes-review.md:6; links to ../research/eas-crawl/values.out (:23). Fate: EXTRACT (V0-V8 and the decision list into a durable doc, e.g. docs/design/compliance-rules.md or ADR 0009 appendix) then ARCHIVE; or KEEP as a design-adjacent reference. Highest-value item in review/.
12. 2026-11-18-rules-vs-data.md (32K, 258L): measurement of rules against 1,742 real attestations (counts: 1,703 indexable, 135 undecodable, srs counts, ProofMode time gap). Counts quoted in design:130 and tests (process_test.dart:1218 "counts in #39"). Cited by test/fixtures/rules-vs-data/README.md:3 and eas-scan/README.md:98,:113 (links). Data-provenance doc for the fixture. Fate: KEEP with its data (move together with rules-vs-data/ as the sample's provenance), or ARCHIVE with fixture READMEs repointed.
13. 2026-11-18-spec-and-library-changes.md (16K, 140L): list of changes asked of the spec and the Dart library (L1.. L16). Inbound: design:572, engine-node-postgis-split.md:485, adversarial-review-4.md:86. Possibly the only home of the upstream change list (a to-do for spec/library maintainers); check whether those were filed/resolved. Fate: EXTRACT status (done/open) then ARCHIVE; if items are still open, KEEP or turn into issues.
14. 2026-11-19-adversarial-review-4.md (16K, 121L): fourth review; design:5,:688. Fate: ARCHIVE/DELETE.
15. 2026-11-19-domain-changes-review.md (28K, 246L): review of docs/domain-model branch commits (ADRs 0001-0009, glossary). No inbound. Mentions nonexistent compliance-rules-0.1.md (:14). Fate: DELETE.
16. 2026-11-19-glossary-adr-check.md (24K, 320L): review of uncommitted glossary/ADR 0001-0008. No inbound. Fate: DELETE.
17. 2026-11-19-section-18-approvals.md (8K, 69L): record that every design section 18 call is approved. Inbound: design:707,:719. A decision record; the design line :707 already states the fact. Fate: ARCHIVE (small) or fold into design:707 and DELETE.
18. offchain-verify/ (12K): result.ndjson (26 packages verified), verify-offchain.mjs. Evidence for design:122-129 claim. result.ndjson linked from test/fixtures/eas-scan/README.md:62,:82 (breaks on move); cited prose in adversarial-review-2. Not used by tests (no code reads it). Fate: ARCHIVE; update 2 README links.
19. rules-vs-data/ (956K): 
   - samples.ndjson (800K): raw 1,742 fetched attestations. TEST-INPUT SOURCE: read by tool/build_rules_vs_data_sample.dart:50, which builds test/fixtures/rules-vs-data/sample.json.gz (used by process_test.dart and test/service/rules-vs-data.test.ts). Fixture README says "BUILT, not recorded" and derived from it; the gz holds the data but decoded fields only (review kept base fields), so samples.ndjson is the only home of the full original rows (e.g. fields the gz zeroes). Also cited in process_test.dart:1156, event-time.test.ts:51 (comments).
   - indexable.tsv (20K): TEST INPUT (handler_test.dart:290; row-aligned to classified.tsv) and build tool input (:44).
   - tally.tsv, tally-summary.txt, kept-out-counts.txt, proofmode-time-gap.tsv (76K), undecoded.out (16K), fetch.log: evidence for rules-vs-data.md and adversarial-review-2/3. undecoded.out is linked from eas-scan/README.md:88. Not read by code.
   - fetch.mjs, indexable.mjs, tally.mjs, undecoded.mjs: method. `fetch/indexable/tally` read ../../research/eas-crawl/classified.tsv (self-relative).
   Fate: split. KEEP/MOVE indexable.tsv + samples.ndjson (+ classified.tsv) as fixture-sources next to test/fixtures/rules-vs-data/ (or a shared test/fixtures/real-data/); ARCHIVE or DELETE the evidence-only files (tally*, kept-out-counts, proofmode-time-gap, undecoded.out, fetch.log, and .mjs scripts) unless fixture README :88 still wants undecoded.out.

## PROPOSED MOVES (old -> new)
Principle: code-read data goes to test fixtures (not an "archive" that may be pruned); prose goes to docs/archive/ with a banner.
- docs/research/eas-crawl/classified.tsv -> test/fixtures/real-data/eas-crawl/classified.tsv (plus README.md, summary.json, values.out; scripts optional: DELETE or move too)
- docs/review/rules-vs-data/indexable.tsv -> test/fixtures/real-data/rules-vs-data/indexable.tsv
- docs/review/rules-vs-data/samples.ndjson -> test/fixtures/real-data/rules-vs-data/samples.ndjson (800K; alternative: stop tracking it and rely on sample.json.gz if the build tool is dropped)
- docs/review/rules-vs-data/{fetch,indexable,tally,undecoded}.mjs, tally.tsv, tally-summary.txt, kept-out-counts.txt, proofmode-time-gap.tsv, undecoded.out, fetch.log -> docs/archive/review/rules-vs-data/ (or DELETE); if the mjs scripts stay with the data, fix `../../research/eas-crawl/` path.
- docs/review/2026-11-18-rules-vs-data.md -> docs/archive/review/ (or next to fixtures README as provenance)
- docs/review/offchain-verify/ -> docs/archive/review/offchain-verify/
- docs/review/2026-11-18-compliance-rules.md -> EXTRACT to docs/design/compliance-rules.md (V0-V8, D1-D24), then archive original
- docs/review/2026-11-18-spec-and-library-changes.md -> docs/archive/review/ (after status check/EXTRACT)
- docs/review/{adversarial-review-2,3,4, cold-read, section-18-approvals}.md -> docs/archive/review/ (or DELETE)
- docs/review/{domain-changes-review, glossary-adr-check}.md -> DELETE
- docs/research/{schema-agnostic-redesign, dashboard-data-model-vs-read-api, engine-node-postgis-split}.md -> docs/archive/research/
- docs/research/2026-11-18-rpc-ingestion-route.md + rpc-route/ -> docs/archive/research/ (or docs/design/ if RPC route stays a live option)
- docs/research/2026-11-19-h3-build-spike.md -> EXTRACT into build_h3.sh header/deploy.md, then docs/archive/research/

## NON-DOC FILES THAT NEED EDITING FOR THE ABOVE
1. packages/index-engine/test/handler_test.dart (lines 286-290: two paths + comment)
2. packages/index-engine/tool/build_rules_vs_data_sample.dart (lines 1-2 comment, 15 `_review`; 16 `_out` unchanged)
3. packages/index-engine/tool/build_h3.sh (line 5 comment)
4. test/fixtures/rules-vs-data/README.md (line 3 links, plus any others to samples.ndjson/indexable.tsv)
5. test/fixtures/eas-scan/README.md (lines 47, 62, 82, 88, 98, 113 links)
6. test/fixtures/*/README.md others: only the two above reference these docs
7. Comments only (optional): packages/index-engine/test/{process_test.dart:55-63,1155,1218; location_test.dart:749; location_types_test.dart:84,297}, test/service/{rules-vs-data.test.ts:1-4,event-time.test.ts:51}
8. docs/review/rules-vs-data/{fetch,indexable,tally}.mjs lines 7/5/7 only if they stay and classified.tsv moves
Doc files needing link repair after the move: docs/README.md:8-9, docs/design/2026-11-17-location-index-api-design.md (:4,:5,:11,:124,:130,:249,:313,:468,:523,:547,:568,:572,:574,:634,:646,:654,:668,:681,:688,:706,:707), ADR 0003:13, 0004:19, 0009:23.
No changes needed in mise.toml, compose, CI, package.json, .claude, GLOSSARY.md, README.md.
