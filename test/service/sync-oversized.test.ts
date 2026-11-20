import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { classifySchemas } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// All 24 attestations on Sepolia's schema 0x5894dbce…, oldest first.
const attestations: { id: string; data: string }[] = JSON.parse(recorded('sepolia-0x5894dbce-page-1.json')).data.attestations;

async function startSynced(attestationPages: string[], arrange: (easScan: FakeEasScan) => void = () => {}) {
  const easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: attestationPages });
  arrange(easScan);
  const service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  return { easScan, service };
}

describe('a page whose response is cut off mid-JSON', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    // The fake answers the first page of 30 cut off at 40,000 bytes, every time it is asked.
    ({ easScan, service } = await startSynced([
      'sepolia-0x5894dbce-page-1-cut-off',
      'sepolia-0x5894dbce-page-1-take-15',
      'sepolia-0x5894dbce-after-take-15',
    ]));
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('is fetched again at half the page size, and every attestation on it is stored', async () => {
    for (const { id } of attestations) {
      expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: id } })).status, id).toBe(200);
    }
  });
});

describe('an attestation every response carrying its data is cut off', () => {
  // The second attestation on the schema, so that a page of one holds the attestation before it.
  const unfetchable = attestations[1].id;
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    ({ easScan, service } = await startSynced(
      [
        'sepolia-0x5894dbce-page-1',
        'sepolia-0x5894dbce-page-1-take-15',
        'sepolia-0x5894dbce-page-1-take-7',
        'sepolia-0x5894dbce-page-1-take-3',
        'sepolia-0x5894dbce-page-1-take-1',
        'sepolia-0x5894dbce-after-first',
        'sepolia-0x5894dbce-after-first-take-15',
        'sepolia-0x5894dbce-after-first-take-7',
        'sepolia-0x5894dbce-after-first-take-3',
        'sepolia-0x5894dbce-after-first-take-1',
        'sepolia-0x5894dbce-after-first-take-1-without-data',
        'sepolia-0x5894dbce-after-second',
      ],
      (fake) => fake.cutOff(unfetchable),
    ));
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('is served as a record with unfetchable_data, null base fields, both flags false and no raw data', async () => {
    const { info } = await classifySchemas(engineBinary, []);

    const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: unfetchable } });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      uid: unfetchable,
      chain_id: sepolia,
      schema_uid: '0x5894dbce58b99f80288b8a9e06bc4763d2df445b4c9e9f6ff302ab66aabec0fe',
      type: 'onchain',
      source: 'eas_scan',
      attester: '0x499e6ffafbba5b876fb0278a5c9cb09f1eeaf4ef',
      recipient: '0x499e6ffafbba5b876fb0278a5c9cb09f1eeaf4ef',
      time: 1747367220,
      expiration_time: null,
      revocation_time: null,
      ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
      revocable: true,
      tx_hash: '0x98b010125442d0086f831e8aba10e2070cdcd536b1bf1226d31b5a9178ccae88',
      lp_version: null,
      srs: null,
      location_type: null,
      location: null,
      event_timestamp: null,
      event_time: null,
      extras: {},
      geometry: null,
      data_hex: null,
      signed_package: null,
      signature_status: null,
      location_valid: false,
      compliant: false,
      issues: [{ ...info.issues.find((kind) => kind.code === 'unfetchable_data'), field: null, detail: null }],
      source_srid: null,
      engine_version: info.engineVersion,
      rules_version: info.rulesVersion,
      ingested_at: expect.any(Number),
      updated_at: expect.any(Number),
    });
  });

  test('the attestations before and after it are stored with their data', async () => {
    for (const { id, data } of attestations.filter(({ id }) => id !== unfetchable)) {
      const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: id } });
      expect(response.status, id).toBe(200);
      expect(response.body, id).toMatchObject({ data_hex: data });
    }
  });
});
