import { afterAll, beforeAll, expect, test } from 'vitest';
import { classifySchemas } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { configuredChains, type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The oldest ProofMode attestation on Sepolia, first on the recorded page 1.
const firstOnPage1 = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';
// The first attestations on the recorded pages 2 and 3, each following the page before.
const firstOnPage2 = '0x3948e22fb477491b578bda4f92e32db4eac06db29bd522d93b775f72b59e74d2';
const firstOnPage3 = '0x08842d91ff420ad0c5e6600a90c41a55c43f52b1f31304d8f851b174ebcf79d2';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [sepolia]: recorded('sepolia-schema-page.json') },
    { [sepolia]: ['sepolia-proofmode-page-1', 'sepolia-proofmode-page-2', 'sepolia-proofmode-page-3'] },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('a synced attestation is served with every stored field and its CRS84 geometry', async () => {
  const { info } = await classifySchemas(engineBinary, []);

  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: firstOnPage1,
    chain_id: sepolia,
    schema_uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
    type: 'onchain',
    source: 'eas_scan',
    attester: '0xbEd1e6E87bB90D4c3B84CD78e7B4D92fD949d5cE',
    recipient: '0x0000000000000000000000000000000000000000',
    time: 1781399784,
    expiration_time: null,
    revocation_time: null,
    ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
    revocable: true,
    lp_version: '1.0.0',
    srs: 'urn:ogc:def:crs:EPSG::4326',
    location_type: 'geojson',
    location: '{"type":"Point","coordinates":[-122.084,37.421998333333335]}',
    geometry: { type: 'Point', coordinates: [-122.084, 37.421998333333335] },
    location_valid: true,
    compliant: false,
    issues: ['unknown_lp_version'],
    source_srid: 4326,
    engine_version: info.engineVersion,
    rules_version: info.rulesVersion,
  });
});

test('times are Unix seconds, and a time EAS leaves unset (0) is null', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } });

  expect(response.body).toMatchObject({ time: 1781399784, expiration_time: null, revocation_time: null });
});

test('one sync run pages on from each page to the next until a page is short', async () => {
  // The fake answers the page after page 3 with an empty one.
  expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage2 } })).status).toBe(200);
  expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage3 } })).status).toBe(200);
});

test('a second sync changes no stored record', async () => {
  const before = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } });

  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

  expect(await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).toEqual(before);
});

test('a UID written in uppercase hex finds the same record', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1.toUpperCase().replace('0X', '0x') } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ uid: firstOnPage1 });
});

test('an attestation the index does not hold is not found', async () => {
  // A real ProofMode attestation on Base Sepolia, which this suite never syncs.
  const response = await service.request('GET', '/v1/record/{uid}', {
    params: { uid: '0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362' },
  });

  expect(response.status).toBe(404);
  expect(response.body).toMatchObject({ code: 'not_found' });
});

test('a chain that is no longer synced is not synced, and its records are still served', async () => {
  // Sepolia loses its EAS Scan endpoint, so it is listed but not synced.
  await service.restart({
    adminToken: 'the-admin-secret',
    chains: configuredChains.map((chain) => (chain.chain_id === sepolia ? { ...chain, eas_scan_url: null, synced: false } : chain)),
    easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
  });

  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).status).toBe(200);
});
