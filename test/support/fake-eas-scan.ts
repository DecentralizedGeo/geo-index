// A fake EAS Scan: one GraphQL endpoint per chain at /<chainId>/graphql,
// each replaying a recorded response body to the recorded request.
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export function recorded(name: string): string {
  return readFileSync(new URL(`../fixtures/eas-scan/${name}`, import.meta.url), 'utf8');
}

export interface FakeEasScan {
  /** The base URL to give a chain as its EAS Scan URL. */
  urlFor(chainId: number): string;
  close(): Promise<void>;
}

/**
 * Answers the recorded schema-page request with `pages[chainId]` for that chain,
 * and with Telos's recorded empty page for every other chain. Any other request
 * gets a GraphQL error.
 */
export async function startFakeEasScan(pages: Record<number, string>): Promise<FakeEasScan> {
  const empty = recorded('telos-schema-page.json');
  const schemaPageRequest = JSON.parse(recorded('schema-page.request.json'));
  const server = createServer((request, response) => {
    const match = /^\/(\d+)\/graphql$/.exec(request.url ?? '');
    if (request.method !== 'POST' || !match) {
      response.writeHead(404).end();
      return;
    }
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => (body += chunk));
    request.on('end', () => {
      if (!isDeepStrictEqual(JSON.parse(body), schemaPageRequest)) {
        response.writeHead(400, { 'content-type': 'application/json' }).end('{"errors":[{"message":"not a recorded request"}]}');
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' }).end(pages[Number(match[1])] ?? empty);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    urlFor: (chainId) => `http://127.0.0.1:${port}/${chainId}`,
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}
