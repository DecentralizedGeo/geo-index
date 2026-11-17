# EAS schema crawl (2026-11-17)

Snapshot from the [schema-agnostic redesign research](../2026-11-17-schema-agnostic-redesign.md). The research report's "Artifacts" section points at a temporary directory; these are the copies to use.

| File | Contents |
|---|---|
| `classified.tsv` | Candidate Location Protocol schemas found on the crawled chains. Columns: chain, schema UID, attestation count, tier, notes, schema string. No header row. Intended as classifier test fixtures. |
| `summary.json` | Per indexer host: total schemas crawled and counts per tier. |
| `values.out` | Sampled `location_type` and `srs` values from real attestations. |
| `crawl.mjs` | Crawls every schema from the given easscan hosts into `crawl/<host>.json`. |
| `classify.mjs` | Reads the crawl output and writes `classified.tsv` and `summary.json`. |
| `values.mjs` | Samples attestation field values for a schema. |

The scripts are kept as a record of method. They were written for one run and have not been re-run from this directory. The raw per-chain crawl dumps were not kept; `crawl.mjs` regenerates them.

The tiers in `classified.tsv` come from the research's own classifier, which is not the engine's classifier. Treat them as a reference to check against, not as ground truth.
