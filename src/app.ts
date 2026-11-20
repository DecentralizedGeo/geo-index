import { createHash, timingSafeEqual } from 'node:crypto';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply } from 'fastify';
import { type ChainConfig, checkChainConfig, loadChains } from './chains.ts';
import { createPool, migrate } from './db.ts';
import { discoverSchemas } from './discovery.ts';
import { classifySchemas } from './engine.ts';

export interface AppOptions {
  databaseUrl: string;
  enginePath: string;
  /** The bearer secret for the admin routes; unset or empty turns them off. */
  adminToken: string | undefined;
  chains: ChainConfig[];
  logger?: boolean;
}

/** Migrates the database, loads the chain config, and builds the HTTP service. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  checkChainConfig(options.chains);
  const pool = createPool(options.databaseUrl);
  await migrate(pool);
  await loadChains(pool, options.chains);

  const app = Fastify({
    logger: options.logger ?? false,
    // A URL Fastify cannot route, such as a bad percent-encoding or an over-long parameter.
    frameworkErrors: (error, _request, reply: FastifyReply) => sendError(reply, 400, 'bad_request', error.message),
  });
  app.addHook('onClose', () => pool.end());
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error.statusCode !== undefined && error.statusCode < 500) {
      return sendError(reply, error.statusCode, 'bad_request', error.message);
    }
    request.log.error(error);
    return sendError(reply, 500, 'internal_error', 'Internal error.');
  });
  app.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'not_found', 'Not found.'));
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'geo-index', version: '0.1.0' },
      // Also the body of a 404 from a path the document does not list.
      components: { schemas: { ErrorBody: errorBody } },
    },
  });
  app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());

  app.get('/health', { schema: { response: { 200: healthBody, 503: healthBody } } }, async (_request, reply) => {
    const [database, engine] = await Promise.all([
      pool.query('SELECT 1').then(up, down),
      // An empty batch asks the engine for `info` alone.
      classifySchemas(options.enginePath, []).then(up, down),
    ]);
    const ok = database === 'up' && engine === 'up';
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', database, engine });
  });
  app.get(
    '/v1/chain/list',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            required: ['chains'],
            additionalProperties: false,
            properties: {
              chains: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['chain_id', 'name', 'testnet', 'synced'],
                  additionalProperties: false,
                  properties: {
                    chain_id: { type: 'integer' },
                    name: { type: 'string' },
                    testnet: { type: 'boolean' },
                    synced: { type: 'boolean' },
                  },
                },
              },
            },
          },
          500: errorBody,
        },
      },
    },
    async () => {
      const { rows } = await pool.query('SELECT chain_id, name, testnet, synced FROM chains ORDER BY chain_id');
      return { chains: rows };
    },
  );
  app.get(
    '/v1/schema/:uid',
    {
      schema: {
        params: { type: 'object', required: ['uid'], properties: { uid: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' } } },
        response: {
          200: {
            type: 'object',
            required: ['uid', 'schema_string', 'generation', 'chains'],
            additionalProperties: false,
            properties: {
              uid: { type: 'string' },
              schema_string: { type: 'string' },
              generation: { type: ['string', 'null'], enum: ['legacy', '0.1', '0.2', null] },
              chains: { type: 'array', items: { type: 'integer' } },
            },
          },
          400: errorBody,
          404: errorBody,
          500: errorBody,
        },
      },
    },
    async (request, reply) => {
      // UIDs are stored as the engine writes them, in lowercase hex.
      const uid = (request.params as { uid: string }).uid.toLowerCase();
      const { rows } = await pool.query('SELECT uid, schema_string, generation FROM schemas WHERE uid = $1', [uid]);
      if (rows.length === 0) return sendError(reply, 404, 'not_found', 'No schema has this UID.');
      const chains = await pool.query<{ chain_id: number }>('SELECT chain_id FROM schema_chains WHERE uid = $1 ORDER BY chain_id', [uid]);
      return { ...rows[0], chains: chains.rows.map((row) => row.chain_id) };
    },
  );

  await app.register(async (admin) => {
    admin.addHook('onRequest', async (request, reply) => {
      if (!options.adminToken) return sendError(reply, 404, 'not_found', 'Not found.');
      if (!isBearer(request.headers.authorization, options.adminToken)) {
        return sendError(reply, 401, 'unauthorized', 'An admin route needs the bearer secret.');
      }
    });
    const adminResponses = { 401: errorBody, 404: errorBody, 500: errorBody };

    admin.post('/admin/schema/discover', { schema: { response: { 204: { type: 'null' }, ...adminResponses } } }, async (_request, reply) => {
      await discoverSchemas(pool, options.enginePath);
      return reply.code(204).send();
    });
  });
  return app;
}

/** Answers with the body every error response has. */
function sendError(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return reply.code(status).send({ code, message });
}

/** The body of every error response. */
const errorBody = {
  type: 'object' as const,
  required: ['code', 'message'],
  additionalProperties: false,
  properties: { code: { type: 'string' as const }, message: { type: 'string' as const } },
};

const up = () => 'up' as const;
const down = () => 'down' as const;

/** The body of `GET /health`: `ok` with status 200 when the database and the engine are both up, else `degraded` with 503. */
const healthBody = {
  type: 'object' as const,
  required: ['status', 'database', 'engine'],
  additionalProperties: false,
  properties: {
    status: { type: 'string' as const, enum: ['ok', 'degraded'] },
    database: { type: 'string' as const, enum: ['up', 'down'] },
    engine: { type: 'string' as const, enum: ['up', 'down'] },
  },
};

/** Whether an Authorization header carries the secret, compared in constant time. */
function isBearer(header: string | undefined, secret: string): boolean {
  const sent = createHash('sha256').update(header ?? '').digest();
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(sent, expected);
}
