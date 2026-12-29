import { useEffect, useRef, useState } from 'react';
import type { View } from '@sigilo/core';
import { frame, hold } from '../lib/camera.ts';
import { compass, gpsInfo, gpsVoice, onGps, startGps, stopGps } from '../lib/gps.ts';
import { awake, beatTap, onVisible } from '../lib/native.ts';
import { act, onBinary, send, sendBin } from '../lib/net.ts';
import { geiger, heart } from '../lib/sound.ts';
import { matchNow, useStore } from '../lib/store.ts';
import { withStage } from '../map/host.ts';
import { matchWorld, type Extra } from './world.ts';

/** Seconds and fractions are never counted here: this only repaints what the match clock says. */
export function useTick(ms = 250): number { const [, set] = useState(0); useEffect(() => { const i = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(i); }, [ms]); return matchNow(); }

/** Keeps the map in step with the match, a few times per second. */
export function useMatchMap(v: View, x: Extra, on: boolean): void {
  const ref = useRef({ v, x }); ref.current = { v, x };
  useEffect(() => { if (!on) return; const draw = (): void => withStage((s) => { s.heading = gpsInfo().heading; s.update(matchWorld(ref.current.v, ref.current.x)); }); draw(); const i = setInterval(draw, 700), off = onGps(draw); return () => { clearInterval(i); off(); }; }, [on]);
  useEffect(() => { if (on) withStage((s) => s.update(matchWorld(v, x))); }, [v, x, on]);
  const emotes = useStore((s) => s.emotes), seen = useRef(0); useEffect(() => { for (const [id, e] of Object.entries(emotes)) if (e.t > seen.current) withStage((s) => s.emote(id, e.x)); seen.current = Date.now(); }, [emotes]);
}
/** GPS, compass and screen: on while the match needs them and off the moment it does not. */
export function useSenses(v: View): void {
  const track = useStore((s) => s.track), idle = v.phase === 'ended' || (v.phase !== 'lobby' && (v.me.team === 'spectator' || !!v.players.find((p) => p.id === v.me.id)?.remote));
  useEffect(() => { if (!track || idle) { stopGps(); return; } void startGps(track); return stopGps; }, [track, idle]);
  const loud = useStore((s) => s.prefs.voice); useEffect(() => gpsVoice(loud), [loud]);
  useEffect(() => { awake(!idle); return () => awake(false); }, [idle]);
  useEffect(() => { if (idle) return; let off = compass(); const vis = onVisible((on) => { off(); off = on ? compass() : () => {}; }); return () => { vis(); off(); }; }, [idle]);
}
/** The closer the danger, the faster the heart. It works in the pocket too. */
export function useHeartbeat(level: number): void { useEffect(() => { if (!level) return; const beat = (): void => { heart(level / 4); beatTap(level > 2); if (level > 1) setTimeout(() => beatTap(false), 170); }, i = setInterval(beat, [0, 1700, 1150, 800, 520][level]); beat(); return () => clearInterval(i); }, [level]); }
/** Clicks like a Geiger counter: more clicks, less distance. */
export function useGeiger(level: number | undefined): void { useEffect(() => { if (level == null || level < 1) return; let on = true, t = 0; const f = (): void => { if (!on) return; geiger(); t = window.setTimeout(f, [0, 1500, 800, 340, 130][level]! * (0.5 + Math.random())); }; f(); return () => { on = false; clearTimeout(t); }; }, [level]); }

/** Watches how much the phone shakes. `hit` fires on a sharp knock, as when two phones meet. */
export function onMotion(f: (shake: number, hit: boolean) => void): () => void {
  let g = 9.8, v = 0, last = 0; const h = (e: DeviceMotionEvent): void => { const a = e.accelerationIncludingGravity; if (a?.x == null) return; const m = Math.hypot(a.x, a.y ?? 0, a.z ?? 0), d = m - g; g += 0.08 * d; v += 0.12 * (d * d - v); const now = Date.now(), hit = Math.abs(d) > 13 && now - last > 900; if (hit) last = now; f(Math.sqrt(v), hit); };
  addEventListener('devicemotion', h); return () => removeEventListener('devicemotion', h);
}
/** Red light: moving the phone gives you away, not the GPS, which wobbles by itself. */
export function useStill(v: View): void {
  const red = v.mode === 'redlight' && v.phase === 'playing' && v.me.team === 'hider' && v.me.status === 'active' ? v.mode2.red : undefined, from = red?.from ?? 0, to = red?.to ?? 0;
  useEffect(() => { if (!from) return; let told = false, over = 0; return onMotion((shake) => { const n = matchNow(); if (told || n < from || n > to) { over = 0; return; } over = shake > 0.55 ? over + 1 : 0; if (over > 8) { told = true; void act({ k: 'moved' }); } }); }, [from, to]);
}
/** Silence: only one number per second ever leaves the microphone, and it stays on the phone unless it is loud. */
export function useMic(v: View): { lvl: number; err: boolean } {
  const on = v.mode === 'silence' && v.phase === 'playing' && v.me.team === 'hider' && v.me.status === 'active', sens = v.cfg.noise, [s, set] = useState({ lvl: 0, err: false });
  useEffect(() => {
    if (!on) return; let st: MediaStream | null = null, cx: AudioContext | null = null, live = true, i = 0, wait = 0;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((m) => {
      if (!live) { m.getTracks().forEach((t) => t.stop()); return; } st = m; cx = new AudioContext(); const an = cx.createAnalyser(); an.fftSize = 1024; cx.createMediaStreamSource(m).connect(an); const b = new Float32Array(1024); let k = 0;
      i = window.setInterval(() => { an.getFloatTimeDomainData(b); let e = 0; for (const x of b) e += x * x; const db = 20 * Math.log10(Math.sqrt(e / b.length) + 1e-6), lvl = Math.min(1, Math.max(0, (db + 62) / 50)); k = Math.max(lvl, k * 0.86); set({ lvl: k, err: false }); const lim = 0.95 - sens * 0.11; if (lvl > lim && Date.now() > wait) { wait = Date.now() + 8200; void act({ k: 'noise', lvl: Math.min(1, (lvl - lim) / (1 - lim)) }); } }, 90);
    }, () => set({ lvl: 0, err: true }));
    return () => { live = false; clearInterval(i); st?.getTracks().forEach((t) => t.stop()); void cx?.close(); };
  }, [on, sens]); return s;
}

/* ---------- live cameras ---------- */
let mine: { stop: () => void } | null = null;
export function startCam(face: boolean): Promise<boolean> {
  stopCam(); const v = document.createElement('video'), c = document.createElement('canvas'); v.muted = true; v.playsInline = true; let q = 0.55, busy = false, live = false, told = false;
  return new Promise((ok) => {
    const off = hold(face ? 'user' : 'environment', (st) => { live = !!st; if (!st) return; v.srcObject = st; void v.play().catch(() => {}); if (!told) { told = true; send({ k: 'cam', on: true, face }); ok(true); } }, () => me.stop(), 640, 480);
    // Small pictures and a quality that adapts: about 200 kbit/s, enough to recognise a place.
    const i = window.setInterval(() => { if (busy || !live || !v.videoWidth || document.visibilityState !== 'visible') return; frame(v, 300, c); busy = true; c.toBlob((b) => { busy = false; if (!b) return; if (b.size > 24_000) q = Math.max(0.25, q - 0.06); else if (b.size < 12_000) q = Math.min(0.7, q + 0.03); void b.arrayBuffer().then((a) => { const o = new Uint8Array(a.byteLength + 1); o[0] = 1; o.set(new Uint8Array(a), 1); sendBin(o); }); }, 'image/jpeg', q); }, 150);
    const me = { stop: (): void => { clearInterval(i); off(); v.srcObject = null; if (told) send({ k: 'cam', on: false }); told = false; if (mine === me) mine = null; ok(false); } }; mine = me;
  });
}
export function stopCam(): void { mine?.stop(); }
export const camOn = (): boolean => !!mine;
const dec = new TextDecoder(), views = new Map<string, Set<HTMLCanvasElement>>(), seenAt = new Map<string, number>();
/** Pictures only arrive from the people the rules let you see. */
export const camFresh = (id: string): boolean => Date.now() - (seenAt.get(id) ?? 0) < 2500;
/** Shows somebody's camera on a canvas, besides the screen that floats over them on the map. */
export function useCam(id: string): React.RefObject<HTMLCanvasElement | null> { const ref = useRef<HTMLCanvasElement>(null); useEffect(() => { const c = ref.current; if (!c) return; const s = views.get(id) ?? new Set(); s.add(c); views.set(id, s); return () => { s.delete(c); }; }, [id]); return ref; }
export function useCams(ids: string[]): void {
  const key = ids.join(); useEffect(() => { send({ k: 'watch', who: key ? key.split(',') : [] }); }, [key]);
  useEffect(() => onBinary((b) => { if (b[0] !== 1) return; const n = b[1]!, id = dec.decode(b.subarray(2, 2 + n)); seenAt.set(id, Date.now()); void createImageBitmap(new Blob([b.slice(2 + n)], { type: 'image/jpeg' })).then((m) => { for (const c of views.get(id) ?? []) { c.width = m.width; c.height = m.height; c.getContext('2d')?.drawImage(m, 0, 0); } withStage((s) => s.camera(id, m)); }, () => {}); }), []);
}
