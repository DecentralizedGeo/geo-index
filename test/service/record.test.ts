import { afterAll, beforeAll, expect, test } from 'vitest';
import { classifySchemas } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// A legacy attestation on Base Sepolia whose 384 bytes of data were written
// for another schema, sixth on the recorded legacy page 2.
const undecodable = '0xcac16c56f5d64bd3e18304b876aeed5421cb557bcbcb2d6388360eceac6f5b3b';
// The first attestation on Base Sepolia's recorded legacy page 1, which the
// fake also replays as Sepolia's: no real UID is on two chains (fixtures README).
const onTwoChains = '0x7853ce913017f4f4ef66cc2b614d100b210492439ee1711c5345a7c3af153bc7';
// The first attestation on Sepolia's schema 0x5894dbce…, whose location is a uint40[].
const integerLocation = '0xd13c90ad41311bc34fbb77fa4395aaae19451850fa3d1b66e6e60e4586fbd8b3';
// Real Sepolia attestations on schemas the index does not hold, which the fake replays as the first
// pages of two indexable Sepolia schemas (fixtures README, "Arranged from recordings"): no attestation
// on an indexable schema has an expiration or revocation time. One expires, one is revoked.
const expiring = '0xc00fc2fb8e591640d9115a43b1796262cb10183586a8c401f2ecb834f5be13f1';
const revoked = '0x6d53e4423ec545439bcc7d98fdd0725d526ad624a050b93b6537d26a214d9ab0';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      [baseSepolia]: ['base-sepolia-legacy-page-1', 'base-sepolia-legacy-page-2'],
      [sepolia]: [
        'base-sepolia-legacy-page-1',
        'sepolia-0x5894dbce-page-1',
        { request: 'sepolia-0x509c17cf-page-1', response: 'sepolia-0x585218e1-expiring' },
        { request: 'sepolia-proofmode-page-1', response: 'sepolia-0x85500e80-revoked' },
      ],
    },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

test('an attestation whose data does not decode is stored and served with its raw data, null base fields, no geometry and undecodable_data', async () => {
  const { info } = await classifySchemas(engineBinary, []);
  const attestation = JSON.parse(recorded('base-sepolia-legacy-page-2.json')).data.attestations[5];

  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: undecodable } });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: undecodable,
    chain_id: baseSepolia,
    schema_uid: '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
    type: 'onchain',
    source: 'eas_scan',
    attester: '0x2376192d7f1b50130f1ac3995ad610251a06067c',
    recipient: '0x2cc5df15a2418d0daebcc89f88b4384624db9a28',
    time: 1769784380,
    expiration_time: null,
    revocation_time: null,
    ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
    revocable: true,
    tx_hash: '0x34aaa867b78f05476b897a3532deaefc3b8567f8555aaf6633bf5f2cb813ca3f',
    lp_version: null,
    srs: null,
    location_type: null,
    location: null,
    event_timestamp: null,
    event_time: null,
    extras: {},
    geometry: null,
    data_hex: attestation.data,
    signed_package: null,
    signature_status: null,
    location_valid: false,
    compliant: false,
    issues: [{ ...info.issues.find((kind) => kind.code === 'undecodable_data'), field: null, detail: 'LP_INVALID_PAYLOAD' }],
    source_srid: null,
    engine_version: info.engineVersion,
    rules_version: info.rulesVersion,
    ingested_at: expect.any(Number),
    updated_at: expect.any(Number),
  });
});

test('chain selects the record on that chain', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${undecodable}?chain=${baseSepolia}` });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ uid: undecodable, chain_id: baseSepolia });
});

test('a UID the index holds on another chain only is not found on the chain asked for, with the error body', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${undecodable}?chain=11155111` });

  expect(response.status).toBe(404);
  expect(response.body).toMatchObject({ code: 'not_found' });
});

test('an attestation whose location is not a string is served in full, its location as attested in JSON-safe form', async () => {
  const { info } = await classifySchemas(engineBinary, []);
  const attestation = JSON.parse(recorded('sepolia-0x5894dbce-page-1.json')).data.attestations[0];
  const issue = (code: string) => info.issues.find((kind) => kind.code === code);

  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: integerLocation } });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    uid: integerLocation,
    chain_id: sepolia,
    schema_uid: '0x5894dbce58b99f80288b8a9e06bc4763d2df445b4c9e9f6ff302ab66aabec0fe',
    type: 'onchain',
    source: 'eas_scan',
    attester: '0x499e6ffafbba5b876fb0278a5c9cb09f1eeaf4ef',
    recipient: '0x499e6ffafbba5b876fb0278a5c9cb09f1eeaf4ef',
    time: 1747366812,
    expiration_time: null,
    revocation_time: null,
    ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
    revocable: true,
    tx_hash: '0x128d64de4d75c7f1b5e1ff4eb6759f56ebcc9e849a8bd37751ed86ecca800b2e',
    lp_version: null,
    srs: 'EPSG:4326',
    location_type: 'scaledCoordinates',
    location: ['28377200', '81570700'],
    event_timestamp: '1747366798',
    event_time: 1747366798,
    extras: {
      recipeType: 'qrCode',
      recipePayload: [
        '0x553246736447566b58312b7a6f44383352394239586f6856672b757541762f7a75664d506d2b6b4c4d61542b66714367334a763076797a5a4b6c627a6b786e35665357766e6239773646645a75415a3561504172714e6c4f72486c626976463974514669494262656770413d',
      ],
      mediaType: [],
      mediaData: [],
      memo: 'QR Code proof of concept!',
    },
    geometry: null,
    data_hex: attestation.data,
    signed_package: null,
    signature_status: null,
    location_valid: false,
    compliant: false,
    issues: [
      // An integer array: its scale and order are not in the record (O4).
      { ...issue('invalid_location'), field: 'location', detail: null },
      { ...issue('missing_base_field'), field: 'lp_version', detail: null },
    ],
    source_srid: 4326,
    engine_version: info.engineVersion,
    rules_version: info.rulesVersion,
    ingested_at: expect.any(Number),
    updated_at: expect.any(Number),
  });
});

test('a UID synced on two chains, asked for without a chain, is an error listing both chains', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: onTwoChains } });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({ code: 'ambiguous_uid', message: expect.any(String), chains: [baseSepolia, sepolia] });
});

test('chain selects each record of a UID synced on two chains', async () => {
  for (const chain of [baseSepolia, sepolia]) {
    const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${onTwoChains}?chain=${chain}` });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ uid: onTwoChains, chain_id: chain });
  }
});

// Each was written for another schema, so its data does not decode against the indexable schema it is
// replayed as: each is an undecodable_data record, which is not what these cases are about.
test('an attestation with an expiration time is served with it, in Unix seconds', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: expiring } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ expiration_time: 1775340000, revocation_time: null });
});

test('a revoked attestation is served with its revocation time, in Unix seconds', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: revoked } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ expiration_time: null, revocation_time: 1681428276 });
});
