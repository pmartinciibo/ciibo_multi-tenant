import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['platform/tests/**/*.test.js', 'apps/*/tests/**/*.test.js'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
