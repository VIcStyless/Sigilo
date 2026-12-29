// The published build, served by the real server bundle: security policy, compression, privacy pages and
// opening with no connection. `node e2e/prod.mjs <folder>`; it starts and stops its own server on 8790.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser } from './lib.mjs';

const out = process.argv[2] ?? 'shots', URL0 = 'http://localhost:8790', dir = mkdtempSync(join(tmpdir(), 'sigilo-prod-')); mkdirSync(out, { recursive: true });
const t0 = Date.now(); let bad = 0; const ok = (x, name) => { if (!x) bad++; console.log(((Date.now() - t0) / 1000).toFixed(1), x ? ' ok  ' : 'FAIL ', name); };
const srv = spawn(process.execPath, ['dist/server.js'], { cwd: join(import.meta.dirname, '../apps/server'), env: { ...process.env, PORT: '8790', DATA_DIR: dir, WEB_DIR: '../mobile/dist', PUBLIC_URL: URL0, NODE_ENV: 'production', GROQ_API_KEY: '' }, stdio: ['ignore', 'inherit', 'inherit'] });
try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${URL0}/api/health`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 100)); }
  const raw = async (p, h = {}) => { const r = await fetch(URL0 + p, { headers: h }); return { s: r.status, h: r.headers, x: await r.text() }; };
  const home = await raw('/'); ok(home.s === 200 && /<div id="root">/.test(home.x) && home.h.get('cache-control') === 'no-cache' && !!home.h.get('content-security-policy'), 'front page, never cached, with its security policy');
  const js = /src="(\/assets\/index-[^"]+\.js)"/.exec(home.x)?.[1] ?? '', z = await raw(js, { 'accept-encoding': 'br' }); ok(z.h.get('content-encoding') === 'br' && /immutable/.test(z.h.get('cache-control') ?? ''), 'code compressed and kept for a year');
  const pol = await raw('/privacidad.html'), pol2 = await raw('/privacy.html'); ok(pol.s === 200 && /text\/html/.test(pol.h.get('content-type') ?? '') && pol.x.includes('id="borrar"') && pol2.x.includes("deleted right away"), 'privacy pages in both languages');
  ok((await raw('/sw.js')).h.get('cache-control') === 'no-cache', 'the worker is always checked'); ok((await raw('/nada.css')).s === 404 && (await raw('/j/ABCDE')).s === 200 && (await raw('/api/nada')).s === 404, 'missing files are missing, invitations are not');

  const b = await browser(), c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', serviceWorkers: 'allow' }), p = await c.newPage(), errs = []; p.setDefaultTimeout(9000);
  p.on('console', (m) => { if (m.type() === 'error' || /Content Security|Refused/.test(m.text())) errs.push(m.text().slice(0, 300)); }); p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  await p.goto(URL0); await p.getByRole('button', { name: 'Jugar como invitado' }).waitFor(); await p.waitForTimeout(3500); await p.screenshot({ path: join(out, '1-welcome.png') });
  await p.getByRole('button', { name: 'Jugar como invitado' }).click(); await p.getByLabel('Nombre').fill('Lince'); await p.getByLabel('Año de nacimiento').fill('2000'); await p.getByRole('button', { name: 'Crear jugador' }).click(); await p.getByRole('button', { name: 'Ya la he guardado' }).click(); await p.getByText('Crear partida').first().waitFor(); ok(true, 'a new player gets in');
  await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r?.active?.state === 'activated' && !!navigator.serviceWorker.controller; }); const kept = await p.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length; return o; }); ok(Object.entries(kept).some(([k, n]) => k.startsWith('shell-') && n > 30), `the worker keeps the app (${JSON.stringify(kept)})`);
  await p.reload(); await p.getByText('Crear partida').first().waitFor(); await p.waitForTimeout(3500); await p.screenshot({ path: join(out, '2-in.png') });
  const seen = errs.length; await c.setOffline(true); await p.reload(); await p.getByText('Crear partida').first().waitFor(); ok(true, 'opens with no connection'); await p.waitForTimeout(2500); await p.screenshot({ path: join(out, '3-offline.png') });
  for (const tab of ['Chats', 'Tú']) { await p.getByRole('button', { name: tab, exact: true }).first().click().catch(() => {}); await p.waitForTimeout(300); } await p.screenshot({ path: join(out, '4-offline-me.png') }); ok(await p.getByText('Lince').first().isVisible(), 'the other screens open too'); await c.setOffline(false);
  await p.waitForTimeout(3500); ok(!(await p.getByText('Sin conexión').first().isVisible().catch(() => false)), 'and connects again on its own');
  const real = errs.slice(0, seen).filter((x) => !/favicon|ERR_/.test(x)); ok(!real.length, `no errors ${real.slice(0, 3).join(' | ')}`);
  const q = await c.newPage(); await q.goto(`${URL0}/privacidad.html`); await q.screenshot({ path: join(out, '5-privacy.png') }); await b.close();
} finally { srv.kill(); await new Promise((r) => setTimeout(r, 300)); rmSync(dir, { recursive: true, force: true }); }
console.log(((Date.now() - t0) / 1000).toFixed(1), bad ? `${bad} FAILED` : 'done'); process.exit(bad ? 1 : 0);
