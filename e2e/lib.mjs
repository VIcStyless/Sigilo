// Small helpers to drive the real app against a local server. Used by the tours and the multiplayer test.
import { chromium } from 'playwright';
export const WEB = process.env.WEB ?? 'http://localhost:5199', API = process.env.API ?? 'http://localhost:8787', HOME = [2.1874, 41.3881];
export const call = async (path, o = {}) => { const r = await fetch(API + path, { method: o.method ?? (o.body ? 'POST' : 'GET'), headers: { ...(o.tok && { authorization: `Bearer ${o.tok}` }), ...(o.body && { 'content-type': 'application/json' }) }, ...(o.body && { body: JSON.stringify(o.body) }) }); const x = await r.json().catch(() => null); if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(x)}`); return x; };
export const guest = (name, lang = 'es') => call('/api/auth/guest', { body: { name, birth: 2000, lang } });
/** `camera` is an .mjpeg file to play as if it were the camera. The real graphics card by default; CPU=1 where there is none, as in GitHub's machines. */
export const browser = (camera) => chromium.launch({ args: [...(camera ? [`--use-file-for-fake-video-capture=${camera}`] : []), ...(process.env.CPU ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl-egl', '--enable-gpu']), '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
/** A phone with its own account. `prefs` are the app's settings. */
export async function phone(b, { tok, lang = 'es', prefs = {}, w = 390, h = 844, at = HOME, scale = 1, log = true, name = '' } = {}) {
  const c = await b.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: scale, hasTouch: Number(w) < 900, isMobile: Number(w) < 900, locale: lang === 'es' ? 'es-ES' : 'en-GB', geolocation: { longitude: at[0], latitude: at[1], accuracy: 6 }, permissions: ['geolocation', 'camera', 'microphone'] });
  await c.addInitScript(([t, l, p, a]) => { try { if (t) localStorage.setItem('tok', t); localStorage.setItem('lang', l); if (!localStorage.getItem('prefs')) localStorage.setItem('prefs', JSON.stringify(p)); if (!localStorage.getItem('at')) localStorage.setItem('at', JSON.stringify(a)); } catch { /* other origin */ } }, [tok, lang, prefs, at]);
  const p = await c.newPage(); p.setDefaultTimeout(4000); p.setDefaultNavigationTimeout(20000); p.bad = []; p.on('pageerror', (e) => { p.bad.push(e.message); if (log) console.log(`[${name}] pageerror`, e.message.slice(0, 500)); }); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource|^INFO: /.test(m.text())) { p.bad.push(m.text()); if (log) console.log(`[${name}] error`, m.text().slice(0, 500)); } });
  p.app = (f, a) => p.evaluate(([src, arg]) => new Function('A', 'x', `return (${src})(A, x)`)(window.__app, arg), [f.toString(), a]); let pos = at, acc = 6;
  // A real receiver never says exactly the same twice, and says it every second.
  const sat = setInterval(() => { const n = () => (Math.random() - 0.5) * 2.4e-5; void c.setGeolocation({ longitude: pos[0] + n(), latitude: pos[1] + n(), accuracy: acc + Math.random() }).catch(() => clearInterval(sat)); }, 1000); c.on('close', () => clearInterval(sat)); b.on('disconnected', () => clearInterval(sat));
  p.move = (q, x = 6) => { pos = q; acc = x; return c.setGeolocation({ longitude: q[0], latitude: q[1], accuracy: x }); };
  p.calm = async (ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(() => { try { return !!window.__stage.map.isStyleLoaded() && window.__stage.map.areTilesLoaded(); } catch { return false; } })) break; await p.waitForTimeout(200); } await p.waitForTimeout(500); };
  await p.goto(WEB); await p.waitForFunction(() => !!window.__app && window.__app.S().boot !== 'load', null, { timeout: 20_000 }); return p;
}
export const offset = ([lng, lat], east, north) => [lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)), lat + north / 110_574];
