// A fake EAS Scan: one GraphQL endpoint per chain at /<chainId>/graphql,
// each replaying a recorded response body to the recorded request.
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Attestation } from '../../src/eas-scan.ts';

export function recorded(name: string): string {
  return readFileSync(new URL(`../fixtures/eas-scan/${name}`, import.meta.url), 'utf8');
}

export interface FakeEasScan {
  /** The base URL to give a chain as its EAS Scan URL. */
  urlFor(chainId: number): string;
  /** Answers the chain's next `times` requests (all of them by default) with HTTP 502, as a testnet endpoint does at times. */
  fail(chainId: number, times?: number): void;
  /** Answers every recorded response that carries the attestation's `data` cut off mid-JSON, inside that `data`. */
  cutOff(uid: string): void;
  /**
   * Leaves every request from now on unanswered until `release` is called, as a
   * slow endpoint does; `reached` resolves when the first one arrives.
   */
  hold(): { reached: Promise<void>; release(): void };
  close(): Promise<void>;
}

/** An attestation the fake serves from a built set, with the UID of its schema. */
export type ServedAttestation = Attestation & { schemaId: string };

/**
 * Answers the recorded schema-page request with `schemaPages[chainId]` for that
 * chain, or, given a list of pages, the request that skips `n` pages' worth
 * with the list's page `n` and any page past the list with an empty page;
 * and with Telos's recorded empty page for every other chain. Answers a
 * request recorded as one of `attestationPages[chainId]` (each the name of a
 * `.request.json` and `.json` pair) with its recorded response, or, for an
 * arranged `{ request, response }` pair of names, with another request's
 * recorded response (fixtures README, "Arranged from recordings"). On a chain
 * given `served` attestations, every other request for an attestation page is
 * answered from them as EAS Scan would: the page's schema, after its cursor, in
 * `(timeCreated, id)` order, as many as it takes. Every other request for a
 * page of 30 attestations is answered with a recorded empty page, and every
 * other request for a page of revocations with a recorded empty one. Any other
 * request gets a GraphQL error. A chain told to `fail` answers 502 instead.
 */
export async function startFakeEasScan(
  schemaPages: Record<number, string | string[]>,
  /** Read at each request, so a test can add a page between runs. */
  attestationPages: Record<number, (string | { request: string; response: string })[]> = {},
  served: Record<number, ServedAttestation[]> = {},
): Promise<FakeEasScan> {
  const empty = recorded('telos-schema-page.json');
  const schemaPageRequest = JSON.parse(recorded('schema-page.request.json'));
  const emptyAttestationPage = recorded('sepolia-empty-attestation-page.json');
  const attestationPageQuery = JSON.parse(recorded('sepolia-empty-attestation-page.request.json')).query;
  const noRevocations = recorded('base-sepolia-revocations.json');
  const revocationPageQuery = JSON.parse(recorded('base-sepolia-revocations.request.json')).query;
  const badGateway = recorded('ink-sepolia-502.html');
  const failures = new Map<number, number>();
  const cutOffs = new Set<string>();
  // While a hold is on, each request's answer waits in it.
  let held: { answers: (() => void)[]; arrived: () => void } | undefined;
  // EAS Scan has answered oversized responses cut off as invalid JSON (design §4). A recorded response
  // is read only when an attestation is to be cut off, since an arranged one may itself be cut off.
  const cutOffWhereNeeded = (body: string, sent: { variables?: { id?: string } }) => {
    if (cutOffs.size === 0) return body;
    // A page holds `attestations`; an attestation asked for alone by UID is `attestation`, carrying only its `data`.
    const { attestations, attestation } = JSON.parse(body).data as {
      attestations?: { id: string; data?: string }[];
      attestation?: { data: string };
    };
    const cut = attestation
      ? cutOffs.has(sent.variables?.id ?? '') ? attestation : undefined
      : attestations?.find((listed) => cutOffs.has(listed.id) && listed.data !== undefined);
    return cut?.data === undefined ? body : body.slice(0, body.indexOf(cut.data) + cut.data.length / 2);
  };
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
      if (held) {
        held.answers.push(answer);
        held.arrived();
      } else answer();
    });
    const answer = () => {
      const sent = JSON.parse(body);
      const chainId = Number(match[1]);
      const failing = failures.get(chainId) ?? 0;
      if (failing > 0) {
        failures.set(chainId, failing - 1);
        response.writeHead(502, { 'content-type': 'text/html' }).end(badGateway);
        return;
      }
      if (sent.query === schemaPageRequest.query) {
        const pages = [schemaPages[chainId] ?? empty].flat();
        const take = Number(/take: (\d+)/.exec(sent.query)![1]);
        response.writeHead(200, { 'content-type': 'application/json' }).end(pages[(sent.variables?.skip ?? 0) / take] ?? empty);
        return;
      }
      const page = attestationPages[chainId]
        ?.map((entry) => (typeof entry === 'string' ? { request: entry, response: entry } : entry))
        .find(({ request }) => isDeepStrictEqual(JSON.parse(recorded(`${request}.request.json`)), sent))?.response;
      const take = /attestations\(where: \{ schemaId: \{ equals: \$schemaId \}.* take: (\d+)\)/.exec(sent.query)?.[1];
      if (!page && take && served[chainId]) {
        const { schemaId, time, id } = sent.variables as { schemaId: string; time: number; id: string };
        const attestations = served[chainId]
          .filter((served) => served.schemaId === schemaId && (served.timeCreated > time || (served.timeCreated === time && served.id > id)))
          .sort((a, b) => a.timeCreated - b.timeCreated || (a.id < b.id ? -1 : 1))
          .slice(0, Number(take))
          .map(({ schemaId: _, ...attestation }) => attestation);
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { attestations } }));
        return;
      }
      if (page || sent.query === attestationPageQuery) {
        response.writeHead(200, { 'content-type': 'application/json' }).end(page ? cutOffWhereNeeded(recorded(`${page}.json`), sent) : emptyAttestationPage);
        return;
      }
      if (sent.query === revocationPageQuery) {
        response.writeHead(200, { 'content-type': 'application/json' }).end(noRevocations);
        return;
      }
      response.writeHead(400, { 'content-type': 'application/json' }).end('{"errors":[{"message":"not a recorded request"}]}');
    };
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    urlFor: (chainId) => `http://127.0.0.1:${port}/${chainId}`,
    fail: (chainId, times = Infinity) => failures.set(chainId, times),
    cutOff: (uid) => cutOffs.add(uid),
    hold() {
      const answers: (() => void)[] = [];
      const reached = new Promise<void>((arrived) => (held = { answers, arrived }));
      return {
        reached,
        release() {
          held = undefined;
          for (const answer of answers) answer();
        },
      };
    },
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}
