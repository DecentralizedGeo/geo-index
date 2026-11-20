// Starts the service. Configuration comes from the environment:
//   DATABASE_URL  Postgres with PostGIS (required)
//   ENGINE_PATH   the compiled lp_engine binary (required)
//   ADMIN_TOKEN   the bearer secret for the admin routes; unset or empty turns them off
//   HOST, PORT    where to listen (default 0.0.0.0:3000)
import { readFileSync } from 'node:fs';
import { buildApp } from './app.ts';
import type { ChainConfig } from './chains.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return value;
}

const chains: ChainConfig[] = JSON.parse(readFileSync(new URL('../config/chains.json', import.meta.url), 'utf8'));
const app = await buildApp({
  databaseUrl: required('DATABASE_URL'),
  enginePath: required('ENGINE_PATH'),
  adminToken: process.env.ADMIN_TOKEN || undefined,
  chains,
  logger: true,
});
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
