import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource-variable/onest/index.css';
import '@fontsource-variable/martian-mono/index.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './ui/app.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ready } from './lib/native.ts';
import { go, home, setPrefs, start, useStore } from './lib/store.ts';
import { watchLinks } from './lib/links.ts';
import { loadAt } from './map/host.ts';
import { unlock } from './lib/sound.ts';
import { act, send } from './lib/net.ts';

// A handle for the automatic tests. It does not exist in the published app.
if (import.meta.env.DEV) (window as unknown as { __app: object }).__app = { S: useStore.getState, useStore, go, home, setPrefs, act, send };
// Phones only allow sound after the first touch.
addEventListener('pointerdown', unlock, { once: true, capture: true });
document.addEventListener('contextmenu', (e) => { if (!(e.target as HTMLElement).closest('input,textarea,.sel')) e.preventDefault(); });
void loadAt().finally(() => { createRoot(document.getElementById('root')!).render(<App />); watchLinks(); void start().finally(ready); });
if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
