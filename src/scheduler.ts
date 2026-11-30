import type { JobName } from './jobs.ts';

/** How often each job runs, in milliseconds. A job left out has no timer. */
export type Schedule = Partial<Record<JobName, number>>;

/**
 * Starts an in-process timer for each scheduled job (design §6): the job runs
 * at once, then at every interval. At start, discovery runs before the others. Each run calls the job's entry point, the
 * one its admin trigger calls, and so takes the job's advisory lock: a tick that
 * finds a run in progress, here or on another instance, starts none. A run that
 * fails is passed to `log` with the job's name, and the next tick runs as usual.
 *
 * Returns a function that stops the timers, and the jobs still to start at start.
 */
export function startScheduler(
  schedule: Schedule,
  jobs: Record<JobName, () => Promise<unknown>>,
  log: (job: JobName, error: unknown) => void,
): () => void {
  const run = (job: JobName) => jobs[job]().catch((error: unknown) => log(job, error));
  const scheduled = Object.entries(schedule) as [JobName, number][];
  const timers = scheduled.map(([job, interval]) => setInterval(() => void run(job), interval));
  let stopped = false;
  // At start, discovery goes first, so that the first sync and reprocess find the schemas it stores. Stopped while
  // discovery runs, the scheduler starts none of the others.
  void (async () => {
    if (schedule.discover !== undefined) await run('discover');
    if (stopped) return;
    for (const [job] of scheduled) if (job !== 'discover') void run(job);
  })();
  return () => {
    stopped = true;
    for (const timer of timers) clearInterval(timer);
  };
}
