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
| `optimism-legacy-page-1.json` | The first attestation page sync asks Optimism for on the legacy schema `0xba4171c9…`, from the cursor `(0, '')`, 2026-11-20: its 4 onchain attestations, all under `EPSG:3857` over degree values, one a GeoJSON `Point` and three text pairs. |
| `sepolia-empty-attestation-page.json` | An attestation page for a Sepolia schema with no attestations (`0x1ca39632…`), 2026-11-20. The fake answers every attestation-page request it has no recording for with it. |
| `base-sepolia-legacy-page-1.json` | The first attestation page sync asks Base Sepolia for on the legacy schema `0xba4171c9…`, from the cursor `(0, '')`, 2026-11-20: 30 onchain attestations. |
| `base-sepolia-legacy-page-2.json` | The next page, from the cursor at page 1's last attestation, 2026-11-20: the last 11. Its sixth and seventh (`0xcac16c56…`, `0xc0dbe93e…`) hold 384 bytes written for another schema, which do not decode. |
| `sepolia-0x5894dbce-page-1.json` | The first attestation page sync asks Sepolia for on the legacy schema `0x5894dbce…`, whose `location` is a `uint40[]`, from the cursor `(0, '')`, 2026-11-20: all 24 of its attestations, onchain. |
| `sepolia-0x509c17cf-page-1.json` | The first attestation page sync asks Sepolia for on the legacy schema `0x509c17cf…`, from the cursor `(0, '')`, 2026-11-20: all 15 of its attestations, onchain. |
| `sepolia-0xd928da08-page-1.json` | The first attestation page sync asks Sepolia for on the legacy schema `0xd928da08…`, whose `location` is `bytes`, from the cursor `(0, '')`, 2026-11-20: all 22 of its attestations, onchain, each a `DecimalDegrees` or `DecimalDegrees<string>` text pair held as UTF-8. Some pairs prove their axis order (`-106.487, 31.7483`), most do not (`52.2705,-2.3570`), one is `0.0000,0.0000`, and two hold a single number. Recorded for #18. |
| `base-sepolia-0x3902cc7b-page-1.json` | The first attestation page sync asks Base Sepolia for on the 0.2 schema `0x3902cc7b…`, from the cursor `(0, '')`, 2026-11-20: all 4 of its attestations, onchain, claiming `0.2` under `EPSG:4326`. The first and third are `point` locations, the first being `base-sepolia-v0.2-point.json`'s attestation; the second and fourth are `polygon` locations, the second being `base-sepolia-v0.2-polygon.json`'s. |
| `base-sepolia-0x7e142d0c-page-1.json` | The first attestation page sync asks Base Sepolia for on the 0.2 schema `0x7e142d0c…`, from the cursor `(0, '')`, 2026-11-20: its one attestation (`0x9fbc0e8f…`), onchain, claiming `0.2.0` under CRS84, a `geojson-point`. Recorded for #20, so that a stored `0.2.0` record sits beside the `0.2` ones. |
| `base-sepolia-proofmode-page-1.json` | The first attestation page sync asks Base Sepolia for on the ProofMode schema `0xde87be8a…`, from the cursor `(0, '')`, 2026-11-20: 30 onchain attestations. Its first 15 are `base-sepolia-proofmode-page-1-cut.json`. |
| `base-sepolia-proofmode-page-2.json` | The next page, from the cursor at page 1's last attestation, 2026-11-20: the last 11, of which the seventh and eighth (`0x52950aaf…`, `0x212ce11f…`) are offchain, each with an empty `txid` and its signed package, naming Base Sepolia, as its `data`. |
| `sepolia-0x5894dbce-page-1-take-15.json`, `-take-7`, `-take-3`, `-take-1` | The first page on the legacy schema `0x5894dbce…`, from the cursor `(0, '')`, asked for at half the page size, and at each halving after (15, 7, 3 and 1 attestations), as sync asks for it when a response does not parse, 2026-11-20. |
| `sepolia-0x5894dbce-after-take-15.json` | The page of 30 from the cursor at that schema's 15th attestation (`0x6d419b94…`), 2026-11-20: the last 9. |
| `sepolia-0x5894dbce-after-first.json` | The page of 30 from the cursor at that schema's first attestation (`0xd13c90ad…`), 2026-11-20: the other 23. `-take-15`, `-take-7`, `-take-3` and `-take-1` beside it are the same page at each halving. |
| `sepolia-0x5894dbce-after-first-take-1-without-data.json` | The page of one from the same cursor, asked for without `data`, as sync fetches again an attestation whose page of one does not parse, 2026-11-20: the second attestation, `0x12dd2db1…`. |
| `sepolia-0x5894dbce-second-data.json` | That second attestation's `data`, asked for alone by its UID, as a reprocess fetches again an attestation stored with `unfetchable_data`, 2026-11-20. |
| `sepolia-0x5894dbce-after-second.json` | The page of 30 from the cursor at that second attestation, 2026-11-20: the last 22. |
| `sepolia-0x585218e1-expiring.json` | The page of one sync asks Sepolia for on the schema `0x585218e1…` (`bytes32 investorId, bytes32[] instrumentIds, uint64[] instrumentExpiryTimestamps`), which the index does not hold, from the cursor `(1737992857, '')`, 2026-11-20: the attestation `0xc00fc2fb…`, whose `expirationTime` is 1775340000 and `revocationTime` 0. |
| `sepolia-0x85500e80-revoked.json` | The page of one sync asks Sepolia for on the schema `0x85500e80…` (`bool gm`), which the index does not hold, from the cursor `(1681428231, '')`, 2026-11-20: the attestation `0x6d53e442…`, whose `revocationTime` is 1681428276 and `expirationTime` 0. |
| `sepolia-0x3902cc7b-page-1.json` | The first attestation page sync asks Sepolia for on the 0.2 schema `0x3902cc7b…`, from the cursor `(0, '')`, 2026-11-20: all 24 of its attestations, onchain, claiming `1.0.0` under CRS84. 6 are `geojson-point` locations, of which the first 5 hold the text `test-location-<n>`, not GeoJSON; the other 18 are `address` locations. Its first is `sepolia-v0.2-point-not-geojson.json`'s attestation. |
| `sepolia-legacy-after-0xd8282b9d.json` | The page of 30 sync would ask Sepolia for on the legacy schema `0xba4171c9…` from the cursor at its attestation `0xd8282b9d…` (`timeCreated` 1760749058), 2026-11-20: 30 onchain attestations, the first of them `0xb423c84b…`, the one real attestation whose location is a GeoJSON `LineString`, which is also `sepolia-legacy-linestring.json`'s. The others hold polygons and points, some under `EPSG:3857`, and `coordinate-decimal+lat-lon` text pairs. |
| `base-sepolia-revocations.json` | The first revocation page the sweep asks Base Sepolia for, on its 5 stored schemas, from `(1, '')`, 2026-11-20: an empty page, as no attestation on them is revoked. The fake answers every revocation-page request it has no recording for with it. |
| `ink-sepolia-502.html` | The body `https://ink-sepolia.easscan.org/graphql` answered with HTTP 502, 2026-11-20 (a maintenance page). The fake answers with it, as 502, for a chain a test tells to `fail`. |

Each `<name>.request.json` beside a response is the body that was sent for it. Every response file is the body exactly as received, except the arranged files and the built files below. To re-record, send the request body to the endpoint and save what comes back.

The attestation pages, arranged ones included, were re-recorded on 2026-11-20 when sync began asking for `txid`, and each arrangement below was applied again with the same cut; apart from `txid`, each response is the same as the first recording.

## Arranged from recordings

Each of these is a recorded response with entries removed, or cut off, to set up a case the live data does not give directly. Nothing in them is invented: every entry left is as received.

One arrangement is not a file. To put one UID on two chains (ADR 0005), `test/service/record.test.ts`, `test/service/record-list.test.ts` and `test/service/ogc-features.test.ts` have the fake answer Sepolia's request for the legacy schema `0xba4171c9…` from the cursor `(0, '')` with `base-sepolia-legacy-page-1.json`, byte for byte: the request is the same on both chains, and Sepolia's schema page lists that schema too. No real UID was found on two chains: on 2026-11-20 each of the 1,742 attestation UIDs in [`samples.ndjson`](../../../docs/review/rules-vs-data/samples.ndjson) (every attestation on an indexable schema, fetched 2026-11-18) was looked up on all 17 synced chains' endpoints, read-only, and none was on a second chain. Polygon Amoy, Scroll Sepolia and Ink Sepolia answered every lookup with an error page, and 8 of the 9 lookups on Sepolia failed, so those four chains were only partly checked.

To sync the one real `LineString` attestation, which is not on the first page of its schema, `test/service/location.test.ts` has the fake answer Sepolia's request for the legacy schema `0xba4171c9…` from the cursor `(0, '')` (the same request as `base-sepolia-legacy-page-1.request.json`) with `sepolia-legacy-after-0xd8282b9d.json`, byte for byte: Sepolia's own later page of that schema, which starts at that attestation. `test/service/record-list-filters.test.ts` (#22) arranges the same, so that its `geometry_type` filter has a line beside points and polygons. This too is not a file.

| File | What it is |
|---|---|
| `sepolia-schema-page-without-proofmode.json` | `sepolia-schema-page.json` without the ProofMode schema `0xde87be8a…`, so that a first discovery finds every other Sepolia schema and a later one finds ProofMode as new. |
| `base-sepolia-proofmode-page-1-cut.json` | The response to its request (Base Sepolia, ProofMode `0xde87be8a…`, cursor `(0, '')`), 2026-11-20, cut to its first 15 attestations. The 14th to 17th were created in the same second (`timeCreated` 1794413203), so the cut falls inside that run, as a page boundary can. Live, the first page holds 30 and no page boundary from `(0, '')` falls inside a same-second run. |
| `sepolia-0x5894dbce-page-1-cut-off.json` | `sepolia-0x5894dbce-page-1.json` (its request is the same) cut off at byte 40,000, inside the 18th attestation, as EAS Scan has answered a response too large for it: the spike saw requests for 50 legacy rows cut at 114,429 bytes (design §4). The fake answers that request with it every time, so only a smaller page gets past it. Live, that page arrives whole. |
| `base-sepolia-proofmode-after-cut.json` | The response to its request, the page after the cut (cursor at the 15th attestation, `0x7557cd0f…`), 2026-11-20, without its last 5 rows: the 2 offchain attestations (`0x52950aaf…`, `0x212ce11f…`) and the 3 onchain ones created after them. It is the page as EAS Scan would have answered before 2026-11-17, when the first of those 5 was created. It starts with the other 2 attestations of the same second. The offchain rows were left out because the engine then refused a whole `process` batch that held one (`LP_BAD_REQUEST`, invalid hex); `base-sepolia-proofmode-page-2.json` holds them. |

For an attestation too large for EAS Scan to return, `test/service/sync-oversized.test.ts` tells the fake to `cutOff` the second attestation on `0x5894dbce…` (`0x12dd2db1…`): the fake cuts off every recorded response that carries that attestation's `data`, inside that `data`, and answers the rest whole. Only the refetch without `data` gets past it. No attestation is known that EAS Scan cannot return on its own. `test/service/reprocess.test.ts` stores it the same way. The fake also cuts off `sepolia-0x5894dbce-second-data.json`, the fetch of that `data` alone, since it carries it, so a reprocess finds it still unfetchable; a second fake, which cuts nothing off, answers that fetch whole.

To serve a record whose `expiration_time` or `revocation_time` is set, `test/service/record.test.ts` has the fake answer Sepolia's first-page requests for two indexable schemas with `sepolia-0x585218e1-expiring.json` (for `0x509c17cf…`, `sepolia-0x509c17cf-page-1.request.json`) and `sepolia-0x85500e80-revoked.json` (for ProofMode `0xde87be8a…`, `sepolia-proofmode-page-1.request.json`), byte for byte. No attestation on an indexable schema has either time set: on 2026-11-20 none was found on the 15 reachable synced chains. Each attestation's data was written for its own schema, so it does not decode against the schema it is replayed as, and each is stored as an `undecodable_data` record; the test asserts only its times. Its content is not altered. A revoked attestation was chosen whose data holds nothing personal (a single `bool`).

To sync a signed package from an endpoint whose chain its signed domain does not name (`chain_mismatch`, ADR 0005), `test/service/offchain.test.ts` has the fake answer Sepolia's requests for the ProofMode schema `0xde87be8a…` with `base-sepolia-proofmode-page-1.json` and `base-sepolia-proofmode-page-2.json`, byte for byte: the requests are the same on both chains, and Sepolia's schema page lists that schema too. No real mismatch is known: all 26 offchain packages on indexable schemas name their endpoint's chain ([offchain-verify](../../../docs/review/offchain-verify/result.ndjson)).

## Built revocations

**BUILT, not recorded** (built under the user's fixture policy of 2026-11-20: where no real attestation exists, build the fixture and label it). `test/service/record-list.test.ts` (#20) also replays `base-sepolia-revocations-one.json`, the one way to hold a revoked record with a geometry, to show that a list hides it by default, and `test/service/rules-version.test.ts` (#24) replays it to show that the sweep still reaches a record on a schema a later rule set no longer finds indexable. `test/service/record-list-filters.test.ts` (#22) replays it to show that `revoked=true` and `revoked=any` surface the record the default hides. Every use is built data. No attestation on an indexable schema has been revoked: on 2026-11-20 none was found on the 15 reachable synced chains, and the same query form returns real revocations on Sepolia's non-indexable schema `0x3d1a1b62…`. Each of these responses reports revocations of real attestations on Base Sepolia's ProofMode schema `0xde87be8a…` (all revocable), from `base-sepolia-proofmode-page-1.json` and `-page-2.json`, with a `revocationTime` set by hand: every UID is real, every time is invented, after its attestation's `timeCreated` and before 2026-11-20. Each `.request.json` is the body the sweep sends, and was sent to `https://base-sepolia.easscan.org/graphql` on 2026-11-20, which answered each with an empty page.

| File | Request | What it reports |
|---|---|---|
| `base-sepolia-revocations-one.json` | `base-sepolia-revocations.request.json`, from `(1, '')` | `0x7557cd0f…` revoked at 1795100000. |
| `base-sepolia-revocations-overlap.json` | its own, from an hour (the sweep's overlap) before that, `(1795096400, '')` | As if EAS Scan indexed two revocations late: the offchain `0x52950aaf…` at 1795096400, exactly the overlap before the cursor, and `0x0efc0fd6…` at 1795100000, the cursor's own second, before `0x7557cd0f…` again. |
| `base-sepolia-revocations-page-1.json` | `base-sepolia-revocations.request.json`, from `(1, '')` | All 30 attestations of `base-sepolia-proofmode-page-1.json`, in that order, revoked a minute apart from 1795000000: a full page. |
| `base-sepolia-revocations-page-2.json` | its own, from the cursor at that page's last revocation, `(1795001740, 0x5a6219bc…)` | `0x91b09258…` revoked in that same second: a revocation across a page boundary. |

## Single attestations, for the engine tests

Each is the answer to `<name>.request.json`, which asks one endpoint for one attestation's `data`, `time` and schema string. The engine's Dart tests and the Node-side binary suite send its schema string, `data` and `time`, as received, to `process`. An offchain attestation's `data` is its signed package, whose ABI data is in `sig.message.data`. Each was re-recorded on 2026-11-20 when `process` began taking the attestation's `time`; apart from `time`, each response is the same as the first recording.

| File | Endpoint, 2026-11-20 | What it is |
|---|---|---|
| `base-sepolia-proofmode-offchain.json` | `base-sepolia.easscan.org` | The stand-in for the ProofMode reference fixture (design §4), accepted by the user on 2026-11-20 (#4): the attestation the user supplied is signed for Sepolia and is not in the repo, and this one is signed for Base Sepolia. Offchain, `lp_version` `1.0.0`, `urn:ogc:def:crs:EPSG::4326`, bare `geojson`, a point in longitude-latitude order, an event timestamp in milliseconds. |
| `sepolia-legacy-offchain-v1.json` | `sepolia.easscan.org` | A legacy offchain attestation (`0x08e2cd16…`) whose signed package is of EAS offchain version 1, the only one of that version in the [offchain-verify](../../../docs/review/offchain-verify/result.ndjson) sample. |
| `base-sepolia-proofmode-offchain-shifted.json` | `base-sepolia.easscan.org` | A ProofMode offchain attestation with its fields shifted: the GeoJSON is in `location_type` and the event timestamp in `location`. |
| `sepolia-v0.2.0-geojson-point.json` | `sepolia.easscan.org` | `lp_version` `0.2.0`, CRS84, `geojson-point`. |
| `base-sepolia-v0.2-point.json` | `base-sepolia.easscan.org` | `lp_version` `0.2`, `EPSG:4326`, `point`. |
| `sepolia-legacy-geojson.json` | `sepolia.easscan.org` | A legacy attestation (no version field, `locationType`), `EPSG:4326`, `geojson`. |
| `base-sepolia-v0.2-polygon.json` | `base-sepolia.easscan.org` | `lp_version` `0.2`, `EPSG:4326`, `polygon`. |
| `base-legacy-undecodable-short.json` | `base.easscan.org` | A legacy attestation whose data is two bytes, `0x835f`: it does not decode ([rules-vs-data](../../../docs/review/rules-vs-data/undecoded.out)). |
| `base-sepolia-legacy-undecodable.json` | `base-sepolia.easscan.org` | A legacy attestation whose 384 bytes of data were written for another schema: it does not decode. The same attestation is on `base-sepolia-legacy-page-2.json`. |
| `sepolia-v0.1-stray-spaces.json` | `sepolia.easscan.org` | An attestation on the 0.1 schema `0xcb0405c0…`, whose string has a space after each comma: `uint8 specVersion` 1, `EPSG:4326`, `decimalDegrees`, a text pair. Recorded 2026-11-20. |
| `optimism-legacy-3857-point.json` | `optimism.easscan.org` | A legacy attestation under `EPSG:3857` whose GeoJSON `Point` holds degrees. It is also the first attestation of `optimism-legacy-page-1.json`. |
| `sepolia-legacy-wgs84-geojson.json` | `sepolia.easscan.org` | A legacy attestation whose `srs` is `WGS84`, `geojson`. |
| `sepolia-legacy-linestring.json` | `sepolia.easscan.org` | The one real attestation whose location is a line (`0xb423c84b…`): legacy, `EPSG:4326`, `LineString`, a GeoJSON `LineString`. |
| `sepolia-v0.2-point-not-geojson.json` | `sepolia.easscan.org` | An attestation on the 0.2 schema `0x3902cc7b…` (`0x21faed32…`): `lp_version` `1.0.0`, CRS84, `geojson-point`, whose location is the text `test-location-1773585853748`. |
| `sepolia-0x935eea8a-feature-collection.json` | `sepolia.easscan.org` | The one real attestation whose location is a GeoJSON FeatureCollection (`0x0b223b57…`, on the legacy-generation schema `0x935eea8a…`): `EPSG:4326`, `geojson-polygon`. |
| `celo-legacy-geojson-feature.json` | `celo.easscan.org` | The one real attestation whose location type is `geojson-feature` (`0xbf6e2023…`): legacy, `EPSG:4326`, a GeoJSON Feature around a `Point`. |

A read-only search of the EAS Scan endpoints that answered on 2026-11-20 found no attestation holding true projected values, and none whose `srs` is off the supported SRS list. No real attestation has a `wkt` location either ([rules-vs-data](../../../docs/review/2026-11-18-rules-vs-data.md)). The engine tests build those cases by ABI-encoding their own values.

## Built, not recorded

These responses are not recordings and hold invented values, each labelled BUILT. No real attestation holds true projected values or an `srs` off the supported SRS list, so the user allowed a built fixture for these two Seam B cases of #10 on 2026-11-20 (recorded on #10); and for the two cases of #8 below, also on 2026-11-20 (recorded on #8). A built file's name starts with `built-`.

`built-base-sepolia-0x3902cc7b-srs-page.json` is built from `base-sepolia-0x3902cc7b-page-1.json`, the recorded first page of the real 0.2 schema `string lp_version,string srs,string location_type,string location` on Base Sepolia. `test/service/srs.test.ts` has the fake answer that page's recorded request with it. It holds the page's two `point` attestations, each as recorded (`attester`, `recipient`, `refUID`, `revocable`, the times, `txid`, and in `data` the `lp_version` `0.2` and the location type `point`) except for what this table lists, which was ABI-encoded back into `data`:

| Recorded attestation | Built `id` | Built `srs` (recorded: `EPSG:4326`) | Built `location` (recorded: `{"type":"Point","coordinates":[-122.4194,37.7749]}`) |
|---|---|---|---|
| `0x6501e02b…` | `0x00…003857` | `EPSG:3857` | `{"type":"Point","coordinates":[-13627665.27,4547675.35]}`: the same place in Web Mercator metres. |
| `0x4d534f51…` | `0x00…002263` | `EPSG:2263` | As recorded. |

Neither built `id` is an attestation UID: no attestation hashes to it and neither is on any chain. The `txid` each keeps is the transaction of the recorded attestation it was built from, not of the built one.

**BUILT, not recorded:** `built-base-sepolia-0x3902cc7b-cell-page.json` (#19), built the same way from the same recorded page, for `test/service/cells.test.ts`, which has the fake answer that page's recorded request with it. No real attestation holds an `h3` or `geohash` location ([rules-vs-data](../../../docs/review/2026-11-18-rules-vs-data.md)). Each keeps its recorded attestation's fields and its `lp_version` `0.2` and `srs` `EPSG:4326`, with the location type and location this table lists ABI-encoded back into `data`:

| Recorded attestation | Built `id` | Built `location_type` | Built `location` |
|---|---|---|---|
| `0x6501e02b…` | `0x00…0001` | `geohash` | `ezs42`: the worked example of the geohash article on Wikipedia. |
| `0x4d534f51…` | `0x00…0002` | `h3` | `89440d8330fffff`: a cell whose boundary is in the H3 C library's own test data (`tests/inputfiles/rand09cells.txt` at the commit `packages/index-engine/tool/build_h3.sh` builds). |

As above, neither built `id` is an attestation UID, and each `txid` is the recorded attestation's.

The two BUILT pages of #8 (`built-base-sepolia-proofmode-page-1-refused.json` and `built-base-sepolia-proofmode-page-1-deep.json`) were removed with #17. They held locations that Postgres refused or that made the engine fail a whole `process` batch: a point with a third coordinate, a GeoJSON `Feature`, a `Point` without coordinates, and a `GeometryCollection` nested 2,500 deep. The engine's strict parsers now judge each of them itself (`packages/index-engine/test/location_test.dart`, `test/engine/location.test.ts`), and no location is known that does either. `test/service/sync-refused-row.test.ts` and `test/service/sync-engine-faults.test.ts` now run the recorded `base-sepolia-proofmode-page-1.json` through a stub engine (`test/support/stub-engines/refused-geometry.ts`, `failing-batch.ts`) that sets apart its second attestation, `0xb36b5213…`.
