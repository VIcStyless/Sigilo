// Drives the app inside an Android emulator: its page with Playwright, the rest of the phone with adb.
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { _android, type AndroidDevice, type Page } from 'playwright';

export const PKG = process.env.PKG ?? 'io.github.vicstyless.sigilo.debug', MAIN = `${PKG}/io.github.vicstyless.sigilo.MainActivity`;
const run = promisify(execFile);
/** Without a graphics card (CPU=1) everything on screen takes longer. */
export const slow = process.env.CPU ? 5 : 1;
/** On a busy machine the emulator drops its own connection now and then. That says nothing about the app, so it waits for the phone and asks again. */
export async function adb(...a: string[]): Promise<string> {
  for (let i = 0; ; i++) try { return (await run('adb', a, { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60_000 * slow })).stdout; }
  catch (e) { const x = String((e as { stderr?: string }).stderr); if (i > 8 || !/device offline|no devices\/emulators|device '[^']*' not found|error: closed|protocol fault/.test(x)) throw e; console.log(`  the phone does not answer: ${x.trim().split('\n').pop()}`); await run('adb', ['reconnect', 'offline'], { timeout: 20_000 }).catch(() => {}); await sleep(8000); }
}
export const sh = async (c: string): Promise<string> => { try { return (await adb('shell', c)).trim(); } catch (e) { return String((e as { stdout?: string }).stdout ?? ''); } };
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const shot = async (file: string): Promise<void> => { await run('sh', ['-c', `adb exec-out screencap -p > '${file}'`]); };
/** A walking person: position, height, speed in knots, and a phone that shakes in the hand. */
export const fix = async (lng: number, lat: number, alt = 50, mps = 0): Promise<void> => { const n = (Date.now() / 700) % 2 < 1 ? 1 : -1; await adb('emu', 'geo', 'fix', String(lng), String(lat), String(alt), '9', String(mps * 1.944)).catch(() => {}); if (mps) await adb('emu', 'sensor', 'set', 'acceleration', `${n}:${9.8 + 1.4 * n}:${0.6 * n}`).catch(() => {}); };

/** The app's page. It has to be asked for again every time the app starts. */
export async function page(d: AndroidDevice): Promise<Page> { const w = await d.webView({ pkg: PKG }), p = await w.page(); p.setDefaultTimeout(9000 * slow); p.on('pageerror', (e) => console.log('  page error:', e.message)); return p; }
export async function device(): Promise<AndroidDevice> { const [d] = await _android.devices(); if (!d) throw new Error('no phone'); d.setDefaultTimeout(20_000 * slow); return d; }

/** Starts from nothing, as after installing. Without a graphics card, with a small screen and a plain map: these tests are about the rest. */
export async function fresh(): Promise<void> {
  await sh(`am force-stop ${PKG}`); await sh(`pm clear ${PKG}`); await sh(`cmd locale set-app-locales ${PKG} --locales es-ES`); if (slow === 1) return;
  const f = join(mkdtempSync(join(tmpdir(), 'droid-')), 'p.xml'); writeFileSync(f, `<?xml version='1.0' encoding='utf-8' standalone='yes' ?><map><string name="prefs">${JSON.stringify({ map3d: false, saver: true, calm: true, weather: false }).replaceAll('"', '&quot;')}</string></map>`);
  await sh('wm size 360x720; wm density 160'); await adb('push', f, '/data/local/tmp/p.xml'); await sh(`chmod 644 /data/local/tmp/p.xml; run-as ${PKG} mkdir -p shared_prefs; run-as ${PKG} cp /data/local/tmp/p.xml shared_prefs/CapacitorStorage.xml`);
}

/** Taps something of the system, like the button of a permission, by a piece of its id or text. It may still be sliding in, so it insists until it leaves. */
export async function tap(what: RegExp, ms = 12_000): Promise<string> {
  let hit = '', was = '';
  for (const t = Date.now(); Date.now() - t < ms * slow; await sleep(hit ? 900 : 400)) {
    const x = await sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml'), says = [...x.matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).join('|'); let at: string | null = null, id = '';
    for (const n of x.match(/<node [^>]*>/g) ?? []) { const q = `${/resource-id="([^"]*)"/.exec(n)?.[1]} ${/ text="([^"]*)"/.exec(n)?.[1]}`, b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n); if (b && what.test(q)) { id = q; at = `${(Number(b[1]) + Number(b[3])) / 2} ${(Number(b[2]) + Number(b[4])) / 2}`; break; } }
    // Gone, or already another question with the same buttons.
    if (hit && (!at || says !== was)) return hit; if (at) { hit = id; was = says; await sh(`input tap ${at}`); }
  }
  if (hit) return hit; throw new Error(`nothing on screen like ${what}`);
}
export const service = async (): Promise<string> => { const x = await sh(`dumpsys activity services ${PKG}`); return /TrackService/.test(x) ? (/isForeground=(\w+)/.exec(x)?.[1] ?? '?') : 'none'; };
export const notes = async (): Promise<string[]> => (await sh('dumpsys notification --noredact')).split('NotificationRecord(').filter((x) => new RegExp(`^0x\\w+: pkg=${PKG} `).test(x)).map((x) => `${/android\.title=\w+ \(([^)]*)\)/.exec(x)?.[1]}: ${/android\.text=\w+ \(([^)]*)\)/.exec(x)?.[1]}`);

/** The road to the server, with a switch: off, every connection dies and no new one gets through. */
export function road(from: number, to: number): { on: boolean } {
  const live = new Set<Socket>(); let on = true;
  createServer((a) => { if (!on) { a.destroy(); return; } const b = connect(to, '127.0.0.1'); for (const s of [a, b]) { live.add(s); s.on('error', () => {}); s.on('close', () => { live.delete(s); a.destroy(); b.destroy(); }); } a.pipe(b); b.pipe(a); }).listen(from, '127.0.0.1').unref();
  return { get on() { return on; }, set on(x) { on = x; if (!x) for (const s of live) s.destroy(); } };
}

/** A test that hangs says nothing. After this long it shows what was going on in the phone, and ends. */
export const limit = (min: number, out: string): void => { setTimeout(() => void (async () => { console.log(`FAIL  still going after ${min} minutes`); await shot(`${out}/stuck.png`).catch(() => {}); console.log((await sh("logcat -d -t 500 '*:W'")).slice(-12_000)); process.exit(1); })(), min * 60_000).unref(); };

let bad = 0;
export const ok = (x: unknown, what: string, more: unknown = ''): boolean => { console.log(`${x ? '  ok ' : 'FAIL '} ${what}`, more); if (!x) bad++; return !!x; };
export const done = (): never => { console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0); };
