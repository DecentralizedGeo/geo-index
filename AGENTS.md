## Required gate

`mise run check` is the full required gate: every commit passes it.

To run one test while working (the engine must be built, `mise run engine:build`; the Vitest suites start PostGIS themselves):

```bash
pnpm exec vitest run test/service/record-list.test.ts -t 'next links'
cd packages/index-engine && dart test test/handler_test.dart --name 'classifies'
```

## Coding standards

Before writing or reviewing code, read `CODING_STANDARDS.md`: scope (YAGNI), contracts, tests.

## Repo layout

| Path | What it holds |
|---|---|
| `src/` | The Node service: `main.ts` (env, job intervals), `app.ts` (routes and the OpenAPI document), the jobs (`discovery.ts`, `sync.ts`, `revocations.ts`, `reprocess.ts`, `scheduler.ts`, `jobs.ts`) and the EAS Scan and engine clients |
| `packages/index-engine/` | The Dart engine: all Location Protocol knowledge (ADR 0001). `lib/src/rule_set.dart` holds the rule set and the issue table |
| `migrations/` | SQL migrations, run at start; the source of truth for tables |
| `config/chains.json` | The chains, read at start |
| `test/engine/`, `test/service/` | Vitest suites against the compiled engine and the running service |
| `test/fixtures/` | Recorded EAS Scan answers and real-data inputs; each folder's README says where they came from |
| `scripts/` | The container smoke test and the API reference build |
| `api-reference.Dockerfile` | The API reference image: the page and the Scalar bundle, served by nginx at `/docs` |

## Docs map

- `docs/README.md`: every doc, by audience.
- `GLOSSARY.md`: the project's words. Identifiers use them.
- `docs/adr/`: decisions and why ([index](docs/adr/README.md)). ADRs are edited in place with a dated note.
- `docs/diagrams/data-model.md`: tables, record states, and which route reads and writes which column.
- `docs/deploy.md`: releasing and operating the live service.
- `docs/design/`: the frozen v1 design. Code comments cite it as `design §N`; where it disagrees with the code, the code wins.
- `docs/archive/`: build-phase history. Not current.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `DecentralizedGeo/geo-index`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The seven default triage labels, each label string equal to its role name; all seven exist in the repo. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root, and ADRs in `docs/adr/`. See `docs/agents/domain.md`.

### External peers

`auto`: `code-review` and `jury` pick the Claude or Codex adapter from host metadata. See `docs/agents/cross-model.json`.
