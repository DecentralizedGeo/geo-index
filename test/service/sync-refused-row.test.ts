import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { setApartAttestation, stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The second attestation on Base Sepolia's recorded ProofMode page 1, for which the stub engine returns a point with
// a Z coordinate. Postgres refuses that geometry; the compiled engine, which leaves an altitude out, returns none
// that Postgres is known to refuse.
const refused = setApartAttestation.uid;
const first = '0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1';
const third = '0xf566a32ae62d4ff7a8c63624e8c27102bdf248b75964f6f0c4b9cc50214477f1';

describe('an attestation whose record Postgres refuses', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') }, { [baseSepolia]: [setApartAttestation.page] });
    service = await startService({
      adminToken: 'the-admin-secret',
      enginePath: stubEngines.refusedGeometry,
      easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
    });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('is stored as an engine_error record with its raw data', async () => {
    const recordedData = JSON.parse(recorded(`${setApartAttestation.page}.json`)).data.attestations.find(
      (attestation: { id: string }) => attestation.id === refused,
    ).data;

    const response = await record(refused);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      uid: refused,
      chain_id: baseSepolia,
      location_type: null,
      location: null,
      geometry: null,
      location_valid: false,
      compliant: false,
      issues: [{ code: 'engine_error', field: null, detail: null }],
      data_hex: recordedData,
    });
  });

  test('does not stop the rest of its page from being stored normally, nor its chain from syncing', async () => {
    expect((await record(first)).body).toMatchObject({ location_type: 'geojson', location_valid: true });
    expect((await record(third)).body).toMatchObject({ location_type: 'geojson-point', location_valid: true });

    const { chains } = (await service.request('GET', '/v1/chain/list')).body as {
      chains: { chain_id: number; last_synced_at: number | null; last_sync_error: string | null }[];
    };
    expect(chains.find((chain) => chain.chain_id === baseSepolia)).toMatchObject({ last_synced_at: expect.any(Number), last_sync_error: null });
  });
});
