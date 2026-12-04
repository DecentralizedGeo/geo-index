---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-12-04
---

# Responses give times in Unix seconds; time filters take RFC 3339

Every time in a response is an integer in Unix seconds, so that all times read the same way (decided by the user). This covers attestation time, revocation and expiration times, event time, `ingested_at`, `updated_at`, and the times on the chain, schema and stats routes. A time that is not set is `null`, never `0`. `updated_since` takes Unix seconds. The `datetime` and `event_time` filters take RFC 3339, because the OGC API Features standard fixes that format for `datetime`.

Until 2026-12-04 the event timestamp was the one exception, returned beside the other times exactly as attested. It is now kept in `extras` under the schema's own name, like any other optional field, and is not one of the index's times ([ADR 0011](0011-event-time-is-parsed-from-extras.md)).

## Considered options

- **RFC 3339 for event time in responses.** Rejected so that all times in a response read the same way.

## Consequences

- A client writes RFC 3339 in a `datetime` or `event_time` filter and reads Unix seconds back.
