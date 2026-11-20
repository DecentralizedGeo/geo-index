import type pg from 'pg';

/** A list query (design §10.1): its filters and page. */
export interface ListQuery {
  /** Each attribute filter given, by name. */
  filters: Partial<Record<AttributeFilter, string | number | boolean>>;
  limit: number;
  /** Where the page before ended, from its cursor. */
  after?: OrderKey;
}

/**
 * Each attribute filter, by its query parameter, as the condition it puts on a
 * record given its value's placeholder. UIDs and addresses are stored in
 * lowercase hex, so those match a value in any letter case.
 */
const attributeFilters = {
  chain: (param: string) => `r.chain_id = ${param}`,
  testnet: (param: string) => `c.testnet = ${param}`,
  schema: (param: string) => `r.schema_uid = lower(${param})`,
  attester: (param: string) => `r.attester = lower(${param})`,
  recipient: (param: string) => `r.recipient = lower(${param})`,
  type: (param: string) => `r.type = ${param}`,
  source: (param: string) => `r.source = ${param}`,
  signature_status: (param: string) => `r.signature_status = ${param}`,
  location_type: (param: string) => `r.location_type = ${param}`,
  lp_version: (param: string) => `r.lp_version = ${param}`,
};
export type AttributeFilter = keyof typeof attributeFilters;

/** A record's place in the list order. */
interface OrderKey {
  time: number;
  uid: string;
  chain_id: number;
}

/** A page of records as GeoJSON features, with the cursor of the next page while records remain. */
export interface ListPage {
  features: { properties: OrderKey }[];
  next?: string;
}

/**
 * A cursor is the order key of a page's last record, `time_uid_chainId`, in
 * base64url, so that callers treat it as opaque.
 */
const encodeCursor = ({ time, uid, chain_id }: OrderKey) => Buffer.from(`${time}_${uid}_${chain_id}`).toString('base64url');

/** The order key a cursor holds, or undefined for a cursor that no `next` link gave. */
export function decodeCursor(cursor: string): OrderKey | undefined {
  const match = /^(\d{1,12})_(0x[0-9a-f]{64})_(\d{1,15})$/.exec(Buffer.from(cursor, 'base64url').toString());
  return match ? { time: Number(match[1]), uid: match[2], chain_id: Number(match[3]) } : undefined;
}

/**
 * The query layer behind every record list (design §10.1): records that are
 * mappable and not revoked by default, newest first by time, then UID, then chain.
 */
export async function listRecords(pool: pg.Pool, query: ListQuery): Promise<ListPage> {
  const where = ['r.geom IS NOT NULL', 'r.revocation_time IS NULL'];
  const params: unknown[] = [];
  const bind = (value: unknown) => `$${params.push(value)}`;
  for (const [name, condition] of Object.entries(attributeFilters)) {
    const value = query.filters[name as AttributeFilter];
    if (value !== undefined) where.push(condition(bind(value)));
  }
  if (query.after !== undefined) {
    const { time, uid, chain_id } = query.after;
    where.push(`(r.time, r.uid, r.chain_id) < (to_timestamp(${bind(time)}), ${bind(uid)}, ${bind(chain_id)})`);
  }
  const { rows } = await pool.query(
    `SELECT r.chain_id::text || ':' || r.uid AS id, ST_AsGeoJSON(r.geom, 15)::json AS geometry,
       json_build_object(
         'uid', r.uid, 'chain_id', r.chain_id, 'testnet', c.testnet, 'schema_uid', r.schema_uid, 'type', r.type,
         'source', r.source, 'attester', r.attester, 'recipient', r.recipient, 'time', extract(epoch FROM r.time)::bigint,
         'expiration_time', extract(epoch FROM r.expiration_time)::bigint,
         'revocation_time', extract(epoch FROM r.revocation_time)::bigint, 'ref_uid', r.ref_uid, 'revocable', r.revocable,
         'tx_hash', r.tx_hash, 'lp_version', r.lp_version, 'srs', r.srs, 'location_type', r.location_type,
         'location', r.location, 'event_timestamp', r.event_timestamp, 'event_time', extract(epoch FROM r.event_time)::bigint,
         'extras', r.extras, 'signature_status', r.signature_status, 'location_valid', r.location_valid,
         'compliant', r.compliant, 'issues', jsonb_path_query_array(r.issues, '$[*].code'),
         -- Floored, so that a time served is never later than the instant it stands for.
         'ingested_at', floor(extract(epoch FROM r.ingested_at))::bigint,
         'updated_at', floor(extract(epoch FROM r.updated_at))::bigint
       ) AS properties
     FROM records r JOIN chains c USING (chain_id)
     WHERE ${where.join(' AND ')}
     ORDER BY r.time DESC, r.uid DESC, r.chain_id DESC
     LIMIT ${bind(query.limit + 1)}`,
    params,
  );
  const features = rows.slice(0, query.limit).map((row) => ({ type: 'Feature', ...row }));
  return { features, next: rows.length > query.limit ? encodeCursor(features.at(-1)!.properties) : undefined };
}
