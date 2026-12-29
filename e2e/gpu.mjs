// Usage: node e2e/gpu.mjs <out dir> : a phone takes the graphics card away from an app that spends a while in a pocket. The match must look the same afterwards.
import { mkdirSync } from 'node:fs';
import { browser, call, guest, HOME, offset, phone } from './lib.mjs';
const [, , out = 'shots/gpu'] = process.argv; mkdirSync(out, { recursive: true }); const t0 = Date.now(), say = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), ...x), want = (ok, x) => { say(ok ? '  ok  ' : ' FAIL ', x); if (!ok) process.exitCode = 1; };
const b = await browser(), [ga, gb] = await Promise.all([guest('Lince'), guest('Marea')]), prefs = { volume: 0 }, a = await phone(b, { tok: ga.tok, name: 'a', prefs }), h = await phone(b, { tok: gb.tok, name: 'h', prefs, at: offset(HOME, 14, 9) });
const { code } = await call('/api/rooms', { tok: ga.tok, body: { mode: 'classic', area: { kind: 'circle', c: HOME, r: 120 }, cfg: { hideSec: 0, durationMin: 15, pingSec: 60, coins: 12 }, name: '', bots: 0 } });
for (const p of [a, h]) { await p.waitForFunction(() => window.__app.S().live); await p.app((A, c) => A.send({ k: 'join', code: c }), code); await p.waitForFunction(() => !!window.__app.S().view); await p.app((A) => A.act({ k: 'want', side: 'hider' })); await p.app((A) => A.act({ k: 'ready', on: true })); }
want((await a.app((A) => A.act({ k: 'start' }))).ok, 'start'); await a.waitForFunction(() => window.__app.S().view.phase === 'playing', null, { timeout: 15_000 }); await a.waitForTimeout(3500); await a.calm();
const stats = () => a.evaluate(() => { const s = window.__stage; return { ...s.stats, look: undefined, layers: s.map.style ? s.map.getStyle().layers.length : 0, stage: !!(s.map.style && s.map.getLayer('stage')) }; }), was = await stats(); await a.screenshot({ path: `${out}/1-before.png` }); say(JSON.stringify(was));
for (const [n, wait] of [['short', 1200], ['long', 4000]]) {
  await a.evaluate(() => { window.__ext ??= window.__stage.map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context'); window.__ext.loseContext(); }); await a.waitForTimeout(wait / 2); await h.move(offset(HOME, 20, 12)); await a.waitForTimeout(wait / 2); await a.screenshot({ path: `${out}/2-${n}.png` });
  await a.evaluate(() => window.__ext.restoreContext()); await a.waitForTimeout(3500); await a.calm(); const now = await stats(); await a.screenshot({ path: `${out}/3-${n}.png` }); say(JSON.stringify(now)); want(now.stage && now.actors === was.actors && now.calls > was.calls * 0.6 && now.layers === was.layers, `everything is back after losing it (${n})`);
}
// It never comes back: the app starts again by itself, once, and the match is still there. The second time it says so.
const lose = () => a.evaluate(() => window.__stage.map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()); await a.evaluate(() => { window.__old = true; }); await lose();
await a.waitForFunction(() => !window.__old && window.__app?.S().view?.phase === 'playing', null, { timeout: 25_000 }); await a.waitForTimeout(3000); await a.calm(); await a.screenshot({ path: `${out}/4-again.png` }); want((await stats()).actors === was.actors, 'if it never comes back, the app starts again where it was');
await lose(); await a.getByRole('button', { name: 'Reintentar' }).waitFor({ timeout: 15_000 }); await a.screenshot({ path: `${out}/5-asks.png` }); want(true, 'and if that does not help, it says so');
// A phone with no graphics card at all can still play.
await h.context().addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...x) { return /webgl/.test(k) ? null : get.call(this, k, ...x); }; }); await h.reload(); await h.waitForFunction(() => window.__app?.S().view?.phase === 'playing', null, { timeout: 20_000 }); await h.waitForTimeout(1500); await h.screenshot({ path: `${out}/6-none.png` });
want(await h.getByText('Reintentar').count() > 0 && await h.locator('.dock').count() > 0, 'without a graphics card the match is still playable');
want(!a.bad.length, `no errors ${a.bad.slice(0, 3).join(' | ').slice(0, 400)}`); await b.close(); say('done');
