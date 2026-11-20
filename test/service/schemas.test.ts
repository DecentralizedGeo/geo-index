import { afterAll, beforeAll, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const optimism = 10;
const bearer = { authorization: 'Bearer the-admin-secret' };
const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';

interface ListedSchema {
  uid: string;
  generation: string | null;
  record_count: number;
  chains: number[];
}

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  // Sepolia's 30 location schemas and Optimism's 4, 3 of them also on Sepolia;
  // one sync stores the first page of 30 ProofMode attestations on Sepolia.
  easScan = await startFakeEasScan(
    { [sepolia]: recorded('sepolia-schema-page.json'), [optimism]: recorded('optimism-schema-page.json') },
    { [sepolia]: ['sepolia-proofmode-page-1'] },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

async function list(query = ''): Promise<ListedSchema[]> {
  const response = await service.request('GET', '/v1/schema/list', { url: `/v1/schema/list${query}` });
  expect(response.status).toBe(200);
  return (response.body as { schemas: ListedSchema[] }).schemas;
}

test('the schema list shows every discovered schema, each in the full form', async () => {
  const { rulesVersion } = await engineInfo(engineBinary);
  const schemas = await list();

  expect(schemas).toHaveLength(31);
  expect(schemas).toContainEqual({
    uid: proofMode,
    schema_string:
      'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
    indexable: true,
    generation: '0.2',
    problems: [],
    rules_version: rulesVersion,
    record_count: 30,
    chains: [optimism, sepolia],
  });
});

test('chain keeps the schemas registered on that chain', async () => {
  const schemas = await list(`?chain=${optimism}`);

  expect(schemas).toHaveLength(4);
  for (const schema of schemas) expect(schema.chains).toContain(optimism);
});

test('generation keeps the schemas of that generation', async () => {
  // Sepolia's seven 0.1 schemas, the one written `unit8 specVersion` among them.
  const schemas = await list('?generation=0.1');

  expect(schemas).toHaveLength(7);
  for (const schema of schemas) expect(schema.generation).toBe('0.1');
});

test('origin keeps the schemas the index first learned of that way', async () => {
  // Every schema here was found on EAS Scan; none was registered with the index.
  expect(await list('?origin=eas_scan')).toHaveLength(31);
  expect(await list('?origin=registered')).toEqual([]);
});

test('has_records keeps the schemas the index holds records of, or those it holds none of', async () => {
  const withRecords = await list('?has_records=true');
  const withNone = await list('?has_records=false');

  expect(withRecords.map((schema) => schema.uid)).toEqual([proofMode]);
  expect(withNone).toHaveLength(30);
  for (const schema of withNone) expect(schema.record_count).toBe(0);
});

test.each(['chain=optimism', 'generation=0.3', 'origin=onchain', 'has_records=some'])(
  'a filter value the route does not document is refused with the error body: %s',
  async (query) => {
    const response = await service.request('GET', '/v1/schema/list', { url: `/v1/schema/list?${query}` });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'bad_request' });
  },
);

test('a schema by its UID has the same full form as in the list', async () => {
  const listed = (await list()).find((schema) => schema.uid === proofMode);

  const response = await service.request('GET', '/v1/schema/{uid}', { params: { uid: proofMode } });

  expect(response.status).toBe(200);
  expect(response.body).toEqual(listed);
  expect(response.body).toMatchObject({ record_count: 30 });
});
