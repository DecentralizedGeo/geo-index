import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { setApartAttestation, stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, type ServiceOptions, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// Revoked by the built revocation page the fake reports for Base Sepolia (fixtures README, "Built revocations").
const revoked = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
const revocationTime = 1795100000;
// Base Sepolia's ProofMode schema, which the recorded pages are on.
const proofMode = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';

/** Waits into the next whole second, so that a time stamped after it is later than one stamped before. */
const nextSecond = () => setTimeout(1000 - (Date.now() % 1000) + 10);

interface Feature {
  type: 'Feature';
  id: string;
  geometry: unknown;
  properties: { [property: string]: unknown; uid: string; updated_at: number; ingested_at: number };
}
interface FeatureCollection {
  type: 'FeatureCollection';
  features: Feature[];
  links: { rel: string; href: string }[];
}

let easScan: FakeEasScan;
let service: Service;
/** The Unix second the first sync stored the records in. */
let ingested: number;
/** The Unix second the revocation sweep updated the revoked record in. */
let revokedAt: number;
/** What the consumer holds after each of its pulls. */
const pulled: Map<string, Feature>[] = [];
beforeAll(async () => {
  const pages: Record<number, (string | { request: string; response: string })[]> = {
    [baseSepolia]: ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'],
  };
  easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') }, pages);
  const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
  service = await startService(options);
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  pulled.push(new Map(await consumer.pull()));
  ingested = Math.max(...(await list('has_geometry=any&limit=1000')).features.map((feature) => feature.properties.updated_at));

  // A later sync's revocation sweep reports one of them revoked.
  pages[baseSepolia].push({ request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' });
  await nextSecond();
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  revokedAt = ((await service.request('GET', '/v1/record/{uid}', { params: { uid: revoked } })).body as { updated_at: number }).updated_at;

  // Then a reprocess under an engine that maps the set-apart record no longer.
  expect((await list('limit=1000')).features.map((feature) => feature.properties.uid)).toContain(setApartAttestation.uid);
  await nextSecond();
  await service.restart({ ...options, enginePath: stubEngines.lostGeometry });
  expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);
  pulled.push(new Map(await consumer.pull()));
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

/** Lists records with the given query string, expecting a 200. */
async function list(query: string): Promise<FeatureCollection> {
  const response = await service.request('GET', '/v1/record/list', { url: `/v1/record/list?${query}` });
  expect(response.status).toBe(200);
  return response.body as FeatureCollection;
}

/**
 * The Garden Crawl Dashboard's ETL as the public documentation tells a consumer
 * to pull (design §10.1): by schema, with `has_geometry=any`, from an overlap
 * before the latest change it holds, following next links and upserting each
 * record by its id.
 */
const consumer = {
  held: new Map<string, Feature>(),
  overlap: 60,
  async pull(): Promise<Map<string, Feature>> {
    const latest = Math.max(0, ...[...this.held.values()].map((feature) => feature.properties.updated_at));
    let url: string | undefined = `/v1/record/list?schema=${proofMode}&has_geometry=any&updated_since=${latest - this.overlap}&limit=7`;
    while (url !== undefined) {
      const response = await service.request('GET', '/v1/record/list', { url });
      expect(response.status).toBe(200);
      const page = response.body as FeatureCollection;
      for (const feature of page.features) this.held.set(feature.id, feature);
      url = page.links.find((link) => link.rel === 'next')?.href;
    }
    return this.held;
  },
};

test('a consumer that pulls twice with an overlap misses nothing', async () => {
  const everything = (await list(`schema=${proofMode}&has_geometry=any&revoked=any&limit=1000`)).features;

  expect(pulled[0].size).toBeGreaterThan(0);
  expect(pulled[1]).toEqual(new Map(everything.map((feature) => [feature.id, feature])));
});

test('updated_since returns the records updated in the given second, and none from before it', async () => {
  const all = (await list('has_geometry=any&revoked=any&limit=1000')).features;
  const inSecond = all.filter((feature) => feature.properties.updated_at === ingested).map((feature) => feature.id);

  const since = (await list(`updated_since=${ingested}&has_geometry=any&limit=1000`)).features.map((feature) => feature.id);
  const after = (await list(`updated_since=${ingested + 1}&has_geometry=any&limit=1000`)).features.map((feature) => feature.id);

  expect(inSecond.length).toBeGreaterThan(0);
  expect(since).toEqual(expect.arrayContaining(inSecond));
  expect(after.filter((id) => inSecond.includes(id))).toEqual([]);
});

test('updated_since orders the records oldest change first', async () => {
  const { features } = await list(`updated_since=${ingested}&has_geometry=any&limit=1000`);

  const updated = features.map((feature) => feature.properties.updated_at);
  expect(updated).toEqual(updated.toSorted((a, b) => a - b));
  expect(features.slice(-2).map((feature) => feature.properties.uid)).toEqual([revoked, setApartAttestation.uid]);
});

test('next links walk a list of changes without skipping or repeating a record, across equal seconds', async () => {
  const all = (await list(`updated_since=${ingested}&has_geometry=any&limit=1000`)).features;

  const walked: Feature[] = [];
  let url: string | undefined = `/v1/record/list?updated_since=${ingested}&has_geometry=any&limit=7`;
  while (url !== undefined) {
    const page = await list(url.split('?')[1]);
    walked.push(...page.features);
    url = page.links.find((link) => link.rel === 'next')?.href;
  }

  expect(walked).toEqual(all);
});

test('a record revoked after the last pull appears with its revocation time', async () => {
  const { features } = await list(`updated_since=${ingested + 1}`);

  expect(features.map((feature) => [feature.properties.uid, feature.properties.revocation_time])).toEqual([[revoked, revocationTime]]);
});

test('a record whose geometry a reprocess removed appears with has_geometry=any, and not by default', async () => {
  const { features } = await list(`updated_since=${revokedAt + 1}&has_geometry=any`);

  expect(features.map((feature) => [feature.properties.uid, feature.geometry])).toEqual([[setApartAttestation.uid, null]]);
  expect((await list(`updated_since=${revokedAt + 1}`)).features).toEqual([]);
});

test('the public documentation says the index is permanent, and how a consumer pulls changes', () => {
  const { info, paths } = service.document;
  const updatedSince = paths['/v1/record/list'].get.parameters?.find((parameter) => parameter.name === 'updated_since');

  expect(info.description).toMatch(/public and permanent/);
  expect(info.description).toMatch(/no takedown/);
  expect(updatedSince?.description).toMatch(/overlap/);
  expect(updatedSince?.description).toMatch(/upsert/);
  expect(updatedSince?.description).toMatch(/has_geometry=any/);
  expect(updatedSince?.description).toMatch(/`revocation_time`/);
});
