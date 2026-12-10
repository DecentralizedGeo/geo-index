---
status: accepted
date_proposed: 2026-12-04
date_accepted: 2026-12-04
last_updated: 2026-12-04
---

# Event time is parsed from extras

The event timestamp is an optional composable field in the Location Protocol, written by the attester in whatever name, type and unit they chose. So the index keeps it in `extras` under the schema's own name, like every other optional field. The index serves one normalized `event_time`, in Unix seconds, for filtering. That replaces the `event_timestamp` property, which carried the raw value under one name, outside `extras`, as the one time in a response not in Unix seconds ([ADR 0008](0008-times-out-as-unix-seconds-filters-in-rfc-3339.md)). The event time is read from the first field on two ordered name lists that parses:

1. **A strict list:** the spec's names, in spec-version order (`event_timestamp`, then `eventTimestamp`).
2. **A loose list:** other names seen in real data, sorted alphabetically (`actionDate`, `timestamp`).

The field may be an integer of any width or a string. The parser reads only values that stand for one instant, and no rule reads the clock or the locale, so every reprocess gives the same result:

- **Integers:**
  - exactly 4 digits are a year;
  - otherwise the digit count gives the unit (seconds up to milliseconds, microseconds and nanoseconds);
  - a negative integer is seconds.
- **Strings:** RFC 3339 and ISO 8601 date-times, a date alone and a year alone are read, each as UTC where no offset is given.
- **Rejected:** date ranges and every other form.

The index no longer judges whether an event time is plausible: it does not compare the attester's value with the time the attestation was made. Each reading other than plain seconds or an offset date-time leaves an issue that names its field. The codes were chosen in [#39](https://github.com/DecentralizedGeo/geo-index/issues/39); the engine's issue table (`packages/index-engine/lib/src/rule_set.dart`, served at `GET /v1/issue/list`) lists them.

## Considered options

- **A plausibility check: a 2000-01-01 floor, and at most a day after the attestation's `time`.** This was the v1 rule ([design](../design/2026-11-17-location-index-api-design.md) §17, O9). It is dropped because the value is the user's own claim about their event, and the index should read it, not overrule it. The comparison is also weak for offchain records, whose `time` is written by the signer.
- **Keeping the raw value outside `extras` as `event_timestamp`.** It duplicated `event_time` for every value in seconds, and was the only time not in Unix seconds. The raw value is still in `extras`, under the name the attester used.
- **One allowlist, sorted alphabetically.** It would rank `actionDate` above the spec's `event_timestamp`. The strict list keeps the spec's names first. Sorting the loose list means its order never depends on how it was typed.
- **Natural-language date parsers** (chrono, dateparser). They read relative phrases against today's date and guess on ambiguous forms such as `03/04/2026`, so a reprocess could change a record's event time, and its `updated_at`, with no change to the data.
- **Reading a 4-digit integer as seconds.** That puts a year such as `2025` at 1970-01-01T00:33:45Z. Read as seconds, 4 digits cover only the first 2 h 47 min of 1970, so treating them as years gives up no real timestamp. A narrower range, such as 1900–2100, would be a plausibility check again.
- **An issue on every record naming the field its event time came from.** It would list a finding on records with nothing wrong. On a clean read the source is the first name on the lists, in `extras`, with no `event_time_unreadable` issue.

## Consequences

- This is a new rule-set version. Reprocess fills in the event time where it was null (date-only strings, 4-digit years), and moves `updated_at` only on records whose event time or issues changed.
- A record with no field on either list has no event time. Adding a name to a list is a rule-set change; a name moves to the strict list when the spec adopts it as an alias.
- A date alone or a year alone becomes 00:00 UTC. Without its issue, a client cannot tell such an event time from one at exactly midnight.
- The index still does not correct a wrong value, such as ProofMode Android writing local time as UTC before 2026-10-02.
- The issue codes are renamed from `event_timestamp_*` to `event_time_*`, which breaks a client that filters on the old ones.
