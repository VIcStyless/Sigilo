import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource-variable/onest/index.css';
import '@fontsource-variable/martian-mono/index.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './ui/app.css';
import { Keyboard } from '@capacitor/keyboard';
import { createRoot } from 'react-dom/client';
import { App, Safe } from './App.tsx';
import { isNative, platform, ready } from './lib/native.ts';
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
void loadAt().finally(() => { createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>); watchLinks(); void start().finally(ready); });
// The field being written stays in sight and, when it is the last one of a form, so does the button that comes next.
const reveal = (): void => { const a = document.activeElement, f = a?.closest('form'); if (f && [...f.querySelectorAll('input')].at(-1) === a) f.querySelector('[type=submit]')?.scrollIntoView({ block: 'nearest' }); ((f && a?.closest('label')) ?? a)?.scrollIntoView({ block: 'nearest' }); };
const filling = (): boolean => !!document.activeElement?.matches('form input'); addEventListener('resize', () => { if (filling()) reveal(); }); document.addEventListener('focusin', () => { if (filling()) setTimeout(() => { if (filling()) reveal(); }, 50); });
// An iPhone leaves the page as tall as it was when the keyboard opens, and what you are writing ends up behind it. Giving the page only the free height keeps the header and the text box in sight.
const keys = (h: number): void => { const e = document.documentElement; h = Math.max(0, Math.round(h)); e.style.setProperty('--kb', `${h}px`); e.classList.toggle('typing', h > 80); scrollTo(0, 0); if (h) reveal(); };
const vv = window.visualViewport; if (platform === 'ios') { void Keyboard.addListener('keyboardWillShow', (k) => keys(k.keyboardHeight)); void Keyboard.addListener('keyboardWillHide', () => keys(0)); }
else if (!isNative && vv && /iPhone|iPad/.test(navigator.userAgent)) vv.addEventListener('resize', () => keys(innerHeight - vv.height));
// Opens the app with no connection. The phone apps carry their own files, so they do not need it.
if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
// A page left open for days may ask for a screen that a newer version has replaced: start again, unless a match is on.
addEventListener('vite:preloadError', (e) => { if (useStore.getState().view || Date.now() - Number(sessionStorage.getItem('again') ?? 0) < 60_000) return; e.preventDefault(); sessionStorage.setItem('again', String(Date.now())); location.reload(); });
