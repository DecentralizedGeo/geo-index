## Required gate

`mise run check` is the full required gate: every commit passes it.

## Coding standards

Before writing or reviewing code, read `CODING_STANDARDS.md`: scope (YAGNI), contracts, tests.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `DecentralizedGeo/geo-index`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The seven default triage labels, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root, and ADRs in `docs/adr/`. See `docs/agents/domain.md`.

### External peers

`auto`: `code-review` and `jury` pick the Claude or Codex adapter from host metadata. See `docs/agents/cross-model.json`.
