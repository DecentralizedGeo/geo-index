# OGC API Features + OpenAPI docs: primary-source notes

Fetched 2026-12-04. Facts below were read from the cited pages through a summarising fetch tool, so exact wording should be re-checked against the source before quoting. Items marked UNVERIFIED were not confirmed from a primary source.

## 1. OGC API Features Part 1 Core (17-069r4)

Source: https://docs.ogc.org/is/17-069r4/17-069r4.html

### Landing page and API definition

| ID | Level | Content |
|---|---|---|
| /req/core/root-op | SHALL | GET at `/` |
| /req/core/root-success | SHALL | 200 includes links to the API definition (rel `service-desc` or `service-doc`), `/conformance` (rel `conformance`), `/collections` (rel `data`) |
| /req/core/root-links | SHOULD (Rec 1) | `self` link plus an `alternate` link per other supported media type |
| /req/core/api-definition-op | SHALL | API definition URIs linked from the landing page support GET |
| /req/core/api-definition-success | SHALL | GET with `Accept` matching the link `type` returns a consistent document |
| /rec/core/api-definition-oas | SHOULD | OpenAPI 3.0 definitions conform to the OAS30 requirements class |
| /per/core/api-definition-uri | MAY | Definition may be hosted under the API base path, e.g. `/api` |

- `/api` is a permission/convention only, not required. Any URI works if the landing page links it.
- Core says `service-desc` OR `service-doc`. The oas30 class is stricter (below).

### oas30 class (Clause 9)

Conformance class: `http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30`. Requirements class: `.../1.0/req/oas30`.

- /req/oas30/oas-definition-1: landing page links the API definition using `service-desc` (OpenAPI JSON, version 3.0) and `service-doc` (HTML). Our media type `application/vnd.oai.openapi+json;version=3.0` matches the intent. Per the summary, oas30 asks for both `service-desc` and `service-doc`. UNVERIFIED whether the text says SHALL for both links; re-read Clause 9 verbatim before deciding the service-doc link is mandatory.
- /req/oas30/oas-definition-2: the JSON definition conforms to OpenAPI 3.0.
- /req/oas30/oas-impl: the server implements every capability in its OpenAPI definition.
- /req/oas30/completeness (A, B): each operation documents all status codes and response objects the server uses, including error cases.
- /req/oas30/exceptions-codes: definition covers all applicable error status codes.
- /req/oas30/security: access-control security schemes are documented in the definition. This is relevant if bearer auth is used.
- /rec/oas30/f-key-properties: feature response schemas should include key properties of the collection's features.

### HTML

- Separate conformance class `.../1.0/conf/html`. Requirements: /req/html/definition (every 200 response of every operation supports `text/html`), /req/html/content (HTML5 documents with schema info and all links). /rec/html/schema-org is a recommendation.
- Not required by Core, geojson or oas30. Swagger UI is not an HTML encoding in this sense.

### GeoJSON class

`.../1.0/conf/geojson`. /req/geojson/definition: `application/geo+json` for feature content, `application/json` for other resources.

### Collection metadata

There are no `rc-md-*` IDs; the document uses `fc-md-*` and `sfc-md-*`.

- /req/core/fc-md-op, fc-md-success (follows collections.yaml), fc-md-links (`self` and `alternate`; all links need `rel` and `type`), fc-md-items.
- /req/core/fc-md-items-links: each collection has an `items` link per supported encoding, with `rel` and `type`.
- /req/core/fc-md-extent: if present, `extent` must cover all spatial and temporal geometries (null end = half-bounded). Extent itself is optional in collections.yaml. UNVERIFIED: the summary did not state whether `extent` is mandatory.
- `itemType`: optional, defaults to `feature`; recommended to state explicitly.
- `crs`: collection property reserved for future use, not used by Core. Required `id` is the only mandated property. UNVERIFIED for title/description requiredness.
- /req/core/sfc-md-success: `/collections/{id}` must match the `/collections` entry for id, title, description, extent, itemType and include all its links.
- /rec/core/fc-md-license and fc-md-descriptions are recommendations.
- /req/core/crs84: default geometry CRS is CRS84 (CRS84h with height).

### Features response (7.15)

- /req/core/fc-response: 200, only selected features.
- /req/core/fc-links: `self` plus `alternate` per other media type. /req/core/fc-rel-type: all links have `rel` and `type`.
- /req/core/fc-timeStamp: IF included, the time the response was generated.
- /req/core/fc-numberMatched: IF included, equals the number of matching features. May be omitted when costly.
- /req/core/fc-numberReturned: IF included, equals the number of features in the response. Same omission allowance.
- All three members are optional (conditional wording).
- /rec/core/fc-next-1..3: SHOULD include `next` when more matching features exist; following it returns unseen features.
- /per/core/fc-prev: MAY include `prev`.
- /rec/core/fc-filters: SHOULD support filter parameters named after simple-valued feature properties.

### Queryables and sortables

Source: OGC API Features Part 3 Filtering, https://docs.ogc.org/is/19-079r2/19-079r2.html

- Queryables are defined by Part 3, not Part 1. Part 1 does not mention them (visible text).
- `/collections/{collectionId}/queryables`: /req/queryables-query-parameters/parameters and /req/features-filter/get-queryables-op (SHALL support the path for every collection); /req/features-filter/queryables-link (collection links to it).
- Requirements class `/req/queryables`: link rel `http://www.opengis.net/def/rel/ogc/1.0/queryables`; GET returns media type `application/schema+json`; body is a JSON Schema document (`$schema` draft 2020-12, `$id`, `type: object`, `properties`, `additionalProperties`). Spatial properties use a `format` such as `geometry-point`.
- Conformance URIs: `http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/queryables`, `.../conf/queryables-query-parameters`.
- Sortables: Part 3 (19-079r2) defines no sortables. UNVERIFIED where they are standardised (possibly a later Part 3 draft or the separate "Sorting" extension). Not checked.

## 2. Swagger UI options for Fastify 5

### @fastify/swagger-ui

Sources: https://github.com/fastify/fastify-swagger-ui, https://registry.npmjs.org/@fastify/swagger-ui/latest

- Current npm version 6.1.5, MIT. The `^5.x` line works with Fastify 5 and `@fastify/swagger` 9.x per the README compatibility table. UNVERIFIED which major pairs with 6.x; the README table I saw stopped at 5.x. Check the 6.x README or CHANGELOG before pinning. Runtime deps: `@fastify/static` ^10.1.0, `yaml`, `rfdc`, `fastify-plugin` ^6, `openapi-types`. No peerDependencies; fastify only in devDependencies.
- Assets are bundled in the package and served locally under `<routePrefix>/static/` through `@fastify/static`. No CDN. `baseDir` points to another asset directory; any file there is also served.
- `routePrefix` default `/documentation`. Other routes it adds: `<prefix>/json`, `<prefix>/yaml`, `<prefix>/`, `<prefix>/*`. Other options: `uiConfig`, `uiHooks`, `theme`, `staticCSP`, `transformSpecification`, `indexPrefix`.
- `hideUntagged` and `exposeRoute` are NOT swagger-ui options. `hideUntagged`, `hiddenTag` and `hide` are `@fastify/swagger` options. `exposeRoute` was an old v4-era option, not in the current README.
- The generated spec comes from `@fastify/swagger`. The UI routes are registered with `schema: { hide: true }` in my understanding of the implementation. UNVERIFIED: the README does not state whether the UI routes appear in the spec. Test by registering and inspecting `/openapi.json`.
- Try it out: Swagger UI supports it by default (`supportedSubmitMethods`, configurable via `uiConfig`). UNVERIFIED in the README fetched. It is a standard Swagger UI feature.
- Security track record (both from the repo's advisory page):
  - GHSA-62jr-84gf-wmg4 / CVE-2024-22207, Moderate (CVSS 5.3), published 2024-01-15: without `baseDir`, all files in the module directory were exposed. Affects >=2.0.0, fixed in 2.1.0. Workaround was setting `baseDir`.
  - GHSA-j7qm-jhpc-mj26, Low (CVSS 3.7), published 2026-11-20: `uiHooks` auth hooks do not cover the `<routePrefix>/static/` route. With `baseDir` set, files protected at `<prefix>/<file>` can be read unauthenticated at `<prefix>/static/<file>`. Affects >=2.1.0 <6.1.5, fixed in 6.1.5. Only matters when the docs are behind auth or `baseDir` is used.
  - Takeaway: use >=6.1.5, leave `baseDir` unset.

### Scalar (@scalar/fastify-api-reference)

Sources: https://registry.npmjs.org/@scalar/fastify-api-reference/latest, https://scalar.com/products/api-references/integrations/fastify

- Version 1.87.0, MIT. Supports Fastify 4 and 5, ESM only.
- Per the Scalar docs, the plugin serves its bundle from your own origin at `<routePrefix>/js/scalar.js` (works under `script-src 'self'`). Default `routePrefix` is `/reference`.
- It builds on `@fastify/swagger` to get the spec.
- Built-in API client: the page mentions `connect-src` may need extending for it. Treat as "test request" capability. Details not confirmed.
- Dependencies include `@scalar/json-magic` and `@scalar/client-side-rendering`, a heavier tree than swagger-ui.

### Redoc

Source: https://github.com/Redocly/redoc

- MIT. 3.x is the current line; 1.x is deprecated. No try-it-out in the open-source edition (the Try-it panel is listed under the paid hosted Redocly product).
- Standalone bundle can be loaded from `cdn.redoc.ly` or self-hosted from npm. There is no first-party Fastify plugin that I checked. Fastify integration would be a hand-written route serving static HTML plus the bundle. UNVERIFIED for a maintained Fastify plugin.
- Exact latest version not confirmed.

## 3. @fastify/swagger behaviour

Source: https://github.com/fastify/fastify-swagger (README), and `lib/spec/openapi/utils.js` on master.

- JSDoc comments: not read. Only route `schema` keys (`description`, `summary`, `tags`, `operationId`, `security`, `hide`, etc.) are used.
- `tags`: route `schema.tags`; top-level tag definitions in `openapi.tags`. `hideUntagged: true` drops routes with no tags. `hiddenTag` (default `X-HIDDEN`) hides routes carrying it.
- `operationId` and `summary`: set in route `schema`. `operationId` is referenced by `links` entries.
- `security`: route `schema.security` (e.g. `[{ apiKey: [] }]`). Definitions go under `openapi.components.securitySchemes`. A top-level `openapi.security` option exists. For bearer: `{ type: 'http', scheme: 'bearer' }` in securitySchemes (standard OAS; not shown verbatim in README summary).
- `hide: true` in route `schema` hides the route. The global `transform` can also set `hide = true`.
- `transform({ schema, url, route, swaggerObject })` returns `{ schema, url }`; synchronous and dynamic mode only. Per-route override via `config.swaggerTransform`.
- `transformObject({ swaggerObject })` is synchronous and returns the whole object before rendering. Use it to inject `info` or merge extra paths (e.g. `/` or conformance docs not covered by schemas).
- `exposeHeadRoutes`: register option, default `false`. Per-route it is `config.swagger.exposeHeadRoute: true` (singular).
- `openapi.openapi` defaults to `3.0.3`. `openapi.paths` documents routes Fastify does not register; the registered route wins on conflict.
- Querystring to parameters: `resolveCommonParams` calls `plainJsonObjectToOpenapi3`, which builds one `in: query` parameter per entry in `properties`. Inference from the code: `patternProperties` and `propertyNames` on a querystring schema do not produce parameters. `patternProperties` is converted to `additionalProperties` using only the first pattern's schema, with a TODO about broken refs (not tested). I did not run it; verify empirically if a dynamic-parameter route (e.g. arbitrary property filters) needs to be documented.
- Nullable: for OpenAPI 3.0.x the plugin converts. `type: ['string','null']` becomes `type: 'string', nullable: true`. `type: 'null'` alone becomes `type: 'object', nullable: true, enum: [null]`. Multiple non-null types become `anyOf`. A single non-null `anyOf`/`oneOf` member merges into the parent with `nullable: true`. For 3.1 it goes the other direction. So it does not emit raw type arrays in 3.0.3. Caveat: not tested against nested or `$ref` cases.
- Known open issues around nested schema handling exist (#966, #967 on `additionalProperties` examples), not about nullable.

## 4. Validation tooling for CI

- @apidevtools/swagger-parser 13.1.0, MIT. `SwaggerParser.validate()` validates against the OpenAPI 3.0 (and Swagger 2.0) JSON Schema. Needs Node >=22.19. 3.1 support not confirmed. Source: https://github.com/APIDevTools/swagger-parser, https://registry.npmjs.org/@apidevtools/swagger-parser/latest. Works in-process in a vitest/node test against `app.swagger()` or an injected `/openapi.json`.
- @redocly/cli 2.87.0, MIT, Node >=22.12 or >=20.19. `redocly lint <file>` uses the `recommended` ruleset by default. Source: https://redocly.com/docs/cli/commands/lint. The summary did not confirm URL input; lint a file produced by a script.
- Spectral: `@stoplight/spectral-cli` 6.17.1, Apache-2.0. `spectral lint file` with `extends: ["spectral:oas"]`; covers OAS 2, 3.0, 3.1. Docker image `stoplight/spectral` exists. Source: https://github.com/stoplightio/spectral.
- OGC CITE ETS for OGC API Features 1.0: https://github.com/opengeospatial/ets-ogcapi-features10 (docs: http://opengeospatial.github.io/ets-ogcapi-features10/).
  - Docker: `docker run -p 8081:8080 ogccite/ets-ogcapi-features10`, then the TEAM Engine web UI at `http://localhost:8081/teamengine/` (login `ogctest` / `ogctest`). That is a browser workflow. Localhost in the IUT URL will not work from inside the container; use the host IP.
  - Headless: the all-in-one JAR runs without a GUI: `java -jar ets-ogcapi-features10-<version>-aio.jar [-o outDir] [-h] [test-run-props.xml]`, where the properties XML has an `iut` entry holding the landing page URL. Results are testng-results.xml (plus optional HTML report). This is the CI-friendly route (needs a JRE and the AIO jar; I did not locate the jar release URL).
  - UNVERIFIED: a documented REST invocation of the Docker image (TEAM Engine exposes a REST API in general, but the how-to page did not document it). Which conformance classes this version covers (core/geojson/oas30/html) was not confirmed from the fetched pages.
  - Source for run steps: https://raw.githubusercontent.com/opengeospatial/ets-ogcapi-features10/master/src/site/asciidoc/how-to-run-the-tests.adoc

## Source index

- https://docs.ogc.org/is/17-069r4/17-069r4.html
- https://docs.ogc.org/is/19-079r2/19-079r2.html
- https://github.com/fastify/fastify-swagger and https://github.com/fastify/fastify-swagger-ui (plus its /security/advisories pages)
- https://registry.npmjs.org/@fastify/swagger-ui/latest, /@scalar/fastify-api-reference/latest, /@redocly/cli/latest, /@apidevtools/swagger-parser/latest, /@stoplight/spectral-cli/latest
- https://scalar.com/products/api-references/integrations/fastify
- https://github.com/Redocly/redoc
- https://github.com/opengeospatial/ets-ogcapi-features10
