import { defineConfig } from 'vitest/config';
// Three workers leave a core free: this suite also runs on small laptops.
export default defineConfig({ test: { maxWorkers: 3, testTimeout: 60_000 } });
