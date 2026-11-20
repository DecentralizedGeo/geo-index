// The EAS Scan GraphQL client (design §9.1). Each chain's EAS Scan site serves
// its own GraphQL endpoint at /graphql.
import { setTimeout } from 'node:timers/promises';
import type { Schema } from './engine.ts';

/** How many schemas a page holds; a shorter page is the last. */
const schemaPageSize = 300;

/** A page of schemas whose string contains both `srs` and `location`, in UID order, after the first `$skip`. */
const schemaPageQuery = `query($skip: Int!) { schemata(where: { AND: [{ schema: { contains: "srs" } }, { schema: { contains: "location" } }] }, orderBy: [{ id: asc }], skip: $skip, take: ${schemaPageSize}) { schema resolver revocable } }`;

/** Every candidate schema on a chain (design §9.1), read page by page until a page is short. */
export async function fetchSchemas(easScanUrl: string): Promise<Schema[]> {
  const schemas: Schema[] = [];
  for (;;) {
    const response = await postWithRetry(easScanUrl, JSON.stringify({ query: schemaPageQuery, variables: { skip: schemas.length } }));
    const page = ((await response.json()) as { data: { schemata: Schema[] } }).data.schemata;
    schemas.push(...page);
    if (page.length < schemaPageSize) return schemas;
  }
}

/** An attestation as EAS Scan returns it. Times are Unix seconds; EAS writes 0 for unset. */
export interface Attestation {
  id: string;
  attester: string;
  recipient: string;
  refUID: string;
  revocable: boolean;
  revocationTime: number;
  expirationTime: number;
  time: number;
  timeCreated: number;
  /** The transaction hash; empty on an offchain attestation. */
  txid: string;
  /** Null when EAS Scan could not return it: the attestation was fetched without it (`unfetchable_data`). */
  data: string | null;
}

/** Where a schema's sync has reached on a chain: the last stored attestation's `(timeCreated, id)`. */
export interface Cursor {
  time: number;
  id: string;
}

/** How many attestations a page holds (design §4); a shorter page is the last. */
const attestationPageSize = 30;

/** A page of attestations and the page size it was fetched at; a page shorter than its size is the last. */
export interface AttestationPage {
  attestations: Attestation[];
  size: number;
}

const attestationFields = 'id attester recipient refUID revocable revocationTime expirationTime time timeCreated txid';

const attestationPageQuery = (take: number, fields: string) =>
  `query($schemaId: String!, $time: Int!, $id: String!) { attestations(where: { schemaId: { equals: $schemaId }, OR: [{ timeCreated: { gt: $time } }, { timeCreated: { equals: $time }, id: { gt: $id } }] }, orderBy: [{ timeCreated: asc }, { id: asc }], take: ${take}) { ${fields} } }`;

/**
 * One schema's attestations whose `(timeCreated, id)` pair is strictly after the
 * cursor, in that order, one page (design §9.2). The cursor `(0, '')` is
 * before every attestation. A response that does not parse is taken to be too
 * large (design §4): the page is asked for again at half the size. When a page
 * of one still does not parse, that attestation is fetched again without its
 * `data`, so that it does not block its schema.
 */
export async function fetchAttestationPage(easScanUrl: string, schemaUid: string, cursor: Cursor): Promise<AttestationPage> {
  const variables = { schemaId: schemaUid, time: cursor.time, id: cursor.id };
  for (let size = attestationPageSize; size >= 1; size = Math.floor(size / 2)) {
    const response = await postWithRetry(easScanUrl, JSON.stringify({ query: attestationPageQuery(size, `${attestationFields} data`), variables }));
    const body = (await response.json().catch(() => undefined)) as { data: { attestations: Attestation[] } } | undefined;
    if (body !== undefined) return { attestations: body.data.attestations, size };
  }
  const response = await postWithRetry(easScanUrl, JSON.stringify({ query: attestationPageQuery(1, attestationFields), variables }));
  const body = (await response.json()) as { data: { attestations: Omit<Attestation, 'data'>[] } };
  return { attestations: body.data.attestations.map((attestation) => ({ ...attestation, data: null })), size: 1 };
}

const attestationDataQuery = 'query($id: String!) { attestation(where: { id: $id }) { data } }';

/** One attestation's `data`, fetched alone by its UID, as a reprocess fetches again an unfetchable one (design §9.2). */
export async function fetchAttestationData(easScanUrl: string, uid: string): Promise<string> {
  const response = await postWithRetry(easScanUrl, JSON.stringify({ query: attestationDataQuery, variables: { id: uid } }));
  const body = (await response.json()) as { data: { attestation: { data: string } } };
  return body.data.attestation.data;
}

/** A revoked attestation as the revocation sweep reads it: its UID and when it was revoked, in Unix seconds. */
export interface Revocation {
  id: string;
  revocationTime: number;
}

/** How many revocations a page holds, as many as an attestation page; a shorter page is the last. */
export const revocationPageSize = 30;

const revocationPageQuery = `query($schemaIds: [String!], $time: Int!, $id: String!) { attestations(where: { schemaId: { in: $schemaIds }, OR: [{ revocationTime: { gt: $time } }, { revocationTime: { equals: $time }, id: { gt: $id } }] }, orderBy: [{ revocationTime: asc }, { id: asc }], take: ${revocationPageSize}) { id revocationTime } }`;

/**
 * The revocations of attestations on the given schemas whose `(revocationTime,
 * id)` pair is strictly after the cursor, in that order, one page (design §9.2).
 */
export async function fetchRevocationPage(easScanUrl: string, schemaUids: string[], cursor: Cursor): Promise<Revocation[]> {
  const response = await postWithRetry(
    easScanUrl,
    JSON.stringify({ query: revocationPageQuery, variables: { schemaIds: schemaUids, time: cursor.time, id: cursor.id } }),
  );
  const body = (await response.json()) as { data: { attestations: Revocation[] } };
  return body.data.attestations;
}

/** How many times a request is tried before its chain is given up on for the run. */
const attempts = 3;
/** The wait before the first retry; it doubles before each one after. */
const firstRetryDelayMs = 1000;

/** Sends a GraphQL request, retrying with backoff while the endpoint fails or answers with an error status. */
async function postWithRetry(easScanUrl: string, body: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${easScanUrl}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (!response.ok) throw new Error(`EAS Scan at ${easScanUrl} answered HTTP ${response.status}`);
      return response;
    } catch (error) {
      if (attempt === attempts) throw error;
      await setTimeout(firstRetryDelayMs * 2 ** (attempt - 1));
    }
  }
}
