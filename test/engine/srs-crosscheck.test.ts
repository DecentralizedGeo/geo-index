import pg from 'pg';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { expect, test } from 'vitest';
import { type ProcessResult, processAttestations } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { serverUrl } from '../support/service.ts';

/** A projected position and the EPSG code of the system it is written in. */
interface Projected {
  srid: number;
  x: number;
  y: number;
}

// A spread over each projected system's bounds. Built, never recorded: no real
// attestation holds projected values, so each point is ABI-encoded here onto
// the real 0.2 schema string `0x3902cc7b…`, with a time of this file's own.
const schema = 'string lp_version,string srs,string location_type,string location';
const time = 1774033128;
const webMercator = [-20037508.34, -15e6, -8e6, -1e6, 1e6, 9e6, 20037508.34];
const points: Projected[] = [
  ...webMercator.flatMap((x) => webMercator.map((y) => ({ srid: 3857, x, y }))),
  // The first, last and three other UTM zones of each hemisphere, from west of each zone to east of it.
  ...[1, 17, 31, 33, 60].flatMap((zone) =>
    [100000, 166000, 500000, 834000, 900000].flatMap((x) => [
      ...[1000, 2e6, 5e6, 8e6, 9.3e6].map((y) => ({ srid: 32600 + zone, x, y })),
      ...[1.2e6, 3e6, 5e6, 8e6, 9.999e6].map((y) => ({ srid: 32700 + zone, x, y })),
    ]),
  ),
];

/** In degrees: about a tenth of a millimetre on the ground. */
const tolerance = 1e-9;

test('the engine and PostGIS ST_Transform place a spread of Web Mercator and UTM points alike', async () => {
  const { results } = await processAttestations(
    engineBinary,
    points.map(({ srid, x, y }) => ({
      schema,
      data: encodeAbiParameters(parseAbiParameters(schema), ['0.2.0', `EPSG:${srid}`, 'geojson-point', `{"type":"Point","coordinates":[${x},${y}]}`]),
      time,
    })),
  );

  const client = new pg.Client({ connectionString: `${serverUrl}/geo_index` });
  await client.connect();
  let transformed: { lon: number; lat: number }[];
  try {
    ({ rows: transformed } = await client.query(
      `SELECT ST_X(point) AS lon, ST_Y(point) AS lat
       FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS p(projected, n),
         ST_Transform(
           ST_SetSRID(ST_MakePoint((projected->>'x')::float8, (projected->>'y')::float8), (projected->>'srid')::integer),
           4326
         ) AS point
       ORDER BY n`,
      [JSON.stringify(points)],
    ));
  } finally {
    await client.end();
  }

  expect(results).toHaveLength(points.length);
  for (const [i, point] of points.entries()) {
    const { geometry, sourceSrid, issues } = results[i] as ProcessResult;
    expect(issues, JSON.stringify(point)).toEqual([]);
    expect(sourceSrid).toBe(point.srid);
    const [lon, lat] = geometry?.coordinates as number[];
    expect(Math.abs(lon - transformed[i].lon), `longitude of ${JSON.stringify(point)}`).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(lat - transformed[i].lat), `latitude of ${JSON.stringify(point)}`).toBeLessThanOrEqual(tolerance);
  }
});
