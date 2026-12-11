import { readFile } from 'node:fs/promises';
import SwaggerParser from '@apidevtools/swagger-parser';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

interface Operation {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  security?: Record<string, string[]>[];
  parameters?: { name: string; in: string; description?: string }[];
  responses: Record<string, { description: string }>;
}
interface Document {
  info: { version: string };
  servers?: unknown;
  paths: Record<string, Record<string, Operation>>;
  components: { securitySchemes?: Record<string, { type: string; scheme?: string }> };
}

let service: Service;
/** The document as served, and as a client reads it: each `$ref` resolved. */
let served: Document;
let document: Document;
beforeAll(async () => {
  service = await startService({ adminToken: 'the-admin-secret' });
  served = (await service.request('GET', '/openapi.json')).body as Document;
  document = (await SwaggerParser.dereference(structuredClone(served) as never)) as unknown as Document;
});
afterAll(async () => {
  await service.close();
});

/** Each operation in the document, by its method and path template. */
const operations = () =>
  Object.entries(document.paths).flatMap(([template, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({ name: `${method.toUpperCase()} ${template}`, template, operation })),
  );

test('the document is valid OpenAPI 3.0', async () => {
  await expect(SwaggerParser.validate(structuredClone(served) as never)).resolves.toBeDefined();
  expect((served as unknown as { openapi: string }).openapi).toMatch(/^3\.0\./);
});

test('every route the service registers is in the document, with a summary, an operation id and one tag', () => {
  const routes = service.routes();
  expect(routes.length).toBeGreaterThan(0);
  for (const { method, template } of routes) {
    const operation = document.paths[template]?.[method.toLowerCase()];
    expect(operation, `${method} ${template}`).toBeDefined();
    expect(operation.summary, `${method} ${template}`).toBeTruthy();
    expect(operation.operationId, `${method} ${template}`).toBeTruthy();
    expect(operation.tags, `${method} ${template}`).toHaveLength(1);
    expect(['OGC API Features', 'Records', 'Schemas', 'Reference', 'Admin']).toContain(operation.tags?.[0]);
  }
  // And the document lists no route the service does not register.
  expect(operations().map(({ name }) => name).toSorted()).toEqual(routes.map(({ method, template }) => `${method} ${template}`).toSorted());
  const ids = operations().map(({ operation }) => operation.operationId);
  expect(new Set(ids).size).toBe(ids.length);
});

test('every operation documents each status it can send, every response and parameter is described', () => {
  for (const { name, template, operation } of operations()) {
    // Any handler can fail, and any caller can spend their budget.
    expect(Object.keys(operation.responses), name).toContain('500');
    expect(Object.keys(operation.responses), name).toContain('429');
    // A path or query parameter the route validates can be refused.
    if (template.includes('{') || operation.parameters?.some((parameter) => parameter.in === 'query')) {
      expect(Object.keys(operation.responses), name).toContain('400');
    }
    for (const [status, response] of Object.entries(operation.responses)) {
      expect(response.description, `${name} ${status}`).not.toBe('Default Response');
    }
    for (const parameter of operation.parameters ?? []) {
      expect(parameter.description, `${name} ${parameter.name}`).toBeTruthy();
    }
  }
});

test('the admin operations take the bearer secret, and say first that they run a real job until it ends', () => {
  expect(document.components.securitySchemes?.adminBearer).toEqual({ type: 'http', scheme: 'bearer' });
  const admin = operations().filter(({ template }) => template.startsWith('/admin/'));
  expect(admin).toHaveLength(3);
  for (const { name, operation } of admin) {
    expect(operation.tags, name).toEqual(['Admin']);
    expect(operation.security, name).toEqual([{ adminBearer: [] }]);
    expect(Object.keys(operation.responses), name).toEqual(expect.arrayContaining(['401', '404', '409']));
    const firstLine = operation.description?.split('\n')[0] ?? '';
    expect(firstLine, name).toMatch(/live index/);
    expect(firstLine, name).toMatch(/until/);
    expect(firstLine, name).toMatch(/409/);
  }
  const publicOperations = operations().filter(({ template }) => !template.startsWith('/admin/'));
  expect(publicOperations.every(({ operation }) => operation.security === undefined)).toBe(true);
});

test('the list operations describe the extras.<name> filters, which OpenAPI 3.0 cannot declare as parameters', () => {
  for (const template of ['/v1/record/list', '/collections/{collectionId}/items']) {
    expect(document.paths[template].get.description, template).toMatch(/extras\.\w+=/);
  }
});

test('the two list operations say how each takes a limit over 1000', () => {
  const limit = (template: string) => document.paths[template].get.parameters?.find((parameter) => parameter.name === 'limit')?.description;
  expect(limit('/v1/record/list')).toMatch(/refused/);
  expect(limit('/collections/{collectionId}/items')).toMatch(/taken as 1000/);
});

test('feature ids are described as opaque, with no pattern to build them from', () => {
  const item = document.paths['/collections/{collectionId}/items/{featureId}'].get;
  const featureId = item.parameters?.find((parameter) => parameter.name === 'featureId');
  expect(featureId?.description).toMatch(/opaque/i);
  expect(JSON.stringify(document)).not.toMatch(/\{chainId\}:\{uid\}/);
});

test('the document lists no /docs path, which the api-reference container serves in front of the service', () => {
  expect(Object.keys(document.paths).filter((template) => template.startsWith('/docs'))).toEqual([]);
});

test('the document is versioned as the package is, and names no server', async () => {
  const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
  expect(document.info.version).toBe(version);
  expect(document.servers).toBeUndefined();
});
