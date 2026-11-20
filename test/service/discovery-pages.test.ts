// Discovery reads every page of a chain's candidate schemas (design §9.1), at seam B.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
const zeroAddress = `0x${'0'.repeat(40)}`;

// BUILT, not recorded (fixtures README): no chain holds 300 location schemas, so a full first page is built here,
// each schema the real 0.2 schema string `0x3902cc7b…` with a field of its own added. Sepolia's recorded page follows it.
const builtSchemas = Array.from({ length: 300 }, (_, i) => ({
  schema: `string lp_version,string srs,string location_type,string location,string note${i}`,
  resolver: zeroAddress,
  revocable: true,
}));
const fullPage = JSON.stringify({ data: { schemata: builtSchemas } });

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan({ [sepolia]: [fullPage, recorded('sepolia-schema-page.json')] });
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('discovery reads the page after a full page of schemas, until a short one', async () => {
  const schemas = await service.request('GET', '/v1/schema/list', { url: `/v1/schema/list?chain=${sepolia}` });

  const strings = (schemas.body as { schemas: { schema_string: string }[] }).schemas.map((schema) => schema.schema_string);
  // Every built schema, and the 30 of the recorded page, ProofMode's among them.
  expect(strings).toHaveLength(330);
  expect(strings).toContain(builtSchemas[299].schema);
  expect(strings).toContain(
    'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
  );
});
