import { defineConfig } from 'vite';
import { nitro } from 'nitro/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), nitro()],
  resolve: {
    alias: {
      '@jubensha/shared': resolve(__dirname, 'packages/shared/src/index.ts'),
      '@jubensha/story': resolve(__dirname, 'packages/story/src/index.ts'),
      '@jubensha/engine': resolve(__dirname, 'packages/engine/src/index.ts'),
    },
  },
  server: {
    port: 3000,
  },
  build: {
    target: 'es2022',
  },
});
