// A whole match in the iPhone simulator: permissions, the pocket, a locked phone, no coverage and closing the app.
// Needs a Mac, the test build (sh scripts/apple.sh), the hand (e2e/ios/hand) and a server on port 8786.
// Usage: node e2e/ios/match.ts <folder for the pictures> <App.app> <hand's .xctestrun>. UDID chooses the simulator.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { dest, dist, type LngLat } from '../../packages/core/src/index.ts';
import { BASE, Phone } from '../../apps/server/test/kit.ts';
import { done, ok, road, sleep } from '../android/droid.ts';

const [, , OUT = '.', APP = '', HAND = ''] = process.argv, ID = process.env.UDID ?? 'booted', PKG = 'io.github.vicstyless.sigilo', API = 'http://127.0.0.1:8786', t0 = Date.now(), step = (x: string): void => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${x}`);
mkdirSync(OUT, { recursive: true }); const run = promisify(execFile), sim = async (...a: string[]): Promise<string> => (await run('xcrun', ['simctl', ...a], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 90_000 })).stdout, shot = (n: string): Promise<string> => sim('io', ID, 'screenshot', join(OUT, `${n}.png`));

setTimeout(() => { console.log('FAIL  it takes too long'); process.exit(1); }, 14 * 60_000).unref();
/** Opens the app and keeps what it says in a file. */
let times = 0; const open = async (): Promise<void> => { const f = resolve(OUT, `console-${++times}`); await sim('launch', '--terminate-running-process', `--stdout=${f}.out.txt`, `--stderr=${f}.err.txt`, ID, PKG, '-AppleLanguages', '(es)', '-AppleLocale', 'es_ES'); await hand('front'); };

/* ---------- the finger ---------- */
const dir = mkdtempSync(join(tmpdir(), 'hand-')); let n = 0;
const hand = async (what: string, x = '', more: Record<string, string> = {}): Promise<string | null> => {
  const f = join(dir, `${n}.json`), o = join(dir, `${n++}.out`); writeFileSync(`${f}.new`, JSON.stringify({ do: what, x, ...more })); renameSync(`${f}.new`, f);
  for (const t = Date.now(); Date.now() - t < 90_000; await sleep(100)) if (existsSync(o)) { const r = JSON.parse(readFileSync(o, 'utf8')) as { ok: boolean; x: string }; return r.ok ? r.x : null; } throw new Error(`the hand does not answer: ${what} ${x}`);
};
const tap = async (x: string, wait = '15'): Promise<void> => { if (await hand('tap', x, { wait }) == null) { await shot('missing'); writeFileSync(join(OUT, 'missing.txt'), await hand('all') ?? ''); throw new Error(`not on screen: ${x}`); } };

/* ---------- the walk ---------- */
let from: LngLat = [BASE[0], BASE[1]], t1 = Date.now(); const pace = 1.4, at = (): LngLat => dest(from, 0, ((Date.now() - t1) / 1000) * pace);
const walk = async (): Promise<void> => { from = at(); t1 = Date.now(); const to = dest(from, 0, 1500), q = (p: LngLat): string => `${p[1].toFixed(7)},${p[0].toFixed(7)}`; await sim('location', ID, 'start', `--speed=${pace}`, '--interval=1', q(from), q(to)); };

const net = road(8787, 8786); await sim('install', ID, APP); await walk();
const finger = spawn('xcodebuild', ['test-without-building', '-xctestrun', HAND, '-destination', `id=${ID}`], { env: { ...process.env, TEST_RUNNER_HAND: dir }, stdio: ['ignore', 'pipe', 'pipe'] }); let said = ''; for (const s of [finger.stdout, finger.stderr]) s.on('data', (d: Buffer) => { said = (said + String(d)).slice(-6000); });
for (const t = Date.now(); !existsSync(join(dir, 'ready')); await sleep(300)) if (Date.now() - t > 180_000 || finger.exitCode != null) { console.log(said); throw new Error('the hand did not start'); }

try {
  step('account'); await open(); await sleep(6000); await shot('1-welcome'); await tap('Continuar con correo', '40'); await tap('Crear una cuenta');
  for (const [i, [box, v]] of ([['Nombre', 'Manzana'], ['Año de nacimiento', '2000'], ['Correo', 'manzana@example.com'], ['Contraseña', 'farol-azul-31']] as const).entries()) { const r = await hand('type', box, { v }); ok(r === '', `${box}: written and in sight`, r ?? 'missing'); await shot(`2-keyboard-${i + 1}`); }
  await tap('Crear cuenta'); await hand('alert', 'Not Now|Ahora no', { wait: '3' }); await tap('Ya la he guardado');
  const h = await new Phone(API, 'Vega').signup(), c = await new Phone(API, 'Olmo').signup(); await h.live(); await c.live();
  const { code } = await h.ok('POST', '/api/rooms', { mode: 'classic', area: { kind: 'circle', c: BASE, r: 400 }, cfg: { hideSec: 0, durationMin: 30, pingSec: 60 }, name: 'Prueba' }); await h.join(code); await c.join(code); const near = setInterval(() => { h.at(20); c.at(-150); }, 2000); near.unref();

  step('link'); await sim('openurl', ID, `${PKG}://j/${code}`); await hand('alert', 'Open|Abrir', { wait: '4' }); await h.until(() => h.v!.players.length === 3, 20_000); ok(true, 'a link opens the app in the match');
  const me = () => h.v!.players.find((x) => x.name === 'Manzana')!, gap = (): number => (me().at ? Math.round(dist(me().at!, at())) : 9999);
  /** Waits for something that has to end up happening, on a machine that may be slow. */
  const soon = async (f: () => boolean, s = 60): Promise<boolean> => { for (const t = Date.now(); Date.now() - t < s * 1000; await sleep(300)) if (f()) return true; return false; }, well = (): boolean => gap() < 25 && me().q === 'good' && me().online;
  ok(await hand('see', 'Sigilo necesita tu ubicación') != null, 'explains itself before the system asks'); await shot('3-why'); await tap('Continuar'); await sleep(1200); await shot('4-system'); ok(await hand('alert', 'Allow While Using App|Permitir al usarse la app|Permitir mientras se usa la app') != null, 'the system asks'); await sleep(4000);
  if (await hand('tap', 'Permitir', { wait: '6' }) != null) ok(await hand('alert', 'Allow|Permitir') != null, 'and asks for notifications'); await sleep(1500); await shot('5-lobby');

  step('start'); await h.act({ k: 'want', side: 'hider' }); await c.act({ k: 'want', side: 'hunter' }); await tap('Esconderme'); await tap('Estoy listo'); await h.until(() => me().ready, 9000); console.log('start', await h.act({ k: 'start' }));
  await h.until(() => h.v!.phase === 'playing', 8000);
  // A slow Mac sets off on its walk well after being told. From its first moves on, both clocks agree.
  const first = me().at; if (!await soon(() => !!me().at && (!first || dist(first, me().at!) > 4))) throw new Error('the phone is not moving'); const late = Date.now() - t1 - (dist(from, me().at!) / pace) * 1000; t1 += late; console.log(`  the walk set off ${(late / 1000).toFixed(0)} s late`);
  await sleep(9000); await shot('6-match'); ok(me().team === 'hider' && gap() < 20, 'a teammate sees where it is', { team: me().team, gap: gap(), q: me().q });

  step('another app'); await hand('home'); await sleep(2000); await shot('7-home'); await sleep(38_000); ok(gap() < 25 && me().q === 'good', 'and is still followed', { gap: gap(), q: me().q, online: me().online });

  step('locked'); ok(await hand('side') != null, 'side button'); await sleep(1500); await shot('8-locked'); await sleep(40_000); ok(gap() < 25 && me().q === 'good', 'in a pocket too', { gap: gap(), q: me().q });

  step('no coverage'); net.on = false; const was = me().at!, start = at(); await sleep(33_000); console.log('  meanwhile', { gap: gap(), q: me().q }); ok(dist(was, me().at ?? was) < 12, 'nothing gets through'); net.on = true; ok(await soon(well, 30), 'catches up when coverage returns', { gap: gap(), q: me().q, walked: Math.round(dist(start, at())) });

  step('back in'); await hand('side'); await sleep(800); await hand('home'); await hand('front'); ok(await hand('see', 'Me han pillado', { wait: '40' }) != null && await soon(well), 'the match is on screen again', { gap: gap() }); await shot('9-back');

  step('closed by the player'); await sim('terminate', ID, PKG); await sleep(14_000); console.log('  meanwhile', { gap: gap(), q: me().q, online: me().online }); await open(); ok(await hand('see', 'Me han pillado', { wait: '60' }) != null && await soon(well) && me().team === 'hider', 'opening it again is enough to go on', { gap: gap(), q: me().q, team: me().team }); await shot('10-again');

  step('end'); await hand('home'); await sleep(1500); await h.act({ k: 'end' }); await sleep(9000); await shot('11-over'); await hand('front'); ok(await hand('see', 'Ver la repetición', { wait: '40' }) != null, 'the result is waiting'); await shot('12-result'); clearInterval(near); h.bye(); c.bye();
} catch (e) { ok(false, e instanceof Error ? e.message : String(e)); await shot('failed').catch(() => ''); writeFileSync(join(OUT, 'failed.txt'), await hand('all').catch(() => null) ?? ''); console.log(said.slice(-1500)); } finally { await hand('end').catch(() => null); finger.kill(); }
done();
