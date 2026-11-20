import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const optimism = 10;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  // The four attestations on Optimism's legacy schema `0xba4171c9…`, all attested under `EPSG:3857`.
  easScan = await startFakeEasScan({ [optimism]: recorded('optimism-schema-page.json') }, { [optimism]: ['optimism-legacy-page-1'] });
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
    issues: ['srs_contradicts_values', 'missing_base_field'],
  });
});
