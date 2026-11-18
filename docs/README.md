# geo-index docs

The project is in its design phase. The design was approved on 2026-11-17 and revised after review on 2026-11-18; the revision has not been re-approved, and there is no implementation plan yet.

| Doc | What it is |
|---|---|
| [design/2026-11-17-location-index-api-design.md](design/2026-11-17-location-index-api-design.md) | The design for the service: a schema-agnostic Location Protocol index built around a Dart engine. v1 ingests from EAS Scan and serves a read API; offchain intake is v2. |
| [research/2026-11-17-schema-agnostic-redesign.md](research/2026-11-17-schema-agnostic-redesign.md) | The research that led here: how deep the single-schema coupling goes in astral-api and astral-sdk, the three onchain generations of the spec, and how EAS schema discovery works in practice. Copied from astral-api. |
| [research/eas-crawl/](research/eas-crawl/) | Data and scripts from that research's crawl of the EAS indexers. |
| [research/2026-11-18-rpc-ingestion-route.md](research/2026-11-18-rpc-ingestion-route.md) | A deferred idea, tested on real data: reading onchain attestations straight from the chain over RPC, for chains EAS Scan does not serve. Scripts and output are in [research/rpc-route/](research/rpc-route/). |
| [review/](review/) | The 2026-11-18 design review: a cold read, the rules tested against real data, the compliance rule draft with the spec author's answers, a verification run over real offchain signatures, a second adversarial review of the revised design, and [the changes to make to the spec and the Dart library](review/2026-11-18-spec-and-library-changes.md). |
