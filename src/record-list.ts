import type pg from 'pg';

/** A list query (design §10.1): its filters and page. */
export interface ListQuery {
  /** Each attribute, presence and extra-field filter given, by name. */
  filters: Partial<
    Record<AttributeFilter, string | number | boolean> & Record<PresenceFilter, Presence> & Record<ExtraFilter, string>
  >;
  /** Keeps the records whose geometry intersects this box: west, south, east, north, in degrees. */
  bbox?: Bbox;
  /** Keeps the records attested within this interval. */
  datetime?: Interval;
  /** Keeps the records whose event time is within this interval. */
  event_time?: Interval;
  /** Keeps the one record of this chain and UID, as an OGC feature id names it. */
  id?: { chain_id: number; uid: string };
  /** Keeps the records updated at or after this Unix second. */
  updated_since?: number;
  limit: number;
  /** Where the page before ended, from its cursor. */
  after?: OrderKey;
}

/**
 * The PostGIS geometry types of each kind of geometry the `geometry_type`
 * filter and the stats name. An H3 cell across the antimeridian is mapped as a
 * multipolygon of its parts either side of it, and is still a polygon.
 */
const geometryTypes = { point: ['POINT'], line: ['LINESTRING'], polygon: ['POLYGON', 'MULTIPOLYGON'] };
export type GeometryKind = keyof typeof geometryTypes;
export const geometryKinds = Object.keys(geometryTypes) as GeometryKind[];

/** The SQL condition that the geometry in `column` is of the given kind. */
export function isGeometryKind(column: string, kind: GeometryKind): string {
  return `GeometryType(${column}) IN (${geometryTypes[kind].map((type) => `'${type}'`).join(', ')})`;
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
  location_valid: (param: string) => `r.location_valid = ${param}`,
  issue: (param: string) => `r.issues @> jsonb_build_array(jsonb_build_object('code', ${param}::text))`,
  compliant: (param: string) => `r.compliant = ${param}`,
  geometry_type: (param: string) =>
    `CASE ${param}::text ${geometryKinds.map((kind) => `WHEN '${kind}' THEN ${isGeometryKind('r.geom', kind)}`).join(' ')} END`,
};
export type AttributeFilter = keyof typeof attributeFilters;

export type Bbox = [west: number, south: number, east: number, north: number];

/** Each time filter, by its query parameter, as the time column it keeps within an interval. */
const intervalFilters = { datetime: 'r.time', event_time: 'r.event_time' };
export type IntervalFilter = keyof typeof intervalFilters;

/** A closed interval of instants, in Unix seconds: an open end is infinite. */
export interface Interval {
  start: number;
  end: number;
}

/**
 * An RFC 3339 instant in Unix seconds, or NaN for a value that is not one. Its date must be a real one: Date.parse
 * rolls 30 February over into March.
 */
function parseInstant(value: string): number {
  const date = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1];
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (date === undefined || Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(value) / 1000;
}

/**
 * The interval a time filter stands for, as OGC API Features writes it: an
 * RFC 3339 instant, or a range `start/end` that holds both ends, either end
 * `..` or empty to leave it open (/req/core/fc-time-response F). Undefined for
 * a value that is neither, or a range open at both ends.
 */
function parseInterval(value: string): Interval | undefined {
  const parts = value.split('/');
  if (parts.length > 2) return undefined;
  const [startText, endText = startText] = parts;
  const open = (text: string) => parts.length === 2 && (text === '..' || text === '');
  if (open(startText) && open(endText)) return undefined;
  const start = open(startText) ? -Infinity : parseInstant(startText);
  const end = open(endText) ? Infinity : parseInstant(endText);
  return Number.isNaN(start) || Number.isNaN(end) ? undefined : { start, end };
}

/** A filter on an extra field, `extras.<name>`: it keeps the records whose extra field of that name has the value given. */
type ExtraFilter = `extras.${string}`;

/**
 * Each filter on whether a record has something, by its query parameter, as
 * the condition that it has it. `true` keeps the records that have it,
 * `false` those that do not, and `any` both.
 */
const presenceFilters = { has_geometry: 'r.geom IS NOT NULL', revoked: 'r.revocation_time IS NOT NULL' };
type PresenceFilter = keyof typeof presenceFilters;
type Presence = 'true' | 'false' | 'any';

/**
 * The defaults the presence filters lift (ADR 0006): a list holds records that
 * are mappable and not revoked. Asking for an issue or for location-validity
 * lifts the geometry default too, so that it never returns nothing merely
 * because those records have no geometry, and asking for changes lifts the
 * revocation default, so that a consumer hears of a revocation (design §10.1).
 */
const presenceDefaults = ({ filters, updated_since }: ListQuery): Record<PresenceFilter, Presence> => ({
  has_geometry: filters.issue === undefined && filters.location_valid === undefined ? 'true' : 'any',
  revoked: updated_since === undefined ? 'false' : 'any',
});

/** A record's place in the list order. */
interface OrderKey {
  /** The time the list is ordered by: the attestation time, or in a list of changes, `updated_at` in whole seconds. */
  time: number;
  uid: string;
  chain_id: number;
}

/** A page of records as GeoJSON features, with the cursor of the next page while records remain. */
export interface ListPage {
  features: { properties: OrderKey & { updated_at: number } }[];
  next?: string;
}

/**
 * A cursor is the order key of a page's last record, `time_uid_chainId`, in
 * base64url, so that callers treat it as opaque.
 */
const encodeCursor = ({ time, uid, chain_id }: OrderKey) => Buffer.from(`${time}_${uid}_${chain_id}`).toString('base64url');

/** The order key a cursor holds, or undefined for a cursor that no `next` link gave. */
function decodeCursor(cursor: string): OrderKey | undefined {
  const match = /^(\d{1,12})_(0x[0-9a-f]{64})_(\d{1,15})$/.exec(Buffer.from(cursor, 'base64url').toString());
  return match ? { time: Number(match[1]), uid: match[2], chain_id: Number(match[3]) } : undefined;
}

/**
 * The query layer behind every record list (design §10.1): records that are
 * mappable and not revoked by default, newest first by time, then UID, then
 * chain. A list of changes, asked for with `updated_since`, runs oldest change
 * first instead, by `updated_at` in the whole seconds it is served in.
 */
export async function listRecords(pool: pg.Pool, query: ListQuery): Promise<ListPage> {
  const changes = query.updated_since !== undefined;
  const orderKey = [changes ? "date_trunc('second', r.updated_at)" : 'r.time', 'r.uid', 'r.chain_id'];
  const where: string[] = [];
  const params: unknown[] = [];
  const bind = (value: unknown) => `$${params.push(value)}`;
  for (const [name, condition] of Object.entries(presenceFilters)) {
    const value = query.filters[name as PresenceFilter] ?? presenceDefaults(query)[name as PresenceFilter];
    if (value !== 'any') where.push(value === 'true' ? condition : `NOT (${condition})`);
  }
  for (const [name, condition] of Object.entries(attributeFilters)) {
    const value = query.filters[name as AttributeFilter];
    if (value !== undefined) where.push(condition(bind(value)));
  }
  for (const [name, value] of Object.entries(query.filters)) {
    if (!name.startsWith('extras.')) continue;
    const field = `r.extras -> ${bind(name.slice('extras.'.length))}`;
    // Scalar values only (design §10.1): the engine writes an extra field as a string, a boolean or an array.
    where.push(`jsonb_typeof(${field}) <> 'array' AND ${field} #>> '{}' = ${bind(value)}`);
  }
  if (query.bbox !== undefined) {
    const [west, south, east, north] = query.bbox;
    const intersects = (from: number, to: number) =>
      `ST_Intersects(r.geom, ST_MakeEnvelope(${bind(from)}, ${bind(south)}, ${bind(to)}, ${bind(north)}, 4326))`;
    // As in OGC API Features, a west edge east of the east edge is a box across the antimeridian.
    where.push(west <= east ? intersects(west, east) : `(${intersects(west, 180)} OR ${intersects(-180, east)})`);
  }
  for (const [name, column] of Object.entries(intervalFilters)) {
    const interval = query[name as IntervalFilter];
    if (interval !== undefined) {
      where.push(`${column} >= to_timestamp(${bind(interval.start)})`, `${column} <= to_timestamp(${bind(interval.end)})`);
    }
  }
  if (query.id !== undefined) where.push(`r.chain_id = ${bind(query.id.chain_id)}`, `r.uid = ${bind(query.id.uid)}`);
  if (query.updated_since !== undefined) where.push(`r.updated_at >= to_timestamp(${bind(query.updated_since)})`);
  if (query.after !== undefined) {
    const { time, uid, chain_id } = query.after;
    where.push(`(${orderKey.join(', ')}) ${changes ? '>' : '<'} (to_timestamp(${bind(time)}), ${bind(uid)}, ${bind(chain_id)})`);
  }
  const { rows } = await pool.query(
    `SELECT r.chain_id::text || ':' || r.uid AS id, ST_AsGeoJSON(r.geom, 15)::json AS geometry,
       json_build_object(
         'uid', r.uid, 'chain_id', r.chain_id, 'testnet', c.testnet, 'schema_uid', r.schema_uid, 'type', r.type,
         'source', r.source, 'attester', r.attester, 'recipient', r.recipient, 'time', extract(epoch FROM r.time)::bigint,
         'expiration_time', extract(epoch FROM r.expiration_time)::bigint,
         'revocation_time', extract(epoch FROM r.revocation_time)::bigint, 'ref_uid', r.ref_uid, 'revocable', r.revocable,
         'tx_hash', r.tx_hash, 'lp_version', r.lp_version, 'srs', r.srs, 'location_type', r.location_type,
         'location', r.location, 'event_time', extract(epoch FROM r.event_time)::bigint,
         'extras', r.extras, 'signature_status', r.signature_status, 'location_valid', r.location_valid,
         'compliant', r.compliant, 'issues', jsonb_path_query_array(r.issues, '$[*].code'),
         -- Floored, so that a time served is never later than the instant it stands for.
         'ingested_at', floor(extract(epoch FROM r.ingested_at))::bigint,
         'updated_at', floor(extract(epoch FROM r.updated_at))::bigint
       ) AS properties
     FROM records r JOIN chains c USING (chain_id)
     WHERE ${where.join(' AND ') || 'true'}
     ORDER BY ${orderKey.map((column) => `${column} ${changes ? 'ASC' : 'DESC'}`).join(', ')}
     LIMIT ${bind(query.limit + 1)}`,
    params,
  );
  const features = rows.slice(0, query.limit).map((row) => ({ type: 'Feature', ...row }));
  if (rows.length <= query.limit) return { features };
  const last = features.at(-1)!.properties;
  return { features, next: encodeCursor(changes ? { ...last, time: last.updated_at } : last) };
}

/** A list query's parameters, as the route schema reads them. */
export type ListParameters = {
  limit: number;
  cursor?: string;
  bbox?: string;
  datetime?: string;
  event_time?: string;
  updated_since?: number;
} & ListQuery['filters'];

/** Reads a list query's parameters into the query layer's form, or gives the message of the 400 for a value it refuses. */
export function readListQuery({ limit, cursor, bbox, datetime, event_time, updated_since, ...filters }: ListParameters): ListQuery | string {
  const after = cursor === undefined ? undefined : decodeCursor(cursor);
  if (cursor !== undefined && after === undefined) return 'This cursor is not one a next link gave.';
  const intervals: Pick<ListQuery, IntervalFilter> = {};
  for (const [name, value] of Object.entries({ datetime, event_time }) as [IntervalFilter, string | undefined][]) {
    if (value === undefined) continue;
    intervals[name] = parseInterval(value);
    if (intervals[name] === undefined) return `${name} is not an RFC 3339 instant or range.`;
    if (intervals[name].start > intervals[name].end) return `${name} is not a range whose start is at or before its end.`;
  }
  const box = bbox?.split(',').map(Number);
  // A box of six numbers holds heights, which no geometry has: its horizontal box is the first two and the fourth and fifth.
  const horizontal = box?.length === 6 ? [box[0], box[1], box[3], box[4]] : box;
  if (horizontal !== undefined && (Math.abs(horizontal[1]) > 90 || Math.abs(horizontal[3]) > 90 || horizontal[1] > horizontal[3])) {
    return 'bbox is not a box within latitudes -90 to 90 whose south edge is at or below its north edge.';
  }
  return { filters, bbox: horizontal as Bbox | undefined, ...intervals, updated_since, limit, after };
}
