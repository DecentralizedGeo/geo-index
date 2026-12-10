# Real data from the 2026-11-18 research

**Recorded, not built.** These three files are research outputs that tests and a build tool read. They moved here from `docs/` so that a change to them runs CI. The notes that produced them are archived; their scripts are kept there as a record of method and may no longer run.

| File | What it is | Read by |
|---|---|---|
| `classified.tsv` | One row per candidate location schema found by the EAS crawl: chain, UID, attestation count, tier, notes, schema string. From the [EAS crawl](../../../docs/archive/research/eas-crawl/README.md). | `packages/index-engine/test/handler_test.dart` |
| `indexable.tsv` | The same rows in the same order, with the indexable and generation columns the [rules-vs-data review](../../../docs/archive/review/2026-11-18-rules-vs-data.md) gave each by ADR 0004's field-name rule. Must stay row-aligned with `classified.tsv`. | `handler_test.dart`, `packages/index-engine/tool/build_rules_vs_data_sample.dart` |
| `samples.ndjson` | The 1,742 attestations the rules-vs-data review fetched from EAS Scan, with their decoded fields. | `build_rules_vs_data_sample.dart`, which builds [`../rules-vs-data/sample.json.gz`](../rules-vs-data/README.md) |
