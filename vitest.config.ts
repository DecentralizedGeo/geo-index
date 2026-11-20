import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'engine', include: ['test/engine/**/*.test.ts'] } },
      { test: { name: 'service', include: ['test/service/**/*.test.ts'], globalSetup: ['test/support/postgis.ts'] } },
    ],
  },
});
