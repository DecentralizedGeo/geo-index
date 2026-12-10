---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Every attestation on an indexable schema gets a record, flagged and never dropped

There is no approval step. Any schema that is indexable is indexed, and every attestation on it is stored as a record, whatever its values. A record whose values fail the rules is stored with the flag they fail set false (both, if it is not location-valid) and with issues that explain why. This holds even when the index cannot read the attestation. If the data cannot be fetched, cannot be decoded, or makes the engine fault, the record is stored with null base fields, both flags false, one issue (`unfetchable_data`, `undecodable_data` or `engine_error`), and the raw data wherever there is any. A reprocess tries the record again later. We chose this because the index does not judge truth: its goal is for third parties to discover attestations and re-verify them, and consumers filter by the flags. An attestation that was dropped or skipped would be lost, or would block its schema's sync for good.

## Considered options

- **An approval gate or an allowlist of trusted schema creators,** as proposed in the [schema-agnostic redesign research](../archive/research/2026-11-17-schema-agnostic-redesign.md). Rejected by the user.
- **Dropping attestations that fail validation.** Listed as an anti-goal.
- **Skipping an item the engine faults on.** It would be lost, or the cursor could not advance past it.

## Consequences

- The schema catalogue contains test and junk schemas. The schema list shows each schema's record count and can be filtered to schemas that have records.
- Before each sync or reprocess run, the engine is asked for `info`. A run with a broken engine never starts, rather than filling the index with `engine_error` records.
- A reprocess never replaces a good stored result with an `engine_error` one.
