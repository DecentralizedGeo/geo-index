import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const optimism = 10;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [optimism]: recorded('optimism-schema-page.json'), [baseSepolia]: recorded('base-sepolia-schema-page.json') },
    {
      // The four attestations on Optimism's legacy schema `0xba4171c9…`, all attested under `EPSG:3857`.
      [optimism]: ['optimism-legacy-page-1'],
      // Built, not recorded (see the fixtures README): no real attestation holds either case.
      [baseSepolia]: [{ request: 'base-sepolia-0x3902cc7b-page-1', response: 'built-base-sepolia-0x3902cc7b-srs-page' }],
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

test('a record with degree values under EPSG:3857 is location-valid, with srs_contradicts_values and no geometry', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', {
    params: { uid: '0xdf2701efe02dd232fbd475405dbfd73988b6417724f1dd0da43d9a8d7f09dc2f' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: optimism,
    srs: 'EPSG:3857',
    location_type: 'Point',
    location: '{"type":"Point","coordinates":[-71.098795,42.367141]}',
    geometry: null,
    source_srid: 3857,
    location_valid: true,
    compliant: false,
    issues: [
      expect.objectContaining({ code: 'srs_contradicts_values', field: 'srs', affects: 'none' }),
      expect.objectContaining({ code: 'missing_base_field', field: 'lp_version', affects: 'compliant' }),
      // `Point` is in no listed version's registry.
      expect.objectContaining({ code: 'location_type_not_in_registry', field: 'location_type', affects: 'compliant' }),
    ],
  });
});

test('a record in Web Mercator metres under EPSG:3857 is served with a CRS84 geometry and its source_srid', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: `0x${'0'.repeat(60)}3857` } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: baseSepolia,
    srs: 'EPSG:3857',
    location: '{"type":"Point","coordinates":[-13627665.27,4547675.35]}',
    source_srid: 3857,
    location_valid: true,
    compliant: true,
    issues: [],
  });
  // PostGIS's own ST_Transform of the same point to EPSG:4326.
  const { geometry } = response.body as { geometry: { type: string; coordinates: number[] } };
  expect(geometry.type).toBe('Point');
  expect(geometry.coordinates[0]).toBeCloseTo(-122.41939998905784, 9);
  expect(geometry.coordinates[1]).toBeCloseTo(37.77489996917989, 9);
});

test('a record under an unsupported SRS is location-valid, with unsupported_srs and no geometry', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: `0x${'0'.repeat(60)}2263` } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: baseSepolia,
    srs: 'EPSG:2263',
    location: '{"type":"Point","coordinates":[-122.4194,37.7749]}',
    geometry: null,
    source_srid: null,
    location_valid: true,
    // A shorthand that does not resolve is not compliant under 0.2.
    compliant: false,
    issues: [
      expect.objectContaining({ code: 'unsupported_srs', field: 'srs', affects: 'none' }),
      expect.objectContaining({ code: 'deprecated_srs', field: 'srs', affects: 'compliant' }),
    ],
  });
});
