// The cross-check of design §12: viem decodes each recorded attestation's data
// against its schema string on its own, and the engine's decoding must agree.
import { decodeAbiParameters, parseAbiParameters } from 'viem';
import { expect, test } from 'vitest';
import { classifySchemas, processAttestations } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { recorded } from '../support/fake-eas-scan.ts';

/** Every single-attestation fixture: an offchain one's ABI data is in its signed package's sig.message.data. */
const fixtures = [
  'base-sepolia-proofmode-offchain.json',
  'base-sepolia-proofmode-offchain-shifted.json',
  'sepolia-v0.2.0-geojson-point.json',
  'base-sepolia-v0.2-point.json',
  'sepolia-legacy-geojson.json',
  'base-sepolia-v0.2-polygon.json',
  'base-legacy-undecodable-short.json',
  'base-sepolia-legacy-undecodable.json',
  'sepolia-v0.1-stray-spaces.json',
  'optimism-legacy-3857-point.json',
  'sepolia-legacy-wgs84-geojson.json',
];

function item(name: string): { schema: string; data: `0x${string}`; time: number } {
  const { attestation } = JSON.parse(recorded(name)).data;
  const data = attestation.data.startsWith('{') ? JSON.parse(attestation.data).sig.message.data : attestation.data;
  return { schema: attestation.schema.schema, data, time: attestation.time };
}

/** viem's decoding of one item by field name, in the engine's JSON-safe forms, or null when viem cannot decode it. */
function viemDecode({ schema, data }: { schema: string; data: `0x${string}` }): Record<string, unknown> | null {
  const parameters = parseAbiParameters(schema);
  let values: readonly unknown[];
  try {
    values = decodeAbiParameters(parameters, data);
  } catch {
    return null;
  }
  // viem gives an integer of up to 48 bits as a number and a wider one as a bigint; the engine writes both as decimal strings.
  const jsonSafe = (value: unknown): unknown =>
    typeof value === 'bigint' || typeof value === 'number' ? value.toString() : Array.isArray(value) ? value.map(jsonSafe) : value;
  return Object.fromEntries(parameters.map((parameter, i) => [parameter.name, jsonSafe(values[i])]));
}

test.each(fixtures)('the engine decodes %s as viem does', async (name) => {
  const input = item(name);
  const expected = viemDecode(input);

  const {
    results: [result],
  } = await processAttestations(engineBinary, [input]);
  const {
    results: [{ fieldMap }],
  } = await classifySchemas(engineBinary, [{ schema: input.schema, resolver: '0x0000000000000000000000000000000000000000', revocable: true }]);

  if ('error' in result) throw new Error(`the engine faulted on ${name}: ${result.error.message}`);
  if (expected === null) {
    expect(result.issues).toEqual([{ code: 'undecodable_data', field: null, detail: 'LP_INVALID_PAYLOAD' }]);
    return;
  }
  // The engine reads each field the field map names under its current name, as the base field of that name (a 0.1
  // schema's `specVersion` as `lp_version`, a legacy or 0.1 schema's `locationType` as `location_type`), and carries the
  // event timestamp beside the base fields.
  const currentName = Object.fromEntries(Object.entries(fieldMap).map(([current, own]) => [own, current]));
  const byName: Record<string, unknown> = { ...result.extras };
  for (const field of Object.keys(expected)) {
    if (field in byName) continue;
    byName[field] =
      field === fieldMap.event_timestamp
        ? result.eventTimestamp
        : result.base[(currentName[field] ?? field) as keyof typeof result.base];
  }
  expect(byName).toEqual(expected);
});
