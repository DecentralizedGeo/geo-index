import { readFileSync } from 'node:fs';
import type pg from 'pg';

/** One entry of config/chains.json, the single source of chain details (design §8, §17 O6). */
export interface ChainConfig {
  chain_id: number;
  name: string;
  testnet: boolean;
  eas_address: string;
  schema_registry_address: string;
  eas_scan_url: string | null;
  /**
   * The chain's block explorer, for links from a `tx_hash`: the first explorer the
   * chain registry (ethereum-lists/chains, chainid.network) listed on 2026-11-20.
   */
  explorer_url: string;
  synced: boolean;
}

/** Reads config/chains.json. */
export function readChainConfig(): ChainConfig[] {
  return JSON.parse(readFileSync(new URL('../config/chains.json', import.meta.url), 'utf8'));
}

/** Refuses a chain config that marks a chain synced but gives it no EAS Scan URL. */
export function checkChainConfig(chains: ChainConfig[]): void {
  for (const chain of chains) {
    if (chain.synced && !chain.eas_scan_url) throw new Error(`config/chains.json: chain ${chain.chain_id} is synced but has no EAS Scan URL`);
  }
}

/**
 * Writes every configured chain into the chains table. A chain no longer in
 * the config keeps its row, since records may refer to it, but is no longer synced.
 */
export async function loadChains(pool: pg.Pool, chains: ChainConfig[]): Promise<void> {
  for (const chain of chains) {
    await pool.query(
      `INSERT INTO chains (chain_id, name, testnet, eas_address, schema_registry_address, eas_scan_url, explorer_url, synced)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (chain_id) DO UPDATE SET name = $2, testnet = $3, eas_address = $4,
         schema_registry_address = $5, eas_scan_url = $6, explorer_url = $7, synced = $8`,
      [
        chain.chain_id, chain.name, chain.testnet, chain.eas_address, chain.schema_registry_address,
        chain.eas_scan_url, chain.explorer_url, chain.synced,
      ],
    );
  }
  await pool.query('UPDATE chains SET synced = false WHERE NOT (chain_id = ANY($1))', [chains.map((chain) => chain.chain_id)]);
}
