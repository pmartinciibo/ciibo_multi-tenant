import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// One build per target: `vite build --mode platform` or `vite build --mode crewline`.
const targets = {
  platform: { root: 'platform/pages', outDir: 'platform/static/build' },
  crewline: { root: 'apps/crewline/pages', outDir: 'apps/crewline/static/build' },
};

export default defineConfig(({ mode }) => {
  const target = targets[mode];
  if (!target) throw new Error(`Unknown build target "${mode}". Use one of: ${Object.keys(targets).join(', ')}`);
  return {
    plugins: [react()],
    build: {
      outDir: path.resolve(target.outDir),
      emptyOutDir: true,
      rollupOptions: {
        input: path.resolve(target.root, 'main.jsx'),
        output: {
          entryFileNames: 'main.js',
          chunkFileNames: '[name].js',
          assetFileNames: 'main[extname]',
        },
      },
    },
  };
});
