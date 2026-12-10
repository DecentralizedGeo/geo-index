// The export for the hosted API reference (docs/deploy.md): `mise run openapi:export` reads a running service's
// /openapi.json and writes it, with the live server added, to a file to upload.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import SwaggerParser from '@apidevtools/swagger-parser';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Service, startService } from '../support/service.ts';

let service: Service;
let server: Server;
let folder: string;
beforeAll(async () => {
  service = await startService();
  // The running service, as the export reads it: its own document at /openapi.json.
  server = createServer((request, response) => {
    if (request.url !== '/openapi.json') return void response.writeHead(404).end();
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(service.document));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  folder = await mkdtemp(join(tmpdir(), 'openapi-export-'));
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await service.close();
  await rm(folder, { recursive: true, force: true });
});

test('the export is the served document, valid OpenAPI 3.0, with the live service as its one server', async () => {
  const file = join(folder, 'openapi.json');
  const { port } = server.address() as AddressInfo;
  await promisify(execFile)(process.execPath, ['scripts/export-openapi.ts', file, `http://127.0.0.1:${port}`]);

  const exported = JSON.parse(await readFile(file, 'utf8'));
  await expect(SwaggerParser.validate(structuredClone(exported))).resolves.toBeDefined();
  expect(exported.openapi).toMatch(/^3\.0\./);
  expect(exported.servers).toEqual([{ url: 'https://indexer.decentralizedgeo.org' }]);
  const { servers: _, ...rest } = exported;
  expect(rest).toEqual(service.document);
  // The served document keeps no server.
  expect((service.document as { servers?: unknown }).servers).toBeUndefined();
});
