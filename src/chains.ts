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
  synced: boolean;
}

/** Reads config/chains.json. */
export function readChainConfig(): ChainConfig[] {
  return JSON.parse(readFileSync(new URL('../config/chains.json', import.meta.url), 'utf8'));
}

/** Writes every configured chain into the chains table. */
export async function loadChains(pool: pg.Pool, chains: ChainConfig[]): Promise<void> {
  for (const chain of chains) {
    await pool.query(
      `INSERT INTO chains (chain_id, name, testnet, eas_address, schema_registry_address, eas_scan_url, synced)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (chain_id) DO UPDATE SET name = $2, testnet = $3, eas_address = $4,
         schema_registry_address = $5, eas_scan_url = $6, synced = $7`,
      [chain.chain_id, chain.name, chain.testnet, chain.eas_address, chain.schema_registry_address, chain.eas_scan_url, chain.synced],
    );
  }
}
