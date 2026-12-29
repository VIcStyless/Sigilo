import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL, type Presence, type ToClient, type ToServer } from '@sigilo/core';
import type { Users } from './users.ts';
import { Limiter, sha } from './util.ts';
import { wire } from './wire.ts';

export class Conn {
  readonly ws: WebSocket; readonly user: string; readonly ip: string; readonly session: string;
  room: string | null = null;
  /** last JSON sent for each section of the match view */
  sent = new Map<string, unknown>(); lastView = 0;
  watching = new Set<string>(); alive = true;
  constructor(ws: WebSocket, user: string, ip: string, session: string) { this.ws = ws; this.user = user; this.ip = ip; this.session = session; }
  send(m: ToClient): void { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  bin(b: Uint8Array): void { if (this.ws.readyState === 1 && this.ws.bufferedAmount < 180_000) this.ws.send(b, { binary: true, compress: false }); }
  kill(code: number, why: string): void { this.ws.close(code, why); setTimeout(() => this.ws.terminate(), 2000).unref(); }
}
export interface Handlers { message(c: Conn, m: ToServer): void; binary(c: Conn, b: Buffer): void; open(c: Conn): void; close(c: Conn): void }

/** Live connections, one or more per person. */
export class Hub {
  readonly conns = new Map<string, Set<Conn>>();
  readonly lim = new Limiter();
  private wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: { threshold: 700, zlibDeflateOptions: { level: 3, memLevel: 6 }, serverMaxWindowBits: 12, clientNoContextTakeover: true, concurrencyLimit: 4 } });
  private beat: NodeJS.Timeout; private over = false;
  private users: Users;
  playing: (uid: string) => boolean = () => false;
  constructor(users: Users) {
    this.users = users; users.presence = (u) => this.presence(u);
    this.beat = setInterval(() => { for (const c of this.all()) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 25_000); this.beat.unref();
  }
  *all(): Generator<Conn> { for (const s of this.conns.values()) yield* s; }
  has(uid: string): boolean { return this.conns.has(uid); }
  presence(uid: string): Presence { return this.playing(uid) ? 'play' : this.has(uid) ? 'on' : 'off'; }
  to(uid: string, m: ToClient): void { for (const c of this.conns.get(uid) ?? []) c.send(m); }
  many(ids: Iterable<string>, m: ToClient): void { for (const u of new Set(ids)) this.to(u, m); }
  /** Friends learn when someone comes, goes or starts playing. */
  announce(uid: string): void { const u = this.users.find(uid); if (u && u.prefs.hidden !== true) this.many(this.users.friends(uid), { k: 'on', who: uid, s: this.presence(uid) }); }

  attach(server: Server, from: (r: IncomingMessage) => string, h: Handlers): void {
    server.on('upgrade', (req, sock, head) => {
      if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') { sock.destroy(); return; }
      const ip = from(req);
      if (!this.lim.take(`ip:${ip}`, 60, 1)) { sock.destroy(); return; }
      this.wss.handleUpgrade(req, sock, head, (ws) => this.greet(ws, ip, h));
    });
  }
  private greet(ws: WebSocket, ip: string, h: Handlers): void {
    let c: Conn | null = null; const wait = setTimeout(() => { if (!c) ws.close(4000, 'hello'); }, 10_000);
    ws.on('error', () => ws.terminate()); ws.on('pong', () => { if (c) c.alive = true; });
    ws.on('message', (data, bin) => {
      const buf = data as Buffer;
      if (c) c.alive = true;
      if (bin) { if (c) h.binary(c, buf); return; }
      const m = buf.length < 40_000 ? wire(buf.toString()) : null; if (!m) return;
      if (!c) {
        if (m.k !== 'hello') return; clearTimeout(wait);
        if (m.v !== PROTOCOL) { ws.send(JSON.stringify({ k: 'err', e: 'update' } satisfies ToClient)); ws.close(4001, 'update'); return; }
        const u = this.users.session(m.tok); if (!u) { ws.close(4003, 'auth'); return; }
        if (m.tz != null && Math.abs(m.tz) <= 840 && m.tz !== u.tz) this.users.patch(u, { tz: Math.round(m.tz) });
        if (m.lang && m.lang !== u.lang) this.users.patch(u, { lang: m.lang });
        c = new Conn(ws, u.id, ip, sha(m.tok)); const first = !this.conns.has(u.id), set = this.conns.get(u.id) ?? new Set(); set.add(c); this.conns.set(u.id, set);
        if (set.size > 6) [...set][0]!.kill(4008, 'many');
        h.open(c); if (first) this.announce(u.id); return;
      }
      if (!this.lim.take(`ws:${c.user}`, 80, 25)) return;
      h.message(c, m);
    });
    ws.on('close', () => {
      clearTimeout(wait); if (!c || this.over) return; const set = this.conns.get(c.user); set?.delete(c);
      if (set && !set.size) this.conns.delete(c.user);
      h.close(c); if (!this.has(c.user)) this.announce(c.user);
    });
  }
  drop(uid: string, code = 4003, why = 'auth'): void { for (const c of this.conns.get(uid) ?? []) c.kill(code, why); }
  /** Closes what is still open for sessions that no longer exist. The phone that asked, `but`, leaves by itself. */
  sift(uid: string, but = ''): void { for (const c of this.conns.get(uid) ?? []) if (c.session !== sha(but) && !this.users.alive(c.session)) c.kill(4003, 'auth'); }
  /** Phones see code 1012 and reconnect by themselves; nobody is marked as gone. */
  stop(): void { this.over = true; clearInterval(this.beat); for (const c of this.all()) c.kill(1012, 'restart'); this.wss.close(); }
}
