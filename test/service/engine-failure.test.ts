import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan({ 11155111: recorded('sepolia-schema-page.json') });
  service = await startService({
    adminToken: 'the-admin-secret',
    enginePath: '/nonexistent/lp_engine',
    easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
  });
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('a discovery run whose engine cannot start fails with the error body, and the service stays up', async () => {
  const discovered = await service.request('POST', '/admin/schema/discover', { headers: { authorization: 'Bearer the-admin-secret' } });

  expect(discovered.status).toBe(500);
  expect(discovered.body).toMatchObject({ code: 'internal_error' });
  expect((await service.request('GET', '/v1/chain/list')).status).toBe(200);
});

test('the issue list, which only the engine holds, fails with the error body when the engine cannot start', async () => {
  const response = await service.request('GET', '/v1/issue/list');

  expect(response.status).toBe(500);
  expect(response.body).toMatchObject({ code: 'internal_error' });
});
