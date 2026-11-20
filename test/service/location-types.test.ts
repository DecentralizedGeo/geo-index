import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const optimism = 10;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [optimism]: recorded('optimism-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      // Three of the four on Optimism's legacy schema `0xba4171c9…` are `coordinate-decimal+lat-lon` text pairs.
      [optimism]: ['optimism-legacy-page-1'],
      [sepolia]: [
        // The 22 on the legacy schema `0xd928da08…`, each a text pair held in `bytes`.
        'sepolia-0xd928da08-page-1',
        // The 24 on the 0.2 schema `0x3902cc7b…`, 18 of them `address` locations.
        'sepolia-0x3902cc7b-page-1',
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

const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

test('a text pair whose axis order its numbers do not prove is location-valid, with axis_order_unknown and no geometry', async () => {
  const response = await record('0x64cd0524b3a51a36e6a7ac8aa8b63290d8d4434e1682fccb898dddb809870bd6');

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: sepolia,
    srs: 'EPSG:4326',
    location_type: 'DecimalDegrees',
    // `52.2705,-2.3570` as UTF-8, as attested.
    location: '0x35322e323730352c2d322e33353730',
    geometry: null,
    source_srid: 4326,
    location_valid: true,
    // A legacy record: it has no version field.
    compliant: false,
    issues: [
      expect.objectContaining({ code: 'axis_order_unknown', field: 'location', affects: 'none' }),
      expect.objectContaining({ code: 'missing_base_field', field: 'lp_version', affects: 'compliant' }),
      expect.objectContaining({ code: 'location_type_not_in_registry', field: 'location_type', affects: 'compliant' }),
    ],
  });
});

test('a text pair whose numbers prove its axis order is served with a CRS84 point', async () => {
  // `-106.487, 31.7483`: only the first value can be the longitude.
  const response = await record('0x6d5c5bca2cad2e9b5bda9930864b67f6947cea431de8c437bd804ae730578cb7');

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    location_type: 'DecimalDegrees<string>',
    geometry: { type: 'Point', coordinates: [-106.487, 31.7483] },
    location_valid: true,
    issues: [
      expect.objectContaining({ code: 'missing_base_field', field: 'lp_version' }),
      expect.objectContaining({ code: 'location_type_not_in_registry', field: 'location_type' }),
    ],
  });
});

test('an address is location-valid with no geometry', async () => {
  const response = await record('0x9b3240668ff851a34391a25d9cf5623167db9e269df5c8c16566b90fa82f7a28');

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: sepolia,
    lp_version: '1.0.0',
    srs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
    location_type: 'address',
    location: 'test-location-1773677707636',
    geometry: null,
    source_srid: 4326,
    location_valid: true,
    compliant: false,
    issues: [expect.objectContaining({ code: 'unknown_lp_version', field: 'lp_version', affects: 'compliant' })],
  });
});

test('a coordinate-decimal+lat-lon text pair of degrees under EPSG:3857 is location-valid, with srs_contradicts_values and no geometry', async () => {
  const response = await record('0xfd5c9edb9106fbc6f0912d6284b01e1d72d6575d4a776c4794a4d9bfbf6dfbcb');

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    chain_id: optimism,
    srs: 'EPSG:3857',
    location_type: 'coordinate-decimal+lat-lon',
    location: '40.7128,-74.0060',
    geometry: null,
    source_srid: 3857,
    location_valid: true,
    compliant: false,
    issues: [
      expect.objectContaining({ code: 'srs_contradicts_values', field: 'srs', affects: 'none' }),
      expect.objectContaining({ code: 'missing_base_field', field: 'lp_version', affects: 'compliant' }),
    ],
  });
});
