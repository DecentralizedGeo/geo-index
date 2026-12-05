# api-swagger: report, round 3 (final; issue drafted in `issue-draft.md`)

Issue #38 item 1: review the API endpoints, set up an interactive reference for every route, and find missing endpoints worth adding.

Round 2 applies the human's answers:
- **A.** Open CORS on public GET routes only.
- **B.** Admin routes listed, tagged and bearer-only.
- **C.** No collection titles.
- **D.** Self-hosted Scalar.

## 1. Summary

- The service has 18 routes. It already generates OpenAPI 3.0.3 from its route schemas (`@fastify/swagger`, `/openapi.json`). The document is a skeleton: no descriptions, tags, operation ids or security scheme, and the `extras.<name>` filters are missing.
- **Plan:**
  - Complete the generated document.
  - Serve self-hosted Scalar at `/docs/`, linked as `service-doc`.
  - Open CORS on the public GET routes.
  - Add tests that fail on an invalid or under-documented document.
- **Rate limiting (PM addition): this epic now owns the shared setup.**
  - One `@fastify/rate-limit` ≥ 11.3.0, keyed per client IP (IPv6 by /64), with a default limit on public routes.
  - Per-route `config.rateLimit` overrides, which `offchain-onboarding`'s intake routes will use.
  - `trustProxy` narrowed from "trust all" to the private-network hop, so the key is the real client.
- **Two OGC gaps are confirmed from the 17-069r4 text.**
  - The `oas30` class requires an HTML `service-doc` link, which the service lacks. `/docs` fixes this.
  - `datetime` must accept an empty open end (`start/`, `/end`). Today that answers 400.
- Scalar can carry the consumer prose (Markdown in `info.description`, tags and operations) for free. Headings in `info.description` become sidebar entries. It cannot host separate guide pages; that is the paid Scalar Docs product. See §3.3, which `docs-tightening` can rely on.
- Open questions: 0 product, 4 technical. The 4 technical questions are implementer checks, listed as open risks in `issue-draft.md`.

## 2. Findings

Route table and raw probes: `notes/route-inventory.md`, `notes/live/`. OGC quotes: `notes/ogc-exact-text.md`. Scalar: `notes/scalar.md`. CORS and admin: `notes/cors-and-admin.md`. Live probe: 2026-12-05 02:03 UTC; 1,745 records, 33 schemas, 22 collections.

**Routes** (all in `src/app.ts`; checked by an adversarial reviewer, no errors found):
- Reference: `GET /openapi.json` :81, `/health` :87, `/v1/chain/list` :95, `/v1/issue/list` :147, `/v1/stats` :183.
- Schemas: `GET /v1/schema/list` :251, `/v1/schema/{uid}` :291.
- Records: `GET /v1/record/list` :314, `/v1/record/{uid}` :325, which answers 409 `ambiguous_uid` when the UID is on more than one chain.
- OGC: `/` :375, `/conformance` :384, `/collections` :401, `/collections/{id}` :409, `/collections/{id}/items` :424, `/collections/{id}/items/{featureId}` :449.
- Admin (bearer): `POST /admin/schema/discover` :493, `/admin/sync` :497, `/admin/reprocess` :517. All answer 401 live.
  - Each awaits its job before answering: it **blocks until the run ends** (:494, :512, :518).

**Behaviour that matters for this work:**
- **No CORS.** A GET with `Origin` gets no `Access-Control-Allow-Origin`, and an `OPTIONS` preflight gets 404. No rate limit, no `Cache-Control`.
- **The REST list's paging.** `/v1/record/list` has no `self` link. Its `next` link is relative and has no `type` (:322). The OGC items route writes absolute links (:441-444).
- **`limit` over 1000.** The REST list answers 400. The OGC items route takes it as 1000 (:437), as Part 1 asks; `limit=5000` gave a 1.7 MB page.
- **`datetime` open ends.**
  - `start/..` gives 200, but `start/` and `/end` give 400: `parseInterval` (`src/record-list.ts:90-96`) accepts only `..`.
  - 17-069r4 `/req/core/fc-time-response` F says: "Half-bounded time intervals are supported using a double-dot (..) or an empty string for the start/end", and Example 8 uses `…Z%2F`. So this is a Core violation.
  - A date with no time is correctly refused: the parameter is RFC 3339 `date-time`.
- **Unknown parameters such as `f` and `crs` get 400.** That is correct (`/req/core/query-param-unknown`).

**The OpenAPI document:**
- All 18 operations are listed.
- `nullable: true` replaces the type arrays correctly.
- No summaries, descriptions, `tags`, `operationId`, `servers` or `securitySchemes`. The `/** */` comments in app.ts are invisible to `@fastify/swagger`. The only parameter descriptions are `updated_since` and the items route's `limit` (:733, :764).
- `extras.<name>` (a `patternProperties`, :749) yields no parameter.
- Only the items route's `limit`, `bbox` and `datetime` are pinned by a test (`test/service/ogc-features.test.ts:310`). Nothing validates the whole document.

**OGC 17-069r4, verbatim** (quoted in `notes/ogc-exact-text.md`):
- `/req/oas30/oas-definition-1` (Req 46): the landing page SHALL link `service-desc` (`application/vnd.oai.openapi+json;version=3.0`) **and** `service-doc` (`text/html`). The service claims `oas30` (:385) without a `service-doc` link: a conformance gap.
- Req 49–51 (completeness, exception codes, security) ask the document to show every status code and the security scheme. The admin bearer scheme is missing.
- `/rec/core/cross-origin`: cross-origin requests SHOULD be supported when the server is meant for browsers. Decision A meets it.

**Overlaps with sibling reports:**
- **`offchain-onboarding`** (report lines 86-92) plans `@fastify/rate-limit` for its public POST routes. That is the same plugin as the read-side limiter here: one shared piece.
  - Its POST routes take JSON bodies, which need a CORS preflight, if browser dapps are to submit directly. See product question 2.
  - Its new routes reach `/docs` automatically through the completeness test (§3.1).
- **`docs-tightening`** (report lines 56-60) plans to move the consumer prose into the OpenAPI descriptions shown by Scalar. §3.3 answers its question.
- **`onchain-listener`** (line 111) adds per-chain listener state to `GET /v1/chain/list`. That is picked up automatically.
  - Job status and "start and return 202" admin semantics are theirs.

## 3. Recommendation

### 3.1 The reference: the spec stays generated from code

**Options for the spec:**
- (a) Generated from the route schemas. **Chosen.** CODING_STANDARDS §Contracts: "generated beats hand-written"; design §10 says the same. The schemas also validate requests and serialise responses, so the document cannot drift from what the service does.
- (b) A hand-written YAML spec. Rejected: two sources of truth.
- (c) A committed static copy with a drift check. Not needed.

**Steps, each test-first at the HTTP seam:**
1. **Complete the document.**
   - Move each `/** */` field and parameter comment into a `description` key, so there is one source.
   - Give every operation a `summary`, an `operationId` and one tag: OGC API Features, Records, Schemas, Reference or Admin.
   - Add `components.securitySchemes.adminBearer` (`http`, `bearer`) and `security` on the three admin operations.
   - Document `extras.<name>` in the list operations' descriptions, with an example. OpenAPI 3.0 cannot declare query parameters whose names follow a pattern; this is my call.
   - Read `info.version` from `package.json`.
   - Leave `servers` out, so the UI calls its own origin.
   - **Feature ids are opaque.** Describe the OGC `featureId` and each feature's `id` as an opaque string to be used exactly as given in `id` or in a `self` link. Give no `{chainId}:{uid}` pattern in the parameter schema or descriptions.
     - Why: the human has confirmed that offchain records will be keyed by chain, UID and attester (`offchain-onboarding`), so the id shape changes for them.
     - Today's `{chainId}:{uid}` comments (app.ts:448, :792) become implementation notes.
     - The parsing regex (app.ts:464) is `offchain-onboarding`'s to change.
2. **Keep the document in sync with tests.**
   - Validate `/openapi.json` against OpenAPI 3.0 with `@apidevtools/swagger-parser` (dev dependency, vetted first).
   - Check that every route Fastify registers appears in the document, apart from HEAD routes and routes marked `hide`, and that each operation has a `summary`, an `operationId` and one tag.
   - Why swagger-parser and not the `ajv` the repo already has: the OpenAPI 3.0 schema is draft-04, which `ajv` 8 cannot read without another package (`ajv-draft-04`). So one new dependency either way.
   - This test is how the offchain endpoints and future routes reach `/docs` without anyone remembering to add them.
3. **Fix the OGC gaps.**
   - Landing page: add `{rel:'service-doc', type:'text/html', href:…/docs/}` and `self`. The trailing slash matters: `/docs` answers 301.
   - `datetime` and `event_time` (same parser): accept an empty start or end, but only in a two-part value whose other side is a date-time.
     - So `datetime=`, `datetime=/` and `../..` are refused. Today `../..` answers 200, which is outside the grammar, so the fix tightens that too.
     - Test both list routes and both parameters.
     - No conflict with ADR 0008, which keeps filters in RFC 3339.

### 3.2 Scalar at `/docs`

`@scalar/fastify-api-reference`:
- MIT; the Fastify integration is published by scalar/scalar.
- Version 1.87.0; npm shows SLSA provenance.
- Supports Fastify 5, and is ESM only, matching this repo.
- Vetting status: the upstream install path and repository field match. Not yet done, by the implementer: `npm audit signatures` after install.

Configuration (my calls):
- **Pin an exact version at least 14 days old.** It publishes almost daily, and 1.87.0 was hours old when checked.
- **Placement and spec source.** `routePrefix: '/docs'`, registered after `@fastify/swagger`, with `configuration.url: '/openapi.json'`.
  - The `url` avoids the plugin's duplicate `/docs/openapi.json`, which it serves with `Access-Control-Allow-Origin: *` and cannot turn off.
  - The plugin's routes are `schema.hide: true`, so they stay out of the document.
- **Assets and network.** The JS bundle comes from `/docs/js/scalar.js` on our own origin, and fonts are the system stack. No CDN, no telemetry.
  - Set `telemetry: false`, `agent: {disabled: true}`, `showDeveloperTools: 'never'` and `persistAuth: false` (the default). Leave `proxyUrl` unset and prefill no credentials.
  - The implementer confirms in a browser network panel that the page makes no third-party request.
- **CSP.** The page has an inline bootstrap script. The service sends no CSP header today, so nothing breaks. A CSP is optional hardening; it would need `configuration.nonce` or a script hash.
- **Tests.** `/docs` answers HTML, and the document still lists no `/docs*` route.

**Options for the UI:** Scalar (human decision D). Rejected: `@fastify/swagger-ui` (round 1's pick) and Redoc (no try-it-out).

### 3.3 What "Scalar as the documentation itself" can mean (for `docs-tightening`)

**Free and self-hosted, in this plugin (MIT):**
- GitHub-flavoured Markdown, with alert blocks, in `info.description` and in tag, operation, parameter and schema descriptions.
- `x-tagGroups` to group tags, and `x-displayName`.
- Several documents through `sources`.

So the consumer guide can live in the OpenAPI descriptions:
- What the index is.
- The two flags.
- Paging by `rel:next`.
- The time formats.
- Recipes as examples.
- Connecting QGIS.

Those descriptions are in `src/`, so the prose becomes code that passes `mise run check`.

**Not free, and not in this plugin.** Separate Markdown/MDX guide pages, with their own navigation and site, are **Scalar Docs**, a hosted product that needs a paid plan after a 7-day trial. The Fastify plugin cannot render them.

**Sidebar entries from headings (settled from Scalar's source).** `packages/workspace-store/src/navigation/helpers/traverse-description.ts` turns Markdown headings in `info.description` into a two-level sidebar. Text before the first heading gets an automatic "Introduction" entry.
- So: put a short guide in `info.description` (overview, flags, paging, times, QGIS), and the details on each tag and operation.

**Suggested split:**
- Consumer prose goes in the descriptions.
- Operator, deploy, ADRs and glossary stay in the repo.
- Descriptions link to `GLOSSARY.md` on GitHub rather than copying it.

### 3.4 CORS (decision A)

Details in `notes/cors-and-admin.md`.
- **Scope.** Every public GET and HEAD route, error responses and the 404 handler included, and `/openapi.json`. Not `/admin/*`.
- **Headers.**
  - `Access-Control-Allow-Origin: *`.
  - No credentials.
  - `Access-Control-Expose-Headers: Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset`, so a browser client can back off (§3.5). Paging needs none: it is in the body.
  - `@fastify/cors` in delegator mode also adds `Vary: Origin`. That is harmless.
- **Preflight.** `OPTIONS` on a public route answers 204 with `Allow-Methods: GET, HEAD`, the requested headers allowed, and `Max-Age: 86400`. A plain GET needs no preflight.
  - `OPTIONS /admin/*` stays 404 with no CORS headers. Then no other site can send the `Authorization` header from a browser.
- **Implementation.** `@fastify/cors` (official; vet first; current major, v11), chosen over a hand-rolled hook because it already handles preflight correctly.
  - **Delegator mode only.** With a `delegator`, the plugin ignores any top-level `origin`, `methods` or `maxAge` (index.js:52-54 at v11.4.3). So the delegator itself must return `{origin:'*', methods:['GET','HEAD'], maxAge:86400}` for public URLs, and `{origin:false}` for URLs under `/admin`.
  - **Why not per-route `config:{cors:false}`.** The plugin's global `OPTIONS *` route would still answer admin preflights. The `origin:false` from the delegator is what makes them fall through to the 404 handler.
  - **Leave `strictPreflight` off.** It answers a bare OPTIONS with a text/plain 400, against "all responses are JSON".
  - **Known edge.** `frameworkErrors` 400s (a URL Fastify cannot route, app.ts:51) carry no CORS header. This is accepted: they are malformed requests.
- **Tests at the HTTP seam.**
  - A GET with `Origin`, a 400 from that GET and an unknown path's 404 all carry `*`.
  - A public preflight answers 204 with `GET, HEAD`.
  - `OPTIONS /admin/sync` answers 404 with no CORS headers.
- **POST opt-in (human, final round).** The delegator keeps one explicit set of public POST paths, empty at first. For those paths it allows `POST` and `Content-Type` and answers the JSON preflight, still with no credentials. `offchain-onboarding` adds its intake paths to the set. Admin stays excluded.
- **The proxy.** It must not add CORS headers of its own: two `Allow-Origin` headers break browsers. Post-deploy check: exactly one `Access-Control-Allow-Origin` on `curl -sI -H 'Origin: https://example.org' …/v1/stats`.

### 3.5 Rate limiting and the trusted proxy (shared setup, owned here by PM decision)

Sources: `notes/rate-limit-and-proxy.md`; Fastify source `node_modules/fastify/lib/request.js:45-64`; live probes.

**Why it is here.** `offchain-onboarding`'s public POST routes need a limiter, and this epic adds the first change that invites browser clients. The PM assigned the shared setup to this epic. One caveat on the reasoning: CORS lets a page *read* responses; any page could already make browsers *send* these GETs. So the read limit is a precaution, not something CORS makes necessary. The second real caller, the intake routes, is what justifies the plugin under YAGNI.

**The proxy, as deployed.**
- `compose.prod.yaml` publishes no host port. The only way in is Coolify's proxy, which is **Traefik**: the origin IP answers an unknown host with Traefik's "no available server". Coolify v4.7.10 runs Traefik v3.8 and sets no `forwardedHeaders` flags.
- DNS has an A record only (no AAAA). It points straight at the VPS (deploy.md step 1), with no CDN in front.
- Traefik with no `trustedIPs` **deletes** client-sent `X-Forwarded-*` headers and sets its own. So the client IP arrives as the only `X-Forwarded-For` value.

**`trustProxy` (settles `offchain-onboarding` technical Q3).**
- Today it is `true` (`src/main.ts`: `TRUST_PROXY === 'true'`), which trusts every hop. `request.ip` is the left-most `X-Forwarded-For` entry. That is safe only because Traefik strips forged headers and the port is unpublished.
- A hop count is **not** an option. Fastify 5.12.8 treats a number as "trust nothing", to fail closed (request.js:53-57). `request.ip` would then be Traefik's own address, and the whole internet would share one key.
- **Decision.** Pass `TRUST_PROXY`'s value to Fastify as a proxy-addr trust list, and set it to `uniquelocal` in `compose.prod.yaml`. That list is 10/8, 172.16/12, 192.168/16 and fc00::/7, the Docker networks Traefik reaches the app on.
  - A forwarded header is then honoured only from a private-network peer, and links keep the https scheme and host.
  - No new variable: the meaning of the existing one widens from `true` to a trust list.
  - `docs/deploy.md` and the `main.ts` header comment change with it.
  - The deploy check in deploy.md (links come back `https://…`) still applies. Also check that the request log shows the operator's own public IP, not 172.x or 10.x.

**`@fastify/rate-limit`.**
- **Vetting** (record only):
  - The README publishes `npm i @fastify/rate-limit`. The repo is fastify/fastify-rate-limit, MIT.
  - Latest is 11.3.0 (2026-11-20), published by GitHub Actions over OIDC with SLSA provenance.
  - It declares `fastify: 5.x`. Its dependencies are `@lukeed/ms`, `ip-address`, `toad-cache` and `fastify-plugin`.
  - **Pin ≥ 11.3.0.** Two advisories: GHSA-grpc-p53c-r64v (an IPv6 rotation bypass, fixed in 11.2.0) and GHSA-24mh-2vvh-5r45 (a consume race, fixed in 11.3.0).
  - `npm audit signatures` at install.
- **Keying.** It keys on `request.ip` by default. IPv6 is grouped by /64 by default since 11.2.0 (`ipv6Subnet: 64`), and IPv4-mapped IPv6 collapses to IPv4, so no custom `keyGenerator` is needed. IPv6 does not reach the service today (no AAAA); this covers it when it does.
- **Default limit.** Global, all routes: **300 requests per minute per IP**, a code constant.
  - No environment variable: none is named by a spec, per CODING_STANDARDS. The number is in the issue.
  - Normal paging (QGIS, the ETL) stays far below it.
  - The in-memory LRU store (5,000 keys) is enough for one instance.
- **404s too.** The plugin does not limit the not-found handler by itself. Give `setNotFoundHandler` a `preHandler: app.rateLimit()`, so scanning unknown paths counts.
- **Route-specific limits: the hook for `offchain-onboarding`.**
  - A route sets `config: { rateLimit: { max, timeWindow } }`. That **replaces** the global limit for the route rather than stacking with it.
  - `rateLimit: false` exempts a route.
  - This is the whole interface the intake routes need: 60/min, and 10/hour on schema registration, each a single window.
  - Two windows on one route would need `createRateLimit()` and are not needed.
  - The intake limits themselves are specified by `offchain-onboarding`, not here.
- **The 429.**
  - The plugin throws its 429 after setting `x-ratelimit-*` and `retry-after`. The error handler (app.ts:53-62) needs a 429 branch giving `{code:'rate_limited', message}`; without it, the response would read `bad_request`.
  - Add 429 to every operation's documented responses, as `oas30` Req 50 (exception codes) asks. If sub-issue 1 lands first, its completeness test enforces this.
  - The 429 must carry CORS headers. Register `@fastify/cors` before the limiter, and test it, since nobody has checked that headers survive the throw.
  - Expose the rate-limit headers (§3.4).
- **Admin.** The global limit covers the admin routes; there is no separate failed-auth tier, since the plugin cannot count only failures (§3.6).
- **Tests at the HTTP seam:**
  - The 301st request in a minute gets a 429 with the JSON body, `retry-after` and `*`.
  - Two clients, sending different `X-Forwarded-For` from a trusted peer, have separate budgets.
  - A forged `X-Forwarded-For` from an untrusted peer is ignored.
  - A route with its own `config.rateLimit` uses its own limit.
  - Unknown paths count.
### 3.6 Admin exposure (decision B)

- **The token in the UI.**
  - `persistAuth: false` (the default): a typed token is not stored in localStorage.
  - No token in the server config.
  - Operators should prefer `curl` from a trusted shell. Any script running on the `/docs` origin could read a token typed into the page.
- **Comparison.** Constant-time over SHA-256 digests (app.ts:902-906). An unset or empty `ADMIN_TOKEN` turns the routes off (404, :485). Keep both.
- **Guessing.** Infeasible against a long random secret (design §10.3), so no 401 lockout. A lockout would need custom limiter code (§3.5) for no real gain. Fastify's request log already records each 401 with the remote address. Watching that log is the operator's tool.
- **Try-it-out hits production.** Each admin operation starts a real job on the live index. Its description must say so in the first line:
  - The request blocks until the run ends; a long reprocess can time out at the browser or proxy while the job continues.
  - A second call answers 409 `run_in_progress`.
- **No CORS on admin.** A malicious page cannot make an operator's browser call it, and there is no cookie to replay.
- **Not recommended:** hiding admin from the reference, IP allow-lists or a separate port. Nobody asked for them, and design §10.3's single bearer secret is the model.

### 3.7 Missing endpoints, re-ranked

Each item with the need behind it:
1. **`datetime` empty open ends** (§3.1, step 3).
   - Need: generic OGC clients and the conformance suite. It is a Core SHALL.
2. **REST list paging links.** Absolute `next` link with `type`, plus `self`.
   - Need: a curl or script user (design §1.1 #3) follows `next` as given.
3. **`GET /collections/{id}/queryables`** (OGC Part 3), listing each schema's filterable properties and its `extras` field names.
   - Need: MCP and LLM tool builders, and browser apps now that CORS is open, discover filters without parsing schema strings.
   - Later: descriptions cover most of the need.
4. **`numberReturned` on item pages.** Cheap; optional in Core. Later.

**Dropped:**
- Collection titles and description (decision C).
- Collection `extent`. Core does not require it. Its value is "zoom to layer" in QGIS, which no one has asked for; defer it.
- HTML encoding: conflicts with design §10's "All responses are JSON".
- `/v1/info`: versions are already on every record.
- Stats with filters.
- Job status (`onchain-listener`'s area, and §10.3 keeps admin to three start-only routes).
- An `/api` alias, an attester view, GraphQL and offset paging.

**Technical question 3 from round 1 (my decision).** The REST list keeps answering 400 for `limit` over 1000; the OGC route keeps clamping, because Part 1 fixes that. The difference is stated in both `limit` descriptions.
- Why: refusing is clearer to a REST caller, and changing it is a behaviour change no user asked for.

## 4. Proposed scope

**In:** §3.1–3.6, plus missing items 1 and 2.

**Out:**
- Offchain endpoints, their route-specific limits (60/min submit and check, 10/hour schema register) and their CORS (`offchain-onboarding`; they depend on sub-issue 3).
- Prose content (`docs-tightening` writes it into the descriptions; this epic supplies the place).
- Job status and the admin 202 semantics (`onchain-listener`).
- Queryables and `numberReturned` (later).
- Everything under "Dropped".

**Candidate breakdown:** one epic, "Interactive API reference and API gaps", with these sub-issues:
1. **A complete, tested OpenAPI document.** Descriptions moved from comments, tags, operation ids, the admin bearer scheme, `extras` docs, `info.version`, and the validity and completeness tests.
2. **Self-hosted Scalar at `/docs/`, plus `service-doc` and `self` on the landing page.** Includes the vetting, the pinned version, the config in §3.2 and the network-panel check. Blocked by 1.
3. **Shared rate limiting and trusted proxy** (§3.5).
   - `TRUST_PROXY` becomes a trust list, set to `uniquelocal` in prod, with the deploy.md update.
   - `@fastify/rate-limit` ≥ 11.3.0: global 300/min per IP, IPv6 by /64, 404s counted, per-route `config.rateLimit` override.
   - A 429 branch in the error handler, and 429 documented on every operation.
   - Independent. `offchain-onboarding`'s intake issue is blocked by it.
4. **Open CORS on public GET routes** (§3.4), with exposed rate-limit headers and the post-deploy single-header check.
   - Lands with or after 3, as the PM ordered.
5. **`datetime` and `event_time` accept empty open ends** (§3.1, step 3). Independent, small.
6. **REST list: `self` link and absolute, typed `next` link.** Independent, small.

Order: 1 → 2, and 3 → 4. Sub-issues 5 and 6 can run any time. Sub-issue 2 is what `docs-tightening`'s prose issue builds on. Its descriptions can be written as soon as 1 lands.

## 5. Unknowns and questions

**Product questions:** none open. The human answered in round 2:
1. Rate limit: 300 requests/min per IP, global, no exemptions.
2. CORS on offchain POST routes: yes. Sub-issue 4 builds a POST opt-in set in the delegator, and `offchain-onboarding`'s intake issue adds its paths to it.

The human also confirmed that `docs-tightening` writes `info.description` and the tag descriptions after sub-issues 1 and 2.

**Technical questions (not settled):**
1. Does Scalar's bundle make any request to `proxy.scalar.com` when try-it-out runs on the same origin? Our reading of the code says no, but the fallback path is unconfirmed. Check in a network panel before release (in sub-issue 2).
2. Does `@scalar/fastify-api-reference` add its own routes in a way the completeness test must skip? They are `hide: true`; the implementer confirms the test passes with them.
3. Do `@fastify/cors` headers survive `@fastify/rate-limit`'s thrown 429? It depends on hook order. Pin it with a test in sub-issue 4.
4. Is the Coolify proxy config on the server unedited, with no `forwardedHeaders.insecure` or `trustedIPs`? The live probes and Coolify's generated defaults say so. The operator confirms once on the server.

**Settled since round 1:**
- The `datetime` grammar: empty ends are required; a date alone is not allowed.
- `service-doc` is a SHALL.
- `limit` 400 vs clamp: my decision, in §3.7.
- Scalar sidebar headings: settled from its source.
- `statement_timeout`: dropped as YAGNI.
- `trustProxy` for real client IPs (`offchain-onboarding`'s technical Q3): a `uniquelocal` trust list, §3.5.

## 6. Confidence and what was verified

- **Verified:**
  - The route inventory: the code plus live probes, re-checked by an adversarial reviewer with no errors found.
  - The OGC requirement text, quoted verbatim from docs.ogc.org/is/17-069r4 and the 1.0.1 tag.
  - The `datetime` 400s, re-run live.
  - Scalar's licence, repository field, provenance, Fastify range, routes marked `hide`, the default `persistAuth`, and asset serving: npm metadata and a downloaded tarball, read but not run.
  - The overlaps, from the sibling reports on disk.
- **Not verified:**
  - Scalar's runtime network behaviour and sidebar headings (not run).
  - That `@fastify/cors`'s delegator and `@fastify/rate-limit` behave as described with this app's 404 and error handlers.
  - That the Coolify proxy adds no CORS headers.
  - Rate limiting (PM addition, after the review):
    - Checked directly: Traefik behind the origin, by a live probe; the fail-closed hop count in Fastify's own source (request.js:53-57); compose.prod.yaml; and DNS.
    - Taken from a Sonnet researcher reading upstream sources, not separately reviewed: the plugin's options, advisories and IPv6 default, and Traefik's header stripping.
- **Adversarial review of this round:** an Opus reviewer checked the draft against the code, the `@fastify/cors` and `@fastify/rate-limit` sources, Scalar's source and the live service (`notes/review-round-2.md`, 22 items). It overturned four things, all fixed above:
  - The "CORS adds load" reasoning. Rate limiting was then dropped, and later re-added as a PM decision, on the intake routes' need.
  - The `@fastify/cors` config: delegator mode ignores top-level options.
  - The failed-admin rate tier: the plugin cannot count failures.
  - The 429 body.
  - It also settled the sidebar question and tightened the `datetime` fix.
- **Confidence:** high on the inventory, the OGC gaps and the generated-spec plan; medium on the Scalar details and the CORS and rate-limit specifics until they are prototyped.
