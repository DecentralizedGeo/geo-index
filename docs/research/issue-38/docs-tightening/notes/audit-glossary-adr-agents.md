# Audit: GLOSSARY, ADRs, AGENTS, agents docs, .claude (read-only)

## GLOSSARY.md (235 lines, ~55 terms, two-pass narrative in Relationships)
- Audience: contributors and agents (CODING_STANDARDS says identifiers use glossary terms). Not operators/API consumers.
- Largely current with ADR 0011: "Event time" and "Event timestamp" both present and consistent. No plausibility term. Sole stale-ish item: "Event timestamp" lists names inline (`actionDate`, `timestamp`) that duplicate rule_set.dart name lists (strict list lives in code, loose list in code); copy will rot.
- Missing but used in code/API: `ingested_at`, `signature_status` (term exists as "Signature status" but not the field), `has_geometry`/`revoked`/`issue`/`event_time` filters (partly in ADR 0006), `bbox`, stats/chains/schemas routes, issue codes (only `mixed_base_field_names` is in ADR 0004; "Issue lookup table" points nowhere in glossary), job names (discovery/sync/sweep/reprocess are covered as Operations), `revocable` (glossary says only "avoid flag for revocable"), "cell" / H3 / geohash (used inside SRS and Location type entries but not defined).
- Overlong entries that are design narrative, not vocabulary: Compliant (two paragraphs), Location type registry (lists fourteen types, suffix rules), Version (rule-set contents "0.1 and 0.2.0 today" will rot), Geometry, Location-valid, and the whole "Relationships" two-pass bullet (belongs to ADR 0006/0010 already; duplicated three times). Candidates to cut ~25-30%.
- Contradiction risk: "Check" action defined as verify+validate without storing; no code/route uses it as defined. "Type" entry (onchain/offchain) vs "Location type" and "Generation/Version" - fine but "Type" is a weak term for a glossary.
- Structure: sections by Services/Actions/Operations/... fine; alphabetical order absent; no index.

## ADRs 0001-0011 (docs/adr)
- Front matter: all 11 have identical YAML (status, date_accepted, last_updated); only 0011 adds date_proposed. Consistent enough; no supersedes/superseded_by key. ADR 0008 was edited in place on 2026-12-04 (last_updated bump + "Until 2026-12-04..." paragraph) rather than superseded; 0004 and 0006 likewise carry inline "Until 2026-11-20 ... renamed" notes. Convention: living ADRs, not immutable. Decide and state it (nowhere stated).
- No broken relative ADR links found. No ADR index/README (docs/README.md only links the folder).
- Contradictions: ADR 0011 says issue codes renamed `event_timestamp_*` -> `event_time_*` and lists them only in issue #39 (external, not in-repo). ADR 0004 vs 0011: no conflict (0004 is schema names, 0011 reads event fields). ADR 0006 flags text matches ADR 0010 correctly. ADR 0011 cites "design §7.3, O9" - design doc section refs; docs/design is pre-build and not updated, so those refs are historical and rot-prone (only occurrence found in ADRs). Migrations 0001 still has event_timestamp; 0003 drops it - consistent.
- Code: src/app.ts and rule_set.dart reflect ADR 0011; no leftover event_timestamp property in src/.

## AGENTS.md (25 lines), CODING_STANDARDS.md (34), docs/agents/*
- AGENTS.md is a pointer file only. Missing for a coding agent: repo layout (src/ Node, packages/index-engine Dart, migrations, config/chains.json), how to run one test (mise task names), stack summary, docs map (docs/README.md exists but AGENTS.md does not point to it). Has no mention of the `.claude/agents/implementer` flow.
- CODING_STANDARDS.md: good, project-specific, not template. Slightly generic in places; references "the spec" without a path (spec is docs/design/...).
- docs/agents/domain.md: stale template: "ADRs once the first one is written" / "once it exists" though 11 ADRs exist; example tree uses template ADR names (`0001-event-sourced-orders.md`, `0002-postgres-for-write-model.md`), mentions multi-context GLOSSARY-MAP.md and "/improve-architecture", and the ADR-0007 example quote. Can shrink to ~10 lines.
- docs/agents/issue-tracker.md: 47 lines; "Pull requests as a triage surface" section is set to "no" but still carries ~8 lines of PR commands; "Wayfinding operations" (map/child/frontier/claim, `wayfinder:*` labels) is unused by this repo (no wayfinder labels exist). Candidates for cut.
- docs/agents/triage-labels.md: template tail "Edit the right-hand column to match..." and the left column header "Label in supermatt" remains. `gh label list`: present = bug, enhancement, needs-triage, ready-for-agent, wontfix (+ GitHub defaults). MISSING: needs-info, ready-for-human. AGENTS.md says "seven default labels" but only 5 of 7 exist; wayfinder:* labels also absent.
- docs/agents/cross-model.json: 7 lines, fine; `omp`/`cursor` keys unused; AGENTS.md "External peers" mentions `jury` skill.
- Repo-level files: no CONTRIBUTING.md, LICENSE, or CHANGELOG tracked (git ls-files). README.md and docs/README.md exist; docs/deploy.md exists.

## .claude/
- Tracked: .claude/.gitignore, settings.json, agents/implementer.md, skills/mermaid-diagrams/ (9 files: README, SKILL.md, 7 references; added in commit f0e01a6 "chore(agents): add the mermaid-diagrams skill"). Vendored third-party skill: appropriate only if all contributors' agents need it; nothing in AGENTS.md, CODING_STANDARDS or docs mentions mermaid (docs/diagrams/data-model.md is the only diagram use). It is ~8 reference files of generic syntax docs; consider removing and relying on a user-level plugin. Untracked/ignored: .claude/worktrees (ignored by .claude/.gitignore).
- .claude/settings.json (tracked) contains personal allowlist entries unrelated to this repo: `pnpm exec tsc`, `glab mr view`, `pacman -Qqem`, `mcp__kanzo__*`, `mcp__ccd_*`, `mcp__terminal__*` — leaks one user's environment into a shared repo; candidate to trim or move to settings.local.json.
- implementer.md: project-specific, references `implement-spec` skill not in repo and `supermatt:tdd`; fine for this user, opaque to others.

## Audiences
- GLOSSARY, CODING_STANDARDS, AGENTS, docs/agents/*, .claude/*: coding agents and contributors.
- ADRs: contributors and reviewers; ADR 0007/0008/0006 consequences also matter to API consumers but are not written for them.
- docs/README.md: contributors browsing docs; nobody links to it from root README except via docs folder (not verified) and AGENTS.md does not.
- docs/deploy.md: operators. API consumers: nothing in docs targets them (see swagger issue #38).
