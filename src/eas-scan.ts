// The EAS Scan GraphQL client (design §9.1). Each chain's EAS Scan site serves
// its own GraphQL endpoint at /graphql.
import type { Schema } from './engine.ts';

/** Schemas whose string contains both `srs` and `location`, one page of 300. */
const schemaPageQuery =
  'query { schemata(where: { AND: [{ schema: { contains: "srs" } }, { schema: { contains: "location" } }] }, take: 300) { schema resolver revocable } }';

export async function fetchSchemaPage(easScanUrl: string): Promise<Schema[]> {
  const response = await fetch(`${easScanUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: schemaPageQuery }),
  });
  const body = (await response.json()) as { data: { schemata: Schema[] } };
  return body.data.schemata;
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
  data: string;
}

/** Where a schema's sync has reached on a chain: the last stored attestation's `(timeCreated, id)`. */
export interface Cursor {
  time: number;
  id: string;
}

const attestationPageQuery =
  'query($schemaId: String!, $time: Int!, $id: String!) { attestations(where: { schemaId: { equals: $schemaId }, OR: [{ timeCreated: { gt: $time } }, { timeCreated: { equals: $time }, id: { gt: $id } }] }, orderBy: [{ timeCreated: asc }, { id: asc }], take: 30) { id attester recipient refUID revocable revocationTime expirationTime time timeCreated txid data } }';

/**
 * One schema's attestations whose `(timeCreated, id)` pair is strictly after the
 * cursor, in that order, one page of 30 (design §9.2). The cursor `(0, '')` is
 * before every attestation.
 */
export async function fetchAttestationPage(easScanUrl: string, schemaUid: string, cursor: Cursor): Promise<Attestation[]> {
  const response = await fetch(`${easScanUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: attestationPageQuery, variables: { schemaId: schemaUid, time: cursor.time, id: cursor.id } }),
  });
  const body = (await response.json()) as { data: { attestations: Attestation[] } };
  return body.data.attestations;
}
