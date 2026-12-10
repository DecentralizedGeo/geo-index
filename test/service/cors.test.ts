import { afterAll, beforeAll, expect, test } from 'vitest';
import { corsPostPaths } from '../../src/app.ts';
import { type Response, type Service, startService } from '../support/service.ts';

const origin = { origin: 'https://map.example.org' };

let service: Service;
beforeAll(async () => {
  // A public POST route that opts in to CORS, as an intake route will, and one that does not.
  corsPostPaths.add('/test/submit');
  const done = { schema: { response: { 204: { type: 'null', description: 'Done.' } } } } as const;
  service = await startService({
    adminToken: 'the-admin-secret',
    routes: (app) => {
      app.post('/test/submit', done, async (_request, reply) => reply.code(204).send());
      app.post('/test/other', done, async (_request, reply) => reply.code(204).send());
    },
  });
});
afterAll(async () => {
  corsPostPaths.delete('/test/submit');
  await service.close();
});

/** That a response lets any origin read it, with no credentials, and the rate-limit headers exposed. */
function expectOpen(response: Response): void {
  expect(response.headers['access-control-allow-origin']).toBe('*');
  expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  const exposed = String(response.headers['access-control-expose-headers']).toLowerCase().split(/,\s*/);
  expect(exposed).toEqual(expect.arrayContaining(['retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']));
}

/** That a response carries no CORS header at all. */
function expectClosed(response: Response): void {
  expect(Object.keys(response.headers).filter((name) => name.startsWith('access-control-'))).toEqual([]);
}

test('a public GET lets any origin read it, with no credentials, errors included', async () => {
  expectOpen(await service.request('GET', '/v1/record/list', { headers: origin }));
  const refused = await service.request('GET', '/v1/record/list', { headers: origin, url: '/v1/record/list?limit=0' });
  expect(refused.status).toBe(400);
  expectOpen(refused);
  const missing = await service.request('GET', '/no/such/path', { headers: origin });
  expect(missing.status).toBe(404);
  expectOpen(missing);
});

test('a 429 lets the origin read it, so a browser app sees Retry-After', async () => {
  for (let index = 0; index < 300; index++) {
    expect((await service.request('GET', '/conformance', { remoteAddress: '203.0.113.20' })).status).toBe(200);
  }

  const limited = await service.request('GET', '/conformance', { headers: origin, remoteAddress: '203.0.113.20' });
  expect(limited.status).toBe(429);
  expectOpen(limited);
});

test('a preflight for a public GET is answered with GET and HEAD, cached for a day', async () => {
  const response = await service.request('OPTIONS', '/v1/record/list', { headers: { ...origin, 'access-control-request-method': 'GET' } });

  expect(response.status).toBe(204);
  expect(response.headers['access-control-allow-origin']).toBe('*');
  expect(response.headers['access-control-allow-methods']).toBe('GET, HEAD');
  expect(response.headers['access-control-max-age']).toBe('86400');
  expect(response.headers['access-control-allow-credentials']).toBeUndefined();
});

test('a POST path in the opt-in set answers a JSON preflight, allowing POST and Content-Type', async () => {
  const response = await service.request('OPTIONS', '/test/submit', {
    headers: { ...origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });

  expect(response.status).toBe(204);
  expect(response.headers['access-control-allow-origin']).toBe('*');
  expect(String(response.headers['access-control-allow-methods']).split(/,\s*/)).toContain('POST');
  expect(String(response.headers['access-control-allow-headers']).toLowerCase()).toBe('content-type');
  expect(response.headers['access-control-allow-credentials']).toBeUndefined();
});

test('a preflight for POST to a path outside the opt-in set gets no CORS header', async () => {
  const response = await service.request('OPTIONS', '/test/other', {
    headers: { ...origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });

  expectClosed(response);
  expect(response.status).toBe(404);
});

test('the admin routes never send a CORS header, and their preflight answers 404', async () => {
  const preflight = await service.request('OPTIONS', '/admin/sync', { headers: { ...origin, 'access-control-request-method': 'POST' } });
  expect(preflight.status).toBe(404);
  expect(preflight.body).toMatchObject({ code: 'not_found' });
  expectClosed(preflight);

  // Without the bearer secret, so that no sync runs.
  const post = await service.request('POST', '/admin/sync', { headers: origin });
  expect(post.status).toBe(401);
  expectClosed(post);
});
