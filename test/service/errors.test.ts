import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

let service: Service;
beforeAll(async () => {
  service = await startService();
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

test('a route the service does not have is not found, with the error body', async () => {
  const response = await service.request('GET', '/v1/nope');

  expect(response.body).toMatchObject({ code: 'not_found' });
});
