import { dest, gpsAt, gpsUpdate, quality, type Fix, type GpsState, type LngLat, type Quality, type RawFix } from '@sigilo/core';
import { hasTracker, isNative, Tracker } from './native.ts';
import { SERVER, sendFix, serverNow } from './net.ts';
import { getLang, L } from './i18n.ts';

/**
 * Positions, from the phone's own service when there is one and from the browser otherwise. Runs
 * only while there is a match. The same filter as the server smooths what you see of yourself.
 */
export interface GpsInfo { on: boolean; state: 'idle' | 'wait' | 'ok' | 'denied' | 'off'; fix: Fix | null; q: Quality; heading: number | null; coarse: boolean }
let info: GpsInfo = { on: false, state: 'idle', fix: null, q: 'lost', heading: null, coarse: false };
const subs = new Set<() => void>(); const emit = (x: Partial<GpsInfo>): void => { info = { ...info, ...x }; for (const f of subs) f(); };
export const gpsInfo = (): GpsInfo => info; export const onGps = (f: () => void): (() => void) => { subs.add(f); return () => subs.delete(f); };
let st: GpsState | null = null, watch = 0, last = 0, dog = 0, still = false, unsub: (() => void)[] = [], sim: { at: LngLat; go: LngLat | null; keys: Set<string>; t: number } | null = null;

function take(f: RawFix, forward: boolean): void { last = Date.now(); const r = gpsUpdate(st, f); st = r.s; if (forward) sendFix(f); emit({ state: 'ok', fix: gpsAt(st), q: quality(gpsAt(st), serverNow()), coarse: f.acc > 500 }); }
/** Browsers on Android measure height from the ellipsoid; Safari, from the sea. */
const ell = /Android/.test(navigator.userAgent);
const fromWeb = (p: GeolocationPosition): void => { const c = p.coords; take({ lat: c.latitude, lng: c.longitude, acc: c.accuracy, t: Math.min(serverNow(), p.timestamp + (serverNow() - Date.now())), alt: c.altitude, ...(ell && { ell }), altAcc: c.altitudeAccuracy, spd: c.speed, hdg: c.heading, still }, true); };
const failWeb = (e: GeolocationPositionError): void => { if (e.code === e.PERMISSION_DENIED) emit({ state: 'denied' }); else if (Date.now() - last > 20_000) emit({ state: 'off' }); };
const OPT: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 };
function webWatch(): void { if (watch) navigator.geolocation.clearWatch(watch); watch = navigator.geolocation.watchPosition(fromWeb, failWeb, OPT); }

/** Tells real rest from slow walking by how much the phone shakes. */
function motion(): () => void {
  let m = 9.8, v = 0, since = 0; const h = (e: DeviceMotionEvent): void => { const a = e.accelerationIncludingGravity; if (a?.x == null) return; const g = Math.hypot(a.x, a.y ?? 0, a.z ?? 0); m += 0.05 * (g - m); v += 0.05 * ((g - m) ** 2 - v); const t = Date.now(); if (v > 0.09) since = 0; else since ||= t; still = !!since && t - since > 4000; };
  window.addEventListener('devicemotion', h); return () => { window.removeEventListener('devicemotion', h); still = false; };
}
/** Compass: iOS gives true heading, Android the absolute orientation event. */
export function compass(): () => void {
  if (hasTracker) { const l = Tracker.addListener('heading', (x) => emit({ heading: x.h })); void Tracker.heading({ on: true }).catch(() => {}); return () => { void l.then((s) => s.remove()); void Tracker.heading({ on: false }).catch(() => {}); }; }
  const h = (e: Event): void => { const o = e as DeviceOrientationEvent & { webkitCompassHeading?: number }; const a = o.webkitCompassHeading ?? (o.absolute && o.alpha != null ? 360 - o.alpha : null); if (a != null) emit({ heading: (a + (screen.orientation?.angle ?? 0) + 360) % 360 }); };
  const n = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'; window.addEventListener(n, h); return () => window.removeEventListener(n, h);
}
/** iOS only shows the motion prompt after a tap. */
export async function askMotion(): Promise<void> { if (!isNative) for (const c of [window.DeviceMotionEvent, window.DeviceOrientationEvent] as unknown as { requestPermission?: () => Promise<string> }[]) try { await c?.requestPermission?.(); } catch { /* refused */ } }

let mine = '', aloud = false, turn = 0, explain = async (): Promise<boolean> => true;
/** Why the phone is about to ask for the location, in our own words and before it does. */
export const onAskGps = (f: () => Promise<boolean>): void => { explain = f; };
const allowed = async (): Promise<boolean> => (await Tracker.status()).perm !== 'prompt' || explain();
async function native(): Promise<void> { const r = await Tracker.start({ url: `${SERVER}/api/track`, key: mine, title: 'Sigilo', text: L('Partida en marcha', 'Match in progress'), channel: L('Partida en curso', 'Match in progress'), lang: getLang(), voice: aloud }); emit({ coarse: !r.precise }); }
/** Whether the phone reads warnings aloud with the screen off. */
export function gpsVoice(on: boolean): void { if (aloud === on) return; aloud = on; if (hasTracker && info.on) void native().catch(() => {}); }
export async function startGps(key: string): Promise<void> {
  if (info.on) return; const me = ++turn; emit({ on: true, state: 'wait' }); last = Date.now();
  if (sim) { const tick = (): void => { if (!sim) return; const dt = 0.5; let x = 0, y = 0; if (sim.keys.has('ArrowUp')) y = 1; if (sim.keys.has('ArrowDown')) y = -1; if (sim.keys.has('ArrowRight')) x = 1; if (sim.keys.has('ArrowLeft')) x = -1; const mv = x || y; if (mv) sim.at = dest(sim.at, (Math.atan2(x, y) * 180) / Math.PI, 3 * dt); take({ lng: sim.at[0], lat: sim.at[1], acc: 5, t: serverNow(), still: !mv, spd: mv ? 3 : 0, alt: 650, altAcc: 4 }, true); }; const i = setInterval(tick, 500); unsub.push(() => clearInterval(i)); return; }
  if (hasTracker) {
    const l = Tracker.addListener('fix', (f) => take({ ...f, t: f.t + (serverNow() - Date.now()) }, true)); unsub.push(() => void l.then((s) => s.remove())); mine = key;
    try { const yes = await allowed(); if (me !== turn) return; if (yes) await native(); else emit({ state: 'denied' }); } catch (e) { if (me === turn) emit({ state: /denied/i.test(String(e)) ? 'denied' : 'off' }); } if (me !== turn) return;
  } else { unsub.push(motion()); webWatch(); }
  // Some browsers only speak when you move, and some systems simply stop. Ask for a position before the match thinks you are lost, and start over if there is still nothing.
  let asking = false; dog = window.setInterval(() => {
    const gap = Date.now() - last; if (gap < 5000) return; if (gap > 14_000) emit({ q: 'lost' }); if (hasTracker || document.visibilityState !== 'visible') return; if (gap > 16_000) webWatch(); if (asking) return; asking = true;
    navigator.geolocation.getCurrentPosition((p) => { asking = false; if (info.on) fromWeb(p); }, (e) => { asking = false; if (info.on) failWeb(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
  }, 2500);
}
export function stopGps(): void { if (!info.on) return; turn++; clearInterval(dog); if (watch) { navigator.geolocation.clearWatch(watch); watch = 0; } for (const f of unsub) f(); unsub = []; if (hasTracker) void Tracker.stop().catch(() => {}); st = null; emit({ on: false, state: 'idle', q: 'lost' }); }
export async function retryGps(): Promise<void> { if (hasTracker) { await Tracker.ask({ what: 'location' }); if (info.on) await native().then(() => { if (info.state === 'denied') emit({ state: 'wait' }); }, () => {}); } else webWatch(); }

/** One position now, for drawing the zone before there is a match. */
export async function spot(): Promise<{ at: LngLat; acc: number }> {
  if (sim) return { at: sim.at, acc: 5 }; if (info.fix && Date.now() - last < 30_000) return { at: [info.fix.lng, info.fix.lat], acc: info.fix.acc };
  if (hasTracker) { if (!(await allowed())) throw new Error('denied'); const r = await Tracker.here(); return { at: [r.lng, r.lat], acc: r.acc }; }
  return new Promise((ok, no) => navigator.geolocation.getCurrentPosition((p) => ok({ at: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy }), no, { enableHighAccuracy: true, maximumAge: 20_000, timeout: 12_000 }));
}
export const here = async (): Promise<LngLat> => (await spot()).at;
/** Fake walking with the arrow keys, only on this computer. */
const q = new URLSearchParams(location.search).get('sim');
if (q && !isNative && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { const [lat = 41.3881, lng = 2.1874] = q.split(',').map(Number); sim = { at: [lng, lat], go: null, keys: new Set(), t: 0 }; addEventListener('keydown', (e) => sim!.keys.add(e.key)); addEventListener('keyup', (e) => sim!.keys.delete(e.key)); (window as unknown as { __sim: unknown }).__sim = (la: number, lo: number) => { sim!.at = [lo, la]; }; }
