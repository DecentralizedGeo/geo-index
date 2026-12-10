# EAS schema crawl (2026-11-17)

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../../README.md).

Snapshot from the [schema-agnostic redesign research](../2026-11-17-schema-agnostic-redesign.md). The research report's "Artifacts" section points at a temporary directory; these are the copies to use.

| File | Contents |
|---|---|
| `classified.tsv` | Candidate Location Protocol schemas found on the crawled chains. Columns: chain, schema UID, attestation count, tier, notes, schema string. No header row. Intended as classifier test fixtures. Now at [`test/fixtures/real-data/classified.tsv`](../../../../test/fixtures/real-data/classified.tsv), which the engine tests read. |
| `summary.json` | Per indexer host: total schemas crawled and counts per tier. |
| `values.out` | Counts of the `srs`, location-type and version values seen in real attestations, per chain and schema. It shows what the legacy alias table has to cover, for example `DecimalDegrees<string>`, `GeoJSON:Point`, `gps` and `EPSG:3857`. |
| `crawl.mjs` | Crawls every schema from the given easscan hosts into `crawl/<host>.json`. |
| `classify.mjs` | Reads the crawl output from `crawl/` and classifies each schema. It is the source of `classified.tsv` and `summary.json`. |
| `values.mjs` | Samples attestation field values for a schema. It is the source of `values.out`. |

The scripts are kept as a record of method. They were written for one run and have not been re-run from this directory. The raw per-chain crawl dumps were not kept; `crawl.mjs` regenerates them.

The tiers in `classified.tsv` come from the research's own classifier, which is not the engine's classifier. Treat them as a reference to check against, not as ground truth.
