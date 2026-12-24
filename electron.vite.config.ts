import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { knownLanguages } from './src/renderer/src/languages';

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') };

// `scripts/licenses.mjs` turns these lists of what was built in into the license texts that go along with the app.
const license = { fileName: 'licenses.json' };

/**
 * Leaves out the grammars that AIDE never asks for. Some are under the GPL, which doesn't fit an app under the MIT license.
 * The one for GLSL has no license at all. C++, Nim and Elm ask for it, for GLSL inside of them, and get an empty one.
 */
const onlyKnownLanguages = {
  name: 'only-known-languages',
  apply: 'build',
  enforce: 'pre',
  resolveId: (id: string) => {
    if (id === './glsl.mjs') return '\0no-glsl';
    return id.startsWith('@shikijs/langs/') && !knownLanguages().has(id.slice(15)) ? '\0no-grammar' : null;
  },
  load: (id: string) => {
    if (id === '\0no-glsl') return "export default [{ name: 'glsl', scopeName: 'none.glsl', patterns: [] }]";
    return id === '\0no-grammar' ? 'export default []' : null;
  },
} as const;

export default defineConfig({
  main: {
    resolve: { alias },
    build: { license },
  },
  preload: {
    resolve: { alias },
    build: {
      license,
      // The renderer is sandboxed, and sandboxed preload scripts must be CommonJS.
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    resolve: { alias },
    plugins: [react(), onlyKnownLanguages],
    worker: { format: 'es' },
    build: { chunkSizeWarningLimit: 6000, license },
  },
});
