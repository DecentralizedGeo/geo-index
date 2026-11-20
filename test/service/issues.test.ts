import { afterAll, beforeAll, expect, test } from 'vitest';
import { classifySchemas, type IssueKind } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// Recorded pages of real attestations, none of which meets the spec: legacy
// ones with no version field, two whose data does not decode, and the legacy
// schema 0x5894dbce…'s, whose location is a uint40[].
const pages = {
  [baseSepolia]: ['base-sepolia-legacy-page-1', 'base-sepolia-legacy-page-2'],
  [sepolia]: ['sepolia-0x5894dbce-page-1'],
};

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    pages,
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('the issue list gives every issue code with its message and the flag it affects, as the engine\'s info returns them', async () => {
  const { info } = await classifySchemas(engineBinary, []);

  const response = await service.request('GET', '/v1/issue/list');

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ issues: info.issues });
  expect((response.body as { issues: IssueKind[] }).issues).toContainEqual({
    code: 'mixed_base_field_names',
    message: expect.any(String),
    affects: 'compliant',
  });
});

test('every synced attestation that fails the spec is served, none dropped, with issues that explain each false flag by the issue list', async () => {
  const { issues: kinds } = (await service.request('GET', '/v1/issue/list')).body as { issues: IssueKind[] };
  const affects = new Map(kinds.map((kind) => [kind.code, kind.affects]));
  const attestations = Object.entries(pages).flatMap(([chain, names]) =>
    names.flatMap((name) =>
      (JSON.parse(recorded(`${name}.json`)).data.attestations as { id: string }[]).map(({ id }) => ({ chain, uid: id })),
    ),
  );
  expect(attestations).toHaveLength(65);

  for (const { chain, uid } of attestations) {
    const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${uid}?chain=${chain}` });

    expect(response.status, uid).toBe(200);
    const record = response.body as { location_valid: boolean; compliant: boolean; issues: { code: string; affects: string }[] };
    expect(record.compliant, uid).toBe(false);
    // The flag each of its issues affects, looked up in the issue list.
    const explained = record.issues.map((issue) => affects.get(issue.code));
    expect(explained, uid).toContain(record.location_valid ? 'compliant' : 'location_valid');
  }
});
