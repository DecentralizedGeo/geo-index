# geo-index docs

Each doc has one audience. Start from the row that fits you.

| You are | Read |
|---|---|
| **Using the API** | The [API reference](https://decentralizedgeo.apidocumentation.com/geo-index), or `/openapi.json` on the service. Consumer docs live in the OpenAPI document, not here. |
| **Running the service** | [deploy.md](deploy.md): releasing, first-time setup, checking a deploy, publishing the API reference, the database, and operating it (admin jobs, job status, adding a chain, failure modes). |
| **Changing the code** | The [README](../README.md) development section, [CODING_STANDARDS.md](../CODING_STANDARDS.md), the [glossary](../GLOSSARY.md), the [ADRs](adr/README.md) for why things are as they are, and the [data model](diagrams/data-model.md) for tables, record states and which routes read and write which columns. |
| **A coding agent** | [AGENTS.md](../AGENTS.md), then [agents/](agents/): the issue tracker, triage labels, domain docs and cross-model review. |

| Folder | What it holds | Status |
|---|---|---|
| [adr/](adr/) | Architecture decision records, one per settled decision | Current; edited in place |
| [diagrams/](diagrams/) | The data model: tables, how a record is validated, its states, and the routes | Current |
| [agents/](agents/) | Configuration for coding agents | Current |
| [design/](design/) | The design v1 was built from | Frozen, point-in-time; the code wins. It stays in place because code comments cite its sections (`design §N`) |
| [research/](research/) | Open research: the RPC ingestion route (input to [#42](https://github.com/DecentralizedGeo/geo-index/issues/42)) and the `issue-38/` workstreams | Research, not maintained |
| [archive/](archive/README.md) | Build-phase research and design reviews that something still cites | History, not maintained |
