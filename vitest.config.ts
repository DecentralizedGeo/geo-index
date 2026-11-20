import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'engine', include: ['test/engine/**/*.test.ts'] } },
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
