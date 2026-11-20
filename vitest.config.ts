import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // The engine suite's cross-check asks PostGIS for its own transforms.
      { test: { name: 'engine', include: ['test/engine/**/*.test.ts'], globalSetup: ['test/support/postgis.ts'] } },
      {
        test: {
          name: 'service',
          include: ['test/service/**/*.test.ts'],
          globalSetup: ['test/support/postgis.ts'],
          // Each suite creates and drops its own database, and a forced drop
          // waits on a checkpoint, which can take seconds when Postgres is busy.
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
