# geo-index docs

The project is in its research phase. Nothing here is approved for building, and there is no implementation plan yet.

| Doc | What it is |
|---|---|
| [design/2026-11-17-location-index-api-design.md](design/2026-11-17-location-index-api-design.md) | Approved design for the service: a schema-agnostic Location Protocol index with offchain intake, built around a Dart engine. |
| [research/2026-11-17-schema-agnostic-redesign.md](research/2026-11-17-schema-agnostic-redesign.md) | The research that led here: how deep the single-schema coupling goes in astral-api and astral-sdk, the three onchain generations of the spec, and how EAS schema discovery works in practice. Copied from astral-api. |
| [research/eas-crawl/](research/eas-crawl/) | Data and scripts from that research's crawl of the EAS indexers. |
| [research/2026-11-18-rpc-ingestion-route.md](research/2026-11-18-rpc-ingestion-route.md) | A deferred idea, tested on real data: reading onchain attestations straight from the chain over RPC, for chains EAS Scan does not serve. Scripts and output are in [research/rpc-route/](research/rpc-route/). |
