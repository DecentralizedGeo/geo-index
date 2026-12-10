// The consumer guide in the OpenAPI document (#59): `info.description` and the tag descriptions. Each of its examples
// is a `curl` of the live service followed by a `# keys:` line naming the keys its response has; each runs here
// against records synced from recorded EAS Scan pages, the same Base Sepolia data the live index holds.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
const liveService = 'https://indexer.decentralizedgeo.org';

interface Guide {
  info: { description?: string };
  tags?: { name: string; description?: string }[];
  paths: Record<string, unknown>;
}

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json') },
    {
      [baseSepolia]: [
        // ProofMode points in California and Massachusetts.
        'base-sepolia-proofmode-page-1',
        'base-sepolia-proofmode-page-2',
        // 0.2 and 0.2.0 points and polygons in San Francisco.
        'base-sepolia-0x3902cc7b-page-1',
        'base-sepolia-0x7e142d0c-page-1',
        // Legacy points and polygons in San Francisco and London.
        'base-sepolia-legacy-page-1',
        'base-sepolia-legacy-page-2',
      ],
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

/** The guide's text: `info.description`, then each tag's description. */
const guide = () => {
  const document = service.document as unknown as Guide;
  return [document.info.description ?? '', ...(document.tags ?? []).map((tag) => tag.description ?? '')].join('\n\n');
};

/** The OpenAPI path template a path answers to: a template with no parameter before one with. */
function templateOf(path: string): string {
  const templates = Object.keys((service.document as unknown as Guide).paths).toSorted((a, b) => Number(a.includes('{')) - Number(b.includes('{')));
  const template = templates.find((candidate) => new RegExp(`^${candidate.replace(/\{\w+\}/g, '[^/]+')}$`).test(path));
  if (template === undefined) throw new Error(`No operation answers ${path}`);
  return template;
}

test('every URL of the live service in the guide, other than the bare base URL, is an example that names its keys', () => {
  const text = guide();
  const urls = [...text.matchAll(new RegExp(`${liveService}/[^\\s'"\`)]+`, 'g'))].map(([url]) => url);
  const examples = [...text.matchAll(/^curl '([^']+)'\n# keys: .+$/gm)].map(([, url]) => url);
  expect(examples.length).toBeGreaterThan(0);
  expect(urls.filter((url) => url !== `${liveService}/`).toSorted()).toEqual(examples.filter((url) => url !== `${liveService}/`).toSorted());
});

test("each example answers 200 with the keys it names, each array among them holding at least one item", async () => {
  const examples = [...guide().matchAll(/^curl '([^']+)'\n# keys: (.+)$/gm)].map(([, url, keys]) => ({ url, keys: keys.split(', ') }));
  expect(examples.length).toBeGreaterThan(0);
  for (const { url, keys } of examples) {
    expect(url.startsWith(`${liveService}/`), url).toBe(true);
    const target = url.slice(liveService.length);
    const response = await service.request('GET', templateOf(target.split('?')[0]), { url: target });
    expect(response.status, url).toBe(200);
    const body = response.body as Record<string, unknown>;
    for (const key of keys) {
      expect(body, `${url}: ${key}`).toHaveProperty(key);
      if (Array.isArray(body[key])) expect((body[key] as unknown[]).length, `${url}: ${key}`).toBeGreaterThan(0);
    }
  }
});
