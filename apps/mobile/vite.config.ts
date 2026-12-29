import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { web } from './scripts/web.ts';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [react(), web()],
  worker: { format: 'es' },
  define: { __VERSION__: JSON.stringify(pkg.version) },
  build: { target: ['chrome107', 'safari16'], sourcemap: false, chunkSizeWarningLimit: 1500,
    // The map and 3D libraries change far less often than the game: apart, an update only brings what is new.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'map', test: /node_modules[\\/].*(maplibre|pbf|vector-tile|earcut|supercluster|kdbush|gl-matrix|potpack|tinyqueue|geojson-vt|quickselect)/ }, { name: 'three', test: /node_modules[\\/].*three/ }, { name: 'base', test: /node_modules[\\/].*(react|scheduler|zustand|capacitor)/ }] } } } },
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8787', '^/m/': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } } },
});
