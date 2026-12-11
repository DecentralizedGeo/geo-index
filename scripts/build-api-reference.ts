// Writes the API reference's two static files to a folder, for the api-reference image (api-reference.Dockerfile):
//   node scripts/build-api-reference.ts <folder>
// The page loads the service's own /openapi.json in the browser and renders it there, so it holds no copy of the
// document and matches every deploy. It is written here, not by renderApiReference: that pre-renders the document at
// build time, and with no service to fetch it from it bakes a "could not be loaded" state into the page, which the
// browser then keeps in place of fetching the document.
// Proxied at /docs with the prefix stripped, the page and the bundle are both reached under /docs, so the bundle's
// path is absolute: from a relative one, /docs without its trailing slash would ask the service for it.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getJsAsset } from '@scalar/server-side-rendering';

const [folder] = process.argv.slice(2);
if (!folder) {
  console.error('usage: node scripts/build-api-reference.ts <folder>');
  process.exit(1);
}

const config = {
  url: '/openapi.json',
  // The page asks no host but the service's own: no telemetry, no AI agent, no developer tools, and the system fonts
  // in place of Scalar's font CDN. A bearer token typed for try-it-out is not stored.
  telemetry: false,
  agent: { disabled: true },
  showDeveloperTools: 'never',
  withDefaultFonts: false,
  persistAuth: false,
};
const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>geo-index API reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="/docs/scalar.js"></script>
    <script>Scalar.createApiReference('#app', ${JSON.stringify(config)})</script>
  </body>
</html>
`;
await mkdir(folder, { recursive: true });
await writeFile(join(folder, 'index.html'), page);
await writeFile(join(folder, 'scalar.js'), getJsAsset());
console.log(`Wrote index.html and scalar.js to ${folder}`);
