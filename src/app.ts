import { createHash, timingSafeEqual } from 'node:crypto';
import cors, { type FastifyCorsOptions } from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { type ChainConfig, checkChainConfig, loadChains } from './chains.ts';
import { createPool, migrate } from './db.ts';
import { discoverSchemas } from './discovery.ts';
import { engineInfo, type Issue } from './engine.ts';
import { runExclusively } from './jobs.ts';
import { geometryKinds, isGeometryKind, type ListParameters, type ListQuery, listRecords, readListQuery } from './record-list.ts';
import { reprocessRecords } from './reprocess.ts';
import { type Schedule, startScheduler } from './scheduler.ts';
import { type SyncScope, syncAttestations } from './sync.ts';
import packageJson from '../package.json' with { type: 'json' };

export interface AppOptions {
  databaseUrl: string;
  enginePath: string;
  /** The bearer secret for the admin routes; unset or empty turns them off. */
  adminToken: string | undefined;
  chains: ChainConfig[];
  /** The jobs to run on timers, and how often; none by default. */
  schedule?: Schedule;
  /**
   * The proxies whose X-Forwarded-* headers to trust, as a proxy-addr trust list such as `uniquelocal`: a request from
   * one of them takes its client address, which the rate limit counts by, and the scheme and host of the links the
   * service writes from those headers. None by default.
   */
  trustProxy?: string;
  /** Fastify's logger: true to log to stdout, or its options; no log by default. */
  logger?: FastifyServerOptions['logger'];
}

/** Migrates the database, loads the chain config, and builds the HTTP service. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  checkChainConfig(options.chains);
  const pool = createPool(options.databaseUrl);
  await migrate(pool);
  await loadChains(pool, options.chains);
  // Each job's one entry point, which its admin trigger and its timer both call: it runs the job under the job's
  // advisory lock, and returns false, having run nothing, when a run of it is already in progress. Closing the
  // service aborts `closing`, which ends each run's lock session.
  const closing = new AbortController();
  const jobs = {
    discover: () => runExclusively(pool, 'discover', () => discoverSchemas(pool, options.enginePath), closing.signal),
    sync: (scope: SyncScope = {}) =>
      runExclusively(pool, 'sync', () => syncAttestations(pool, options.enginePath, scope), closing.signal),
    reprocess: () =>
      runExclusively(
        pool,
        'reprocess',
        () =>
          reprocessRecords(pool, options.enginePath, ({ chain_id, uid }, error) =>
            app.log.warn({ err: error, chain_id, uid }, 'reprocess could not store this record, which keeps its stored result'),
          ),
        closing.signal,
      ),
  };

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
    // A URL Fastify cannot route, such as a bad percent-encoding or an over-long parameter.
    frameworkErrors: (error, _request, reply: FastifyReply) => sendError(reply, 400, 'bad_request', error.message),
  });
  app.setErrorHandler((error: FastifyError, request, reply) => {
    // The rate limit has already set Retry-After and the X-RateLimit-* headers.
    if (error.statusCode === 429) return sendError(reply, 429, 'rate_limited', 'Too many requests: retry after the seconds in Retry-After.');
    if (error.statusCode !== undefined && error.statusCode < 500) {
      // A query parameter a route does not define fails its querystring's `propertyNames`.
      const unknown = error.validation?.find((failure) => failure.keyword === 'propertyNames');
      if (unknown !== undefined) return sendError(reply, 400, 'bad_request', `Unknown query parameter: ${unknown.params.propertyName}.`);
      return sendError(reply, error.statusCode, 'bad_request', error.message);
    }
    request.log.error(error);
    return sendError(reply, 500, 'internal_error', 'Internal error.');
  });
  // Before the rate limit, so that a 429 carries the CORS headers too. A delegator gives each request its whole option
  // set: with one, the plugin ignores its top-level options.
  await app.register(cors, { delegator: (request, callback) => callback(null, corsOptions(request)) });
  // One budget per client address, an IPv6 client's by its /64, kept in memory; a route's own `config.rateLimit`
  // replaces it. Every route counts, the not-found handler included.
  await app.register(rateLimit, { global: true, max: requestsPerMinute, timeWindow: '1 minute' });
  app.setNotFoundHandler({ preHandler: app.rateLimit() }, (_request, reply) => sendError(reply, 404, 'not_found', 'Not found.'));
  // Before the document reads them: every route documents the 429 the rate limit can send.
  app.addHook('onRoute', (route) => {
    const response = route.schema?.response as Record<string, unknown> | undefined;
    if (route.schema && response) route.schema.response = { ...response, 429: rateLimited };
  });
  await app.register(swagger, {
    openapi: {
      // 3.0, as OGC API Features' OpenAPI 3.0 conformance class asks.
      openapi: '3.0.3',
      // The consumer guide (#59): its headings are the reference's sidebar.
      info: { title: 'geo-index', version: packageJson.version, description: guide },
      // In this order in the reference; each operation has exactly one.
      tags: Object.entries(tagDescriptions).map(([name, description]) => ({ name, description })),
      components: {
        // Also the body of a 404 from a path the document does not list.
        schemas: { ErrorBody: errorBody },
        securitySchemes: { adminBearer: { type: 'http', scheme: 'bearer' } },
      },
    },
    transformObject: (document) =>
      'openapiObject' in document ? withItemsParameterDefinitions(document.openapiObject) : document.swaggerObject,
  });
  app.get(
    '/openapi.json',
    {
      schema: {
        tags: ['Reference'],
        operationId: 'getApiDefinition',
        summary: 'The API definition',
        description: "This OpenAPI 3.0 document, as OGC API Features' OpenAPI 3.0 conformance class serves it.",
        response: {
          200: {
            description: 'The OpenAPI document.',
            content: { [openApiType]: { schema: { type: 'object', additionalProperties: true } } },
          },
          500: internalError,
        },
      },
    },
    async (_request, reply) => reply.type(`${openApiType};version=3.0`).send(app.swagger()),
  );

  app.get(
    '/health',
    {
      schema: {
        tags: ['Reference'],
        operationId: 'getHealth',
        summary: 'Service health',
        description: 'Whether the service can reach its database and run its engine.',
        response: {
          200: { ...healthBody, description: 'The database and the engine are both up: `status` is `ok`.' },
          503: { ...healthBody, description: 'The database or the engine is down: `status` is `degraded`.' },
          500: internalError,
        },
      },
    },
    async (_request, reply) => {
      const [database, engine] = await Promise.all([
        pool.query('SELECT 1').then(up, down),
        engineInfo(options.enginePath).then(up, down),
      ]);
      const ok = database === 'up' && engine === 'up';
      return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', database, engine });
    },
  );
  app.get(
    '/v1/chain/list',
    {
      schema: {
        tags: ['Reference'],
        operationId: 'listChains',
        summary: 'The chains',
        description: 'Every chain the index knows, whether it is synced, and how its last sync went.',
        response: {
          200: {
            description: 'The chains, by chain id.',
            type: 'object',
            required: ['chains'],
            additionalProperties: false,
            properties: {
              chains: {
                type: 'array',
                items: {
                  type: 'object',
                  required: [
                    'chain_id', 'name', 'testnet', 'eas_address', 'schema_registry_address', 'eas_scan_url', 'explorer_url',
                    'synced', 'last_synced_at', 'last_sync_error',
                  ],
                  additionalProperties: false,
                  properties: {
                    chain_id: { type: 'integer', description: 'The EIP-155 chain id.' },
                    name: { type: 'string' },
                    testnet: { type: 'boolean' },
                    eas_address: { type: 'string', description: 'The EAS contract on this chain.' },
                    schema_registry_address: { type: 'string', description: 'The EAS schema registry contract on this chain.' },
                    eas_scan_url: nullable('string', 'Null for a chain with no EAS Scan endpoint, which is not synced.'),
                    explorer_url: { type: 'string', description: "The chain's block explorer." },
                    synced: { type: 'boolean', description: 'Whether the index syncs attestations from this chain.' },
                    last_synced_at: nullable('integer', 'When a sync run last finished this chain without error, in Unix seconds; null if never.'),
                    last_sync_error: nullable('string', 'The error of the last sync run that failed on this chain; null once a run succeeds.'),
                  },
                },
              },
            },
          },
          500: internalError,
        },
      },
    },
    async () => {
      const { rows } = await pool.query(
        `SELECT chain_id, name, testnet, eas_address, schema_registry_address, eas_scan_url, explorer_url, synced,
           -- float8, which pg reads as a number: the serializer does not coerce a bigint's string to a nullable integer.
           extract(epoch FROM last_synced_at)::bigint::float8 AS last_synced_at, last_sync_error
         FROM chains ORDER BY chain_id`,
      );
      return { chains: rows };
    },
  );
  app.get(
    '/v1/issue/list',
    {
      schema: {
        tags: ['Reference'],
        operationId: 'listIssues',
        summary: 'The issue lookup table',
        description: 'Every issue code a record can carry: its message, and the flag it turns false.',
        response: {
          200: {
            description: 'The issues.',
            type: 'object',
            required: ['issues'],
            additionalProperties: false,
            properties: {
              issues: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['code', 'message', 'affects'],
                  additionalProperties: false,
                  properties: {
                    code: { type: 'string' },
                    message: { type: 'string' },
                    affects: { type: 'string', enum: ['location_valid', 'compliant', 'none'], description: 'The flag the issue turns false, if any.' },
                  },
                },
              },
            },
          },
          500: internalError,
        },
      },
    },
    async () => {
      // The issue lookup table is the engine's; Node keeps no copy.
      return { issues: (await engineInfo(options.enginePath)).issues };
    },
  );
  // Design §10.2.
  app.get(
    '/v1/stats',
    {
      schema: {
        tags: ['Reference'],
        operationId: 'getStats',
        summary: 'Record counts',
        description: 'Counts every record the index holds. Each breakdown is named after the list filter it matches.',
        response: {
          200: {
            description: 'The counts.',
            type: 'object',
            required: ['chain', 'schema', 'type', 'source', 'location_valid', 'compliant', 'has_geometry', 'geometry_type'],
            additionalProperties: false,
            properties: {
              chain: {
                description: 'Each chain the index holds records on, by chain id.',
                type: 'array',
                items: {
                  type: 'object',
                  required: ['chain_id', 'record_count'],
                  additionalProperties: false,
                  properties: { chain_id: { type: 'integer' }, record_count: { type: 'integer' } },
                },
              },
              schema: {
                description: 'Each schema the index holds records of, on every chain, by schema UID.',
                type: 'array',
                items: {
                  type: 'object',
                  required: ['schema_uid', 'record_count'],
                  additionalProperties: false,
                  properties: { schema_uid: { type: 'string' }, record_count: { type: 'integer' } },
                },
              },
              type: counts('onchain', 'offchain'),
              source: counts('eas_scan', 'geo_index'),
              location_valid: counts('true', 'false'),
              compliant: counts('true', 'false'),
              // ADR 0006.
              has_geometry: { ...counts('true', 'false'), description: 'Whether the record is mappable: read from its geometry, not a flag.' },
              geometry_type: { ...counts(...geometryKinds), description: "The kind of each record's geometry, for the records that have one." },
            },
          },
          500: internalError,
        },
      },
    },
    async () => {
      const [chains, schemas, totals] = await Promise.all([
        pool.query('SELECT chain_id, count(*) AS record_count FROM records GROUP BY chain_id ORDER BY chain_id'),
        pool.query('SELECT schema_uid, count(*) AS record_count FROM records GROUP BY schema_uid ORDER BY schema_uid'),
        pool.query(
          `SELECT
             json_build_object('onchain', count(*) FILTER (WHERE type = 'onchain'),
               'offchain', count(*) FILTER (WHERE type = 'offchain')) AS type,
             json_build_object('eas_scan', count(*) FILTER (WHERE source = 'eas_scan'),
               'geo_index', count(*) FILTER (WHERE source = 'geo_index')) AS source,
             json_build_object('true', count(*) FILTER (WHERE location_valid),
               'false', count(*) FILTER (WHERE NOT location_valid)) AS location_valid,
             json_build_object('true', count(*) FILTER (WHERE compliant),
               'false', count(*) FILTER (WHERE NOT compliant)) AS compliant,
             json_build_object('true', count(*) FILTER (WHERE geom IS NOT NULL),
               'false', count(*) FILTER (WHERE geom IS NULL)) AS has_geometry,
             json_build_object(${geometryKinds.map((kind) => `'${kind}', count(*) FILTER (WHERE ${isGeometryKind('geom', kind)})`).join(', ')})
               AS geometry_type
           FROM records`,
        ),
      ]);
      return { chain: chains.rows, schema: schemas.rows, ...totals.rows[0] };
    },
  );
  app.get(
    '/v1/schema/list',
    {
      schema: {
        tags: ['Schemas'],
        operationId: 'listSchemas',
        summary: 'List schemas',
        description: 'The EAS schemas the index knows, indexable or not, each with its record count and chains. With no filter, every one.',
        querystring: {
          type: 'object',
          properties: {
            chain: { ...chainParam, description: 'Keeps the schemas registered on this chain.' },
            generation: { type: 'string', enum: ['legacy', '0.1', '0.2'], description: 'Keeps the schemas of this generation: the era of Location Protocol field names they use.' },
            origin: {
              type: 'string',
              enum: ['eas_scan', 'registered'],
              description: 'Keeps the schemas by how the index first learned of them: found on EAS Scan, or registered with the index.',
            },
            has_records: {
              type: 'boolean',
              description: 'Keeps the schemas the index holds records of (true), or those it holds none of (false).',
            },
          },
        },
        response: {
          200: {
            description: 'The schemas.',
            type: 'object',
            required: ['schemas'],
            additionalProperties: false,
            properties: { schemas: { type: 'array', items: schemaBody } },
          },
          400: badRequest,
          500: internalError,
        },
      },
    },
    async (request) => {
      const query = request.query as { chain?: number; generation?: string; origin?: string; has_records?: boolean };
      const { rows } = await pool.query(
        `SELECT ${schemaColumns} FROM schemas s
         WHERE ($1::bigint IS NULL OR EXISTS (SELECT FROM schema_chains sc WHERE sc.uid = s.uid AND sc.chain_id = $1))
           AND ($2::text IS NULL OR s.generation = $2)
           AND ($3::text IS NULL OR s.origin = $3)
           AND ($4::boolean IS NULL OR EXISTS (SELECT FROM records r WHERE r.schema_uid = s.uid) = $4)`,
        [query.chain ?? null, query.generation ?? null, query.origin ?? null, query.has_records ?? null],
      );
      return { schemas: rows };
    },
  );
  app.get(
    '/v1/schema/:uid',
    {
      schema: {
        tags: ['Schemas'],
        operationId: 'getSchema',
        summary: 'One schema',
        description: 'A schema in full, by its UID, whether or not it is indexable.',
        params: { type: 'object', required: ['uid'], properties: { uid: { ...uidParam, description: "The schema's UID." } } },
        response: {
          200: { ...schemaBody, description: 'The schema.' },
          400: badRequest,
          404: errorResponse('No schema has this UID.'),
          500: internalError,
        },
      },
    },
    async (request, reply) => {
      // UIDs are stored as the engine writes them, in lowercase hex.
      const uid = (request.params as { uid: string }).uid.toLowerCase();
      const { rows } = await pool.query(`SELECT ${schemaColumns} FROM schemas s WHERE s.uid = $1`, [uid]);
      if (rows.length === 0) return sendError(reply, 404, 'not_found', 'No schema has this UID.');
      return rows[0];
    },
  );

  /**
   * The scheme and host links start with: the request's own, or those a trusted proxy forwards. Links are absolute,
   * so that a client, a GIS client among them, can follow them as given.
   */
  const base = (request: FastifyRequest) => `${request.protocol}://${request.host}`;

  // Design §10.1.
  app.get(
    '/v1/record/list',
    {
      schema: {
        tags: ['Records'],
        operationId: 'listRecords',
        summary: 'List records',
        description:
          'Records across every chain, as GeoJSON features, newest attestation first. By default a list holds the records that are ' +
          'mappable and not revoked; `has_geometry` and `revoked` lift those defaults. Filters combine with AND.\n\n' +
          `${extrasFilterText}\n\n` +
          'While records remain, the response has a `next` link: follow it as given to read the next page.',
        querystring: listQuerystring,
        response: { 200: { ...featureCollectionBody, description: 'A page of records.' }, 400: badRequest, 500: internalError },
      },
    },
    async (request, reply) => {
      const query = readListQuery(request.query as ListParameters);
      if (typeof query === 'string') return sendError(reply, 400, 'bad_request', query);
      const { features, next } = await listRecords(pool, query);
      // As the OGC items route's links, with the media type a REST response has.
      const links = [{ rel: 'self', type: 'application/json', href: `${base(request)}${request.url}` }];
      if (next !== undefined) {
        links.push({ rel: 'next', type: 'application/json', href: base(request) + nextHref(request, '/v1/record/list', next) });
      }
      return { type: 'FeatureCollection', features, links };
    },
  );
  app.get(
    '/v1/record/:uid',
    {
      schema: {
        tags: ['Records'],
        operationId: 'getRecord',
        summary: 'One record',
        description:
          'A record in full, by its UID, whether or not it is mappable or revoked: with its raw data, its signed package if offchain, ' +
          'and each issue with its message.',
        params: { type: 'object', required: ['uid'], properties: { uid: { ...uidParam, description: "The attestation's UID." } } },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { chain: { ...chainParam, description: 'The chain to read the record from; needed when its UID exists on more than one.' } },
        },
        response: {
          200: { ...recordBody, description: 'The record.' },
          400: badRequest,
          404: errorResponse('No record has this UID.'),
          409: errorResponse('This UID exists on more than one chain: `chains` lists them, and `chain` chooses one.'),
          500: internalError,
        },
      },
    },
    async (request, reply) => {
      // UIDs are stored as EAS Scan writes them, in lowercase hex.
      const uid = (request.params as { uid: string }).uid.toLowerCase();
      const { chain } = request.query as { chain?: number };
      const [{ rows }, info] = await Promise.all([
        pool.query(
          `SELECT uid, chain_id, schema_uid, type, source, attester, recipient,
             -- The nullable times are float8, as on the chain list: the serializer does not coerce a bigint's string
             -- to a nullable integer.
             extract(epoch FROM time)::bigint AS time, extract(epoch FROM expiration_time)::bigint::float8 AS expiration_time,
             extract(epoch FROM revocation_time)::bigint::float8 AS revocation_time, ref_uid, revocable, tx_hash,
             lp_version, srs, location_type, location,
             extract(epoch FROM event_time)::bigint::float8 AS event_time,
             extras, ST_AsGeoJSON(geom, 15)::json AS geometry, data_hex,
             signed_package, signature_status, location_valid, compliant, issues, source_srid, engine_version, rules_version,
             -- Floored, so that a time served is never later than the instant it stands for.
             floor(extract(epoch FROM ingested_at))::bigint AS ingested_at, floor(extract(epoch FROM updated_at))::bigint AS updated_at
           FROM records WHERE uid = $1 AND ($2::bigint IS NULL OR chain_id = $2) ORDER BY chain_id`,
          [uid, chain ?? null],
        ),
        // Its issue lookup table gives each issue's message and flag.
        engineInfo(options.enginePath),
      ]);
      if (rows.length === 0) return sendError(reply, 404, 'not_found', 'No record has this UID.');
      // A UID can exist on more than one chain (ADR 0005): the caller chooses one.
      if (rows.length > 1) {
        return reply.code(409).send({
          code: 'ambiguous_uid',
          message: 'This UID exists on more than one chain; choose one with chain.',
          chains: rows.map((row) => row.chain_id),
        });
      }
      const record = rows[0];
      const kinds = new Map(info.issues.map((kind) => [kind.code, kind]));
      return { ...record, issues: record.issues.map((issue: Issue) => ({ ...issue, ...kinds.get(issue.code) })) };
    },
  );

  // OGC API Features Part 1 Core, with GeoJSON and OpenAPI 3.0 (design §10.1, ADR 0007).
  app.get('/', {
    schema: {
      tags: ['OGC API Features'],
      operationId: 'getLandingPage',
      summary: 'Landing page',
      description:
        'The OGC API landing page: links to the API definition and its HTML reference, the conformance declaration and the collections.',
      response: { 200: { ...landingPageBody, description: 'The landing page.' }, 500: internalError },
    },
  }, async (request) => ({
    title: 'geo-index',
    description: 'Location attestations from EAS, as OGC API Features.',
    links: [
      { rel: 'self', type: 'application/json', href: `${base(request)}/` },
      { rel: 'service-desc', type: `${openApiType};version=3.0`, href: `${base(request)}/openapi.json` },
      { rel: 'service-doc', type: 'text/html', href: apiReference },
      { rel: 'conformance', type: 'application/json', href: `${base(request)}/conformance` },
      { rel: 'data', type: 'application/json', href: `${base(request)}/collections` },
    ],
  }));
  app.get('/conformance', {
    schema: {
      tags: ['OGC API Features'],
      operationId: 'getConformance',
      summary: 'Conformance declaration',
      description: 'The OGC API Features Part 1 conformance classes the service implements: Core, GeoJSON and OpenAPI 3.0.',
      response: { 200: { ...conformanceBody, description: 'The conformance declaration.' }, 500: internalError },
    },
  }, async () => ({
    conformsTo: ['core', 'geojson', 'oas30'].map((name) => `http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/${name}`),
  }));
  /**
   * Whether a collection has this id: `all`, or the UID, as stored, of a schema the index holds a record of. An id
   * holding U+0000, which Postgres text cannot hold, is neither.
   */
  const isCollection = async (id: string) =>
    id === 'all' || (!id.includes('\0') && (await pool.query('SELECT FROM records WHERE schema_uid = $1 LIMIT 1', [id])).rowCount === 1);
  /** A collection as both collection routes describe it. */
  const collection = (request: FastifyRequest, id: string) => ({
    id,
    links: [
      { rel: 'self', type: 'application/json', href: `${base(request)}/collections/${id}` },
      { rel: 'items', type: geoJsonType, href: `${base(request)}/collections/${id}/items` },
    ],
  });
  app.get('/collections', {
    schema: {
      tags: ['OGC API Features'],
      operationId: 'listCollections',
      summary: 'Collections',
      description: 'Collection `all`, which holds every record, and one collection for each schema the index holds a record of, by its UID.',
      response: { 200: { ...collectionsBody, description: 'The collections.' }, 500: internalError },
    },
  }, async (request) => {
    // A schema is a collection while the index holds a record of it, on any chain.
    const { rows } = await pool.query('SELECT DISTINCT schema_uid FROM records ORDER BY schema_uid');
    return {
      links: [{ rel: 'self', type: 'application/json', href: `${base(request)}/collections` }],
      collections: ['all', ...rows.map((row) => row.schema_uid)].map((id) => collection(request, id)),
    };
  });
  app.get(
    '/collections/:collectionId',
    {
      schema: {
        tags: ['OGC API Features'],
        operationId: 'getCollection',
        summary: 'One collection',
        description: 'A collection, with a link to its items.',
        params: collectionParams,
        response: {
          200: { ...collectionBody, description: 'The collection.' },
          400: badRequest,
          404: errorResponse('No collection has this id.'),
          500: internalError,
        },
      },
    },
    async (request, reply) => {
      const { collectionId } = request.params as { collectionId: string };
      if (!(await isCollection(collectionId))) return sendError(reply, 404, 'not_found', 'No collection has this id.');
      return collection(request, collectionId);
    },
  );
  // The same list query as the REST list route (design §10.2), a schema's collection keeping that schema's records.
  app.get(
    '/collections/:collectionId/items',
    {
      schema: {
        tags: ['OGC API Features'],
        operationId: 'getFeatures',
        summary: "A collection's items",
        description:
          "The collection's records, as GeoJSON features: the same list query as `GET /v1/record/list`, with the same filters and " +
          "defaults, a schema's collection keeping that schema's records.\n\n" +
          `${extrasFilterText}\n\n` +
          'While records remain, the response has a `next` link: follow it as given to read the next page.',
        params: collectionParams,
        querystring: itemsQuerystring,
        response: {
          200: { description: 'A page of items.', content: { [geoJsonType]: { schema: itemsBody } } },
          400: badRequest,
          404: errorResponse('No collection has this id.'),
          500: internalError,
        },
      },
    },
    async (request, reply) => {
      const { collectionId } = request.params as { collectionId: string };
      if (!(await isCollection(collectionId))) return sendError(reply, 404, 'not_found', 'No collection has this id.');
      const parameters = request.query as ListParameters;
      const query = readListQuery({ ...parameters, limit: Math.min(parameters.limit, listQuerystring.properties.limit.maximum) });
      if (typeof query === 'string') return sendError(reply, 400, 'bad_request', query);
      if (collectionId !== 'all') query.filters.schema = collectionId;
      const { features, next } = await listRecords(pool, query);
      const links = [{ rel: 'self', type: geoJsonType, href: `${base(request)}${request.url}` }];
      if (next !== undefined) {
        links.push({ rel: 'next', type: geoJsonType, href: base(request) + nextHref(request, `/collections/${collectionId}/items`, next) });
      }
      return reply.type(geoJsonType).send({ type: 'FeatureCollection', features, links });
    },
  );
  // A feature id is `{chainId}:{uid}` (design §10.1); the document calls it opaque, so that callers never build one.
  app.get(
    '/collections/:collectionId/items/:featureId',
    {
      schema: {
        tags: ['OGC API Features'],
        operationId: 'getFeature',
        summary: 'One item',
        description: 'One record of a collection, as a GeoJSON feature, whether or not it is mappable or revoked.',
        params: {
          type: 'object',
          required: ['collectionId', 'featureId'],
          properties: {
            collectionId: collectionParams.properties.collectionId,
            featureId: {
              type: 'string',
              description: "Opaque: use a feature's `id`, or the `self` link of a feature, as given.",
            },
          },
        },
        response: {
          200: { description: 'The item.', content: { [geoJsonType]: { schema: itemBody } } },
          400: badRequest,
          404: errorResponse('This collection has no record with this feature id.'),
          500: internalError,
        },
      },
    },
    async (request, reply) => {
      const { collectionId, featureId } = request.params as { collectionId: string; featureId: string };
      if (!(await isCollection(collectionId))) return sendError(reply, 404, 'not_found', 'No collection has this id.');
      const id = /^(\d{1,15}):(0x[0-9a-fA-F]{64})$/.exec(featureId);
      const filters: ListQuery['filters'] = { has_geometry: 'any', revoked: 'any' };
      if (collectionId !== 'all') filters.schema = collectionId;
      const [record] = id === null
        ? []
        // UIDs are stored as EAS Scan writes them, in lowercase hex.
        : (await listRecords(pool, { filters, id: { chain_id: Number(id[1]), uid: id[2].toLowerCase() }, limit: 1 })).features;
      if (record === undefined) return sendError(reply, 404, 'not_found', 'This collection has no record with this feature id.');
      const collectionHref = `${base(request)}/collections/${collectionId}`;
      return reply.type(geoJsonType).send({
        ...record,
        links: [
          { rel: 'self', type: geoJsonType, href: `${collectionHref}/items/${featureId}` },
          { rel: 'collection', type: 'application/json', href: collectionHref },
        ],
      });
    },
  );

  await app.register(async (admin) => {
    admin.addHook('onRequest', async (request, reply) => {
      if (!options.adminToken) return sendError(reply, 404, 'not_found', 'Not found.');
      if (!isBearer(request.headers.authorization, options.adminToken)) {
        return sendError(reply, 401, 'unauthorized', 'An admin route needs the bearer secret.');
      }
    });
    /** What every admin operation declares: its tag, its bearer secret and its responses, its description's first line given. */
    const adminSchema = (operationId: string, summary: string, firstLine: string, more: string) => ({
      tags: ['Admin'],
      operationId,
      summary,
      description: `${firstLine}\n\n${more}`,
      security: [{ adminBearer: [] }],
      response: {
        204: { type: 'null', description: 'The run ended.' },
        401: errorResponse('The bearer secret is missing or wrong.'),
        404: errorResponse('The admin routes are off: the service has no admin secret.'),
        409: errorResponse('A run of this job is already in progress, here or on another instance.'),
        500: internalError,
      },
    });

    admin.post(
      '/admin/schema/discover',
      {
        schema: adminSchema(
          'discoverSchemas',
          'Run schema discovery',
          'Starts a real discovery run on the live index and blocks until the run ends; a second call during a run answers 409.',
          "Finds the indexable schemas on each synced chain's EAS Scan endpoint and stores them. The timer runs it too.",
        ),
      },
      async (_request, reply) => {
        if (!(await jobs.discover())) return sendError(reply, 409, 'run_in_progress', 'A discovery run is already in progress.');
        return reply.code(204).send();
      },
    );
    const syncSchema = adminSchema(
      'syncAttestations',
      'Run a sync',
      'Starts a real sync run on the live index and blocks until the run ends; a second call during a run answers 409.',
      'Fetches new attestations on the stored indexable schemas from EAS Scan and stores a record for each. ' +
        '`chain` and `schema` each narrow the run; with neither, it covers every synced chain and stored schema. The timer runs it too.',
    );
    admin.post(
      '/admin/sync',
      {
        schema: {
          ...syncSchema,
          querystring: {
            type: 'object',
            properties: {
              chain: { ...chainParam, description: 'Syncs only this chain.' },
              schema: { ...text, description: 'Syncs only the attestations of this schema, by its UID.' },
            },
          },
          response: { ...syncSchema.response, 400: badRequest },
        },
      },
      async (request, reply) => {
        const { chain, schema } = request.query as { chain?: number; schema?: string };
        // Schema UIDs are stored as the engine writes them, in lowercase hex.
        const ran = await jobs.sync({ chain, schema: schema?.toLowerCase() });
        if (!ran) return sendError(reply, 409, 'run_in_progress', 'A sync run is already in progress.');
        return reply.code(204).send();
      },
    );
    admin.post(
      '/admin/reprocess',
      {
        schema: adminSchema(
          'reprocessRecords',
          'Run a reprocess',
          'Starts a real reprocess run on the live index and blocks until the run ends; a second call during a run answers 409.',
          "Runs every stored record's raw data through the engine again, so that records take the current rules. " +
            'A record the run cannot store keeps its stored result. The timer runs it too.',
        ),
      },
      async (_request, reply) => {
        if (!(await jobs.reprocess())) return sendError(reply, 409, 'run_in_progress', 'A reprocess run is already in progress.');
        return reply.code(204).send();
      },
    );
  });

  const stopScheduler = startScheduler(options.schedule ?? {}, jobs, (job, error) =>
    app.log.error({ err: error, job }, `the scheduled ${job} run failed`),
  );
  // Closing waits for no job run: before the server stops, the timers stop and each run in progress loses its lock
  // session, which frees its lock, so the pool ends at once. A run fails once it next uses the closed pool.
  app.addHook('preClose', async () => {
    stopScheduler();
    closing.abort();
  });
  app.addHook('onClose', async () => {
    await pool.end();
  });
  return app;
}

/** The live service, which the guide's examples call. */
const liveService = 'https://indexer.decentralizedgeo.org';

/**
 * An example in the guide: a `curl` of the live service, and the keys its response has. The guide's test runs each
 * against the test app.
 */
const example = (path: string, keys: string) => ['```bash', `curl '${liveService}${path}'`, `# keys: ${keys}`, '```'].join('\n');

/**
 * The consumer guide, in `info.description`: Markdown, each `##` heading a sidebar entry in the reference. Operation,
 * parameter and field descriptions say the rest. Examples use Base Sepolia records the tests hold too.
 */
const guide = [
  'geo-index serves location attestations from [EAS](https://attest.org), on every chain it supports, as a REST API and as ' +
    'OGC API Features. Each record is one attestation, with the geometry and flags the index derived from it under the ' +
    '[Location Protocol](https://spec.decentralizedgeo.org/introduction/overview/).',
  'Everything in the index is public and permanent: it mirrors attestations that are already public, and there is no takedown or hiding.',
  '## Start here',
  `The base URL is \`${liveService}\`. No key is needed. Each client address may make 300 requests a minute; past that, ` +
    'the service answers 429, and `Retry-After` gives the seconds to wait. A web page on any origin may call the public routes.',
  'The same records are served two ways:',
  [
    '- **REST**, under `/v1`: `GET /v1/record/list` lists records and `GET /v1/record/{uid}` gives one in full.',
    '- **OGC API Features**, under `/collections`: the same list, for GIS clients such as QGIS.',
  ].join('\n'),
  example('/v1/record/list?limit=10', 'type, features, links'),
  '## Reading a record',
  'A list is a GeoJSON `FeatureCollection`. Each feature\'s `geometry` is GeoJSON in CRS84, longitude first, and its ' +
    '`properties` hold the record:',
  [
    '- `uid` and `chain_id` name the attestation: the same UID can exist on more than one chain.',
    '- `attester`, `recipient`, `schema_uid` and `time` are the attestation as EAS holds it.',
    '- `lp_version`, `srs`, `location_type` and `location` are the four Location Protocol base fields, exactly as attested.',
    "- `extras` holds every other field of the attestation, under the schema's own names.",
    '- `event_time` is when the attested event happened, read from an event-time field in `extras`; null when none gives one.',
    '- `type` is where the attestation lives: `onchain` or `offchain`.',
    '- `source` is where the index got it: `eas_scan` from EAS Scan, or `geo_index` when it was submitted to the index directly.',
    '- `signature_status` is null onchain. An offchain record\'s is `not_verified`: the index has not checked its signature, ' +
      'so verify the record\'s `signed_package` before you trust it.',
  ].join('\n'),
  '**The two flags** judge form, never whether a claim is true:',
  [
    '- `location_valid`: the location is geospatially valid for its location type.',
    '- `compliant`: the record passes every check of the Location Protocol version it claims, and is location-valid. ' +
      'Legacy records, which claim no version, are never compliant.',
  ].join('\n'),
  "`issues` lists the code of each finding about the record: those that turn a flag false, and those that affect neither. " +
    'A record with a false flag is still kept and served. `GET /v1/issue/list` gives each code\'s message and the flag it affects:',
  example('/v1/issue/list', 'issues'),
  'One record in full, by its UID, adds its raw data and each issue\'s message. `chain` chooses the chain when the UID ' +
    'exists on more than one:',
  example('/v1/record/0x91b0925813b81dcf6cc4c04de971dcb2d1ca3aa61dd0c5d4b736b0fbfc39b1ec?chain=84532', 'uid, attester, location_valid, compliant, issues'),
  '**What a list leaves out.** By default a list holds the records that are mappable, which have a geometry, and not revoked. ' +
    '`has_geometry=any` adds those with no geometry (an address can be location-valid with none), and `revoked=any` the ' +
    'revoked ones. Filtering by `location_valid` or `issue` lifts the geometry default too.',
  '## Recipes',
  'Filters combine with AND. Addresses and UIDs match in any letter case. A parameter the route does not define is ' +
    'refused with 400, so a misspelt filter never lists everything. `GET /v1/record/list` lists every filter, among them ' +
    '`schema`, `recipient`, `compliant`, `lp_version` and `geometry_type`.',
  '**In an area.** `bbox` is `west,south,east,north` in degrees, and keeps the records whose geometry intersects the box. San Francisco:',
  example('/v1/record/list?bbox=-122.52,37.70,-122.35,37.83', 'features, links'),
  '**By attester.**',
  example('/v1/record/list?attester=0x2cc5df15a2418d0daebcc89f88b4384624db9a28', 'features, links'),
  '**By chain.** `chain` takes an EIP-155 chain id, and `testnet=false` keeps the mainnets. `GET /v1/chain/list` lists the chains:',
  example('/v1/record/list?chain=84532', 'features, links'),
  example('/v1/chain/list', 'chains'),
  '**By attestation time.** `datetime` takes an RFC 3339 instant, or a range `start/end` with both ends included; `..` leaves an end open:',
  example('/v1/record/list?datetime=2026-01-01T00:00:00Z/..', 'features, links'),
  '**By event time.** `event_time` is written as `datetime` is, and keeps the records whose event happened within it:',
  example('/v1/record/list?event_time=2026-10-15T00:00:00Z/2026-10-17T00:00:00Z', 'features, links'),
  '**By an extra field.** `extras.<name>=<value>` keeps the records whose extra field of that name has that value. ' +
    'URL-encode the value:',
  example('/v1/record/list?extras.memo=London%20point%20-%20onchain%20attestation%20demo', 'features, links'),
  '**Together.** One attester\'s records in London:',
  example('/v1/record/list?attester=0x2cc5df15a2418d0daebcc89f88b4384624db9a28&bbox=-0.25,51.3,0,51.7', 'features, links'),
  '## Paging',
  'A list gives `limit` records a page, 100 by default, newest attestation first. While records remain, `links` holds a ' +
    'link with `rel` `next`: follow its `href` as given, until a page has none. Never build a `cursor` yourself.',
  example('/v1/record/list?limit=2', 'features, links'),
  '`limit` is at most 1000. The REST list refuses a greater limit with 400; the OGC items route takes it as 1000, as OGC API Features asks.',
  'To keep a copy in step, pull the changes since your last pull with `updated_since`: its description on `GET /v1/record/list` says how.',
  '## Times',
  'Every time in a response is an integer in Unix seconds, and a time that is not set is `null`, never 0. The `datetime` ' +
    'and `event_time` filters take RFC 3339, as OGC API Features does: `2026-01-30T22:39:58Z`, or with an offset, ' +
    '`2026-01-30T23:39:58+01:00`, its `+` written `%2B` in a URL. A date alone, or a time with no offset, is refused. ' +
    '`updated_since` takes Unix seconds.',
  '## Data lag',
  'The index reads attestations from EAS Scan, every chain in turn, every 10 minutes, and a run that takes longer delays ' +
    'the next. A new attestation usually appears within 20 minutes of EAS Scan showing it, and so does a revocation. The ' +
    'index looks for new schemas once a day, so the first attestations of a new schema can take a day. ' +
    '`GET /v1/chain/list` gives each chain\'s `last_synced_at`, and `last_sync_error` when its last sync failed.',
  '## Load into QGIS',
  'QGIS reads the index as OGC API Features:',
  [
    '1. Open **Layer → Data Source Manager → WFS / OGC API - Features** and click **New**.',
    `2. Name the connection, set its URL to \`${liveService}/\` and its version to **OGC API - Features**, and click **OK**.`,
    '3. Click **Connect**, choose collection `all` or a schema\'s collection, and click **Add**.',
  ].join('\n'),
  'Tick **Only request features overlapping the view extent** to load the records in view, not all of them. ' +
    'Collection `all` holds every record; each schema the index holds a record of is a collection named by its UID. ' +
    'Items take the same filters and defaults as the REST list:',
  example('/collections/all/items?bbox=-0.25,51.3,0,51.7&limit=10', 'features, links'),
].join('\n\n');

/** The tags, in their order in the reference, each with its description. */
const tagDescriptions = {
  'OGC API Features':
    'The records as OGC API Features Part 1, with GeoJSON and OpenAPI 3.0, for GIS clients: see Load into QGIS. Collection ' +
    '`all` holds every record, and each schema the index holds a record of is a collection named by its UID.\n\n' +
    example('/collections', 'collections'),
  Records:
    'The REST list of records, and one record in full. See Reading a record, Recipes and Paging.',
  Schemas:
    'The EAS schemas the index knows, indexable or not, each with its generation (the era of Location Protocol field ' +
    'names it uses) and record count. A schema\'s UID is the `schema` filter of a list and the id of its OGC collection.\n\n' +
    example('/v1/schema/list?has_records=true', 'schemas'),
  Reference:
    'The service itself: its chains and their sync, the issue lookup table, record counts, its health, and this document.\n\n' +
    example('/v1/stats', 'chain, schema'),
  Admin:
    'For operators, not consumers: manual job runs behind a bearer secret. See the ' +
    '[deploy guide](https://github.com/DecentralizedGeo/geo-index/blob/main/docs/deploy.md).',
};

/** Answers with the body every error response has. */
function sendError(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return reply.code(status).send({ code, message });
}

/** The body of every error response. */
const errorBody = {
  type: 'object' as const,
  required: ['code', 'message'],
  additionalProperties: false,
  properties: {
    code: { type: 'string' as const, description: 'What went wrong, as a stable code, such as `bad_request` or `not_found`.' },
    message: { type: 'string' as const, description: 'What went wrong, for a person to read.' },
    chains: { type: 'array' as const, items: { type: 'integer' as const }, description: 'The chains to choose from, when a UID exists on more than one.' },
  },
};

/** An error response, as the document describes it. */
const errorResponse = (description: string) => ({ ...errorBody, description });
const badRequest = errorResponse('A parameter is not valid, or is not one the route defines: the message says which.');
const internalError = errorResponse('Internal error.');
const rateLimited = errorResponse(
  'Too many requests from this client in the last minute. `Retry-After` gives the seconds to wait; every response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`.',
);

/**
 * The public POST paths a browser app on another origin may call, such as an intake route (#54). Every other public
 * route is GET or HEAD only, and the admin routes never take a cross-origin request.
 */
export const corsPostPaths = new Set<string>();

/** The headers a browser app may read on a cross-origin response: what it needs to back off from the rate limit. */
const exposedHeaders = ['Retry-After', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'];

/**
 * The CORS options for a request: any origin, never with credentials, may read a public route by GET or HEAD, and
 * POST to a path in `corsPostPaths` with a JSON body. An admin route sends no CORS header, and neither does a preflight
 * asking for a method its path does not allow: such a preflight falls through to the JSON 404.
 */
function corsOptions(request: FastifyRequest): FastifyCorsOptions {
  const path = request.url.split('?')[0];
  if (path === '/admin' || path.startsWith('/admin/')) return { origin: false };
  const post = corsPostPaths.has(path);
  const methods = post ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD'];
  const asked = request.headers['access-control-request-method'];
  if (request.method === 'OPTIONS' && typeof asked === 'string' && !methods.includes(asked.toUpperCase())) return { origin: false };
  return {
    origin: '*',
    methods,
    ...(post && { allowedHeaders: ['Content-Type'] }),
    exposedHeaders,
    maxAge: 86400,
    // A bare OPTIONS, with no preflight headers, is still answered with 204 rather than text/plain 400.
    strictPreflight: false,
  };
}

/** Each client's budget: requests per minute, shared by every route that sets no limit of its own. */
const requestsPerMinute = 300;

/** A UID in a path: `0x` and 64 hex digits, in any letter case. */
const uidParam = { type: 'string' as const, pattern: '^0x[0-9a-fA-F]{64}$' };

/** The path parameters of a collection's routes. */
const collectionParams = {
  type: 'object' as const,
  required: ['collectionId'],
  properties: {
    collectionId: { type: 'string' as const, description: '`all`, or the UID of a schema the index holds a record of.' },
  },
};

/** How the list operations describe the `extras.<name>` filters, which OpenAPI 3.0 cannot declare as parameters by name pattern. */
const extrasFilterText =
  '**Extra fields.** A parameter `extras.<name>` keeps the records whose extra field of that name has the value given, ' +
  'such as `extras.memo=hello` for the records whose attestation has a field `memo` equal to `hello`.';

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

/** A schema in full, as both schema routes show it. */
const schemaBody = {
  type: 'object' as const,
  required: ['uid', 'schema_string', 'indexable', 'generation', 'problems', 'rules_version', 'record_count', 'chains'],
  additionalProperties: false,
  properties: {
    uid: { type: 'string' as const },
    schema_string: { type: 'string' as const, description: 'The schema as EAS registers it: its fields, by type and name.' },
    // ADR 0004.
    indexable: {
      type: 'boolean' as const,
      description:
        'False only for a stored schema a later rule set no longer finds indexable: its records are kept and served, and no new ones are synced.',
    },
    generation: {
      type: ['string', 'null'],
      enum: ['legacy', '0.1', '0.2', null],
      description: 'The era of Location Protocol field names the schema uses; null for a schema that is not indexable.',
    },
    problems: { type: 'array' as const, items: { type: 'string' as const }, description: "The schema's problem codes." },
    rules_version: { type: 'string' as const, description: 'The rule set the schema was last classified under.' },
    record_count: { type: 'integer' as const, description: 'How many records the index holds of the schema, on every chain.' },
    chains: { type: 'array' as const, items: { type: 'integer' as const }, description: 'The chains the schema is registered on.' },
  },
};
/** The columns of `schemas s` that give a schema in full. */
const schemaColumns = `s.uid, s.schema_string, s.indexable, s.generation, s.problems, s.rules_version,
  (SELECT count(*) FROM records r WHERE r.schema_uid = s.uid) AS record_count,
  ARRAY(SELECT sc.chain_id FROM schema_chains sc WHERE sc.uid = s.uid ORDER BY sc.chain_id) AS chains`;

/**
 * A chain id in a query string: an integer a JavaScript number holds exactly, so
 * that the value queried is the value sent and Postgres can take it as a bigint.
 */
const chainParam = { type: 'integer' as const, minimum: -Number.MAX_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER };

/** A decimal number in a query string pattern, such as a `bbox` coordinate. */
const decimal = String.raw`-?\d+(?:\.\d+)?`;

const nullable = (type: string, description?: string) => ({ type: [type, 'null'], ...(description && { description }) });

/** A record count for each of the given values. */
const counts = (...values: string[]) => ({
  type: 'object' as const,
  required: values,
  additionalProperties: false,
  properties: Object.fromEntries(values.map((value) => [value, { type: 'integer' as const }])),
});

/** One record in full (design §10.2). Times are Unix seconds, or null when unset (ADR 0008). */
const recordBody = {
  type: 'object' as const,
  required: [
    'uid', 'chain_id', 'schema_uid', 'type', 'source', 'attester', 'recipient', 'time', 'expiration_time', 'revocation_time',
    'ref_uid', 'revocable', 'tx_hash', 'lp_version', 'srs', 'location_type', 'location', 'event_time', 'extras', 'geometry', 'data_hex',
    'signed_package', 'signature_status', 'location_valid', 'compliant', 'issues', 'source_srid', 'engine_version', 'rules_version',
    'ingested_at', 'updated_at',
  ],
  additionalProperties: false,
  properties: {
    uid: { type: 'string', description: "The attestation's UID." },
    chain_id: { type: 'integer', description: 'The chain the record is keyed on, with its UID.' },
    schema_uid: { type: 'string' },
    type: { type: 'string', enum: ['onchain', 'offchain'], description: "Where the record's attestation lives." },
    source: { type: 'string', enum: ['eas_scan', 'geo_index'], description: "Where the index got the record's attestation." },
    attester: { type: 'string', description: 'The address that made the attestation; offchain, the address that signed it.' },
    recipient: nullable('string'),
    time: { type: 'integer', description: 'When the attestation was made: its block time onchain, the time its signer wrote offchain.' },
    expiration_time: nullable('integer'),
    revocation_time: nullable('integer', 'When the attestation was revoked; null while the index knows of no revocation.'),
    ref_uid: nullable('string', 'The UID of the attestation this one refers to, if any.'),
    revocable: { type: 'boolean' },
    tx_hash: nullable('string', 'The onchain transaction, so a caller can check the record against the chain.'),
    lp_version: nullable('string', 'The Location Protocol version the attestation claims, as attested.'),
    srs: nullable('string', 'The spatial reference system of the location, as attested.'),
    location_type: nullable('string', 'The form of the location, as attested.'),
    location: {
      type: ['array', 'string', 'null'],
      items: { type: 'string' },
      description: 'As attested, in JSON-safe form: a string, or an array for an array-typed field.',
    },
    // ADR 0011.
    event_time: nullable(
      'integer',
      'When the attested event happened, in Unix seconds: read from the first of the fields `event_timestamp`, `eventTimestamp`, ' +
        '`actionDate` and `timestamp` that gives one instant, whose value stays in `extras` as attested. The issues say how it was ' +
        'read (a unit by size, a year or date alone, a time with no offset) or that a field was skipped. Null when no field gives one.',
    ),
    extras: {
      type: 'object',
      additionalProperties: true,
      description: "Every other field of the attestation, event-time fields included, by the schema's own name, never flattened into the record.",
    },
    geometry: {
      description: 'GeoJSON in CRS84, or null when the record has none.',
      type: ['object', 'null'],
      required: ['type', 'coordinates'],
      additionalProperties: false,
      properties: { type: { type: 'string' }, coordinates: { type: 'array' } },
    },
    data_hex: nullable(
      'string',
      "The attestation's ABI data exactly as received (an offchain record's from its signed package), so a caller can decode it and compare.",
    ),
    signed_package: nullable('string', "An offchain record's signed package, exactly as received, so a caller can verify its signature; null onchain."),
    signature_status: {
      type: ['string', 'null'],
      enum: ['not_verified', null],
      description: "Whether the index has verified an offchain record's signature itself; null onchain.",
    },
    location_valid: { type: 'boolean', description: 'Whether the location is geospatially valid for its location type.' },
    compliant: { type: 'boolean', description: 'Whether the record passes every check of the Location Protocol version it claims.' },
    issues: {
      description: 'Every issue in full: the issue lookup table gives its message and the flag it affects.',
      type: 'array',
      items: {
        type: 'object',
        required: ['code', 'field', 'detail', 'message', 'affects'],
        additionalProperties: false,
        properties: {
          code: { type: 'string' },
          field: nullable('string'),
          detail: nullable('string'),
          message: { type: 'string' },
          affects: { type: 'string', enum: ['location_valid', 'compliant', 'none'] },
        },
      },
    },
    source_srid: nullable('integer', 'The SRID the record\'s `srs` resolved to (4326 for CRS84), or null when it does not resolve.'),
    engine_version: { type: 'string', description: 'The engine that last processed the record.' },
    rules_version: { type: 'string', description: 'The rule set the record was last judged under.' },
    ingested_at: { type: 'integer', description: 'When the index first stored the record.' },
    updated_at: { type: 'integer', description: 'When something stored about the record last changed; equal to `ingested_at` until then.' },
  },
};

/** No U+0000, which Postgres text cannot hold: a query or path value holding it is refused. */
const noNul = '^[^\\u0000]*$';

/** A free-text query or path value. */
const text = { type: 'string' as const, pattern: noNul };

/** The parameters of a list query (design §10.1), as the REST list route and the OGC items route both take them. */
const listParameters = {
  chain: { ...chainParam, description: 'Keeps the records on this chain.' },
  testnet: { type: 'boolean', description: 'Keeps the records on testnets (true), or on mainnets (false).' },
  schema: { ...text, description: 'Keeps the records of this schema, by its UID, in any letter case.' },
  attester: { ...text, description: 'Keeps the records this address attested, in any letter case.' },
  recipient: { ...text, description: 'Keeps the records with this recipient address, in any letter case.' },
  type: { type: 'string', enum: ['onchain', 'offchain'], description: "Keeps the records whose attestation lives there." },
  source: { type: 'string', enum: ['eas_scan', 'geo_index'], description: "Keeps the records the index got from there." },
  signature_status: {
    type: 'string',
    enum: ['verified', 'failed', 'not_verified'],
    description: 'Keeps the offchain records whose signature the index found so.',
  },
  location_type: { ...text, description: 'Keeps the records with this location type, exactly as attested.' },
  lp_version: { ...text, description: 'Keeps the records claiming this version, exactly as attested: `0.2` is not `0.2.0`.' },
  compliant: { type: 'boolean', description: 'Keeps the compliant records (true), or those that are not (false).' },
  location_valid: {
    type: 'boolean',
    description:
      'Keeps the location-valid records (true), or those that are not (false). No default. Lifts the `has_geometry` default when `has_geometry` is not given.',
  },
  issue: {
    ...text,
    description: 'An issue code: keeps the records carrying it. Lifts the `has_geometry` default when `has_geometry` is not given.',
  },
  has_geometry: {
    type: 'string',
    enum: ['true', 'false', 'any'],
    description: '`true` by default: `false` keeps the records with no geometry, and `any` lifts the default.',
  },
  revoked: {
    type: 'string',
    enum: ['true', 'false', 'any'],
    description: '`false` by default: `true` keeps the revoked records, and `any` lifts the default. `updated_since` lifts it too.',
  },
  geometry_type: { type: 'string', enum: geometryKinds, description: 'Keeps the records whose geometry is of this kind.' },
  bbox: {
    type: 'string',
    pattern: `^${decimal},${decimal},${decimal},${decimal}$`,
    description: '`west,south,east,north` in degrees: keeps the records whose geometry intersects the box.',
  },
  datetime: {
    type: 'string',
    description:
      'Attestation time: an RFC 3339 instant, or a range `start/end` with both ends included, either end `..` or empty to leave it open, but not both.',
  },
  event_time: { type: 'string', description: 'Event time, written as `datetime`: keeps the records whose `event_time` is within it.' },
  updated_since: {
    type: 'integer',
    // The seconds of the years 0000 to 9999, as RFC 3339 writes them, all within Postgres's timestamps.
    minimum: -62167219200,
    maximum: 253402300799,
    description:
      'Unix seconds: keeps the records whose `updated_at` is at or after this second, oldest change first, revoked records included. ' +
      'A record revoked since the last pull appears again, with its `revocation_time` set. ' +
      'A consumer pulls again from an overlap before the latest `updated_at` it holds and upserts each record by its id, since a record ' +
      'stored late can fall behind its position. It pulls with `has_geometry=any` to hear of a record that lost its geometry or ' +
      'stopped being location-valid, which the default leaves out.',
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: 1000,
    default: 100,
    description: 'Records per page. At most 1000: a greater limit is refused, where the OGC items route takes it as 1000.',
  },
  cursor: { type: 'string', description: 'Opaque: the `next` link of the page before carries it.' },
};

const listQuerystring = {
  type: 'object' as const,
  properties: listParameters,
  /** `extras.<name>`: keeps the records whose extra field of that name has the value given. */
  patternProperties: { '^extras\\.': text },
  // Any other parameter is refused, so that a misspelt filter does not list everything (Part 1 Core, /req/core/query-param-unknown).
  propertyNames: { anyOf: [{ enum: Object.keys(listParameters) }, { pattern: '^extras\\.[^\\u0000]*$' }] },
};

/**
 * The parameters of an OGC items request: a list query's, except that a limit over the maximum is taken as the
 * maximum, not refused, as Part 1 Core asks.
 */
const itemsQuerystring = {
  ...listQuerystring,
  properties: {
    ...listQuerystring.properties,
    bbox: {
      type: 'string',
      pattern: `^${decimal},${decimal},${decimal},${decimal}(?:,${decimal},${decimal})?$`,
      description:
        '`west,south,east,north` in degrees, or `west,south,min height,east,north,max height`, whose heights are ignored: ' +
        'keeps the records whose geometry intersects the box.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      default: 100,
      description: 'Items per page. At most 1000: a greater limit is taken as 1000, as Part 1 Core asks, where the REST list refuses it.',
    },
  },
};

/**
 * The items route's `limit`, `bbox` and `datetime` as Part 1 Core defines them (/req/core/fc-limit-definition,
 * fc-bbox-definition, fc-time-definition): form style, not exploded, `bbox` as an array of four or six numbers, and
 * `limit` with its maximum. These are declared in the document only: the route still reads `bbox` from its text,
 * and still takes a greater limit as the maximum rather than refusing it. `limit` moves to
 * `components.parameters.limit`, the one place QGIS reads its page size and maximum from.
 */
function withItemsParameterDefinitions<T extends { paths?: Record<string, any>; components?: Record<string, any> }>(document: T): T {
  const parameters: any[] = document.paths?.['/collections/{collectionId}/items']?.get?.parameters ?? [];
  for (const [index, parameter] of parameters.entries()) {
    if (!['limit', 'bbox', 'datetime'].includes(parameter.name)) continue;
    Object.assign(parameter, { style: 'form', explode: false });
    // Comma-separated numbers in form style, read by the route from the text as sent.
    if (parameter.name === 'bbox') parameter.schema = { type: 'array', minItems: 4, maxItems: 6, items: { type: 'number' } };
    if (parameter.name === 'limit') {
      parameter.schema = { ...parameter.schema, maximum: listQuerystring.properties.limit.maximum };
      document.components = { ...document.components, parameters: { ...document.components?.parameters, limit: parameter } };
      parameters[index] = { $ref: '#/components/parameters/limit' };
    }
  }
  return document;
}

/** A list's next page: the same query from the cursor, its other parameters as the caller sent them. */
function nextHref(request: FastifyRequest, path: string, cursor: string): string {
  const search = new URLSearchParams(request.url.split('?')[1]);
  search.set('cursor', cursor);
  return `${path}?${search}`;
}

/** A record as a list shows it: a GeoJSON feature whose id is `{chainId}:{uid}` (design §10.1). */
const featureBody = {
  type: 'object' as const,
  required: ['type', 'id', 'geometry', 'properties'],
  additionalProperties: false,
  properties: {
    type: { type: 'string', enum: ['Feature'] },
    id: { type: 'string', description: "Opaque: use it as given, as an item's feature id." },
    geometry: recordBody.properties.geometry,
    properties: {
      type: 'object',
      required: [
        'uid', 'chain_id', 'testnet', 'schema_uid', 'type', 'source', 'attester', 'recipient', 'time', 'expiration_time',
        'revocation_time', 'ref_uid', 'revocable', 'tx_hash', 'lp_version', 'srs', 'location_type', 'location',
        'event_time', 'extras', 'signature_status', 'location_valid', 'compliant', 'issues',
        'ingested_at', 'updated_at',
      ],
      additionalProperties: false,
      properties: {
        ...Object.fromEntries(
          Object.entries(recordBody.properties).filter(
            ([name]) => !['geometry', 'data_hex', 'signed_package', 'source_srid', 'engine_version', 'rules_version'].includes(name),
          ),
        ),
        testnet: { type: 'boolean', description: 'Whether the chain is a testnet.' },
        issues: {
          type: 'array',
          items: { type: 'string' },
          description: "Each issue's code only; `GET /v1/issue/list` gives its meaning, and the record route gives it in full.",
        },
      },
    },
  },
};

/** A page of a record list, with a `next` link while records remain. */
const featureCollectionBody = {
  type: 'object' as const,
  required: ['type', 'features', 'links'],
  additionalProperties: false,
  properties: {
    type: { type: 'string', enum: ['FeatureCollection'] },
    features: { type: 'array', items: featureBody },
    links: {
      type: 'array',
      items: {
        type: 'object',
        required: ['rel', 'type', 'href'],
        additionalProperties: false,
        properties: {
          rel: { type: 'string', enum: ['self', 'next'] },
          type: { type: 'string' },
          href: { type: 'string', description: 'Absolute: follow it as given.' },
        },
      },
    },
  },
};

const openApiType = 'application/vnd.oai.openapi+json';
/** The API reference, which the api-reference container serves beside the service (docs/deploy.md). */
const apiReference = 'https://indexer.decentralizedgeo.org/docs/';
const geoJsonType = 'application/geo+json';

/** An OGC API link: its relation to the document it is in, its media type and its absolute URL. */
const linkBody = {
  type: 'object' as const,
  required: ['rel', 'type', 'href'],
  additionalProperties: false,
  properties: { rel: { type: 'string' as const }, type: { type: 'string' as const }, href: { type: 'string' as const } },
};
const linksBody = { type: 'array' as const, items: linkBody };

/** The OGC API landing page. */
const landingPageBody = {
  type: 'object' as const,
  required: ['title', 'description', 'links'],
  additionalProperties: false,
  properties: { title: { type: 'string' as const }, description: { type: 'string' as const }, links: linksBody },
};

/** The OGC API conformance declaration: the URI of each conformance class the service implements. */
const conformanceBody = {
  type: 'object' as const,
  required: ['conformsTo'],
  additionalProperties: false,
  properties: { conformsTo: { type: 'array' as const, items: { type: 'string' as const } } },
};

/** An OGC API collection: `all`, or a schema by its UID (design §10.1). */
const collectionBody = {
  type: 'object' as const,
  required: ['id', 'links'],
  additionalProperties: false,
  properties: { id: { type: 'string' as const }, links: linksBody },
};

/** The OGC API collections. */
const collectionsBody = {
  type: 'object' as const,
  required: ['links', 'collections'],
  additionalProperties: false,
  properties: { links: linksBody, collections: { type: 'array' as const, items: collectionBody } },
};

/** A page of an OGC API collection's items. */
const itemsBody = {
  ...featureCollectionBody,
  properties: { ...featureCollectionBody.properties, links: linksBody },
};

/** One record of an OGC API collection, linking to itself and its collection. */
const itemBody = {
  ...featureBody,
  required: [...featureBody.required, 'links'],
  properties: { ...featureBody.properties, links: linksBody },
};

/** Whether an Authorization header carries the secret, compared in constant time. */
function isBearer(header: string | undefined, secret: string): boolean {
  const sent = createHash('sha256').update(header ?? '').digest();
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(sent, expected);
}
