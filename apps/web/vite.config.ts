import { defineConfig } from 'vite';
import { studioAI } from '../../vendor/voxkera/studio-review/studio-ai.mjs';
import { frameSource } from './frame-source.ts';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'voxkera-frame-review',
      configureServer(server) {
        server.middlewares.use('/api/studio/review', studioAI());
        server.middlewares.use('/api/studio/source', frameSource(r('../../')));
      },
    },
  ],
  resolve: {
    dedupe: ['@babylonjs/core'],
    alias: {
      '@babylonjs/core': r('../../node_modules/@babylonjs/core'),
      '@arpg/game-domain': r('../../packages/game-domain/src/index.ts'),
      '@arpg/game-content': r('../../packages/game-content/src/index.ts'),
      '@arpg/game-simulation': r('../../packages/game-simulation/src/index.ts'),
      '@arpg/game-dungeon': r('../../packages/game-dungeon/src/index.ts'),
      '@arpg/game-editor': r('../../packages/game-editor/src/index.ts'),
      '@arpg/game-protocol': r('../../packages/game-protocol/src/index.ts'),
      '@arpg/game-client': r('../../packages/game-client/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: process.env.ARPG_API ?? 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
  },
});
