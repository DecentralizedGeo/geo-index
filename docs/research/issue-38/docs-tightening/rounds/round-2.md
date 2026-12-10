# Docs tightening — report, round 2

Workstream `docs-tightening`, item 3 of #38. Raw audits: [notes/](../notes/) (per-doc table: [notes/doc-map.md](../notes/doc-map.md); review: [notes/adversarial-review-r1.md](../notes/adversarial-review-r1.md)). Audited at `a57426e`. Round 2 applies the human's answers (API consumers first; archive what is cited, delete what nothing cites; LICENSE/CHANGELOG/`.claude/settings.json` out of scope) and reads the `api-swagger` and `onchain-listener` reports.

## 1. Summary

- Small live docs (README, deploy.md, ADRs, GLOSSARY, data-model.md) are mostly accurate; the design doc and 15 research/review notes are history presented as current. No broken links.
- The gap is audience: **nothing is written for API consumers** (the human's first priority) and operators have no runbook.
- Plan, one epic, two sub-issues, consumer first: **(1) API consumer guide written into the OpenAPI descriptions Scalar renders at `/docs`**, plus a README front door; **(2) archive history, fix stale claims, add the operator section**. 2 can start now; 1 waits for `api-swagger`'s complete-document issue.
- Split with `api-swagger` works if the two never edit the same strings (section 3).
- Open: 2 product questions, 2 technical questions.

## 2. Findings

**Audiences.** *API consumers* (dashboard ETL, MCP, GIS users), *operators*, *contributors*, *agents* (read what contributors read plus `AGENTS.md`).

| Audience | Has today | Missing |
|---|---|---|
| API consumers | README pitch (`README.md:1-12`); live `/openapi.json` skeleton (no descriptions, tags or examples; `api-swagger` report §2) | base URL, curls (bbox, time, attester, chain, `limit`, `rel:next`), the two flags, QGIS via OGC API Features, data-lag note; README never mentions `/v1/issue/list` or the OGC routes |
| Operators | `docs/deploy.md` (accurate) | manual jobs (`POST /admin/*`, undocumented; block until the run ends; 409 when running; 404 with no token), status (`/v1/chain/list` `last_sync_error`), adding a chain (`config/chains.json`, read at boot, written nowhere), token rotation, reset, failure modes (EAS retries 3x, no 429 handling), 21 chains of which 3 `synced:false` |
| Contributors | README dev section, ADRs, GLOSSARY, `data-model.md` | ADR index; `AGENTS.md` docs map |
| Agents | `AGENTS.md` (25 lines of pointers), `CODING_STANDARDS.md` (good), `docs/agents/*` | repo layout, single-test command; `docs/agents/*` is template residue |

**Stale or wrong, verified** ([audit-operator-readme](../notes/audit-operator-readme.md), [audit-design-diagrams](../notes/audit-design-diagrams.md), [audit-glossary-adr-agents](../notes/audit-glossary-adr-agents.md)):
- README env table omits required `DATABASE_URL`, `ENGINE_PATH` (`src/main.ts:1-7`); `mise run start` needs the engine built first.
- `docs/deploy.md:7` "CI runs on every push": `paths-ignore` (`.github/workflows/ci.yml:8-12`) skips docs-only and branch-without-PR pushes. The test TSVs under `docs/**` sit inside that ignore today.
- Design doc: discovery cursor (`D:408`), "upsert" and time budget (`D:428-429`), admin "only starts a job" (`D:495`), seven never-written chain columns plus `field_map`, `schema_chains` metadata, `sync_state.last_*` (`D:368-394`), cadence "left to builder" (`D:542`). `data-model.md:5` names a merged branch; its 8 open questions all still hold.
- GLOSSARY is current with ADR 0011 but ~25-30% is narrative duplicating ADRs 0006/0010; missing `ingested_at`, `signature_status`, `bbox`, H3 cell, issue codes. ADR 0011 cites rotted "design §7.3, O9"; no ADR index. `AGENTS.md` claims seven triage labels; `needs-info`, `ready-for-human` do not exist.

**History and move cost.** 15 prose notes (~3.8k lines) plus data/scripts. Real breakage on a move: `packages/index-engine/test/handler_test.dart:288-290` reads `classified.tsv`, `indexable.tsv`; `tool/build_rules_vs_data_sample.dart:15` reads `indexable.tsv`, `samples.ndjson`; three review `.mjs` scripts use relative paths; `tool/build_h3.sh:5` (editing it forces one H3 rebuild); both fixture READMEs (`test/fixtures/eas-scan` also links `offchain-verify/result.ndjson`, `undecoded.out`, `rules-vs-data.md`). The design doc has 76 `design §N` comments (src 41, packages 23, test 11, migrations 1). `2026-11-18-compliance-rules.md` holds V0-V8/D1-D24 rule text that ADR 0009 points to. `domain-changes-review` and `glossary-adr-check` have no inbound references. A `compliance-rules-0.1.md` named at `domain-changes-review.md:14` never existed. No link checker exists.

## 3. Recommendation

**Decisions made this round**
- *Consumer docs path (one, not both):* **consumer prose lives in the OpenAPI document, rendered by self-hosted Scalar at `/docs`.** `api-swagger` §3.3 settles that Scalar renders GitHub-flavoured Markdown in `info.description` and in tag, operation, parameter and schema descriptions, turns `info.description` headings into sidebar entries, and cannot host separate guide pages (paid Scalar Docs). So a short guide goes in `info.description` and details on tags and operations. No `docs/api.md`. This follows CODING_STANDARDS "Generated beats hand-written": the prose is code and passes `mise run check`.
- *Triage labels:* create `needs-info` and `ready-for-human` (smaller docs change).
- *Dead migration columns:* a code decision; suggest a separate issue (drop or use). `architecture.md` is dropped from scope (adversarial review: overlaps data-model, GLOSSARY, ADRs). `CONTRIBUTING.md` dropped (duplicates README dev section).
- *Evidence scripts* in `rules-vs-data/` and `rpc-route/` are archived without promising they still run.
- *History rule:* archive what is cited by an ADR, the design, code, a fixture or another issue; delete what nothing cites.

**Split with `api-swagger` (PM's lean: they own mechanics, we own prose content).** It works with one boundary, to avoid double work in `src/app.ts`: `api-swagger` sub-issue 1 moves existing comments into operation, parameter and field `description` keys and adds tags, operation ids and tests; **this epic writes only `info.description` and the tag-level descriptions** (the guide: what the index is, flags, paging, time formats, recipes, QGIS), after that sub-issue merges. Parameter and operation descriptions stay `api-swagger`'s. The alternative is to fold our issue 1 into their epic as a sub-issue; I recommend keeping it ours because the content, not the mechanics, is the human's priority and needs a consumer's eye.

**Target structure**
```
README.md              consumer front door (one paragraph + link to /docs), short dev section, env table (fixed), link to deploy
AGENTS.md              + repo layout, docs map, single-test command; label claim now true
GLOSSARY.md            trimmed to vocabulary; missing terms added; Scalar links to it on GitHub
docs/README.md         (exists) rewritten as docs map by audience
docs/deploy.md         + "Operating" section; line 7 fixed; backup note owned by offchain epic
docs/adr/README.md     index (through ADR 0012) and "ADRs are living: edit in place with a dated note"
docs/design/…          frozen with banner; stays so the 76 anchors resolve
docs/diagrams/data-model.md   kept; stale lines fixed; open questions moved to issues
docs/archive/{research,review}/   cited notes, banner; uncited deleted. docs/research/issue-38/ excluded
test/fixtures/real-data/          classified.tsv, indexable.tsv, samples.ndjson
```
`/docs` (Scalar) holds the consumer guide; operator, ADRs, glossary and data-model stay in the repo.

**Options considered.** Delete all history (loses ADR-cited rationale; rejected). Banners only (index still presents 5k lines as live; rejected except for the design doc). **Archive-cited / delete-uncited plus rehome test data (chosen).** Separate `docs/api.md` (rejected: a second source for consumer prose that drifts). Rewrite the design doc in place (rejected: ADRs cite it); freeze it and retire the anchors later.

**Compatibility with sibling decisions.** `offchain-onboarding`: v2 intake epic, ADR 0005 amended (keyed by chain, UID, attester) and ADR 0012. The design banner lists §9.1/§9.3 as superseded by that epic and ADR 0012, and live-only v2 content is extracted into the epic before the freeze. `onchain-listener`: narrowed to a faster EAS Scan poll (its round 1 recommends sync every 1 min, discovery hourly, fetch timeout, 120 s overlap); no RPC source, so `rpc-ingestion-route.md` and `rpc-route/` are archived (not extracted) once the separate research issue links to them. **ADR conflicts:** none; ADR 0011 gets a ref fix only.

## 4. Proposed scope

**In:** the structure above; link repairs (`docs/README.md`, design doc, ADRs 0003/0004/0009/0011); code-adjacent edits (`handler_test.dart` 286-290, `build_rules_vs_data_sample.dart` 1-2 and 15, `build_h3.sh:5`, both fixture READMEs); consumer guide in OpenAPI descriptions.
**Out:** endpoint reference and OpenAPI mechanics (`api-swagger`); offchain and listener docs; dropping dead columns (suggest own issue); an `architecture.md`; a follow-up that retires the 76 `design §N` anchors and moves the design doc to the archive. **For the owner, nothing more:** LICENSE, CHANGELOG, `.claude/settings.json` (tracked, one user's allowlist), `.claude/skills/mermaid-diagrams` (vendored, referenced nowhere).
**Update after** other workstreams: `deploy.md` cadence text and design §9.2 (listener; do not hard-code intervals in the Operating section, point to `src/main.ts`); `deploy.md:67` "nothing is backed up" and manual-job semantics (offchain intake; admin "start and return 202" is the listener's); glossary offchain terms; the guide's endpoint list (new `/v1/attestation/*` reach `/docs` through `api-swagger`'s completeness test).

**Candidate issues: epic "Tighten documentation" with 2 sub-issues, in priority order**
1. **API consumer guide in the OpenAPI document, README front door.** Write `info.description` and tag descriptions (what it is and base URL; reading a record and the flags, `source`, `type`, `signature_status`; recipes for bbox, `datetime`/`event_time`, attester, chain, `extras`; paging via `rel:next` and `limit` rules; time formats per ADR 0008; data lag; QGIS/OGC API Features hookup); README top rewritten with one pointer to `/docs`. Blocked by `api-swagger` sub-issues 1 and 2. **Acceptance:** (a) a test extracts every URL example from `info.description` and tag descriptions and runs it against the test app: each returns 200 with the documented keys; (b) the same examples return 200 against the live service after deploy; (c) the `/docs` sidebar shows the guide headings (network-panel check, as in `api-swagger`); (d) one fresh-eyes walkthrough, recorded in the PR: using only `/docs`, list records in a bbox, filter by attester, and add the service to QGIS; (e) `mise run check` green.
2. **Archive history, fix stale claims, add operator section.** One PR: move the 3 data files with the `.dart`/script/README edits; archive cited notes and delete uncited ones; banner the design doc (list stale sections); rewrite `docs/README.md`; ADR index; fix README env table, `deploy.md:7`, `data-model.md`, GLOSSARY trim, `AGENTS.md` map, `docs/agents/*` residue; create the two labels; add "Operating" to `deploy.md`. **Acceptance:** `mise run check` green; a one-off link-check script (not committed) reports zero broken relative links across `docs/**` and root `*.md`; every item in the "stale or wrong" list is fixed or ticketed; each operator step (trigger sync, read `last_sync_error`, add a chain) is tried once on a local stack and the PR says so.

## 5. Unknowns and questions

*Product*
1. Should the consumer guide cover the offchain intake routes now or wait until that epic ships? Assumed: wait, with an "update after" note.
2. Is it fine that consumer prose edits become code changes (PR, `mise run check`) rather than Markdown edits? Assumed yes, per the Scalar decision.

*Technical*
1. Does `api-swagger`'s completeness test also fail on a missing `info.description` or tag description, or only on summaries and operation ids? If only the latter, our test (a) is the only guard. Assumed: our issue adds it.
2. Does `info.description` render Markdown tables acceptably in the pinned Scalar version (`api-swagger` confirms Markdown with alerts; tables not confirmed)? Check in issue 1's network-panel pass.

**Overlaps.** `api-swagger`: boundary above; our issue 1 follows their sub-issues 1-2; `service-doc` link and CORS are theirs. `offchain-onboarding`: design banner, ADR index through 0012, `deploy.md:67`. `onchain-listener`: cadence text in `deploy.md` and design §9.2, RPC notes archived; its report is still round 1 and offers an RPC source as optional, so revisit if the human reverses the narrowing.

## 6. Confidence and what was verified

Four read-only audits at `a57426e` plus a GET-only live probe (all 200, https links) covered cadence, env vars, admin routes, route list, migration columns, link integrity and code references. The round 1 adversarial review confirmed 14 claims and corrected counts, scope and `deploy.md:7`. Round 2 read `api-swagger` round 2 §2-3.3 and `onchain-listener` round 1 §1-3, not their full notes. **Not verified:** that Scalar renders tables in the pinned version; the record's exact flag field names (take them from the OpenAPI output); that archived `.mjs` scripts still run; "only home" calls for research notes (not checked against every ADR); acceptance test (a) is a design, not tried. The scope cut to two issues has not had a second adversarial review.
