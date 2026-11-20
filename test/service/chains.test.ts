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
  expect((response.body as { chains: unknown[] }).chains).toEqual([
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

test('a restart on the same database loads the chain config again', async () => {
  const renamed = configuredChains.map((chain) => (chain.chain_id === 11155111 ? { ...chain, name: 'Ethereum Sepolia' } : chain));

  await service.restart({ chains: renamed });
  const response = await service.request('GET', '/v1/chain/list');

  const chains = (response.body as { chains: { chain_id: number; name: string }[] }).chains;
  expect(chains).toHaveLength(21);
  expect(chains.find((chain) => chain.chain_id === 11155111)?.name).toBe('Ethereum Sepolia');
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
