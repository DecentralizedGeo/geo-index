import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { stubEngines } from '../support/engine.ts';
import { type FakeEasScan, recorded, startFakeEasScan } from '../support/fake-eas-scan.ts';
import { type Response, type Service, type ServiceOptions, startService } from '../support/service.ts';

const sepolia = 11155111;
const baseSepolia = 84532;
const bearer = { authorization: 'Bearer the-admin-secret' };
// Sepolia's recorded ProofMode page 1 holds 30 attestations; the fake answers every other attestation page empty.
const proofModePage = 'sepolia-proofmode-page-1';
const proofModeCount = JSON.parse(recorded(`${proofModePage}.json`)).data.attestations.length;
const hour = 60 * 60 * 1000;

/**
 * Starts a run, holds it at EAS Scan, and makes the second call while it waits
 * there; returns both calls' responses. A second call that also waits at EAS
 * Scan is let through after a while, so that the test sees what it answers.
 */
async function duringHeldRun<T>(
  easScan: FakeEasScan,
  start: () => Promise<T>,
  second: () => Promise<Response>,
): Promise<{ first: T; second: Response }> {
  const hold = easScan.hold();
  const first = start();
  const reached = await Promise.race([hold.reached.then(() => true), setTimeout(5_000, false)]);
  expect(reached, 'a run reaches EAS Scan').toBe(true);
  const call = second();
  await Promise.race([call, setTimeout(5_000)]);
  hold.release();
  return { first: await first, second: await call };
}

/** How many records the index holds, on every chain. */
async function recordCount(service: Service): Promise<number> {
  const { body } = await service.request('GET', '/v1/stats');
  return (body as { chain: { record_count: number }[] }).chain.reduce((sum, chain) => sum + chain.record_count, 0);
}

/**
 * A sync of Base Sepolia, which holds no stored schema in these tests: a run
 * that asks EAS Scan nothing, so a held endpoint does not hold it.
 */
const syncOfBaseSepolia = (service: Service) => () =>
  service.request('POST', '/admin/sync', { headers: bearer, url: `/admin/sync?chain=${baseSepolia}` });
const reprocessOf = (service: Service) => () => service.request('POST', '/admin/reprocess', { headers: bearer });

describe('two concurrent sync triggers', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: [proofModePage] });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('make one run: the second reports that a run is already in progress, and each record is stored once', async () => {
    const sync = () => service.request('POST', '/admin/sync', { headers: bearer });

    const { first, second } = await duringHeldRun(easScan, sync, sync);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
    expect(first.status).toBe(204);
    const stats = (await service.request('GET', '/v1/stats')).body as { chain: { chain_id: number; record_count: number }[] };
    expect(stats.chain).toEqual([{ chain_id: sepolia, record_count: proofModeCount }]);
  });
});

describe('a scheduled sync', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const options = (): ServiceOptions => ({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: [proofModePage] });
    service = await startService(options());
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('runs at start through the same entry point as the trigger, which reports the run in progress', async () => {
    const sync = () => service.request('POST', '/admin/sync', { headers: bearer });

    const { second } = await duringHeldRun(easScan, () => service.restart({ ...options(), schedule: { sync: hour } }), sync);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
    await vi.waitFor(async () => expect(await recordCount(service)).toBe(proofModeCount), { timeout: 10_000 });
  });
});

describe('two concurrent discovery triggers', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const options = (): ServiceOptions => ({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') });
    service = await startService(options());
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('make one run: the second reports that a run is already in progress', async () => {
    const discover = () => service.request('POST', '/admin/schema/discover', { headers: bearer });

    const { first, second } = await duringHeldRun(easScan, discover, discover);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
    expect(first.status).toBe(204);
  });

  test('leave the other jobs free: a sync and a reprocess each run while a discovery is under way', async () => {
    const discover = () => service.request('POST', '/admin/schema/discover', { headers: bearer });

    for (const other of [syncOfBaseSepolia(service), reprocessOf(service)]) {
      const { first, second } = await duringHeldRun(easScan, discover, other);

      expect(second.status).toBe(204);
      expect(first.status).toBe(204);
    }
  });

  test('a scheduled discovery runs at start through the same entry point as the trigger, which reports the run in progress', async () => {
    const discover = () => service.request('POST', '/admin/schema/discover', { headers: bearer });

    const { second } = await duringHeldRun(easScan, () => service.restart({ ...options(), schedule: { discover: hour } }), discover);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
  });
});

describe('a scheduled run that fails', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('leaves the service up, and the job free for its next run', async () => {
    // Discovery under an engine that does not answer `info` fails.
    await service.restart({
      adminToken: 'the-admin-secret',
      easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
      enginePath: stubEngines.failingInfo,
      schedule: { discover: hour },
    });

    await vi.waitFor(
      async () => expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(500),
      { timeout: 10_000 },
    );
  });
});

// The second attestation on Sepolia's schema 0x5894dbce…, which sync stores unfetchable when the fake cuts off its
// data, and the recorded pages sync asks for when it does (as in reprocess.test.ts). Each reprocess fetches its data
// again from EAS Scan, which is where a reprocess run is held.
const unfetchable = '0x12dd2db111b09c4c98eadb5d55b5981b5e74275144e0d4fc60d0bb42ae6a00c7';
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
  'sepolia-0x5894dbce-second-data',
];

describe('two concurrent reprocess triggers', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const options = (): ServiceOptions => ({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: unfetchablePages });
    easScan.cutOff(unfetchable);
    service = await startService(options());
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
    expect((await service.request('POST', '/admin/sync', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('make one run: the second reports that a run is already in progress', async () => {
    const reprocess = () => service.request('POST', '/admin/reprocess', { headers: bearer });

    const { first, second } = await duringHeldRun(easScan, reprocess, reprocess);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
    expect(first.status).toBe(204);
  });

  test('leave another job free: a sync runs while a reprocess is under way', async () => {
    const { first, second } = await duringHeldRun(easScan, reprocessOf(service), syncOfBaseSepolia(service));

    expect(second.status).toBe(204);
    expect(first.status).toBe(204);
  });

  test('a scheduled reprocess runs at start through the same entry point as the trigger, which reports the run in progress', async () => {
    const reprocess = () => service.request('POST', '/admin/reprocess', { headers: bearer });

    const { second } = await duringHeldRun(easScan, () => service.restart({ ...options(), schedule: { reprocess: hour } }), reprocess);

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress' });
  });
});

describe('a run whose lock session the database ends', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: [proofModePage] });
    service = await startService({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('fails, and leaves the service up and the job free for its next run', async () => {
    const sync = () => service.request('POST', '/admin/sync', { headers: bearer });

    const { first } = await duringHeldRun(easScan, sync, async () => {
      expect(await service.terminateLockSessions()).toBe(1);
      return { status: 0, body: undefined, headers: {} };
    });

    expect(first.status).toBe(500);
    expect((await sync()).status).toBe(204);
    expect(await recordCount(service)).toBe(proofModeCount);
  });
});

describe('many runs of one job', () => {
  let service: Service;
  beforeAll(async () => {
    service = await startService({ adminToken: 'the-admin-secret' });
  });
  afterAll(async () => {
    await service.close();
  });

  test('leave no listener behind on the pooled session that holds the lock', async () => {
    const warnings: string[] = [];
    const onWarning = (warning: Error) => warnings.push(warning.name);
    process.on('warning', onWarning);
    try {
      // Node warns once an emitter holds more than ten listeners for one event.
      for (let run = 0; run < 12; run++) expect((await syncOfBaseSepolia(service)()).status).toBe(204);
      await setTimeout(10);
    } finally {
      process.off('warning', onWarning);
    }
    expect(warnings).not.toContain('MaxListenersExceededWarning');
  });
});

describe('the scheduled jobs on a fresh index', () => {
  let easScan: FakeEasScan;
  let service: Service;
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: [proofModePage] });
    service = await startService({
      adminToken: 'the-admin-secret',
      easScanUrl: (chain) => easScan.urlFor(chain.chain_id),
      schedule: { discover: hour, sync: hour, reprocess: hour },
    });
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('sync at start the schemas discovery at start finds, with no trigger and no wait for the next tick', async () => {
    await vi.waitFor(async () => expect(await recordCount(service)).toBe(proofModeCount), { timeout: 10_000 });
  });
});

describe('a service closed while its first discovery is under way', () => {
  let easScan: FakeEasScan;
  let service: Service;
  const options = (): ServiceOptions => ({ adminToken: 'the-admin-secret', easScanUrl: (chain) => easScan.urlFor(chain.chain_id) });
  beforeAll(async () => {
    easScan = await startFakeEasScan({ [sepolia]: recorded('sepolia-schema-page.json') }, { [sepolia]: [proofModePage] });
    service = await startService(options());
  });
  afterAll(async () => {
    await service.close();
    await easScan.close();
  });

  test('starts none of its other scheduled jobs once discovery returns', async () => {
    const logs: string[] = [];
    const failedJobs = () => logs.map((line) => JSON.parse(line) as { job?: string }).flatMap(({ job }) => (job === undefined ? [] : [job]));
    const hold = easScan.hold();
    await service.restart({ ...options(), schedule: { discover: hour, sync: hour, reprocess: hour }, logs });
    expect(await Promise.race([hold.reached.then(() => true), setTimeout(5_000, false)]), 'discovery reaches EAS Scan').toBe(true);

    // Closing ends discovery's lock session rather than wait for discovery, which EAS Scan still holds.
    const closed = await Promise.race([service.restart(options()).then(() => true), setTimeout(3_000, false)]);
    expect(closed, 'the service closes while discovery is held').toBe(true);
    hold.release();

    // Discovery, finishing against the closed service, fails; the jobs after it would fail a moment later.
    await vi.waitFor(() => expect(failedJobs()).toContain('discover'), { timeout: 5_000 });
    await setTimeout(200);
    expect(failedJobs()).toEqual(['discover']);
    // Its lock went with its session: the next service runs discovery at once.
    expect((await service.request('POST', '/admin/schema/discover', { headers: bearer })).status).toBe(204);
  });
});
