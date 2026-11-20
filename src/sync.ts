import type pg from 'pg';
import { fetchAttestationPage } from './eas-scan.ts';
import { processAttestations } from './engine.ts';

/**
 * Sync (design §9.2): for each stored schema on each synced chain, fetches the
 * page of attestations after its cursor and has the engine process the page as
 * one batch. It then stores a record for every attestation, keyed by chain and
 * UID (ADR 0005), and advances the cursor, in one statement so that both commit
 * together or neither does.
 */
export async function syncAttestations(pool: pg.Pool, enginePath: string): Promise<void> {
  const { rows: schemas } = await pool.query<{
    chain_id: string;
    eas_scan_url: string;
    uid: string;
    schema_string: string;
    cursor_time: string | null;
    cursor_id: string | null;
  }>(
    `SELECT c.chain_id, c.eas_scan_url, s.uid, s.schema_string,
       extract(epoch FROM st.cursor_time)::bigint AS cursor_time, st.cursor_id
     FROM schema_chains sc
     JOIN chains c ON c.chain_id = sc.chain_id
     JOIN schemas s ON s.uid = sc.uid
     LEFT JOIN sync_state st ON st.chain_id = sc.chain_id AND st.schema_uid = sc.uid
     WHERE c.synced
     ORDER BY c.chain_id, s.uid`,
  );
  for (const schema of schemas) {
    const page = await fetchAttestationPage(schema.eas_scan_url, schema.uid, {
      time: Number(schema.cursor_time ?? 0),
      id: schema.cursor_id ?? '',
    });
    if (page.length === 0) continue;
    const { info, results } = await processAttestations(
      enginePath,
      page.map((attestation) => ({ schema: schema.schema_string, data: attestation.data })),
    );
    // Node carries the engine's result to the database unchanged.
    const records = page.map((attestation, i) => ({ ...attestation, ...results[i].base, ...results[i] }));
    const last = page[page.length - 1];
    await pool.query(
      `WITH page AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(
           id text, attester text, recipient text, "refUID" text, revocable boolean,
           "revocationTime" bigint, "expirationTime" bigint, time bigint, txid text, data text,
           lp_version text, srs text, location_type text, location jsonb, extras jsonb,
           geometry jsonb, "sourceSrid" integer, "locationValid" boolean, compliant boolean, issues jsonb)
       ),
       stored AS (
         INSERT INTO records (chain_id, uid, schema_uid, type, source, attester, recipient, time, expiration_time,
           revocation_time, ref_uid, revocable, tx_hash, lp_version, srs, location_type, location, extras, geom,
           source_srid, data_hex, location_valid, compliant, issues, engine_version, rules_version)
         SELECT $2, id, $3, 'onchain', 'eas_scan', lower(attester), lower(recipient), to_timestamp(time),
           to_timestamp(nullif("expirationTime", 0)), to_timestamp(nullif("revocationTime", 0)), "refUID", revocable,
           txid, lp_version, srs, location_type, location, extras, ST_SetSRID(ST_GeomFromGeoJSON(geometry), 4326),
           "sourceSrid", data, "locationValid", compliant, issues, $4, $5
         FROM page
         ON CONFLICT (chain_id, uid) DO NOTHING
       )
       INSERT INTO sync_state (chain_id, schema_uid, cursor_time, cursor_id) VALUES ($2, $3, to_timestamp($6), $7)
       ON CONFLICT (chain_id, schema_uid) DO UPDATE SET cursor_time = excluded.cursor_time, cursor_id = excluded.cursor_id`,
      [JSON.stringify(records), schema.chain_id, schema.uid, info.engineVersion, info.rulesVersion, last.timeCreated, last.id],
    );
  }
}
