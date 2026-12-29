// The rest of the phone in the emulator: cameras, microphone, compass, voice, notifications with the app closed and how smooth it runs.
import { BASE, befriend, Phone } from '../../apps/server/test/kit.ts';
import { adb, device, done, fix, fresh, limit, MAIN, notes, ok, page, PKG, sh, shot, sleep, slow, tap } from './droid.ts';

const OUT = process.argv[2] ?? '.', API = 'http://127.0.0.1:8787'; limit(slow > 1 ? 6 : 4, OUT);
await adb('reverse', 'tcp:8787', 'tcp:8787'); await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; settings put system screen_off_timeout 600000');
await fresh(); await fix(BASE[0], BASE[1]); await sleep(2500); await sh(`am start -W -n ${MAIN}`);
let d = await device(), p = await page(d);
await p.getByRole('button', { name: 'Jugar como invitado' }).click(); await p.getByLabel('Nombre').fill('Droide'); await p.getByLabel('Año de nacimiento').fill('2000'); await p.getByRole('button', { name: 'Crear jugador' }).click(); await p.getByRole('button', { name: 'Ya la he guardado' }).click(); await sleep(800);
const plug = <T>(m: string, a: object = {}): Promise<T> => p.evaluate(([k, x]) => (window as any).Capacitor.Plugins.Tracker[k as string](x), [m, a] as const) as Promise<T>;

console.log('status', await plug('status'));
// Locate button: our explanation, the system's question and then the map moves.
await p.getByRole('button', { name: 'Ir a mí' }).click(); await p.getByText('Sigilo necesita tu ubicación').waitFor(); await p.getByRole('button', { name: 'Continuar' }).click(); await tap(/permission_allow_foreground_only/); await sleep(5000); await shot(`${OUT}/c1.png`); console.log('here', await plug('here'), 'status', await plug('status'));

// Compass: the emulator's magnetic field turned by hand.
const heads = async (field: string): Promise<{ h: number; pitch: number; acc: number } | null> => { await adb('emu', 'sensor', 'set', 'acceleration', '0:0:9.81'); await adb('emu', 'sensor', 'set', 'magnetic-field', field); return p.evaluate(async () => { const T = (window as any).Capacitor.Plugins.Tracker; let last: any = null; const l = await T.addListener('heading', (x: any) => { last = x; }); await T.heading({ on: true }); /* until it holds still */ for (let i = 0, was = NaN; i < 14; i++) { await new Promise((r) => setTimeout(r, 800)); if (i > 2 && last && Math.abs(last.h - was) < 0.5) break; was = last?.h ?? NaN; } await T.heading({ on: false }); await l.remove(); return last && { h: Math.round(last.h), pitch: Math.round(last.pitch), acc: Math.round(last.acc), m: last.m.map((v: number) => Math.round(v * 100) / 100) }; }); };
const n = await heads('0:22:-40'), e = await heads('-22:0:-40'); console.log('  north', n, 'east', e); ok(n && Math.min(n.h, 360 - n.h) < 15, 'the compass points north'); ok(e && Math.abs(e.h - 90) < 15, 'and east');

// Cameras and microphone inside the app's page.
const media = p.evaluate(async () => { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: true }); const v = document.createElement('video'); v.srcObject = s; v.muted = true; await v.play(); await new Promise((r) => setTimeout(r, 800)); const o = { w: v.videoWidth, h: v.videoHeight, a: s.getAudioTracks().length }; s.getTracks().forEach((t) => t.stop()); return o; });
await tap(/permission_allow_foreground_only/); await tap(/permission_allow_foreground_only/); const cam = await media; ok(cam.w > 0 && cam.a === 1, 'camera and microphone', cam); const front = await p.evaluate(async () => { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }), t = s.getVideoTracks()[0]!, f = t.getSettings().facingMode; t.stop(); return f; }).catch((x) => String(x)); console.log('  front camera', front); console.log('  recorder', await p.evaluate(() => ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].filter((x) => MediaRecorder.isTypeSupported(x))));

// Voice: at least it must not break when there is none.
await plug('speak', { text: 'Ping en diez segundos', lang: 'es' }); await sleep(1500); console.log('  voice', (await sh('dumpsys audio | grep -i "io.github.vicstyless" | tail -2')).slice(0, 300));

// A friend writes with the app closed.
const me = await p.evaluate(async () => { const r = await fetch('http://localhost:8787/api/me', { headers: { authorization: `Bearer ${(await (window as any).Capacitor.Plugins.Preferences.get({ key: 'tok' })).value}` } }); return r.json(); });
const f = await new Phone(API, 'Vega').signup(); await f.ok('POST', `/api/friends/${me.id}`); await sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await d.close(); await sh('input keyevent KEYCODE_HOME'); await sleep(800); const task = new RegExp(`taskId=(\\d+)[^\\n]*${PKG}/`).exec(await sh('am stack list'))?.[1]; await sh(`am stack remove ${task}`); await sleep(1500);
console.log('  job', await sh(`cmd jobscheduler run -f ${PKG} 7`)); await sleep(4000); ok((await notes()).join().includes('Vega: Quiere ser tu amigo'), 'tells a friend request with the app closed', await notes()); await sh(`cmd jobscheduler run -f ${PKG} 7`); await sleep(2500); ok((await notes()).length === 1, 'and only once');
await sh(`am start -W -n ${MAIN}`); await sleep(5000); ok((await notes()).length === 0, 'and it goes away when the app opens');

// How smooth it is, on the emulator's borrowed graphics.
d = await device(); p = await page(d); await sleep(3000); console.log('  frames per second', await p.evaluate(() => new Promise((r) => { let k = 0; const t = performance.now(), f = (): void => { k++; if (performance.now() - t > 3000) r(Math.round(k / 3)); else requestAnimationFrame(f); }; f(); }))); await shot(`${OUT}/c2.png`);
await d.close(); done();
