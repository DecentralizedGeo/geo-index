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
 * When the database ends that session mid-run, the lock goes with it: the run
 * fails with the session's error once it returns, and the broken session leaves the pool.
 * `closing`, once aborted, ends the session the same way, so that a service shutting down frees the lock at once
 * rather than wait for the run to end.
 */
export async function runExclusively(pool: pg.Pool, job: JobName, run: () => Promise<void>, closing?: AbortSignal): Promise<boolean> {
  const key = `geo-index ${job}`;
  const session = await pool.connect();
  // Unheard, an error on the held session would stop the service.
  let lost: Error | undefined;
  const onError = (error: Error) => {
    lost ??= error;
  };
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    // A healthy session goes back to the pool, which listens to it again; a lost one is discarded, still heard.
    if (!lost) session.off('error', onError);
    session.release(lost);
  };
  const onClosing = () => {
    lost ??= new Error('The service closed during the run.');
    release();
  };
  session.on('error', onError);
  closing?.addEventListener('abort', onClosing, { once: true });
  try {
    if (closing?.aborted) return false;
    const { rows } = await session.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [key]);
    if (!rows[0].locked) return false;
    try {
      await run();
    } finally {
      if (!lost) await session.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
    }
    if (lost) throw lost;
    return true;
  } finally {
    closing?.removeEventListener('abort', onClosing);
    release();
  }
}
