import type pg from 'pg';
import { type Attestation, attestationPageSize, type Cursor, fetchAttestationPage } from './eas-scan.ts';
import { engineInfo, type InfoResult, type ProcessError, processAttestations } from './engine.ts';

/** Which part of the index a sync run covers: every synced chain and stored schema, or only those named. */
export interface SyncScope {
  chain?: number;
  /** A schema UID in lowercase hex, as stored. */
  schema?: string;
}

/**
 * Sync (design §9.2): for each stored schema on each synced chain, fetches the
 * attestations after its cursor page by page until a page is short. The engine
 * processes each page as one batch; a record for every attestation, keyed by
 * chain and UID (ADR 0005), and the advanced cursor are stored in one statement,
 * so that both commit together or neither does.
 *
 * A chain that fails, such as one whose EAS Scan endpoint is down, is skipped
 * with its error recorded, and the other chains continue. A chain that finishes
 * records when it last synced and clears its error. A run whose engine does not
 * answer `info` syncs no chain, and records the error on each.
 */
export async function syncAttestations(pool: pg.Pool, enginePath: string, scope: SyncScope): Promise<void> {
  const { rows: chains } = await pool.query<{ chain_id: string; eas_scan_url: string }>(
    'SELECT chain_id, eas_scan_url FROM chains WHERE synced AND ($1::bigint IS NULL OR chain_id = $1) ORDER BY chain_id',
    [scope.chain ?? null],
  );
  let info: InfoResult;
  try {
    info = await engineInfo(enginePath);
  } catch (error) {
    // A run whose engine does not answer `info` does not start (ADR 0003), so that
    // a broken engine cannot fill the index with `engine_error` records.
    for (const chain of chains) await recordSyncError(pool, chain.chain_id, error);
    return;
  }
  for (const chain of chains) {
    try {
      await syncChain(pool, enginePath, info, chain, scope.schema ?? null);
      await pool.query('UPDATE chains SET last_synced_at = now(), last_sync_error = NULL WHERE chain_id = $1', [chain.chain_id]);
    } catch (error) {
      await recordSyncError(pool, chain.chain_id, error);
    }
  }
}

async function recordSyncError(pool: pg.Pool, chainId: string, error: unknown): Promise<void> {
  await pool.query('UPDATE chains SET last_sync_error = $2 WHERE chain_id = $1', [chainId, (error as Error).message]);
}

/** Syncs every stored schema on one chain, or only the given one. */
async function syncChain(
  pool: pg.Pool,
  enginePath: string,
  info: InfoResult,
  chain: { chain_id: string; eas_scan_url: string },
  schemaUid: string | null,
): Promise<void> {
  const { rows: schemas } = await pool.query<{
    chain_id: string;
    uid: string;
    schema_string: string;
    cursor_time: string | null;
    cursor_id: string | null;
  }>(
    `SELECT sc.chain_id, s.uid, s.schema_string,
       extract(epoch FROM st.cursor_time)::bigint AS cursor_time, st.cursor_id
     FROM schema_chains sc
     JOIN schemas s ON s.uid = sc.uid
     LEFT JOIN sync_state st ON st.chain_id = sc.chain_id AND st.schema_uid = sc.uid
     WHERE sc.chain_id = $1 AND ($2::text IS NULL OR sc.uid = $2)
     ORDER BY s.uid`,
    [chain.chain_id, schemaUid],
  );
  for (const schema of schemas) {
    let cursor: Cursor = { time: Number(schema.cursor_time ?? 0), id: schema.cursor_id ?? '' };
    for (;;) {
      const page = await fetchAttestationPage(chain.eas_scan_url, schema.uid, cursor);
      if (page.length === 0) break;
      cursor = await storePage(pool, enginePath, info, schema, page);
      if (page.length < attestationPageSize) break;
    }
  }
}

/**
 * Processes one page and stores its records, under the run's engine and rule-set
 * versions, and the cursor after it; returns that cursor.
 */
async function storePage(
  pool: pg.Pool,
  enginePath: string,
  info: InfoResult,
  schema: { chain_id: string; uid: string; schema_string: string },
  page: Attestation[],
): Promise<Cursor> {
  const { results } = await processAttestations(
    enginePath,
    page.map((attestation) => ({ schema: schema.schema_string, data: attestation.data })),
  );
  // Node carries the engine's result to the database unchanged.
  const records = page.map((attestation, i) => {
    const result = results[i];
    return 'error' in result ? { ...attestation, ...engineErrorRecord(attestation, result) } : { ...attestation, ...result.base, ...result };
  });
  const last = page[page.length - 1];
  await pool.query(
    `WITH page AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(
         id text, attester text, recipient text, "refUID" text, revocable boolean,
         "revocationTime" bigint, "expirationTime" bigint, time bigint,
         lp_version text, srs text, location_type text, location jsonb,
         geometry jsonb, "sourceSrid" integer, "locationValid" boolean, compliant boolean, issues jsonb, data_hex text)
     ),
     stored AS (
       INSERT INTO records (chain_id, uid, schema_uid, type, source, attester, recipient, time, expiration_time,
         revocation_time, ref_uid, revocable, lp_version, srs, location_type, location, geom, source_srid,
         location_valid, compliant, issues, data_hex, engine_version, rules_version)
       SELECT $2, id, $3, 'onchain', 'eas_scan', attester, recipient, to_timestamp(time),
         to_timestamp(nullif("expirationTime", 0)), to_timestamp(nullif("revocationTime", 0)), "refUID", revocable,
         lp_version, srs, location_type, location, ST_SetSRID(ST_GeomFromGeoJSON(geometry), 4326), "sourceSrid",
         "locationValid", compliant, issues, data_hex, $4, $5
       FROM page
       ON CONFLICT (chain_id, uid) DO NOTHING
     )
     INSERT INTO sync_state (chain_id, schema_uid, cursor_time, cursor_id) VALUES ($2, $3, to_timestamp($6), $7)
     ON CONFLICT (chain_id, schema_uid) DO UPDATE SET cursor_time = excluded.cursor_time, cursor_id = excluded.cursor_id`,
    [JSON.stringify(records), schema.chain_id, schema.uid, info.engineVersion, info.rulesVersion, last.timeCreated, last.id],
  );
  return { time: last.timeCreated, id: last.id };
}

/**
 * What is stored for an attestation the engine faulted on (ADR 0003; design
 * §7.1): no base fields or geometry, both flags false, and one `engine_error`
 * issue whose detail is the engine's error code. Its raw data is filed by its
 * type; every attestation sync stores is onchain, so into `data_hex`.
 */
function engineErrorRecord(attestation: Attestation, fault: ProcessError) {
  return {
    locationValid: false,
    compliant: false,
    issues: [{ code: 'engine_error', field: null, detail: fault.error.code }],
    data_hex: attestation.data,
  };
}
