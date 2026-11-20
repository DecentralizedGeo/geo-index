---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Responses give times in Unix seconds; time filters take RFC 3339

Every time in a response is an integer in Unix seconds, so that all times read the same way (decided by the user). This covers attestation time, revocation and expiration times, event time, `ingested_at`, `updated_at`, and the times on the chain, schema and stats routes. A time that is not set is `null`, never `0`. The event timestamp is the one exception: it is not the index's value, so it is returned exactly as attested and may hold milliseconds. `updated_since` takes Unix seconds. The `datetime` and `event_time` filters take RFC 3339, because the OGC API Features standard fixes that format for `datetime`.

## Considered options

- **RFC 3339 for event time in responses.** First chosen, and reversed on 2026-11-19 after the dashboard research, so that all times read the same way.

## Consequences

- A client writes RFC 3339 in a `datetime` or `event_time` filter and reads Unix seconds back.
