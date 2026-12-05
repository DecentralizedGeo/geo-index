# Rate limiting and proxy trust (issue 38)

Researched 2026-12-04. Nothing installed, no package code run. Sources: npm registry metadata, GitHub raw files at pinned tags, official docs.

## 1. Vetting `@fastify/rate-limit`

Trust chain: README publishes `npm i @fastify/rate-limit` (https://github.com/fastify/fastify-rate-limit#install, raw: https://raw.githubusercontent.com/fastify/fastify-rate-limit/v11.3.0/README.md). npm metadata (`npm view @fastify/rate-limit --json`, https://registry.npmjs.org/@fastify/rate-limit) matches that repo.

| Item | Value |
|---|---|
| latest / dist-tag | 11.3.0, published 2026-11-20T18:38:25Z |
| license | MIT |
| repository | git+https://github.com/fastify/fastify-rate-limit.git |
| maintainers | matteo.collina, eomm |
| publisher | "GitHub Actions <npm-oidc-no-reply@github.com>" (trusted publishing/OIDC) |
| provenance | `dist.attestations.provenance` present, predicateType https://slsa.dev/provenance/v1; attestation bundle at https://registry.npmjs.org/-/npm/v1/attestations/@fastify%2frate-limit@11.3.0 (not cryptographically verified here: UNVERIFIED beyond presence; `npm audit signatures` not run since it needs an install) |
| runtime deps | `@lukeed/ms ^2.0.2`, `ip-address ^10.2.0`, `toad-cache ^3.7.0`, `fastify-plugin ^6.0.0` |
| Fastify support | plugin declares `fastify: '5.x'` (index.js at tag v11.3.0); README table: plugin `>=10.x` pairs with Fastify `^5.x` (README Compatibility). The table has no explicit 11.x row. |

Notes:
- `ip-address` (used for IPv6 masking) has a single npm maintainer (beaugunderson), latest 10.7.7, MIT (`npm view ip-address`). New transitive dependency, worth a glance when vetting.
- Fastify itself: latest 5.12.8 (`npm view fastify`).
- Security: pin `>=11.3.0`.
  - GHSA-grpc-p53c-r64v (high): IPv6 address rotation bypass, affects `< 11.2.0` (https://github.com/fastify/fastify-rate-limit/security/advisories/GHSA-grpc-p53c-r64v). Fixed by the `/64` normalisation described in section 3.
  - GHSA-24mh-2vvh-5r45 (medium): `{ increment: false }` peek-then-consume race, affects `>= 11.1.0, < 11.3.0` (https://github.com/fastify/fastify-rate-limit/security/advisories/GHSA-24mh-2vvh-5r45). Only matters if `createRateLimit` is used with `increment:false`.

## 2. Options (v11.3.0)

Sources: README https://raw.githubusercontent.com/fastify/fastify-rate-limit/v11.3.0/README.md and index.js https://raw.githubusercontent.com/fastify/fastify-rate-limit/v11.3.0/index.js.

- `global`: default `true`. `global:false` limits only routes that carry `config.rateLimit`. Defaults: `max` 1000, `timeWindow` 60000 ms.
- Per-route shape: `{ config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }`. Route values are merged over plugin options (`mergeParams`). `timeWindow` accepts ms number, `ms`-format string, or async function. `max` accepts number or async `(request, key)` function.
- Exempt a route: `config: { rateLimit: false }`. Any other non-object value throws `Unknown value for route rate-limit configuration`. `rateLimit` of null/undefined falls back to the global config when `global:true`.
- Hook wiring: an `onRoute` hook pushes ONE handler into the route's `hook` array (default `'onRequest'`; `hook: 'preHandler'` available). A route with its own `config.rateLimit` object gets that config INSTEAD of the global one, not in addition (index.js `onRoute` if/else-if).
  - Order: the handler is appended to the route-level hook array. Fastify runs instance-level hooks before route-level ones. UNVERIFIED: I did not find the exact sentence in Hooks.md (https://github.com/fastify/fastify/blob/v5.12.8/docs/Reference/Hooks.md#route-level-hooks). Test it if order versus cors matters.
  - Only routes registered AFTER the plugin, inside its encapsulation scope, are affected (it is `fastify-plugin` wrapped).
- Stacking two windows on one route (60/min and 10/hour) does NOT work by declaring two plugin handlers. All handlers made from one plugin registration share the `rateLimitRan` symbol and the second returns early (`if (req[rateLimitRan]) return`, index.js `rateLimitRequestHandler`). `fastify.createRateLimit(opts)` (applyRateLimit) does not check that flag, so calling two limiters manually, each with its own options, works. Each options object gets its own child `LocalStore`. Inference from source, not tested.
- Not-found: per-route hooks are not added to the 404 route. README "Preventing guessing of URLS through 404s" says to use `fastify.setNotFoundHandler({ preHandler: fastify.rateLimit() }, handler)`, and `fastify.rateLimit({max, timeWindow})` accepts per-use overrides. Fastify allows `preValidation`/`preHandler` on the 404 handler (https://github.com/fastify/fastify/blob/v5.12.8/docs/Reference/Server.md#setnotfoundhandler).
- `keyGenerator`: default `(request) => normalizeIP(request.ip, ipv6Subnet)`, sync or async. Overriding it removes the built-in IPv6 masking unless you call exported `normalizeIP`.
- `allowList`: array/Set of keys (compared to the `keyGenerator` output) or sync/async function. Route-level `allowList` overrides per route.
- `ban`: after N 429s, return 403 (`ban:0` makes the first overage 403). `context.ban` is true in `errorResponseBuilder`.
- `skipOnError`: ignores store errors (for example Redis down). Default false, so a store error throws.
- `createRateLimit` (manual use): documented in README "Manual Rate Limit". I did not determine the version that added it, UNVERIFIED. `increment`/`refund` call options arrived in 11.1.0 and 11.3.0 respectively, per the advisory text.
- Store: default in-memory `LocalStore` backed by `toad-cache` `LruMap`, size `cache` default 5000 keys (store/LocalStore.js, README). Per-process: fine for a single instance, resets on restart, not shared across replicas (README says use `redis` for multiple servers). Each route with `config.rateLimit` gets its own store (`child()` returns a new `LocalStore`). Once 5000 distinct keys are live the LRU evicts the oldest, which silently resets those clients' counters.
- Headers: normal responses get `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset` (seconds). On 429 also `retry-after` (seconds). `enableDraftSpec:true` renames them to `ratelimit-limit`, `ratelimit-remaining`, `ratelimit-reset`, with `retry-after` unchanged. `addHeaders`/`addHeadersOnExceeding` toggle individual ones.
- 429 mechanics (index.js `rateLimitRequestHandler`): headers are set with `res.header(...)`, then it THROWS `params.errorResponseBuilder(req, ctx)`. The default builder returns an `Error` with `message` "Rate limit exceeded, retry in <after>" and `statusCode = 429` (403 when banned). A custom `errorResponseBuilder` may return a plain object; whatever it returns is thrown, so the object needs a `statusCode` for Fastify to use it. UNVERIFIED: I did not run it, but the README documents `statusCode:429` in the builder example.
  - A custom `setErrorHandler` therefore receives the 429 as an ordinary error. The app's handler (statusCode<500 mapped to `{code:'bad_request', message}`) would turn it into whatever status it sets plus `code:'bad_request'`. README's own example sets `reply.code(429)` explicitly in the handler (https://github.com/fastify/fastify-rate-limit#usage). Recommend special-casing `statusCode === 429` (and 403 if `ban` is used) in the handler. Headers already set on the reply are expected to survive. UNVERIFIED by test.

## 3. IPv6 /64

Built in since 11.2.0 (security release; advisory GHSA-grpc-p53c-r64v above). From index.js `normalizeIP`:
- non-IPv6: lowercased as-is.
- IPv4-mapped IPv6 (`::ffff:1.2.3.4`): collapsed to the IPv4 form via `Address6.isMapped4()`/`to4()`.
- other IPv6: masked to `ipv6Subnet` (default 64, valid 0..128, invalid values fall back to 64) with `Address6(ip/subnet).startAddress().correctForm()`.
- README: `ipv6Subnet` option and exported `normalizeIP(ip, ipv6Subnet)` helper. So no custom `keyGenerator` is needed. Do not pass one unless you call `normalizeIP(request.ip, 64)` inside it.
- Caveat: an IPv4-mapped address with no `/64` handling (for example `::ffff:...` arriving because the socket is dual-stack) is handled; NAT64 (64:ff9b::/96) addresses are just masked to /64 like any IPv6, UNVERIFIED but follows from the code.

## 4. Fastify `trustProxy`

Sources: Fastify v5.12.8 Server reference https://github.com/fastify/fastify/blob/v5.12.8/docs/Reference/Server.md#trustproxy, source https://raw.githubusercontent.com/fastify/fastify/v5.12.8/lib/request.js, `@fastify/proxy-addr` README https://github.com/fastify/proxy-addr#readme (v5.1.3).

- `true`: trusts every hop (`getTrustProxyFn` returns `() => true`). `request.ip` = last element of `proxyAddr.all(req, trustFn)`. proxy-addr lists addresses closest to furthest (index 0 = socket address) and stops at the first untrusted one, so with trust-all it is the left-most `X-Forwarded-For` entry. That entry is attacker-controlled whenever the proxy appends rather than overwrites.
- number (hop count): in Fastify 5.12.8 docs and code it is DISABLED and fails closed (`typeof tp === 'number'` returns `() => false`), so `request.ip` would be the proxy's socket IP and every client shares one bucket. Do not use it. (Related change landed in 2026-03/04: PRs https://github.com/fastify/fastify/pull/6613, https://github.com/fastify/fastify/pull/6615; exact release not pinned, UNVERIFIED.)
- string / array: IP or CIDR list, comma separated allowed; only those addresses are trusted. Function `(address, hop)` also accepted.
- Right setting for exactly one proxy: trust the proxy's address or its network, for example `trustProxy: '10.0.0.0/8'` or the Docker network subnet (the docker bridge CIDR, e.g. 172.16.0.0/12), so `request.ip` becomes the closest untrusted address, which is the client IP Traefik recorded as the last `X-Forwarded-For` entry. This is robust to a client-supplied `X-Forwarded-For` even if the proxy were to append. The exact subnet in Coolify is UNVERIFIED (depends on the Docker network the app and `coolify-proxy` share).
- Docs warning: ip/ips/host/protocol are untrusted unless the proxy chain is explicitly trusted (Server.md note, quoted section above).
- With `true` plus Traefik defaults the risk is small in practice only because Traefik strips client-sent `X-Forwarded-*` (section 5). It becomes spoofable if the app port is reachable directly or Traefik gets `insecure`/`trustedIPs` set or sits behind another proxy such as Cloudflare.

## 5. Traefik and Coolify

Traefik v3 (checked at tags v3.6 and v3.8, latest release v3.8.0):
- Docs https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/ (source: https://github.com/traefik/traefik/blob/v3.6/docs/content/reference/install-configuration/entrypoints.md): `forwardedHeaders.insecure` default false ("always trust the forwarded headers", recommended for tests only); `forwardedHeaders.trustedIPs` sets the IPs/CIDRs from which `X-Forwarded-*` is trusted.
- Source https://github.com/traefik/traefik/blob/v3.8/pkg/middlewares/forwardedheaders/forwarded_header.go `ServeHTTP`: if not insecure and the peer address is not in `trustedIPs`, `DeleteXForwardedHeaders` removes all managed X-headers (X-Forwarded-For/Host/Proto/Port/Server/Uri/Method/Prefix, X-Forwarded-Tls-Client-Cert*, X-Real-Ip, including underscore variants). It then sets missing `X-Forwarded-Proto`, `-Port`, `-Host` and `X-Real-Ip` from the connection, and `X-Forwarded-Server`.
- Forwarding to the backend: https://github.com/traefik/traefik/blob/v3.8/pkg/proxy/httputil/proxy.go `rewriteRequestBuilder` appends the socket peer IP to any prior `X-Forwarded-For`. After the strip step the header is therefore just the real client IP for an untrusted internet client. Result: strip, then set; not append to client input. If `insecure` or a matching trusted IP is set, client-supplied XFF is kept and the client IP is appended, making the left-most entry spoofable.
- Traefik v2 (checked v2.11): `ServeHTTP` has the same `if !x.insecure && !x.isTrustedIP(r.RemoteAddr) { DeleteXForwardedHeaders }` logic (https://github.com/traefik/traefik/blob/v2.11/pkg/middlewares/forwardedheaders/forwarded_header.go). UNVERIFIED for v2: that the v2 transport appends XFF the same way (standard `httputil.ReverseProxy` behaviour, not read).

Coolify v4 (latest release v4.7.10):
- Default proxy is Traefik (enum `ProxyTypes` also lists NGINX, CADDY): https://github.com/coollabsio/coolify/blob/v4.7.10/app/Enums/ProxyTypes.php.
- Generated config, `bootstrap/helpers/proxy.php` (https://github.com/coollabsio/coolify/blob/v4.7.10/bootstrap/helpers/proxy.php): image `traefik:v3.8`; entrypoints `http` (:80) and `https` (:443) with `http.encodequerysemicolons=true`, http2 `maxConcurrentStreams=250`, `https.http3`; file provider; Let's Encrypt HTTP challenge. No `forwardedHeaders.*` flag appears anywhere in the file, so Traefik defaults apply: insecure=false, trustedIPs empty, client-sent X-Forwarded-* are stripped. The only `insecure` flag is `--api.insecure=true`, added only when `isDev()` (Coolify's own dev mode, the dashboard API, unrelated to forwarded headers).
- Users can edit the proxy config in the Coolify UI, so a given server may differ: UNVERIFIED for the user's instance. Also if Cloudflare or another CDN sits in front of Traefik, Traefik strips Cloudflare's `X-Forwarded-For` and sees only the CDN IP. Coolify's code comment even mentions "leftmost X-Forwarded-For entry" for non-Cloudflare reverse proxies and keeps `Cf-Connecting-Ip` in the access log (same file, lines 24-31). Then every client shares one bucket unless `trustedIPs` is set to the CDN ranges.
- GitHub code search was unavailable (404), so the check is by reading the one file that generates the compose command plus the file tree; other helpers that might add flags were not exhaustively read.

## 6. Recommendation for the plan

- `@fastify/rate-limit@^11.3.0`; default keying handles IPv6 /64 and IPv4-mapped.
- `trustProxy`: prefer a CIDR/address of the Coolify/Docker network over `true`; never a bare number in Fastify 5.12.x.
- Add a `statusCode === 429` branch to the custom error handler so the code and body stay correct, and keep CORS headers on 429 (verify with a test).
- 404s need `setNotFoundHandler({ preHandler: app.rateLimit() })` if wanted.
- Two windows per POST route (60/min plus 10/hour) require two `createRateLimit` calls, not two plugin hooks.
- In-memory store is fine for one instance; the cache holds 5000 keys per store.
