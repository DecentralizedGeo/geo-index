---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-20
---

# Indexable and generation are read from field names alone

A schema is indexable when its string has fields named exactly `srs`, `location`, and either `location_type` or `locationType`. The names are matched as case-sensitive whole names, whatever their data types. A version field is optional, so legacy schemas qualify. Generation is read from the same names by a rule that covers every case:

- a `location_type` field makes the schema `0.2`;
- otherwise, `locationType` together with `specVersion` makes it `0.1`;
- otherwise, it is `legacy`.

A schema whose base-field names come from more than one spec version (both `location_type` and `locationType`, `locationType` with `lp_version`, or `location_type` with `specVersion`) still gets the generation this rule gives. It also gets the problem `mixed_base_field_names`, and each of its records gets the issue of the same name, so none is ever compliant. (Until 2026-11-20 the problem was `mixed_generation_names` and the record issue `schema_problem`; the user renamed both, since "generation" did not describe the fault.) This is the only gate on what gets indexed. Generation and problems are recorded about a schema and never block indexing. Legacy data is in scope, which is why the version field is optional. Data types and other ways a schema departs from the spec are recorded as problems and issues, not used to keep the schema out.

## Considered options

- **The research crawl's classification** (`docs/archive/research/eas-crawl/classify.mjs`). It matched names regardless of case and underscores, and it sorted schemas into tiers by their data types.
- **One canonical v0.2 schema UID.** Dropped: once every indexable schema is indexed, nothing depends on one UID being "the" v0.2 schema.

## Consequences

- Generation tells the engine which field names to read. Compliance is checked on each record, against the version it claims ([ADR 0009](0009-compliance-is-judged-against-the-claimed-spec-version.md)). A legacy record has no version field, so it is never compliant.
- There are 12 real schemas with `location` and `locationType` but no `srs`, holding 39 attestations between them. They are not indexed.
- A later rule set can stop a stored schema from qualifying. Its records are kept and served, the revocation sweep still covers them, and syncing of new attestations stops.
