---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Protocol knowledge lives in a compiled Dart engine

The index is a Node.js service in TypeScript, but all Location Protocol knowledge, and the EAS knowledge needed to decode attestation data and verify signatures, lives in the engine. The engine is a Dart package compiled to a native binary, which Node starts as a child process and talks to over NDJSON on stdio. Node handles HTTP, the database and scheduling. The engine decodes attestation data against the schema string, classifies schemas, maps older field names onto the base fields, validates records, derives geometry and (in v2) verifies offchain signatures. We chose this so that compliance has exactly one definition, kept beside the `location_protocol` Dart library. geo-notary already runs a compiled binary of that library. The research for this design found drift between astral-sdk and the spec, caused by defining compliance twice.

The engine decodes the ABI data itself, from the schema string, and does not use EAS Scan's `decodedDataJson`. This keeps onchain and offchain attestations on one decode path. `decodedDataJson` was also found to be inconsistent.

## Considered options

- **Split logic.** TypeScript decodes and classifies from EAS Scan's decoded JSON, and Dart only validates locations and verifies signatures. Less Dart work, but compliance would be defined twice.
- **All-Dart server.** There would be no process bridge, but Dart's PostGIS, OGC and GraphQL tooling is thin, and this gives up the TypeScript base.

## Consequences

- Every attestation crosses a process bridge, so the work is batched. A page of 30 is one batch, run in one fresh engine process.
- A second definition of compliance in TypeScript is an anti-goal. Node carries the engine's results unchanged. The only issues Node raises are about obtaining a record (`engine_error`, `unfetchable_data`, `chain_mismatch`), and none of them judges a record's values.
- The engine is not in `location_protocol`. What moves upstream is deferred until a working prototype shows what can be reused.
