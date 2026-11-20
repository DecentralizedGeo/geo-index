import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

describe('with ADMIN_TOKEN set', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService({ adminToken: 'the-admin-secret' });
  });
  afterAll(() => service.close());

  test('an admin route refuses a call without the bearer secret', async () => {
    const response = await service.request('POST', '/admin/schema/discover');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'unauthorized' });
  });

  test('an admin route refuses a call with the wrong bearer secret', async () => {
    const response = await service.request('POST', '/admin/schema/discover', { headers: { authorization: 'Bearer not-the-secret' } });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'unauthorized' });
  });
});

describe('with ADMIN_TOKEN unset', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService();
  });
  afterAll(() => service.close());

  test('the admin routes are off, whatever bearer secret is sent', async () => {
    const response = await service.request('POST', '/admin/schema/discover', { headers: { authorization: 'Bearer ' } });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'not_found' });
  });
});

describe('with ADMIN_TOKEN set but empty', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService({ adminToken: '' });
  });
  afterAll(() => service.close());

  test('the admin routes are off, even for an empty bearer secret', async () => {
    const response = await service.request('POST', '/admin/schema/discover', { headers: { authorization: 'Bearer ' } });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'not_found' });
  });
});
