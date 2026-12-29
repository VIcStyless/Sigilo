import { gzipSync } from 'node:zlib';
import { addPlayed, BIN, starterLook, Bots, center, challengeGain, challengeKeys, challengesFor, counts, dist, EVENTS, levelOf, Match, MODES, zoneAt, type Act, type ActResult, type Ev, type Haptic, type LngLat, type MatchState, type ModeId, type Played, type RawFix, type ReplayData, type Reward, type Said, type SayTo, type Shape, type ToClient, type TrackReply, type View, type ViewPatch } from '@sigilo/core';
import type { Db } from './db.ts';
import { geoid } from './geoid.ts';
import type { Conn, Hub } from './hub.ts';
import type { Users } from './users.ts';
import { clip, code, id, Oops, same, sign } from './util.ts';

const MIN = 60_000, HOUR = 60 * MIN, CORES_PER_DAY = 500;
export class Room {
  readonly m: Match; bots: Bots | null = null; practice = false;
  said: Said[] = []; evs: Ev[] = []; zones: { at: number; shape: Shape }[] = []; cams = new Map<string, boolean>(); track = new Map<string, number>();
  /** warnings waiting for phones in a pocket, and the ping each one has been warned about */
  says = new Map<string, { n: number; t: number; x: string; hap: Haptic | undefined }[]>(); told = new Map<string, number>(); sayN = 0;
  saved = 0; savedTracks = 0; idle = 0; settled = 0; flushAt: NodeJS.Timeout | null = null; seq = 0; story: string | null = null;
  constructor(m: Match) { this.m = m; }
  get ref(): string { return `${this.m.s.id}-${this.m.s.round}`; }
}

/** Every running match: positions in, filtered views out, results into people's accounts. */
export class Rooms {
  readonly byId = new Map<string, Room>(); private byCode = new Map<string, string>(); private of = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null; private turn = 0;
  private db: Db; private users: Users; private hub: Hub; private key: string;
  onEnd: (r: Room, d: ReplayData) => void = () => {};
  constructor(db: Db, users: Users, hub: Hub, key: string) { this.db = db; this.users = users; this.hub = hub; this.key = key; hub.playing = (u) => { const r = this.room(u); return !!r && r.m.live; }; }

  room(uid: string): Room | undefined { const r = this.of.get(uid); return r ? this.byId.get(r) : undefined; }
  code(c: string): Room | undefined { const r = this.byCode.get(c.toUpperCase()); return r ? this.byId.get(r) : undefined; }
  trackKey(uid: string, match: string): string { return `${uid}.${match}.${sign(this.key, `${uid}.${match}`)}`; }

  create(uid: string, o: { mode: ModeId; area: Shape; cfg?: unknown; name?: string; bots?: number }): Room {
    const u = this.users.get(uid), now = Date.now(); this.quit(uid);
    if (this.byId.size > 2000) throw new Oops(503, 'busy');
    let c = code(5); while (this.byCode.has(c)) c = code(5);
    const p = this.users.person(uid), m = Match.create({ id: id(14), code: c, host: { id: uid, name: u.name, look: u.look, level: p.level }, mode: o.mode, area: o.area, cfg: o.cfg, name: clip(o.name, 40), real: now, seed: Math.floor(Math.random() * 2 ** 31) });
    const r = this.adopt(m); r.m.connection(uid, this.hub.has(uid), now); this.of.set(uid, m.s.id);
    if (o.bots) {
      r.practice = true; const names = ['Ada', 'Bruno', 'Cleo', 'Dante', 'Elsa', 'Fidel', 'Gala', 'Hugo', 'Iris', 'Joel', 'Kira', 'Leo', 'Maia', 'Nico', 'Olga'];
      for (let i = 0; i < Math.min(15, Math.max(1, Math.round(o.bots))); i++) m.join({ id: `bot${i}`, name: names[i]!, bot: true, look: starterLook(`${c}${i}`), level: 1 + ((i * 7) % 20) }, now);
      r.bots = new Bots(m, m.s.rng.s ^ 77);
    }
    return r;
  }
  private adopt(m: Match): Room { const r = new Room(m); r.idle = Date.now(); this.byId.set(m.s.id, r); this.byCode.set(m.s.code, m.s.id); return r; }

  join(uid: string, c: string): Room {
    const r = this.code(c); if (!r) throw new Oops(404, 'room');
    const u = this.users.get(uid), now = Date.now(), cur = this.room(uid); if (cur && cur !== r) this.quit(uid);
    if (r.m.list((p) => !p.left && !p.bot).some((p) => p.id !== uid && this.users.link(p.id, uid) === 'blocked' && r.m.s.host === p.id)) throw new Oops(404, 'room');
    const res = r.m.join({ id: uid, name: u.name, look: u.look, level: levelOf(u.xp).level }, now); if (!res.ok) throw new Oops(res.err === 'full' ? 409 : 403, res.err);
    this.of.set(uid, r.m.s.id); r.idle = now; this.soon(r); return r;
  }
  quit(uid: string): void {
    const r = this.room(uid); this.of.delete(uid); if (!r) return;
    r.cams.delete(uid); r.m.leave(uid, Date.now()); for (const c of this.hub.conns.get(uid) ?? []) if (c.room === r.m.s.id) { c.room = null; c.sent.clear(); c.send({ k: 'gone', why: 'left' }); }
    this.hub.announce(uid);
    if (!r.m.list((p) => !p.bot && !p.left).length) this.close(r); else this.soon(r);
  }
  /** Shows the match on one connection. */
  enter(c: Conn, r: Room): void { c.room = r.m.s.id; c.sent.clear(); c.lastView = 0; r.idle = Date.now(); c.send({ k: 'joined', id: r.m.s.id, code: r.m.s.code, track: this.trackKey(c.user, r.m.s.id) }); r.m.connection(c.user, true, Date.now()); const old = r.said.filter((s) => this.hears(r, c.user, s)).slice(-60); if (old.length) c.send({ k: 'said', m: old }); this.push(r, c, []); for (const [who, face] of r.cams) c.send({ k: 'cam', who, on: true, face }); this.soon(r); }

  /* ---------- from phones ---------- */
  act(uid: string, a: Act, cid?: string): ActResult {
    const r = this.room(uid); if (!r) return { ok: false, err: 'who' };
    const now = Date.now(), m = r.m; let res: ActResult;
    if (a.k === 'start') res = this.start(r, uid, now, cid);
    else {
      const sent = a.k === 'photo' ? [a.media] : a.k === 'tag' ? [a.photo] : a.k === 'snap' ? [a.back, a.front] : [];
      for (const x of sent) if (x && !this.db.get("select 1 from media where id=? and user=? and kind='snap'", x, uid)) return { ok: false, err: 'item' };
      res = m.act(uid, a, now, cid);
      if (res.ok && a.k === 'kick') { this.of.delete(a.who); for (const c of this.hub.conns.get(a.who) ?? []) if (c.room === m.s.id) { c.room = null; c.sent.clear(); c.send({ k: 'gone', why: 'kicked' }); } }
      if (res.ok && a.k === 'rematch') { r.evs = []; r.zones = []; r.story = null; for (const [u, rid] of this.of) if (rid === m.s.id && !m.p(u)) this.of.delete(u); }
      if (res.ok && a.k === 'buy') this.count(m.s.mode, `item:${a.item}`);
    }
    if (res.ok) this.soon(r); return res;
  }
  /** Reserves global coins before the first second of play, so nobody can spend the same ones twice. */
  private start(r: Room, uid: string, now: number, cid?: string): ActResult {
    const m = r.m, cap = m.cfg.walletCap, held = m.cfg.wallet === 'match' || r.practice ? [] : m.list((p) => !p.bot && !p.left && p.want !== 'watch' && !p.referee);
    for (const p of held) p.wallet = Math.min(cap, this.users.find(p.id)?.cores ?? 0);
    const res = m.act(uid, { k: 'start' }, now, cid);
    if (!res.ok) { for (const p of held) p.wallet = 0; return res; }
    r.evs = []; r.zones = []; r.settled = 0; r.story = null; if (m.cfg.povs) this.db.put(`pov:${r.ref}`, '1');
    for (const p of held) if (p.wallet && !this.users.spend(p.id, p.wallet, 'escrow', r.ref)) { p.credits = Math.max(0, p.credits - p.wallet); p.wallet = 0; }
    for (const p of m.list((q) => !q.bot)) this.hub.announce(p.id);
    return res;
  }
  fixes(uid: string, f: RawFix[], now = Date.now()): void { const r = this.room(uid); if (!r) return; r.idle = now; let any = false; for (const x of f.sort((a, b) => a.t - b.t)) any = r.m.fix(uid, x.ell && x.alt != null ? { ...x, alt: x.alt - geoid(x.lat, x.lng) } : x, now) || any; if (any && r.m.s.phase === 'lobby') this.soon(r, 400); }
  /** Positions sent by the phone's own service, with the app closed or the screen off. */
  tracker(key: string, f: RawFix[], heard = 0): TrackReply {
    const [uid = '', mid = '', mac = ''] = key.split('.'); if (!same(mac, sign(this.key, `${uid}.${mid}`))) throw new Oops(401, 'auth');
    const r = this.byId.get(mid), p = r?.m.p(uid), now = Date.now(); if (!r || !p || p.left || this.of.get(uid) !== mid || r.m.s.phase === 'ended') return { on: false, every: 0, now };
    r.track.set(uid, now); this.fixes(uid, f, now);
    const s = r.m.s, next = s.nextPing ? s.nextPing - r.m.now : Infinity, lang = this.users.find(uid)?.lang ?? 'es', left = s.phase === 'hiding' ? s.huntAt - r.m.now : s.endsAt ? s.endsAt - r.m.now : 0, clock = left > 0 ? `${Math.floor(left / MIN)}:${String(Math.floor((left % MIN) / 1000)).padStart(2, '0')}` : '';
    const note = s.phase === 'lobby' ? (lang === 'es' ? 'En la sala, esperando' : 'In the room, waiting') : s.phase === 'hiding' ? (!clock ? (lang === 'es' ? 'Empieza la caza' : 'The hunt begins') : lang === 'es' ? `Empieza la caza en ${clock}` : `Hunt starts in ${clock}`) : p.out != null ? (lang === 'es' ? 'Estás fuera de la zona' : 'You are outside the zone') : `${MODES[s.mode].name[lang]}${clock ? ` · ${clock}` : ''}`;
    // Ten seconds before a ping the phone buzzes in the pocket: time to stop, hide or change place.
    if (s.phase === 'playing' && p.status !== 'out' && next > 0 && next <= 10_500 && r.told.get(uid) !== s.nextPing) { r.told.set(uid, s.nextPing); this.tell(r, uid, lang === 'es' ? 'Ping en 10 segundos' : 'Ping in 10 seconds', 'double', now); }
    const say = (r.says.get(uid) ?? []).filter((x) => x.n > heard && now - x.t < 25_000).map(({ n, x, hap }) => ({ n, x, ...(hap && { hap }) }));
    return { on: true, every: s.phase === 'lobby' || p.status === 'out' ? 8 : next < 14_000 || p.out != null ? 1 : 3, now, ...(Number.isFinite(next) && { ping: Math.max(0, Math.round(next / 1000)) }), note, ...(say.length && { say }) };
  }
  private tell(r: Room, uid: string, x: string, hap: Haptic | undefined, t: number): void { const l = r.says.get(uid) ?? []; r.sayN = Math.max(t, r.sayN + 1); l.push({ n: r.sayN, t, x, hap }); r.says.set(uid, l.slice(-12)); }
  say(uid: string, m: { cid: string; to: SayTo; x: string; media?: string; dur?: number }): string | null {
    const r = this.room(uid), p = r?.m.p(uid); if (!r || !p) return 'who';
    const x = clip(m.x, 240), over = r.m.s.phase === 'ended' || r.m.s.phase === 'lobby', cfg = r.m.cfg; if (!x && !m.media) return 'amount';
    if (r.said.some((s) => s.cid === m.cid && s.by === uid)) return null;
    let to = over ? 'all' : m.to; if (!over && (p.status === 'out' || p.team === 'spectator')) to = 'ghost';
    if ((to === 'all' && !over && !cfg.chatAll) || (to === 'near' && !cfg.whisper)) return 'off';
    if (m.media && !this.db.get("select 1 from media where id=? and user=? and kind='voice'", m.media, uid)) return 'item';
    const s: Said & { near?: string[] } = { id: ++r.seq, cid: m.cid, by: uid, to, x, t: Date.now(), ...(m.media && { media: m.media, dur: Math.min(30, m.dur ?? 0) }) };
    if (to === 'near') s.near = r.m.list((q) => q.status !== 'out' && (r.m.gap(p, q) ?? 1e9) <= 40).map((q) => q.id);
    r.said.push(s); if (r.said.length > 400) r.said.splice(0, 100);
    for (const c of this.inside(r)) if (this.hears(r, c.user, s)) { const { near: _n, ...pub } = s; c.send({ k: 'said', m: [pub] }); }
    return null;
  }
  private hears(r: Room, uid: string, s: Said & { near?: string[] }): boolean {
    const a = r.m.p(uid), b = r.m.p(s.by); if (!a) return false; if (s.by === uid) return true; if (this.users.link(uid, s.by) === 'blocked') return false;
    if (s.to === 'all' || r.m.s.phase === 'ended' || a.referee) return true;
    if (s.to === 'ghost') return a.status === 'out' || a.team === 'spectator';
    return s.to === 'near' ? !!s.near?.includes(uid) : !!b && a.team === b.team && a.team !== 'solo' && a.status !== 'out';
  }
  emote(uid: string, x: string): void { const r = this.room(uid), p = r?.m.p(uid); if (!r || !p || !this.users.find(uid)?.look.emotes.includes(x)) return; for (const c of this.inside(r)) { const o = r.m.p(c.user); if (o && r.m.sees(o, p)) c.send({ k: 'emote', who: uid, x }); } }
  cam(uid: string, on: boolean, face = false): void { const r = this.room(uid); if (!r || (on && !r.m.cfg.camera)) return; if (on) r.cams.set(uid, face); else r.cams.delete(uid); for (const c of this.inside(r)) c.send({ k: 'cam', who: uid, on, face }); }
  frame(uid: string, jpg: Buffer): void {
    const r = this.room(uid), p = r?.m.p(uid); if (!r || !p || !r.cams.has(uid) || jpg.length > 90_000 || jpg[0] !== 0xff || jpg[1] !== 0xd8 || !this.hub.lim.take(`cam:${uid}`, 10, 7)) return;
    const who = Buffer.from(uid), out = Buffer.concat([Buffer.from([BIN.cam, who.length]), who, jpg]);
    for (const c of this.inside(r)) { const o = r.m.p(c.user); if (c.user !== uid && c.watching.has(uid) && o && r.m.sees(o, p)) c.bin(out); }
  }

  /* ---------- to phones ---------- */
  *inside(r: Room): Generator<Conn> { for (const c of this.hub.all()) if (c.room === r.m.s.id) yield c; }
  soon(r: Room, ms = 40): void { if (!r.flushAt) r.flushAt = setTimeout(() => { r.flushAt = null; this.flush(r); }, ms); }
  private flush(r: Room): void {
    const evs = r.m.drain(); if (evs.length && r.m.s.phase !== 'lobby') { r.evs.push(...evs.filter((e) => e.k !== 'fresh' && e.k !== 'coin')); if (r.evs.length > 6000) r.evs.splice(0, 1000); }
    // The same warnings the app reads aloud, for phones that are answering from a pocket.
    const now = Date.now(), about = evs.filter((e) => EVENTS[e.k].say); if (about.length) for (const [uid, t] of r.track) { const p = r.m.p(uid); if (!p || now - t > 60_000) continue; const lang = this.users.find(uid)?.lang ?? 'es'; for (const e of about) if (r.m.hears(e, p)) this.tell(r, uid, EVENTS[e.k].text({ ev: e, me: uid, mode: r.m.s.mode, name: (i) => r.m.p(i ?? '')?.name ?? (lang === 'es' ? 'Alguien' : 'Someone') })[lang], EVENTS[e.k].hap, now); }
    if (r.m.s.phase === 'ended' && r.settled !== r.m.s.round) this.settle(r);
    for (const c of this.inside(r)) this.push(r, c, evs);
  }
  /** Sends only what changed since this connection's last message. */
  private push(r: Room, c: Conn, evs: Ev[]): void {
    const now = Date.now(), v = r.m.view(c.user, now), p = r.m.p(c.user); if (!v || !p) return;
    const mine = evs.filter((e) => r.m.hears(e, p)).map((e) => ({ ...e, to: 'all' as const })), first = !c.sent.size, d: Record<string, unknown> = {}, set: View['players'] = []; let any = first;
    for (const [k, val] of Object.entries(v)) {
      if (k === 'players' || k === 'mt') continue;
      const heavy = k === 'cfg' || k === 'area' || k === 'result', key = heavy ? val : JSON.stringify(val ?? null);
      if (c.sent.has(k) && c.sent.get(k) === key) continue; c.sent.set(k, key); d[k] = val; any = true;
    }
    const here = new Set<string>();
    for (const q of v.players) {
      here.add(q.id); const { look, ...rest } = q, s = JSON.stringify(rest), fresh = c.sent.get(`l:${q.id}`) !== look || !c.sent.has(`p:${q.id}`); if (!fresh && c.sent.get(`p:${q.id}`) === s) continue;
      c.sent.set(`p:${q.id}`, s); c.sent.set(`l:${q.id}`, look); set.push(fresh ? q : (rest as typeof q)); any = true;
    }
    const del = [...c.sent.keys()].filter((k) => k.startsWith('p:') && !here.has(k.slice(2))).map((k) => k.slice(2)); for (const x of del) { c.sent.delete(`p:${x}`); c.sent.delete(`l:${x}`); any = true; }
    if (any || now - c.lastView > 5000) { c.lastView = now; const run = !v.paused && r.m.live; if (first) c.send({ k: 'view', full: v, mt: v.mt, rt: now, run }); else c.send({ k: 'view', d: { ...(d as ViewPatch), ...(set.length && { set }), ...(del.length && { del }) }, mt: v.mt, rt: now, run }); }
    if (mine.length) c.send({ k: 'ev', e: mine } satisfies ToClient);
  }

  /* ---------- heartbeat ---------- */
  run(): void { this.timer ??= setInterval(() => this.beat(), 500); }
  beat(now = Date.now()): void {
    this.turn++;
    for (const r of this.byId.values()) try {
      const m = r.m, on = new Set([...this.inside(r)].map((c) => c.user));
      if (r.bots && (on.size || m.live)) r.bots.step(now);
      for (const p of m.list((q) => !q.bot && !q.left)) { const up = on.has(p.id) || now - (r.track.get(p.id) ?? 0) < 60_000; if (up) r.idle = now; if (up !== p.online) m.connection(p.id, up, now); }
      m.tick(now);
      if (m.live) {
        const z = zoneAt(m.s.zone, m.now).now, last = r.zones.at(-1); if (!last || (m.now - last.at > 10_000 && JSON.stringify(last.shape) !== JSON.stringify(z))) r.zones.push({ at: m.now, shape: z });
        for (const t of m.tracks.values()) if (t.length > 16_000) { let w = 0; for (let i = 0; i < t.length; i += 4) if (i >= t.length - 4000 || (i / 4) % 2 === 0) { t[w++] = t[i]!; t[w++] = t[i + 1]!; t[w++] = t[i + 2]!; t[w++] = t[i + 3]!; } t.length = w; }
      }
      if (m.live ? this.turn % (Object.keys(m.s.players).length > 40 ? 2 : 1) === 0 : this.turn % 4 === 0) this.flush(r);
      if (m.live && now - r.saved > 5000) this.save(r, now);
      if (this.turn % 60 === 0) { const gone = now - r.idle; if (gone > (m.s.phase === 'ended' ? 10 * MIN : m.s.phase === 'lobby' ? (r.practice ? 10 * MIN : 2 * HOUR) : r.practice ? 10 * MIN : 3 * HOUR)) this.close(r); else if (!m.live) this.save(r, now); }
    } catch (e) { console.error('room', r.m.s.id, e); }
  }
  private save(r: Room, now: number): void {
    r.saved = now; this.db.run('insert into live values(?,?,?,?) on conflict(id) do update set state=excluded.state, t=excluded.t', r.m.s.id, r.m.s.code, JSON.stringify({ s: r.m.s, practice: r.practice, settled: r.settled }), now);
    if (now - r.savedTracks > 45_000) { r.savedTracks = now; this.db.run('insert into live values(?,?,?,?) on conflict(id) do update set state=excluded.state, t=excluded.t', `${r.m.s.id}:x`, '', JSON.stringify({ tracks: Object.fromEntries(r.m.tracks), evs: r.evs, zones: r.zones, said: r.said, seq: r.seq }), now); }
  }
  /** Picks up every match where it was after a restart. */
  restore(now = Date.now()): number {
    let n = 0;
    for (const row of this.db.all<{ id: string; state: string; t: number }>("select id,state,t from live where code<>''")) try {
      const { s, practice, settled } = JSON.parse(row.state) as { s: MatchState; practice: boolean; settled: number }; if (now - row.t > 26 * HOUR) { this.refund(new Room(new Match(s))); this.forget(row.id); continue; }
      const r = this.adopt(new Match(s)); r.practice = practice; r.settled = settled; if (practice) r.bots = new Bots(r.m, now & 0xffff);
      const x = this.db.get<{ state: string }>('select state from live where id=?', `${row.id}:x`); if (x) { const e = JSON.parse(x.state) as { tracks: Record<string, number[]>; evs: Ev[]; zones: Room['zones']; said: Said[]; seq: number }; for (const [k, v] of Object.entries(e.tracks)) r.m.tracks.set(k, v); r.evs = e.evs; r.zones = e.zones; r.said = e.said; r.seq = e.seq; }
      for (const p of r.m.list((q) => !q.bot && !q.left)) { this.of.set(p.id, s.id); p.online = false; } n++;
    } catch (e) { console.error('restore', row.id, e); }
    return n;
  }
  private forget(mid: string): void { this.db.run('delete from live where id in (?,?)', mid, `${mid}:x`); }
  private refund(r: Room): void { if (r.m.s.phase === 'ended' || r.m.s.phase === 'lobby') return; for (const p of r.m.list((q) => !q.bot)) if (p.wallet && this.users.find(p.id)) this.users.earn(p.id, r.m.refund(p), 'refund', r.ref); }
  close(r: Room): void {
    if (r.flushAt) clearTimeout(r.flushAt); this.refund(r);
    for (const c of this.inside(r)) { c.room = null; c.sent.clear(); c.send({ k: 'gone', why: 'closed' }); }
    for (const [u, rid] of this.of) if (rid === r.m.s.id) this.of.delete(u);
    this.byId.delete(r.m.s.id); this.byCode.delete(r.m.s.code); this.forget(r.m.s.id);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; const now = Date.now(); for (const r of this.byId.values()) { if (r.flushAt) clearTimeout(r.flushAt); r.savedTracks = 0; this.save(r, now); } }

  /* ---------- results ---------- */
  private count(k: string, x: string, n = 1): void { this.db.run('insert into usage values(?,?,?,?) on conflict(day,k,x) do update set n=n+excluded.n', new Date().toISOString().slice(0, 10), k, x, n); }
  private settle(r: Room): void {
    const m = r.m, s = m.s, res = s.result; r.settled = s.round; if (!res) return;
    const now = Date.now(), humans = m.list((p) => !p.bot && p.team !== 'spectator'), n = humans.length;
    const at: LngLat = center(s.area), people = m.list((p) => p.team !== 'spectator').map((p) => ({ id: p.id, name: p.name, look: p.look as ReplayData['people'][number]['look'], team: p.team }));
    const data: ReplayData = { id: r.ref, code: s.code, mode: s.mode, at: now, from: s.started, to: s.ended, area: s.area, zone: r.zones, result: res, people: people.map((p) => ({ ...p, team: m.p(p.id)?.turns?.[0]?.[1] ?? p.team })), tracks: Object.fromEntries(m.tracks), evs: r.evs.map(({ cam: _cam, ...e }) => ({ ...e, to: 'all' })), c: at, ...(s.snaps?.length && { snaps: s.snaps }), turns: Object.fromEntries(m.list((p) => (p.turns?.length ?? 0) > 1).map((p) => [p.id, p.turns!])) };
    // Practice keeps its replay too: it is how most people see one for the first time.
    if (!r.practice || res.secs >= 30) {
      this.db.run('insert or ignore into history values(?,?,?,?,?,?,?,?,?,?,null)', r.ref, s.code, s.name, s.mode, now, res.secs, n, JSON.stringify(res), JSON.stringify(people), gzipSync(JSON.stringify(data)));
      if (n >= 2) { this.count(s.mode, 'played'); this.count(s.mode, `why:${res.side ?? 'solo'}:${res.why}`); this.count(s.mode, 'secs', res.secs); this.count(s.mode, 'people', n); }
    }
    for (const p of humans) { const u = this.users.find(p.id); if (!u) continue; const rw = this.reward(r, p.id, n, now); this.hub.to(p.id, { k: 'reward', r: rw }); this.hub.to(p.id, { k: 'sync', what: ['me'] }); this.hub.announce(p.id); }
    this.save(r, now); if (!r.practice) this.onEnd(r, data);
  }
  private reward(r: Room, uid: string, humans: number, now: number): Reward {
    const m = r.m, p = m.p(uid)!, u = this.users.get(uid), row = m.s.result!.rank.find((q) => q.id === uid)!, before = { xp: u.xp }, refund = p.wallet ? m.refund(p) : 0;
    if (refund) this.users.earn(uid, refund, 'refund', r.ref);
    const local = new Date(now + u.tz * MIN).getUTCHours(), pl: Played = { mode: m.s.mode, team: p.caughtAt && p.team === 'hunter' ? 'hider' : p.team, won: row.won, caught: !!p.caughtAt, st: p.st, row, humans, secs: m.s.result!.secs, hour: local };
    const out: Reward = { xp: 0, cores: 0, level: levelOf(u.xp).level, up: [], items: [], challenges: [], achievements: [], refund, before, counted: counts(pl) && !r.practice };
    if (!this.db.run('insert or ignore into played values(?,?,?,?,?,?,?,?)', r.ref, uid, now, p.team, row.place, Number(row.won), out.counted ? row.xp : 0, out.counted ? row.cores : 0) || !out.counted) return out;
    const today = this.db.get<{ n: number }>("select coalesce(sum(n),0) n from ledger where user=? and why='match' and t>?", uid, now - 24 * HOUR)!.n;
    out.cores = Math.max(0, Math.min(row.cores, CORES_PER_DAY - today)); this.users.earn(uid, out.cores, 'match', r.ref); out.xp = row.xp; u.life = addPlayed(u.life, pl);
    const keys = challengeKeys(now, u.tz);
    for (const c of [...challengesFor(keys.day), ...challengesFor(keys.week)]) {
      const g = challengeGain(c, pl); if (g <= 0) continue;
      this.db.run('insert into progress(user,key,n) values(?,?,?) on conflict(user,key) do update set n=min(n+excluded.n, ?)', uid, c.id, Math.min(g, c.goal), c.goal);
      if (this.db.run('update progress set paid=1 where user=? and key=? and n>=? and paid=0', uid, c.id, c.goal)) { this.users.earn(uid, c.cores, 'challenge', c.id); out.xp += c.xp; out.challenges.push({ id: c.id, cores: c.cores }); }
    }
    const lv = this.users.addXp(u, out.xp); out.up = lv.up; out.items = lv.items; out.level = levelOf(u.xp).level; out.achievements = this.users.achieve(u);
    return out;
  }
  /** People close enough to be seen together, for the lobby warning about someone far away. */
  spread(r: Room): number { const at = r.m.list((p) => p.fix).map((p) => r.m.pos(p)!); return at.length < 2 ? 0 : Math.max(...at.map((x) => dist(x, at[0]!))); }
}
