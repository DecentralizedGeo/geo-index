import type pg from 'pg';
import { type Attestation, attestationPageSize, type Cursor, fetchAttestationPage } from './eas-scan.ts';
import { processAttestations } from './engine.ts';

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
 * records when it last synced and clears its error.
 */
export async function syncAttestations(pool: pg.Pool, enginePath: string, scope: SyncScope): Promise<void> {
  const { rows: chains } = await pool.query<{ chain_id: string; eas_scan_url: string }>(
    'SELECT chain_id, eas_scan_url FROM chains WHERE synced AND ($1::bigint IS NULL OR chain_id = $1) ORDER BY chain_id',
    [scope.chain ?? null],
  );
  for (const chain of chains) {
    try {
      await syncChain(pool, enginePath, chain, scope.schema ?? null);
      await pool.query('UPDATE chains SET last_synced_at = now(), last_sync_error = NULL WHERE chain_id = $1', [chain.chain_id]);
    } catch (error) {
      await pool.query('UPDATE chains SET last_sync_error = $2 WHERE chain_id = $1', [chain.chain_id, (error as Error).message]);
    }
  }
}

/** Syncs every stored schema on one chain, or only the given one. */
async function syncChain(
  pool: pg.Pool,
  enginePath: string,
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
      cursor = await storePage(pool, enginePath, schema, page);
      if (page.length < attestationPageSize) break;
    }
  }
}

/** Processes one page and stores its records and the cursor after it; returns that cursor. */
async function storePage(
  pool: pg.Pool,
  enginePath: string,
  schema: { chain_id: string; uid: string; schema_string: string },
  page: Attestation[],
): Promise<Cursor> {
  const { info, results } = await processAttestations(
    enginePath,
    page.map((attestation) => ({ schema: schema.schema_string, data: attestation.data, time: attestation.time })),
  );
  // Node carries the engine's result to the database unchanged. An EAS Scan offchain record takes its endpoint's
  // chain; Node raises chain_mismatch when its signed domain names another (ADR 0005).
  const records = page.map((attestation, i) => {
    const { domainChainId, issues } = results[i];
    const mismatch = domainChainId !== undefined && domainChainId !== Number(schema.chain_id);
    return {
      ...attestation,
      ...results[i].base,
      ...results[i],
      issues: mismatch ? [...issues, { code: 'chain_mismatch', field: null, detail: String(domainChainId) }] : issues,
    };
  });
  const last = page[page.length - 1];
  await pool.query(
    `WITH page AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(
         id text, attester text, recipient text, "refUID" text, revocable boolean,
         "revocationTime" bigint, "expirationTime" bigint, time bigint, txid text, data text,
         lp_version text, srs text, location_type text, location jsonb, "eventTimestamp" text, "eventTime" bigint, extras jsonb,
         geometry jsonb, "sourceSrid" integer, "locationValid" boolean, compliant boolean, issues jsonb,
         "dataHex" text, "signedPackage" text)
     ),
     stored AS (
       INSERT INTO records (chain_id, uid, schema_uid, type, source, attester, recipient, time, expiration_time,
         revocation_time, ref_uid, revocable, tx_hash, lp_version, srs, location_type, location, event_timestamp, event_time,
         extras, geom,
         source_srid, data_hex, signed_package, signature_status, location_valid, compliant, issues, engine_version,
         rules_version)
       -- EAS Scan gives an offchain attestation an empty txid (design §4). Its signature is not verified in v1.
       SELECT $2, id, $3, CASE WHEN txid = '' THEN 'offchain' ELSE 'onchain' END, 'eas_scan', lower(attester),
         lower(recipient), to_timestamp(time), to_timestamp(nullif("expirationTime", 0)),
         to_timestamp(nullif("revocationTime", 0)), "refUID", revocable, nullif(txid, ''), lp_version, srs,
         location_type, location, "eventTimestamp", to_timestamp("eventTime"), extras,
         ST_SetSRID(ST_GeomFromGeoJSON(geometry), 4326), "sourceSrid",
         coalesce("dataHex", data), "signedPackage", CASE WHEN txid = '' THEN 'not_verified' END, "locationValid",
         compliant, issues, $4, $5
       FROM page
       ON CONFLICT (chain_id, uid) DO NOTHING
     )
     INSERT INTO sync_state (chain_id, schema_uid, cursor_time, cursor_id) VALUES ($2, $3, to_timestamp($6), $7)
     ON CONFLICT (chain_id, schema_uid) DO UPDATE SET cursor_time = excluded.cursor_time, cursor_id = excluded.cursor_id`,
    [JSON.stringify(records), schema.chain_id, schema.uid, info.engineVersion, info.rulesVersion, last.timeCreated, last.id],
  );
  return { time: last.timeCreated, id: last.id };
}
