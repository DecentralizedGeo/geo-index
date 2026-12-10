# Archive

**History, not maintained.** These notes and their data shaped the v1 design and build (2026-11-17 to 2026-11-20). They are kept because an ADR, the design, code, a fixture or an issue cites them. Where one disagrees with the code, an ADR or [GLOSSARY.md](../../GLOSSARY.md), those win. Paths inside them point to where files were at the time. Their scripts are a record of method and may no longer run.

| Folder | What it holds |
|---|---|
| [research/](research/) | Investigations before the build: the schema-agnostic redesign and its EAS schema crawl, the dashboard's data model against the read API, the engine, Node and PostGIS split, and the H3 build spike. |
| [review/](review/) | Reviews of the design: a cold read, adversarial reviews 2 to 4, the compliance rule draft (V0 to V8, D1 to D24, cited by ADR 0009), the rules tested against real data, the changes asked of the spec and the Dart library, and the section 18 approvals. Data and scripts sit in subfolders. |

The test inputs that came out of this work are in [`test/fixtures/real-data/`](../../test/fixtures/real-data/README.md).
