# Adversarial review, round 1 (docs-tightening report)

Checked against `a57426e`. Read-only.

## Confirmed (file:line)

1. README env table lacks `DATABASE_URL`, `ENGINE_PATH` (`README.md:39-45`; required per `src/main.ts:2-3`). `mise run start` has no `engine:build` dependency (`mise.toml` `[tasks.start]`).
2. Admin routes block until the run ends and answer 409 `run_in_progress` (`src/app.ts:490-518`, `await jobs.*()`); 404 when `ADMIN_TOKEN` unset (`src/app.ts:485`).
3. 3 chains `synced:false` in `config/chains.json`.
4. CI skips docs-only changes: `.github/workflows/ci.yml:8-12` `paths-ignore: ["**.md", "docs/**"]`.
5. `deploy.md:7` "CI runs ... on every push" is wrong.
6. `handler_test.dart:288-290` reads `docs/research/eas-crawl/classified.tsv` and `docs/review/rules-vs-data/indexable.tsv`.
7. `build_rules_vs_data_sample.dart:2,15` and `build_h3.sh:5` point into docs/.
8. `gh label list`: `needs-info`, `ready-for-human` missing; `docs/agents/triage-labels.md:11,13` and `AGENTS.md:17` claim them.
9. `deploy.md:67` "Nothing is backed up", with an offchain caveat already in the same sentence.
10. Design `D:408` "starts discovery again from an empty cursor" is stale: `src/discovery.ts:14` "Discovery keeps no cursor".
11. Design `D:428` "Upsert records": sync inserts `ON CONFLICT (chain_id, uid) DO NOTHING` (`src/sync.ts:186`).
12. Design `D:495` "each only starts a job": the routes block (see 2). Cadence 10 min / daily: `src/main.ts:22`.
13. `data-model.md:5` names `feat/2-geo-index-v1`, which is merged.
14. GLOSSARY has no `ingested_at`, `signature_status`, `bbox` entries.

## Refuted or imprecise

- "22 chains": `config/chains.json` has **21** entries (18 synced, 3 not).
- "~65 `design §N` comments": **76** (src 41, packages 23, test 11, migrations 1). The retarget follow-up is ~15% bigger than stated.
- `deploy.md:7` is wrong in two ways. Docs-only pushes skip CI, and so do branch pushes without a PR (`ci.yml:2-4`). CI runs on PRs and on pushes to main only.
- "16 prose notes": 5 in research/ plus 10 in review/ = **15**, not counting the untracked `issue-38/`.
- `docs/README.md` already exists (a 6-row folder table). Issue 2 lists it as new; it is an edit.

## Missed by the move plan

- The rehome list covers 3 files. `test/fixtures/eas-scan/README.md:62,82,88,98,113` also links `docs/review/offchain-verify/result.ndjson`, `rules-vs-data/undecoded.out` and `2026-11-18-rules-vs-data.md`. Code doesn't read them, so archiving them only needs link repair, but the plan must list them.
- `docs/research/issue-38/` (this workstream and its siblings) sits inside `docs/research/`. Archiving research/ must exclude or move it on purpose.
- CI interaction: the test inputs now live under `docs/**`, so a PR that changes only `classified.tsv` or `indexable.tsv` skips CI, even though the Dart tests read them. Rehoming fixes this, and the report should say so. Keep the data move in the same PR as the `.dart` edits; otherwise a docs-only PR merges without CI and breaks main.
- Nothing in `mise run check` or CI checks links. The gate "no broken links" in issue 1 is manual unless a checker is added, which would be new scope.
- `build_h3.sh` is a `sources` entry of `mise` task `engine:h3`. Editing its comment invalidates the cache and forces one H3 rebuild. Harmless; worth noting.
- Checked, nothing breaks: `.dockerignore`, Dockerfile COPY (no docs/ or test/), `package.json`, `.gitignore`, no `.gitattributes` or LFS.

## Challenges to the recommendation

- Archive vs delete: archiving is defensible (ADR 0009 cites `compliance-rules.md`; `onchain-listener` needs `rpc-route`). But the report then deletes 2 reviews. Pick one rule: git history already keeps deleted files, so "archive what is cited, delete the rest" is cleaner and cheaper.
- Scope vs YAGNI: 4 sub-issues and 4 new docs is heavy for "tighten docs".
  - `CONTRIBUTING.md` would duplicate the 20-line README dev section.
  - `operations.md` overlaps `deploy.md`, which already covers health, cadence, reset and the backup stance. Add an "Operating" section there instead (admin routes, adding a chain, rotating the token).
  - `architecture.md` overlaps `data-model.md`, GLOSSARY and the ADRs.
  - Only `docs/api.md` fills a real gap.
  - Suggest 2 issues: (1) archive + rehome + factual fixes; (2) `api.md`, a deploy.md ops section and an AGENTS.md map. Freeze the design doc with a banner inside issue 1.
- An ADR index for 11 ADRs is cheap but optional. An `ls` already shows them in order.

## Stale claims the audits missed

- `deploy.md:7`: the branch-push part (above).
- `test/fixtures/eas-scan/README.md:47` says "all 17 synced chains"; today 18 are synced. It is dated 2026-11-20, so it is accurate as history.
- README never mentions `/v1/issue/list` or the OGC routes, only `/openapi.json` and `/health`. The consumer docs fill this gap.
