import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };

interface Feature {
  type: 'Feature';
  id: string;
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, unknown>;
}
interface FeatureCollection {
  type: 'FeatureCollection';
  features: Feature[];
  links: { rel: string; href: string }[];
}

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      [baseSepolia]: [
        // ProofMode points in California and Massachusetts, their event times in milliseconds.
        'base-sepolia-proofmode-page-1',
        'base-sepolia-proofmode-page-2',
        // 0.2: two points and two polygons in San Francisco.
        'base-sepolia-0x3902cc7b-page-1',
        // 0.2.0: one compliant point in San Francisco.
        'base-sepolia-0x7e142d0c-page-1',
        // Legacy points and polygons in San Francisco and London; two attestations that do not decode.
        'base-sepolia-legacy-page-1',
        'base-sepolia-legacy-page-2',
        // BUILT (fixtures README, "Built revocations"): revokes the ProofMode point `0x7557cd0f…`.
        { request: 'base-sepolia-revocations', response: 'base-sepolia-revocations-one' },
      ],
      [sepolia]: [
        // 0.2: one point, address locations and text that is not GeoJSON, none of them with a geometry.
        'sepolia-0x3902cc7b-page-1',
        // Arranged (fixtures README): the one real `LineString` attestation, then polygons and records with no geometry.
        { request: 'base-sepolia-legacy-page-1', response: 'sepolia-legacy-after-0xd8282b9d' },
        // Legacy `uint40[]` locations: no geometry.
        'sepolia-0x5894dbce-page-1',
      ],
    },
  );
  service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
});
afterAll(async () => {
  await service.close();
  await easScan.close();
});

/** Lists records with the given query string, expecting a 200. */
async function list(query: string): Promise<FeatureCollection> {
  const response = await service.request('GET', '/v1/record/list', { url: `/v1/record/list?${query}&limit=1000` });
  expect(response.status).toBe(200);
  return response.body as FeatureCollection;
}

/** The `{chainId}:{uid}` ids of a listing, sorted. */
const ids = (collection: FeatureCollection) => collection.features.map((feature) => feature.id).toSorted();

/** Every position of a point, line or polygon, as [longitude, latitude]. */
function positions(geometry: Feature['geometry']): number[][] {
  const flatten = (value: unknown): number[][] =>
    typeof (value as unknown[])[0] === 'number' ? [value as number[]] : (value as unknown[]).flatMap(flatten);
  return geometry === null ? [] : flatten(geometry.coordinates);
}

test('bbox returns only the records inside the box', async () => {
  // Around London.
  const { features } = await list('bbox=-0.25,51.3,0,51.7');

  // The legacy points and polygons Base Sepolia's legacy pages place in London.
  expect(features).toHaveLength(22);
  for (const feature of features) {
    for (const [longitude, latitude] of positions(feature.geometry)) {
      expect(longitude).toBeGreaterThanOrEqual(-0.25);
      expect(longitude).toBeLessThanOrEqual(0);
      expect(latitude).toBeGreaterThanOrEqual(51.3);
      expect(latitude).toBeLessThanOrEqual(51.7);
    }
  }
});

// The one real line: from (-73.845978, 40.970437) to (-74.790802, 40.845892), in New York State.
const line = `${sepolia}:0xb423c84bcf1b6d88cbaa31d7e564e1d83a116cdd86a1aa7438110caef7993061`;

test('bbox keeps a record whose geometry crosses the box\'s edge', async () => {
  // Holds the line's eastern end only.
  expect(ids(await list('bbox=-74,40.5,-73.5,41.5'))).toEqual([line]);
});

test('a bbox whose west edge is east of its east edge crosses the antimeridian', async () => {
  // From 100° W eastward round the globe to 130° W: everywhere but the band that holds California and Denver.
  const { features } = await list('bbox=-100,-90,-130,90');

  // London, Massachusetts and New York: of the 99 records with a geometry, all but the 69 in that band.
  expect(features).toHaveLength(30);
  expect(ids({ features } as FeatureCollection)).toContain(line);
  for (const feature of features) {
    for (const [longitude] of positions(feature.geometry)) expect(longitude < -130 || longitude > -100).toBe(true);
  }
  // From the prime meridian eastward round the globe to 73° W: all but London's 22 and Massachusetts' 5,
  // each of which lies between 73° W and the prime meridian.
  const americas = await list('bbox=0,-90,-73,90');
  expect(americas.features).toHaveLength(72);
  for (const feature of americas.features) {
    for (const [longitude] of positions(feature.geometry)) expect(longitude <= -73 || longitude >= 0).toBe(true);
  }
});

test('a bbox whose west and east edges are equal is a line of longitude, not the whole globe', async () => {
  // 0.1° W through London: the 10 legacy polygons that cross it, and none of London's points.
  const { features } = await list('bbox=-0.1,51,-0.1,52');

  expect(features).toHaveLength(10);
  expect(features.every((feature) => feature.geometry?.type === 'Polygon')).toBe(true);
});

/** Lists records with the given query string, expecting a 400 with the error body. */
async function refused(query: string): Promise<void> {
  const response = await service.request('GET', '/v1/record/list', { url: `/v1/record/list?${query}` });
  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ code: 'bad_request' });
}

test('a bbox that is not four numbers is refused', async () => {
  await refused('bbox=-0.25,51.3,0');
  await refused('bbox=west,51.3,0,51.7');
});

// The 0.2.0 point, attested at 1774387576.
const compliant020 = `${baseSepolia}:0x9fbc0e8f0949491fe4c814060f5476328b318f50df85eb36a6dd5bd47c770e96`;

test('datetime as an RFC 3339 instant keeps the records attested at that instant', async () => {
  expect(ids(await list('datetime=2026-03-24T21:26:16Z'))).toEqual([compliant020]);
});

// The four records of Base Sepolia's 0.2 schema `0x3902cc7b…`, attested from 1769812798 to 1769812836.
const baseSepolia3902 = [
  `${baseSepolia}:0x0d3370a4a473dc3f872188f278df7dd1e56ee251c202d28722e01b986ec48be5`,
  `${baseSepolia}:0x4d534f514cb661a03a60febbbd5ea824fab751dd0892df1b1403d2cb712b837d`,
  `${baseSepolia}:0x4f86cffc4b01c07c9b60c98975facd60936342a5c58e60d1f702f84fcfa9759c`,
  `${baseSepolia}:0x6501e02b9f0c1f146f2f31a20c0d2a97c79cb15007dbdcee8e8679c403f0d9a3`,
];

test('datetime as an RFC 3339 range keeps the records attested within it, both ends included', async () => {
  // 1769812798 to 1769812836, the end written an hour ahead of UTC.
  expect(ids(await list('datetime=2026-01-30T22:39:58Z/2026-01-30T23:40:36%2B01:00'))).toEqual(baseSepolia3902);
});

test('datetime as a range open at one end, written `..`, keeps every record attested after or before it', async () => {
  // From 1795104760: the three newest ProofMode records.
  expect(ids(await list('datetime=2026-11-19T16:12:40Z/..'))).toEqual([
    `${baseSepolia}:0x39203f1060730c5e7be9361481583003cf7d1f2e7e39fbcd46d7938eeceed691`,
    `${baseSepolia}:0x523d2822c818d763d45ae640ae497a2db53eb762df22e645ccff5755a74a09db`,
    `${baseSepolia}:0x91b0925813b81dcf6cc4c04de971dcb2d1ca3aa61dd0c5d4b736b0fbfc39b1ec`,
  ]);
  // Up to 1760763972: the line is the oldest record with a geometry.
  expect(ids(await list('datetime=../2025-10-18T05:06:12Z'))).toEqual([line]);
});

test('a range open at one end may leave that end empty, as Part 1 Core allows, and keeps what the `..` form keeps', async () => {
  for (const name of ['datetime', 'event_time']) {
    expect(ids(await list(`${name}=2026-10-15T12:31:16Z/`)), name).toEqual(ids(await list(`${name}=2026-10-15T12:31:16Z/..`)));
    expect(ids(await list(`${name}=/2026-10-16T04:30:30Z`)), name).toEqual(ids(await list(`${name}=../2026-10-16T04:30:30Z`)));
    expect((await list(`${name}=/2026-10-16T04:30:30Z`)).features.length, name).toBeGreaterThan(0);
  }
});

test('a time filter open at both ends, or empty, is refused', async () => {
  for (const name of ['datetime', 'event_time']) {
    await refused(`${name}=`);
    await refused(`${name}=/`);
    await refused(`${name}=../..`);
    await refused(`${name}=../`);
    await refused(`${name}=/..`);
    await refused(`${name}=2024-05-01`);
    await refused(`${name}=2024-05-01/`);
  }
});

test('a datetime that is not an RFC 3339 instant or range is refused', async () => {
  await refused('datetime=yesterday');
  await refused('datetime=2026-01-30');
  // Month 13.
  await refused('datetime=2026-13-30T22:39:58Z');
  await refused('datetime=2026-01-30T22:39:58Z/..%2F..');
  // An instant with no offset from UTC.
  await refused('datetime=2026-01-30T22:39:58');
  // A good start beside a bad end.
  await refused('datetime=2026-01-30T22:39:58Z/tomorrow');
});

// ProofMode records whose event came well before their attestation: `0xb36b5213…`'s at 1792067476, attested
// at 1792182870, and `0x5159fd20…`'s at 1792125030, attested at 1792125058.
const lateAttested = `${baseSepolia}:0xb36b521323939c8b9b713a3795b0c857856fd5d727963ca51cbf20ada1333fe9`;
const soonAttested = `${baseSepolia}:0x5159fd2069e38ccd90030130bd63d31fb7b2899444fb099ed4b4fa637c73cbb1`;

test('event_time takes the datetime syntax and keeps the records whose event time is within it', async () => {
  expect(ids(await list('event_time=2026-10-15T12:31:16Z'))).toEqual([lateAttested]);
  expect(ids(await list('event_time=2026-10-15T12:31:16Z/2026-10-16T04:30:30Z'))).toEqual([soonAttested, lateAttested].toSorted());
  // Neither was attested within that range.
  expect(ids(await list('datetime=2026-10-15T12:31:16Z/2026-10-16T04:30:30Z'))).toEqual([]);
});

test('geometry_type separates the points, the line and the polygons', async () => {
  const points = await list('geometry_type=point');
  const lines = await list('geometry_type=line');
  const polygons = await list('geometry_type=polygon');

  // Of the 99 records with a geometry: 72 points, 1 line and 26 polygons.
  expect(points.features).toHaveLength(72);
  expect(points.features.every((feature) => feature.geometry?.type === 'Point')).toBe(true);
  expect(ids(lines)).toEqual([line]);
  expect(polygons.features).toHaveLength(26);
  expect(polygons.features.every((feature) => feature.geometry?.type === 'Polygon')).toBe(true);
});

// The first attestation on Sepolia's schema 0x5894dbce…, whose location is a uint40[]: it has no geometry.
const geometryLess = `${sepolia}:0xd13c90ad41311bc34fbb77fa4395aaae19451850fa3d1b66e6e60e4586fbd8b3`;

test('has_geometry=false or any surfaces the records the geometry default hides', async () => {
  const without = await list('has_geometry=false');
  const any = await list('has_geometry=any');

  // 65 of the 164 records that are not revoked have no geometry.
  expect(without.features).toHaveLength(65);
  expect(without.features.every((feature) => feature.geometry === null)).toBe(true);
  expect(ids(without)).toContain(geometryLess);
  expect(any.features).toHaveLength(164);
  expect(ids(any)).toEqual([...ids(without), ...ids(await list('has_geometry=true'))].toSorted());
});

// Revoked by the built revocation page (fixtures README, "Built revocations"): a ProofMode point.
const revoked = `${baseSepolia}:0x7557cd0f942fe08be6d90c6b68372d98b28e2e64a0dfd925e5e8c1de90a5c0fd`;

test('revoked=true or any surfaces the records the revocation default hides', async () => {
  expect(ids(await list('revoked=true'))).toEqual([revoked]);
  const any = await list('revoked=any');
  expect(any.features).toHaveLength(100);
  expect(ids(any)).toEqual([...ids(await list('revoked=false')), revoked].toSorted());
  // Both defaults lifted: every record.
  expect((await list('revoked=any&has_geometry=any')).features).toHaveLength(165);
});

test('has_geometry and revoked take true, false or any, and refuse anything else', async () => {
  await refused('has_geometry=maybe');
  await refused('revoked=maybe');
});

test('compliant keeps the compliant or the non-compliant records, and with lp_version those under that version', async () => {
  // The four 0.2 records and the 0.2.0 one.
  expect(ids(await list('compliant=true'))).toEqual([...baseSepolia3902, compliant020].toSorted());
  const nonCompliant = await list('compliant=false');
  expect(nonCompliant.features).toHaveLength(94);
  expect(nonCompliant.features.every((feature) => feature.properties.compliant === false)).toBe(true);
  expect(ids(await list('compliant=true&lp_version=0.2.0'))).toEqual([compliant020]);
});

// The two attestations on Base Sepolia's legacy page 2 whose data was written for another schema.
const undecodable = [
  `${baseSepolia}:0xc0dbe93e3e80528c807a280ede2762e3b58fad0bf715b2337e0cedf11b0df6d6`,
  `${baseSepolia}:0xcac16c56f5d64bd3e18304b876aeed5421cb557bcbcb2d6388360eceac6f5b3b`,
];

test('issue keeps the records carrying that issue code, those with no geometry included', async () => {
  const collection = await list('issue=undecodable_data');

  expect(ids(collection)).toEqual(undecodable);
  expect(collection.features.every((feature) => feature.geometry === null)).toBe(true);
});

test('has_geometry, when given beside issue, still applies', async () => {
  // 93 records lack a base field; 54 of them have a geometry.
  expect((await list('issue=missing_base_field')).features).toHaveLength(93);
  const mappable = await list('issue=missing_base_field&has_geometry=true');
  expect(mappable.features).toHaveLength(54);
  expect(mappable.features.every((feature) => feature.geometry !== null)).toBe(true);
});

test('location_valid=false keeps the records that are not location-valid, though none has a geometry', async () => {
  const collection = await list('location_valid=false');

  // Text that is not GeoJSON on Sepolia's 0.2 schema, the uint40[] locations, and the two undecodable records. Its
  // address locations and `coordinate-decimal+lat-lon` text pairs are location-valid with no geometry (#18).
  expect(collection.features).toHaveLength(32);
  expect(collection.features.every((feature) => feature.properties.location_valid === false && feature.geometry === null)).toBe(true);
  expect(ids(collection)).toEqual(expect.arrayContaining([geometryLess, ...undecodable]));
  // location_valid=true lifts the geometry default too: 33 of its 132 records have no geometry, 30 of them the
  // address locations and the text pairs under EPSG:3857 over degrees.
  const valid = await list('location_valid=true');
  expect(valid.features).toHaveLength(132);
  expect(valid.features.filter((feature) => feature.geometry === null)).toHaveLength(33);
});

test('extras.<name>=<value> keeps the records whose extra field of that name has that value', async () => {
  // The 0.2.0 point's memo; a record with no geometry has the memo `Hello World!`, which is another value.
  expect(ids(await list('extras.memo=hello%20world!&has_geometry=any'))).toEqual([compliant020]);
  // 12 legacy points in London.
  const london = await list('extras.memo=London%20point%20-%20onchain%20attestation%20demo');
  expect(london.features).toHaveLength(12);
  expect(london.features.every((feature) => (feature.properties.extras as Record<string, unknown>).memo === 'London point - onchain attestation demo')).toBe(true);
});

test('extras.<name> matches scalar values only, and takes one value', async () => {
  // 94 records hold `mediaData` as an empty array, which no value matches.
  expect((await list('extras.mediaData=%5B%5D&has_geometry=any')).features).toEqual([]);
  await refused('extras.memo=hello%20world!&extras.memo=Service%20area');
});
