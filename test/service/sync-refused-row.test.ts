import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The built page (fixtures README, "Built, not recorded"): Base Sepolia's ProofMode page 1, whose 2nd to 4th attestations
// carry a location that PostGIS refused as #4's location pass handed it on. Since #10 the engine reads the location, and
// faults on the Feature and the Point without coordinates itself; Postgres still refuses the point with a Z coordinate.
const builtPage = 'built-base-sepolia-proofmode-page-1-refused';
const refused: [string, string, string | null][] = [
  ['a point with a Z coordinate, which Postgres refuses', '0xb36b521323939c8b9b713a3795b0c857856fd5d727963ca51cbf20ada1333fe9', null],
  ['a GeoJSON Feature', '0xf566a32ae62d4ff7a8c63624e8c27102bdf248b75964f6f0c4b9cc50214477f1', 'LP_ENGINE_FAULT'],
  ['a Point without coordinates', '0x71049081dcde53ee531d2f05c41e55167ff328b2b7bc519288af5711b0cf4e75', 'LP_ENGINE_FAULT'],
];
const first = '0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1';
const fifth = '0x3c4f0f766ad83e0f0f346df3203531f918b86564bb7d8b4cac43fe938d4ee4d4';

describe('an attestation whose record Postgres refuses', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan(
      { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      { [baseSepolia]: [{ request: 'base-sepolia-proofmode-page-1', response: builtPage }] },
    );
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });
  const builtData = (uid: string): string =>
    JSON.parse(recorded(`${builtPage}.json`)).data.attestations.find((attestation: { id: string }) => attestation.id === uid).data;

  test.each(refused)('with %s is stored as an engine_error record with its raw data', async (_, uid, detail) => {
    const response = await record(uid);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      uid,
      chain_id: baseSepolia,
      location_type: null,
      location: null,
      geometry: null,
      location_valid: false,
      compliant: false,
      issues: [{ code: 'engine_error', field: null, detail }],
      data_hex: builtData(uid),
    });
  });

  test('does not stop the rest of its page from being stored normally, nor its chain from syncing', async () => {
    expect((await record(first)).body).toMatchObject({ location_type: 'geojson', location_valid: true });
    expect((await record(fifth)).body).toMatchObject({ location_type: 'geojson', location_valid: true });

    const { chains } = (await service.request('GET', '/v1/chain/list')).body as {
      chains: { chain_id: number; last_synced_at: number | null; last_sync_error: string | null }[];
    };
    expect(chains.find((chain) => chain.chain_id === baseSepolia)).toMatchObject({ last_synced_at: expect.any(Number), last_sync_error: null });
  });
});
