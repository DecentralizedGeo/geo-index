# Recorded EAS Scan responses

Requests and responses recorded from live EAS Scan GraphQL endpoints, replayed by the fake EAS Scan server in `test/support/fake-eas-scan.ts`. The fake answers only the recorded request, so a query that changes needs a new recording.

| File | What it is |
|---|---|
| `schema-page.request.json` | The body discovery sends for a schema page (`src/eas-scan.ts`). |
| `sepolia-schema-page.json` | The response from `https://sepolia.easscan.org/graphql`, 2026-11-20: 30 schemas, all indexable. |
| `optimism-schema-page.json` | The response from `https://optimism.easscan.org/graphql`, 2026-11-20: 4 schemas, 3 of them also on Sepolia. |
| `telos-schema-page.json` | The response from `https://telos.easscan.org/graphql`, 2026-11-20: an empty page, as on a chain with no location schemas. |
| `sepolia-proofmode-page-1.json` | The first attestation page sync asks Sepolia for on the ProofMode schema `0xde87be8a…`, from the cursor `(0, '')`, 2026-11-20: 30 onchain attestations. |
| `sepolia-proofmode-page-2.json` | The next page, from the cursor at page 1's last attestation, 2026-11-20: 30 more. |
| `sepolia-proofmode-page-3.json` | The next page, from the cursor at page 2's last attestation, 2026-11-20: 30 more. |
| `optimism-legacy-page-1.json` | The first attestation page sync asks Optimism for on the legacy schema `0xba4171c9…`, from the cursor `(0, '')`, 2026-11-20: its 4 onchain attestations, all under `EPSG:3857` over degree values, one a GeoJSON `Point` and three text pairs. |
| `sepolia-empty-attestation-page.json` | An attestation page for a Sepolia schema with no attestations (`0x1ca39632…`), 2026-11-20. The fake answers every attestation-page request it has no recording for with it. |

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
| `optimism-legacy-3857-point.json` | `optimism.easscan.org` | A legacy attestation under `EPSG:3857` whose GeoJSON `Point` holds degrees. It is also the first attestation of `optimism-legacy-page-1.json`. |
| `sepolia-legacy-wgs84-geojson.json` | `sepolia.easscan.org` | A legacy attestation whose `srs` is `WGS84`, `geojson`. |

A read-only search of the EAS Scan endpoints that answered on 2026-11-20 found no attestation holding true projected values, and none whose `srs` is off the supported SRS list. The engine tests build those cases by ABI-encoding their own values.

## Built, not recorded

One response here is not a recording. No real attestation holds true projected values or an `srs` off the supported SRS list, so the user allowed built fixtures for these two Seam B cases of #10, and for nothing else, on 2026-11-20 (recorded on #10). Every built file's name starts with `built-`.

| File | What it is |
|---|---|
| `built-sepolia-base-schema-srs-page.request.json` | The body sync sends for the first attestation page of Sepolia's schema `0x3902cc7b…`, the real schema `string lp_version,string srs,string location_type,string location`. Not built: it is the request as sent. |
| `built-sepolia-base-schema-srs-page.json` | A built answer to it, holding two attestations. Each takes `attester`, `recipient`, `refUID`, `revocable`, `revocationTime`, `expirationTime`, `time` and `timeCreated` from one of the first two attestations EAS Scan returned for that request on 2026-11-20 (`0x21faed32…` and `0x16275676…`), with the `lp_version` (`1.0.0`) and `location_type` (`geojson-point`) those two attest. Built: the `id`, the `srs` and the `location`, the last two ABI-encoded into `data` with the two kept values. |

| Built `id` | Built `srs` | Built `location` |
|---|---|---|
| `0x00…003857` | `EPSG:3857` | `{"type":"Point","coordinates":[1492237.77,6894699.8]}`: Berlin, in Web Mercator metres. |
| `0x00…002263` | `EPSG:2263` | `{"type":"Point","coordinates":[988000,212000]}`: Manhattan, in that system's US survey feet. |

Neither `id` is an attestation UID: no attestation hashes to it, and neither exists on any chain.
