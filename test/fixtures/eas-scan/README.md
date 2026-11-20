# Recorded EAS Scan responses

Requests and responses recorded from live EAS Scan GraphQL endpoints, replayed by the fake EAS Scan server in `test/support/fake-eas-scan.ts`. The fake answers only the recorded request, so a query that changes needs a new recording.

| File | What it is |
|---|---|
| `schema-page.request.json` | The body discovery sends for a schema page (`src/eas-scan.ts`). |
| `sepolia-schema-page.json` | The response from `https://sepolia.easscan.org/graphql`, 2026-11-20: 30 schemas, all indexable. |
| `optimism-schema-page.json` | The response from `https://optimism.easscan.org/graphql`, 2026-11-20: 4 schemas, 3 of them also on Sepolia. |
| `telos-schema-page.json` | The response from `https://telos.easscan.org/graphql`, 2026-11-20: an empty page, as on a chain with no location schemas. |
| `base-sepolia-schema-page.json` | The response from `https://base-sepolia.easscan.org/graphql`, 2026-11-20: 5 schemas, all indexable, the legacy schema `0xba4171c9…` among them. |
| `sepolia-proofmode-page-1.json` | The first attestation page sync asks Sepolia for on the ProofMode schema `0xde87be8a…`, from the cursor `(0, '')`, 2026-11-20: 30 onchain attestations. |
| `sepolia-proofmode-page-2.json` | The next page, from the cursor at page 1's last attestation, 2026-11-20: 30 more. |
| `sepolia-proofmode-page-3.json` | The next page, from the cursor at page 2's last attestation, 2026-11-20: 30 more. |
| `sepolia-empty-attestation-page.json` | An attestation page for a Sepolia schema with no attestations (`0x1ca39632…`), 2026-11-20. The fake answers every attestation-page request it has no recording for with it. |
| `base-sepolia-legacy-page-1.json` | The first attestation page sync asks Base Sepolia for on the legacy schema `0xba4171c9…`, from the cursor `(0, '')`, 2026-11-20: 30 onchain attestations. |
| `base-sepolia-legacy-page-2.json` | The next page, from the cursor at page 1's last attestation, 2026-11-20: the last 11. Its sixth and seventh (`0xcac16c56…`, `0xc0dbe93e…`) hold 384 bytes written for another schema, which do not decode. |

The attestation pages were re-recorded on 2026-11-20 when sync began asking for `txid`; apart from `txid`, each response is the same as the first recording.

Each `<name>.request.json` beside a response is the body that was sent for it. Every response file is the body exactly as received. To re-record, send the request body to the endpoint and save what comes back.

## Single attestations, for the engine tests

Each is the answer to `<name>.request.json`, which asks one endpoint for one attestation's `data` and schema string. The engine's Dart tests and the Node-side binary suite send its schema string and ABI data to `process`. An offchain attestation's `data` is its signed package; the tests take its ABI data from `sig.message.data`.

| File | Endpoint, 2026-11-20 | What it is |
|---|---|---|
| `base-sepolia-proofmode-offchain.json` | `base-sepolia.easscan.org` | The stand-in for the ProofMode reference fixture (design §4), accepted by the user on 2026-11-20 (#4): the attestation the user supplied is signed for Sepolia and is not in the repo, and this one is signed for Base Sepolia. Offchain, `lp_version` `1.0.0`, `urn:ogc:def:crs:EPSG::4326`, bare `geojson`, a point in longitude-latitude order, an event timestamp in milliseconds. |
| `base-sepolia-proofmode-offchain-shifted.json` | `base-sepolia.easscan.org` | A ProofMode offchain attestation with its fields shifted: the GeoJSON is in `location_type` and the event timestamp in `location`. |
| `sepolia-v0.2.0-geojson-point.json` | `sepolia.easscan.org` | `lp_version` `0.2.0`, CRS84, `geojson-point`. |
| `base-sepolia-v0.2-point.json` | `base-sepolia.easscan.org` | `lp_version` `0.2`, `EPSG:4326`, `point`. |
| `sepolia-legacy-geojson.json` | `sepolia.easscan.org` | A legacy attestation (no version field, `locationType`), `EPSG:4326`, `geojson`. |
| `base-sepolia-v0.2-polygon.json` | `base-sepolia.easscan.org` | `lp_version` `0.2`, `EPSG:4326`, `polygon`. |
| `base-legacy-undecodable-short.json` | `base.easscan.org` | A legacy attestation whose data is two bytes, `0x835f`: it does not decode ([rules-vs-data](../../../docs/review/rules-vs-data/undecoded.out)). |
| `base-sepolia-legacy-undecodable.json` | `base-sepolia.easscan.org` | A legacy attestation whose 384 bytes of data were written for another schema: it does not decode. The same attestation is on `base-sepolia-legacy-page-2.json`. |
