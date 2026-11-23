import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@arpg/game-domain': r('./packages/game-domain/src/index.ts'),
      '@arpg/game-content': r('./packages/game-content/src/index.ts'),
      '@arpg/game-simulation': r('./packages/game-simulation/src/index.ts'),
      '@arpg/game-dungeon': r('./packages/game-dungeon/src/index.ts'),
      '@arpg/game-editor': r('./packages/game-editor/src/index.ts'),
      '@arpg/game-protocol': r('./packages/game-protocol/src/index.ts'),
      '@arpg/game-client': r('./packages/game-client/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    reporters: ['default'],
  },
});
