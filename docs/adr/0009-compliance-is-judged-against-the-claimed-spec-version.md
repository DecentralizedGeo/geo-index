---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Compliance is judged against the spec version a record claims

A record is compliant when it conforms to the spec version that its `lp_version` claims (a 0.1 record's `specVersion`), provided the rule set lists that version. Its schema must have that version's field names and base-field types, and its values must meet that version's rules. The rule set holds the rules for every version it lists: 0.1 and 0.2.0 today, with 0.3.0 added when it is released. It lists each version as a pair: the version string as attested, and the URL of the JSON Schema the spec publishes for that version at its tag. For example, `0.2.0` is paired with `json-schema/schema.json` at the tag `v0.2.0-rc.1`, as D2 decided (decided by the user, 2026-11-19). A record that claims a version the rule set does not list carries `unknown_lp_version`. A record that claims a listed version its schema's field names do not match carries `lp_version_schema_mismatch`. Both issues affect only `compliant`. Legacy records claim no version and are never compliant. We chose this because a record attested correctly under the spec of its day should not stop being compliant when a newer version is released (decided by the user, 2026-11-19).

## Considered options

- **Only the current version is compliant.** This was D1 as decided on 2026-11-18: `0.2.0` was the only compliant `lp_version`. Every compliant record would stop being compliant at each release, and a `compliant=true` filter would change meaning overnight.
- **0.1 records are never compliant, like legacy.** This was D3 as decided on 2026-11-18, because the 0.1 spec contradicts itself on how `specVersion` is written and typed. The user reversed it on 2026-11-19.

## Consequences

- Supporting a new spec version is a rule-set change: its version string, its field names (a new generation only if they changed), its location type registry and its value rules. A record that claimed the version before then is not compliant until a reprocess under the new rule set.
- The same value can be compliant in one record and not in another. Under 0.1, `EPSG:4326` and bare `geojson` are the recommended values; under 0.2 they are deprecated.
- `compliant` does not say which version a record complies with. A consumer that wants only the latest version has to look at `lp_version` as well.
- The JSON Schema defines a version's structure. The rule set's value rules go beyond it (the D rules), so a record can pass the JSON Schema and still not be compliant.
- Where the 0.1 spec contradicts itself, the rule set has to pick one reading. For D3a the user accepted the 0.1 spec as written (2026-11-19): a `specVersion` field typed `uint8` is not compliant, since every base field must be a `string`. The record carries `schema_problem`. All 0.1 attestations found onchain use `uint8`, so no 0.1 record is compliant today.
