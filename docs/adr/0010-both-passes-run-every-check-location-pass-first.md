---
status: accepted
date_accepted: 2026-11-20
last_updated: 2026-11-20
---

# Both passes run every check, and the location pass runs first

A record whose data decodes goes through two passes ([ADR 0006](0006-two-flags-and-issues-geometry-is-read-not-flagged.md)). The lenient location pass runs first: it judges whether the location is valid for its location type, sets location-valid and derives the geometry. The strict compliance pass runs second and checks the record against the spec version it claims. Neither pass stops early. A missing base field or a missing or unlisted version is recorded as its issue (`missing_base_field`, `unknown_lp_version`), and every remaining check still runs. When the version is missing, as on every legacy record, or is one the rule set does not list, the other base-field values are read under the names the schema's generation gives and checked against every version the rule set lists. An issue is raised only where the value fails under all of them. So `gps` gets `srs_not_an_identifier`, while `EPSG:2263`, which 0.1 accepts, gets no `srs` issue. A record whose version is listed is checked under that version alone ([ADR 0009](0009-compliance-is-judged-against-the-claimed-spec-version.md)). We chose this so that a record carries every issue it has in one go, and its location issues are captured before the deeper compliance checks (decided by the user).

## Considered options

- **Stop the compliance pass at a missing base field or an unlisted version** (the rule until 2026-11-20). With no known version there seemed to be no rules to apply, so the record carried one compliance issue. Legacy and `1.0.0` records then hid every other way their values depart from the spec.
- **Check a record with no listed version under the newest version.** Rejected earlier in ADR 0006 and again here: it would report failures under rules the record never claimed and that a listed version accepts.
- **Check it under the version its schema's generation suggests.** A legacy schema suggests none, so the most common case would still get no value checks.

## Consequences

- No record's flags change. A record with a missing or unlisted version was already not compliant; it now carries more issues. On today's data the 54 legacy records with `gps` or `WGS84` gain `srs_not_an_identifier`.
- A record's issues list the location pass's issues before the compliance pass's.
- The issue lookup table no longer marks `missing_base_field` and `unknown_lp_version` as stopping the pass.
