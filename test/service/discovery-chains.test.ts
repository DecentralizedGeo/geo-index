import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const optimism = 10;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The ProofMode schema, listed on both Sepolia's and Optimism's schema pages.
const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';

interface ListedChain {
  chain_id: number;
  last_synced_at: number | null;
  last_sync_error: string | null;
}

describe('discovery on a chain whose EAS Scan endpoint answers 502', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({
      [sepolia]: recorded('sepolia-schema-page.json'),
      [optimism]: recorded('optimism-schema-page.json'),
    });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const schemaChains = async () =>
    ((await service.request('GET', '/v1/schema/{uid}', { params: { uid: proofMode } })).body as { chains: number[] }).chains;
  const listedChain = async (chainId: number) =>
    ((await service.request('GET', '/v1/chain/list')).body as { chains: ListedChain[] }).chains.find((chain) => chain.chain_id === chainId);

  test('skips that chain with its error shown, and discovers the other chains', async () => {
    easScan.fail(sepolia);

    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);

    expect(await schemaChains()).toEqual([optimism]);
    expect(await listedChain(sepolia)).toMatchObject({ last_synced_at: null, last_sync_error: expect.stringContaining('502') });
  });

  test('discovers that chain by retrying with backoff when it fails twice and then answers', async () => {
    easScan.fail(sepolia, 2);
    const startedAt = performance.now();

    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);

    // It waits 1 s before the first retry and 2 s before the second.
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(2900);
    expect(await schemaChains()).toEqual([optimism, sepolia]);
  });
});

describe('a discovery error on a chain with no stored schema', () => {
  // Base Sepolia, whose schema page the fake answers empty here: sync skips a chain with no stored schema, so only
  // discovery can clear the error it showed.
  const baseSepolia = 84532;
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const listedChain = async (chainId: number) =>
    ((await service.request('GET', '/v1/chain/list')).body as { chains: ListedChain[] }).chains.find((chain) => chain.chain_id === chainId);

  test('is cleared by the next discovery that reaches the chain', async () => {
    easScan.fail(baseSepolia);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect(await listedChain(baseSepolia)).toMatchObject({ last_sync_error: expect.stringContaining('502') });
    easScan.fail(baseSepolia, 0);

    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);

    expect(await listedChain(baseSepolia)).toMatchObject({ last_synced_at: null, last_sync_error: null });
  });

  test('stays, on a chain that holds a stored schema, as the sync error it may be, for the next sync to clear', async () => {
    // Sepolia's schemas are stored by the discoveries above; a sync that cannot reach its endpoint shows the error.
    easScan.fail(sepolia);
    expect((await service.request('POST', '/admin/sync', { headers: bearer, url: `/admin/sync?chain=${sepolia}` })).status).toBe(204);
    easScan.fail(sepolia, 0);

    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);

    expect(await listedChain(sepolia)).toMatchObject({ last_sync_error: expect.stringContaining('502') });
  });
});
