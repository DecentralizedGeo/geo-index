import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') });
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  const discovered = await service.request('POST', '/admin/schema/discover', { headers: bearer });
  expect(discovered.status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('discovery stores an indexable 0.2 schema with its chain', async () => {
  // The ProofMode schema; its UID is the one Sepolia's EAS Scan gives.
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
    schema_string:
      'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
    generation: '0.2',
    chains: [sepolia],
  });
});

test('discovery stores an indexable legacy schema with its generation', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ generation: 'legacy', chains: [sepolia] });
});

test('a schema the index does not hold is not found', async () => {
  // A real Sepolia schema with no location fields, so discovery never stores it.
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0x00e9d986e41a943118c3e36b6d5a5cb25c9fef21d73047ee393ea43624bd2335' },
  });

  expect(response.status).toBe(404);
  expect(response.body).toMatchObject({ code: 'not_found' });
});

test('a UID that is not 32 bytes of hex is refused with the error body', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', { params: { uid: '\u0000' } });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
});
