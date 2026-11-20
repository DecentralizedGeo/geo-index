import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const sepolia = 11155111;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };

describe('a page boundary between attestations created in the same second', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    // On Base Sepolia's ProofMode schema, the 14th to 17th attestations were created
    // in the same second. The fake cuts the first page after the 15th, so the next
    // run asks for the page after it.
    easScan = await startFakeEasScan(
      { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      { [baseSepolia]: ['base-sepolia-proofmode-page-1-cut', 'base-sepolia-proofmode-after-cut'] },
    );
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const recordStatus = async (uid: string) => (await service.request('GET', '/v1/record/{uid}', { params: { uid } })).status;

  test('skips none of them', async () => {
    const lastBeforeCut = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
    const sameSecondAfterCut = '0x92e9a2a3c7304c216c385f9f5701167ede8bebd324555f0933f2efe7c4712489';

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    expect(await recordStatus(lastBeforeCut)).toBe(200);
    expect(await recordStatus(sameSecondAfterCut)).toBe(404);

    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    expect(await recordStatus(sameSecondAfterCut)).toBe(200);
    // The last attestation on the page after the cut.
    expect(await recordStatus('0xfbe4201b014e01e68e7fc3743e9d3a122dbd551c9e438d1e6d10c8c5041870e6')).toBe(200);
  });
});

describe('a schema discovered on a chain that already has records', () => {
  // The oldest attestations on Sepolia's 0x509c17cf schema and on its ProofMode schema.
  const first509c = '0x5a6d970ec1fedc3af5171d0b8d538ea6efafa6655d59d6d0da4564322a56e023';
  const firstProofMode = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';
  // The fake reads each chain's schema page from here when asked, so a test can change it.
  const schemaPages: Record<number, string> = { [sepolia]: recorded('sepolia-schema-page-without-proofmode.json') };
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan(schemaPages, {
      [sepolia]: ['sepolia-0x509c17cf-page-1', 'sepolia-proofmode-page-1', 'sepolia-proofmode-page-2', 'sepolia-proofmode-page-3'],
    });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const recordStatus = async (uid: string) => (await service.request('GET', '/v1/record/{uid}', { params: { uid } })).status;

  test('gets its full history from its first attestation', async () => {
    expect(await recordStatus(first509c)).toBe(200);
    expect(await recordStatus(firstProofMode)).toBe(404);

    schemaPages[sepolia] = recorded('sepolia-schema-page.json');
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);

    expect(await recordStatus(firstProofMode)).toBe(200);
  });
});
