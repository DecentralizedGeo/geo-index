import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { type ClassifySchemaResult, classifySchemas, type ProcessResult, processAttestations, type Schema } from '../../src/engine.ts';
import { engineBinary, stubEngines } from '../support/engine.ts';
import { recorded } from '../support/fake-eas-scan.ts';

test('the compiled engine answers info with the spec versions and the issue lookup table', async () => {
  const { info } = await classifySchemas(engineBinary, []);

  expect(info.specVersions).toEqual(['0.1', '0.2.0']);
  expect(info.issues).toContainEqual({ code: 'engine_error', message: 'The engine faulted on the item.', affects: 'location_valid' });
  expect(typeof info.engineVersion).toBe('string');
  expect(typeof info.rulesVersion).toBe('string');
});

test('the compiled engine answers info with the whole issue lookup table: every code once, with its message and the flag it affects', async () => {
  const { info } = await classifySchemas(engineBinary, []);

  // The table of design §7.3, without the v2 code `signature_failed`.
  expect(Object.fromEntries(info.issues.map((kind) => [kind.code, kind.affects]))).toEqual({
    engine_error: 'location_valid',
    undecodable_data: 'location_valid',
    unfetchable_data: 'location_valid',
    unrecognised_location_type: 'location_valid',
    invalid_location: 'location_valid',
    missing_base_field: 'compliant',
    unknown_lp_version: 'compliant',
    mixed_base_field_names: 'compliant',
    deprecated_srs: 'compliant',
    srs_not_an_identifier: 'compliant',
    location_type_not_in_registry: 'compliant',
    location_not_json_text: 'compliant',
    location_wrapped_in_feature: 'compliant',
    unsupported_srs: 'none',
    srs_contradicts_values: 'none',
    axis_order_unknown: 'none',
    axis_order_differs_from_srs: 'none',
    event_timestamp_read_as_milliseconds: 'none',
    event_timestamp_read_as_microseconds: 'none',
    event_timestamp_read_as_nanoseconds: 'none',
    event_timestamp_implausible: 'none',
    chain_mismatch: 'none',
  });
  expect(info.issues).toHaveLength(22);
  for (const kind of info.issues) expect(kind.message).toEqual(expect.stringMatching(/\S/));
});

test('the compiled engine answers nothing, info included, without libh3.so beside it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lp-engine-'));
  try {
    const alone = join(dir, 'lp_engine');
    await copyFile(engineBinary, alone);

    await expect(classifySchemas(alone, [])).rejects.toThrow('engine gave no response to request info');
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('the compiled engine classifies each schema of a batch and computes its UID', async () => {
  // The ProofMode schema and a legacy one, as Sepolia's EAS Scan returns them.
  const { results } = await classifySchemas(engineBinary, [
    {
      schema:
        'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
      resolver: '0x0000000000000000000000000000000000000000',
      revocable: true,
    },
    {
      schema:
        'uint256 eventTimestamp,string srs,string locationType,string location,string[] recipeType,bytes[] recipePayload,string[] mediaType,string[] mediaData,string memo',
      resolver: '0x0000000000000000000000000000000000000000',
      revocable: true,
    },
  ]);

  expect(results).toEqual<ClassifySchemaResult[]>([
    {
      uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
      indexable: true,
      generation: '0.2',
      fieldMap: { lp_version: 'lp_version', srs: 'srs', location_type: 'location_type', location: 'location', event_timestamp: 'event_timestamp' },
      problems: [],
    },
    {
      uid: '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
      indexable: true,
      generation: 'legacy',
      fieldMap: { srs: 'srs', location_type: 'locationType', location: 'location', event_timestamp: 'eventTimestamp' },
      problems: [],
    },
  ]);
});

test('the compiled engine answers a batch too large for one read, each response matched to its request by id', async () => {
  // Sepolia's recorded schema page ten times over: 300 requests, whose 300
  // response lines reach the runner across several reads.
  const page: Schema[] = JSON.parse(recorded('sepolia-schema-page.json')).data.schemata;
  const { results: once } = await classifySchemas(engineBinary, page);

  const { results } = await classifySchemas(engineBinary, Array.from({ length: 10 }, () => page).flat());

  expect(new Set(once.map((result) => result.uid)).size).toBe(page.length);
  expect(results).toEqual(Array.from({ length: 10 }, () => once).flat());
});

test('a request the engine refuses rejects the batch with the engine error code', async () => {
  const unreadable = { resolver: '0x0000000000000000000000000000000000000000', revocable: true } as unknown as Schema;

  await expect(classifySchemas(engineBinary, [unreadable])).rejects.toThrow('LP_BAD_REQUEST');
});

test('an engine that exits without reading a large batch rejects the batch', async () => {
  // Sepolia's recorded schema page ten times over: more than a pipe buffer holds.
  const page: Schema[] = JSON.parse(recorded('sepolia-schema-page.json')).data.schemata;
  const batch = Array.from({ length: 10 }, () => page).flat();

  // `true` exits at once without reading its stdin.
  await expect(classifySchemas('true', batch)).rejects.toThrow('engine gave no response');
});

test('an item the compiled engine faults on gets an error entry, and the rest of its batch their results in order', async () => {
  const item = (name: string) => {
    const { attestation } = JSON.parse(recorded(name)).data;
    return { schema: attestation.schema.schema, data: attestation.data, time: attestation.time };
  };

  const { results } = await processAttestations(engineBinary, [
    item('sepolia-v0.2.0-geojson-point.json'),
    // Constructed, not recorded: data that starts as a signed package does but
    // is not one, which the engine faults on whatever rules it holds.
    { ...item('sepolia-legacy-geojson.json'), data: '{"not":"a signed package"}' },
    item('sepolia-legacy-geojson.json'),
  ]);

  expect(results).toEqual([
    expect.objectContaining({ base: expect.objectContaining({ lp_version: '0.2.0', location_type: 'geojson-point' }) }),
    { error: { code: 'LP_ENGINE_FAULT', message: expect.any(String) } },
    expect.objectContaining({ base: expect.objectContaining({ lp_version: null, location_type: 'geojson' }) }),
  ]);
});

test('a batch the engine fails, also when it is tried again, gets an error entry for each item the engine fails alone', async () => {
  const { attestation } = JSON.parse(recorded('sepolia-v0.2.0-geojson-point.json')).data;
  const item = { schema: attestation.schema.schema, data: attestation.data, time: attestation.time };

  const { results } = await processAttestations(stubEngines.failingInfo, [item, item]);

  // The engine gave no error code, so there is none.
  const noResponse = { error: { code: null, message: expect.any(String) } };
  expect(results).toEqual([noResponse, noResponse]);
});

test('the compiled engine processes the ProofMode reference fixture, an offchain attestation whose data is its signed package, into a CRS84 point with its event timestamp in milliseconds beside its event time in seconds, its extras, both flags, and the package unchanged with its ABI data and the chain id its domain names', async () => {
  const { attestation } = JSON.parse(recorded('base-sepolia-proofmode-offchain.json')).data;

  const { results } = await processAttestations(engineBinary, [
    { schema: attestation.schema.schema, data: attestation.data, time: attestation.time },
  ]);

  expect(results).toEqual<ProcessResult[]>([
    {
      base: {
        lp_version: '1.0.0',
        srs: 'urn:ogc:def:crs:EPSG::4326',
        location_type: 'geojson',
        location: '{"type":"Point","coordinates":[-122.084,37.421998333333335]}',
      },
      eventTimestamp: '1794952795591',
      eventTime: 1794952795,
      extras: {
        recipe_type: '["ProofMode"]',
        recipe_payload: '["bafybeicjmf7zlue7bnjswxxr6rrcylws6vjeggefhkbza4abde6zyu25b4"]',
        media_type: '["jpg"]',
        media_data: '["bafybeigdxwvilvgwhz4nzt6v66a5sejhs66r2bec7mdrp2hfn4astttwju"]',
        memo: 'org.witness.proofmode.ProofModeApp v3.5.1-BETA-1-debug autogenerated=true',
      },
      geometry: { type: 'Point', coordinates: [-122.084, 37.421998333333335] },
      sourceSrid: 4326,
      locationValid: true,
      compliant: false,
      issues: [
        // GeoJSON is longitude first under an EPSG:4326 identifier (D8).
        { code: 'axis_order_differs_from_srs', field: 'srs', detail: null },
        { code: 'unknown_lp_version', field: 'lp_version', detail: null },
        { code: 'event_timestamp_read_as_milliseconds', field: 'event_timestamp', detail: null },
      ],
      dataHex: JSON.parse(attestation.data).sig.message.data,
      signedPackage: attestation.data,
      domainChainId: 84532,
    },
  ]);
});
