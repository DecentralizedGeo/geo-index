# geo-index docs

| Folder | What it holds |
|---|---|
| [design/](design/) | The design for the service: a schema-agnostic Location Protocol index built around a Dart engine, ingesting from EAS Scan and serving a read API. |
| [adr/](adr/) | Architecture decision records: one file per settled decision, with its reasoning. |
| [diagrams/](diagrams/) | Diagrams of the index's data model: its tables, how a record is validated and how its state changes, and which routes read and write which columns. |
| [research/](research/) | Investigations that shaped the design, such as schema discovery on EAS, the engine, Node and PostGIS split, and ingesting over RPC. Data and scripts sit in subfolders beside the write-ups. |
| [review/](review/) | Reviews of the design before it was built: cold reads, adversarial reviews, the compliance rules tested against real data, and the changes it asks of the spec and the Dart library. |
| [agents/](agents/) | Configuration for coding agents: the issue tracker, triage labels, domain docs and cross-model review. |

[deploy.md](deploy.md) covers deploying to Coolify, releasing and rollback.
