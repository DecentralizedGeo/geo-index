// Migration 0003 on a database stored under the earlier rule set, which kept
// the event timestamp in its own column and out of extras (ADR 0011).
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createPool, migrate } from '../../src/db.ts';
import { processAttestations, type ProcessResult } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { recorded } from '../support/fake-eas-scan.ts';
import { runOnMaintenanceDatabase, serverUrl } from '../support/service.ts';

const database = `geo_index_test_${randomUUID().replaceAll('-', '')}`;
let pool: ReturnType<typeof createPool>;

/** A recorded attestation's schema string and data, and the compiled engine's result for it. */
async function processed(name: string): Promise<{ schema: string; uid: string; result: ProcessResult }> {
  const { attestation } = JSON.parse(recorded(name)).data;
  const { results } = await processAttestations(engineBinary, [{ schema: attestation.schema.schema, data: attestation.data }]);
  return { schema: attestation.schema.schema, uid: attestation.id, result: results[0] as ProcessResult };
}

/** Stores a record as the earlier rule set did: its event timestamp in the column, under no name in extras. */
async function storeOldRecord(uid: string, schema: string, eventTimestamp: string | null, extras: object): Promise<void> {
  await pool.query(
    `INSERT INTO schemas (uid, schema_string, resolver, revocable, indexable, origin)
     VALUES ($1, $2, '0x0000000000000000000000000000000000000000', true, true, 'eas_scan') ON CONFLICT DO NOTHING`,
    [`schema-of-${uid}`, schema],
  );
  await pool.query(
    `INSERT INTO records (chain_id, uid, schema_uid, type, source, attester, time, revocable, event_timestamp, extras,
       location_valid, compliant, engine_version, rules_version)
     VALUES (11155111, $1, $2, 'onchain', 'eas_scan', '0x0', now(), true, $3, $4, true, false, '0.1.0', '9')`,
    [uid, `schema-of-${uid}`, eventTimestamp, JSON.stringify(extras)],
  );
}

const extrasOf = async (uid: string) =>
  (await pool.query<{ extras: object }>('SELECT extras FROM records WHERE uid = $1', [uid])).rows[0].extras;

// Each recorded record's extras as the new engine gives them, and the same record stored before the migration.
const fromEngine = new Map<string, object>();
beforeAll(async () => {
  await runOnMaintenanceDatabase(`CREATE DATABASE ${database}`);
  pool = createPool(`${serverUrl}/${database}`);
  // The database as it stood before migration 0003.
  await pool.query('CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const name of ['0001_init.sql', '0002_chain_sync_status.sql']) {
    await pool.query(await readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'));
    await pool.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
  }
  await pool.query(
    `INSERT INTO chains (chain_id, name, testnet, eas_address, schema_registry_address, synced)
     VALUES (11155111, 'sepolia', true, '0x0', '0x0', true)`,
  );
  for (const [name, field] of [
    ['base-sepolia-proofmode-offchain.json', 'event_timestamp'],
    ['sepolia-legacy-geojson.json', 'eventTimestamp'],
  ]) {
    const { schema, uid, result } = await processed(name);
    const { [field]: eventTimestamp, ...others } = result.extras;
    await storeOldRecord(uid, schema, eventTimestamp as string, others);
    fromEngine.set(uid, result.extras);
  }
  // A real 0.1 schema whose event timestamp is a bare uint64 timestamp (0xedd6b005… with fields added), and one with none.
  await storeOldRecord('bare-timestamp', 'string srs, string locationType, string location, uint8 specVersion, string eventId, uint64 timestamp', '1774033116', { eventId: 'e1' });
  await storeOldRecord('no-event-timestamp', 'string lp_version,string srs,string location_type,string location,string memo', null, { memo: 'Hello' });

  await migrate(pool);
}, 60_000);
afterAll(async () => {
  await pool.end();
  await runOnMaintenanceDatabase(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
});

test('moves each event timestamp into extras under the schema\'s own name, as the new rule set gives extras', async () => {
  expect(fromEngine.size).toBe(2);
  for (const [uid, extras] of fromEngine) expect(await extrasOf(uid)).toEqual(extras);
  expect(await extrasOf('bare-timestamp')).toEqual({ eventId: 'e1', timestamp: '1774033116' });
  expect(await extrasOf('no-event-timestamp')).toEqual({ memo: 'Hello' });
});

test('drops the event_timestamp column', async () => {
  const { rowCount } = await pool.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'records' AND column_name = 'event_timestamp'",
  );
  expect(rowCount).toBe(0);
});
