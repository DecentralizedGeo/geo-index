# Section 18 calls: approved by the user

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-19
**About:** [the design](../../design/2026-11-17-location-index-api-design.md), section 18, the calls listed there as "not reviewed".

The user went through every call that section 18 lists as made by Claude and not reviewed. Each was traced to the decision it follows from, and the user approved all of them. The design's section 18 was updated on 2026-11-19 to mark them approved.

## Approved as following from an existing decision

Lines are design lines as of commit `507ca7d`; later edits have moved them.

- **699:** degrees under EPSG:3857 are detected by every coordinate lying within ±180 and ±90. Follows from O3.
- **700:** the issue codes `srs_not_an_identifier`, `srs_contradicts_values` and `axis_order_unknown`. Follow from O3, O5 and the srs-code decision at 649.
- **701:** the floor and margin for an implausible event time are the builder's. Follows from O9.
- **702:** `https` is accepted as well as `http` in a compliant `srs`. Follows from D4/D5, and from the rule set deciding srs forms.
- **704:** the `location_valid` and `issue` filters apply to the OGC routes as well. Follows from section 6, one query layer.
- **706:** Node files raw data by type on an engine fault; the shape of an unfetchable record; a reprocess retries the fetch. Follows from "every source item becomes a record".
- **707:** the issue-code table and its invariant. Follows from the issue lookup table decision (316).
- **708**, every item:
  - an issue's `detail` and `GET /v1/issue/list`
  - `invalid_lp_version` only on 0.2 records. Superseded on 2026-11-19: the code is replaced by `unknown_lp_version` and `missing_base_field`, raised on 0.1 and 0.2 records ([ADR 0009](../../adr/0009-compliance-is-judged-against-the-claimed-spec-version.md))
  - `location_wrapped_in_feature` and `axis_order_differs_from_srs`
  - the revocation cursor pair and its overlap
  - a reprocess never overwrites a good record with an `engine_error` one
  - a new rule set restarts discovery
  - `chain_id` in the default order
  - `coordinate-decimal+lat-lon` is range-checked
  - the signing domain's version comes from the package
- **709:** `location_valid` also lifts the geometry default. Follows from O8.
- **710:** the general `srs` resolution rule. Also: `h3` and `geohash` geometry ignores the `srs`, which the user ruled on directly on 2026-11-19. Such a record gets its geometry and carries `unsupported_srs`; the "no geometry" in D7 applies to location types that hold coordinates.
- **711** and **712:** already decided by the user (649; the O4 table at 582).
- **713:** the text-pair edge cases and `string[]` lengths. Follow from O5 and O4.
- **714:** a text pair under `coordinate-decimal+lon-lat` is read longitude first. Follows from O4 and D12.
- **715:** EWKT is not accepted. Follows from D18.
- **716:** `rules_version` on records, and versions do not move `updated_at`. Follows from the approved `updated_at` rule.
- **717:** the single-record route returns `source_srid` and both versions.
- **718:** the configuration file is the single source of the chain list; `synced` replaces `enabled`. Follows from O6.
- **719:** a v2 reprocess verifies stored packages. Follows from O1.
- **720:** the revocation sweep covers every stored schema.
- **724** to **732:**
  - degrees under UTM, and projected values out of range
  - `transform_failed` removed
  - `source_srid`
  - the five-step order
  - the builder items
  - `info` returns the lookup table, `CRS:84` is treated as shorthand, and the `srs` is resolved for every type
  - the filters ignore case
  - RFC 3339 filters, `null` for unset times, and `updated_since` inclusive
  - `schema_registry_address` and `explorer_url`
- **736** to **747:**
  - EAS Scan's offchain attestations in v1
  - no `/api/v0` compatibility
  - `decodedDataJson` not trusted
  - addresses lower-cased
  - schema record counts
  - registration rate limit
  - `datetime` on attestation time, and `updated_since`
  - the two-chain UID error
  - GraphQL deferred
  - section 11

## Approved on their own merits

These have no earlier decision behind them:

- **703:** `scaledCoordinates` in object form is read as longitude `x / scale`, latitude `y / scale`, as an interim reading until the spec settles D21.
- **713:** the event-timestamp precedence: `event_timestamp`, then `eventTimestamp`, then `timestamp`.
- **738:** Postgres advisory locks guard the scheduler.
- **743 (v2):** the submit body is the bare EAS signed package.
