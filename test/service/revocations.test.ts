import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

// No attestation on an indexable schema has been revoked, so the fake reports
// revocations built from recorded Base Sepolia ProofMode attestations (fixtures
// README, "Built revocations").
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
const proofModePages = ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'];

type Body = Record<string, unknown>;

/** Waits into the next whole second, so that a time stamped after it is later than one stamped before. */
const nextSecond = () => setTimeout(1000 - (Date.now() % 1000) + 10);

describe('a revocation of a stored attestation', () => {
  const revoked = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
  const revocationTime = 1795100000;
  const pages = { [baseSepolia]: [...proofModePages] as (string | { request: string; response: string })[] };
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') }, pages);
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = async (uid: string) => (await service.request('GET', '/v1/record/{uid}', { params: { uid } })).body as Body;

  test('reaches its record on the next sync', async () => {
    const before = await record(revoked);
    expect(before.revocation_time).toBeNull();

    pages[baseSepolia].push({ request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' });
    await nextSecond();
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    const after = await record(revoked);
    expect(after.revocation_time).toBe(revocationTime);
    expect(after.updated_at).toBeGreaterThan(before.updated_at as number);
  });

  // Revocations EAS Scan indexed after the last sweep passed their time: one exactly an
  // overlap (an hour) before the cursor, an offchain attestation's; one in the cursor's own second.
  const atOverlapBoundary = '0x52950aaf43a908fbe4d71a26f535e8e1a53b8db3542eeca5dff64ff47c8de7fb';
  const inCursorSecond = '0x0efc0fd667cc4577f7af029a2a14c3cd569c19271817dfb0c14e8891ce91a832';

  test('reaches a record when EAS Scan reports it late, back to the overlap before the cursor', async () => {
    pages[baseSepolia].push('base-sepolia-revocations-overlap');
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect((await record(atOverlapBoundary)).revocation_time).toBe(revocationTime - 3600);
    expect((await record(inCursorSecond)).revocation_time).toBe(revocationTime);
  });

  test('is not changed by a second sweep over the overlap', async () => {
    const before = await Promise.all([revoked, atOverlapBoundary, inCursorSecond].map(record));
    await nextSecond();
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect(await Promise.all([revoked, atOverlapBoundary, inCursorSecond].map(record))).toEqual(before);
  });
});

describe('more revocations than a page holds', () => {
  // The fake reports 30 revocations, then one more in the 30th's second.
  const onSecondPage = '0x91b0925813b81dcf6cc4c04de971dcb2d1ca3aa61dd0c5d4b736b0fbfc39b1ec';
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan(
      { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      {
        [baseSepolia]: [
          ...proofModePages,
          { request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-page-1' },
          'base-sepolia-revocations-page-2',
        ],
      },
    );
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('all reach their records in one sync', async () => {
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    const record = (await service.request('GET', '/v1/record/{uid}', { params: { uid: onSecondPage } })).body as Body;
    expect(record.revocation_time).toBe(1795001740);
  });
});
