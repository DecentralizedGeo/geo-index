import type pg from 'pg';
import { fetchSchemaPage } from './eas-scan.ts';
import { classifySchemas } from './engine.ts';

/**
 * Discovery (design §9.1): fetches a page of candidate schemas from each synced
 * chain's EAS Scan endpoint, has the engine classify them as one batch, and
 * stores the indexable ones with that chain.
 */
export async function discoverSchemas(pool: pg.Pool, enginePath: string): Promise<void> {
  const { rows: chains } = await pool.query<{ chain_id: number; eas_scan_url: string }>(
    'SELECT chain_id, eas_scan_url FROM chains WHERE synced ORDER BY chain_id',
  );
  for (const chain of chains) {
    const page = await fetchSchemaPage(chain.eas_scan_url);
    const { results } = await classifySchemas(enginePath, page);
    for (const [i, schema] of page.entries()) {
      const { uid, indexable, generation, problems } = results[i];
      if (!indexable) continue;
      await pool.query(
        `INSERT INTO schemas (uid, schema_string, resolver, revocable, indexable, generation, problems, origin)
         VALUES ($1, $2, $3, $4, true, $5, $6, 'eas_scan') ON CONFLICT (uid) DO NOTHING`,
        [uid, schema.schema, schema.resolver, schema.revocable, generation, JSON.stringify(problems)],
      );
      await pool.query('INSERT INTO schema_chains (chain_id, uid) VALUES ($1, $2) ON CONFLICT DO NOTHING', [chain.chain_id, uid]);
    }
  }
}
