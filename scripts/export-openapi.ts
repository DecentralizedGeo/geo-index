// Writes a running service's OpenAPI document to a file, for upload to the hosted API reference (docs/deploy.md):
//   node scripts/export-openapi.ts <file> [service]
// The service is the live one by default. The written copy names the live service as its server, so the hosted
// reference's try-it-out calls it; the document the service serves names none.
import { writeFile } from 'node:fs/promises';

const liveService = 'https://indexer.decentralizedgeo.org';
const [file, service = liveService] = process.argv.slice(2);
if (!file) {
  console.error('usage: node scripts/export-openapi.ts <file> [service]');
  process.exit(1);
}

const response = await fetch(`${service}/openapi.json`);
if (!response.ok) throw new Error(`GET ${service}/openapi.json answered ${response.status}`);
const document = await response.json();
await writeFile(file, `${JSON.stringify({ ...document, servers: [{ url: liveService }] }, null, 2)}\n`);
console.log(`Wrote ${file} from ${service}/openapi.json`);
