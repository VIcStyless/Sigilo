import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  define: { __VERSION__: JSON.stringify(process.env.APP_VERSION ?? '0.1.0') },
  build: { target: ['chrome107', 'safari16'], sourcemap: false, chunkSizeWarningLimit: 1500 },
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8787', '^/m/': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } } },
});
