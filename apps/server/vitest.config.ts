import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { maxWorkers: 3, testTimeout: 20_000, hookTimeout: 20_000 } });
