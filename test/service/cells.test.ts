import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
    {
      // Built, not recorded (see the fixtures README): no real attestation holds a geohash or an H3 cell.
      [baseSepolia]: [{ request: 'base-sepolia-0x3902cc7b-page-1', response: 'built-base-sepolia-0x3902cc7b-cell-page' }],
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

test('a geohash record is served with its cell rectangle in CRS84', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: `0x${'0'.repeat(63)}1` } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: baseSepolia,
    srs: 'EPSG:4326',
    location_type: 'geohash',
    location: 'ezs42',
    // The worked example of the geohash article on Wikipedia: latitude 42.60498046875 ± 0.02197265625 and
    // longitude -5.60302734375 ± 0.02197265625.
    geometry: {
      type: 'Polygon',
      coordinates: [[[-5.625, 42.5830078125], [-5.5810546875, 42.5830078125], [-5.5810546875, 42.626953125], [-5.625, 42.626953125], [-5.625, 42.5830078125]]],
    },
    source_srid: 4326,
    location_valid: true,
    compliant: true,
    issues: [],
  });
});

test('an H3 record is served with its cell boundary in CRS84', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: `0x${'0'.repeat(63)}2` } });

  // The cell's boundary in the H3 C library's own test data (`tests/inputfiles/rand09cells.txt`), longitude first.
  const boundary = [
    [-87.936372966, 27.349001812],
    [-87.935023507, 27.350392878],
    [-87.93564553, 27.352191682],
    [-87.937617079, 27.352599434],
    [-87.93896657, 27.351208342],
    [-87.938344479, 27.349409524],
  ];
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: baseSepolia,
    location_type: 'h3',
    location: '89440d8330fffff',
    geometry: {
      type: 'Polygon',
      coordinates: [[...boundary, boundary[0]].map((position) => position.map((value) => expect.closeTo(value, 8)))],
    },
    source_srid: 4326,
    location_valid: true,
    compliant: true,
    issues: [],
  });
});

test('an H3 cell across the antimeridian, mapped as two polygons, is a polygon to geometry_type and to the stats', async () => {
  const across = `0x${'0'.repeat(63)}3`;
  const record = await service.request('GET', '/v1/record/{uid}', { params: { uid: across } });
  expect(record.body).toMatchObject({ location: '87db92301ffffff', geometry: { type: 'MultiPolygon' }, location_valid: true });

  const polygons = await service.request('GET', '/v1/record/list', { url: '/v1/record/list?geometry_type=polygon' });
  const stats = await service.request('GET', '/v1/stats');

  // The geohash rectangle and both H3 cells.
  expect((polygons.body as { features: { id: string }[] }).features.map((feature) => feature.id)).toContain(`${baseSepolia}:${across}`);
  expect((polygons.body as { features: unknown[] }).features).toHaveLength(3);
  expect((stats.body as { geometry_type: { polygon: number } }).geometry_type.polygon).toBe(3);
});
