// Starts the service. Configuration comes from the environment:
//   DATABASE_URL  Postgres with PostGIS (required)
//   ENGINE_PATH   the compiled lp_engine binary (required)
//   ADMIN_TOKEN   the bearer secret for the admin routes; unset or empty turns them off
//   HOST, PORT    where to listen (default 0.0.0.0:3000)
//   TRUST_PROXY   the proxies to trust, as a proxy-addr trust list: `uniquelocal` behind a proxy on a private network,
//                 as Coolify's is. A request from one takes its client address from X-Forwarded-For, which the rate
//                 limit counts by, and its links the scheme and host in X-Forwarded-Proto and X-Forwarded-Host. A hop
//                 count is no use: Fastify takes a number as trusting nothing. Unset trusts no proxy.
import { buildApp } from './app.ts';
import { readChainConfig } from './chains.ts';

const minute = 60 * 1000;
const day = 24 * 60 * minute;

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return value;
}

const app = await buildApp({
  databaseUrl: required('DATABASE_URL'),
  enginePath: required('ENGINE_PATH'),
  adminToken: process.env.ADMIN_TOKEN,
  chains: readChainConfig(),
  trustProxy: process.env.TRUST_PROXY || undefined,
  // The jobs' intervals (design §14). Each job also runs at start. Discovery is daily (design §9.1). Sync, with its
  // revocation sweep, runs every 10 minutes. Reprocess is daily: it brings records stored under an older engine or
  // rule set up to date, and retries records whose data could not be fetched. A run has no time budget: it goes on to
  // its end, and a tick that finds it still under way starts nothing.
  schedule: { discover: day, sync: 10 * minute, reprocess: day },
  logger: true,
});
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 3000) });

// Docker stops the container with SIGTERM. Node, as the container's first process, would otherwise ignore it until
// Docker kills the service. Closing finishes the requests in flight, stops the job timers, frees the lock of any job
// run in progress and ends the pool. The service then exits rather than wait for such a run, whose next request to
// EAS Scan could keep it alive past Docker's timeout; the run is left as a kill would leave it.
process.once('SIGTERM', () => void app.close().then(() => process.exit(0)));
