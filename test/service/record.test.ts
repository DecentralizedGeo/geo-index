import { afterAll, beforeAll, expect, test } from 'vitest';
import { classifySchemas } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// A legacy attestation on Base Sepolia whose 384 bytes of data were written
// for another schema, sixth on the recorded legacy page 2.
const undecodable = '0xcac16c56f5d64bd3e18304b876aeed5421cb557bcbcb2d6388360eceac6f5b3b';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
    { [baseSepolia]: ['base-sepolia-legacy-page-1', 'base-sepolia-legacy-page-2'] },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('an attestation whose data does not decode is stored and served with its raw data, null base fields, no geometry and undecodable_data', async () => {
  const { info } = await classifySchemas(engineBinary, []);
  const attestation = JSON.parse(recorded('base-sepolia-legacy-page-2.json')).data.attestations[5];

  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: undecodable } });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: undecodable,
    chain_id: baseSepolia,
    schema_uid: '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
    type: 'onchain',
    source: 'eas_scan',
    attester: '0x2376192d7f1b50130f1ac3995ad610251a06067c',
    recipient: '0x2cc5df15a2418d0daebcc89f88b4384624db9a28',
    time: 1769784380,
    expiration_time: null,
    revocation_time: null,
    ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
    revocable: true,
    tx_hash: '0x34aaa867b78f05476b897a3532deaefc3b8567f8555aaf6633bf5f2cb813ca3f',
    lp_version: null,
    srs: null,
    location_type: null,
    location: null,
    extras: {},
    geometry: null,
    data_hex: attestation.data,
    location_valid: false,
    compliant: false,
    issues: [{ ...info.issues.find((kind) => kind.code === 'undecodable_data'), field: null, detail: 'LP_INVALID_PAYLOAD' }],
    source_srid: null,
    engine_version: info.engineVersion,
    rules_version: info.rulesVersion,
  });
});

test('chain selects the record on that chain', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${undecodable}?chain=${baseSepolia}` });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ uid: undecodable, chain_id: baseSepolia });
});

test('a UID the index holds on another chain only is not found on the chain asked for, with the error body', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${undecodable}?chain=11155111` });

  expect(response.status).toBe(404);
  expect(response.body).toMatchObject({ code: 'not_found' });
});
