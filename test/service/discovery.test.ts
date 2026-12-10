import { afterAll, beforeAll, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const optimism = 10;
const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan({
    [sepolia]: recorded('sepolia-schema-page.json'),
    [optimism]: recorded('optimism-schema-page.json'),
  });
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  const discovered = await service.request('POST', '/admin/schema/discover', { headers: bearer });
  expect(discovered.status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('discovery stores an indexable 0.2 schema once, under the current rule-set version, with every chain it is found on', async () => {
  const { rulesVersion } = await engineInfo(engineBinary);
  // The ProofMode schema; its UID is the one Sepolia's EAS Scan gives.
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
    schema_string:
      'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
    indexable: true,
    generation: '0.2',
    problems: [],
    rules_version: rulesVersion,
    record_count: 0,
    chains: [optimism, sepolia],
  });
});

test('a second discovery run changes no stored schema', async () => {
  const uid = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';
  const before = await service.request('GET', '/v1/schema/{uid}', { params: { uid } });

  const discovered = await service.request('POST', '/admin/schema/discover', { headers: bearer });
  const after = await service.request('GET', '/v1/schema/{uid}', { params: { uid } });

  expect(discovered.status).toBe(204);
  expect(after.status).toBe(200);
  expect(after.body).toEqual(before.body);
});

test('discovery stores an indexable legacy schema with its generation', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ generation: 'legacy', chains: [optimism, sepolia] });
});

test('a UID written in uppercase hex finds the same schema', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', {
    params: { uid: '0xDE87BE8A0B537BF996E1A623A3F98AAA51AAD3B3362B56C3FAC10FD81582BA81' },
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81' });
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
