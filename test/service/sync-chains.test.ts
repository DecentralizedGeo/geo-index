import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';
// The oldest attestations on Sepolia's 0x509c17cf schema, on its ProofMode schema and on Base Sepolia's.
const firstSepolia509c = '0x5a6d970ec1fedc3af5171d0b8d538ea6efafa6655d59d6d0da4564322a56e023';
const firstSepoliaProofMode = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';
const firstBaseSepoliaProofMode = '0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1';

interface ListedChain {
  chain_id: number;
  synced: boolean;
  last_synced_at: number | null;
  last_sync_error: string | null;
}

/**
 * A service on a fake EAS Scan, after discovery, with attestations on Sepolia's
 * ProofMode and 0x509c17cf schemas and on Base Sepolia's ProofMode schema.
 */
async function startWithTwoChains(): Promise<{ easScan: FakeEasScan; service: Service }> {
  const easScan = await startFakeEasScan(
    { [sepolia]: recorded('sepolia-schema-page.json'), [baseSepolia]: recorded('base-sepolia-schema-page.json') },
    {
      [sepolia]: ['sepolia-proofmode-page-1', 'sepolia-proofmode-page-2', 'sepolia-proofmode-page-3', 'sepolia-0x509c17cf-page-1'],
      [baseSepolia]: ['base-sepolia-proofmode-page-1-cut'],
    },
  );
  const service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  return { easScan, service };
}

describe('a chain whose EAS Scan endpoint answers 502', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    ({ easScan, service } = await startWithTwoChains());
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const recordStatus = async (uid: string) => (await service.request('GET', '/v1/record/{uid}', { params: { uid } })).status;
  const listedChain = async (chainId: number) =>
    ((await service.request('GET', '/v1/chain/list')).body as { chains: ListedChain[] }).chains.find((chain) => chain.chain_id === chainId);

  test('is skipped with its error recorded, and the other chains are synced', async () => {
    easScan.fail(baseSepolia);
    const startedAt = Math.floor(Date.now() / 1000);

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect(await recordStatus(firstBaseSepoliaProofMode)).toBe(404);
    expect(await listedChain(baseSepolia)).toMatchObject({ last_synced_at: null, last_sync_error: expect.stringContaining('502') });
    expect(await recordStatus(firstSepoliaProofMode)).toBe(200);
    const synced = await listedChain(sepolia);
    expect(synced).toMatchObject({ last_sync_error: null });
    expect(synced?.last_synced_at).toBeGreaterThanOrEqual(startedAt);
    expect(synced?.last_synced_at).toBeLessThanOrEqual(Math.ceil(Date.now() / 1000));
    // Unichain has no EAS Scan endpoint, so a sync run never visits it.
    expect(await listedChain(130)).toMatchObject({ synced: false, last_synced_at: null, last_sync_error: null });
  });

  test('is synced by retrying with backoff when it fails twice and then answers, and its error is cleared', async () => {
    easScan.fail(baseSepolia, 2);
    const startedAt = performance.now();

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    // It waits 1 s before the first retry and 2 s before the second.
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(2900);

    expect(await recordStatus(firstBaseSepoliaProofMode)).toBe(200);
    expect(await listedChain(baseSepolia)).toMatchObject({ last_synced_at: expect.any(Number), last_sync_error: null });
  });
});

describe('a chain a sync run does not sync', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeEach(async () => {
    ({ easScan, service } = await startWithTwoChains());
  });
  afterEach(async () => {
    await service.close();
    await easScan.close();
  });
  const listedChain = async (chainId: number) =>
    ((await service.request('GET', '/v1/chain/list')).body as { chains: ListedChain[] }).chains.find((chain) => chain.chain_id === chainId);

  test('keeps its last sync error and when it last synced, when the run is scoped to a schema the chain does not have', async () => {
    easScan.fail(baseSepolia);
    expect((await service.request('POST', '/admin/sync', { url: `/admin/sync?chain=${baseSepolia}`, headers: bearer })).status).toBe(204);
    const failed = await listedChain(baseSepolia);
    expect(failed).toMatchObject({ last_synced_at: null, last_sync_error: expect.stringContaining('502') });

    // The 0x509c17cf schema is stored on Sepolia only.
    const schema = '0x509c17cf111fe8cf0a14f96ea1273e31389dd3812a042390d30ac1ad730c8286';
    expect((await service.request('POST', '/admin/sync', { url: `/admin/sync?schema=${schema}`, headers: bearer })).status).toBe(204);

    expect(await listedChain(baseSepolia)).toEqual(failed);
    // Sepolia, the one chain the run synced, with one schema, is marked synced.
    expect(await listedChain(sepolia)).toMatchObject({ last_synced_at: expect.any(Number), last_sync_error: null });
  });

  test('is not marked synced when it has no stored schema, even with its endpoint down', async () => {
    // Optimism's endpoint, in this fake, lists no schema, so discovery stored none there.
    const optimism = 10;
    easScan.fail(optimism);

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect(await listedChain(optimism)).toMatchObject({ last_synced_at: null, last_sync_error: null });
  });
});

describe('a sync scoped', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeEach(async () => {
    ({ easScan, service } = await startWithTwoChains());
  });
  afterEach(async () => {
    await service.close();
    await easScan.close();
  });
  const recordStatus = async (uid: string) => (await service.request('GET', '/v1/record/{uid}', { params: { uid } })).status;

  test('to one chain syncs only that chain', async () => {
    const response = await service.request('POST', '/admin/sync', { url: `/admin/sync?chain=${baseSepolia}`, headers: bearer });

    expect(response.status).toBe(204);
    expect(await recordStatus(firstBaseSepoliaProofMode)).toBe(200);
    expect(await recordStatus(firstSepoliaProofMode)).toBe(404);
  });

  test('to one schema syncs only that schema, on every chain', async () => {
    // A schema UID in uppercase hex names the same schema.
    const schema = proofMode.toUpperCase().replace('0X', '0x');
    const response = await service.request('POST', '/admin/sync', { url: `/admin/sync?schema=${schema}`, headers: bearer });

    expect(response.status).toBe(204);
    expect(await recordStatus(firstSepoliaProofMode)).toBe(200);
    expect(await recordStatus(firstBaseSepoliaProofMode)).toBe(200);
    expect(await recordStatus(firstSepolia509c)).toBe(404);
  });
});
