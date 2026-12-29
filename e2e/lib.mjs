// Small helpers to drive the real app against a local server. Used by the tours and the multiplayer test.
import { chromium, webkit } from 'playwright';
export const WEB = process.env.WEB ?? 'http://localhost:5199', API = process.env.API ?? 'http://localhost:8787', HOME = [2.1874, 41.3881];
export const call = async (path, o = {}) => { const r = await fetch(API + path, { method: o.method ?? (o.body ? 'POST' : 'GET'), headers: { ...(o.tok && { authorization: `Bearer ${o.tok}` }), ...(o.body && { 'content-type': 'application/json' }) }, ...(o.body && { body: JSON.stringify(o.body) }) }); const x = await r.json().catch(() => null); if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(x)}`); return x; };
export const guest = (name, lang = 'es') => call('/api/auth/guest', { body: { name, birth: 2000, lang } });
/** SAFARI=1 uses the engine of the iPhone. */
const safari = !!process.env.SAFARI;
/** `camera` is an .mjpeg file to play as if it were the camera. The real graphics card by default; CPU=1 where there is none, as in GitHub's machines. */
export const browser = (camera) => safari ? webkit.launch() : chromium.launch({ args: [...(camera ? [`--use-file-for-fake-video-capture=${camera}`] : []), ...(process.env.CPU ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl-egl', '--enable-gpu']), '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
/** A phone with its own account. `prefs` are the app's settings. */
export async function phone(b, { tok, lang = 'es', prefs = {}, w = 390, h = 844, at = HOME, scale = 1, log = true, name = '', cams = '', ua = '', path = '' } = {}) {
  const c = await b.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: scale, hasTouch: Number(w) < 900, isMobile: Number(w) < 900, ...(ua && { userAgent: ua }), locale: lang === 'es' ? 'es-ES' : 'en-GB', geolocation: { longitude: at[0], latitude: at[1], accuracy: 6 }, permissions: ['geolocation', ...(safari ? [] : ['camera', 'microphone'])] });
  await c.addInitScript(([t, l, p, a]) => { try { if (t) localStorage.setItem('tok', t); localStorage.setItem('lang', l); if (!localStorage.getItem('prefs')) localStorage.setItem('prefs', JSON.stringify(p)); if (!localStorage.getItem('at')) localStorage.setItem('at', JSON.stringify(a)); } catch { /* other origin */ } }, [tok, lang, prefs, at]);
  if (cams) await c.addInitScript(...phoneCams(cams)); const p = await c.newPage(); p.setDefaultTimeout(safari || process.env.CPU ? 15_000 : 4000); p.setDefaultNavigationTimeout(20000); p.bad = []; p.on('pageerror', (e) => { p.bad.push(e.message); if (log) console.log(`[${name}] pageerror`, e.message.slice(0, 500)); }); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource|^INFO: |interactive-widget/.test(m.text())) { p.bad.push(m.text()); if (log) console.log(`[${name}] error`, m.text().slice(0, 500)); } });
  p.app = (f, a) => p.evaluate(([src, arg]) => new Function('A', 'x', `return (${src})(A, x)`)(window.__app, arg), [f.toString(), a]); let pos = at, acc = 6;
  // A real receiver never says exactly the same twice, and says it every second.
  const sat = setInterval(() => { const n = () => (Math.random() - 0.5) * 2.4e-5; void c.setGeolocation({ longitude: pos[0] + n(), latitude: pos[1] + n(), accuracy: acc + Math.random() }).catch(() => clearInterval(sat)); }, 1000); c.on('close', () => clearInterval(sat)); b.on('disconnected', () => clearInterval(sat));
  p.move = (q, x = 6) => { pos = q; acc = x; return c.setGeolocation({ longitude: q[0], latitude: q[1], accuracy: x }); };
  p.calm = async (ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(() => { try { return !!window.__stage.map.isStyleLoaded() && window.__stage.map.areTilesLoaded(); } catch { return false; } })) break; await p.waitForTimeout(200); } await p.waitForTimeout(500); };
  await p.goto(WEB + path); await p.waitForFunction(() => !!window.__app && window.__app.S().boot !== 'load', null, { timeout: 20_000 }); return p;
}
/** Pretends to be the two cameras of a phone, which can only have one open at a time. Leaves what it did in `__cams`. */
export const phoneCams = (who) => [(name) => {
  const log = (window.__cams = { opens: [], clash: 0, live: 0, deny: false }); let open = null;
  const draw = (g, w, h, side, t) => {
    if (side === 'user') { g.fillStyle = '#31424c'; g.fillRect(0, 0, w, h); g.fillStyle = '#5b7482'; for (let i = 0; i < 6; i++) g.fillRect((i * w) / 5 - 20, 0, 14, h); g.fillStyle = '#c98f5f'; g.beginPath(); g.ellipse(w / 2 + Math.sin(t) * 12, h * 0.5, w * 0.24, h * 0.27, 0, 0, 7); g.fill(); g.fillStyle = '#2a1c14'; g.beginPath(); g.ellipse(w / 2 + Math.sin(t) * 12, h * 0.33, w * 0.25, h * 0.13, 0, 0, 7); g.fill(); g.fillStyle = '#1c1410'; for (const s of [-1, 1]) { g.beginPath(); g.arc(w / 2 + s * w * 0.09 + Math.sin(t) * 12, h * 0.48, w * 0.022, 0, 7); g.fill(); } }
    else { const k = g.createLinearGradient(0, 0, 0, h * 0.5); k.addColorStop(0, '#16283f'); k.addColorStop(1, '#e09a62'); g.fillStyle = k; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#3a3f3c'; g.fillRect(0, h / 2, w, h / 2); for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? '#232b31' : '#2f3a41'; const x = ((i * 137 + t * 18) % (w + 160)) - 120; g.fillRect(x, h * (0.2 + (i % 3) * 0.06), 110, h * 0.5); g.fillStyle = '#f2cf7a'; for (let y = 0; y < 5; y++) g.fillRect(x + 16 + (y % 2) * 40, h * (0.28 + y * 0.06), 14, 16); } g.fillStyle = '#d9d4c2'; for (let i = 0; i < 6; i++) g.fillRect(w / 2 - 6, h * 0.56 + ((i * 60 + t * 90) % (h * 0.44)), 12, 26); }
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, h - 44, w, 44); g.fillStyle = '#fff'; g.font = '600 24px sans-serif'; g.fillText(`${name} ${side === 'user' ? 'delantera' : 'trasera'} ${t.toFixed(1)}`, 14, h - 14);
  };
  // On the class: Safari's engine forgets what is written on the object itself.
  MediaDevices.prototype.getUserMedia = async (c) => {
    if (!c.video) { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream; } if (log.deny) throw new DOMException('no', 'NotAllowedError');
    const side = (c.video.facingMode?.ideal ?? c.video.facingMode?.exact ?? c.video.facingMode) === 'user' ? 'user' : 'environment'; if (open) { log.clash++; throw new DOMException('busy', 'NotReadableError'); } open = side; log.opens.push(side); log.live++; await new Promise((ok) => setTimeout(ok, 220));
    const cv = document.createElement('canvas'), k = Math.min(1, 720 / (c.video.width?.ideal ?? 720)); cv.width = Math.round((c.video.height?.ideal ?? 480) * k); cv.height = Math.round((c.video.width?.ideal ?? 640) * k); const g = cv.getContext('2d'), t0 = performance.now(), i = setInterval(() => draw(g, cv.width, cv.height, side, (performance.now() - t0) / 1000), 40); draw(g, cv.width, cv.height, side, 0);
    const s = cv.captureStream(25), v = s.getVideoTracks()[0], stop = v.stop.bind(v); v.stop = () => { if (open === side) { open = null; log.live--; } clearInterval(i); stop(); }; if (c.audio) { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(), q = a.createGain(); q.gain.value = 0.05; o.frequency.value = 330; o.connect(q); q.connect(d); o.start(); s.addTrack(d.stream.getAudioTracks()[0]); } return s;
  };
}, who];
export const offset = ([lng, lat], east, north) => [lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)), lat + north / 110_574];
