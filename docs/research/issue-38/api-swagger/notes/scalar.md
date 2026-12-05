# Scalar (`@scalar/fastify-api-reference`) research

Researched 2026-12-04. Nothing installed. The tarball was downloaded to a scratch dir, extracted and grepped only (never executed).
Source tags: [npm] = `npm view` / registry.npmjs.org; [repo] = github.com/scalar/scalar via `gh api`; [docs] = scalar.com; [tgz] = grep of the published 1.87.0 tarball.

## 1. Vetting

- Fastify integration is published as `@scalar/fastify-api-reference`. Install command: `npm install @scalar/fastify-api-reference`.
  - Source: https://scalar.com/products/api-references/integrations/fastify [docs]
  - The repo README links to those docs: https://github.com/scalar/scalar/blob/main/integrations/fastify/README.md [repo]
- Registry facts, via `npm view @scalar/fastify-api-reference --json` [npm]:
  - Latest is 1.87.0, published 2026-12-04T13:08Z. License MIT. `engines.node >=22`, which is fine for Node 24.
  - `repository` is `git+https://github.com/scalar/scalar.git`, `directory: integrations/fastify`. This matches the repo path https://github.com/scalar/scalar/tree/main/integrations/fastify, and the repo `package.json` name, license and version agree [repo].
  - `_npmUser` is "GitHub Actions <npm-oidc-no-reply@github.com>" (trusted publishing).
  - Maintainers: cameronrohani, marclave, scalar_geoff, hwkr, hanspagel, amritk, scalar-machine (@scalar.com addresses, one personal).
  - Runtime dependencies: `yaml ^2.9.1`, `fastify-plugin ^6.0.1`, `github-slugger 2.0.0`, `@scalar/json-magic 0.24.2`, `@scalar/client-side-rendering 0.4.29`. No `peerDependencies` field.
  - `@scalar/client-side-rendering` is MIT, repo `scalar/scalar`, directory `packages/client-side-rendering` [npm].
  - Tarball has 6 files, 4.9 MB unpacked, and `dist/index.js` contains the whole UI bundle inlined (the repo's `getJavaScriptFile.ts` says the Vite build inlines `@scalar/api-reference`'s standalone build) [tgz, repo]. That is why there is no `@scalar/api-reference` dependency.
- Provenance: `dist.attestations.provenance.predicateType = https://slsa.dev/provenance/v1` is present on 1.87.0, and the registry also serves a publish attestation [npm]. Full `npm audit signatures` verification is NOT done. **Implementer step: after the install, run `npm audit signatures`.**
- Cadence is very frequent and near-daily. 622 versions in total. Last 8 months: 5 to 12 publishes per month. Recent: 1.84.0 (11-25), 1.85.0 (11-26), 1.86.0 (11-30), 1.86.1 (12-01), 1.86.2 (12-03), 1.87.0 (12-04) [npm]. Repo releases are dated daily [repo].
  - Most releases are version bumps with "No changes in this release" [repo CHANGELOG].
  - Pin an exact version (no caret). The 1.x minor counter moves weekly, and the config schema grows constantly.
  - A min-release-age / cooldown policy would apply directly here: 1.87.0 was only hours old at research time.

## 2. Licence

- The package is MIT [npm]. The repo is MIT, SPDX `MIT` per the GitHub API, 16.5k stars [repo]. The root LICENSE is "MIT License, Copyright (c) 2023-present Scalar" [repo].
- `@scalar/api-reference`, the bundled UI, is MIT per `npm view @scalar/api-reference license` [npm].
- Scalar's repo-level statement: "The source code in this repository is licensed under MIT" [repo README].

## 3. Asset serving and third-party calls

- Same-origin by default.
  - The plugin reads the standalone bundle into memory and serves it at `${routePrefix}/js/scalar.js`. It passes `cdn: cdn ?? 'js/scalar.js'` into `renderApiReference` [repo `fastifyApiReference.ts`].
  - The docs say: "serves the Scalar bundle from your own origin ... script-src 'self' already covers it" [docs fastify].
  - A `cdn` option exists (it is destructured out of the config). Its default is the local relative path, not jsdelivr. In `@scalar/client-side-rendering`, `DEFAULT_CDN` and `DEFAULT_ESM_CDN` are jsdelivr, but the plugin always supplies its own `cdn`, so they are not used [repo `html-rendering.ts`].
  - Because `cdn` is defined, the single-file UMD build is used. There are no lazy ESM chunks (these would go to jsdelivr by default). [repo `html-rendering.ts`: `useUmd = ... cdn !== undefined`]
- Fonts: the system font stack is used and no web fonts are loaded. `withDefaultFonts` is deprecated and a no-op [docs configuration]. A grep of the tarball found no `fonts.googleapis`, `fonts.gstatic` or `fonts.scalar` URLs [tgz].
- Telemetry: "the open-source version of Scalar does not track anything at all"; an optional analytics plugin loads only on Scalar's own platform. `telemetry: false` opts out if that plugin is ever loaded [docs configuration].
- `proxyUrl` is opt-in in the docs ("You can use our hosted proxy: proxy.scalar.com") [docs configuration].
  - The bundle does contain `proxyUrl: default 'https://proxy.scalar.com'` in an "external service URLs" schema (`externalUrls`) [tgz, repo `packages/schemas/.../base-configuration.ts`]. The configuration page does not document `externalUrls`.
  - Another code path returns proxy.scalar.com only when the layout equals `'web'`, the hosted client app. In the reference it is `modern` or `classic`, so that path should return null [tgz, UNVERIFIED end to end].
  - **Implementer step: load /docs with the network panel open, send a try-it request, and confirm zero requests leave the origin.** Consider setting `proxyUrl` explicitly to a same-origin value or leaving it unset, and assert the result.
- Other external hosts embedded in the bundle [tgz]: `dashboard.scalar.com`, `registry.scalar.com`, `api.scalar.com`, `client.scalar.com`, `apidocumentation.com`, `scalar.cal.com`. These look like link targets and "Open in client" or editor buttons, and I did not confirm whether any fire without a click.
  - "Open API Client" links: hide with `hideClientButton: true` and `hideTestRequestButton` as needed. Do not set these if try-it is required.
  - **Agent chat** (calls Scalar's service; uploads the OpenAPI doc on first message): "Enabled by default on http://localhost ... Won't appear in production unless a key is provided". Turn it off with `agent: { disabled: true }` [docs configuration].
  - `showDeveloperTools: 'localhost'` is the default. On localhost it may show an "API Hosting beta" popup. Set `showDeveloperTools: 'never'` [docs configuration].
  - `mcp` is off unless configured [docs configuration].
- Pitfall: the plugin's re-exposed spec (`${routePrefix}/openapi.json|yaml`) is sent with `Access-Control-Allow-Origin: *` and `Allow-Methods: *`. The plugin cannot disable this; the only controls are `openApiDocumentEndpoints` (paths) and `hooks`. [repo `fastifyApiReference.ts`, docs]

## 4. Fastify 5 compatibility

- Docs: "The plugin works with both Fastify v4 and v5. It ships as an ES module" and should be registered with a dynamic `import()` or a top-level import in ESM [docs fastify].
- The plugin metadata declares `fastify: '4.x || 5.x || 6.x'`, so Fastify checks it at registration [repo]. Dev dependency is `fastify ^5.12.8` [repo `package.json`].
- No npm `peerDependencies`. `engines.node >=22`.

## 5. Spec source, hidden routes, prefix

- Spec precedence: `configuration.content`, then `configuration.url`, then `@fastify/swagger` if registered and its decorator is available (`fastify.hasPlugin('@fastify/swagger') && typeof fastify.swagger === 'function'`, calling `fastify.swagger()`) [repo; docs state the same].
  - The `/// <reference types="@fastify/swagger" />` import means no `url` is needed. Register it AFTER `@fastify/swagger` (the check is `hasPlugin`). If `decorator` is customised in @fastify/swagger, auto-detection fails and `content` is needed.
- Every route the plugin registers uses `schema: { hide: true }`: the page, `js/scalar.js`, `openapi.json|yaml`, and the trailing-slash redirect. They will not appear in `/openapi.json` [repo].
- Default `routePrefix` is `/reference`; set `/docs` explicitly. Under a prefix of `/docs` the plugin also serves `/docs/openapi.json` and `/docs/openapi.yaml`, a duplicate of the app's own `/openapi.json`. It does not conflict with the app's `/openapi.json`, but it is a second public spec copy. The UI loads the relative `./openapi.json`, so the download button points at the plugin copy [repo].
  - Without `ignoreTrailingSlash`, `/docs` 301-redirects to `/docs/`.
  - **Only `configuration.url` skips the re-exposure.** With `url: '/openapi.json'` the plugin does not add its routes, and the download button uses that URL.
- `hooks.onRequest` / `hooks.preHandler` apply to all plugin routes if the docs need gating [docs fastify].

## 6. Auth handling

- The UI builds the auth panel from `components.securitySchemes` in the doc. Config `authentication` supports `preferredSecurityScheme`, `securitySchemes.<name>` prefill (`httpBearer: { token }`), `createAnySecurityScheme` (default `false`), and `allowedSecuritySchemes` [docs configuration].
- Persistence: `persistAuth` is documented as "Whether to persist authentication credentials in local storage", **default `false`** [docs configuration; schema default `!1` in the bundle, tgz]. Leave it unset or `false`. Docs warn about localStorage risks.
- No prefill by default. Prefill only happens if `authentication.securitySchemes.*` is set. Do not set it, and do not set `preferredSecurityScheme` unless you want that scheme preselected (it is not a token).
- Other localStorage keys the bundle uses [tgz]: `colorMode`, `scalar-reference-selected-client-v2` (turn off with `persistSelectedClient: false`), plus `scalar-reference-auth*` / `scalar-client*` keys. These store non-secret UI state.
- A global `x-scalar-ignore: true` on a security scheme hides it from the selector [docs openapi].
- For Bearer admin routes, use a `http`/`bearer` securityScheme and attach it only to `/admin/*` operations.

## 7. Documentation features, free versus paid

**Free / open source / self-hosted (MIT; the Fastify plugin and `@scalar/api-reference`)** [docs, repo]:
- Markdown (GitHub-flavoured) in `info.description`, tag descriptions, operations, parameters and more. Alerts (`> [!tip]`, `note`, `tip`, `important`, `warning`, `caution`, `success`) are supported. Mermaid needs an optional plugin [docs markdown].
- Extensions documented at https://scalar.com/products/api-references/openapi/index.md [docs]:
  - `x-tagGroups` is supported (kept for OpenAPI before 3.2; native nested `parent` tags for 3.2).
  - `x-displayName` is supported.
  - `x-scalar-ignore` (alias `x-internal`) hides operations, webhooks or security schemes.
  - Also `x-badges`, `x-order`, `x-codeSamples`, `x-scalar-environments`, `x-scalar-stability`, `x-enum-descriptions` and others.
- Multiple documents via `sources: [{title, slug, url|content}]` and an array of configurations [docs configuration].
- Other free options: `layout: 'modern'|'classic'`, themes, `customCss`.
- Whether `#` headings inside `info.description` become sidebar sections is UNVERIFIED. I found no primary-source statement; verify visually in the running reference.
- No custom guide pages or "pages" concept in the plugin config. Free guides are done only through description Markdown, multiple sources, or tag descriptions.

**Hosted / paid: "Scalar Docs"** is a separate product [docs https://scalar.com/products/docs/getting-started and https://scalar.com/pricing]:
- Markdown/MDX guides, `scalar.config.json` navigation (`type: "page"` routes), publish via `npx @scalar/cli project publish`. The pricing page says "After the trial, publishing a Docs site needs a paid plan".
- Pricing page, read 2026-12-04: Free $0 (hosted OpenAPI docs, up to 3 APIs), Pro $150/mo (Git Sync, Markdown, MDX, custom domains), Business $600/mo, Enterprise custom. The plan feature lists say Markdown and MDX / Git Sync come with Pro and above.
- The docs page itself points to the free option: "Just need an API reference? Use the API Reference. It is open source, free" [docs].
- The `scalar.config.json` / Docs product is NOT what the Fastify plugin renders, and cannot be self-hosted via this plugin.

## 8. Other configuration (all [docs configuration] unless noted)

- `documentDownloadType: 'none'` hides the download button (also `'json'|'yaml'|'both'|'direct'`; default `'both'`). `hideDownloadButton` is deprecated (console warning in the bundle).
- `hideClientButton` (default `false`). Also `hideTestRequestButton: true` (also hides the auth panel). `hideSearch`, `hideModels`, `hideDarkModeToggle`.
- `servers: [{url, description}]` overrides the document's `servers`. `baseServerURL` resolves relative server URLs. Use `servers: [{ url: '/' }]` or a relative URL to keep try-it same-origin (UNVERIFIED how a relative `/` is rendered; test).
- Dark mode: `darkMode` (default `false`), `forceDarkModeState: 'dark'|'light'`.
- Title: `metaData: {title, description, ogImage, ...}`. The plugin option `configuration.pageTitle` sets `<title>` [repo `html-rendering.ts`].
- Client lists: `hiddenClients` (array, `true` or an object), `httpClients`, `featuredClients`, `defaultHttpClient`.
- Other: `persistSelectedClient: false`, `showDeveloperTools: 'never'`, `agent: { disabled: true }`, `telemetry: false`, `theme`, `layout`, `operationsSorter`, `tagsSorter`.
- CSP [docs fastify, repo `html-rendering.ts`]:
  - The page is HTML with an inline bootstrap `<script>` (config JSON) and an inline `<style>`, plus the external `script src="js/scalar.js"`.
  - With no nonce, `script-src` needs `'unsafe-inline'`.
  - To avoid that, pass `configuration: { nonce }`. This applies the nonce to the inline `<script>` and `<style>` and adds a `<meta property="csp-nonce">` tag.
  - The docs' sample CSP is `script-src 'self' 'nonce-…'; style-src 'self' 'unsafe-inline'`. No `unsafe-eval` is needed.
  - **The nonce is fixed at registration and sent on every response. Per-request nonces are not supported** (docs say so), which weakens nonce security. Alternative: compute a SHA-256 hash of the inline script. The config is serialised into it, so the hash is stable until the config changes.
  - `style-src` still needs `'unsafe-inline'` (inline `style=` attributes).
  - `connect-src 'self'` suffices for same-origin try-it; `img-src` / `font-src` may need `data:` (UNVERIFIED).
  - Function-valued config entries (such as `onBeforeRequest`) are serialised into the inline script via `toString()`.

## Open items for the implementer

1. Run `npm audit signatures` after installing, and pin an exact version (no caret).
2. Network-panel check for third-party requests: `/docs` load and a try-it send, with `agent: { disabled: true }`, `showDeveloperTools: 'never'`, `persistAuth` unset, and `persistSelectedClient: false`.
3. Visually confirm whether headings in `info.description` appear as sidebar items.
4. Decide on a CSP approach for the inline bootstrap: static nonce, hash, or `'unsafe-inline'` scoped to `/docs` only.
5. Decide on duplicate spec exposure: `/docs/openapi.json` (CORS `*`) plus the app's `/openapi.json`, or `configuration.url: '/openapi.json'` to avoid the duplicate.
