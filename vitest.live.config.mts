import { defineConfig } from 'vitest/config';

// Live tests talk to real local services (Ollama, voice service). Run: npm run test:live
export default defineConfig({
  test: { environment: 'node', include: ['tests/live/**/*.live.ts'], testTimeout: 480_000, hookTimeout: 60_000, fileParallelism: false },
});
