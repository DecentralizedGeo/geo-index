import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';
const v02 = '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd';
const legacy = '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2';
const integerLocation = '0x5894dbce58b99f80288b8a9e06bc4763d2df445b4c9e9f6ff302ab66aabec0fe';

// Recorded attestation pages on four schemas, two chains. Each count below is
// derived from these pages, as its comment says: from each attestation's txid,
// and its base fields decoded against its schema string, judged by the rule set
// (the location pass reads `geojson`, `geojson-point` and `point` locations).
//  - Base Sepolia, ProofMode (pages 1 and 2): 41 attestations, the 7th and 8th
//    on page 2 offchain (empty txid). Each claims lp_version 1.0.0, which the
//    rule set does not list, so none is compliant. 40 hold a GeoJSON point under
//    `geojson` or `geojson-point`: location-valid, with a point. The 7th on
//    page 2 has its GeoJSON in location_type: not location-valid, no geometry.
//  - Base Sepolia, the 0.2 schema 0x3902cc7b… (page 1): all 4, onchain, claiming
//    0.2 under EPSG:4326. 2 are `point` locations: compliant, with a point. 2 are
//    `polygon` locations, which the location pass does not read yet: not
//    location-valid, no geometry.
//  - Base Sepolia, the legacy schema 0xba4171c9… (pages 1 and 2): 41, onchain,
//    with no version field, so none is compliant. 39 hold GeoJSON under
//    `geojson`, 29 points and 10 polygons: location-valid, with that geometry.
//    The 6th and 7th on page 2 do not decode: not location-valid, no geometry.
//  - Sepolia, ProofMode (page 1 only; the fake answers the next with an empty
//    page): 30, onchain, each a GeoJSON point under `geojson` claiming 1.0.0:
//    location-valid, with a point, not compliant.
//  - Sepolia, the legacy schema 0x5894dbce… (page 1): all 24, onchain, each a
//    `scaledCoordinates` uint40[]: not location-valid, no geometry.
const pages = {
  [baseSepolia]: [
    'base-sepolia-proofmode-page-1',
    'base-sepolia-proofmode-page-2',
    'base-sepolia-0x3902cc7b-page-1',
    'base-sepolia-legacy-page-1',
    'base-sepolia-legacy-page-2',
  ],
  [sepolia]: ['sepolia-proofmode-page-1', 'sepolia-0x5894dbce-page-1'],
};

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    pages,
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

/** The stats, which the harness checks against the OpenAPI document. */
async function stats(): Promise<Record<string, unknown>> {
  const response = await service.request('GET', '/v1/stats');
  expect(response.status).toBe(200);
  return response.body as Record<string, unknown>;
}

test('stats count the records on each chain', async () => {
  // 41 + 4 + 41 on Base Sepolia; 30 + 24 on Sepolia.
  expect((await stats()).chain).toEqual([
    { chain_id: baseSepolia, record_count: 86 },
    { chain_id: sepolia, record_count: 54 },
  ]);
});

test('stats count the records of each schema across every chain', async () => {
  expect((await stats()).schema).toEqual([
    { schema_uid: v02, record_count: 4 },
    { schema_uid: integerLocation, record_count: 24 },
    { schema_uid: legacy, record_count: 41 },
    // 41 on Base Sepolia and 30 on Sepolia.
    { schema_uid: proofMode, record_count: 71 },
  ]);
});

test('stats count the records of each type', async () => {
  // The 7th and 8th on Base Sepolia's ProofMode page 2 are offchain.
  expect((await stats()).type).toEqual({ onchain: 138, offchain: 2 });
});

test('stats count the records from each source', async () => {
  // Every record here was synced from EAS Scan; none was submitted to the index.
  expect((await stats()).source).toEqual({ eas_scan: 140, geo_index: 0 });
});

test('stats count the records that are location-valid and those that are not', async () => {
  // Location-valid: 40 Base Sepolia ProofMode, 2 0.2 points, 39 legacy GeoJSON and 30 Sepolia ProofMode.
  // Not: the shifted ProofMode, 2 0.2 polygons, 2 undecodable and 24 scaledCoordinates.
  expect((await stats()).location_valid).toEqual({ true: 111, false: 29 });
});

test('stats count the records that are compliant and those that are not', async () => {
  // Compliant: the 2 0.2 points on Base Sepolia.
  expect((await stats()).compliant).toEqual({ true: 2, false: 138 });
});

test('stats count the records with a geometry and those without', async () => {
  // Every location-valid record here has a geometry: none is an address or a text pair.
  expect((await stats()).has_geometry).toEqual({ true: 111, false: 29 });
});

test('stats count the records with a geometry by its kind', async () => {
  // Points: 40 Base Sepolia ProofMode, 2 0.2 points, 29 legacy and 30 Sepolia ProofMode. Polygons:
  // the 10 legacy GeoJSON polygons. No recorded attestation here holds a line the location pass reads.
  expect((await stats()).geometry_type).toEqual({ point: 101, line: 0, polygon: 10 });
});
