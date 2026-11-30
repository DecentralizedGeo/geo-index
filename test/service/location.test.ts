import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      // The four attestations on Base Sepolia's 0.2 schema `0x3902cc7b…`, two of them `polygon` locations.
      [baseSepolia]: ['base-sepolia-0x3902cc7b-page-1'],
      [sepolia]: [
        // The 24 on Sepolia's 0.2 schema, five of them `geojson-point` locations that hold text, not GeoJSON.
        'sepolia-0x3902cc7b-page-1',
        // Arranged (fixtures README): the first-page request for the legacy schema `0xba4171c9…`, which is the
        // same on both chains, answered with Sepolia's page that starts at its one `LineString` attestation.
        { request: 'base-sepolia-legacy-page-1', response: 'sepolia-legacy-after-0xd8282b9d' },
      ],
    },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('a record whose location is a GeoJSON LineString is served with a CRS84 line', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', {
    params: { uid: '0xb423c84bcf1b6d88cbaa31d7e564e1d83a116cdd86a1aa7438110caef7993061' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: sepolia,
    srs: 'EPSG:4326',
    location_type: 'LineString',
    location: '{"type":"LineString","coordinates":[[-73.845978,40.970437],[-74.790802,40.845892]]}',
    geometry: { type: 'LineString', coordinates: [[-73.845978, 40.970437], [-74.790802, 40.845892]] },
    source_srid: 4326,
    location_valid: true,
    // A legacy record: it has no version field, and `LineString` is in no listed version's registry.
    compliant: false,
    issues: [
      // GeoJSON is longitude first under EPSG:4326 (D8).
      expect.objectContaining({ code: 'axis_order_differs_from_srs', field: 'srs', affects: 'none' }),
      expect.objectContaining({ code: 'missing_base_field', field: 'lp_version', affects: 'compliant' }),
      expect.objectContaining({ code: 'location_type_not_in_registry', field: 'location_type', affects: 'compliant' }),
    ],
  });
});

test('a record whose location is a GeoJSON Polygon is served with a CRS84 polygon', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', {
    params: { uid: '0x0d3370a4a473dc3f872188f278df7dd1e56ee251c202d28722e01b986ec48be5' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: baseSepolia,
    lp_version: '0.2',
    srs: 'EPSG:4326',
    location_type: 'polygon',
    geometry: {
      type: 'Polygon',
      coordinates: [[[-122.5108, 37.7694], [-122.4534, 37.7694], [-122.4534, 37.7849], [-122.5108, 37.7849], [-122.5108, 37.7694]]],
    },
    source_srid: 4326,
    location_valid: true,
    compliant: true,
    // GeoJSON is longitude first under EPSG:4326 (D8).
    issues: [expect.objectContaining({ code: 'axis_order_differs_from_srs', field: 'srs', affects: 'none' })],
  });
});

test('a record whose location does not parse as its type is served with invalid_location and no geometry', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', {
    params: { uid: '0x21faed3240620e5f449f233893d60e3b329c977181398e27d91ddd6b1860553a' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: sepolia,
    lp_version: '1.0.0',
    location_type: 'geojson-point',
    location: 'test-location-1773585853748',
    geometry: null,
    location_valid: false,
    compliant: false,
    issues: [
      expect.objectContaining({ code: 'invalid_location', field: 'location', affects: 'location_valid' }),
      expect.objectContaining({ code: 'unknown_lp_version', field: 'lp_version', affects: 'compliant' }),
      expect.objectContaining({ code: 'location_not_json_text', field: 'location', affects: 'compliant' }),
    ],
  });
});
