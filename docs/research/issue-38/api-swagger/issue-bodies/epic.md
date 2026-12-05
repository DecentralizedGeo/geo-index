Part of #38 (item 1: review the API endpoints, set up Swagger-style docs to view and try every route, and find missing endpoints).

### Problem and motivation

The service exposes 18 routes: 6 OGC API Features, 9 REST and reference, and 3 admin. It already generates an OpenAPI 3.0.3 document from its route schemas (`@fastify/swagger`, `GET /openapi.json`), but the document is a skeleton:
- **No prose.** No operation has a summary or description, and no tags or `operationId`s exist. The field explanations sit in `/** */` comments that `@fastify/swagger` never reads.
- **Missing pieces.** The admin bearer scheme is absent, and the `extras.<name>` filters are not listed.

**Beyond the document:**
- No page lets anyone view the routes or try them.
- No browser app on another origin can read the API: no CORS headers are sent, and `OPTIONS` answers 404.
- Nothing rate-limits the API.

**Two OGC API Features 1.0.1 (17-069r4) conformance gaps:**
- **No HTML reference.** The service declares the `oas30` class, but its landing page lacks the `service-doc` (`text/html`) link that `/req/oas30/oas-definition-1` requires.
- **`datetime` open ends.** A half-bounded value written with an empty end, `2020-01-01T00:00:00Z/` or `/2030-01-01T00:00:00Z`, answers 400. `/req/core/fc-time-response` F allows an empty string as well as `..` for an open end.

### Users and use cases

- **A developer or analyst with curl, Postman or a browser** (design §1.1, user 3): reads every route and parameter, and runs queries from the docs page.
- **Browser apps on other origins** (web maps, notebooks, dashboards): call the read API directly. Browser dapps submit offchain attestations directly, once `offchain-onboarding`'s intake routes exist.
- **The Astral MCP and other tool builders** (design §1.1, user 2): build tools from a complete OpenAPI document with real descriptions.
- **GIS clients and the OGC conformance suite** (ADR 0007): find the API definition through `service-desc` and `service-doc`, and send standard `datetime` values.
- **The operator:** triggers admin jobs from the reference with the bearer secret, and keeps the service usable under abusive traffic.

### Goals

- The OpenAPI document describes every route, parameter, response and error, and stays generated from code. Tests fail when it is invalid or a route is undocumented.
- Self-hosted Scalar at `/docs/` shows the document and lets anyone try every route. The landing page links it as `service-doc`.
- Open CORS on the public routes. A set of public POST routes can opt in. Admin is always excluded.
- One shared per-IP rate limit (300/min) on a correctly trusted proxy, with per-route overrides.
- Both OGC gaps closed.

### Non-goals

- Designing the offchain intake routes, or setting their limits (60/min submit and check, 10/hour schema register). Those belong to `offchain-onboarding`.
- Writing the consumer guide: `info.description` and the tag descriptions belong to `docs-tightening`.
- Collection titles, descriptions and extents (decided not needed); HTML encoding (design §10: all responses are JSON).
- Admin job status, or changing admin routes to answer 202 (`onchain-listener`).
- Hiding admin routes from the reference.
- A failed-auth lockout.
- `queryables` and `numberReturned` (later).

### Proposed solution

1. **Complete the generated document** (sub-issue 1).
   - Move each `/** */` field and parameter comment into a schema `description`, so there is one source.
   - Add a `summary`, an `operationId` and one tag per operation: OGC API Features, Records, Schemas, Reference or Admin.
   - Add an `adminBearer` security scheme on the admin operations.
   - Describe `extras.<name>` in the list operations' descriptions; OpenAPI 3.0 cannot declare parameters by name pattern.
   - Describe OGC feature ids as opaque.
   - Validate the document and check its completeness in tests.
2. **Serve it** (sub-issue 2). `@scalar/fastify-api-reference` at `/docs/`:
   - Assets served from our own origin; telemetry and the AI agent off; tokens never persisted or prefilled.
   - Landing page gets `service-doc` and `self` links.
3. **The shared limiter** (sub-issue 3).
   - `TRUST_PROXY` becomes a proxy-addr trust list, set to `uniquelocal` in production, so `request.ip` is the real client behind Coolify's Traefik.
   - `@fastify/rate-limit` ≥ 11.3.0: 300 requests/min per IP on every route, IPv6 grouped by /64, 404s counted, a JSON 429.
   - Routes override it with `config.rateLimit`.
4. **CORS** (sub-issue 4). `@fastify/cors` in delegator mode:
   - `*`, no credentials, on public GET and HEAD.
   - An explicit opt-in set of public POST paths (allowing `POST` and `Content-Type`, preflight answered).
   - Nothing on `/admin/*`.
5. **Two small fixes:**
   - `datetime`/`event_time` empty open ends (sub-issue 5).
   - REST list paging links (sub-issue 6).

### Requirements

- **R1.** The spec stays generated from the route schemas. No hand-written OpenAPI file.
- **R2.** Every registered route except HEAD twins and `hide` routes is in `/openapi.json`, with a `summary`, an `operationId`, exactly one tag, and every status code it can return. Admin operations declare `adminBearer`.
- **R3.** `/openapi.json` validates as OpenAPI 3.0.
- **R4.** `/docs/` makes no request to a third-party host. It never stores or prefills a credential.
- **R5.** The landing page links `service-desc` (`application/vnd.oai.openapi+json;version=3.0`), `service-doc` (`text/html`, `…/docs/`), `conformance`, `data` and `self`.
- **R6.** The rate-limit key is the real client IP behind the production proxy. Forwarded headers are honoured only from private-network peers.
- **R7.** Every route, the 404 handler included, is limited to 300 requests per minute per IP. There are no exemptions. IPv6 is keyed by /64.
- **R8.** A route can replace the default limit with its own `config.rateLimit`.
- **R9.** A 429 has the JSON error body `{code:'rate_limited', message}`, `Retry-After`, and the CORS header where CORS applies.
- **R10.** On public GET and HEAD responses, errors included, and on their preflights:
  - `Access-Control-Allow-Origin: *`.
  - No credentials.
  - `Retry-After` and `X-RateLimit-*` exposed.
- **R11.** CORS on a POST path is opt-in only, through one explicit set of paths in the CORS setup. An opted-in path:
  - allows `POST` and `Content-Type`;
  - answers its preflight;
  - sends no credentials.
- **R12.** `/admin/*` never sends CORS headers, and its preflight answers 404.
- **R13.** `datetime` and `event_time` accept a two-part value with one empty side. `datetime=`, `datetime=/` and `../..` are refused.
- **R14.** The REST list returns a `self` link, and an absolute `next` link with a `type`.

### Acceptance criteria (epic)

- All six sub-issues are closed, and `mise run check` passes.
- After deploy:
  - `https://indexer.decentralizedgeo.org/docs/` renders, and a GET can be tried from it.
  - The landing page links it as `service-doc`.
  - `curl -sI -H 'Origin: https://example.org' …/v1/stats` shows exactly one `Access-Control-Allow-Origin: *`.
  - The request log shows the operator's own public IP, not a 10.x or 172.x address.

### Open risks (the implementer verifies)

- **Scalar's network calls.** Does Scalar's bundle ever fall back to `proxy.scalar.com` on a same-origin try-it-out? Check in a browser network panel (sub-issue 2).
- **Scalar's routes.** They are `schema.hide: true`; confirm the completeness test ignores them (sub-issue 2).
- **CORS on the 429.** Do `@fastify/cors` headers survive `@fastify/rate-limit`'s thrown 429? It depends on hook order. Register CORS first and pin it with a test (sub-issue 4).
- **The proxy config.** Is the server's Coolify proxy config unedited (no `forwardedHeaders.insecure`, no `trustedIPs`)? Confirm once on the server (sub-issue 3).
- **Release cadence.** Scalar publishes almost daily. Pin an exact version at least 14 days old, and run `npm audit signatures` for every new dependency.

### Dependencies

- **Inside the epic:** 1 → 2, and 3 → 4. Sub-issues 5 and 6 are independent.
- **Other #38 workstreams:**
  - `offchain-onboarding`'s intake issue is **blocked by sub-issues 3 and 4**. It adds `/v1/attestation/*` and `/v1/schema/register` to the CORS POST set, tests their preflight, and sets its own `config.rateLimit`.
  - `docs-tightening`'s consumer-guide issue is **blocked by sub-issues 1 and 2**. It writes `info.description` and the tag descriptions, and its own example-URL test. Operation, parameter and field descriptions stay in sub-issue 1.
  - `onchain-listener`'s change to `GET /v1/chain/list` reaches the reference through sub-issue 1's completeness test. No coordination is needed.
- **New dependencies,** each vetted (upstream install path, provenance, `npm audit signatures`):
  - `@scalar/fastify-api-reference`
  - `@fastify/cors` (v11)
  - `@fastify/rate-limit` (≥ 11.3.0)
  - `@apidevtools/swagger-parser` (dev). `ajv` 8 cannot read the draft-04 OpenAPI 3.0 schema without another package.

### Sub-issues

- [ ] A complete, tested OpenAPI document
- [ ] Self-hosted Scalar reference at /docs/
- [ ] Shared rate limiting behind a trusted proxy
- [ ] Open CORS on public routes, with POST opt-in
- [ ] datetime and event_time accept empty open ends
- [ ] REST record list: self link and absolute next link

### Research

- [Report](https://github.com/DecentralizedGeo/geo-index/blob/main/docs/research/issue-38/api-swagger/report.md)
- [Notes](https://github.com/DecentralizedGeo/geo-index/blob/main/docs/research/issue-38/api-swagger/notes)
- [Issue draft](https://github.com/DecentralizedGeo/geo-index/blob/main/docs/research/issue-38/api-swagger/issue-draft.md)
