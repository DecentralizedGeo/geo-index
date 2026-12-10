// The seam B harness: the service with a fresh database on the compose PostGIS,
// the real engine binary, and every response checked against the service's own
// OpenAPI document.
import { randomUUID } from 'node:crypto';
import { Ajv } from 'ajv';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../../src/app.ts';
import { type ChainConfig, readChainConfig } from '../../src/chains.ts';
import type { Schedule } from '../../src/scheduler.ts';
import { engineBinary } from './engine.ts';

export const serverUrl = `postgres://geo_index:geo_index@127.0.0.1:${process.env.DB_PORT ?? '5432'}`;

/** The real chain config file. */
export const configuredChains = readChainConfig();

export interface ServiceOptions {
  adminToken?: string;
  /** The engine binary; the compiled engine by default. */
  enginePath?: string;
  /** The chain config to start with; the real config file by default. */
  chains?: ChainConfig[];
  /** Replaces each synced chain's EAS Scan URL, as a fake EAS Scan server does. */
  easScanUrl?: (chain: ChainConfig) => string;
  /** The jobs to run on timers; none by default. */
  schedule?: Schedule;
  /** The proxies whose X-Forwarded-* headers to trust, as a proxy-addr trust list; none by default. */
  trustProxy?: string;
  /** Adds routes to the service before it starts, as a test needs. */
  routes?: (app: FastifyInstance) => void;
  /** Collects the service's log, one JSON line per entry as it writes them; no log by default. */
  logs?: string[];
}

export interface Response {
  status: number;
  body: unknown;
  headers: Record<string, unknown>;
}

/** What a test reads of an OpenAPI document. */
export interface OpenApiDocument {
  info: { description?: string };
  paths: Record<string, Record<string, { parameters?: { name: string; in: string; description?: string }[] }>>;
}

export interface Service {
  /**
   * Calls a route by its OpenAPI path template and checks the response against
   * the document. `url` sends that raw URL in place of the filled template. A
   * path the document does not list must answer 404 with the documented error body. An OPTIONS request is a CORS
   * preflight, which the document does not describe: its response is returned unchecked.
   */
  request(
    method: 'GET' | 'POST' | 'OPTIONS',
    template: string,
    options?: { params?: Record<string, string>; headers?: Record<string, string>; url?: string; remoteAddress?: string },
  ): Promise<Response>;
  /** The service's OpenAPI document, its public API documentation. */
  document: OpenApiDocument;
  /**
   * Every route the service registers, as its method and OpenAPI path template. HEAD routes are left out, and so is
   * the CORS setup's `OPTIONS *`, which answers preflights and is hidden from the document.
   */
  routes(): { method: string; template: string }[];
  /** Stops the service and starts it again on the same database. */
  restart(options?: ServiceOptions): Promise<void>;
  /** Drops the service's database while the service runs, so it can no longer reach it. */
  dropDatabase(): Promise<void>;
  /**
   * Ends, from another connection, each database session that holds an advisory
   * lock on the service's database, as a database restart or failover does; returns how many.
   */
  terminateLockSessions(): Promise<number>;
  close(): Promise<void>;
}

export async function startService(options: ServiceOptions = {}): Promise<Service> {
  const database = `geo_index_test_${randomUUID().replaceAll('-', '')}`;
  await runOnMaintenanceDatabase(`CREATE DATABASE ${database}`);

  const build = async ({ adminToken, enginePath = engineBinary, chains = configuredChains, easScanUrl, schedule, trustProxy, logs, routes }: ServiceOptions) => {
    const app = await buildApp({
      schedule,
      trustProxy,
      logger: logs && { stream: { write: (line: string) => void logs.push(line) } },
      databaseUrl: `${serverUrl}/${database}`,
      enginePath,
      adminToken,
      chains: chains.map((chain) => (easScanUrl && chain.eas_scan_url ? { ...chain, eas_scan_url: easScanUrl(chain) } : chain)),
    });
    routes?.(app);
    return app;
  };
  let app: Awaited<ReturnType<typeof build>>;
  try {
    app = await build(options);
  } catch (error) {
    await runOnMaintenanceDatabase(`DROP DATABASE ${database} WITH (FORCE)`);
    throw error;
  }

  const document = (await app.inject({ method: 'GET', url: '/openapi.json' })).json();
  const ajv = new Ajv({ strict: false });

  return {
    document,
    routes: () => registeredRoutes(app.printRoutes({ commonPrefix: false })),
    async request(method, template, { params = {}, headers = {}, url, remoteAddress } = {}) {
      const response = await app.inject({
        method,
        url: url ?? template.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(params[name] ?? '')),
        headers,
        remoteAddress,
      });
      const body = response.body === '' ? undefined : response.json();
      if (method === 'OPTIONS') return { status: response.statusCode, body, headers: response.headers };
      if (!document.paths?.[template]) {
        if (response.statusCode !== 404 || !ajv.validate(document.components.schemas.ErrorBody, body)) {
          throw new Error(`${method} ${template}, which the OpenAPI document does not list, answered ${response.statusCode} ${response.body}`);
        }
        return { status: response.statusCode, body, headers: response.headers };
      }
      const documented = document.paths?.[template]?.[method.toLowerCase()]?.responses?.[String(response.statusCode)];
      if (!documented) throw new Error(`${method} ${template} answered ${response.statusCode}, which its OpenAPI document does not list`);
      // The schema documented for the media type the response has.
      const schema = documented.content?.[String(response.headers['content-type']).split(';')[0]]?.schema;
      if (schema && !ajv.validate(schema, body)) {
        throw new Error(`${method} ${template} ${response.statusCode} does not match its OpenAPI document: ${ajv.errorsText()}`);
      }
      if (!schema && body !== undefined) throw new Error(`${method} ${template} ${response.statusCode} has a body its OpenAPI document does not describe`);
      return { status: response.statusCode, body, headers: response.headers };
    },
    async restart(restartOptions = {}) {
      await app.close();
      app = await build(restartOptions);
    },
    async dropDatabase() {
      await runOnMaintenanceDatabase(`DROP DATABASE ${database} WITH (FORCE)`);
    },
    async terminateLockSessions() {
      const { rowCount } = await runOnMaintenanceDatabase(
        `SELECT pg_terminate_backend(l.pid) FROM pg_locks l JOIN pg_database d ON d.oid = l.database
         WHERE l.locktype = 'advisory' AND l.granted AND d.datname = '${database}'`,
      );
      return rowCount ?? 0;
    },
    async close() {
      await app.close();
      await runOnMaintenanceDatabase(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    },
  };
}

/**
 * The routes in Fastify's printed route tree, one node a line: each node's indent says its depth, and its path is
 * its parent's followed by its own segment.
 */
function registeredRoutes(tree: string): { method: string; template: string }[] {
  const paths: string[] = [];
  const routes: { method: string; template: string }[] = [];
  for (const line of tree.split('\n')) {
    const node = /^((?:│   |    )*)[├└]── (.+?)(?: \(([A-Z, ]+)\))?$/.exec(line);
    if (node === null) continue;
    const depth = node[1].length / 4;
    paths[depth] = (depth === 0 ? '' : paths[depth - 1]) + node[2];
    for (const method of node[3]?.split(', ') ?? []) {
      if (method !== 'HEAD' && !(method === 'OPTIONS' && paths[depth] === '*')) routes.push({ method, template: paths[depth].replace(/:(\w+)/g, '{$1}') });
    }
  }
  return routes;
}

export async function runOnMaintenanceDatabase(sql: string): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: `${serverUrl}/geo_index` });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}
