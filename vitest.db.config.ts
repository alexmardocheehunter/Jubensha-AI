import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@jubensha/shared': resolve(__dirname, 'packages/shared/src/index.ts'),
      '@jubensha/story': resolve(__dirname, 'packages/story/src/index.ts'),
      '@jubensha/engine': resolve(__dirname, 'packages/engine/src/index.ts'),
    },
  },
  test: {
    include: ['supabase/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
    pool: 'forks',
    fileParallelism: false,
    reporters: ['default'],
  },
});
