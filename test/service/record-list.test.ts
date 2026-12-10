import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, type ServiceOptions, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// Revoked by the built revocation page the fake reports for Base Sepolia (fixtures README, "Built revocations").
const revoked = '0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd';
// The first attestation on Sepolia's schema 0x5894dbce…, whose location is a uint40[]: it has no geometry.
const geometryLess = '0xd13c90ad41311bc34fbb77fa4395aaae19451850fa3d1b66e6e60e4586fbd8b3';

interface Feature {
  type: 'Feature';
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
}
interface FeatureCollection {
  type: 'FeatureCollection';
  features: Feature[];
  links: { rel: string; type: string; href: string }[];
}

let easScan: FakeEasScan;
let service: Service;
const options = (): ServiceOptions => ({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      [baseSepolia]: [
        'base-sepolia-proofmode-page-1',
        'base-sepolia-proofmode-page-2',
        'base-sepolia-0x3902cc7b-page-1',
        'base-sepolia-0x7e142d0c-page-1',
        'base-sepolia-legacy-page-1',
        'base-sepolia-legacy-page-2',
        { request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' },
      ],
      // Base Sepolia's legacy page 1 replayed as Sepolia's, byte for byte: each of its records is then on
      // two chains with the same time and UID (fixtures README, "Arranged from recordings").
      [sepolia]: ['base-sepolia-legacy-page-1', 'sepolia-0x5894dbce-page-1'],
    },
  );
  service = await startService(options());
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

/** Lists records with the given query string, expecting a 200. */
async function list(query = ''): Promise<FeatureCollection> {
  const response = await service.request('GET', '/v1/record/list', { url: `/v1/record/list${query && `?${query}`}` });
  expect(response.status).toBe(200);
  return response.body as FeatureCollection;
}

test('a query with no filters returns mappable, non-revoked records from every chain, newest first', async () => {
  const { features } = await list('limit=1000');

  // On Base Sepolia, 40 ProofMode records with a geometry less the revoked one, the 2 points and 2 polygons
  // of 0x3902cc7b…, 1 of 0x7e142d0c… and 39 legacy; on Sepolia, the 30 legacy records of the replayed page.
  expect(features).toHaveLength(113);
  expect(new Set(features.map((feature) => feature.properties.chain_id))).toEqual(new Set([baseSepolia, sepolia]));
  expect(features.every((feature) => feature.geometry !== null && feature.properties.revocation_time === null)).toBe(true);
  expect(features.map((feature) => feature.properties.uid)).not.toContain(revoked);
  expect(features.map((feature) => feature.properties.uid)).not.toContain(geometryLess);
  // The newest three, by their recorded times.
  expect(features.slice(0, 3).map((feature) => [feature.id, feature.properties.time])).toEqual([
    [`${baseSepolia}:0x91b0925813b81dcf6cc4c04de971dcb2d1ca3aa61dd0c5d4b736b0fbfc39b1ec`, 1795115652],
    [`${baseSepolia}:0x523d2822c818d763d45ae640ae497a2db53eb762df22e645ccff5755a74a09db`, 1795105330],
    [`${baseSepolia}:0x39203f1060730c5e7be9361481583003cf7d1f2e7e39fbcd46d7938eeceed691`, 1795104760],
  ]);
  const times = features.map((feature) => feature.properties.time as number);
  expect(times).toEqual(times.toSorted((a, b) => b - a));
});

test('limit caps the page at the newest records, and a page holds 100 when it is not given', async () => {
  const all = await list('limit=1000');

  expect((await list('limit=3')).features).toEqual(all.features.slice(0, 3));
  expect((await list()).features).toEqual(all.features.slice(0, 100));
  // A page that ends with the last record has no next link.
  expect((await list('limit=113')).links.map((link) => link.rel)).toEqual(['self']);
});

test('next links walk a result larger than limit without skipping or repeating a record, across equal times', async () => {
  const all = (await list('limit=1000')).features;
  const pages: Feature[][] = [];
  let page = await list('limit=7');
  for (;;) {
    pages.push(page.features);
    const next = page.links.find((link) => link.rel === 'next');
    if (!next) break;
    const response = await service.request('GET', '/v1/record/list', { url: next.href });
    expect(response.status).toBe(200);
    page = response.body as FeatureCollection;
  }

  expect(pages.flat()).toEqual(all);
  // Each next link keeps the query's limit.
  expect(pages.map((features) => features.length)).toEqual([...Array(16).fill(7), 1]);
  // A page ends between two records of the same time, and of the same UID on two chains.
  expect(pages.some((features, index) => features.at(-1)?.properties.time === pages[index + 1]?.[0].properties.time)).toBe(true);
});

test('a page links to itself and to the next page by absolute URLs with their media type, as the OGC items route does', async () => {
  const sent = '/v1/record/list?chain=84532&limit=7';
  const page = (await service.request('GET', '/v1/record/list', { url: sent })).body as FeatureCollection;

  const self = page.links.find((link) => link.rel === 'self');
  expect(self?.type).toBe('application/json');
  expect(self?.href).toMatch(/^http:\/\/[^/]+\/v1\/record\/list\?/);
  expect(new URL(self?.href ?? '').pathname + new URL(self?.href ?? '').search).toBe(sent);

  const next = page.links.find((link) => link.rel === 'next');
  expect(next?.type).toBe('application/json');
  expect(next?.href).toMatch(/^http:\/\/[^/]+\/v1\/record\/list\?/);
  // Followed as given, it is the next page.
  const following = (await service.request('GET', '/v1/record/list', { url: next?.href })).body as FeatureCollection;
  const all = await list('chain=84532&limit=14');
  expect([...page.features, ...following.features]).toEqual(all.features);
});

test('behind a TLS proxy the service is told to trust, the list\'s links take the scheme the proxy forwards', async () => {
  await service.restart({ ...options(), trustProxy: 'uniquelocal' });
  try {
    const response = await service.request('GET', '/v1/record/list', {
      url: '/v1/record/list?limit=3',
      headers: { 'x-forwarded-proto': 'https' },
      remoteAddress: '10.0.1.5',
    });

    const links = (response.body as FeatureCollection).links;
    expect(links.map((link) => link.rel)).toEqual(['self', 'next']);
    expect(links.every((link) => link.href.startsWith('https://'))).toBe(true);
  } finally {
    await service.restart(options());
  }
});

test('a cursor that no next link gave is refused with the error body', async () => {
  const response = await service.request('GET', '/v1/record/list', { url: '/v1/record/list?cursor=not-a-cursor' });

  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
});

/** The `{chainId}:{uid}` ids of a listing. */
const ids = (collection: FeatureCollection) => collection.features.map((feature) => feature.id);

test('chain keeps the records on that chain', async () => {
  const { features } = await list(`chain=${sepolia}&limit=1000`);

  // The 30 legacy records of the page replayed on Sepolia.
  expect(features).toHaveLength(30);
  expect(features.every((feature) => feature.properties.chain_id === sepolia)).toBe(true);
});

test('testnet keeps the records on test networks, or those on main networks', async () => {
  // Both chains are test networks.
  expect((await list('testnet=true&limit=1000')).features).toHaveLength(113);
  expect((await list('testnet=false&limit=1000')).features).toEqual([]);
});

test('schema keeps the records of that schema, its UID in any letter case', async () => {
  const collection = await list('schema=0x3902CC7B8E415EB1ED9AC496431C31C88023CDBDE0821CBB81195A8BCF74FFFD');

  // Its two polygon and two point locations, newest first.
  expect(ids(collection)).toEqual([
    `${baseSepolia}:0x4f86cffc4b01c07c9b60c98975facd60936342a5c58e60d1f702f84fcfa9759c`,
    `${baseSepolia}:0x4d534f514cb661a03a60febbbd5ea824fab751dd0892df1b1403d2cb712b837d`,
    `${baseSepolia}:0x0d3370a4a473dc3f872188f278df7dd1e56ee251c202d28722e01b986ec48be5`,
    `${baseSepolia}:0x6501e02b9f0c1f146f2f31a20c0d2a97c79cb15007dbdcee8e8679c403f0d9a3`,
  ]);
});

// An attester as EAS Scan returns it, checksummed.
const checksummedAttester = '0x3074C8732366cE5DB80986aBA8FB69897872DdB9';

test('attester keeps that attester\'s records, a checksummed and a lower-cased address alike', async () => {
  const checksummed = await list(`attester=${checksummedAttester}`);
  const lowerCased = await list(`attester=${checksummedAttester.toLowerCase()}`);

  // Its offchain ProofMode record and its 0.2.0 record.
  expect(ids(checksummed)).toEqual([
    `${baseSepolia}:0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362`,
    `${baseSepolia}:0x9fbc0e8f0949491fe4c814060f5476328b318f50df85eb36a6dd5bd47c770e96`,
  ]);
  expect(ids(lowerCased)).toEqual(ids(checksummed));
});

test('recipient keeps the records attested to that recipient, a checksummed address in any letter case', async () => {
  // As EAS Scan returns it: the recipient of every legacy record, and the attester of most.
  const legacyRecipient = '0x2cC5dF15a2418D0Daebcc89f88b4384624db9a28';
  const { features } = await list(`recipient=${legacyRecipient}&limit=1000`);

  // 39 legacy records with a geometry on Base Sepolia, and the 30 replayed on Sepolia.
  expect(features).toHaveLength(69);
  expect(features.every((feature) => feature.properties.recipient === legacyRecipient.toLowerCase())).toBe(true);
  // The 39 ProofMode records and the 0.2.0 record are attested to no one: the zero address, never an attester.
  const toNoOne = (await list('recipient=0x0000000000000000000000000000000000000000&limit=1000')).features;
  expect(toNoOne).toHaveLength(40);
  expect(toNoOne.every((feature) => feature.properties.recipient === '0x0000000000000000000000000000000000000000')).toBe(true);
});

// The one offchain record with a geometry: Base Sepolia's ProofMode `0x212ce11f…`, carrying its signed package.
const offchain = `${baseSepolia}:0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362`;

test('type keeps the onchain or the offchain records', async () => {
  expect(ids(await list('type=offchain'))).toEqual([offchain]);
  const onchain = await list('type=onchain&limit=1000');
  expect(onchain.features).toHaveLength(112);
  expect(ids(onchain)).not.toContain(offchain);
});

test('source keeps the records from one source: every record in v1 is from EAS Scan', async () => {
  expect((await list('source=eas_scan&limit=1000')).features).toHaveLength(113);
  expect((await list('source=geo_index')).features).toEqual([]);
});

test('signature_status keeps the offchain records whose signature has that status', async () => {
  expect(ids(await list('signature_status=not_verified'))).toEqual([offchain]);
  expect((await list('signature_status=verified')).features).toEqual([]);
});

test('location_type keeps the records of that location type, as attested', async () => {
  expect(ids(await list('location_type=point'))).toEqual([
    `${baseSepolia}:0x4d534f514cb661a03a60febbbd5ea824fab751dd0892df1b1403d2cb712b837d`,
    `${baseSepolia}:0x6501e02b9f0c1f146f2f31a20c0d2a97c79cb15007dbdcee8e8679c403f0d9a3`,
  ]);
});

test('lp_version matches the version exactly as attested: 0.2 is not 0.2.0', async () => {
  expect(ids(await list('lp_version=0.2'))).toEqual([
    `${baseSepolia}:0x4f86cffc4b01c07c9b60c98975facd60936342a5c58e60d1f702f84fcfa9759c`,
    `${baseSepolia}:0x4d534f514cb661a03a60febbbd5ea824fab751dd0892df1b1403d2cb712b837d`,
    `${baseSepolia}:0x0d3370a4a473dc3f872188f278df7dd1e56ee251c202d28722e01b986ec48be5`,
    `${baseSepolia}:0x6501e02b9f0c1f146f2f31a20c0d2a97c79cb15007dbdcee8e8679c403f0d9a3`,
  ]);
  expect(ids(await list('lp_version=0.2.0'))).toEqual([`${baseSepolia}:0x9fbc0e8f0949491fe4c814060f5476328b318f50df85eb36a6dd5bd47c770e96`]);
});

test('a list record carries the attestation, its base fields as attested, its flags and its issue codes: offchain', async () => {
  const { features } = await list('type=offchain');

  expect(features).toEqual([
    {
      type: 'Feature',
      id: offchain,
      geometry: { type: 'Point', coordinates: [-122.084, 37.421998333333335] },
      properties: {
        uid: '0x212ce11fee13f3c504d6bf625839bc567d1b641d16d5940406999c2178564362',
        chain_id: baseSepolia,
        testnet: true,
        schema_uid: '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81',
        type: 'offchain',
        source: 'eas_scan',
        attester: '0x3074c8732366ce5db80986aba8fb69897872ddb9',
        recipient: '0x0000000000000000000000000000000000000000',
        time: 1794953227,
        expiration_time: null,
        revocation_time: null,
        ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
        revocable: true,
        tx_hash: null,
        lp_version: '1.0.0',
        srs: 'urn:ogc:def:crs:EPSG::4326',
        location_type: 'geojson',
        location: '{"type":"Point","coordinates":[-122.084,37.421998333333335]}',
        event_time: 1794952795,
        extras: {
          event_timestamp: '1794952795591',
          memo: 'org.witness.proofmode.ProofModeApp v3.5.1-BETA-1-debug autogenerated=true',
          media_data: '["bafybeigdxwvilvgwhz4nzt6v66a5sejhs66r2bec7mdrp2hfn4astttwju"]',
          media_type: '["jpg"]',
          recipe_type: '["ProofMode"]',
          recipe_payload: '["bafybeicjmf7zlue7bnjswxxr6rrcylws6vjeggefhkbza4abde6zyu25b4"]',
        },
        signature_status: 'not_verified',
        location_valid: true,
        compliant: false,
        issues: ['axis_order_differs_from_srs', 'unknown_lp_version', 'event_time_read_as_milliseconds'],
        ingested_at: expect.any(Number),
        updated_at: expect.any(Number),
      },
    },
  ]);
});

test('a list record carries the attestation, its base fields as attested, its flags and its issue codes: onchain', async () => {
  const { features } = await list('lp_version=0.2.0');

  expect(features).toEqual([
    {
      type: 'Feature',
      id: `${baseSepolia}:0x9fbc0e8f0949491fe4c814060f5476328b318f50df85eb36a6dd5bd47c770e96`,
      geometry: { type: 'Point', coordinates: [-122.4194, 37.7749] },
      properties: {
        uid: '0x9fbc0e8f0949491fe4c814060f5476328b318f50df85eb36a6dd5bd47c770e96',
        chain_id: baseSepolia,
        testnet: true,
        schema_uid: '0x7e142d0cf99968d3b5d87cb4ec232f4fcca52fd15b808a073bd588526529111c',
        type: 'onchain',
        source: 'eas_scan',
        attester: '0x3074c8732366ce5db80986aba8fb69897872ddb9',
        recipient: '0x0000000000000000000000000000000000000000',
        time: 1774387576,
        expiration_time: null,
        revocation_time: null,
        ref_uid: '0x0000000000000000000000000000000000000000000000000000000000000000',
        revocable: true,
        tx_hash: '0xfdf728b75112f4e4adb45ad720f214b567841f55d04d34f1f1bee4e60bd62bf2',
        lp_version: '0.2.0',
        srs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
        location_type: 'geojson-point',
        location: '{"type":"Point","coordinates":[-122.4194,37.7749]}',
        event_time: null,
        extras: { eventTimestamp: '0', memo: 'hello world!', mediaData: [], mediaType: [], recipeType: [], recipePayload: [] },
        signature_status: null,
        location_valid: true,
        compliant: true,
        issues: [],
        ingested_at: expect.any(Number),
        updated_at: expect.any(Number),
      },
    },
  ]);
});

// The MCP's queries: the latest N records of one attester, and of one chain, across every schema.
test('consumer: the MCP\'s latest N by attester', async () => {
  const collection = await list('attester=0x2cC5dF15a2418D0Daebcc89f88b4384624db9a28&limit=3');

  // The newest three of its legacy records, all on Base Sepolia's page 2.
  expect(ids(collection)).toEqual([
    `${baseSepolia}:0xec855eea5cfc7b31d8e79f86ac54df0ed9c97bb97f68717676bc4ce6f88216b6`,
    `${baseSepolia}:0x83420c46a6b3590dda39c2a69353339d605aa6f26602517bf3a56995f0353243`,
    `${baseSepolia}:0x05e5b9f914ee4adb636919d612d09f6ddc00c93b0c534400f5788d8e2b1a622f`,
  ]);
  expect(collection.links.map((link) => link.rel)).toEqual(['self', 'next']);
});

test('consumer: the MCP\'s latest N by chain', async () => {
  const collection = await list(`chain=${sepolia}&limit=3`);

  // The newest three of the legacy page replayed on Sepolia.
  expect(ids(collection)).toEqual([
    `${sepolia}:0x62224133221c301e734f2c07e3041bd8902fef3f32cea391689faf6b88d4f1fc`,
    `${sepolia}:0x01bedd3055bcc4f9b9546ddaf266947a7d7099349305c2754fee00e39d5ed8e0`,
    `${sepolia}:0x82832641d9119ba40013cc0d80471df36ff02c7fdddb2f6161eede70858ed372`,
  ]);
});
