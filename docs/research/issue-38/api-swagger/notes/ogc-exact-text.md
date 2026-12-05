# OGC API - Features Part 1: exact requirement text (1.0.0 vs 1.0.1 vs 1.1 draft)

Sources (all fetched 2026-12-04):
- 1.0.1 published: https://docs.ogc.org/is/17-069r4/17-069r4.html (Version 1.0.1, "Approved Corrigendum", submitted 2022-02-01). Text below taken from rendered HTML (requirement numbers are from that rendering).
- 1.0.0 published: https://docs.ogc.org/is/17-069r3/17-069r3.html (Version 1.0, approved 2019-09-09).
- Source repo tags: https://github.com/opengeospatial/ogcapi-features/tree/1.0.1 and /tree/1.0.0 (only `core/openapi/parameters/datetime.yaml` was read from tags).
- Repo `master` is the **1.1 draft** (landing page schema URL `.../part1/1.1/...`, OpenAPI 3.1 fragments). Cited only as contrast. Base: https://github.com/opengeospatial/ogcapi-features/blob/master/core/standard/

WARNING: the master adoc files are NOT 1.0.1 text. The 1.0.1 text is in 17-069r4 above.

## 1. datetime parameter

### 1.0.1 (17-069r4), Clause 7.15.4 "Parameter datetime" https://docs.ogc.org/is/17-069r4/17-069r4.html
Requirement 25, /req/core/fc-time-definition (ONLY part A in 1.0.1):

> A: The operation SHALL support a parameter datetime with the following characteristics (using an OpenAPI Specification 3.0 fragment):
> ```
> name: datetime
> in: query
> required: false
> schema:
>   type: string
> style: form
> explode: false
> ```

Requirement 26, /req/core/fc-time-response (the ABNF lives HERE in 1.0.1, parts D-F):

> A: Only features that have a temporal geometry that intersects the temporal information in the datetime parameter SHALL be part of the result set, if the parameter is provided.
> B: If a feature has multiple temporal properties, it is the decision of the server whether only a single temporal property is used to determine the extent or all relevant temporal properties.
> C: The datetime parameter SHALL match all features in the collection that are not associated with a temporal geometry, too.
> D: Temporal geometries are either a date-time value or a time interval. The parameter value SHALL conform to the following syntax (using ABNF):
> ```
> interval-bounded            = date-time "/" date-time
> interval-half-bounded-start = [".."] "/" date-time
> interval-half-bounded-end   = date-time "/" [".."]
> interval                    = interval-closed / interval-half-bounded-start / interval-half-bounded-end
> datetime                    = date-time / interval
> ```
> E: The syntax of date-time is specified by RFC 3339, 5.6.
> F: Half-bounded time intervals are supported using a double-dot (..) or an empty string for the start/end.

(Typo in the published r4: the `interval` rule references `interval-closed`, which is not defined; the rule is named `interval-bounded` in the line above it. 1.0.0 named them `interval-closed` / `interval-open-start` / `interval-open-end`.)

Following text in 1.0.1 (same clause):

> "Intersects" means that the time (instant or interval) specified in the parameter datetime includes a timestamp that is part of the temporal geometry of the feature (again, a time instant or interval). For time intervals this includes the start and end time.
> Note: The interval notation is taken from ISO 8601-2:2019. ISO 8601-2 distinguishes between bounded start/end timestamps (double-dot) and unknown start/end timestamps (empty string). For queries, an unknown start/end has the same effect as an unbounded start/end.
> Example 7. A date-time — February 12, 2018, 23:20:52 UTC: `datetime=2018-02-12T23%3A20%3A52Z`
> Example 8. Intervals
> February 12, 2018, 00:00:00 UTC to March 18, 2018, 12:31:12 UTC: `datetime=2018-02-12T00%3A00%3A00Z%2F2018-03-18T12%3A31%3A12Z`
> February 12, 2018, 00:00:00 UTC or later: `datetime=2018-02-12T00%3A00%3A00Z%2F..` or `datetime=2018-02-12T00%3A00%3A00Z%2F`
> March 18, 2018, 12:31:12 UTC or earlier: `datetime=..%2F2018-03-18T12%3A31%3A12Z` or `datetime=%2F2018-03-18T12%3A31%3A12Z`
> A template for the definition of the parameter in YAML according to OpenAPI 3.0 is available at datetime.yaml.

(`%2F` = "/", `%3A` = ":". So the spec's own examples are `.../` with empty end and `/...` with empty start.)

### datetime.yaml, tag 1.0.1 https://raw.githubusercontent.com/opengeospatial/ogcapi-features/1.0.1/core/openapi/parameters/datetime.yaml
```
name: datetime
in: query
description: |-
  Either a date-time or an interval. Date and time expressions adhere to RFC 3339. 
  Intervals may be bounded or half-bounded (double-dots at start or end).

  Examples:

  * A date-time: "2018-02-12T23:20:50Z"
  * A bounded interval: "2018-02-12T00:00:00Z/2018-03-18T12:31:12Z"
  * Half-bounded intervals: "2018-02-12T00:00:00Z/.." or "../2018-03-18T12:31:12Z"

  Only features that have a temporal property that intersects the value of
  `datetime` are selected.

  If a feature has multiple temporal properties, it is the decision of the
  server whether only a single temporal property is used to determine
  the extent or all relevant temporal properties.
required: false
schema:
  type: string
style: form
explode: false
```
The yaml examples show only `..`; the yaml says nothing about empty string or date-only.

### 1.0.0 (17-069r3) differences https://docs.ogc.org/is/17-069r3/17-069r3.html
- Terminology "open/closed" instead of "half-bounded/bounded"; numbering: 1.0.0 = Req 24 (time-definition) and 25 (time-response); 1.0.1 = Req 25 and 26.
- fc-time-response D (1.0.0):
> interval-closed     = date-time "/" date-time
> interval-open-start = [".."] "/" date-time
> interval-open-end   = date-time "/" [".."]
> interval            = interval-closed / interval-open-start / interval-open-end
> datetime            = date-time / interval
- F (1.0.0): "Open ranges in time intervals at the start or end are supported using a double-dot (..) or an empty string for the start/end."
- Note (1.0.0): "ISO 8601-2 distinguishes open start/end timestamps (double-dot) and unknown start/end timestamps (empty string). For queries, an unknown start/end has the same effect as an open start/end."
- Same examples (empty-string forms included). The only 1.0.0 -> 1.0.1 change for datetime is terminology (open/closed -> half-bounded/bounded) and the ABNF rule names (the r4 text leaves a stale `interval-closed` reference). Semantics identical.
- datetime.yaml tag 1.0.0 description: "Either a date-time or an interval, open or closed. Date and time expressions adhere to RFC 3339. Open intervals are expressed using double-dots." Examples: "A closed interval", "Open intervals: "2018-02-12T00:00:00Z/.." or "../2018-03-18T12:31:12Z"".

### 1.1 draft (master; NOT 1.0.1) https://github.com/opengeospatial/ogcapi-features/blob/master/core/standard/requirements/core/REQ_fc-time-definition.adoc
Here the ABNF moved into fc-time-definition (parts B-D) and fc-time-response lost D-F:
> B: Temporal geometries are either a date-time value or a time interval. The parameter SHALL support the following syntax (using ABNF): [same 5 rules with interval-bounded/half-bounded]
> C: The syntax of `date-time` is specified by RFC 3339, 5.6.
> D: Half-bounded time intervals are supported using a double-dot (`..`) or an empty string for the start/end.
REQ_fc-time-response.adoc (master) has only A, B, C (same wording as 1.0.1 A-C).

### Conclusions (Q1)
- `2018-02-12T00:00:00Z/` (empty end) is ALLOWED in 1.0.0, 1.0.1 and the 1.1 draft: fc-time-response F says "or an empty string for the start/end", and Example 8 shows `datetime=2018-02-12T00%3A00%3A00Z%2F`. `/2018-03-18T12:31:12Z` (empty start) likewise. Note the ABNF itself encodes this via `[".."]`, optional.
- Bare `/` or `../..` is not matched by the ABNF (each interval needs at least one date-time).
- Date-only (`2018-02-12`): NOT allowed. `date-time` is defined by "RFC 3339, 5.6", which is `full-date "T" full-time`; a bare `full-date` is not a `date-time`. Part 1 never says a date-only value is accepted. (The spec's prose says a date-time "would match all features where the timestamp is on that day" - that is about feature properties, not the parameter syntax.) I did not fetch RFC 3339 here; 5.6 `date-time = full-date "T" full-time` is from memory, verify at https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6.
- Error handling for invalid values is in /req/core/query-param-invalid (Req 20-ish "Invalid parameter value" -> 400); not quoted here.

## 2. OAS 3.0 requirements class (1.0.1) https://docs.ogc.org/is/17-069r4/17-069r4.html Clause 9.1 "Basic requirements"
Class URI: http://www.opengis.net/spec/ogcapi-features-1/1.0/req/oas30 (dependencies: Core, OpenAPI Specification 3.0)

Requirement 46, /req/oas30/oas-definition-1 (1.0.1):
> A: The content of the response of the HTTP GET operation at the landing page SHALL include the following links to the API definition:
> - relation type service-desc and content type application/vnd.oai.openapi+json;version=3.0,
> - relation type service-doc and content type text/html.
> The requirements /req/core/root-success and /req/core/api-definition-success in Core require that the API definition documents are referenced from the landing page.

Requirement 47, /req/oas30/oas-definition-2:
> A: The JSON representation SHALL conform to the OpenAPI Specification, version 3.0.

Requirement 48, /req/oas30/oas-impl:
> A: The server SHALL implement all capabilities specified in the OpenAPI definition.

1.0.0 (17-069r3) Requirement 45 /req/oas30/oas-definition-1 was DIFFERENT (changelog of r4: "clarify /req/oas30/oas-definition-1 #413"):
> A: An OpenAPI definition in JSON using the media type application/vnd.oai.openapi+json;version=3.0 and a HTML version of the API definition using the media type text/html SHALL be available.
(1.0.0 /req/oas30/oas-definition-2 is the same text as 1.0.1.)

Core requirements it refers to (1.0.1), https://docs.ogc.org/is/17-069r4/17-069r4.html clause 7.2.2:
Requirement 2, /req/core/root-success:
> A: A successful execution of the operation SHALL be reported as a response with a HTTP status code 200.
> B: The content of that response SHALL be based upon the OpenAPI 3.0 schema landingPage.yaml and include at least links to the following resources:
> - the API definition (relation type service-desc or service-doc)
> - /conformance (relation type conformance)
> - /collections (relation type data)
Requirement 4, /req/core/api-definition-success (clause 7.3.2):
> A: A GET request to the URI of an API definition linked from the landing page (link relations service-desc or service-doc) with an Accept header with the value of the link property type SHALL return a document consistent with the requested media type.
Recommendation 2, /rec/core/api-definition-oas:
> A: If the API definition document uses the OpenAPI Specification 3.0, the document SHOULD conform to the OpenAPI Specification 3.0 requirements class.

(Core root-success only demands service-desc OR service-doc; the oas30 class demands BOTH.)

1.1 draft contrast (master): /req/oas/oas-definition https://github.com/opengeospatial/ogcapi-features/blob/master/core/standard/requirements/oas/REQ_oas-definition.adoc: "A: The content of the response of the HTTP GET operation at the landing page SHALL include the following links to the API definition: * Relation type `service-desc` and content type `application/vnd.oai.openapi+json;version=x.y` ...; * Relation type `service-doc` and content type `text/html`." Core root-success there: "the API definition (relation type `service-desc` or `service-doc`)".

### Conclusion (Q2)
Yes. For conformance to the 1.0.1 OAS 3.0 requirements class, a `service-doc` link with type `text/html` on the landing page is a SHALL (/req/oas30/oas-definition-1 B), in addition to the `service-desc` JSON link. This is conditional only on claiming the oas30 conformance class: Core alone needs only one of the two rels, and using OpenAPI 3.0 at all is only a SHOULD to conform to the class (/rec/core/api-definition-oas). Conformance test (1.0.1 clause, /conf/oas30/oas-definition-1) is at the same URL; not quoted.

## 3. Other oas30 requirements (1.0.1) https://docs.ogc.org/is/17-069r4/17-069r4.html clauses 9.2-9.4
Requirement 49, /req/oas30/completeness (1.0.0: Req 48):
> A: The OpenAPI definition SHALL specify for each operation all HTTP Status Codes and Response Objects that the server uses in responses.
> B: This includes the successful execution of an operation as well as all error situations that originate from the server.
> Note that servers that, for example, are access-controlled (see Security), support web cache validation, CORS or that use HTTP redirection will make use of additional HTTP status codes beyond regular codes such as 200 for successful GET requests and 400, 404 or 500 for error situations. See HTTP status codes.
> Clients have to be prepared to receive responses not documented in the OpenAPI definition. For example, additional errors may occur in the transport layer outside of the server.

Requirement 50, /req/oas30/exceptions-codes (1.0.0: Req 49):
> A: For error situations that originate from the server, the API definition SHALL cover all applicable HTTP Status Codes.
> Example 15. An exception response object definition
> ```
> description: An error occurred.
> content:
>   application/json:
>     schema:
>       $ref: http://schemas.opengis.net/ogcapi/features/part1/1.0/openapi/schemas/exception.yaml
>   text/html:
>     schema:
>       type: string
> ```

Requirement 51, /req/oas30/security (1.0.0: Req 50):
> A: For cases, where the operations of the server are access-controlled, the security scheme(s) SHALL be documented in the OpenAPI definition.
> The OpenAPI specification currently supports the following security schemes: HTTP authentication, an API key (either as a header or as a query parameter), OAuth2's common flows (implicit, password, application and access code) as defined in RFC6749, and OpenID Connect Discovery.

Also (clause 9.5): Recommendation 22, /rec/oas30/f-key-properties: "A: The schema for the Response Objects of the HTTP GET operation for features SHOULD include key feature properties of the features in that feature collection."

(1.1 draft master: /req/oas/completeness, /req/oas/security, /req/oas/oas-impl, /req/oas/exception-codes exist as shared oas/ files; oas30/REQ_oas-definition.adoc there is just "The JSON representation SHALL conform to the OpenAPI Specification 3.0.")

## 4. CORS (1.0.1) https://docs.ogc.org/is/17-069r4/17-069r4.html Clause 7.8 "Support for cross-origin requests" (same in 17-069r3)
> Access to data from a HTML page is by default prohibited for security reasons, if the data is located on another host than the webpage ("same-origin policy"). A typical example is a web-application accessing feature data from multiple distributed datasets.
> Recommendation 5, /rec/core/cross-origin
> A: If the server is intended to be accessed from the browser, cross-origin requests SHOULD be supported. Note that support can also be added in a proxy layer on top of the server.
> Two common mechanisms to support cross-origin requests are: Cross-origin resource sharing (CORS); and JSONP (JSON with padding).

Source adoc (master, same wording): https://raw.githubusercontent.com/opengeospatial/ogcapi-features/master/core/standard/recomendations/core/REC_cross-origin.adoc
It is a SHOULD only, conditional on "intended to be accessed from the browser". No required headers are specified.
