# Issue draft: api-swagger (issue #38, item 1)

One epic plus six sub-issues. Each sub-issue body carries a `## Parent` section naming the epic, as `docs/agents/issue-tracker.md` expects. Its `Blocked by` edges become native GitHub issue dependencies when it is filed. The `#E`, `#1`…`#6` placeholders are replaced with real numbers then.

Labels:
- Epic: `enhancement`.
- Sub-issues 1–4 and 6: `enhancement`, `ready-for-agent`.
- Sub-issue 5: `bug`, `ready-for-agent`.

Research behind this draft: `docs/research/issue-38/api-swagger/report.md` and `notes/`.

---

## Epic: Interactive API reference, CORS and rate limiting

**Labels:** `enhancement`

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

- **A developer or analyst with curl, Postman or a browser** (design §1.1 #3): reads every route and parameter, and runs queries from the docs page.
- **Browser apps on other origins** (web maps, notebooks, dashboards): call the read API directly. Browser dapps submit offchain attestations directly, once `offchain-onboarding`'s intake routes exist.
- **The Astral MCP and other tool builders** (§1.1 #2): build tools from a complete OpenAPI document with real descriptions.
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

- [ ] #1 A complete, tested OpenAPI document
- [ ] #2 Self-hosted Scalar reference at /docs/
- [ ] #3 Shared rate limiting behind a trusted proxy
- [ ] #4 Open CORS on public routes, with POST opt-in
- [ ] #5 datetime and event_time accept empty open ends
- [ ] #6 REST record list: self link and absolute next link

---

## Sub-issue 1: A complete, tested OpenAPI document

**Labels:** `enhancement`, `ready-for-agent` · **Blocked by:** none

## Parent

#E

### Scope

`src/app.ts` route schemas and the `@fastify/swagger` options.
- **Descriptions.** Turn every `/** */` comment on a schema property or parameter into a `description` key, and give each operation a `summary` and `description`.
- **Identity and grouping.** Add an `operationId` and exactly one tag per operation: OGC API Features, Records, Schemas, Reference or Admin.
- **Admin security.** Add `components.securitySchemes.adminBearer` (`http`/`bearer`) and `security` on the three admin operations. Each admin description says, in its first line:
  - it starts a real job on the live index;
  - it blocks until the run ends;
  - a second call answers 409.
- **`extras.<name>`.** Describe it, with an example, in the descriptions of `GET /v1/record/list` and `GET /collections/{collectionId}/items`.
- **Opaque ids.** Describe `featureId` and each feature's `id` as opaque: use as given in `id` or in a `self` link. No `{chainId}:{uid}` pattern in the schema or the text.
- **`info.version`** comes from `package.json`. No `servers`.
- **`limit`.** State the 400-vs-clamp difference in both `limit` descriptions: the REST list refuses over 1000, and the OGC items route takes it as 1000.
- **Out:** `info.description` and the tag descriptions (`docs-tightening`).

### Acceptance criteria

- A test validates `GET /openapi.json` with `@apidevtools/swagger-parser` as OpenAPI 3.0.
- A test walks every route Fastify registers, minus HEAD and `hide`. Each is in the document with a `summary`, an `operationId`, exactly one tag, and a documented response for every status code the route can send.
- Each admin operation declares `adminBearer`.
- The two list operations' descriptions mention `extras.`.
- The test at `test/service/ogc-features.test.ts:310` still passes.

---

## Sub-issue 2: Self-hosted Scalar reference at /docs/

**Labels:** `enhancement`, `ready-for-agent` · **Blocked by:** #1

## Parent

#E

### Scope

- **The package.** Add `@scalar/fastify-api-reference`, vetted, and pinned to an exact version at least 14 days old.
- **Registration.** Register it after `@fastify/swagger` with:
  - `routePrefix: '/docs'` and `configuration.url: '/openapi.json'`. This avoids the plugin's duplicate `/docs/openapi.json`, which carries a CORS header the plugin cannot turn off.
  - `telemetry: false`, `agent: { disabled: true }`, `showDeveloperTools: 'never'` and `persistAuth: false`.
  - No `proxyUrl`, and no prefilled authentication.
- **Landing page.** Add `{rel:'service-doc', type:'text/html', href:'…/docs/'}` and `{rel:'self', type:'application/json', href:'…/'}`.
- **CSP.** No CSP header is added here: optional hardening, later.

### Acceptance criteria

- `GET /docs/` answers `text/html`, and its script is served from `/docs/js/scalar.js`.
- `/openapi.json` lists no `/docs*` path, and sub-issue 1's completeness test passes.
- The landing page test asserts the `service-doc` and `self` links.
- **Manual, recorded in the PR:**
  - The browser network panel on `/docs/` shows requests to our origin only, including during a try-it-out GET.
  - Entering a bearer token and reloading leaves no token in localStorage.

---

## Sub-issue 3: Shared rate limiting behind a trusted proxy

**Labels:** `enhancement`, `ready-for-agent` · **Blocked by:** none

## Parent

#E

### Scope

- **The trust list.** `TRUST_PROXY` is passed to Fastify's `trustProxy` as a proxy-addr trust list, and `compose.prod.yaml` sets `uniquelocal`.
  - A hop count is not an option: Fastify 5.12 treats a number as "trust nothing".
  - Update the comment in `src/main.ts` and `docs/deploy.md`, with a deploy check that the log shows the client's public IP.
- **The limiter.** Add `@fastify/rate-limit` ≥ 11.3.0 (vetted; that version fixes two advisories): global, 300 requests/min per IP, as a code constant.
  - IPv6 grouped by /64; the plugin default is `ipv6Subnet: 64`.
  - In-memory store.
  - The not-found handler limited through `preHandler: app.rateLimit()`.
- **The override.** A route's own `config: { rateLimit: { max, timeWindow } }` replaces the default. That is the interface `offchain-onboarding` uses.
- **The 429.**
  - The error handler gets a 429 branch: `{code:'rate_limited', message}`.
  - `Retry-After` and `X-RateLimit-*` are sent.
  - 429 is added to every operation's documented responses.

### Acceptance criteria

- The 301st request from one IP within a minute answers 429, with the JSON body and `retry-after`.
- With two different `X-Forwarded-For` values from a trusted (private) peer, the two clients get separate budgets.
- An `X-Forwarded-For` sent by an untrusted peer is ignored.
- A test route with `config.rateLimit` of `max: 2` answers 429 on the third request.
- Requests to unknown paths count toward the limit.
- Links still come back `https://` behind a forwarded proto (the existing test "behind a TLS proxy the service is told to trust…", `test/service/ogc-features.test.ts:298`, passes with the trust list).
- **Manual, after deploy:** the operator confirms the server's Coolify proxy config sets no `forwardedHeaders` options, and the log shows real client IPs.

---

## Sub-issue 4: Open CORS on public routes, with POST opt-in

**Labels:** `enhancement`, `ready-for-agent` · **Blocked by:** #3 (lands with or after the limiter)

## Parent

#E

### Scope

`@fastify/cors` v11 (vetted), registered before the rate limiter, **in delegator mode only**. With a delegator, the plugin ignores its top-level options, so the delegator returns the whole option set itself:
- **Public GET and HEAD** (every route outside `/admin/` that is not in the POST set):
  - `{origin:'*', methods:['GET','HEAD'], maxAge:86400}`.
  - `exposedHeaders`: `Retry-After` and `X-RateLimit-Limit/Remaining/Reset`.
  - No credentials.
- **POST opt-in set** (required): one explicit set of paths, empty in this issue.
  - For a path in the set: `methods:['GET','HEAD','POST']`, `allowedHeaders:['Content-Type']`, and a JSON-body preflight answered with 204. No credentials.
  - `offchain-onboarding`'s intake issue adds `/v1/attestation/*` and `/v1/schema/register` to it.
- **Admin.** `/admin/*` returns `{origin:false}`, so its preflight falls through to the JSON 404. Per-route `cors:false` is not enough: the plugin's global `OPTIONS *` route would still answer.
- `strictPreflight` stays off. It answers a bare OPTIONS with text/plain.
- `Vary: Origin`, which delegator mode always adds, is acceptable.

### Acceptance criteria

- **Public GETs.** A GET with `Origin`, a 400 from that route, an unknown path's 404 and a 429 all carry `Access-Control-Allow-Origin: *`, no `Access-Control-Allow-Credentials`, and the exposed rate-limit headers.
- **Public preflight.** `OPTIONS /v1/record/list` with `Access-Control-Request-Method: GET` answers 204 with `GET, HEAD`.
- **POST opt-in.** With a test path added to the set, `OPTIONS` with `Access-Control-Request-Method: POST` and `Access-Control-Request-Headers: content-type` answers 204, allowing `POST` and `Content-Type`. The same preflight to a POST path **not** in the set gets no CORS allow headers.
- **Admin.**
  - `OPTIONS /admin/sync` answers 404 with no CORS headers.
  - `POST /admin/sync` with `Origin` sends no CORS header.
- **Manual, after deploy:** exactly one `Access-Control-Allow-Origin` header on a live GET, so the proxy adds none.
- **Dependents:** `offchain-onboarding`'s intake issue (adds its paths to the POST set, and tests their preflight).

---

## Sub-issue 5: datetime and event_time accept empty open ends

**Labels:** `bug`, `ready-for-agent` · **Blocked by:** none

## Parent

#E

### Scope

`parseInterval` (`src/record-list.ts:90-96`) accepts an empty start or end as open, as `/req/core/fc-time-response` F requires: "Half-bounded time intervals are supported using a double-dot (..) or an empty string for the start/end".
- This applies only in a two-part value whose other side is an RFC 3339 date-time.
- It applies to both `datetime` and `event_time`, on both list routes.
- A date with no time stays refused: the parameter is RFC 3339 `date-time`. This is consistent with ADR 0008.

### Acceptance criteria

- On `/v1/record/list` and `/collections/all/items`, for both `datetime` and `event_time`:
  - `2020-01-01T00:00:00Z/` and `/2030-01-01T00:00:00Z` answer 200 and filter as the `..` forms do.
  - `datetime=` (empty), `datetime=/`, `datetime=../..` and `datetime=2024-05-01` answer 400.

---

## Sub-issue 6: REST record list: self link and absolute next link

**Labels:** `enhancement`, `ready-for-agent` · **Blocked by:** none

## Parent

#E

### Scope

`GET /v1/record/list` (app.ts:314-323) returns links in the same form as the OGC items route:
- a `self` link to the request as sent;
- a `next` link (while records remain) that is absolute, built from the request's scheme and host (honouring the trusted proxy), and carries `type: application/json`.

The response schema's link `rel` enum widens to `self` and `next`.

### Acceptance criteria

- A page has a `self` link equal to the absolute request URL.
- A page with more records has an absolute `next` link with `type`. Following it as given returns the next page.
- The last page has `self` and no `next`.
- Behind a forwarded `https` proto, both links start with `https://`.
