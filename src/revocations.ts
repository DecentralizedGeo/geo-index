import type pg from 'pg';
import { type Cursor, fetchRevocationPage, type Revocation, revocationPageSize } from './eas-scan.ts';

/**
 * How far before its cursor, in seconds, each sweep starts, to pick up a
 * revocation EAS Scan indexed late (design §9.2, the builder's choice).
 */
const overlapSeconds = 3600;

/**
 * The revocation sweep (design §9.2): asks the chain's EAS Scan for the
 * revocations of attestations on its stored schemas, from an overlap before the
 * chain's revocation cursor, and sets each matching record's revocation time,
 * whatever its type. Each page's records and the cursor after it are stored in
 * one statement.
 */
export async function sweepRevocations(pool: pg.Pool, chain: { chain_id: string; eas_scan_url: string }): Promise<void> {
  const { rows: schemas } = await pool.query<{ uid: string }>('SELECT uid FROM schema_chains WHERE chain_id = $1 ORDER BY uid', [
    chain.chain_id,
  ]);
  const {
    rows: [{ cursor_time }],
  } = await pool.query<{ cursor_time: string | null }>(
    'SELECT extract(epoch FROM revocation_cursor_time)::bigint AS cursor_time FROM chains WHERE chain_id = $1',
    [chain.chain_id],
  );
  // EAS writes 0 for an attestation that is not revoked, so the sweep never starts before 1.
  let cursor: Cursor = { time: Math.max(Number(cursor_time ?? 0) - overlapSeconds, 1), id: '' };
  const schemaUids = schemas.map(({ uid }) => uid);
  for (;;) {
    const page = await fetchRevocationPage(chain.eas_scan_url, schemaUids, cursor);
    if (page.length > 0) cursor = await storeRevocations(pool, chain.chain_id, page);
    if (page.length < revocationPageSize) break;
  }
}

/** Sets the revocation time of each record on the page, and the chain's cursor after it; returns that cursor. */
async function storeRevocations(pool: pg.Pool, chainId: string, page: Revocation[]): Promise<Cursor> {
  const last = page[page.length - 1];
  await pool.query(
    `WITH revoked AS (
       UPDATE records r SET revocation_time = to_timestamp(p."revocationTime"), updated_at = now()
       FROM jsonb_to_recordset($1::jsonb) AS p(id text, "revocationTime" bigint)
       -- A revocation applied again changes nothing, so it does not move updated_at (design §8).
       WHERE r.chain_id = $2 AND r.uid = p.id AND r.revocation_time IS DISTINCT FROM to_timestamp(p."revocationTime")
     )
     UPDATE chains SET revocation_cursor_time = to_timestamp($3) WHERE chain_id = $2`,
    [JSON.stringify(page), chainId, last.revocationTime],
  );
  return { time: last.revocationTime, id: last.id };
}
