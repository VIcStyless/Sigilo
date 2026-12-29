import { create } from 'zustand';
import { LIMITS } from '@sigilo/core';
import { hold, type CamErr, type Side } from './camera.ts';
import { api, ApiError, onState } from './net.ts';

/**
 * Records what a player sees, only while they want it. The film is cut into pieces of a few seconds
 * that play on their own: each one is kept on the phone until the server has it, so a dead battery,
 * a closed app or a street without coverage lose a few seconds at most.
 */
interface Piece { key: string; ref: string; who: string; t: number; d: number; side: 'back' | 'front'; snd: boolean; wait: boolean; at: number; blob: Blob }
export type PovErr = CamErr | 'full' | 'space' | 'none';
export interface Rec { ref: string; side: Side; snd: boolean; since: number; rolling: boolean; secs: number }
interface PovState { rec: Rec | null; err: PovErr | null; left: Record<string, { n: number; bytes: number; wait: boolean }>; sent: Record<string, number>; sending: boolean }
export const usePov = create<PovState>()(() => ({ rec: null, err: null, left: {}, sent: {}, sending: false })); const set = usePov.setState;

/* ---------- what is still on this phone ---------- */
const mem = new Map<string, Piece>(); let base: Promise<IDBDatabase | null> | null = null;
const db = (): Promise<IDBDatabase | null> => (base ??= new Promise((ok) => { try { const r = indexedDB.open('sigilo', 1); r.onupgradeneeded = () => { r.result.createObjectStore('povs', { keyPath: 'key' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null); } catch { ok(null); } }));
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> { const d = await db(); if (!d) return null; return new Promise((ok, no) => { const tx = d.transaction('povs', mode), r = f(tx.objectStore('povs')); tx.oncomplete = () => ok(r.result); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); }); }
const all = async (): Promise<Piece[]> => [...((await store('readonly', (s) => s.getAll() as IDBRequest<Piece[]>)) ?? []), ...mem.values()].sort((a, b) => a.at - b.at);
const keep = async (p: Piece): Promise<void> => { if ((await store('readwrite', (s) => s.put(p))) == null) mem.set(p.key, p); }, drop = async (k: string): Promise<void> => { mem.delete(k); await store('readwrite', (s) => s.delete(k)); };
let who = '';
async function count(): Promise<void> { const left: PovState['left'] = {}; for (const p of await all()) { if (p.who !== who) continue; const l = (left[p.ref] ??= { n: 0, bytes: 0, wait: false }); l.n++; l.bytes += p.blob.size; l.wait ||= p.wait; } set({ left }); }

/* ---------- sending ---------- */
let going = false, later = 0;
async function pump(): Promise<void> {
  if (going || !who) return; going = true; clearTimeout(later); let again = 0;
  try {
    for (;;) {
      const p = (await all()).find((q) => q.who === who && !q.wait); if (!p) break; set({ sending: true });
      if (Date.now() - p.at > 7 * 864e5) { await drop(p.key); continue; }
      try { await api('POST', `/api/pov/${p.ref}?t=${p.t}&d=${p.d}&s=${p.side}&a=${p.snd ? 1 : 0}`, p.blob, 120_000); await drop(p.key); set((s) => ({ sent: { ...s.sent, [p.ref]: (s.sent[p.ref] ?? 0) + 1 } })); }
      catch (e) {
        const st = e instanceof ApiError ? e.status : 0; if (st === 507) { set({ err: 'full' }); stopPov(); for (const q of await all()) if (q.ref === p.ref) await drop(q.key); } else if (st === 400 || st === 403 || st === 413 || st === 415) await drop(p.key); else { again = st === 429 ? 5000 : 12_000; break; }
      }
      await count();
    }
  } finally { going = false; set({ sending: false }); await count(); if (again) later = window.setTimeout(() => void pump(), again); }
}
/** Says whose pieces may be sent from now on, and sends whatever was left from the last time. */
export function povUser(id: string | null): void { who = id ?? ''; if (!id) stopPov(); void count().then(pump); }
onState((on) => { if (on) void pump(); });
/** Pieces that were waiting for the player to say yes. */
export async function povSend(ref: string): Promise<void> { for (const p of await all()) if (p.ref === ref && p.wait) await keep({ ...p, wait: false }); await count(); void pump(); }
export async function povForget(ref: string): Promise<void> { for (const p of await all()) if (p.ref === ref) await drop(p.key); await count(); }

/* ---------- recording ---------- */
const BITS = 560_000; let LEN = 10_000;
const KINDS = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];
export const canRecord = (): boolean => typeof MediaRecorder !== 'undefined' && KINDS.some((k) => MediaRecorder.isTypeSupported(k));
interface Run { o: PovAsk; off: () => void; cam: MediaStream | null; mic: MediaStream | null; mr: MediaRecorder | null; end: (() => void) | null; cut: number; paused: boolean; done: number; from: number }
export interface PovAsk { ref: string; side: Side; snd: boolean; wait: boolean; clock: () => number }
let run: Run | null = null;
function begin(r: Run): void {
  if (run !== r || !r.cam || r.mr || r.paused || document.visibilityState !== 'visible' || !r.cam.getVideoTracks().some((t) => t.readyState === 'live')) return;
  const snd = !!r.mic?.getAudioTracks().some((t) => t.readyState === 'live'), kind = KINDS.find((k) => MediaRecorder.isTypeSupported(k) && (snd || !/mp4a|opus/.test(k)))!, parts: Blob[] = [], t = Math.max(1, Math.round(r.o.clock())), t0 = performance.now(), { ref, side, wait } = r.o; let d = 0, mr: MediaRecorder;
  try { mr = new MediaRecorder(new MediaStream([...r.cam.getVideoTracks(), ...(snd ? r.mic!.getAudioTracks() : [])]), { mimeType: kind, videoBitsPerSecond: BITS, audioBitsPerSecond: 32_000 }); mr.start(); } catch { set({ err: 'none' }); stopPov(); return; }
  mr.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; mr.onerror = () => r.end?.();
  mr.onstop = () => {
    const blob = new Blob(parts, { type: kind.split(';')[0]! }); if (d < 700 || blob.size < 500) return; if (blob.size > LIMITS.pov * 0.7) LEN = Math.max(3000, LEN * 0.6); if (blob.size > LIMITS.pov) return;
    void keep({ key: `${ref}:${who}:${t}`, ref, who, t, d, side: side === 'user' ? 'front' : 'back', snd, wait, at: Date.now(), blob }).then(count, () => { set({ err: 'space' }); stopPov(); }).then(() => pump());
  };
  r.mr = mr; r.from = t0; r.end = () => { if (r.mr !== mr) return; d = Math.round(performance.now() - t0); r.done += d; r.mr = null; r.end = null; clearTimeout(r.cut); if (mr.state !== 'inactive') mr.stop(); show(); }; r.cut = window.setTimeout(() => { r.end?.(); begin(r); }, LEN); show();
}
const show = (): void => { set((s) => ({ rec: run ? { ref: run.o.ref, side: run.o.side, snd: !!run.mic, since: s.rec?.since ?? Date.now(), rolling: !!run.mr, secs: Math.round(run.done / 1000) } : null })); };
/** Seconds recorded, counting the piece in progress. */
export const povSecs = (): number => (run ? Math.round((run.done + (run.mr ? performance.now() - run.from : 0)) / 1000) : 0);
export async function startPov(o: PovAsk): Promise<boolean> {
  stopPov(); if (!canRecord()) { set({ err: 'none' }); return false; } set({ err: null }); const r: Run = { o, off: () => {}, cam: null, mic: null, mr: null, end: null, cut: 0, paused: false, done: 0, from: 0 }; run = r;
  if (o.snd) r.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }).catch(() => null); if (run !== r) { r.mic?.getTracks().forEach((t) => t.stop()); return false; }
  return new Promise((ok) => { r.off = hold(o.side, (s) => { r.end?.(); r.cam = s; if (s) { begin(r); ok(true); } }, (e) => { set({ err: e }); ok(false); if (run === r) stopPov(); }, 854, 480); show(); });
}
export function stopPov(): void { const r = run; if (!r) return; run = null; r.end?.(); r.off(); r.mic?.getTracks().forEach((t) => t.stop()); set({ rec: null }); }
/** The other camera, without losing what is already recorded. */
export async function flipPov(): Promise<void> { const r = run; if (!r) return; const done = r.done + (r.mr ? performance.now() - r.from : 0), o: PovAsk = { ...r.o, side: r.o.side === 'user' ? 'environment' : 'user' }; if (await startPov(o)) { if (run) run.done = done; show(); } }
export function pausePov(on: boolean): void { const r = run; if (!r || r.paused === on) return; r.paused = on; if (on) r.end?.(); else begin(r); }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!run) return; if (document.visibilityState === 'visible') begin(run); else run.end?.(); });
