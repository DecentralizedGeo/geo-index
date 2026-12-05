# Per-doc audit table (round 1, at a57426e)

Audiences: **OP** operators, **API** API consumers, **CON** contributors, **AG** agents, **HIST** nobody day to day (history).
Detail per area is in the four `audit-*.md` files beside this one.

| Doc | Lines | Audience today | Stale / duplicated / missing | Fate |
|---|---|---|---|---|
| `README.md` | 52 | mixed: API (pitch), CON (dev), OP (env vars) | Env table omits required `DATABASE_URL`, `ENGINE_PATH`; no base URL, curl examples, flag meaning, QGIS; `mise run start` needs engine built first (not said); no list of chains; does not say push to `production` doesn't auto-deploy | KEEP, trim to pitch + 3 audience links; move dev setup to CONTRIBUTING, env table to operations |
| `docs/README.md` | 12 | CON | Describes `design/`, `research/`, `review/` as live folders; no mention of operations/API docs | REWRITE as docs map by audience |
| `docs/deploy.md` | 69 | OP | Accurate. "CI on every push" is wrong (docs-only skipped). No runbook content (manual jobs, status, add chain, token rotation, failure modes) | KEEP; add `operations.md` beside it (or merge as one runbook with deploy as a section) |
| `GLOSSARY.md` | 235 | AG, CON | Current with ADR 0011. ~25-30% is design narrative duplicating ADRs 0006/0010 (Compliant, Location type registry, Version, two-pass Relationships). Missing: `ingested_at`, `signature_status`, `bbox`, H3 cell, issue codes. Event-timestamp entry copies name lists that live in `rule_set.dart` | KEEP; trim narrative to pointers, add missing terms |
| `AGENTS.md` | 25 | AG | Pointers only: no repo layout, no single-test command, no docs map. Claims seven triage labels; `needs-info`, `ready-for-human` don't exist in the repo | KEEP; add 10-line map; fix label claim (create labels or edit text) |
| `CODING_STANDARDS.md` | 34 | AG, CON | Fine, project-specific | KEEP as is |
| `docs/agents/domain.md` | ~60 | AG | Template text: "once the first one is written", example ADR names, multi-context section | TRIM to ~15 lines |
| `docs/agents/issue-tracker.md` | ~45 | AG | Unused PR-triage section; wayfinding section with `wayfinder:*` labels that don't exist | TRIM unless wayfinding is used |
| `docs/agents/triage-labels.md` | ~20 | AG | Header "Label in supermatt", tail "Edit the right-hand column" | FIX |
| `docs/agents/cross-model.json` | | AG | not audited in depth | KEEP |
| `docs/adr/0001-0011` | 15-41 | CON, AG | Same front matter; no `supersedes`; edited in place with "Until <date>" notes (0004, 0006, 0008); 0011 cites rotted "design §7.3, O9" and points to #39 for issue codes. No index | KEEP; add `docs/adr/README.md` index + statement ADRs are living; fix 0011 refs; repair links to moved files in 0003, 0004, 0009 |
| `docs/design/…-design.md` | 783 | CON (history) | Stale: chain cursor columns (`D:368`), discovery cursor (`D:408`), jobs (`D:542`), admin "only starts a job" (`D:495`), time budget (`D:429`), env vars. §17, §18 (~150 "my call" markers) are an approval ledger. ~65 `design §N` comments in src/engine/tests anchor into it. Sole home of: v2 intake design (§9.1/9.3), geocoding/IPFS/RPC notes, EAS Scan quirks (`D:125-139`), chain probe table incl. Base Sepolia version fault (`D:632`), real-data counts | FREEZE in place with banner now; extract still-live content; retarget anchors then move to archive |
| `docs/diagrams/data-model.md` | 619 | CON | Accurate on substance; `DM:5` names merged branch; `DM:13` "only key columns" wrong; open questions 1-8 all still true (belong in issues); duplicates OpenAPI param text (3.5) and engine logic restated from ADRs | KEEP, trim, move open questions to issues; consider generating ER from migrations |
| `docs/research/*.md` (6) | 1.5k | HIST | `2026-11-18-compliance-rules.md` is in `review/` but holds V0-V8, D1-D24 rule text that ADR 0009 points to (extract/keep). H3 spike backs `build_h3.sh`. RPC note is the only how-to for RPC reads (input to `onchain-listener`) | ARCHIVE with banner; see notes/audit-research-review.md |
| `docs/research/eas-crawl/`, `rpc-route/` | | HIST / test input | `classified.tsv` is a test input (`handler_test.dart:288`) | MOVE `classified.tsv` to test fixtures; rest ARCHIVE or delete |
| `docs/review/*.md` (10) | 2.3k | HIST | `domain-changes-review`, `glossary-adr-check` have no inbound refs. A mentioned `compliance-rules-0.1.md` never existed (`domain-changes-review.md:14`) | DELETE the two unreferenced; ARCHIVE the rest |
| `docs/review/rules-vs-data/`, `offchain-verify/` | | test input / evidence | `indexable.tsv`, `samples.ndjson` are test inputs (`handler_test.dart:290`, `build_rules_vs_data_sample.dart:15`); `offchain-verify/` is evidence for item 4 | MOVE test inputs to `test/fixtures/real-data/`; ARCHIVE rest |
| `.claude/skills/mermaid-diagrams/` | 9 files | AG | vendored skill, tracked, mentioned nowhere | candidate to remove (owner's call) |
| `.claude/settings.json` | | n/a | tracked and holds one user's unrelated allowlist | flag to owner |
| Missing | | | CONTRIBUTING, LICENSE, CHANGELOG, API guide, operations runbook, architecture overview, ADR index | see report |
