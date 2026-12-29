import { PROTOCOL, type Act, type ActResult, type RawFix, type ToClient, type ToServer } from '@sigilo/core';
import { getLang } from './i18n.ts';
import { isNative } from './native.ts';

export const SERVER = (import.meta.env.VITE_SERVER as string | undefined)?.replace(/\/$/, '') || (isNative ? 'https://sigilo.fly.dev' : location.origin);
export class ApiError extends Error { readonly status: number; constructor(tag: string, status: number) { super(tag); this.status = status; } }
export const media = (id?: string | null): string => (id ? `${SERVER}/m/${id}` : '');

let tok = ''; export const setToken = (t: string): void => { tok = t; }; export const getToken = (): string => tok;
let onAuth = (): void => {}; export const whenLoggedOut = (f: () => void): void => { onAuth = f; };

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, ms = 20_000): Promise<T> {
  const raw = body instanceof Blob || body instanceof ArrayBuffer || body instanceof Uint8Array; let r: Response;
  try { r = await fetch(SERVER + path, { method, signal: AbortSignal.timeout(ms), headers: { ...(tok && { authorization: `Bearer ${tok}` }), ...(body !== undefined && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }) }, ...(body !== undefined && { body: raw ? (body as BodyInit) : JSON.stringify(body) }) }); } catch { throw new ApiError('offline', 0); }
  const x = (await r.json().catch(() => undefined)) as (T & { e?: string }) | null | undefined;
  // The sign-in page of a public wifi answers 200 with HTML. That is not our server.
  if (r.ok && x === undefined) throw new ApiError('offline', 0);
  if (!r.ok) { if (r.status === 401 && tok) onAuth(); throw new ApiError(x?.e ?? 'server', r.status); }
  return x as T;
}
export const get = <T = unknown>(p: string): Promise<T> => api<T>('GET', p);
export const post = <T = unknown>(p: string, b: unknown = {}): Promise<T> => api<T>('POST', p, b);
export const upload = (kind: 'img' | 'voice' | 'walkie' | 'snap' | 'scan', b: Blob | Uint8Array): Promise<{ id: string }> => api('POST', `/api/media?k=${kind}`, b, 60_000);

/* ---------- live connection ---------- */
type Listener = (m: ToClient) => void;
let ws: WebSocket | null = null, up = false, wanted = false, tries = 0, timer = 0, seen = 0, seq = 0;
let offset = 0, best = 1e9; // server clock minus this phone's clock
const subs = new Set<Listener>(), bins = new Set<(b: Uint8Array) => void>(), states = new Set<(on: boolean) => void>(), waiting = new Map<string, { a: Act; done: (r: ActResult) => void; t: number }>();
export const serverNow = (): number => Date.now() + offset;
export const online = (): boolean => up;
export const onMessage = (f: Listener): (() => void) => { subs.add(f); return () => subs.delete(f); };
export const onBinary = (f: (b: Uint8Array) => void): (() => void) => { bins.add(f); return () => bins.delete(f); };
export const onState = (f: (on: boolean) => void): (() => void) => { states.add(f); return () => states.delete(f); };
const mark = (on: boolean): void => { if (on !== up) { up = on; for (const f of states) f(on); } };
export const send = (m: ToServer): boolean => { if (!up || ws?.readyState !== 1) return false; ws.send(JSON.stringify(m)); return true; };
export const sendBin = (b: Uint8Array): boolean => { if (!up || ws?.readyState !== 1 || ws.bufferedAmount > 120_000) return false; ws.send(b as Uint8Array<ArrayBuffer>); return true; };
const sync = (): void => { send({ k: 'clock', c: Date.now() }); };

export function connect(): void {
  wanted = true; if (ws || !tok) return; clearTimeout(timer);
  const s = new WebSocket(`${SERVER.replace(/^http/, 'ws')}/ws`); s.binaryType = 'arraybuffer'; ws = s;
  const late = setTimeout(() => s.close(), 12_000);
  s.onopen = () => { s.send(JSON.stringify({ k: 'hello', tok, v: PROTOCOL, lang: getLang(), tz: -new Date().getTimezoneOffset() } satisfies ToServer)); };
  s.onmessage = (e) => {
    seen = Date.now(); if (e.data instanceof ArrayBuffer) { const b = new Uint8Array(e.data); for (const f of bins) f(b); return; }
    const m = JSON.parse(e.data as string) as ToClient;
    if (m.k === 'hi') { clearTimeout(late); tries = 0; best = 1e9; if (Math.abs(offset) < 1) offset = m.now - Date.now(); mark(true); for (let i = 0; i < 4; i++) setTimeout(sync, i * 350); for (const [cid, w] of waiting) send({ k: 'act', cid, a: w.a }); }
    // The fastest round trip gives the best clock.
    if (m.k === 'clock') { const rtt = Date.now() - m.c; if (rtt < best + 15) { best = Math.min(best, rtt); offset = m.s + rtt / 2 - Date.now(); } return; }
    if (m.k === 'res') { const w = waiting.get(m.cid); waiting.delete(m.cid); w?.done(m.r); return; }
    for (const f of subs) f(m);
  };
  s.onclose = (e) => { clearTimeout(late); if (ws !== s) return; ws = null; mark(false); if (e.code === 4003) { onAuth(); return; } if (e.code === 4001) { for (const f of subs) f({ k: 'err', e: 'update' }); return; } if (wanted) timer = window.setTimeout(connect, Math.min(15_000, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6)); };
  s.onerror = () => s.close();
}
export function disconnect(): void { wanted = false; clearTimeout(timer); const s = ws; ws = null; s?.close(); mark(false); waiting.clear(); }
const nudge = (): void => { if (!wanted) return; if (!ws) { tries = 0; clearTimeout(timer); connect(); } else if (Date.now() - seen > 12_000) { const s = ws; ws = null; mark(false); s.onclose = null; s.close(); connect(); } else sync(); };
window.addEventListener('online', nudge); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') nudge(); });
// A dead mobile connection looks open for minutes: if nothing arrives, start over.
setInterval(() => { if (wanted && up && Date.now() - seen > 15_000) { sync(); setTimeout(() => { if (Date.now() - seen > 18_000) nudge(); }, 4000); } for (const [cid, w] of waiting) if (Date.now() - w.t > 20_000) { waiting.delete(cid); w.done({ ok: false, err: 'late' }); } }, 5000);
setInterval(() => { if (up && document.visibilityState === 'visible') { best += 8; sync(); } }, 30_000);

/** Sends an action. It carries its own id, so repeating it after a cut never runs it twice. */
export function act(a: Act): Promise<ActResult> { const cid = `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`; return new Promise((done) => { waiting.set(cid, { a, done, t: Date.now() }); send({ k: 'act', cid, a }); }); }

let queue: RawFix[] = [];
/** Positions wait here while there is no coverage and leave in order. */
export function sendFix(f: RawFix): void { queue.push(f); if (queue.length > 240) queue = queue.filter((_, i) => i % 2 === 0 || i > 200); if (up) { while (queue.length) if (!send({ k: 'fix', f: queue.splice(0, 50) })) break; } }
export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
