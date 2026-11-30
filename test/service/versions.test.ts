import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The oldest ProofMode attestation on Sepolia, first on the recorded page 1, which claims 1.0.0.
const claiming100 = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [sepolia]: recorded('sepolia-schema-page.json') },
    // All 15 attestations on Sepolia's legacy schema 0x509c17cf…, and 30 on its ProofMode schema.
    { [sepolia]: ['sepolia-0x509c17cf-page-1', 'sepolia-proofmode-page-1'] },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

type Served = {
  srs: string;
  geometry: unknown;
  location_valid: boolean;
  compliant: boolean;
  issues: { code: string; field: string | null }[];
};

test('legacy records under WGS84 are served with geometries, location-valid and not compliant, carrying srs_not_an_identifier beside missing_base_field', async () => {
  const uids = (JSON.parse(recorded('sepolia-0x509c17cf-page-1.json')).data.attestations as { id: string }[]).map(
    ({ id }) => id,
  );
  const records: Served[] = [];
  for (const uid of uids) {
    records.push((await service.request('GET', '/v1/record/{uid}', { params: { uid } })).body as Served);
  }
  const wgs84 = records.filter((record) => record.srs === 'WGS84');

  expect(wgs84).toHaveLength(14);
  for (const record of wgs84) {
    expect(record).toMatchObject({ geometry: { type: 'Point' }, location_valid: true, compliant: false });
    expect(record.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'missing_base_field', field: 'lp_version' }),
        expect.objectContaining({ code: 'srs_not_an_identifier', field: 'srs' }),
      ]),
    );
  }
});

test('a record claiming 1.0.0 is served with a geometry, location-valid and not compliant', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: claiming100 } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    lp_version: '1.0.0',
    geometry: { type: 'Point', coordinates: [-122.084, 37.421998333333335] },
    location_valid: true,
    compliant: false,
  });
  expect((response.body as Served).issues).toContainEqual(
    expect.objectContaining({ code: 'unknown_lp_version', field: 'lp_version' }),
  );
});
