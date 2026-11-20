import type { JobName } from './jobs.ts';

/** How often each job runs, in milliseconds. A job left out has no timer. */
export type Schedule = Partial<Record<JobName, number>>;

/**
 * Starts an in-process timer for each scheduled job (design §6): the job runs
 * at once, then at every interval. Each run calls the job's entry point, the
 * one its admin trigger calls, and so takes the job's advisory lock: a tick that
 * finds a run in progress, here or on another instance, starts none. A run that
 * fails is passed to `log`, and the next tick runs as usual.
 *
 * Returns a function that stops the timers.
 */
export function startScheduler(
  schedule: Schedule,
  jobs: Record<JobName, () => Promise<unknown>>,
  log: (error: unknown) => void,
): () => void {
  const tick = (job: JobName) => void jobs[job]().catch(log);
  const timers = (Object.entries(schedule) as [JobName, number][]).map(([job, interval]) => {
    tick(job);
    return setInterval(() => tick(job), interval);
  });
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
