# Epic: Tighten documentation

Part of #38 (item 3). Draft: not posted. Evidence: `docs/research/issue-38/docs-tightening/report.md` and `notes/`.

## Problem and motivation

The v1 service is live, but its docs were written for the build, not for the people who now use it.
- **Nothing is written for API consumers.** The README is a pitch. A newcomer finds no base URL, no example queries, no explanation of the flags, no paging or time-format guidance and no GIS hookup. `/openapi.json` is a skeleton with no descriptions.
- **Operators have a deploy guide but no runbook.** The admin routes, job status, adding a chain and failure modes are written nowhere. `docs/deploy.md:7` wrongly says CI runs on every push.
- **~5,000 lines of build-phase history** (the design doc, 15 research and review notes) sit beside live docs and are indexed as current. The design doc is stale in places (discovery cursor, upsert, time budget, admin routes, unused columns, cadence).
- Smaller faults: the README env table omits required `DATABASE_URL` and `ENGINE_PATH`; `AGENTS.md` claims two triage labels that do not exist; `docs/agents/*` is template residue; no ADR index; GLOSSARY is ~25-30% narrative duplicating ADRs.

## Users and use cases

| Audience | Needs |
|---|---|
| **API consumers** (first priority: dashboard ETL, MCP, GIS users) | Find the service, query by area, time, attester and chain, page through results, understand the flags and provenance, load into QGIS |
| Operators | Release, trigger and monitor jobs, add a chain, recover |
| Contributors | Know which docs are current, where decisions live |
| Agents | A map of the repo and docs; accurate vocabulary |

## Goals and non-goals

**Goals:** a consumer can use the service from `/docs` alone; live docs are accurate; history is clearly separated, with nothing cited lost; every doc has one audience and one home.
**Non-goals:** the endpoint reference and OpenAPI mechanics (`api-swagger`); docs for offchain intake and the listener until they are built; an `architecture.md`, a `CONTRIBUTING.md` or a `docs/api.md` (each duplicates something that exists or drifts).

## Proposed solution

Docs as code. Consumer prose lives in the OpenAPI document and renders in the self-hosted Scalar reference at `/docs`, which supports Markdown in `info.description` and tag descriptions (headings become the sidebar) but not separate guide pages. History is archived if cited and deleted if not. Test inputs leave `docs/`.

Target structure:
```
README.md              consumer front door (pointer to /docs), short dev section, fixed env table, link to deploy
AGENTS.md              + repo layout, docs map, single-test command
GLOSSARY.md            vocabulary only; missing terms added
docs/README.md         docs map by audience
docs/deploy.md         + "Operating" section; line 7 fixed
docs/adr/README.md     index; "ADRs are living: edit in place with a dated note"
docs/design/…          frozen, banner "point-in-time; code wins"; stays in place so 76 `design §N` comments resolve
docs/diagrams/data-model.md   stale lines fixed; open questions moved to issues
docs/archive/{research,review}/   cited notes, banner (docs/research/issue-38/ excluded)
test/fixtures/real-data/          classified.tsv, indexable.tsv, samples.ndjson
```

## Requirements

- Consumer guide covers: what the index is and base URL; reading a record and its flags, `source`, `type`, `signature_status`; recipes for bbox, `datetime`/`event_time`, attester, chain, `extras`; paging via `rel:next` and the `limit` rules (REST refuses over 1000, OGC clamps); time formats per ADR 0008; data lag; QGIS via OGC API Features.
- Guide prose is written only in `info.description` and tag descriptions; operation, parameter and field descriptions stay with `api-swagger`.
- Archive rule: archive what an ADR, the design, code, a fixture or another issue cites; delete what nothing cites.
- Moving the test inputs lands in one PR with the `handler_test.dart`, `build_rules_vs_data_sample.dart`, `build_h3.sh` and fixture-README edits.
- Vocabulary follows GLOSSARY.md; no ADR is changed except a reference fix in ADR 0011 and links in 0003, 0004, 0009.

## Acceptance criteria

See each sub-issue. The epic is done when both are merged, `mise run check` is green, and a reader with only `/docs` can complete the consumer walkthrough.

## Open risks

- Scalar may render Markdown tables poorly in the pinned version (checked in sub-issue 1).
- `api-swagger`'s completeness test will not check `info.description`; the example test here is the only guard against guide drift.
- The guide edits `src/`, so doc changes need a PR and the full gate.
- If the human reverses the `onchain-listener` narrowing, the RPC notes archive and cadence text need revisiting.
- Evidence scripts moved to the archive may no longer run; the archive says so.

## Dependencies

- Sub-issue 1 is blocked by `api-swagger` sub-issue 1 (complete OpenAPI document) and sub-issue 2 (Scalar at `/docs`).
- Update after (not blocking): `deploy.md` cadence text and design §9.2 after `onchain-listener`'s faster poll; `deploy.md:67` ("nothing is backed up"), manual-job semantics and glossary offchain terms after `offchain-onboarding`; the design banner lists §9.1/§9.3 as superseded by the offchain epic and ADR 0012, with live-only v2 content extracted into that epic first.
- The guide waits for offchain intake and then adds browser submission (CORS on the offchain POST routes is approved).
- Archiving `docs/research/2026-11-18-rpc-ingestion-route.md` and `docs/research/rpc-route/` waits until the separate RPC research issue links to them.

## Follow-ups, not in this epic

- Retire the 76 `design §N` code comments (point them at ADRs or code), then move the design doc to the archive.
- Drop or use the never-written columns (chain discovery and revocation `last_*`, `schemas.field_map`, `schema_chains` metadata, `sync_state.last_*`): a code decision.
- For the owner, nothing more: LICENSE, CHANGELOG, `.claude/settings.json` (tracked, holds one user's allowlist), `.claude/skills/mermaid-diagrams` (vendored, referenced nowhere).

---

## Sub-issue 1: API consumer guide in the OpenAPI document

**Scope.** Write `info.description` and tag-level descriptions (sections listed under Requirements). Rewrite the top of `README.md`: one paragraph and a pointer to `/docs`.
**Out:** operation, parameter and field descriptions; the offchain intake routes (guide updated after they ship).
**Blocked by:** `api-swagger` sub-issues 1 and 2.
**Acceptance criteria**
- [ ] A test extracts every URL example from `info.description` and tag descriptions and runs it against the test app: each returns 200 with the documented keys.
- [ ] The same examples return 200 against the live service after deploy.
- [ ] The `/docs` sidebar shows the guide headings (network-panel check, as in `api-swagger`); Markdown tables render, or the guide avoids them.
- [ ] One fresh-eyes walkthrough, recorded in the PR: using only `/docs`, list records in a bbox, filter by attester, and add the service to QGIS.
- [ ] README points to `/docs`; its env table lists `DATABASE_URL` and `ENGINE_PATH` and the `mise run start` example says to build the engine first (the latter two shared with sub-issue 2: whoever lands first).
- [ ] `mise run check` green.

## Sub-issue 2: Archive history, fix stale claims, add the operator section

**Scope.** One PR (no blockers; can start now):
- Move `classified.tsv`, `indexable.tsv`, `samples.ndjson` to `test/fixtures/real-data/`, with edits to `packages/index-engine/test/handler_test.dart` (286-290), `tool/build_rules_vs_data_sample.dart` (1-2, 15), `tool/build_h3.sh:5` (forces one H3 rebuild), and the two fixture READMEs (`test/fixtures/eas-scan`, `test/fixtures/rules-vs-data`).
- Archive cited notes under `docs/archive/` with a banner; delete uncited ones (`domain-changes-review`, `glossary-adr-check`, evidence data nothing reads). Extract `2026-11-18-compliance-rules.md` rule text first or keep it (ADR 0009 points to it).
- Banner the design doc listing stale sections (§8 chain columns, §9.1 cursor, §9.2 steps 6-7, §14); extract live-only content first (v2 intake to the offchain epic, geocoding/IPFS notes, Base Sepolia EAS version fault, EAS Scan quirks into `deploy.md`).
- Rewrite `docs/README.md`; add `docs/adr/README.md`; fix ADR 0011's rotted ref and links in ADRs 0003, 0004, 0009.
- Fix `deploy.md:7`; add an "Operating" section (manual jobs via `POST /admin/*`, which block and answer 409/404; reading `last_sync_error` in `/v1/chain/list`; adding a chain in `config/chains.json`, read at boot; token rotation; reset; failure modes). Point to `src/main.ts` for intervals instead of hard-coding them.
- Fix `data-model.md` stale lines (`DM:5`, `DM:13`, `eas_scan_url`, `engine_error`, cadence) and move its 8 open questions to issues.
- Trim GLOSSARY narrative to pointers, add missing terms (`ingested_at`, `signature_status`, `bbox`, H3 cell, issue codes). Add repo layout, docs map and single-test command to `AGENTS.md`; trim `docs/agents/*` template residue; create labels `needs-info` and `ready-for-human`.

**Acceptance criteria**
- [ ] `mise run check` green.
- [ ] A one-off link-check script (not committed) reports zero broken relative links across `docs/**` and root `*.md`.
- [ ] No cited path is left dangling; every old path is listed in the PR as moved, archived or deleted.
- [ ] Every item in the report's stale-or-wrong list is fixed or ticketed.
- [ ] Each operator step in the new section (trigger sync, read `last_sync_error`, add a chain) was tried once on a local stack, and the PR says so.
- [ ] `docs/research/issue-38/` is untouched by the move.
