# Docs tightening — report, round 1

Workstream `docs-tightening`, item 3 of #38. Raw audits: [notes/](../notes/) (per-doc table: [notes/doc-map.md](../notes/doc-map.md)). Audited at `a57426e`.

## 1. Summary

- The current docs are accurate where they are small (README, deploy.md, ADRs, GLOSSARY, data-model.md) and stale or bloated where they are history (design doc, 16 research/review notes). No broken links.
- The real problem is audience: **nothing is written for API consumers**, operators have a deploy guide but no runbook, and ~5,000 lines of build-phase history sit beside live docs, indexed as if current.
- Recommendation, after adversarial review cut the scope: two issues. (1) Archive history, rehome test data, banner the design doc, fix stale claims and trim agent docs. (2) Fill the real gaps: an API consumer guide and an operator runbook section. A third (retire the `design §N` anchors) is a later follow-up.
- Open: 3 product questions, 5 technical questions.

## 2. Findings

**Audiences.** Four: *operators* (run and deploy the service), *API consumers* (query it: dashboard ETL, MCP, GIS users), *contributors* (change it), *agents* (coding agents; read what contributors read plus `AGENTS.md`). Mapping:

| Audience | Has today | Missing |
|---|---|---|
| API consumers | README pitch (`README.md:1-12`) | base URL, example curls (bbox, time, attester, chain, `limit`, `cursor` via `rel:next`), meaning of the two flags, QGIS via OGC API Features, data-lag note. Endpoint reference is `api-swagger`'s. |
| Operators | `docs/deploy.md` (accurate) | runbook: trigger jobs (`POST /admin/*`, undocumented, blocks until the run ends, 409 when running), job status (`/v1/chain/list` `last_sync_error`), adding a chain (`config/chains.json`, boot-only, written nowhere), rotating `ADMIN_TOKEN`, restore/reset, failure modes (EAS retries 3x, no 429 handling), 21 chains of which 3 `synced:false` |
| Contributors | README dev section, ADRs, GLOSSARY, `data-model.md` | ADR index, single-test command in `AGENTS.md`; (a short architecture overview is optional, see section 3) |
| Agents | `AGENTS.md` (25 lines of pointers), `CODING_STANDARDS.md`, `docs/agents/*` | repo layout and docs map in `AGENTS.md`; `docs/agents/*` is template residue |

**Stale or wrong, verified against code** ([notes/audit-operator-readme.md](../notes/audit-operator-readme.md), [audit-design-diagrams.md](../notes/audit-design-diagrams.md)):
- README env table omits required `DATABASE_URL`, `ENGINE_PATH` (`src/main.ts:1-7`); the `mise run start` example needs the engine built first.
- `docs/deploy.md:7` "CI runs on every push": `paths-ignore` (`.github/workflows/ci.yml:8-12`) skips docs-only pushes and branch pushes without a PR. Note the test TSVs under `docs/**` currently sit inside that ignore, so editing only them skips CI; rehoming fixes that.
- Design doc: discovery cursor (`D:408`), "upsert" and time budget (`D:428-429`), admin routes "only start a job" (`D:495`), unused columns still described (`D:368-394`; seven chain columns, `field_map`, `schema_chains` metadata, `sync_state.last_*` are never written), job cadence "left to builder" (`D:542`, decided: 10 min / daily).
- `data-model.md`: `DM:5` names merged branch; `DM:13` wrong; its 8 open questions are all still true and belong in issues.
- GLOSSARY: current with ADR 0011, but ~25-30% is design narrative duplicating ADR 0006/0010; missing `ingested_at`, `signature_status`, `bbox`, H3 cell, issue codes.
- ADRs: consistent front matter; no index; ADR 0011 cites rotted "design §7.3, O9" and points to #39 for issue codes. `AGENTS.md` claims seven triage labels; `needs-info` and `ready-for-human` do not exist (`gh label list`).
- `.claude/skills/mermaid-diagrams/` (vendored, 9 files, mentioned nowhere) and a tracked `.claude/settings.json` holding one user's allowlist: out of docs scope, flagged to owner.

**History.** `docs/research/` and `docs/review/` hold 15 prose notes (~3.8k lines) plus data/scripts. Link check clean, but a move breaks real code: `packages/index-engine/test/handler_test.dart:288-290` reads `classified.tsv` and `indexable.tsv`; `tool/build_rules_vs_data_sample.dart:15` reads `indexable.tsv` and `samples.ndjson`; three review `.mjs` scripts use relative paths; `build_h3.sh:5` and two fixture READMEs link into them. The design doc carries 76 `design §N` comments (src 41, packages 23, test 11, migrations 1). The eas-scan fixture README also links `offchain-verify/result.ndjson`, `undecoded.out` and `rules-vs-data.md`. Editing `build_h3.sh` forces one H3 rebuild (mise `sources`). No link checker exists, so "no broken links" is a manual gate. `docs/review/2026-11-18-compliance-rules.md` holds V0-V8/D1-D24 rule text that ADR 0009 points to: extract or keep. `domain-changes-review` and `glossary-adr-check` have no inbound references. `2026-11-19-compliance-rules-0.1.md`, named at `domain-changes-review.md:14`, never existed.

## 3. Recommendation

**Target structure**
```
README.md              pitch + audience links; keeps its short dev section (a CONTRIBUTING.md would only duplicate it)
AGENTS.md              + repo layout, docs map, single-test command
CODING_STANDARDS.md    unchanged
GLOSSARY.md            trimmed to vocabulary; missing terms added
docs/README.md         (exists) rewrite as docs map by audience
docs/api.md            consumer quickstart; links to Swagger/OpenAPI (api-swagger) for the reference
docs/deploy.md         + an "Operating" section: manual jobs, status, add a chain, token rotation, failure modes
docs/diagrams/data-model.md   kept, trimmed
docs/adr/README.md     index + "ADRs are living, edit in place with a dated note"
docs/design/…          frozen, banner "point-in-time; code wins"
docs/archive/{research,review}/   cited prose history with banner (uncited notes deleted; git keeps them). docs/research/issue-38/ stays out of the move
test/fixtures/real-data/          classified.tsv, indexable.tsv, samples.ndjson (test inputs)
```

**Options considered.** (A) Delete all history: loses ADR-cited rationale, breaks links; rejected. (B) Leave in place and add banners: cheapest, but the docs index still presents 5k lines as live; rejected as end state, fine for the design doc. (C) **Archive + extract + rehome test data (chosen):** history stays in-repo behind an obvious label, live docs shrink, test inputs stop living in `docs/`. Design doc: freeze in place now (anchors keep resolving), later retarget the `design §N` comments to ADRs/architecture.md, then move it. Rewriting it in place was rejected: it is a decision log, and ADRs cite it.

**Rule for history:** archive what is cited by an ADR, the design, code or a fixture; delete what nothing cites (git keeps it). **Scope cut (review):** `CONTRIBUTING.md` would duplicate the 20-line README dev section, a separate `operations.md` would overlap `deploy.md`, and `architecture.md` would overlap `data-model.md`, GLOSSARY and the ADRs. Only the API guide fills a real gap. If the owner still wants one orientation page, a ~150-line `architecture.md` is a later option; the outline is in `notes/audit-design-diagrams.md` section 4.

**Candidate: consumer docs live in Scalar at `/docs`** (human's choice of self-hosted Scalar from `api-swagger`; open CORS on public GET routes confirmed). Whether Scalar can carry prose guides, not just reference, is `api-swagger`'s round-2 research; this plan holds for both outcomes.
- *Moves to Scalar (OpenAPI `info.description`, tag and operation descriptions, examples):* what the index is, base URL, the two flags and `source`/`type`/`signature_status` meanings, bbox/time/attester/chain query recipes as per-parameter examples, pagination via `rel:next`, `limit` limits (REST refuses over 1000, OGC clamps), time formats (ADR 0008), the data-lag note, QGIS/OGC Features hookup (if Scalar supports markdown sections).
- *Stays in the repo:* operator runbook and deploy (`deploy.md`), ADRs, GLOSSARY (Scalar descriptions link to rendered glossary terms or copy only one-line definitions; the code is the single source per CODING_STANDARDS "Generated beats hand-written"), data-model.md, anything about running or changing the service. README keeps one pointer to `/docs`.
- *Effect on issue 2:* `docs/api.md` becomes "write the consumer prose into the OpenAPI descriptions" (owned jointly with `api-swagger`, in `src/app.ts` schemas, so it is code, not a doc file) and a README pointer. If Scalar can only render reference, `docs/api.md` stays as drafted. The repo then has no hand-written consumer doc to drift, but doc edits become code changes that pass `mise run check`.
- *Technical question added:* is the `/docs` prose-capable, and should glossary terms be injected into descriptions from `GLOSSARY.md` or duplicated?

**Order.** Issue 1 first (mechanical, and the data move must land in the same PR as the `.dart` edits), issue 2 after; the API guide waits for `api-swagger` (link target) and the "update after" items below.

**ADR conflicts.** None. ADR 0011 needs a ref fix, not a change.

## 4. Proposed scope

**In:** the structure above; link repair in `docs/README.md`, design doc, ADRs 0003/0004/0009/0011; edits to `handler_test.dart` (286-290), `build_rules_vs_data_sample.dart` (1-2, 15), `build_h3.sh:5`, both fixture READMEs (`test/fixtures/eas-scan`, `test/fixtures/rules-vs-data`); `AGENTS.md` label claim fixed; `docs/agents/*` trimmed.
**Out:** endpoint reference (api-swagger); offchain/listener docs; `.claude/` cleanup (owner's call); generating data-model ER from migrations (nice-to-have); retiring `design §N` anchors (follow-up).
**Update after other workstreams:** the deploy.md operating section and the rest of `deploy.md` (listener changes ingestion triggers, cadence, env vars); the design-doc banner's list of what v2 moves out (offchain intake `POST /v1/attestation/*`, `verify-offchain`, listener); `docs/api.md` (new endpoints, `source=geo_index` records); `GLOSSARY.md` (offchain terms); the "Nothing is backed up" paragraph in `deploy.md:67` (stops being true once offchain records exist).

**Candidate issues (epic "Tighten documentation" + 2 sub-issues)**
1. **Archive history, fix stale claims, trim.** Move the 3 test-input files to `test/fixtures/real-data/` with the `.dart`/script/README edits in one PR; archive cited notes, delete uncited ones (`domain-changes-review`, `glossary-adr-check`, evidence data nothing reads); banner the design doc (list stale sections, extract live-only content first: v2 intake to the offchain issue, geocoding/IPFS/RPC to issues, Base Sepolia EAS version fault, EAS Scan quirks into deploy.md); rewrite `docs/README.md`; ADR index; fix README env table, `deploy.md:7`, `data-model.md` stale lines (move its open questions to issues), GLOSSARY narrative trim and missing terms, `AGENTS.md` label claim and map, `docs/agents/*` template residue. Gate: `mise run check` green, manual link check.
2. **Consumer guide and operator section.** `docs/api.md` (quickstart: base URL, curls, flags, pagination, QGIS; links to the OpenAPI/Swagger reference) and the "Operating" section in `deploy.md`. Blocked by 1 and `api-swagger`.
Follow-up (not in the epic): retarget the 76 `design §N` comments to ADRs/code, then move the design doc to the archive.

## 5. Unknowns and questions

*Product*
1. Who is the primary reader to optimise for: dashboard/MCP developers, GIS users, or operators? It sets the order of issue 2. Assumed: API consumers first.
2. Delete or archive the build-phase history? Assumed archive (history is ADR-cited and cheap in git); deletion is the alternative for the two unreferenced reviews and the evidence data.
3. Is a LICENSE/CHANGELOG wanted? Outside "tighten docs"; not planned. Is `.claude/settings.json` meant to be shared?

*Technical*
1. Do the new triage labels `needs-info`/`ready-for-human` get created, or does `AGENTS.md` change? Assumed: create the labels (smaller doc).
2. Exact flag field names in the record response (`compliant`, `location_valid`?) were not confirmed from a live record; the API guide must take them from the OpenAPI output.
3. Whether the unused migration columns are dropped (then `architecture.md` says nothing about them) or documented as dead: a code decision, not docs.
5. Is Scalar `/docs` prose-capable, and are glossary terms injected or duplicated (see section 3)? Depends on `api-swagger` round 2.
4. `.mjs` evidence scripts in `rules-vs-data/` still run after moving? Archive without promising they run.

**Overlaps to flag.** `api-swagger`: owns the endpoint reference, OpenAPI and (candidate) the consumer prose in Scalar `/docs`; issue 2 depends on it and may become shared work in the same OpenAPI descriptions. `offchain-onboarding`: its report moves the v2 design (design §9.1/9.3) into an epic and adds ADR 0012; freezing the design doc (issue 4) must wait for or accompany that extraction. `onchain-listener`: consumes `docs/research/2026-11-18-rpc-ingestion-route.md` and `rpc-route/`; do not archive those until its report lands (archive with a pointer, or leave until the listener epic is filed).

## 6. Confidence and what was verified

Four read-only audits against `a57426e` and the live service (GET only: `/health`, `/`, `/collections`, `/openapi.json`, `/conformance`, `/v1/stats`, `/v1/chain/list`, all 200, links https): job cadence, health body, env vars, admin route behaviour, route list, migration columns, link integrity, inbound references from code. Confidence high on stale-claim lists and on the move cost; medium on "only home" calls for research notes (not re-checked against every ADR) and on the glossary overlap percentage. **Adversarial review** ([notes/adversarial-review-r1.md](../notes/adversarial-review-r1.md)) confirmed 14 claims and corrected the rest above (21 chains not 22, 76 anchors, 15 notes, `deploy.md:7`, missed fixture links, scope cut from 4 issues to 2). **Not yet done:** a read of the `api-swagger` and `onchain-listener` reports (not yet written; only `offchain-onboarding` was read), and a QGIS/OGC walkthrough to prove the API guide steps.
