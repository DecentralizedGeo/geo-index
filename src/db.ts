import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

/** A pool whose sessions all run in UTC (design §8). */
export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl, options: '-c TimeZone=UTC' });
  // An idle connection the database closes is dropped from the pool, and the
  // next query reports the outage. Unheard, the error would stop the service.
  pool.on('error', () => {});
  return pool;
}

const migrationsDir = new URL('../migrations/', import.meta.url);

/** Applies each file in migrations/ not yet applied, in name order. */
export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = new Set((await pool.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((row) => row.name));
  for (const name of (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    const sql = await readFile(new URL(name, migrationsDir), 'utf8');
    // Postgres runs a query string of several statements as one transaction,
    // so a migration and its record are applied together or not at all.
    await pool.query(`${sql}\n;INSERT INTO schema_migrations (name) VALUES (${pg.escapeLiteral(name)})`);
  }
}
