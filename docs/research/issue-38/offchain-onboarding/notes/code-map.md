# Code map: offchain today (v1), round 1

From an Explore sweep, spot-checked by the senior (sync.ts:176-202, Dart library constants). Paths relative to repo root.

## Node
- Source item = `Attestation` interface, `src/eas-scan.ts:34-49`. No `type`/`source`/`chainId` fields; offchain detected by `txid === ''` (`src/eas-scan.ts:45`, `src/sync.ts:176`).
- Store path: `storeRecords`, `src/sync.ts:154-192`. One statement inserts records `ON CONFLICT (chain_id, uid) DO NOTHING` (:186) and advances the `sync_state` cursor (:189). `source` hard-coded `'eas_scan'` (:176); `chain_id` = endpoint chain; `signed_package = coalesce("signedPackage", data)` (:182); `signature_status = 'not_verified'` for offchain (:183).
- `withChainCheck`, `src/sync.ts:198-202`: **Node** appends `chain_mismatch` (detail = domain chain id). Also applied in reprocess.
- Reprocess (`src/reprocess.ts`): re-runs `process` over `coalesce(signed_package, data_hex)`; never touches `signature_status` or `type`; moves `updated_at` only when results differ.
- Revocations (`src/revocations.ts`): EAS Scan sweep, `UPDATE ... WHERE chain_id AND uid`, any type; 1 h overlap.
- HTTP (`src/app.ts`): Fastify 5 + `@fastify/swagger`, OpenAPI 3.0.3 at `/openapi.json` (:64-84). Only POSTs are admin (:483-520). No `bodyLimit` override (default 1 MiB), **no rate limiting**, no CORS plugin. Error shape `sendError(reply, status, code, message)` (:535).
- Record response schema: `signature_status` enum is `['not_verified', null]` (`src/app.ts:663`) — must widen before any `verified`/`failed` value exists. List filter already accepts all three (:707).
- Read API: `type`, `source`, `signature_status` are properties and filters (`src/record-list.ts:41-56`, `:197-203`); `/v1/stats` counts by type and source.
- Chains: `config/chains.json`, 21 entries, all with `eas_address`; 18 synced; Unichain 130, Blast 81457, Arbitrum Sepolia 421614 unsynced (no EAS Scan).

## Database (`migrations/0001_init.sql`)
- `records` PK `(chain_id, uid)`; `type IN (onchain, offchain)`; `source IN (eas_scan, geo_index)`; `signature_status IN (verified, failed, not_verified)` nullable. No migration needed for v2 values.
- `schemas.origin IN (eas_scan, registered)`; `registered` unused.
- No issue table: issue kinds live in the engine (`packages/index-engine/lib/src/rule_set.dart`), served by `/v1/issue/list` via `info`. `chain_mismatch` exists; `signature_failed` does not.

## Engine (`packages/index-engine`)
- Commands: `info`, `classify-schema`, `process` only (`lib/src/handler.dart:76-85`). No `verify-offchain`.
- Signed package detection: `_signedPackage`, `lib/src/process.dart:386-394` (`startsWith('{')`, `jsonDecode`, `sig.message.data`, `int.parse(sig.domain.chainId)` — expects a string chainId; a numeric one faults → `engine_error`).
- `location_protocol` 0.1.0 is a **dev** dependency only (tests, tools); runtime `lib/` does not import it.

## `location_protocol` 0.1.0 (`../location-protocol-dart`)
- `OffchainSigner.verifyOffchainAttestation` (`lib/src/eas/offchain_signer.dart:~172`) is an instance method needing a `Signer`, chainId, EAS address. No keyless verifier; a no-op `Signer` works around it.
- Offchain **version 2 only** (`lib/src/eas/constants.dart:23`, check at `offchain_signer.dart:208`). One real v1 package exists (fixture `test/fixtures/eas-scan/sepolia-legacy-offchain-v1.json`) → would fail `unsupportedVersion`.
- Domain version taken from the package; name/chainId/verifyingContract from signer config. Checks: version, salt, UID recompute, domain/primaryType/types, ecrecover vs `signer`.
- `VerificationFailure`: uidMismatch, invalidDomain, invalidPrimaryType, invalidTypes, missingSalt, unsupportedVersion, invalidSignature, signerMismatch.

## Fixtures with signed packages (`test/fixtures/eas-scan/`)
base-sepolia-proofmode-offchain.json, base-sepolia-proofmode-offchain-shifted.json, base-sepolia-proofmode-page-2.json, sepolia-0x3902cc7b-page-1.json (domain "0.26"), sepolia-legacy-offchain-v1.json (v1). Tests: `test/service/offchain.test.ts`, `test/service/reprocess.test.ts:222`.
