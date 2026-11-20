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
  return app;
}
