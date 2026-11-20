---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Compliance is judged against the spec version a record claims

A record is compliant when it passes every check of the spec version that its `lp_version` claims (a 0.1 record's `specVersion`), provided the rule set lists that version. The checks follow the spec's validation flow: the base fields are present under that version's names, the version is listed, the base-field values are written as that version requires and meet its rules, and the location is valid for its location type. The rule set holds the rules for every version it lists: 0.1 and 0.2.0 today, with 0.3.0 added when it is released. Each listed version carries a reference to the JSON Schema the spec publishes for it: `json-schema/schema.json` at the tag `v0.2.0-rc.1` for 0.2.0, and the schema inline in `schemas.md` at the tag `0.1.0` for 0.1. A record with a base field missing under its version's names carries `missing_base_field`, and one that claims a version the rule set does not list carries `unknown_lp_version`. Legacy records have no version field and are never compliant. We chose this because a record attested correctly under the spec of its day should not stop being compliant when a newer version is released (decided by the user).

## Considered options

- **Only the current version is compliant.** Every compliant record would stop being compliant at each release, and a `compliant=true` filter would change meaning overnight.
- **0.1 records are never compliant, like legacy,** because the 0.1 spec contradicts itself on how `specVersion` is written and typed. The user chose to judge them by the 0.1 spec instead.
- **A generation per set of base-field types, or a list of fitting versions on each schema.** Not needed: each base field's type is checked on the record's value, against the version the record claims.

## Consequences

- Supporting a new spec version is a rule-set change: its version string, its field names, its location type registry and its value rules. A record that claimed the version before then is not compliant until a reprocess under the new rule set.
- The same value can be compliant in one record and not in another. `EPSG:4326` and bare `geojson` are accepted under 0.1 and deprecated under 0.2.0.
- `compliant` does not say which version a record complies with. A consumer that wants only one version filters on `lp_version` as well.
- The JSON Schema reference names where a version's structure is defined; the engine does not validate records against it. The rule set departs from it where decided: a record can pass it and not be compliant, and in a few decided cases, such as `coordinate-decimal+lat-lon`, fail it and still be compliant.
- Where the 0.1 spec contradicts itself, the rule set picks one reading (V0 to V8 in the compliance rule draft). A `specVersion` typed `uint8` is not compliant. Every 0.1 attestation found onchain has one, so no 0.1 record is compliant today.
