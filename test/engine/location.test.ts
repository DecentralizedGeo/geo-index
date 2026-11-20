import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { expect, test } from 'vitest';
import { processAttestations } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';

// Built, never recorded: values ABI-encoded here onto the real 0.2 schema
// string `0x3902cc7b…`, with a time of this file's own.
const schema = 'string lp_version,string srs,string location_type,string location';
const time = 1774033128;
const crs84 = 'http://www.opengis.net/def/crs/OGC/1.3/CRS84';

// `geobase` refuses a line of one position only while Dart asserts are on, as
// they are under `dart test` and are not in the compiled engine. The engine's
// own check is therefore tested here, against the binary.
test.each([
  ['geojson-line', '{"type":"LineString","coordinates":[[-73.8,40.9]]}'],
  ['wkt', 'LINESTRING(-73.8 40.9)'],
])('the compiled engine finds a %s line of one position not location-valid', async (locationType, location) => {
  const { results } = await processAttestations(engineBinary, [
    { schema, data: encodeAbiParameters(parseAbiParameters(schema), ['0.2.0', crs84, locationType, location]), time },
  ]);

  expect(results).toEqual([
    expect.objectContaining({
      geometry: null,
      locationValid: false,
      compliant: false,
      issues: [{ code: 'invalid_location', field: 'location', detail: null }],
    }),
  ]);
});

// QA's input of 2026-11-20: the engine at #10 read this location, then overflowed its stack writing the result back,
// outside its per-item guard, so a whole batch failed on it. A GeometryCollection is not a kind the index maps.
test('the compiled engine finds a GeometryCollection nested 2,500 deep not location-valid, and answers its batch', async () => {
  const nested = `${'{"type":"GeometryCollection","geometries":['.repeat(2500)}{"type":"Point","coordinates":[-74.006,40.7128]}${']}'.repeat(2500)}`;
  const item = (location: string) => ({ schema, data: encodeAbiParameters(parseAbiParameters(schema), ['0.2.0', crs84, 'geojson', location]), time });

  const { results } = await processAttestations(engineBinary, [item(nested), item('{"type":"Point","coordinates":[-74.006,40.7128]}')]);

  expect(results).toEqual([
    expect.objectContaining({ geometry: null, locationValid: false, issues: [{ code: 'invalid_location', field: 'location', detail: null }] }),
    expect.objectContaining({ geometry: { type: 'Point', coordinates: [-74.006, 40.7128] }, locationValid: true, issues: [] }),
  ]);
});
