import type pg from 'pg';

/** The jobs that keep the index current: each has an admin trigger and a timer. */
export type JobName = 'discover' | 'sync' | 'reprocess';

/**
 * Runs a job under its Postgres advisory lock (design §6), so that two runs of
 * one job never overlap, whether on this instance or on another one sharing the
 * database. Returns whether it ran: false, having run nothing, when a run of
 * the job is already in progress.
 *
 * The lock is held by a session of its own, which is kept for the whole run.
 */
export async function runExclusively(pool: pg.Pool, job: JobName, run: () => Promise<void>): Promise<boolean> {
  const key = `geo-index ${job}`;
  const session = await pool.connect();
  try {
    const { rows } = await session.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [key]);
    if (!rows[0].locked) return false;
    try {
      await run();
    } finally {
      await session.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
    }
    return true;
  } finally {
    session.release();
  }
}
