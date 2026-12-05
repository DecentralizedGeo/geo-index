import { afterAll, beforeAll, expect, test } from 'vitest';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Service, startService } from '../support/service.ts';

const baseSepolia = 84532;
const sepolia = 11155111;
const bearer = { authorization: 'Bearer the-admin-secret' };
// The first attestation on Sepolia's schema 0x509c17cf…, whose event timestamp is in milliseconds.
const inMilliseconds = '0x5a6d970ec1fedc3af5171d0b8d538ea6efafa6655d59d6d0da4564322a56e023';
// An offchain ProofMode attestation, seventh on Base Sepolia's recorded page 2, whose event timestamp is 0.
const zero = '0x52950aaf43a908fbe4d71a26f535e8e1a53b8db3542eeca5dff64ff47c8de7fb';

let easScan: FakeEasScan;
let service: Service;
beforeAll(async () => {
  easScan = await startFakeEasScan(
    { [baseSepolia]: recorded('base-sepolia-schema-page.json'), [sepolia]: recorded('sepolia-schema-page.json') },
    {
      [baseSepolia]: ['base-sepolia-proofmode-page-1', 'base-sepolia-proofmode-page-2'],
      [sepolia]: ['sepolia-0x509c17cf-page-1'],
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

test('a record shows its event time in Unix seconds, its event timestamp exactly as attested in extras under the schema\'s own name, and the issue saying how it was read', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { params: { uid: inMilliseconds } });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ event_time: 1754671273 });
  expect(response.body).not.toHaveProperty('event_timestamp');
  const { extras, issues } = response.body as { extras: Record<string, unknown>; issues: unknown[] };
  expect(extras).toHaveProperty('eventTimestamp', '1754671273437');
  expect(issues).toContainEqual({
    code: 'event_time_read_as_milliseconds',
    field: 'eventTimestamp',
    detail: null,
    message: expect.any(String),
    affects: 'none',
  });
});

test('records on one schema whose event timestamps mix seconds and milliseconds each show their own event time', async () => {
  // All 15 attestations on Sepolia's schema 0x509c17cf…, as recorded. Expected values are EAS Scan's own decoding
  // (rules-vs-data samples.ndjson), cut to whole seconds by hand.
  const expected: Record<string, [string, number]> = {
    '0x5a6d970ec1fedc3af5171d0b8d538ea6efafa6655d59d6d0da4564322a56e023': ['1754671273437', 1754671273],
    '0x43c4218fa782c1e6c83d8566eab00b12e64e90ec412f1130f7ff69885f032247': ['1754562489576', 1754562489],
    '0x4d069fd0caf474b9b6ee41a6a96d644b973979a837736f6fa935de4f0719403f': ['1754562489576', 1754562489],
    '0xafb27360292463b7c2edb57bc9f4c3f16e1a7330aa3fd7ea0daee48508517ba7': ['1754562489576', 1754562489],
    '0xe0efe309ce4a12f32ed6bf599d816fbf7c96c45ef2e1f91b18017088e0dab2d3': ['1754562489576', 1754562489],
    '0x554a7f15c58cdada13e9c94f04779e49e2735f85a39b3d605d43d9683c170fe0': ['1754562489576', 1754562489],
    '0x1c581a767283919d8fd8a38d56f7f5417b7a10b597b48f5d81fea38c206399f8': ['1754422648303', 1754422648],
    '0x69ee07ba684c523cf6f777c20f9e4d975ad6d66beec814e4341a3e5429210e39': ['1754562489576', 1754562489],
    '0xe717b5e5a8358f724ca7847d8964be10fc1d82e644767a584380c68cf6ff38fa': ['1754562489576', 1754562489],
    '0xe22f66f8d0d1410582119e9f385346e08addde5720ab9f5e8b292dd2bcee0cb0': ['1754562489576', 1754562489],
    '0x93c5e7d7425bef2010144e7ddcd9443d0434bcd13b05b359c178d4220d03f21d': ['1754562489576', 1754562489],
    '0x2a25884d3dcaa47165ea2a59f7919b48a6259da5a7abc3073da586b0dbf27937': ['1754562489576', 1754562489],
    '0x03586754683d34ddf34e647416065bad03f49c7ad52f62a83baa74930acbf0bc': ['1756473477837', 1756473477],
    '0x13be9c19ef5053776300f2bf6ecfac2aee83a9ad04e080e2fff930693012f7d6': ['1756474832222', 1756474832],
    '0xc36470f330c413aa21a1e0b4a13b32f12dd40946bceeedf23a471c9c72762bdb': ['1760382051', 1760382051],
  };

  const served: Record<string, [unknown, unknown]> = {};
  for (const uid of Object.keys(expected)) {
    const { body } = await service.request('GET', '/v1/record/{uid}', { params: { uid } });
    const { extras, event_time } = body as { extras: Record<string, unknown>; event_time: unknown };
    served[uid] = [extras.eventTimestamp, event_time];
  }

  expect(served).toEqual(expected);
});

test('a record whose event timestamp is 0, unset, shows it as attested in extras with a null event time', async () => {
  const response = await service.request('GET', '/v1/record/{uid}', { url: `/v1/record/${zero}?chain=${baseSepolia}` });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ event_time: null, extras: expect.objectContaining({ event_timestamp: '0' }) });
});
