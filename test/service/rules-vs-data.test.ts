// The 2026-11-18 rules-vs-data review's sample of 1,742 attestations, replayed
// through the fake EAS Scan so that it enters through discovery and sync (#25).
// Each attestation is built from the review's decoded fields, re-encoded against
// its schema string (test/fixtures/rules-vs-data/README.md).
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, type ServedAttestation, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const bearer = { authorization: 'Bearer the-admin-secret' };

const sample = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/rules-vs-data/sample.json.gz', import.meta.url))).toString()) as {
  schemas: Record<string, string>;
  attestations: { chainId: number; schema: string; uid: string; time: number; offchain: boolean; data: string }[];
};

const zeroAddress = `0x${'0'.repeat(40)}`;
const zeroHash = `0x${'0'.repeat(64)}`;

// Each chain's schema page lists the sample's schemas on it that EAS Scan's
// query would return, every one with no resolver and revocable, as all the
// review read were. The fields the sample did not keep are empty.
const schemaPages: Record<number, string> = {};
const served: Record<number, ServedAttestation[]> = {};
for (const attestation of sample.attestations) {
  const schema = sample.schemas[attestation.schema];
  if (!schema.includes('srs') || !schema.includes('location')) continue;
  (served[attestation.chainId] ??= []).push({
    schemaId: attestation.schema,
    id: attestation.uid,
    attester: zeroAddress,
    recipient: zeroAddress,
    refUID: zeroHash,
    revocable: true,
    revocationTime: 0,
    expirationTime: 0,
    time: attestation.time,
    timeCreated: attestation.time,
    // EAS Scan gives an offchain attestation an empty txid.
    txid: attestation.offchain ? '' : zeroHash,
    data: attestation.data,
  });
}
for (const [chainId, attestations] of Object.entries(served)) {
  const schemata = [...new Set(attestations.map(({ schemaId }) => schemaId))].map((uid) => ({
    schema: sample.schemas[uid],
    resolver: zeroAddress,
    revocable: true,
  }));
  schemaPages[Number(chainId)] = JSON.stringify({ data: { schemata } });
}

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(schemaPages, {}, served);
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
}, 120_000);
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('stats report 37 compliant records in the replayed sample', async () => {
  const response = await service.request('GET', '/v1/stats');
  expect(response.status).toBe(200);
  // The 33 that claim 0.2.0 under CRS84 with a geojson-point, and the 4 on 0x3902cc7b… that claim 0.2 under
  // EPSG:4326 with a point or polygon (compliant since the rules were loosened on 2026-11-19). The 1,703
  // attestations are those on indexable schemas; the review's other 39 are on schemas without an srs.
  expect((response.body as Record<string, unknown>).compliant).toEqual({ true: 37, false: 1666 });
});
