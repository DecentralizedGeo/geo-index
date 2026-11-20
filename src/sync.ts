import type pg from 'pg';
import { type Attestation, type Cursor, fetchAttestationPage } from './eas-scan.ts';
import { engineInfo, type InfoResult, type ProcessResult, processAttestations } from './engine.ts';
import { sweepRevocations } from './revocations.ts';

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
 * records when it last synced and clears its error. A chain with no stored
 * schema in the run's scope is not synced, so neither is recorded on it. A run whose engine does not
 * answer `info` syncs no chain, and records the error on each.
 */
export async function syncAttestations(pool: pg.Pool, enginePath: string, scope: SyncScope): Promise<void> {
  const { rows: chains } = await pool.query<{ chain_id: string; eas_scan_url: string }>(
    'SELECT chain_id, eas_scan_url FROM chains WHERE synced AND ($1::bigint IS NULL OR chain_id = $1) ORDER BY chain_id',
    [scope.chain ?? null],
  );
  const info = await infoBeforeRun(pool, enginePath, chains);
  if (info === undefined) return;
  for (const chain of chains) {
    try {
      if (!(await syncChain(pool, enginePath, info, chain, scope.schema ?? null))) continue;
      await sweepRevocations(pool, chain);
      await pool.query('UPDATE chains SET last_synced_at = now(), last_sync_error = NULL WHERE chain_id = $1', [chain.chain_id]);
    } catch (error) {
      await recordSyncError(pool, chain.chain_id, error);
    }
  }
}

/**
 * Asks the engine for `info` before a sync or reprocess run. A run whose engine
 * does not answer does not start (ADR 0003), so that a broken engine cannot fill
 * the index with `engine_error` records: the error is recorded on each of the
 * given chains, and nothing is returned.
 */
export async function infoBeforeRun(
  pool: pg.Pool,
  enginePath: string,
  chains: { chain_id: string }[],
): Promise<InfoResult | undefined> {
  try {
    return await engineInfo(enginePath);
  } catch (error) {
    for (const chain of chains) await recordSyncError(pool, chain.chain_id, error);
    return undefined;
  }
}

/** Records a chain's error as its last sync error, which `GET /v1/chain/list` shows. */
export async function recordSyncError(pool: pg.Pool, chainId: string, error: unknown): Promise<void> {
  await pool.query('UPDATE chains SET last_sync_error = $2 WHERE chain_id = $1', [chainId, (error as Error).message]);
}

/**
 * Syncs every stored indexable schema on one chain, or only the given one;
 * returns whether the chain had any stored schema in scope, indexable or not,
 * since the revocation sweep still covers a schema a later rule set no longer
 * finds indexable (ADR 0004).
 */
async function syncChain(
  pool: pg.Pool,
  enginePath: string,
  info: InfoResult,
  chain: { chain_id: string; eas_scan_url: string },
  schemaUid: string | null,
): Promise<boolean> {
  const { rows: schemas } = await pool.query<{
    chain_id: string;
    uid: string;
    schema_string: string;
    indexable: boolean;
    cursor_time: string | null;
    cursor_id: string | null;
  }>(
    `SELECT sc.chain_id, s.uid, s.schema_string, s.indexable,
       extract(epoch FROM st.cursor_time)::bigint AS cursor_time, st.cursor_id
     FROM schema_chains sc
     JOIN schemas s ON s.uid = sc.uid
     LEFT JOIN sync_state st ON st.chain_id = sc.chain_id AND st.schema_uid = sc.uid
     WHERE sc.chain_id = $1 AND ($2::text IS NULL OR sc.uid = $2)
     ORDER BY s.uid`,
    [chain.chain_id, schemaUid],
  );
  for (const schema of schemas) {
    if (!schema.indexable) continue;
    let cursor: Cursor = { time: Number(schema.cursor_time ?? 0), id: schema.cursor_id ?? '' };
    for (;;) {
      const { attestations, size } = await fetchAttestationPage(chain.eas_scan_url, schema.uid, cursor);
      if (attestations.length === 0) break;
      cursor = await storePage(pool, enginePath, info, schema, attestations);
      if (attestations.length < size) break;
    }
  }
  return schemas.length > 0;
}

/**
 * Processes one page and stores its records, under the run's engine and rule-set
 * versions, and the cursor after it; returns that cursor. When Postgres refuses
 * the page, each record is stored alone with the cursor at it, and one it
 * refuses is stored as an `engine_error` record in its place, so that one
 * attestation cannot block its schema.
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
    page.flatMap(({ data, time }) => (data === null ? [] : [{ schema: schema.schema_string, data, time }])),
  );
  const processed = results.values();
  // Node carries the engine's result to the database unchanged. An EAS Scan offchain record takes its endpoint's
  // chain; Node raises chain_mismatch when its signed domain names another (ADR 0005). An attestation EAS Scan
  // could not return the data of goes to no engine: Node stores it with unfetchable_data (design §9.2).
  const records = page.map((attestation) => {
    const result = attestation.data === null ? unfetchable : processed.next().value!;
    if ('error' in result) return { ...attestation, ...engineErrorRecord(result.error.code) };
    return { ...attestation, ...result.base, ...withChainCheck(result, schema.chain_id) };
  });
  const last = page[page.length - 1];
  try {
    await storeRecords(pool, info, schema, records, last);
  } catch {
    for (const [i, record] of records.entries()) {
      try {
        await storeRecords(pool, info, schema, [record], page[i]);
      } catch {
        await storeRecords(pool, info, schema, [{ ...page[i], ...engineErrorRecord(null) }], page[i]);
      }
    }
  }
  return { time: last.timeCreated, id: last.id };
}

/** Stores records, and the cursor at the given attestation, in one statement. */
async function storeRecords(
  pool: pg.Pool,
  info: InfoResult,
  schema: { chain_id: string; uid: string },
  records: object[],
  cursorAt: Attestation,
): Promise<void> {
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
         -- Where the engine gave none back, the raw data is filed by type: onchain in data_hex, offchain in signed_package.
         coalesce("dataHex", CASE WHEN txid <> '' THEN data END), coalesce("signedPackage", CASE WHEN txid = '' THEN data END),
         CASE WHEN txid = '' THEN 'not_verified' END, "locationValid",
         compliant, issues, $4, $5
       FROM page
       ON CONFLICT (chain_id, uid) DO NOTHING
     )
     INSERT INTO sync_state (chain_id, schema_uid, cursor_time, cursor_id) VALUES ($2, $3, to_timestamp($6), $7)
     ON CONFLICT (chain_id, schema_uid) DO UPDATE SET cursor_time = excluded.cursor_time, cursor_id = excluded.cursor_id`,
    [JSON.stringify(records), schema.chain_id, schema.uid, info.engineVersion, info.rulesVersion, cursorAt.timeCreated, cursorAt.id],
  );
}

/**
 * The engine's result for a record on the given chain, with `chain_mismatch`
 * raised when a signed package's domain names another chain (ADR 0005).
 */
export function withChainCheck(result: ProcessResult, chainId: string): ProcessResult {
  const { domainChainId, issues } = result;
  const mismatch = domainChainId !== undefined && domainChainId !== Number(chainId);
  return { ...result, issues: mismatch ? [...issues, { code: 'chain_mismatch', field: null, detail: String(domainChainId) }] : issues };
}

/** The result an unfetchable attestation is stored with, the same shape as an undecodable one's (design §9.2). */
const unfetchable: ProcessResult = {
  base: { lp_version: null, srs: null, location_type: null, location: null },
  eventTimestamp: null,
  eventTime: null,
  extras: {},
  geometry: null,
  sourceSrid: null,
  locationValid: false,
  compliant: false,
  issues: [{ code: 'unfetchable_data', field: null, detail: null }],
};

/**
 * What is stored for an attestation the engine faulted on (ADR 0003; design
 * §7.1), or whose record Postgres refused: no base fields, extras or geometry,
 * both flags false, and one `engine_error` issue whose detail is the engine's
 * error code, null when there is none.
 */
function engineErrorRecord(code: string | null) {
  return {
    extras: {},
    locationValid: false,
    compliant: false,
    issues: [{ code: 'engine_error', field: null, detail: code }],
  };
}
