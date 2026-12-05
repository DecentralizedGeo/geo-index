import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { engineInfo } from '../../src/engine.ts';
import { engineBinary, markedAttestations, setApartAttestation, stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, type ServiceOptions, startService } from '../support/service.ts';

const sepolia = 11155111;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The first attestation on Sepolia's recorded ProofMode page 1.
const firstOnPage1 = '0xf7ea88c44519ae9f9b1a458104de8bf6a639f4c2cba46accddeba4bbadb38a01';

type Record = { [property: string]: unknown; ingested_at: number; updated_at: number };

/**
 * Waits until the second after the given Unix second, so that a time the
 * index sets from now on can be told apart from it.
 */
const secondAfter = (time: number) => setTimeout(Math.max(0, (time + 1) * 1000 - Date.now()));

describe('a reprocess under an engine that changes some results', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const before = new Map<string, Record>();
  beforeAll(async () => {
    easScan = await startFakeEasScan(
      { [sepolia]: recorded('sepolia-schema-page.json'), [baseSepolia]: recorded('base-sepolia-schema-page.json') },
      { [sepolia]: ['sepolia-proofmode-page-1'], [baseSepolia]: ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'] },
    );
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    // Stored first under the error-entry stub, so that the marked attestations are engine_error records.
    service = await startService({ ...options, enginePath: stubEngines.errorEntry });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    for (const uid of [firstOnPage1, markedAttestations.onchain.uid, markedAttestations.offchain.uid]) {
      before.set(uid, (await record(uid)).body as Record);
    }
    await secondAfter(Math.max(...[...before.values()].map((stored) => stored.updated_at)));
    // Then reprocessed under an engine whose rule set is new and which faults on nothing.
    await service.restart({ ...options, enginePath: stubEngines.otherRulesVersion });
    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('stores the new result of a record whose result changes, and moves its updated_at', async () => {
    const { rulesVersion } = await engineInfo(stubEngines.otherRulesVersion);
    const stored = before.get(markedAttestations.onchain.uid)!;

    const after = (await record(markedAttestations.onchain.uid)).body as Record;

    expect(stored).toMatchObject({ location_type: null, event_time: null, extras: {}, issues: [{ code: 'engine_error' }] });
    expect(after).toMatchObject({
      location_type: 'geojson',
      event_time: expect.any(Number),
      extras: expect.objectContaining({ event_timestamp: expect.any(String) }),
      location_valid: true,
      geometry: { type: 'Point' },
      data_hex: stored.data_hex,
      ingested_at: stored.ingested_at,
      rules_version: rulesVersion,
    });
    expect(after.issues).not.toContainEqual(expect.objectContaining({ code: 'engine_error' }));
    expect(after.updated_at).toBeGreaterThan(stored.updated_at);
  });

  test('stores an offchain record whose result changes with the ABI data from its signed package, and the package as received', async () => {
    const stored = before.get(markedAttestations.offchain.uid)!;
    const signedPackage = stored.signed_package as string;

    const after = (await record(markedAttestations.offchain.uid)).body as Record;

    expect(stored).toMatchObject({ data_hex: null, issues: [{ code: 'engine_error' }] });
    expect(after).toMatchObject({
      data_hex: JSON.parse(signedPackage).sig.message.data,
      signed_package: signedPackage,
      signature_status: 'not_verified',
    });
    expect(after.issues).not.toContainEqual(expect.objectContaining({ code: 'engine_error' }));
    expect(after.updated_at).toBeGreaterThan(stored.updated_at);
  });

  test('leaves updated_at alone on a record whose result does not change, and stores the new rule-set version', async () => {
    const { rulesVersion } = await engineInfo(stubEngines.otherRulesVersion);
    const stored = before.get(firstOnPage1)!;

    const after = (await record(firstOnPage1)).body as Record;

    expect(stored.ingested_at).toBe(stored.updated_at);
    expect(after).toEqual({ ...stored, rules_version: rulesVersion });
  });
});

// The second attestation on Sepolia's schema 0x5894dbce…, which sync stores unfetchable when the fake cuts off its data.
const unfetchable = '0x12dd2db111b09c4c98eadb5d55b5981b5e74275144e0d4fc60d0bb42ae6a00c7';
// The recorded pages on that schema sync asks for when it does (sync-oversized.test.ts).
const unfetchablePages = [
  'sepolia-0x5894dbce-page-1',
  'sepolia-0x5894dbce-page-1-take-15',
  'sepolia-0x5894dbce-page-1-take-7',
  'sepolia-0x5894dbce-page-1-take-3',
  'sepolia-0x5894dbce-page-1-take-1',
  'sepolia-0x5894dbce-after-first',
  'sepolia-0x5894dbce-after-first-take-15',
  'sepolia-0x5894dbce-after-first-take-7',
  'sepolia-0x5894dbce-after-first-take-3',
  'sepolia-0x5894dbce-after-first-take-1',
  'sepolia-0x5894dbce-after-first-take-1-without-data',
  'sepolia-0x5894dbce-after-second',
];

describe('a reprocess of an unfetchable_data record whose data still cannot be fetched', () => {
  // The last attestation on the schema, whose UID sorts after the unfetchable one's: it is reprocessed after it.
  const later = JSON.parse(recorded('sepolia-0x5894dbce-page-1.json'))
    .data.attestations.map(({ id }: { id: string }) => id)
    .sort()
    .at(-1) as string;
  let easScan: FakeEasScan;
  let service: Service;
  const before = new Map<string, Record>();
  beforeAll(async () => {
    // The fake cuts off its data in every response that carries it, the fetch of it alone included.
    easScan = await startFakeEasScan(
      { [sepolia]: recorded('sepolia-schema-page.json') },
      { [sepolia]: [...unfetchablePages, 'sepolia-0x5894dbce-second-data'] },
    );
    easScan.cutOff(unfetchable);
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    service = await startService(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    for (const uid of [unfetchable, later]) before.set(uid, (await record(uid)).body as Record);
    await service.restart({ ...options, enginePath: stubEngines.otherRulesVersion });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('is left as stored, and the run goes on past it', async () => {
    const { rulesVersion } = await engineInfo(stubEngines.otherRulesVersion);
    await secondAfter(before.get(unfetchable)!.updated_at);

    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    expect(later > unfetchable).toBe(true);
    expect(before.get(unfetchable)).toMatchObject({ data_hex: null, issues: [{ code: 'unfetchable_data' }] });
    expect((await record(unfetchable)).body).toEqual(before.get(unfetchable));
    expect((await record(later)).body).toEqual({ ...before.get(later), rules_version: rulesVersion });
  });
});

describe('a reprocess of an unfetchable_data record whose fetch now succeeds', () => {
  const fakes: FakeEasScan[] = [];
  let service: Service;
  let before: Record;
  beforeAll(async () => {
    const cutting = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: unfetchablePages });
    cutting.cutOff(unfetchable);
    // EAS Scan answers whole once the attestation is no longer too large for it: a second fake, which cuts nothing off.
    const whole = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-0x5894dbce-second-data'] });
    fakes.push(cutting, whole);
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => cutting.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    before = (await record(unfetchable)).body as Record;
    await service.restart({ adminToken: 'the-admin-secret', easScanUrl: (chain) => whole.urlFor(chain.chain_id) });
  });
  afterAll(async () => {
    await service.close();
    for (const fake of fakes) await fake.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('is fetched again alone, processed, and stored as a normal record with its data', async () => {
    const { data } = JSON.parse(recorded('sepolia-0x5894dbce-second-data.json')).data.attestation;
    await secondAfter(before.updated_at);

    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    const after = (await record(unfetchable)).body as Record;
    expect(before).toMatchObject({ data_hex: null, issues: [{ code: 'unfetchable_data' }] });
    // Its base fields, decoded from the recorded data by hand.
    expect(after).toMatchObject({
      srs: 'EPSG:4326',
      location_type: 'scaledCoordinates',
      location: ['28377200', '81570700'],
      data_hex: data,
      signed_package: null,
      ingested_at: before.ingested_at,
    });
    expect(after.issues).not.toContainEqual(expect.objectContaining({ code: 'unfetchable_data' }));
    expect(after.updated_at).toBeGreaterThan(before.updated_at);
  });
});

describe('a reprocess of an offchain record whose signed domain names another chain', () => {
  // The eighth on Base Sepolia's recorded ProofMode page 2, offchain, whose signed package names Base Sepolia.
  const offchain = '0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362';
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    // As in offchain.test.ts, the fake replays Base Sepolia's ProofMode pages on Sepolia (fixtures README).
    easScan = await startFakeEasScan(
      { [sepolia]: recorded('sepolia-schema-page.json') },
      { [sepolia]: ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'] },
    );
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('keeps its chain_mismatch issue, and so its updated_at', async () => {
    const before = (await service.request('GET', '/v1/record/{uid}', { params: { uid: offchain } })).body as Record;
    await secondAfter(before.updated_at);

    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    expect(before.issues).toContainEqual(expect.objectContaining({ code: 'chain_mismatch', detail: String(baseSepolia) }));
    expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: offchain } })).body).toEqual(before);
  });
});

describe('a reprocess under an engine that faults on a good record', () => {
  let easScan: FakeEasScan;
  let service: Service;
  let before: Record;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-proofmode-page-1'] });
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    service = await startService(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    before = (await record(markedAttestations.onchain.uid)).body as Record;
    await service.restart({ ...options, enginePath: stubEngines.errorEntry });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('keeps the stored result, and does not store an engine_error one', async () => {
    await secondAfter(before.updated_at);

    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    expect(before).toMatchObject({ location_type: 'geojson', location_valid: true });
    expect(before.issues).not.toContainEqual(expect.objectContaining({ code: 'engine_error' }));
    expect((await record(markedAttestations.onchain.uid)).body).toEqual(before);
  });
});

describe('a reprocess whose result for one record Postgres refuses', () => {
  let easScan: FakeEasScan;
  let service: Service;
  let before: Record;
  const logs: string[] = [];
  // The first and third attestations on Base Sepolia's recorded ProofMode page 1, around the set-apart one.
  const others = ['0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1', '0xf566a32ae62d4ff7a8c63624e8c27102bdf248b75964f6f0c4b9cc50214477f1'];
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [baseSepolia]: recorded('base-sepolia-schema-page.json') }, { [baseSepolia]: [setApartAttestation.page] });
    const options: ServiceOptions = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    // Stored first under another rule set, so that a record the reprocess stores shows the compiled engine's.
    service = await startService({ ...options, enginePath: stubEngines.otherRulesVersion });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    before = (await record(setApartAttestation.uid)).body as Record;
    // Then reprocessed under an engine whose geometry for the set-apart attestation Postgres refuses.
    await service.restart({ ...options, enginePath: stubEngines.refusedGeometry, logs });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });
  const record = (uid: string) => service.request('GET', '/v1/record/{uid}', { params: { uid } });

  test('keeps that record as stored, and stores the rest of its batch', async () => {
    const { rulesVersion } = await engineInfo(engineBinary);

    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    expect(before).toMatchObject({ location_valid: true, rules_version: `${rulesVersion}-next` });
    expect((await record(setApartAttestation.uid)).body).toEqual(before);
    for (const uid of others) expect((await record(uid)).body).toMatchObject({ location_valid: true, rules_version: rulesVersion });
  });

  test('logs the record it could not store, by chain and uid', () => {
    const entries = logs.map((line) => JSON.parse(line) as { chain_id?: string; uid?: string; msg: string });

    expect(entries.filter((entry) => entry.uid !== undefined)).toEqual([
      expect.objectContaining({ chain_id: String(baseSepolia), uid: setApartAttestation.uid, msg: expect.stringMatching(/could not store/) }),
    ]);
  });
});

describe('a reprocess under an engine that does not answer info', () => {
  let easScan: FakeEasScan;
  let service: Service;
  let options: ServiceOptions;
  let before: Record;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: ['sepolia-proofmode-page-1'] });
    options = { adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) };
    service = await startService(options);
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
    before = (await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).body as Record;
    await service.restart({ ...options, enginePath: stubEngines.failingInfo });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('starts no run: no record changes, and each chain shows the error', async () => {
    expect((await service.request('POST', '/admin/reprocess', { headers: bearer })).status).toBe(204);

    const { chains } = (await service.request('GET', '/v1/chain/list')).body as {
      chains: { chain_id: number; synced: boolean; last_sync_error: string | null }[];
    };
    for (const chain of chains.filter((listed) => listed.synced)) {
      expect(chain.last_sync_error, String(chain.chain_id)).toEqual(expect.stringContaining('info'));
    }
    // The record route asks the engine for `info` too, so it is read with the compiled engine.
    await service.restart(options);
    expect((await service.request('GET', '/v1/record/{uid}', { params: { uid: firstOnPage1 } })).body).toEqual(before);
  });
});
