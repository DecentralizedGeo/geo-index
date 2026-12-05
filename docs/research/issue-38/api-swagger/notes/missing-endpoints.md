# Missing endpoints: candidate list (round 1, before ranking review)

Users from design §1.1: (1) the Garden Crawl Dashboard ETL (pulls, `updated_since`), (2) the Astral API MCP (today calls Astral `location-proofs`, `/config`, `/health`), (3) someone querying directly with curl/Postman. Plus, by ADR 0007, GIS clients such as QGIS.

| Candidate | User need | Cost | Notes |
|---|---|---|---|
| `GET /docs` (Swagger UI) + landing `service-doc` link | (3) and every new integrator: see and try every route | S | The item itself |
| CORS on public GET routes | Any browser app (a dashboard front end, a hosted Swagger/Scalar, notebooks in the browser) reading the API directly | S | Live: no ACAO, OPTIONS 404. Not an endpoint, but blocks browser clients |
| Collection metadata: `title`, `description`, `extent` (spatial + temporal), `itemType`, `crs` | QGIS user picking a layer sees 22 bare 0x hashes today; extent lets the client zoom | M | No schema name is stored (`migrations/0001_init.sql:23`): title must be derived or names ingested |
| `GET /collections/{id}/queryables` (OGC Part 3) | Discover which filters exist, including the schema's own `extras.<name>` fields, without parsing the schema string; MCP/LLM tool builders | M | Part 3 is a separate conformance class |
| `numberReturned` (+ optionally `numberMatched`) on item pages; or a count | ETL progress, "how many records in this area" | S / M | `numberMatched` costs a count query per page |
| Versions on `/health` or a `GET /v1/info`: service version, engine version, rules version, LP versions the rule set lists | Re-verifiers and the ETL know which rule set judged a record; MCP had `/config` | S | `engine_version`/`rules_version` are per record today |
| `GET /admin/job/list` (job state: running, last start/end, last error) | Operator: is sync stuck? did discover run? | M | Overlaps `onchain-listener` (ingestion triggers) |
| Stats with filters (`/v1/stats?chain=&schema=`) | Dashboard summaries per schema/chain | S | Low |
| Attester view (`/v1/attester/{address}`) | "What has this address attested" | — | Already `record/list?attester=`; not needed |
| `prev` links, `f=json` tolerance, HTML encoding | Generic OGC clients | S–L | `f` → 400 today; HTML is a separate conformance class |
| `/api` alias of `/openapi.json` | Convention seen in pygeoapi/ldproxy | S | Not required; `service-desc` is the contract |

Out of scope here: `POST /v1/schema/register`, `POST /v1/attestation/submit`, `/check` (design §10.2 v2; owned by `offchain-onboarding`). GraphQL (deferred, design §10.4). Offset paging and Astral `/api/v0` compatibility (non-goals, design §3).
