// OGC API Features Part 1 Core, with GeoJSON and OpenAPI 3.0 (design §10.1, ADR 0007), at seam B.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };

interface Link {
  rel: string;
  type?: string;
  href: string;
}

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  // As the record list's suite arranges it (fixtures README): five schemas with records across Base Sepolia and
  // Sepolia, the legacy one on both, and the other schemas both schema pages list with none.
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      [baseSepolia]: [
        'base-sepolia-proofmode-page-1',
        'base-sepolia-proofmode-page-2',
        'base-sepolia-0x3902cc7b-page-1',
        'base-sepolia-0x7e142d0c-page-1',
        'base-sepolia-legacy-page-1',
        'base-sepolia-legacy-page-2',
        { request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' },
      ],
      [sepolia]: ['base-sepolia-legacy-page-1', 'sepolia-0x5894dbce-page-1'],
    },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

/** Gets a route by its OpenAPI path template, sending `url` as given, and expects a 200. */
async function get<T>(template: string, url = template): Promise<T> {
  const response = await service.request('GET', template, { url });
  expect(response.status).toBe(200);
  return response.body as T;
}

/** The one link of a relation, by its relation type. */
function linkOf(links: Link[], rel: string): Link {
  const found = links.filter((link) => link.rel === rel);
  expect(found, `one ${rel} link`).toHaveLength(1);
  return found[0];
}

test('the landing page links to itself, the API definition and its reference, the conformance declaration and the collections', async () => {
  const landingPage = await get<{ links: Link[] }>('/');
  const { links } = landingPage;

  expect(linkOf(links, 'self').type).toBe('application/json');
  expect(await get('/', linkOf(links, 'self').href)).toEqual(landingPage);
  // The API reference, which a static container in the same stack serves at /docs (docs/deploy.md).
  expect(linkOf(links, 'service-doc')).toEqual({ rel: 'service-doc', type: 'text/html', href: 'https://indexer.decentralizedgeo.org/docs/' });

  expect(linkOf(links, 'service-desc').type).toBe('application/vnd.oai.openapi+json;version=3.0');
  expect(await get<{ openapi: string }>('/openapi.json', linkOf(links, 'service-desc').href)).toMatchObject({ openapi: expect.stringMatching(/^3\.0\./) });
  expect(await get('/conformance', linkOf(links, 'conformance').href)).toHaveProperty('conformsTo');
  expect(await get('/collections', linkOf(links, 'data').href)).toHaveProperty('collections');
});

test('the conformance declaration lists Part 1 Core, GeoJSON and OpenAPI 3.0', async () => {
  const { conformsTo } = await get<{ conformsTo: string[] }>('/conformance');

  expect(conformsTo.toSorted()).toEqual([
    'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core',
    'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson',
    'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30',
  ]);
});

// The schemas the fixtures put records on, in UID order: ProofMode's, the 0.2 point-and-polygon schema, the 0.2.0
// schema, the legacy schema on both chains, and Sepolia's legacy uint40[] schema.
const schemasWithRecords = [
  '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd',
  '0x5894dbce58b99f80288b8a9e06bc4763d2df445b4c9e9f6ff302ab66aabec0fe',
  '0x7e142d0cf99968d3b5d87cb4ec232f4fcca52fd15b808a073bd588526529111c',
  '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
  '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
];
interface Collection {
  id: string;
  links: Link[];
}

test('the collections are all, then one per schema with records, and a schema with none has no collection', async () => {
  const { collections } = await get<{ collections: Collection[] }>('/collections');

  expect(collections.map((collection) => collection.id)).toEqual(['all', ...schemasWithRecords]);
  // The schemas both schema pages list that no attestation page puts a record on.
  const { schemas } = await get<{ schemas: { uid: string }[] }>('/v1/schema/list', '/v1/schema/list?has_records=false');
  expect(schemas.length).toBeGreaterThan(0);
  expect(schemas.map((schema) => schema.uid)).not.toContain(expect.toBeOneOf(schemasWithRecords));
});

test('the collections link to themselves, and each collection to its own document, which describes it alike', async () => {
  const { links, collections } = await get<{ links: Link[]; collections: Collection[] }>('/collections');

  expect(await get('/collections', linkOf(links, 'self').href)).toEqual({ links, collections });
  for (const collection of collections) {
    expect(await get('/collections/{collectionId}', linkOf(collection.links, 'self').href)).toEqual(collection);
  }
});

test('a collection that is neither all nor a schema with records is not found, nor are its items', async () => {
  for (const id of ['nothing', schemasWithRecords[0].replace(/.$/, '0')]) {
    for (const template of ['/collections/{collectionId}', '/collections/{collectionId}/items']) {
      const response = await service.request('GET', template, { params: { collectionId: id } });
      expect(response.status, `${template} ${id}`).toBe(404);
    }
  }
});

interface Feature {
  type: 'Feature';
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
  links?: Link[];
}
interface FeatureCollection {
  type: 'FeatureCollection';
  features: Feature[];
  links: Link[];
}

/** A collection's items link, with the query string given. */
async function itemsOf(id: string, query = ''): Promise<FeatureCollection> {
  const { links } = await get<Collection>('/collections/{collectionId}', `/collections/${id}`);
  const items = linkOf(links, 'items');
  expect(items.type).toBe('application/geo+json');
  return get<FeatureCollection>('/collections/{collectionId}/items', `${items.href}${query && `?${query}`}`);
}

/** The REST list's records for the query string given. */
const listed = async (query: string) => (await get<FeatureCollection>('/v1/record/list', `/v1/record/list?${query}`)).features;

test('collection all holds the records the REST list returns, across every chain', async () => {
  const { type, features } = await itemsOf('all', 'limit=1000');

  expect(type).toBe('FeatureCollection');
  expect(features).toEqual(await listed('limit=1000'));
  expect(new Set(features.map((feature) => feature.properties.chain_id))).toEqual(new Set([baseSepolia, sepolia]));
});

// The legacy schema, whose records the fixtures put on both chains.
const legacy = '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2';

test('a schema\'s collection holds the REST list\'s records of that schema, on every chain it is used on', async () => {
  const { features } = await itemsOf(legacy, 'limit=1000');

  // 39 legacy records with a geometry on Base Sepolia, and the 30 replayed on Sepolia.
  expect(features).toHaveLength(69);
  expect(features).toEqual(await listed(`schema=${legacy}&limit=1000`));
  expect(new Set(features.map((feature) => feature.properties.chain_id))).toEqual(new Set([baseSepolia, sepolia]));
});

test('next links walk a collection\'s items page by page, and each page links to itself', async () => {
  const all = await listed(`schema=${legacy}&limit=1000`);
  const pages: Feature[][] = [];
  let page = await itemsOf(legacy, 'limit=30');
  for (;;) {
    pages.push(page.features);
    expect(linkOf(page.links, 'self').type).toBe('application/geo+json');
    expect(await get('/collections/{collectionId}/items', linkOf(page.links, 'self').href)).toEqual(page);
    const next = page.links.filter((link) => link.rel === 'next');
    if (next.length === 0) break;
    expect(next[0].type).toBe('application/geo+json');
    page = await get<FeatureCollection>('/collections/{collectionId}/items', linkOf(page.links, 'next').href);
  }

  expect(pages.map((features) => features.length)).toEqual([30, 30, 9]);
  expect(pages.flat()).toEqual(all);
});

test('the items routes take the REST list\'s filters and defaults, and return the same records for them', async () => {
  for (const query of [
    `chain=${sepolia}`,
    'bbox=-123,37,-122,38',
    'datetime=2026-01-01T00:00:00Z/..',
    'has_geometry=any&revoked=any',
    'issue=unknown_lp_version',
    'type=offchain',
    'extras.memo=hello%20world!',
    'updated_since=0&has_geometry=any',
  ]) {
    const { features } = await itemsOf('all', `${query}&limit=1000`);
    expect(features, query).toEqual(await listed(`${query}&limit=1000`));
    expect(features.length, query).toBeGreaterThan(0);
  }
});

test('the items routes take a time range with an empty open end as the `..` form, and refuse one open at both ends', async () => {
  for (const name of ['datetime', 'event_time']) {
    for (const [empty, dots] of [
      ['2026-10-15T12:31:16Z/', '2026-10-15T12:31:16Z/..'],
      ['/2026-10-16T04:30:30Z', '../2026-10-16T04:30:30Z'],
    ]) {
      const { features } = await itemsOf('all', `${name}=${empty}&limit=1000`);
      expect(features, `${name}=${empty}`).toEqual(await listed(`${name}=${dots}&limit=1000`));
      expect(features.length, `${name}=${empty}`).toBeGreaterThan(0);
    }
    for (const value of ['', '/', '../..', '2024-05-01']) {
      const response = await service.request('GET', '/collections/{collectionId}/items', { url: `/collections/all/items?${name}=${value}` });
      expect(response.status, `${name}=${value}`).toBe(400);
      expect(response.body).toMatchObject({ code: 'bad_request' });
    }
  }
});

test('a limit over the maximum of 1000 is taken as 1000, as Part 1 Core asks, where the REST list refuses it', async () => {
  const response = await service.request('GET', '/collections/{collectionId}/items', { url: '/collections/all/items?limit=1001' });

  expect(response.status).toBe(200);
  expect((response.body as FeatureCollection).features).toEqual(await listed('limit=1000'));
  expect((await service.request('GET', '/v1/record/list', { url: '/v1/record/list?limit=1001' })).status).toBe(400);
});

test('a query parameter the items route does not define is refused with the error body, as Part 1 Core asks', async () => {
  const response = await service.request('GET', '/collections/{collectionId}/items', { url: '/collections/all/items?colour=red' });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
});

/** One record by its feature id in a collection, expecting a 200. */
const itemOf = (collectionId: string, featureId: string) =>
  get<Feature>('/collections/{collectionId}/items/{featureId}', `/collections/${collectionId}/items/${featureId}`);

test('a record is fetched by its feature id {chainId}:{uid}, as the list shows it, linking to itself and its collection', async () => {
  const [listedRecord] = await listed('type=offchain');
  const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';

  expect(listedRecord.id).toBe(`${baseSepolia}:0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362`);
  for (const collectionId of ['all', proofMode]) {
    const { links, ...record } = await itemOf(collectionId, listedRecord.id);
    expect(record).toEqual(listedRecord);
    expect(linkOf(links!, 'self').type).toBe('application/geo+json');
    expect(await get('/collections/{collectionId}/items/{featureId}', linkOf(links!, 'self').href)).toEqual({ ...record, links });
    expect(linkOf(links!, 'collection').type).toBe('application/json');
    expect((await get<Collection>('/collections/{collectionId}', linkOf(links!, 'collection').href)).id).toBe(collectionId);
  }
});

// Revoked by the built revocation page the fake reports for Base Sepolia (fixtures README, "Built revocations").
const revoked = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
// The first attestation on Sepolia's schema 0x5894dbce…, whose location is a uint40[]: it has no geometry.
const geometryLess = '0xd13c90ad41311bc34fbb77fa4395aaae19451850fa3d1b66e6e60e4586fbd8b3';

test('a revoked record and a record with no geometry are fetched by feature id like any other', async () => {
  const revokedRecord = await itemOf('all', `${baseSepolia}:${revoked}`);
  expect(revokedRecord.properties.revocation_time).toEqual(expect.any(Number));

  const geometryLessRecord = await itemOf('all', `${sepolia}:${geometryLess}`);
  expect(geometryLessRecord.geometry).toBeNull();
});

test('a UID on two chains is two records, each fetched by its own chain\'s feature id', async () => {
  // The legacy page replayed on Sepolia puts each of its UIDs on both chains.
  const [newest] = await listed(`chain=${sepolia}&limit=1`);
  const uid = newest.properties.uid as string;

  expect((await itemOf(legacy, `${sepolia}:${uid}`)).properties.chain_id).toBe(sepolia);
  expect((await itemOf(legacy, `${baseSepolia}:${uid}`)).properties.chain_id).toBe(baseSepolia);
  // A UID in any letter case, as the record route takes it.
  expect((await itemOf(legacy, `${sepolia}:0x${uid.slice(2).toUpperCase()}`)).properties.uid).toBe(uid);
});

test('a feature id that is not a record of the collection is not found', async () => {
  const offchain = `${baseSepolia}:0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362`;
  for (const [collectionId, featureId] of [
    // ProofMode's record, asked for in the legacy schema's collection.
    [legacy, offchain],
    ['nothing', offchain],
    // Collection ids are as /collections gives them: a schema's UID in lowercase.
    ['0xDE87BE8A0B537BF996E1A623A3F98AAA51AAD3B3362B56C3FAC10FD81582BA81', offchain],
    // Its UID on a chain it is not on.
    ['all', offchain.replace(String(baseSepolia), '1')],
    ['all', offchain.split(':')[1]],
    ['all', 'not-an-id'],
  ]) {
    const response = await service.request('GET', '/collections/{collectionId}/items/{featureId}', { params: { collectionId, featureId } });
    expect(response.status, `${collectionId} ${featureId}`).toBe(404);
  }
});

test('a bbox of six numbers, with heights, is taken as the box of its four horizontal ones', async () => {
  const { features } = await itemsOf('all', 'bbox=-123,37,-1000,-122.3,38,1000&limit=1000');

  expect(features.length).toBeGreaterThan(0);
  expect(features).toEqual(await listed('bbox=-123,37,-122.3,38&limit=1000'));
  // The box leaves out records just east of it, such as the offchain ProofMode point at -122.084.
  expect(features.length).toBeLessThan((await listed('bbox=-123,37,-122,38&limit=1000')).length);
});

test('a value the items route refuses is a 400 with the error body, as on the REST list', async () => {
  for (const query of ['cursor=not-a-cursor', 'datetime=yesterday', 'limit=0', 'bbox=1,2,3']) {
    const response = await service.request('GET', '/collections/{collectionId}/items', { url: `/collections/all/items?${query}` });
    expect(response.status, query).toBe(400);
    expect(response.body).toMatchObject({ code: 'bad_request' });
  }
});

test('updated_since on the items route lists changes as the REST list does, revoked records included', async () => {
  const { features } = await itemsOf('all', 'updated_since=0&has_geometry=any&limit=1000');

  expect(features.map((feature) => feature.properties.uid)).toContain(revoked);
});

test('behind a TLS proxy the service is told to trust, links take the scheme the proxy forwards', async () => {
  // Production's trust list, and a peer on a private network, as Coolify's proxy is.
  const proxied = await startService({ trustProxy: 'uniquelocal' });
  try {
    const response = await proxied.request('GET', '/', { headers: { 'x-forwarded-proto': 'https' }, remoteAddress: '10.0.1.5' });

    expect(response.status).toBe(200);
    expect(linkOf((response.body as { links: Link[] }).links, 'data').href).toMatch(/^https:\/\//);
  } finally {
    await proxied.close();
  }
});

test('the items route defines limit, bbox and datetime as Part 1 Core asks, so the conformance suite can test them', async () => {
  const { body } = await service.request('GET', '/openapi.json');
  const document = body as {
    paths: Record<string, { get: { parameters: ({ name: string } | { $ref: string })[] } }>;
    components: { parameters?: Record<string, unknown> };
  };
  const parameters = document.paths['/collections/{collectionId}/items'].get.parameters;
  const parameter = (name: string) => parameters.find((candidate) => 'name' in candidate && candidate.name === name);

  // /req/core/fc-limit-definition: a maximum the suite reads to choose the limits it sends. Shared as
  // components.parameters.limit, the one place QGIS reads its page size and maximum from.
  expect(parameters).toContainEqual({ $ref: '#/components/parameters/limit' });
  expect(document.components.parameters?.limit).toMatchObject({
    name: 'limit', in: 'query', required: false, style: 'form', explode: false,
    schema: { type: 'integer', minimum: 1, maximum: 1000, default: 100 },
  });
  // /req/core/fc-bbox-definition and /req/core/fc-time-definition.
  expect(parameter('bbox')).toMatchObject({
    in: 'query', required: false, style: 'form', explode: false,
    schema: { type: 'array', minItems: 4, maxItems: 6, items: { type: 'number' } },
  });
  expect(parameter('datetime')).toMatchObject({ in: 'query', required: false, style: 'form', explode: false });
});

test('a limit over the maximum the document declares is still taken as the maximum, not refused', async () => {
  const { status } = await service.request('GET', '/collections/{collectionId}/items', {
    params: { collectionId: 'all' },
    url: '/collections/all/items?limit=5000',
  });
  expect(status).toBe(200);
});
