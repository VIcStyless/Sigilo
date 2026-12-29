// Films the made-up head or the made-up person of apps/mobile/dev and saves it as a video that the
// browser can use as its camera. Usage: node e2e/film.mjs head|body <out.mjpeg>
import { createWriteStream } from 'node:fs';
import { browser, WEB } from './lib.mjs';
const [what, out] = process.argv.slice(2), b = await browser(), p = await b.newPage({ viewport: { width: 480, height: 720 } }), f = createWriteStream(out); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300))); await p.goto(`${WEB}/dev/${what === 'head' ? 'face' : 'film'}.html`, { waitUntil: 'commit' }); await p.waitForFunction(() => window.ready, null, { timeout: 40_000 });
const FPS = 30, S = what === 'head' ? 15 : 26; for (let i = 0; i < S * FPS; i += 15) {
  const l = await p.evaluate(([i, what, FPS]) => Array.from({ length: 15 }, (_, k) => { const t = (i + k) / FPS; if (what === 'head') { const a = Math.max(0, t - 2.2) * 1.05, r = Math.min(1, Math.max(0, (t - 1.6) / 0.8)); return window.face(36 * r * Math.cos(a), 18 * r * Math.sin(a)); } return window.pose(Math.max(0, t - 8.5) * 0.4); }), [i, what, FPS]); for (const x of l) f.write(Buffer.from(x.split(',')[1], 'base64'));
}
f.end(); await b.close(); console.log('filmed', what);
