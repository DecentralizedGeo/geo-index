import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { stubEngines, unindexableUnderLaterRuleSet as proofMode } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, type ServiceOptions, startService } from '../support/service.ts';

// A rule-set version change (ADR 0004; design §9.1), told by the later-rule-set
// stub engine, under which Base Sepolia's ProofMode schema is no longer indexable.
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The first ProofMode attestations on Base Sepolia's recorded pages 1 and 2.
const firstOnPage1 = '0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1';
// The attestation on page 1 that base-sepolia-revocations-one.json reports revoked.
const revoked = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
const firstOnPage2 = '0xeb11bac9232dfbc30e2fe5de1ec364bd0efa14be67f761913f3ed0be21bd6eec';

interface ListedSchema {
  uid: string;
  indexable: boolean;
  generation: string | null;
  rules_version: string;
}

describe('a discovery run under a later rule set', () => {
  const pages = { [baseSepolia]: ['base-sepolia-proofmode-page-1'] as (string | { request: string; response: string })[] };
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    // Base Sepolia's 5 location schemas, and the first page of 30 ProofMode attestations, stored under the current rule set.
    easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') }, pages);
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    service = await startService(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    await service.restart({ ...options, enginePath: stubEngines.laterRuleSet });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('reclassifies every stored schema, as the schema list shows', async () => {
    const { rulesVersion } = await engineInfo(stubEngines.laterRuleSet);

    const response = await service.request('GET', '/v1/schema/list');
    const schemas = (response.body as { schemas: ListedSchema[] }).schemas;

    expect(schemas).toHaveLength(5);
    for (const schema of schemas) expect(schema.rules_version).toBe(rulesVersion);
    expect(schemas.filter((schema) => !schema.indexable)).toEqual([expect.objectContaining({ uid: proofMode, generation: null })]);
  });

  test('keeps serving a schema that is no longer indexable, with its records', async () => {
    const schema = await service.request('GET', '/v1/schema/{uid}', { params: { uid: proofMode } });
    const record = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } });

    expect(schema).toMatchObject({ status: 200, body: { indexable: false, record_count: 30 } });
    expect(record).toMatchObject({ status: 200, body: { schema_uid: proofMode } });
  });

  test('does not sync a new attestation on a schema that is no longer indexable', async () => {
    pages[baseSepolia].push('base-sepolia-proofmode-page-2');
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    const record = await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage2 } });
    expect(record.status).toBe(404);
  });

  test('still applies a revocation of a record on a schema that is no longer indexable', async () => {
    // A BUILT revocation of the ProofMode attestation 0x7557cd0f… (fixtures README, "Built revocations"), swept by a
    // sync of that schema alone.
    pages[baseSepolia].push({ request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' });
    const synced = await service.request('POST', '/admin/sync', { headers: bearer, url: `/admin/sync?schema=${proofMode}` });

    const record = await service.request('GET', '/v1/record/{uid}', { params: { uid: revoked } });
    expect(synced.status).toBe(204);
    expect(record.body).toMatchObject({ revocation_time: 1795100000 });
  });
});

describe('a discovery run under a new rule set after one that kept a schema out', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') });
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    // Discovered first under the later-rule-set stub, which keeps ProofMode out, then under the compiled engine.
    service = await startService({ ...options, enginePath: stubEngines.laterRuleSet });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('GET', '/v1/schema/{uid}', { params: { uid: proofMode } })).status).toBe(404);
    await service.restart(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('finds the schema the old rules kept out, from the start of discovery', async () => {
    const response = await service.request('GET', '/v1/schema/{uid}', { params: { uid: proofMode } });

    expect(response).toMatchObject({ status: 200, body: { indexable: true, chains: [baseSepolia] } });
  });
});
