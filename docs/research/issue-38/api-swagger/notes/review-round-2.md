# Adversarial review of report.md, round 2

Reviewed 2026-12-04/05 UTC. I read the code (`src/app.ts`, `src/record-list.ts`, `src/main.ts`, `package.json`), CODING_STANDARDS.md, ADR 0007 and 0008, design §10, §11 and §14, the notes, and the three sibling reports. Upstream sources were read only, never installed or run:
- `@fastify/cors` main and the v11.4.3 tag, `index.js` and README.
- `@fastify/rate-limit` main and the v11.3.0 tag, `index.js` and README.
- Fastify v5.12.8, `lib/four-oh-four.js` and `lib/error-handler.js`.
- Scalar `integrations/fastify/src/fastifyApiReference.ts`, `packages/schemas/src/api-reference/*.ts`, `packages/helpers/src/url/redirect-to-proxy.ts`, `packages/workspace-store/src/navigation/helpers/traverse-description.ts` and `documentation/configuration.md`.

Live probes went to https://indexer.decentralizedgeo.org. Verdicts: CONFIRMED, WRONG, UNVERIFIED, RISK.

## Material

1. **§3.5 "Open CORS lets any web page drive its visitors' browsers at the API". WRONG (the rationale).**
   - Evidence: CORS gates whether a page can *read* a response, not whether a browser *sends* the request. Any page can already make its visitors' browsers send cross-origin GETs today, with `fetch(url, {mode:'no-cors'})`, `<img>` or `<script>`. Those GETs reach the server and run the same queries; only the response is opaque. Opening CORS adds no request volume the server could not already receive, and every non-browser script was always unrestricted.
   - Fix: drop CORS as the justification for the read limiter. The limiter must stand on its own need. The report itself says every heavy call "is cheap at 1,745 records", and design §14 leaves "whether the public read routes are rate-limited" to the builder. Under CODING_STANDARDS "Scope: YAGNI" (no red test, no named need), the simplest choice is **no read tier now**. Make sub-issue 4 a product question, or cut it down to what offchain-onboarding needs (its POST tiers, which it owns).

2. **§3.4 "`@fastify/cors` with `origin:'*'`, `methods:['GET','HEAD']` and a `delegator`". WRONG as written.**
   - Evidence:
     - `index.js:52-54` (v11.4.3): `const { delegator, ...options } = opts`. Only `options.hook` is used. `logLevel` and `hideOptionsRoute` are also read from `opts` (`:68-69`).
     - The options that apply per request are the ones the delegator *returns*, merged onto the defaults (`normalizeCorsOptions(options, true)`, `:135`). The default `methods` is `'GET,HEAD,POST'` (`:11`).
     - So top-level `origin`/`methods`/`maxAge` next to a delegator are silently ignored, and preflights would advertise POST.
   - Fix: the delegator itself returns `{origin:'*', methods:['GET','HEAD'], maxAge:…}` for public paths and `{origin:false}` for `/admin/`. Add a test asserting `Access-Control-Allow-Methods: GET, HEAD`.

3. **§3.4 "No `Vary: Origin`". WRONG with a delegator.**
   - Evidence: `index.js:167`. When `options.dynamic` is true (always, in delegator mode, `:155`), `addOriginToVaryHeader` runs on every response. Preflights with no fixed `allowedHeaders` also get `Vary: Access-Control-Request-Headers` (`:247`).
   - Fix: harmless, but correct the text and don't write a test that asserts there is no `Vary`.

4. **§3.4 "OPTIONS /admin/* stays 404 with no CORS headers". CONFIRMED, but only via the delegator.**
   - Evidence: the plugin registers a global `fastify.options('*', {schema:{hide:true}})` (`index.js:78-86`). That route answers 204 to *any* path, `/admin/*` included, unless `req.corsPreflightEnabled` is false. In that case it calls `reply.callNotFound()`, which reaches our JSON 404 handler.
   - A per-route `config: { cors: false }` on the admin POST routes would **not** protect the preflight (`:161`). The preflight matches the `OPTIONS *` route, not `POST /admin/sync`, so it would get a 204 with CORS headers.
   - Fix: state in §3.4 and the notes that the delegator must decide by URL prefix (`req.url.startsWith('/admin')`). Per-route config is not enough. Keep the existing test "OPTIONS /admin/sync → 404, no CORS headers", which catches this.
   - Live check: today both `OPTIONS /v1/stats` and `OPTIONS /admin/sync` answer 404 with no headers, and GET with `Origin` carries no ACAO. That CONFIRMS the "Behaviour" section.

5. **§3.4 "error responses and the 404 handler included". CONFIRMED, with one gap.**
   - Evidence:
     - The CORS hook is a root `onRequest` hook (fp-wrapped).
     - Fastify copies root hooks onto the 404 context at `preReady` (`four-oh-four.js:136-139`), so registration order relative to `setNotFoundHandler` (app.ts:63) doesn't matter.
     - Fastify's error path keeps headers already set and deletes only content-type/length (`error-handler.js:69-70`), so 400/500 from `setErrorHandler` keep ACAO.
   - The gap: `frameworkErrors` (app.ts:51, bad percent-encoding) fire before routing, so no `onRequest` hook runs and those 400s carry no CORS.
   - Also: `strictPreflight` (default true, README:76) answers an `OPTIONS` without `Origin`/`Access-Control-Request-Method` with **400 `text/plain` "Invalid Preflight Request"** (`index.js:194-196`). That is not JSON (design §10 "All responses are JSON").
   - Fix: note the frameworkErrors exception, or accept it. Decide `strictPreflight` (false is simplest) and test a bare `OPTIONS`.

6. **§3.5 "Failed admin auth: about 10 per 15 min per IP". WRONG as an ordinary tier; expressible only manually.**
   - Evidence:
     - `@fastify/rate-limit` has no `skipSuccessfulRequests` (README has no such option). Route and global tiers count every request.
     - The global tier would not even see failed admin attempts. Its hook is added per route via `onRoute` (`index.js:180-195`), and route-level hooks run after the admin plugin's instance-level `onRequest` hook (app.ts:484-489). That hook already sent the 401.
     - Since **v11.3.0** (2026-11-20, not in 11.2.2) the README documents `fastify.createRateLimit()` with `{ refund: true }` and `{ increment: false }`. It recommends "consume-then-refund" for login limiters (README:522-559).
   - Fix: in the admin `onRequest` hook, `await check(request)`. If exceeded, answer 429. If the bearer matches, `await check(request, {refund:true})`. Pin `>=11.3.0`, which is 14 days old today and so only just past the cooldown.
   - YAGNI: the report itself says guessing is infeasible and the limiter only "caps noise". Consider dropping it.

7. **§3.5 "429 responses carry … the JSON error body". WRONG against the current error handler.**
   - Evidence: the plugin *throws* an Error with `statusCode` 429 (`index.js:66-71`, `:393`). `app.setErrorHandler` (app.ts:53-61) maps every status under 500 to `code:'bad_request'`, while notes/cors-and-admin.md promises `{code:'rate_limited'}`. `Retry-After` is set on the reply before the throw (`:373-376`), so it survives.
   - 429 is also not in any route's response schema. OGC Req 50 (exception codes in the document) then needs 429 on every limited operation.
   - Fix: the sub-issue adds a 429 branch to the error handler and adds 429 to the documented responses. Sub-issue 4 therefore touches sub-issue 1's document: order them, or name it.

8. **§3.4 "No exposed headers" vs §3.5 "429 carries Retry-After". RISK (contradiction).**
   - Evidence: `Retry-After` and `x-ratelimit-*` are not CORS-safelisted response headers (Fetch spec: only Cache-Control, Content-Language, Content-Length, Content-Type, Expires, Last-Modified, Pragma). A cross-origin browser app cannot read them without `Access-Control-Expose-Headers`.
   - Fix: if the limiter stays, expose `Retry-After` (in the delegator's returned options). Otherwise drop the claim.

9. **§3.3 and technical question 1, "#-headings in info.description become sidebar entries: UNVERIFIED". Now answerable: CONFIRMED in source.**
   - Evidence: `packages/workspace-store/src/navigation/helpers/traverse-description.ts` (scalar/scalar main). Its doc comment: "Creates a hierarchical navigation structure from markdown headings in an OpenAPI or AsyncAPI description … two-level navigation tree: Level 1: Main sections (based on the lowest heading level found), Level 2: Subsections … If the description starts with content rather than a heading, an 'Introduction' section is automatically added." `documentation/configuration.md` also documents `generateHeadingSlug` (default hash `#description/<slug>`).
   - Fix: settle technical question 1 and tell `docs-tightening` that headings in `info.description` give two levels of sidebar entries. Delete "Scalar's own demos suggest". A visual check is still nice but no longer blocks anything.

10. **The datetime fix (§3.1 step 3, sub-issue 5). Behaviour and edge cases: RISK.**
    - Live (2026-12-05), `/collections/all/items` and `/v1/record/list` alike:
      - `start/` → 400 and `/end` → 400 (CONFIRMED).
      - `start/..` → 200 and `../end` → 200.
      - `../..` → **200**.
      - `/` → 400.
    - The 17-069r4 ABNF (notes/ogc-exact-text.md:35-37) requires a date-time on at least one side, so `../..` is accepted today though outside the grammar.
    - A naive fix ("treat `''` like `..`") in `parseInterval` (record-list.ts:90-96) would also make `datetime=/` and **`datetime=` (empty, a one-part value)** return everything. `parts = ['']` and `endText` defaults to `startText`.
    - `event_time` shares `parseInterval`, so it changes too. That is right per design §10.1 ("same syntax as `datetime`"), but say so.
    - Fix: accept an empty end only when `parts.length === 2` and the other side is a date-time. Decide `../..` and `/` (reject both, per the ABNF). Put tests on all of them on both routes and on `event_time`.
    - **No conflict with ADR 0008 or design §10.1**: both say filters use the format "the OGC API Features standard fixes", and the empty end is part of it. CONFIRMED.

## Smaller items

11. **Scalar config names and defaults. CONFIRMED.**
    - `persistAuth` is `boolean({default:false})` and `telemetry` is `boolean({default:true})` (`packages/schemas/src/api-reference/base-configuration.ts:148-155`). Setting `telemetry:false` is therefore meaningful.
    - `showDeveloperTools: 'localhost'|'always'|'never'` (`base-configuration.ts:82`).
    - `agent: {key?, disabled?, hideAddApi?}` (`source-configuration.ts:44-56`).
    - `configuration.url` skips re-exposing the spec. `fastifyApiReference.ts:150` registers the `/docs/openapi.{json,yaml}` routes (with the hard-coded `Access-Control-Allow-Origin: *`, `:165-166`) only `if (specSource && specSource.type !== 'url')`.
    - All plugin routes use `schemaToHideRoute`.
    - With `url` set, "registered after `@fastify/swagger`" no longer matters. Harmless, but drop the claim.

12. **"Leave proxyUrl unset". CONFIRMED as the right call; one nuance.**
    - `redirect-to-proxy.ts` `shouldUseProxy` returns false when `proxyUrl` is unset or the URL is relative.
    - But with a *remote* `proxyUrl` and an *absolute* same-origin target, it returns **true**, because it compares proxy to target, not page to target. So never set `proxyUrl` to proxy.scalar.com.
    - `externalUrls.proxyUrl` defaults to proxy.scalar.com (`base-configuration.ts:7`). I could not confirm, before the GitHub search API rate-limited me, whether the API client falls back to it. Keep the network-panel check (technical question 2). It stays UNVERIFIED.

13. **`service-doc` href `…/docs`. RISK, minor.** Without `ignoreTrailingSlash`, the plugin 301s `/docs` → `/docs/` (`fastifyApiReference.ts:200-212`). Link to `/docs/` directly so a conformance client gets 200 on the first request.

14. **TRUST_PROXY as the limiter key. RISK and UNVERIFIED.**
    - `main.ts:28` passes `trustProxy: true`, which trusts every hop. `request.ip` is then the left-most `X-Forwarded-For` entry, which the client controls unless the proxy strips incoming XFF.
    - Live: a forged `X-Forwarded-Host: evil.example` / `X-Forwarded-Proto` did **not** reach the links (they stayed `https://indexer.decentralizedgeo.org`). The proxy therefore overwrites forwarded headers, and probably XFF too, but that is not observable.
    - Notes/cors-and-admin.md says "set to the Coolify hop", which is not what the code does.
    - Fix: if any limiter ships, verify that XFF cannot be spoofed, or use `trustProxy: 1` (hop count), and test it.

15. **"env-tunable" limits (§3.5). WRONG under CODING_STANDARDS.** "A config option or environment variable arrives with its second real caller, or when the spec or an ADR names it." No spec names one. Fix: constants. The same applies to the offchain report, but that is theirs.

16. **Dependencies (CODING_STANDARDS "Dependencies are the spec's"). RISK.**
    - Design §11 names only Fastify with schema-generated OpenAPI. Each new package needs `dependency-vetting` and a commit-message line on why the standard library was not enough.
    - The report names vetting for Scalar, cors and swagger-parser, but not for `@fastify/rate-limit` (§3.5).
    - **swagger-parser vs the existing `ajv`:**
      - The official OAS 3.0 JSON Schema is draft-04. Ajv 8 needs `ajv-draft-04` for it, so "existing ajv only" is not enough: one more package plus a vendored schema.
      - `@apidevtools/swagger-parser` 13.1.0 (MIT, 2026-09-20) bundles exactly that (`ajv`, `ajv-draft-04`, `@apidevtools/openapi-schemas`) and adds semantic checks (path parameters, unique operationIds).
      - `@fastify/swagger` itself uses it in devDependencies.
      - Keeping swagger-parser is reasonable. The smaller alternative is `ajv-draft-04` plus a vendored schema; mention it in the vetting note.
    - Live `@fastify/cors` is 11.4.3 (fp `fastify:'5.x'`, deps `toad-cache`, `fastify-plugin`).

17. **Completeness test (sub-issue 1). Not YAGNI; it is the mechanism that keeps routes documented. RISK in the details.**
    - "Every route Fastify registers" will also see the auto-generated HEAD routes (Fastify `exposeHeadRoutes`), and `@fastify/swagger` omits HEAD by default. It will also see `OPTIONS *` once cors lands (hidden, so excluded).
    - Fix: the test skips HEAD explicitly, or compares GET/POST only.

18. **Postgres `statement_timeout` (technical question 3). YAGNI.** Not asked for and no failing need. Drop it from this epic, or record it under "Out".

19. **`info.version` from package.json. Marginal.** `package.json` is `0.1.0` and never bumped, and the hard-coded value is the same. It is fine, but adds nothing until versions move.

20. **Max-Age 86400. Minor.** Chromium caps preflight caching at 7200 s, so 86400 only helps Firefox. Harmless.

21. **Epic breakdown and dependencies.**
    - 1 → 2 is right.
    - CORS (3) does not depend on Scalar or the document. Scalar's try-it-out is same-origin, so it needs no CORS on any route, admin included. The browser sends `Origin` on a same-origin POST, but no CORS header is needed and the delegator's `origin:false` only withholds headers. CONFIRMED.
    - Rate limiting does **not** need to precede CORS for safety (item 1).
    - If the limiter stays, 4 touches the document and the error handler (item 7), so 4 depends on 1, or must update its tests.
    - The `/docs/js/scalar.js` bundle (about 4.9 MB unpacked) would count toward any per-IP read tier.
    - The PM's checklist is covered:
      - Scalar facts: §3.2.
      - Scalar-as-docs: §3.3.
      - CORS headers, preflight, exposed headers and proxy: §3.4.
      - Rate limiting: §3.5.
      - OGC Q1 and Q2 from exact text: §2.
      - Q3 decided: §3.7.
      - Re-cut epic: §4.

22. **Other claims spot-checked. CONFIRMED.**
    - Admin routes 404 when the token is unset, with a constant-time compare (app.ts:483-489, 901-906).
    - The landing page lacks `service-doc` (app.ts:378-384).
    - `oas30` is claimed (app.ts:385-387).
    - A date-only `datetime` is refused (`parseInstant` regex, record-list.ts:80).
    - offchain-onboarding plans `@fastify/rate-limit` (its report :89).
    - docs-tightening waits on this answer (its report :56-59).
