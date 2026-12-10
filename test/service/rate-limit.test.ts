import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Response, type Service, startService } from '../support/service.ts';

// Each test sends from its own addresses, so that the budgets the tests spend do not meet.
let service: Service;
beforeAll(async () => {
  service = await startService({
    // Production's trust list: proxies on a private network, as Coolify's is.
    trustProxy: 'uniquelocal',
    routes: (app) => {
      app.get(
        '/test/limited',
        { config: { rateLimit: { max: 2, timeWindow: '1 minute' } }, schema: { response: { 204: { type: 'null', description: 'Done.' } } } },
        async (_request, reply) => reply.code(204).send(),
      );
    },
  });
});
afterAll(async () => {
  await service.close();
});

/** Sends the given number of requests for the conformance declaration, as the options say, expecting a 200 for each. */
async function spend(count: number, options: { remoteAddress: string; headers?: (index: number) => Record<string, string> }): Promise<void> {
  for (let index = 0; index < count; index++) {
    const response = await service.request('GET', '/conformance', { remoteAddress: options.remoteAddress, headers: options.headers?.(index) });
    expect(response.status).toBe(200);
  }
}

const expectRateLimited = (response: Response) => {
  expect(response.status).toBe(429);
  expect(response.body).toMatchObject({ code: 'rate_limited' });
  expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
};

test('the 301st request from one address within a minute is refused with a 429, its error body and retry-after', async () => {
  await spend(300, { remoteAddress: '203.0.113.1' });

  expectRateLimited(await service.request('GET', '/conformance', { remoteAddress: '203.0.113.1' }));
  // Another address still has its budget.
  expect((await service.request('GET', '/conformance', { remoteAddress: '203.0.113.2' })).status).toBe(200);
});

test('every response says how much of its budget the caller has left', async () => {
  const response = await service.request('GET', '/conformance', { remoteAddress: '203.0.113.3' });

  expect(String(response.headers['x-ratelimit-limit'])).toBe('300');
  expect(String(response.headers['x-ratelimit-remaining'])).toBe('299');
  expect(response.headers['x-ratelimit-reset']).toBeDefined();
});

test('behind a trusted proxy, clients with different forwarded addresses have their own budgets', async () => {
  const proxy = '10.0.0.2';
  await spend(300, { remoteAddress: proxy, headers: () => ({ 'x-forwarded-for': '198.51.100.1' }) });

  expectRateLimited(await service.request('GET', '/conformance', { remoteAddress: proxy, headers: { 'x-forwarded-for': '198.51.100.1' } }));
  const other = await service.request('GET', '/conformance', { remoteAddress: proxy, headers: { 'x-forwarded-for': '198.51.100.2' } });
  expect(other.status).toBe(200);
});

test('a forwarded address from a peer the service does not trust is ignored', async () => {
  // A public peer, which could write any X-Forwarded-For it likes: each request claims another client.
  await spend(300, { remoteAddress: '203.0.113.4', headers: (index) => ({ 'x-forwarded-for': `198.51.100.${index % 250}` }) });

  expectRateLimited(
    await service.request('GET', '/conformance', { remoteAddress: '203.0.113.4', headers: { 'x-forwarded-for': '192.0.2.99' } }),
  );
});

test('a route can replace the default limit with its own', async () => {
  for (let index = 0; index < 2; index++) {
    expect((await service.request('GET', '/test/limited', { remoteAddress: '203.0.113.5' })).status).toBe(204);
  }

  expectRateLimited(await service.request('GET', '/test/limited', { remoteAddress: '203.0.113.5' }));
});

test('requests to paths the service does not have count toward the limit', async () => {
  for (let index = 0; index < 300; index++) {
    expect((await service.request('GET', `/no/such/path/${index}`, { remoteAddress: '203.0.113.6' })).status).toBe(404);
  }

  expectRateLimited(await service.request('GET', '/conformance', { remoteAddress: '203.0.113.6' }));
});
