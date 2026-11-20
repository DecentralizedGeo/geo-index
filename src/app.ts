import { createHash, timingSafeEqual } from 'node:crypto';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyInstance } from 'fastify';
import { type ChainConfig, loadChains } from './chains.ts';
import { createPool, migrate } from './db.ts';

export interface AppOptions {
  databaseUrl: string;
  enginePath: string;
  adminToken: string | undefined;
  chains: ChainConfig[];
  logger?: boolean;
}

/** Migrates the database, loads the chain config, and builds the HTTP service. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const pool = createPool(options.databaseUrl);
  await migrate(pool);
  await loadChains(pool, options.chains);

  const app = Fastify({ logger: options.logger ?? false });
  app.addHook('onClose', () => pool.end());
  await app.register(swagger, { openapi: { openapi: '3.1.0', info: { title: 'geo-index', version: '0.1.0' } } });
  app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());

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
        },
      },
    },
    async () => {
      const { rows } = await pool.query('SELECT chain_id, name, testnet, synced FROM chains ORDER BY chain_id');
      return { chains: rows };
    },
  );
  await app.register(async (admin) => {
    admin.addHook('onRequest', async (request, reply) => {
      if (options.adminToken === undefined) return reply.code(404).send({ code: 'not_found', message: 'Not found.' });
      if (!isBearer(request.headers.authorization, options.adminToken)) {
        return reply.code(401).send({ code: 'unauthorized', message: 'An admin route needs the bearer secret.' });
      }
    });
    const adminResponses = { 401: errorBody, 404: errorBody };

    admin.post('/admin/schema/discover', { schema: { response: { 204: { type: 'null' }, ...adminResponses } } }, async (_request, reply) =>
      reply.code(204).send(),
    );
  });
  return app;
}

/** The body of every error response. */
const errorBody = {
  type: 'object',
  required: ['code', 'message'],
  additionalProperties: false,
  properties: { code: { type: 'string' }, message: { type: 'string' } },
} as const;

/** Whether an Authorization header carries the secret, compared in constant time. */
function isBearer(header: string | undefined, secret: string): boolean {
  const sent = createHash('sha256').update(header ?? '').digest();
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(sent, expected);
}
