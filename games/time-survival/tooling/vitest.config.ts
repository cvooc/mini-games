import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(root, '..');
export default defineConfig({
  root: packageRoot,
  test: {
    environment: 'node',
    include: ['tooling/tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'cocos/time-survival/assets/scripts/core/**/*.ts',
        'cocos/time-survival/assets/scripts/platform/**/*.ts',
        'cocos/time-survival/assets/scripts/audio/**/*.ts',
        'cocos/time-survival/assets/scripts/graphics/**/*.ts',
      ],
      exclude: ['**/vendor/**', '**/*.d.ts'],
      thresholds: { lines: 70, functions: 70, statements: 70, branches: 60 },
    },
  },
});