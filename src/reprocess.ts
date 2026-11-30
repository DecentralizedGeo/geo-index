import type pg from 'pg';
import { fetchAttestationData, pageSize } from './eas-scan.ts';
import { type InfoResult, processAttestations } from './engine.ts';
import { infoBeforeRun, withChainCheck } from './sync.ts';

/** Hears of a record a reprocess could not store, and why. */
export type RefusedRecordLog = (record: { chain_id: string; uid: string }, error: unknown) => void;

/** A stored record as a reprocess reads it. */
interface StoredRecord {
  chain_id: string;
  uid: string;
  type: 'onchain' | 'offchain';
  schema_string: string;
  eas_scan_url: string;
  /** What sync sent to the engine: an offchain record's signed package, else its ABI data; null on an unfetchable record. */
  data: string | null;
  /** The attestation's time in Unix seconds, which `process` needs to judge an event time (design §7.3). */
  time: number;
}

/**
 * Reprocess (design §10.3): runs the engine again over every stored record, a
 * batch at a time in `(chain_id, uid)` order, and stores each result under the
 * run's engine and rule-set versions. A record's `updated_at` moves only when
 * its result differs from the stored one (design §8). A run whose engine does
 * not answer `info` does not start, and each synced chain shows the error, as
 * for sync. A record whose result Postgres refuses keeps what is stored, and is
 * passed to `log` with the error.
 */
export async function reprocessRecords(pool: pg.Pool, enginePath: string, log: RefusedRecordLog): Promise<void> {
  const { rows: chains } = await pool.query<{ chain_id: string }>('SELECT chain_id FROM chains WHERE synced');
  const info = await infoBeforeRun(pool, enginePath, chains);
  if (info === undefined) return;
  let after = { chain_id: '0', uid: '' };
  for (;;) {
    const { rows } = await pool.query<StoredRecord>(
      `SELECT r.chain_id, r.uid, r.type, s.schema_string, c.eas_scan_url, coalesce(r.signed_package, r.data_hex) AS data,
         -- float8, which pg reads as a number.
         extract(epoch FROM r.time)::bigint::float8 AS time
       FROM records r JOIN schemas s ON s.uid = r.schema_uid JOIN chains c ON c.chain_id = r.chain_id
       WHERE (r.chain_id, r.uid) > ($1, $2) ORDER BY r.chain_id, r.uid LIMIT $3`,
      [after.chain_id, after.uid, pageSize],
    );
    await reprocessBatch(pool, enginePath, info, rows, log);
    if (rows.length < pageSize) return;
    after = rows[rows.length - 1];
  }
}

/** Processes one batch of stored records and stores their results. */
async function reprocessBatch(pool: pg.Pool, enginePath: string, info: InfoResult, batch: StoredRecord[], log: RefusedRecordLog): Promise<void> {
  // A record stored with unfetchable_data has no data: it is fetched again, alone, and processed if the fetch now
  // succeeds (design §9.2). One whose fetch fails again stays as stored, and the run goes on past it.
  const ready: (StoredRecord & { data: string })[] = [];
  for (const stored of batch) {
    const data = stored.data ?? (await fetchAttestationData(stored.eas_scan_url, stored.uid).catch(() => null));
    if (data !== null) ready.push({ ...stored, data });
  }
  const { results } = await processAttestations(
    enginePath,
    ready.map(({ schema_string, data, time }) => ({ schema: schema_string, data, time })),
  );
  // A record the engine faults on keeps what is stored: a good result is never replaced by an engine_error one
  // (ADR 0003; design §10.3), and an engine_error record stays one.
  const records = ready.flatMap((stored, i) => {
    const result = results[i];
    if ('error' in result) return [];
    return [{ chain_id: stored.chain_id, uid: stored.uid, data: stored.data, ...result.base, ...withChainCheck(result, stored.chain_id) }];
  });
  // When Postgres refuses the batch, each record is stored alone, and one it refuses keeps what is stored, as one the
  // engine faults on does, so that one record cannot stop the run. Each one refused is logged, since it stays on the
  // rules it was stored under.
  try {
    await storeResults(pool, info, records);
  } catch {
    for (const record of records) await storeResults(pool, info, [record]).catch((error: unknown) => log(record, error));
  }
}

/** Stores reprocessed records' results under the run's engine and rule-set versions, in one statement. */
async function storeResults(pool: pg.Pool, info: InfoResult, records: object[]): Promise<void> {
  await pool.query(
    `UPDATE records r SET lp_version = n.lp_version, srs = n.srs, location_type = n.location_type, location = n.location,
       event_timestamp = n.event_timestamp, event_time = n.event_time, extras = n.extras, geom = n.geom, source_srid = n.source_srid, location_valid = n.location_valid, compliant = n.compliant,
       issues = n.issues, engine_version = $2, rules_version = $3,
       -- The raw data, filed by type as sync files it: where the engine gave none back, onchain in data_hex, offchain in
       -- signed_package. It changes only on a record that was unfetchable, or whose package the engine had not read.
       data_hex = coalesce(n.data_hex, CASE WHEN r.type = 'onchain' THEN n.data END),
       signed_package = coalesce(n.signed_package, CASE WHEN r.type = 'offchain' THEN n.data END),
       -- The engine and rule-set versions are rewritten by every reprocess, and do not count as a change (design §8).
       updated_at = CASE
         WHEN (r.lp_version, r.srs, r.location_type, r.location, r.event_timestamp, r.event_time, r.extras, r.geom, r.source_srid,
           r.location_valid, r.compliant, r.issues)
           IS DISTINCT FROM (n.lp_version, n.srs, n.location_type, n.location, n.event_timestamp, n.event_time, n.extras, n.geom,
           n.source_srid, n.location_valid, n.compliant, n.issues)
         THEN now() ELSE r.updated_at END
     FROM (
       SELECT p.chain_id, p.uid, p.lp_version, p.srs, p.location_type, p.location, p."eventTimestamp" AS event_timestamp,
         to_timestamp(p."eventTime") AS event_time, p.extras,
         ST_SetSRID(ST_GeomFromGeoJSON(p.geometry), 4326) AS geom, p."sourceSrid" AS source_srid,
         p."locationValid" AS location_valid, p.compliant, p.issues, p."dataHex" AS data_hex,
         p."signedPackage" AS signed_package, p.data
       FROM jsonb_to_recordset($1::jsonb) AS p(
         chain_id bigint, uid text, lp_version text, srs text, location_type text, location jsonb, "eventTimestamp" text,
         "eventTime" bigint, extras jsonb,
         geometry jsonb, "sourceSrid" integer, "locationValid" boolean, compliant boolean, issues jsonb, "dataHex" text,
         "signedPackage" text, data text)
     ) n
     WHERE r.chain_id = n.chain_id AND r.uid = n.uid`,
    [JSON.stringify(records), info.engineVersion, info.rulesVersion],
  );
}
