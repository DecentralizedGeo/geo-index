import { afterAll, beforeAll, expect, test } from 'vitest';
import { configuredChains, type Service, startService } from '../support/service.ts';

let service: Service;
beforeAll(async () => {
  service = await startService();
});
afterAll(() => service.close());

test('the chain list holds every configured chain, synced where it has an EAS Scan endpoint', async () => {
  const response = await service.request('GET', '/v1/chain/list');

  expect(response.status).toBe(200);
  // The library's 21 chains (location-protocol-dart ChainConfig, v0.1.0), with the
  // endpoints probed in design §17 O6.
  expect((response.body as { chains: unknown[] }).chains).toMatchObject([
    { chain_id: 1, name: 'Ethereum Mainnet', testnet: false, synced: true },
    { chain_id: 10, name: 'Optimism', testnet: false, synced: true },
    { chain_id: 40, name: 'Telos', testnet: false, synced: true },
    { chain_id: 130, name: 'Unichain', testnet: false, synced: false },
    { chain_id: 137, name: 'Polygon', testnet: false, synced: true },
    { chain_id: 1868, name: 'Soneium', testnet: false, synced: true },
    { chain_id: 8453, name: 'Base', testnet: false, synced: true },
    { chain_id: 42161, name: 'Arbitrum One', testnet: false, synced: true },
    { chain_id: 42170, name: 'Arbitrum Nova', testnet: false, synced: true },
    { chain_id: 42220, name: 'Celo', testnet: false, synced: true },
    { chain_id: 57073, name: 'Ink', testnet: false, synced: true },
    { chain_id: 59144, name: 'Linea', testnet: false, synced: true },
    { chain_id: 80002, name: 'Polygon Amoy', testnet: true, synced: true },
    { chain_id: 81457, name: 'Blast', testnet: false, synced: false },
    { chain_id: 84532, name: 'Base Sepolia', testnet: true, synced: true },
    { chain_id: 421614, name: 'Arbitrum Sepolia', testnet: true, synced: false },
    { chain_id: 534351, name: 'Scroll Sepolia', testnet: true, synced: true },
    { chain_id: 534352, name: 'Scroll', testnet: false, synced: true },
    { chain_id: 763373, name: 'Ink Sepolia', testnet: true, synced: true },
    { chain_id: 11155111, name: 'Sepolia', testnet: true, synced: true },
    { chain_id: 11155420, name: 'Optimism Sepolia', testnet: true, synced: true },
  ]);
});

test('each chain is listed with its config file details, and no sync time or error before any sync run', async () => {
  const response = await service.request('GET', '/v1/chain/list');

  const chains = (response.body as { chains: unknown[] }).chains;
  expect(chains).toEqual(
    configuredChains
      .map((chain) => ({ ...chain, last_synced_at: null, last_sync_error: null }))
      .sort((a, b) => a.chain_id - b.chain_id),
  );
  expect(chains).toContainEqual({
    chain_id: 11155111,
    name: 'Sepolia',
    testnet: true,
    eas_address: '0xC2679fBD37d54388Ce493F1DB75320D236e1815e',
    schema_registry_address: '0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0',
    eas_scan_url: 'https://sepolia.easscan.org',
    explorer_url: 'https://sepolia.etherscan.io',
    synced: true,
    last_synced_at: null,
    last_sync_error: null,
  });
  // A chain with no EAS Scan endpoint is listed, not synced.
  expect(chains).toContainEqual({
    chain_id: 130,
    name: 'Unichain',
    testnet: false,
    eas_address: '0x4200000000000000000000000000000000000021',
    schema_registry_address: '0x4200000000000000000000000000000000000020',
    eas_scan_url: null,
    explorer_url: 'https://uniscan.xyz',
    synced: false,
    last_synced_at: null,
    last_sync_error: null,
  });
});

test('a restart on the same database loads the chain config again', async () => {
  const renamed = configuredChains.map((chain) =>
    chain.chain_id === 11155111 ? { ...chain, name: 'Ethereum Sepolia', explorer_url: 'https://sepolia.otterscan.io' } : chain,
  );

  await service.restart({ chains: renamed });
  const response = await service.request('GET', '/v1/chain/list');

  const chains = (response.body as { chains: { chain_id: number; name: string }[] }).chains;
  expect(chains).toHaveLength(21);
  expect(chains.find((chain) => chain.chain_id === 11155111)).toMatchObject({
    name: 'Ethereum Sepolia',
    explorer_url: 'https://sepolia.otterscan.io',
  });
});

test('a chain removed from the config is no longer synced after a restart', async () => {
  await service.restart({ chains: configuredChains.filter((chain) => chain.chain_id !== 11155111) });
  const response = await service.request('GET', '/v1/chain/list');

  const chains = (response.body as { chains: { chain_id: number; synced: boolean }[] }).chains;
  expect(chains.find((chain) => chain.chain_id === 11155111)?.synced).toBe(false);
});

test('the service refuses to start when a synced chain has no EAS Scan URL', async () => {
  const broken = configuredChains.map((chain) => (chain.chain_id === 1 ? { ...chain, eas_scan_url: null } : chain));

  await expect(startService({ chains: broken })).rejects.toThrow('chain 1 is synced but has no EAS Scan URL');
});
