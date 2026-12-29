import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { dest, PROTOCOL, type Act, type ActResult, type Ev, type LngLat, type ToClient, type ToServer, type View } from '@sigilo/core';
import { build, type App } from '../src/app.ts';
import { env, type Env } from '../src/env.ts';

export const BASE: LngLat = [2.1874, 41.3881];
export interface Rig { app: App; url: string; dir: string; stop(): Promise<void> }
export async function serve(over: Partial<Env> = {}, dir = mkdtempSync(join(tmpdir(), 'sigilo-'))): Promise<Rig> {
  const app = await build(env({ data: dir, web: join(dir, 'web'), groqKey: '', smtp: { host: '127.0.0.1', port: 1, user: '', pass: '', from: '' }, admins: [], ...over }), { quiet: true });
  await app.web.listen({ port: 0, host: '127.0.0.1' }); const a = app.web.server.address() as { port: number };
  return { app, dir, url: `http://127.0.0.1:${a.port}`, async stop() { await app.stop(); rmSync(dir, { recursive: true, force: true }); } };
}
/** A mail server that delivers nothing and keeps everything. `no` answers one command with an error. */
export interface Letter { to: string; head: string; text: string }
export async function mailbox(port = 0): Promise<{ port: number; got: Letter[]; no: { cmd: string }; stop(): void }> {
  const got: Letter[] = [], no = { cmd: '' }, srv = createServer((s) => {
    let buf = '', to = '', body = false; const say = (x: string): void => { s.write(`${x}\r\n`); }; say('220 fake ready'); s.on('error', () => {});
    s.on('data', (d) => {
      buf += String(d);
      for (;;) {
        const at = buf.indexOf(body ? '\r\n.\r\n' : '\r\n'); if (at < 0) return; const x = buf.slice(0, at), cmd = x.split(/[ :]/)[0]!.toUpperCase(); buf = buf.slice(at + (body ? 5 : 2));
        if (body) { body = false; const [head = '', text = ''] = x.split('\r\n\r\n'); got.push({ to, head, text: Buffer.from(text, 'base64').toString() }); say('250 kept'); continue; }
        if (cmd === no.cmd) say('550 no'); else if (cmd === 'EHLO') say('250-fake greets you\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN'); else if (cmd === 'AUTH') say('235 come in'); else if (cmd === 'DATA') { body = true; say('354 go on'); } else if (cmd === 'QUIT') { say('221 bye'); s.end(); } else { if (cmd === 'RCPT') to = /<(.*)>/.exec(x)![1]!; say('250 ok'); }
      }
    });
  });
  await new Promise<void>((r) => srv.listen(port, '127.0.0.1', r)); return { port: (srv.address() as { port: number }).port, got, no, stop: () => { srv.close(); } };
}
/** A phone: REST plus a live connection that rebuilds the view from patches, like the real app. */
export class Phone {
  tok = ''; id = ''; name: string; code = ''; url: string; ws: WebSocket | null = null; v: View | null = null; log: ToClient[] = []; evs: Ev[] = []; bins: Buffer[] = []; track = ''; private n = 0;
  constructor(url: string, name: string) { this.url = url; this.name = name; }
  async api<T = any>(method: string, path: string, body?: unknown, head: Record<string, string> = {}): Promise<{ s: number; b: T }> {
    const raw = body instanceof Uint8Array, r = await fetch(this.url + path, { method, headers: { ...(this.tok && { authorization: `Bearer ${this.tok}` }), ...(body !== undefined && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...head }, ...(body !== undefined && { body: raw ? new Uint8Array(body) : JSON.stringify(body) }) });
    const t = await r.text(); return { s: r.status, b: (t ? JSON.parse(t) : null) as T };
  }
  async ok<T = any>(method: string, path: string, body?: unknown): Promise<T> { const r = await this.api<T>(method, path, body); if (r.s >= 300) throw new Error(`${method} ${path}: ${r.s} ${JSON.stringify(r.b)}`); return r.b; }
  async signup(): Promise<this> { const r = await this.ok('POST', '/api/auth/guest', { name: this.name, birth: 1999, lang: 'es' }); this.tok = r.tok; this.id = r.me.id; this.code = r.code; return this; }
  async live(): Promise<this> {
    const ws = new WebSocket(`${this.url.replace('http', 'ws')}/ws`); this.ws = ws;
    ws.on('message', (d, bin) => {
      if (bin) { this.bins.push(d as Buffer); return; } const m = JSON.parse(String(d)) as ToClient; this.log.push(m);
      if (m.k === 'joined') this.track = m.track; if (m.k === 'gone') this.v = null; if (m.k === 'ev') this.evs.push(...m.e);
      if (m.k === 'view') { if (m.full) this.v = m.full; else if (this.v && m.d) { const { set, del, ...rest } = m.d; Object.assign(this.v, rest); if (del) this.v.players = this.v.players.filter((p) => !del.includes(p.id)); for (const p of set ?? []) { const i = this.v.players.findIndex((q) => q.id === p.id); if (i < 0) this.v.players.push(p); else this.v.players[i] = { ...p, look: p.look === undefined ? this.v.players[i]!.look : p.look }; } } if (this.v) this.v.mt = m.mt; }
    });
    await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }); this.send({ k: 'hello', tok: this.tok, v: PROTOCOL, lang: 'es', tz: 60 }); await this.until(() => this.log.some((m) => m.k === 'hi')); return this;
  }
  send(m: ToServer): void { this.ws!.send(JSON.stringify(m)); }
  async until<T>(f: () => T, ms = 4000): Promise<NonNullable<T>> { const t = Date.now(); for (;;) { const r = f(); if (r) return r; if (Date.now() - t > ms) throw new Error(`${this.name}: timeout waiting for ${f}`); await new Promise((q) => setTimeout(q, 10)); } }
  async act(a: Act, cid = `c${this.id}${this.n++}`): Promise<ActResult> { this.send({ k: 'act', cid, a }); const m = await this.until(() => this.log.findLast((q) => q.k === 'res' && q.cid === cid)); return (m as { r: ActResult }).r; }
  at(x: number, y = 0, acc = 4, extra: object = {}): void { const [lng, lat] = dest(dest(BASE, 90, x), 0, y); this.send({ k: 'fix', f: [{ lng, lat, acc, t: Date.now(), ...extra }] }); }
  async join(code: string): Promise<this> { this.send({ k: 'join', code }); await this.until(() => this.v); return this; }
  bye(): void { this.ws?.terminate(); this.ws = null; }
}
export async function befriend(a: Phone, b: Phone): Promise<void> { await a.ok('POST', `/api/friends/${b.id}`); await b.ok('POST', `/api/friends/${a.id}`); }
/** Moves the server's match clock forward without waiting: shifts every stored time back. */
export function skip(app: App, code: string, secs: number): void {
  const m = app.rooms.code(code)!.m, s = m.s, ms = secs * 1000;
  for (const k of ['started', 'huntAt', 'nextPing', 'nextIncome', 'nextCrate', 'nextCoin'] as const) if (s[k]) s[k] -= ms; if (s.endsAt) s.endsAt -= ms;
}
