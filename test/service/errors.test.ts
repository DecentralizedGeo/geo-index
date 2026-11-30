import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

let service: Service;
beforeAll(async () => {
  service = await startService({ adminToken: 'the-admin-secret' });
});
afterAll(() => service.close());

test('a UID with a broken percent-encoding is refused with the error body', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', { url: '/v1/schema/%E0%A4%A' });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
});

test('an over-long UID is refused with the error body', async () => {
  const response = await service.request('GET', '/v1/schema/{uid}', { params: { uid: 'a'.repeat(5000) } });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
});

// Postgres takes a chain id as a bigint, which these are beyond, either way.
describe.each(['9223372036854775808', '-9223372036854775809', '12345678901234567890123', '-12345678901234567890123'])(
  'a chain of %s',
  (chain) => {
    const uid = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';

    test.each([
      ['GET', '/v1/schema/list', `/v1/schema/list?chain=${chain}`],
      ['GET', '/v1/record/{uid}', `/v1/record/${uid}?chain=${chain}`],
      ['POST', '/admin/sync', `/admin/sync?chain=${chain}`],
    ] as const)('is refused by %s %s with the error body', async (method, template, url) => {
      const response = await service.request(method, template, { url, headers: { authorization: 'Bearer the-admin-secret' } });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'bad_request' });
    });
  },
);

test('a route the service does not have is not found, with the error body', async () => {
  const response = await service.request('GET', '/v1/nope');

  expect(response.body).toMatchObject({ code: 'not_found' });
});
