// The EAS Scan GraphQL client (design §9.1). Each chain's EAS Scan site serves
// its own GraphQL endpoint at /graphql.

/** A schema as EAS Scan returns it: its three defining inputs. */
export interface EasScanSchema {
  schema: string;
  resolver: string;
  revocable: boolean;
}

/** Schemas whose string contains both `srs` and `location`, one page of 300. */
const schemaPageQuery =
  'query { schemata(where: { AND: [{ schema: { contains: "srs" } }, { schema: { contains: "location" } }] }, take: 300) { schema resolver revocable } }';

export async function fetchSchemaPage(easScanUrl: string): Promise<EasScanSchema[]> {
  const response = await fetch(`${easScanUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: schemaPageQuery }),
  });
  const body = (await response.json()) as { data: { schemata: EasScanSchema[] } };
  return body.data.schemata;
}
