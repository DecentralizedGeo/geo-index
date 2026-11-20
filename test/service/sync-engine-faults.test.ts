import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { engineBinary, markedAttestation, stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The first attestations on Sepolia's recorded ProofMode pages 1 and 2.
const firstOnPage1 = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';
const firstOnPage2 = '0x3948e22fb477491b578bda4f92e32db4eac06db29bd522d93b775f72b59e74d2';

describe('an attestation the engine faults on', () => {
  // The fake answers only the pages recorded here, so a test can add one.
  const attestationPages = { [sepolia]: ['sepolia-proofmode-page-1'] };
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, attestationPages);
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

  test('is stored as an engine_error record, and the rest of its page normally', async () => {
    const faulted = await record(markedAttestation);
    expect(faulted.status).toBe(200);
    expect(faulted.body).toMatchObject({
      uid: markedAttestation,
      chain_id: sepolia,
      lp_version: null,
      srs: null,
      location_type: null,
      location: null,
      geometry: null,
      source_srid: null,
      location_valid: false,
      compliant: false,
      issues: ['engine_error'],
    });

    expect((await record(firstOnPage1)).body).toMatchObject({ location_type: 'geojson', location_valid: true, issues: ['unknown_lp_version'] });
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
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-proofmode-page-1'] });
    const options = { adminToken: 'the-admin-secret', easScanUrl: (chain: { chain_id: number }) => easScan.urlFor(chain.chain_id) };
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

    expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).status).toBe(404);
    const { chains } = (await service.request('GET', '/v1/chain/list')).body as {
      chains: { chain_id: number; synced: boolean; last_synced_at: number | null; last_sync_error: string | null }[];
    };
    for (const chain of chains.filter((listed) => listed.synced)) {
      expect(chain).toMatchObject({ last_synced_at: null, last_sync_error: expect.stringContaining('info') });
    }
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
