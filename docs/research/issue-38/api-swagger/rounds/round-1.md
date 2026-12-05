# api-swagger: report, round 1

Issue #38 item 1: review the API endpoints, set up Swagger so every route can be viewed and tried, and find missing endpoints worth adding.

## 1. Summary

- The service has 18 routes. It already generates an OpenAPI 3.0.3 document from its route schemas (`@fastify/swagger`, served at `/openapi.json`). There is no Swagger UI, and the document is a bare skeleton: it has no summaries, descriptions, tags, operation ids or security scheme, and it leaves out the `extras.<name>` filters.
- Recommendation: keep the spec **generated from code**. Give the route schemas real `description`s, tags, operation ids and a bearer scheme. Serve the UI at same-origin `/docs` with `@fastify/swagger-ui`, link it from the landing page as `service-doc`, and add tests that fail on an invalid or under-documented document.
- That `service-doc` link probably also closes an OGC `oas30` conformance gap. The service claims `oas30`, which appears to require an HTML version of the API definition, and the service has none.
- Top missing items, ranked: human-readable collection titles for QGIS; the REST list's paging links (no `self`, relative `next`); OGC `datetime` half-open intervals written with an empty end, which return 400. New endpoints rank lower: queryables, then counts.
- Open questions: 4 product, 3 technical.

## 2. Findings

Full table and raw probes: `notes/route-inventory.md`, `notes/live/`. OGC and tooling sources: `notes/ogc-openapi-sources.md`. I probed the live service read-only on 2026-12-05 at 02:03 UTC. It held 1,745 records, 33 schemas and 22 collections.

**Routes** (all in `src/app.ts`; none is registered elsewhere):
- Reference: `GET /openapi.json` :81, `/health` :87, `/v1/chain/list` :95, `/v1/issue/list` :147, `/v1/stats` :183.
- Schemas: `GET /v1/schema/list` :251, `/v1/schema/{uid}` :291.
- Records (REST): `GET /v1/record/list` :314, `/v1/record/{uid}` :325, which answers 409 `ambiguous_uid` when the UID is on more than one chain.
- OGC API Features (ADR 0007): `/` :375, `/conformance` :384, `/collections` :401, `/collections/{id}` :409, `/collections/{id}/items` :424, `/collections/{id}/items/{featureId}` :449.
- Admin (bearer, design §10.3): `POST /admin/schema/discover` :493, `/admin/sync` :497, `/admin/reprocess` :517. All three answer 401 live, so the admin token is set.

Every route answered live as the code says it should. Behaviour worth knowing:
- **The REST list's paging.** `GET /v1/record/list` has no `self` link. Its `next` link is relative and has no `type` (app.ts:322). The OGC items route writes absolute links (app.ts:441-444).
- **`limit` handling differs.** The REST list answers 400 to `limit=5000`. The items route takes 5000 as 1000 (app.ts:437), as Part 1 asks, and returned a 1.7 MB page. Both declare `maximum: 1000` in the document.
- **`datetime` intervals.** `2020-01-01T00:00:00Z/..` gives 200. `2020-01-01T00:00:00Z/` and `/2030-…` give 400: `parseInterval` (`src/record-list.ts:90-96`) takes only `..` as an open end. I believe Part 1's interval grammar also allows an empty end, but I have not confirmed it (technical question 1). A date alone (`2024-05-01`) also gives 400.
- **Unknown query parameters, `f=json` and `crs=` included, give 400.** That is correct: `/req/core/query-param-unknown`, cited at app.ts:750.
- **Collections carry only `id` and links**, so QGIS lists 21 bare 0x… hashes. `title`, `extent`, `itemType` and `crs` are all optional in Core. No schema name is stored (`migrations/0001_init.sql:23`).
- **No CORS.** A GET sent with `Origin` gets no `Access-Control-Allow-Origin`, and an `OPTIONS` preflight gets 404. No `Cache-Control` or `ETag` header is sent. HEAD works. The proxy gzips when asked: `/openapi.json` is 35 KB, or 3 KB gzipped.

**The OpenAPI document** (live `/openapi.json`):
- It lists all 18 operations, admin routes included.
- It is valid 3.0 in shape: `@fastify/swagger` turns `type: [x,'null']` into `nullable: true`. Nothing tests the whole document; one test pins only the items route's `limit`, `bbox` and `datetime` (`test/service/ogc-features.test.ts:310`).
- The field and parameter explanations in app.ts are `/** */` comments, which `@fastify/swagger` never reads. So no operation has a summary or description, and the only parameter descriptions are `updated_since` (both list routes) and the items route's `limit` (app.ts:733, :764).
- It has no `tags`, `operationId`, `servers` or `securitySchemes`. A UI could not send the admin bearer token.
- The `extras.<name>` filters are a `patternProperties` (app.ts:749), which produces no parameter. These filters are the main way to query a schema's own fields, and the document does not show them.

**OGC conformance against 17-069r4** (sources in `notes/ogc-openapi-sources.md`; the wording was summarised by a fetch tool and needs re-checking):
- `/req/core/root-success` is met: the landing page links `service-desc`, `conformance` and `data`.
- `/req/oas30/oas-definition-1` appears to require an HTML API definition (`service-doc`, `text/html`) as well as the JSON one. Today there is none, so the `oas30` claim at app.ts:385 is likely unmet.
- The `oas30` requirements on completeness, exception codes and security ask the document to show every status code and the security scheme. The admin bearer scheme is missing.
- `/api` is only a permission (`/per/core/api-definition-uri`), not a requirement.
- `queryables` is Part 3 (19-079r2), a separate conformance class.

**Overlaps with sibling workstreams:**
- At this round none of the sibling folders had a report.
- From `manager-log.md`: `offchain-onboarding` owns the new submission endpoints. The plan here picks them up automatically, as long as they declare route schemas.
- `docs-tightening` links to `/docs` and does not hand-write a route reference.
- A job-status endpoint for operators would overlap `onchain-listener`, so I leave it to them.

## 3. Recommendation

**Options for the spec:**
- (a) Keep generating it from the route schemas. **Chosen.** CODING_STANDARDS §Contracts says "generated beats hand-written", and design §10 already says the document is generated. The route schemas also validate requests and serialise responses, so the document cannot drift from what the service does.
- (b) A hand-written `openapi.yaml`, with the routes validated against it. Rejected: it creates a second source of truth and a rewrite.
- (c) A generated spec committed to the repo as a static file with a drift check. Not needed now; it can be added later if `docs-tightening` wants a file in the repo to link to.

**Options for the UI:**
- `@fastify/swagger-ui` ≥ 6.1.5 (MIT, official Fastify plugin, serves its assets from our own origin, has try-it-out). **Chosen**, as the natural pair for `@fastify/swagger`. It needs `dependency-vetting` before it is added.
  - Leave `baseDir` unset; that avoids CVE-2024-22207 and GHSA-j7qm-jhpc-mj26.
  - Serving it on our own origin means try-it-out needs no CORS.
- Scalar (`@scalar/fastify-api-reference`, MIT, has an API client). A good alternative if the human prefers its look.
- Redoc. Rejected: the open-source edition has no try-it-out.

**Build plan** (each step is test-first at the HTTP seam, per CODING_STANDARDS):
1. **Make the document complete.**
   - Turn the `/** */` comments on route schemas into `description` keys, so there is one source.
   - Give every operation a `summary`, a `tags` entry (OGC API Features, Records, Schemas, Reference, Admin) and an `operationId`.
   - Add `components.securitySchemes.adminBearer` and `security` on the admin routes. Keep them listed and tagged Admin; this is my call, and product question 2 can reverse it.
   - Document `extras.<name>` in the descriptions of both list operations, with an example. OpenAPI 3.0 cannot declare query parameters whose names follow a pattern; this is my call.
   - Fill in `info.version` from `package.json`.
2. **Add tests that keep the document in sync.**
   - Validate `/openapi.json` against the OpenAPI 3.0 schema with `@apidevtools/swagger-parser` (dev dependency, through vetting).
   - Check that every route Fastify registers appears in the document, and that each operation has a `summary`, an `operationId` and a `tags` entry. New endpoints, the offchain ones included, then cannot ship undocumented.
3. **Serve the UI.**
   - Register `@fastify/swagger-ui` at `/docs`, hidden from the document itself.
   - Add `{rel: 'service-doc', type: 'text/html', href: …/docs}` and a `self` link to the landing page.
   - Add a test that `/docs` returns HTML.
4. **Optional:** a CI job that runs the OGC CITE ETS (`ets-ogcapi-features10`, run headless from its JAR) against a local stack. This is a separate ticket.

**Ranked missing items, each with the need behind it** (the full candidate list and why items were dropped are in `notes/missing-endpoints.md`):
1. **Collection `title`/`description`**, and a spatial and temporal `extent`.
   - Need: a QGIS user picking a layer (ADR 0007) sees 21 identical-looking hashes today.
   - The title must come from data, not a hard-coded list (design §3 anti-goal): either derived from the schema string and generation, or a schema name ingested from EAS Scan (product question 3).
2. **REST list paging links.** An absolute `next` link with `type`, plus a `self` link.
   - Need: the curl user (design §1.1 #3) cannot follow a relative link from a script without rebuilding the URL.
3. **OGC `datetime` half-open intervals written with an empty end**, if the grammar is confirmed (technical question 1).
   - Need: generic OGC clients and the conformance suite.
4. **`GET /collections/{id}/queryables`** (Part 3), listing each schema's filterable properties and its `extras` field names.
   - Need: the MCP/LLM tool builder (§1.1 #2) learns which filters exist without parsing schema strings.
   - Ranked below the descriptions in step 1, which already cover most of this need.
5. **`numberReturned` on item pages.** Cheap and optional in Core. `numberMatched` costs one count per page; not recommended yet.

**Not recommended:**
- CORS: no §1.1 user runs in a browser (product question 1).
- HTML encoding: conflicts with design §10, "All responses are JSON".
- A `/v1/info` versions route: `engine_version` and `rules_version` are already on every record, and Astral's `/config` is a non-goal.
- Stats with filters: the dashboard queries its own database.
- An admin job-status route: conflicts with §10.3's three start-only endpoints. If it is wanted, it belongs to `onchain-listener`.
- An `/api` alias, an attester view, GraphQL (§10.4) and offset paging (§3).

Small decisions I made:
- The UI lives at `/docs`.
- I'm leaving `servers` out, so the UI calls the origin that served it.
- I'm not pinning the `limit` 400/clamp difference as a bug: the REST list is not OGC, and the 400 is stricter. Technical question 3 asks whether to align them.

## 4. Proposed scope

**In scope:** steps 1–3 of the build plan, plus missing items 1–3.
**Out of scope:** the offchain endpoints (owned by `offchain-onboarding`, picked up through step 2), prose docs (`docs-tightening`), ingestion triggers and job status (`onchain-listener`), and everything under "Not recommended".

Candidate breakdown: one epic, "API reference and endpoint gaps", with these sub-issues:
1. A complete OpenAPI document: descriptions, tags, operation ids, admin security, `extras` docs, and the validity and completeness tests.
2. Swagger UI at `/docs`, plus the `service-doc` and `self` links on the landing page. Blocked by 1.
3. Collection titles, descriptions and extent. Needs product question 3 answered.
4. REST list `self` link and absolute, typed `next` link.
5. `datetime` empty open end. Needs technical question 1 settled.
6. (Later) `queryables`.
7. (Later) A CITE ETS job in CI.

## 5. Unknowns and questions

**Product questions (for the human):**
1. Is any browser client planned that calls the API from another origin, such as a dashboard front end or a hosted reference page? If not, CORS stays out.
2. Should the admin routes appear in the public reference? Hiding them fits §10.3's "not part of the public API". Listing them, tagged and marked bearer-only, helps operators. I assumed: list them.
3. Should collection titles come from EAS schema names? That means ingesting the "name a schema" attestations from EAS Scan, which is new ingestion. The alternative is a title derived from what is stored, such as "LP 0.2 schema 0x13db…".
4. Should Swagger UI's look or try-it-out matter enough to choose Scalar instead? I assumed `@fastify/swagger-ui`.

**Technical questions (not settled):**
1. Does the Part 1 (1.0.1) `datetime` grammar allow an empty open end (`start/`), and a date with no time? Confirm against the spec's ABNF and the ETS before filing item 5. Any change must stay consistent with ADR 0008, which says filters are RFC 3339.
2. Is `service-doc` a SHALL under `/req/oas30/oas-definition-1`? This decides whether sub-issue 2 is a conformance fix or a nice-to-have.
3. Should the REST list clamp `limit` like the items route, or should both refuse values over the limit? The items behaviour is fixed by Part 1.

## 6. Confidence and what was verified

- **Verified:**
  - The route inventory: every route and line number. An adversarial Opus reviewer also re-checked it against the code and the live service and found no errors in it.
  - Live behaviour of each route, including the error paths, CORS, HEAD and gzip.
  - The document's contents, including the `nullable` conversion and what is missing.
  - The `datetime` 400s, which I re-ran myself.
  - The reviewer's objections, which changed this round's ranking: CORS, HTML, `/v1/info`, filtered stats and job status were dropped, and descriptions were moved first.
- **Not verified:**
  - The exact OGC requirement text (summarised by a fetch tool), notably whether `service-doc` is a SHALL and the `datetime` grammar.
  - Whether `@fastify/swagger-ui` 6.x pairs with Fastify 5 and `@fastify/swagger` 9, and whether its routes leak into the document.
  - The package vetting itself.
  - Whether QGIS actually shows collection titles: no QGIS session was run.
- **Confidence:** high on the inventory and the generated-spec recommendation; medium on the OGC conformance claims and the ranking.
