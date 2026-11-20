// Query and path values Postgres cannot take are refused before they reach it, at seam B (QA round 2, G2).
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const bearer = { authorization: 'Bearer the-admin-secret' };

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan({});
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

// Postgres text holds no U+0000. Each row is a query string of a list route.
const withNul = [
  'schema=%00',
  'attester=%00',
  'recipient=%00',
  'location_type=a%00b',
  'lp_version=%00',
  'issue=%00',
  'extras.memo=%00',
  'extras.%00=x',
];
for (const path of ['/v1/record/list', '/collections/{collectionId}/items']) {
  test.each(withNul)(`${path}?%s, holding U+0000, is refused with the error body`, async (query) => {
    const response = await service.request('GET', path, { url: `${path.replace('{collectionId}', 'all')}?${query}` });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'bad_request' });
  });
}

// No collection id holds U+0000: a collection is `all` or a schema UID.
for (const path of ['/collections/{collectionId}', '/collections/{collectionId}/items', '/collections/{collectionId}/items/{featureId}']) {
  test(`${path} with a collection id holding U+0000 is not found`, async () => {
    const response = await service.request('GET', path, { url: path.replace('{collectionId}', 'a%00b').replace('{featureId}', `1:0x${'0'.repeat(64)}`) });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'not_found' });
  });
}

// Postgres timestamps end in 294276 AD and begin in 4714 BC; RFC 3339 covers the years 0000 to 9999.
for (const path of ['/v1/record/list', '/collections/{collectionId}/items']) {
  test.each(['99999999999999', '9224318016000', '-99999999999999', '253402300800'])(
    `${path}?updated_since=%s, past the years 0000 to 9999, is refused with the error body`,
    async (second) => {
      const response = await service.request('GET', path, { url: `${path.replace('{collectionId}', 'all')}?updated_since=${second}` });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'bad_request' });
    },
  );
}

test('updated_since at either end of the years 0000 to 9999 is taken', async () => {
  for (const second of ['-62167219200', '253402300799']) {
    expect((await service.request('GET', '/v1/record/list', { url: `/v1/record/list?updated_since=${second}` })).status).toBe(200);
  }
});

test('a sync trigger whose schema holds U+0000 is refused, and records no sync error on any chain', async () => {
  const response = await service.request('POST', '/admin/sync', { headers: bearer, url: '/admin/sync?schema=%00' });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
  const { chains } = (await service.request('GET', '/v1/chain/list')).body as { chains: { last_sync_error: string | null }[] };
  expect(chains.map((chain) => chain.last_sync_error).filter((error) => error !== null)).toEqual([]);
});

// A misspelt filter must not quietly list everything (QA round 2): each list route refuses a parameter it does not define.
for (const path of ['/v1/record/list', '/collections/{collectionId}/items']) {
  test(`${path} refuses a query parameter it does not define, naming it`, async () => {
    const response = await service.request('GET', path, { url: `${path.replace('{collectionId}', 'all')}?attestor=0xabc` });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'bad_request', message: expect.stringContaining('attestor') });
  });
}
