import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

describe('with the compiled engine', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService();
  });
  afterAll(() => service.close());

  test('health reports the service, the database and the engine up', async () => {
    const response = await service.request('GET', '/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', database: 'up', engine: 'up' });
  });
});

describe('with an engine that cannot answer info', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService({ enginePath: '/nonexistent/lp_engine' });
  });
  afterAll(() => service.close());

  test('health reports the engine down', async () => {
    const response = await service.request('GET', '/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'degraded', database: 'up', engine: 'down' });
  });
});

describe('with a database the service cannot reach', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService();
    await service.dropDatabase();
  });
  afterAll(() => service.close());

  test('health reports the database down, and the service stays up', async () => {
    const response = await service.request('GET', '/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'degraded', database: 'down', engine: 'up' });
  });
});
