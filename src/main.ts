// Starts the service. Configuration comes from the environment:
//   DATABASE_URL  Postgres with PostGIS (required)
//   ENGINE_PATH   the compiled lp_engine binary (required)
//   ADMIN_TOKEN   the bearer secret for the admin routes; unset or empty turns them off
//   HOST, PORT    where to listen (default 0.0.0.0:3000)
//   TRUST_PROXY   `true` behind a reverse proxy, such as one that ends TLS: links then take the scheme and host it
//                 forwards in X-Forwarded-Proto and X-Forwarded-Host (default off)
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
  trustProxy: process.env.TRUST_PROXY === 'true',
  // The jobs' intervals (design §14). Each job also runs at start. Discovery is daily (design §9.1). Sync, with its
  // revocation sweep, runs every 10 minutes. Reprocess is daily: it brings records stored under an older engine or
  // rule set up to date, and retries records whose data could not be fetched. A run has no time budget: it goes on to
  // its end, and a tick that finds it still under way starts nothing.
  schedule: { discover: day, sync: 10 * minute, reprocess: day },
  logger: true,
});
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 3000) });

// Docker stops the container with SIGTERM. Node, as the container's first process, would otherwise ignore it until
// Docker kills the service. Closing finishes the requests in flight, stops the job timers and ends the pool.
process.once('SIGTERM', () => void app.close());
