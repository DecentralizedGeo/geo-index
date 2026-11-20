import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { engineBinary, markedAttestations, stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The first attestations on Sepolia's recorded ProofMode pages 1 and 2.
const firstOnPage1 = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';
const firstOnPage2 = '0x3948e22fb477491b578bda4f92e32db4eac06db29bd522d93b775f72b59e74d2';

describe('an attestation the engine faults on', () => {
  // The fake answers only the pages recorded here, so a test can add one.
  const attestationPages = {
    [sepolia]: ['sepolia-proofmode-page-1'],
    [baseSepolia]: ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'],
  };
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan(
      { [sepolia]: recorded('sepolia-schema-page.json'), [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      attestationPages,
    );
    service = await startService({
      adminToken: 'the-admin-secret',
      enginePath: stubEngines.errorEntry,
      easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
    });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });
  const recordedData = ({ uid, page }: { uid: string; page: string }): string =>
    JSON.parse(recorded(`${page}.json`)).data.attestations.find((attestation: { id: string }) => attestation.id === uid).data;
  const engineError = {
    code: 'engine_error',
    field: null,
    detail: 'LP_ENGINE_FAULT',
    message: 'The engine faulted on the item.',
    affects: 'location_valid',
  };
  const noResult = {
    lp_version: null,
    srs: null,
    location_type: null,
    location: null,
    event_timestamp: null,
    event_time: null,
    extras: {},
    geometry: null,
    source_srid: null,
    location_valid: false,
    compliant: false,
    issues: [engineError],
  };

  test('is stored as an engine_error record with its raw data, and the rest of its page normally', async () => {
    const faulted = await record(markedAttestations.onchain.uid);
    expect(faulted.status).toBe(200);
    expect(faulted.body).toMatchObject({
      uid: markedAttestations.onchain.uid,
      chain_id: sepolia,
      type: 'onchain',
      ...noResult,
      data_hex: recordedData(markedAttestations.onchain),
      signed_package: null,
      signature_status: null,
    });

    expect((await record(firstOnPage1)).body).toMatchObject({ location_type: 'geojson', location_valid: true });
  });

  test('offchain, is stored as an engine_error record with its signed package as received, and no ABI data', async () => {
    const faulted = await record(markedAttestations.offchain.uid);
    expect(faulted.status).toBe(200);
    expect(faulted.body).toMatchObject({
      uid: markedAttestations.offchain.uid,
      chain_id: baseSepolia,
      type: 'offchain',
      ...noResult,
      data_hex: null,
      signed_package: recordedData(markedAttestations.offchain),
      signature_status: 'not_verified',
    });
  });

  test('does not stop the next sync from continuing past it', async () => {
    attestationPages[sepolia].push('sepolia-proofmode-page-2');

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect((await record(firstOnPage2)).status).toBe(200);
  });
});

describe('an engine that does not answer info', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const options = { adminToken: 'the-admin-secret', easScanUrl: (chain: { chain_id: number }) => easScan.urlFor(chain.chain_id) };
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-proofmode-page-1'] });
    service = await startService(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    await service.restart({ ...options, enginePath: stubEngines.failingInfo });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('starts no sync run: nothing is stored, and each chain shows the error', async () => {
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    const { chains } = (await service.request('GET', '/v1/chain/list')).body as {
      chains: { chain_id: number; synced: boolean; last_synced_at: number | null; last_sync_error: string | null }[];
    };
    for (const chain of chains.filter((listed) => listed.synced)) {
      expect(chain).toMatchObject({ last_synced_at: null, last_sync_error: expect.stringContaining('info') });
    }
    // The record route asks the engine for `info` too, so it is read with the compiled engine.
    await service.restart(options);
    expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).status).toBe(404);
  });
});

describe('an engine whose info reports another rule-set version', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-proofmode-page-1'] });
    service = await startService({
      adminToken: 'the-admin-secret',
      enginePath: stubEngines.otherRulesVersion,
      easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
    });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('is the engine a sync stores records under', async () => {
    const stub = await engineInfo(stubEngines.otherRulesVersion);
    const compiled = await engineInfo(engineBinary);

    const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } });

    expect(stub.rulesVersion).not.toBe(compiled.rulesVersion);
    expect(response.body).toMatchObject({ rules_version: stub.rulesVersion, engine_version: compiled.engineVersion });
  });
});

describe('an attestation the engine fails a whole batch on', () => {
  // The built page (fixtures README, "Built, not recorded"): Base Sepolia's ProofMode page 1, whose 2nd attestation's
  // location is a GeometryCollection nested 2,500 deep, which the engine reads but then cannot write back.
  const builtPage = 'built-base-sepolia-proofmode-page-1-deep';
  const crashing = '0xb36b521323939c8b9b713a3795b0c857856fd5d727963ca51cbf20ada1333fe9';
  const first = '0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1';
  const third = '0xf566a32ae62d4ff7a8c63624e8c27102bdf248b75964f6f0c4b9cc50214477f1';
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan(
      { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      { [baseSepolia]: [{ request: 'base-sepolia-proofmode-page-1', response: builtPage }] },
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

  test('is stored, after the batch is tried again and then sent item by item, as an engine_error record with no detail', async () => {
    const builtData = JSON.parse(recorded(`${builtPage}.json`)).data.attestations.find(
      (attestation: { id: string }) => attestation.id === crashing,
    ).data;

    const response = await record(crashing);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      location_type: null,
      geometry: null,
      location_valid: false,
      compliant: false,
      issues: [{ code: 'engine_error', field: null, detail: null }],
      data_hex: builtData,
    });
  });

  test('does not stop its neighbours from being stored normally', async () => {
    expect((await record(first)).body).toMatchObject({ location_type: 'geojson', location_valid: true });
    expect((await record(third)).body).toMatchObject({ location_type: 'geojson-point', location_valid: true });
  });
});
