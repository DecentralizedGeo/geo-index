import type pg from 'pg';
import { fetchSchemas } from './eas-scan.ts';
import { classifySchemas, engineInfo, type Schema } from './engine.ts';
import { recordSyncError } from './sync.ts';

/**
 * Discovery (design §9.1): fetches every candidate schema, page by page, from
 * each synced chain's EAS Scan endpoint, has the engine classify them as one batch, and
 * stores the indexable ones with that chain, under the engine's rule-set version.
 *
 * A run under a rule-set version other than a stored schema's (an empty one
 * included) first reclassifies that schema (ADR 0004). One that is no longer
 * indexable is kept: its records are still served and swept for revocations,
 * and sync skips it. Discovery keeps no cursor; each run reads every chain's
 * pages from the start, so a schema the old rules kept out is seen again.
 *
 * A chain whose EAS Scan endpoint is down is skipped with its error recorded as
 * its last sync error, and the other chains continue. A chain reached that
 * holds no stored schema has that error cleared. An engine that fails fails the run.
 */
export async function discoverSchemas(pool: pg.Pool, enginePath: string): Promise<void> {
  const { rulesVersion } = await engineInfo(enginePath);
  await reclassifySchemas(pool, enginePath, rulesVersion);
  const { rows: chains } = await pool.query<{ chain_id: string; eas_scan_url: string }>(
    'SELECT chain_id, eas_scan_url FROM chains WHERE synced ORDER BY chain_id',
  );
  for (const chain of chains) {
    let schemas: Schema[];
    try {
      schemas = await fetchSchemas(chain.eas_scan_url);
    } catch (error) {
      await recordSyncError(pool, chain.chain_id, error);
      continue;
    }
    const { results } = await classifySchemas(enginePath, schemas);
    for (const [i, schema] of schemas.entries()) {
      const { uid, indexable, generation, problems } = results[i];
      if (!indexable) continue;
      await pool.query(
        `INSERT INTO schemas (uid, schema_string, resolver, revocable, indexable, generation, problems, rules_version, origin)
         VALUES ($1, $2, $3, $4, true, $5, $6, $7, 'eas_scan') ON CONFLICT (uid) DO NOTHING`,
        [uid, schema.schema, schema.resolver, schema.revocable, generation, JSON.stringify(problems), rulesVersion],
      );
      await pool.query('INSERT INTO schema_chains (chain_id, uid) VALUES ($1, $2) ON CONFLICT DO NOTHING', [chain.chain_id, uid]);
    }
    // Sync skips a chain with no stored schema, so the error an earlier discovery recorded on it is cleared here. On a
    // chain that holds one, the error stays for its next sync to clear, so that discovery does not hide a sync error.
    await pool.query(
      'UPDATE chains SET last_sync_error = NULL WHERE chain_id = $1 AND NOT EXISTS (SELECT FROM schema_chains WHERE chain_id = $1)',
      [chain.chain_id],
    );
  }
}

/** Classifies again, as one batch, each stored schema last classified under another rule-set version, and stores the result. */
async function reclassifySchemas(pool: pg.Pool, enginePath: string, rulesVersion: string): Promise<void> {
  const { rows: stale } = await pool.query<{ uid: string; schema: string; resolver: string; revocable: boolean }>(
    'SELECT uid, schema_string AS schema, resolver, revocable FROM schemas WHERE rules_version IS DISTINCT FROM $1 ORDER BY uid',
    [rulesVersion],
  );
  const { results } = await classifySchemas(
    enginePath,
    stale.map(({ schema, resolver, revocable }) => ({ schema, resolver, revocable })),
  );
  await pool.query(
    `UPDATE schemas s SET indexable = n.indexable, generation = n.generation, problems = n.problems, rules_version = $2
     FROM jsonb_to_recordset($1::jsonb) AS n(uid text, indexable boolean, generation text, problems jsonb)
     WHERE s.uid = n.uid`,
    [JSON.stringify(results), rulesVersion],
  );
}
