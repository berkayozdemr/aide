import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@shared': resolve(import.meta.dirname, 'src/shared') } },
  test: {
    testTimeout: 12000,
    // Most of them open a window of AIDE. Two at a time on one screen would take the focus from each other.
    fileParallelism: false,
  },
});
