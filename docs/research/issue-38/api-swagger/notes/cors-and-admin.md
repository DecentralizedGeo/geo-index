# CORS, rate limits and admin exposure (round 2 design notes)

## CORS: what the human decided

Open CORS on the public GET routes, so the docs page and browser apps on any origin can query. None on `/admin/*`.

## CORS design

**Routes.** These are the public read routes, with their HEAD twins:
- `/`, `/conformance`, `/openapi.json`, `/health`
- `/v1/*` GET
- `/collections*`

Not covered: `/admin/*`. Also not covered for now: the coming `POST /v1/...` offchain routes. Those are `offchain-onboarding`'s call; see "Overlap" below.

**Headers on every response from a public GET or HEAD route.**
- This includes 4xx/5xx and the 404 handler, so a browser can read the error body.
- `Access-Control-Allow-Origin: *`.
- No `Access-Control-Allow-Credentials`. The API is anonymous, and `*` with credentials is refused by browsers anyway.
- No `Vary: Origin`. It is not needed with a literal `*`.
- `Access-Control-Expose-Headers`: none today. The service sends no custom response headers, and paging is in the body (`links`). Add one only when a header worth reading appears.

**Preflight.**
- A plain `fetch(url)` GET, or one with an `Accept` header, is a CORS "simple request". It needs no preflight.
- An `OPTIONS` preflight still gets an answer, so that clients adding a non-safelisted header still work: 204 with
  - `Access-Control-Allow-Origin: *`
  - `Access-Control-Allow-Methods: GET, HEAD`
  - `Access-Control-Allow-Headers`: echo the requested headers, or a fixed `Accept, Content-Type`
  - `Access-Control-Max-Age: 86400`
- On `/admin/*`, `OPTIONS` stays 404 with no CORS headers. A cross-origin browser then cannot even send the `Authorization` header.

**Implementation choice (my call).** Two candidates:
- `@fastify/cors` (official Fastify plugin, MIT; vet first), with `origin: '*'`, `methods: ['GET','HEAD']` and a `delegator` that returns no CORS for URLs under `/admin/`. **Chosen.** It handles the preflight edge cases.
- A dozen-line `onRequest` hook plus an `OPTIONS` route. No dependency, but it re-implements preflight.

**The proxy.**
- The Coolify proxy must not add its own CORS headers. Two `Access-Control-Allow-Origin` headers make browsers reject the response.
- Check after deploy: `curl -sI -H 'Origin: https://example.org' …/v1/stats` shows exactly one `Access-Control-Allow-Origin` header.
- The proxy already gzips. HTTP caching is out of scope.

**Tests at the HTTP seam.**
- A GET with `Origin` gets `*`.
- A 400 from that GET also gets `*`.
- `OPTIONS` on a public route gets 204 with the allow headers.
- `OPTIONS /admin/sync` gets 404 with no CORS headers.
- `POST /admin/sync` with `Origin` gets no CORS header.

## Rate limiting: what changes with open CORS

Open CORS means any web page can make its visitors' browsers query the API. That is load the operator does not control.

**Heavy reads today, from the live probes and the code:**
- `/collections/{id}/items?limit=1000`: a 1.7 MB page.
- `/v1/stats`: eight aggregate scans over `records` on every call (app.ts:228-247).
- `extras.<name>` filters: JSONB, with no index named for them.

At 1,745 records this is cheap. It grows with the index.

**Recommendation.**
- **One limiter for the whole service.** `@fastify/rate-limit`, keyed per IP; IPv6 per /64. `trustProxy` must be set to the Coolify hop so the key is the client's IP, not the proxy's (`TRUST_PROXY` exists, `src/main.ts`).
- **It is shared.** `offchain-onboarding` already plans the same plugin for its POST routes (their report §"Controls": 60/min/IP on submit and check, 10/h on schema/register). Whichever issue lands first adds the plugin; the other adds route tiers.
- **Read tier:** generous, e.g. 300 requests/min per IP, env-tunable. It only stops a runaway script or page, not normal QGIS paging. A 429 carries `Retry-After` and the JSON error body `{code:'rate_limited'}`, and the 429 itself carries the CORS header.
- **Admin tier:** failed bearer attempts limited per IP, e.g. 10 per 15 min, then 429 for the window. See the admin section.
- **Also (cheap, no dependency):** a Postgres `statement_timeout` for the read pool, e.g. 10 s. It caps one pathological query whatever the rate. Tracked as a technical question, since the pool is shared with jobs.
- **Numbers.** Design §14 left rate-limit numbers to the builder. Mine are starting values, not product decisions.

## Admin exposure: cautions

Admin routes are listed in the reference, tagged Admin and marked bearer-only (human decision B).

1. **The token in the docs UI.**
   - Configure Scalar so an entered token is not persisted (see `notes/scalar.md` for the option and its default).
   - Never prefill a token in the server-side config.
   - Tell operators to prefer `curl` from a trusted shell. The UI is a convenience, and any XSS in a third-party UI bundle served on the same origin could read a token typed there.
2. **Comparison.** Already constant-time: both sides are SHA-256'd, then `timingSafeEqual` (app.ts:902-906). An unset or empty token turns the routes off (404, app.ts:485). Keep both.
3. **Brute force.**
   - The secret is long and random (design §10.3), so guessing is infeasible.
   - A 401 limiter still caps noise and log spam: per-IP lockout after N failures.
   - Fastify's request log (`logger: true`, `src/main.ts`) already records every response's status and the remote address. That address is the client's only while `TRUST_PROXY` is on. No extra 401 log is needed.
4. **Try-it-out hits production.**
   - Each admin route starts a real job on the live index (discover, sync, reprocess).
   - The request **blocks until the job ends** (app.ts:494, 512, 518 await the job). A reprocess can take long enough that the proxy or browser times out, though the job goes on.
   - A second call answers 409.
   - The admin operations' descriptions must say all of this in their first line.
   - A future change to "start and return 202" belongs with `onchain-listener`'s job work, not here.
5. **No CORS on admin.** A malicious page cannot drive admin calls from an operator's browser, because the `Authorization` header needs a preflight, which is refused. The browser holds no cookie or credential to replay either.
6. **Transport.** HTTPS only (the proxy ends TLS). Rotate the token by changing `ADMIN_TOKEN` and restarting.
7. **Not recommended now:** hiding admin from the reference, IP allow-listing, or a separate admin port. None was asked for, and the bearer secret is the design's whole model (§10.3).

## Overlap to raise with the PM

- **CORS and the offchain POST routes.** `offchain-onboarding`'s submit and check routes are public POSTs with a JSON body. A JSON body triggers a preflight.
- If browser dapps should submit directly, those routes need CORS too: `POST` in the allow-methods, and `Content-Type` in the allow-headers.
- The human's answer scoped CORS to GET. I keep it to GET and flag the question to `offchain-onboarding`. The CORS delegator makes widening it a one-line change.

## Corrections after the round-2 adversarial review (`notes/review-round-2.md`)

These supersede the sections above where they disagree.

**Rate limiting.**
- Open CORS adds no load. CORS gates *reading* a response, not sending a request, so the "CORS drives load" argument is withdrawn.
- The read-tier limiter is out of the epic (YAGNI), and so is the failed-admin tier.

**`@fastify/cors` v11.**
- With a `delegator`, top-level `origin`, `methods` and `maxAge` are ignored. The delegator returns the whole option set itself.
- Delegator mode always adds `Vary: Origin`.
- The plugin's global `OPTIONS *` route answers every path. Admin preflights stay 404 only because the delegator returns `origin:false`.
- Leave `strictPreflight` off: it answers a bare OPTIONS with a text/plain 400.

**For `offchain-onboarding`'s limiter.**
- `@fastify/rate-limit` has no "failed only" mode. Its 429 is thrown and today's error handler maps it to `bad_request`, so it needs a 429 branch.
- `Retry-After` needs `Access-Control-Expose-Headers` before a browser can read it.
- `TRUST_PROXY=true` trusts every hop. Whether the proxy overwrites a forged X-Forwarded-For is unverified.
- Env-tunable numbers need a spec to name the variables (CODING_STANDARDS).

**Later in round 2 (PM decision):** the shared rate-limit and trusted-proxy setup is back in this epic as sub-issue 3. See `report.md` §3.5 and `notes/rate-limit-and-proxy.md`. That supersedes "read-tier limiter is out of the epic" above.
