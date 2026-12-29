import { altCalibrate, altUpdate, floorOf, newAlt, sameLevel } from './altitude.ts';
import { center, clamp, cleanShape, dest, dist, edge, inside, isLngLat, lerp, pick, radiusOf, rand, randInt, randomIn, shuffle, bearing, type LngLat, type Shape } from './geo.ts';
import { gpsAt, gpsUpdate, MAX_SPEED, quality, sureGap, validFix, type RawFix } from './gps.ts';
import { ITEM_IDS, MODE_IDS, type ItemId, type ModeId, type Status, type Team } from './ids.ts';
import { ITEMS, itemAllowed, itemPrice } from './items.ts';
import { heatOf, LOGIC, type How, type Logic, type PingPlan } from './logic.ts';
import { MODES } from './modes.ts';
import { appliesTo, cleanSettings, type Settings } from './settings.ts';
import type { Act, ActErr, ActResult, Audience, Claim, EffectKind, Effect, Ev, EvKind, MatchState, MeView, Mission, ModeData, Obj, Outcome, Ping, Player, PubPlayer, RankRow, Result, Shots, Stats, View } from './state.ts';
import { planZone, shiftZone, zoneAt } from './zone.ts';

const SEC = 1000, MIN = 60_000, FOREVER = 9e15;
export interface Joiner { id: string; name: string; look?: unknown; level?: number; bot?: boolean; wallet?: number }
const blank = (): Stats => ({ dist: 0, tags: 0, coins: 0, rescues: 0, pinged: 0, items: 0, given: 0, climb: 0, survived: 0, missions: 0, crates: 0, close: 9999, top: 0, objectives: 0 });
const err = (e: ActErr, n?: number): ActResult => ({ ok: false, err: e, ...(n != null && { n }) });
const OK: ActResult = { ok: true };

/**
 * One match. It is authoritative and pure: no clock, network or randomness of its own, and its
 * state is plain JSON, so a server restart in the middle of a chase changes nothing.
 */
export class Match {
  /** match time (stops while paused) and real time, both epoch ms */
  now = 0; real = 0;
  /** t, lng, lat, alt every few seconds: feeds the replay */
  readonly tracks = new Map<string, number[]>();
  readonly s: MatchState;
  private evs: Ev[] = [];
  private near = new Map<string, number>();
  private bumps: { id: string; t: number }[] = [];
  constructor(s: MatchState) { this.s = s; }

  static create(o: { id: string; code: string; host: Joiner; mode: ModeId; area: Shape; cfg?: unknown; name?: string; real: number; seed: number }): Match {
    const m = new Match({
      v: 1, id: o.id, code: o.code, name: o.name ?? '', round: 0, mode: o.mode, cfg: cleanSettings(o.cfg, MODES[o.mode].defaults, o.mode), area: o.area, spots: [],
      phase: 'lobby', host: o.host.id, owner: o.host.id, hostGone: 0, banned: [], created: o.real, started: 0, huntAt: 0, endsAt: 0, ended: 0,
      pausedAt: null, pausedMs: 0, sos: null, rng: { s: o.seed | 0 }, seq: 0, tickAt: o.real, zone: { base: o.area, stages: [] }, zoneTold: 0,
      nextPing: 0, freshAsked: false, nextIncome: 0, nextCrate: 0, nextCoin: 0, players: {}, objs: [], pings: [], claims: [], altRef: null, teamCd: {}, m: {}, result: null,
    });
    m.join(o.host, o.real);
    return m;
  }

  /* ---------- small helpers ---------- */
  get cfg(): Settings { return this.s.cfg; }
  get logic(): Logic { return LOGIC[this.s.mode]; }
  get live(): boolean { return this.s.phase === 'hiding' || this.s.phase === 'playing'; }
  clock(real: number): void { this.real = Math.max(this.real, real); this.now = (this.s.pausedAt ?? this.real) - this.s.pausedMs; }
  p(id: string): Player | undefined { return Object.hasOwn(this.s.players, id) ? this.s.players[id] : undefined; }
  list(f?: (p: Player) => unknown): Player[] { const a = Object.values(this.s.players); return f ? a.filter(f) : a; }
  active(team?: Team): Player[] { return this.list((p) => p.status === 'active' && p.team !== 'spectator' && (!team || p.team === team)); }
  pos(p: Player): LngLat | null { return p.fix ? [p.fix.lng, p.fix.lat] : null; }
  fresh(p: Player, ms = 15_000): boolean { return !!p.fix && this.real - p.fix.t <= ms; }
  has(p: Player, k: EffectKind): Effect | undefined { return p.fx.find((f) => f.k === k && f.until > this.now); }
  fx(p: Player, k: EffectKind, ms: number, x: Partial<Effect> = {}): void { p.fx = [...p.fx.filter((f) => f.k !== k), { k, until: ms === FOREVER ? FOREVER : this.now + ms, ...x }]; }
  drop(p: Player, k: EffectKind): void { p.fx = p.fx.filter((f) => f.k !== k); }
  clear(p: Player): void { p.fx = []; delete p.hold; delete p.snap; p.mission = null; delete p.out; delete p.punished; this.s.claims = this.s.claims.filter((c) => c.target !== p.id && c.by !== p.id); }
  foes(p: Player): Player[] { return this.active().filter((q) => q.id !== p.id && (p.team === 'solo' || q.team !== p.team)); }
  mates(p: Player): Player[] { return p.team === 'solo' ? [] : this.active(p.team).filter((q) => q.id !== p.id); }
  emit(k: EvKind, to: Audience, d: Partial<Omit<Ev, 'id' | 't' | 'k' | 'to'>> = {}): void { this.evs.push({ id: ++this.s.seq, t: this.now, k, to, ...d }); }
  drain(): Ev[] { const e = this.evs; this.evs = []; return e; }
  hears(e: Ev, p: Player): boolean { return e.to === 'all' || (Array.isArray(e.to) ? e.to.includes(p.id) : e.to === p.team) || !!p.referee; }
  pay(p: Player, n: number): void { p.credits += Math.max(0, Math.round(n)); }
  /** Distance between two players once both GPS errors are discounted. */
  gap(a: Player, b: Player): number | null { const x = this.pos(a), y = this.pos(b); return x && y ? sureGap(dist(x, y), a.fix!.err, b.fix!.err) : null; }
  within(p: Player, o: Obj, extra = 0): boolean { const at = this.pos(p); return !!at && this.fresh(p, 12_000) && sureGap(dist(at, o.at), p.fix!.acc, 0) <= o.r + extra; }
  /** True only when GPS error cannot be the reason they look inside. */
  surelyIn(p: Player, o: Obj): boolean { const at = this.pos(p); return !!at && dist(at, o.at) <= o.r - Math.min(o.r * 0.5, p.fix!.acc * 0.5); }
  nearest(p: Player, among: Player[], r = Infinity): Player | null {
    let best: Player | null = null, d = r;
    for (const q of among) { const g = q.id !== p.id && this.fresh(q, 20_000) ? this.gap(p, q) : null; if (g != null && g <= d) { best = q; d = g; } }
    return best;
  }
  add(o: Omit<Obj, 'id' | 't'>): Obj { const n = { ...o, id: `o${++this.s.seq}`, t: this.now }; this.s.objs.push(n); return n; }
  remove(o: Obj): void { this.s.objs = this.s.objs.filter((q) => q !== o); }
  /** Stays inside an object for long enough. */
  hold(p: Player, o: Obj, ms: number): boolean {
    if (!this.within(p, o, p.hold?.id === o.id ? 6 : 0)) { if (p.hold?.id === o.id) delete p.hold; return false; }
    if (p.hold?.id !== o.id) p.hold = { id: o.id, since: this.now, ms };
    if (this.now - p.hold.since < ms) return false;
    delete p.hold; return true;
  }
  /** A walkable place inside the zone as it will be, away from other objects. */
  spot(gap = 25): LngLat {
    const z = zoneAt(this.s.zone, this.now), shape = z.next ?? z.now, r = this.s.rng;
    const free = (p: LngLat): boolean => !this.s.objs.some((o) => o.k !== 'beacon' && dist(o.at, p) < gap + (o.k === 'deadzone' ? o.r : 0));
    for (let i = 0; i < 25 && this.s.spots.length; i++) { const p = pick(r, this.s.spots)!; if (edge(shape, p) < -8 && free(p)) return p; }
    for (let i = 0; i < 12; i++) { const p = randomIn(shape, r, 10); if (free(p)) return p; }
    return randomIn(shape, r);
  }

  /* ---------- people ---------- */
  join(j: Joiner, real: number): ActResult {
    this.clock(real);
    const s = this.s, old = this.p(j.id), name = j.name.trim().slice(0, 24) || '?';
    if (s.banned.includes(j.id)) return err('who');
    if (old) {
      Object.assign(old, { name, look: j.look ?? old.look, level: j.level ?? old.level, online: true, seen: real });
      if (old.left) {
        delete old.left;
        const back = this.live && MODES[s.mode].kind !== 'solo' && old.leftAs && this.now - (old.leftAt ?? 0) < 5 * MIN;
        if (back) old.status = old.leftAs!;
        delete old.leftAs; this.emit('join', 'all', { a: old.id });
      }
      if (s.owner === j.id && s.host !== j.id) { s.host = j.id; this.emit('host', 'all', { a: j.id }); }
      if (s.host === j.id) s.hostGone = 0;
      return OK;
    }
    if (this.list((p) => !p.left).length >= this.cfg.maxPlayers) return err('full');
    const p: Player = {
      id: j.id, name, look: j.look ?? null, level: j.level ?? 1, ...(j.bot && { bot: true }), team: 'spectator', role: '', status: 'active', want: null, ready: !!j.bot, online: true, seen: real, joined: real,
      gps: null, fix: null, alt: newAlt(), credits: 0, wallet: j.wallet ?? 0, cores: 0, score: 0, pin: this.newPin(), qr: this.token(), pinFails: 0, pinLock: 0,
      fx: [], cds: {}, bag: [], mission: null, nextMission: 0, ecto: 0, st: blank(), odo: null, odoAlt: null, trail: [], m: {}, cids: [], hunted: 0,
    };
    s.players[p.id] = p;
    if (s.phase === 'hiding' && this.cfg.lateJoin) {
      p.team = this.logic.late?.(this, p) ?? (MODES[s.mode].kind === 'solo' ? 'solo' : 'hider');
      p.credits = this.cfg.creditsStart; s.m.start = (s.m.start ?? 0) + 1;
      if (s.mode === 'assassin') { const q = this.active('solo').find((x) => x !== p && x.m.target); if (q) { p.m.target = q.m.target; q.m.target = p.id; } }
      if (s.mode === 'mystery') p.role = 'civil';
      if (s.mode === 'vip') p.role = 'guard';
    } else if (this.live) p.status = 'out';
    this.emit('join', 'all', { a: p.id });
    return OK;
  }
  private newPin(): string { const used = new Set(this.list().map((p) => p.pin)); for (;;) { const c = String(randInt(this.s.rng, 1000, 9999)); if (!used.has(c)) return c; } }
  private token(): string { let o = ''; for (let i = 0; i < 10; i++) o += 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randInt(this.s.rng, 0, 31)]; return o; }

  /** The phone dropped or came back. Being offline never removes anyone. */
  connection(id: string, online: boolean, real: number): void {
    this.clock(real);
    const p = this.p(id); if (!p) return;
    p.online = online; p.seen = real;
    if (online && this.s.owner === id && this.s.host !== id && !p.left) { this.s.host = id; this.emit('host', 'all', { a: id }); }
    if (this.s.host === id) this.s.hostGone = online ? 0 : real;
  }
  leave(id: string, real: number, kicked = false): void {
    this.clock(real);
    const s = this.s, p = this.p(id); if (!p || p.left) return;
    this.emit(kicked ? 'kicked' : 'leave', 'all', { a: id });
    if (kicked) { s.banned.push(id); if (s.owner === id) s.owner = s.host; }
    if (s.sos?.by === id) this.endSos();
    if (s.phase === 'lobby') delete s.players[id];
    else {
      p.left = true; p.online = false;
      if (this.live && p.status !== 'out' && p.team !== 'spectator') { p.leftAs = p.status; p.leftAt = this.now; this.eliminate(p, null, 'left', true); }
    }
    if (s.host === id) this.passHost();
    this.check();
  }
  private passHost(): void {
    const s = this.s, next = this.list((p) => p.online && !p.left && !p.bot && p.id !== s.host).sort((a, b) => a.joined - b.joined)[0];
    if (!next) return;
    s.host = next.id; s.hostGone = 0; this.emit('host', 'all', { a: next.id });
  }

  /* ---------- match flow ---------- */
  private begin(): void {
    const s = this.s, cfg = this.cfg, now = this.now;
    s.phase = 'hiding'; s.round++; s.started = now; s.huntAt = now + cfg.hideSec * SEC; s.ended = 0; s.result = null; s.m = {}; s.objs = s.objs.filter((o) => o.k === 'meet'); s.pings = []; s.claims = []; s.teamCd = {}; s.snaps = [];
    const mins = cfg.durationMin || (this.logic.endless ? 0 : 60);
    s.endsAt = mins ? s.huntAt + mins * MIN : 0; s.zoneTold = 0; s.freshAsked = false; s.nextPing = 0; s.tickAt = now;
    s.zone = planZone(s.area, { shrink: cfg.shrink, stages: cfg.stages, finalPct: cfg.finalPct, startPct: cfg.startPct }, s.huntAt, s.endsAt || s.huntAt + 90 * MIN, s.rng);
    this.tracks.clear(); this.near.clear(); this.bumps = [];
    this.calibrate();
    const playing: Player[] = [];
    for (const p of this.list()) {
      if (p.left) { delete s.players[p.id]; continue; }
      Object.assign(p, { team: 'spectator', role: '', status: 'active', cores: 0, score: 0, pin: this.newPin(), qr: this.token(), pinFails: 0, pinLock: 0, fx: [], cds: {}, bag: [], mission: null, ecto: 0, st: blank(), odo: null, odoAlt: null, trail: [], m: {}, cids: [], kit: [], rec: false, turns: [], nextMission: s.huntAt + (30 + rand(s.rng) * 60) * SEC });
      delete p.out; delete p.punished; delete p.hold; delete p.caughtAt; delete p.caughtBy; delete p.blur; delete p.snap; delete p.shots;
      p.credits = (cfg.wallet === 'global' ? 0 : cfg.creditsStart + (cfg.perks ? Math.min(50, p.level * 2) : 0)) + (cfg.wallet === 'match' ? 0 : p.wallet);
      if (p.want !== 'watch' && !p.referee) playing.push(p); else p.status = 'out';
    }
    s.m.start = playing.length;
    this.logic.assign(this, playing); this.logic.begin?.(this);
    if (cfg.onCaught === 'jail' && this.uses('onCaught') || s.mode === 'jail') this.add({ k: 'jail', at: s.objs.find((o) => o.k === 'meet')?.at ?? this.spot(), r: 20 });
    this.emit('start', 'all', { n: cfg.hideSec });
    for (const p of playing) this.emit('role', [p.id], { x: p.role || p.team });
  }
  private uses(k: 'onCaught'): boolean { return k === 'onCaught' && ['classic', 'hotcold', 'witness', 'redlight', 'silence', 'mole', 'operator', 'jail'].includes(this.s.mode); }
  private startHunt(): void {
    const s = this.s;
    s.phase = 'playing'; s.nextIncome = this.now + MIN; s.nextCrate = this.cfg.crateMin ? this.now + this.cfg.crateMin * MIN : 0;
    this.logic.hunt?.(this); this.emit('hunt', 'all');
    if (this.logic.ping || this.logic.pings) { if (this.cfg.pingFirst) this.doPing(); else s.nextPing = this.now + this.pingEvery(); }
  }
  private pingEvery(): number {
    const s = this.s, k = this.cfg.pingDynamic && s.endsAt ? clamp((this.now - s.huntAt) / (s.endsAt - s.huntAt), 0, 1) : 0;
    return Math.max(10, this.cfg.pingSec * lerp(1, 0.5, k)) * SEC;
  }
  private finish(o: Outcome): void {
    this.turns();
    const s = this.s; if (s.phase === 'ended') return;
    const played = this.list((p) => p.team !== 'spectator'), secs = Math.max(0, Math.round((this.now - s.huntAt) / SEC)), solo = MODES[s.mode].kind === 'solo';
    for (const p of played) if (p.status === 'active' || p.status === 'frozen' || p.status === 'jailed') { p.st.survived ||= Math.max(0, this.now - s.huntAt); }
    for (const p of played) if (p.team !== 'hunter') p.score += Math.round(p.st.survived / 6000);
    s.phase = 'ended'; s.ended = this.now; s.claims = []; s.pings = []; s.sos = null;
    const won = new Set(o.ids), died = (p: Player): number => (won.has(p.id) ? FOREVER : p.caughtAt ?? FOREVER - 1);
    const order = [...played].sort((a, b) => Number(won.has(b.id)) - Number(won.has(a.id)) || (solo ? died(b) - died(a) : 0) || b.score - a.score || a.joined - b.joined);
    const awards = new Map<string, string[]>(played.map((p) => [p.id, []]));
    const best = (name: string, f: (p: Player) => number, min: number): void => { const w = [...played].sort((a, b) => f(b) - f(a))[0]; if (w && f(w) >= min) awards.get(w.id)!.push(name); };
    if (order.length > 1) {
      best('mvp', (p) => p.score, 1); best('hunter', (p) => p.st.tags, 1); best('runner', (p) => p.st.dist, 300); best('ghost', (p) => (p.team !== 'hunter' && p.st.survived > 5 * MIN ? 1000 - p.st.pinged : 0), 1);
      best('rescuer', (p) => p.st.rescues, 1); best('climber', (p) => p.st.climb, 12); best('rich', (p) => p.st.coins, 30); best('generous', (p) => p.st.given, 30); best('close', (p) => (p.st.close < 25 && won.has(p.id) && p.team !== 'hunter' ? 100 - p.st.close : 0), 1);
    }
    const humans = played.filter((p) => !p.bot).length, real = humans >= 3 ? 1 : humans === 2 ? 0.6 : 0.25;
    const rank: RankRow[] = order.map((p, i) => {
      const xp = Math.round((Math.min(60, secs / 60) * 2 + Math.min(12, p.st.tags) * 8 + Math.min(10, p.st.rescues) * 6 + Math.min(12, p.st.missions) * 5 + Math.min(12, p.st.objectives) * 5 + Math.min(20, p.st.dist / 250) + awards.get(p.id)!.length * 4 + (won.has(p.id) ? 25 : 8)) * real * (secs < 240 ? 0.3 : 1));
      return { id: p.id, place: i + 1, score: Math.round(p.score), won: won.has(p.id), awards: awards.get(p.id)!, xp, cores: p.cores + (humans >= 2 ? Math.round(xp / 5) : 0) };
    });
    s.result = { ...o, rank, at: this.now, secs } satisfies Result;
    this.emit('end', 'all', { x: o.side ?? o.ids[0] ?? 'draw' });
  }
  /** Runs after every change, so a round can never outlive its result. */
  private check(): void { if (this.s.phase !== 'playing') { if (this.s.phase === 'hiding' && this.active().length < Math.min(2, this.s.m.start ?? 2)) this.finish({ side: null, ids: this.active().map((p) => p.id), why: 'alone' }); return; } const o = this.logic.win(this); if (o) this.finish(o); }
  /** The original hunters win; if they all changed sides along the way, whoever hunts now. */
  hunters(why: string): Outcome { const all = this.list((p) => p.team === 'hunter' && !p.left && p.status !== 'out'), first = all.filter((p) => !p.caughtAt); return { side: 'hunter', ids: (first.length ? first : all).map((p) => p.id), why }; }
  hiders(why: string, all = false): Outcome { return { side: 'hider', ids: this.list((p) => p.team === 'hider' && !p.left && (all || p.status === 'active' || p.status === 'safe')).map((p) => p.id), why }; }
  side(team: Team, why: string): Outcome { return { side: team, ids: this.list((p) => p.team === team && !p.left).map((p) => p.id), why }; }

  /** Everyone is together: pins the same height for all phones. */
  calibrate(): void {
    const near = this.list((p) => p.alt.alt != null && this.fresh(p, MIN)); if (!near.length) { this.s.altRef = null; return; }
    const c = near.map((p) => this.pos(p)!), mid: LngLat = [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length];
    const group = near.filter((p) => dist(this.pos(p)!, mid) < 60); if (!group.length) return;
    const alts = group.map((p) => p.alt.alt!).sort((a, b) => a - b), ref = alts[Math.floor(alts.length / 2)]!;
    for (const p of group) p.alt = altCalibrate(p.alt, ref);
    this.s.altRef = ref;
  }

  /* ---------- positions ---------- */
  fix(id: string, raw: RawFix, real: number): boolean {
    this.clock(real);
    const p = this.p(id), s = this.s;
    if (!p || p.left || s.phase === 'ended' || !validFix(raw)) return false;
    const f: RawFix = { ...raw, t: Math.min(raw.t, real) };
    if (real - f.t > 10 * MIN) return false;
    const g = gpsUpdate(p.gps, f, this.cfg.speedLimit > 50 ? this.cfg.speedLimit / 3.6 : MAX_SPEED);
    if (f.mock && !p.mock && !p.bot) { p.mock = true; this.emit('mock', [s.host], { a: id }); }
    p.gps = g.s; p.alt = altUpdate(p.alt, f);
    if (!g.accepted) return false;
    p.fix = gpsAt(g.s); p.seen = real;
    const at = this.pos(p)!;
    if (this.live && p.team !== 'spectator' && p.status !== 'out' && !s.pausedAt) {
      if (p.odo && !p.fix.still && !g.relocated) {
        const d = dist(p.odo, at);
        if (d >= Math.max(8, p.fix.acc * 0.8)) { p.st.dist += d; p.odo = at; if (p.mission?.k === 'walk') p.mission.prog += d; }
        if (p.fix.acc < 15) p.st.top = Math.max(p.st.top, Math.min(12, p.fix.spd));
      } else if (!p.odo || g.relocated) p.odo = at;
      if (p.alt.alt != null && p.alt.sig < 4) { if (p.odoAlt == null) p.odoAlt = p.alt.alt; const d = p.alt.alt - p.odoAlt; if (Math.abs(d) >= 2.5) { if (d > 0) p.st.climb += d; p.odoAlt = p.alt.alt; } }
      const last = p.trail.at(-1); if (!last || this.now - last.t >= 8 * SEC) { p.trail.push({ t: this.now, p: at }); while (p.trail.length > 24) p.trail.shift(); }
      const tr = this.tracks.get(id) ?? []; const lt = tr[tr.length - 4];
      if (lt == null || this.now - lt >= 3500) { tr.push(this.now, +at[0].toFixed(6), +at[1].toFixed(6), p.alt.alt == null ? 0 : Math.round(p.alt.alt)); this.tracks.set(id, tr); }
      const lim = this.cfg.speedLimit;
      if (lim && p.fix.acc < 25 && p.fix.spd * 3.6 > lim) { p.fastSince ??= this.now; if (this.now - p.fastSince > 8 * SEC) { p.fastSince = this.now + 2 * MIN; this.emit('fast', 'all', { a: id }); } } else if ((p.fastSince ?? 0) < this.now) delete p.fastSince;
    }
    return true;
  }

  /* ---------- the heartbeat of the match, a couple of times per second ---------- */
  private turns(): void { for (const p of this.list()) if (p.team !== 'spectator' && p.turns?.at(-1)?.[1] !== p.team) (p.turns ??= []).push([this.now, p.team]); }
  tick(real: number): void {
    this.clock(real);
    const s = this.s, now = this.now;
    if (s.hostGone && real - s.hostGone > 40 * SEC) this.passHost();
    if (s.pausedAt || !this.live) { s.tickAt = now; return; }
    if (s.phase === 'hiding' && now >= s.huntAt) this.startHunt(); this.turns();
    for (const p of this.list()) if (p.fx.some((f) => f.until <= now)) p.fx = p.fx.filter((f) => f.until > now);
    if (s.phase === 'playing') {
      if (s.endsAt && now >= s.endsAt) { const o = this.logic.timeUp(this); if (o) { this.finish(o); return; } }
      this.tickZone(); this.tickPings(); this.tickObjs(); this.tickPeople(); this.tickXray(); this.tickClaims();
      this.logic.tick?.(this); this.check();
    } else this.check(); this.turns();
    s.tickAt = now;
  }
  private tickZone(): void {
    const s = this.s, z = zoneAt(s.zone, this.now);
    if (z.next && !z.moving) {
      const left = z.startAt - this.now;
      for (const w of [60, 10]) if (left <= w * SEC && left > w * SEC - 4000 && s.zoneTold !== z.startAt + w) { s.zoneTold = z.startAt + w; this.emit('zoneSoon', 'all', { n: w }); }
    } else if (z.moving && s.zoneTold !== z.startAt) { s.zoneTold = z.startAt; if (this.cfg.shrink !== 'smooth') this.emit('zoneMove', 'all'); }
    const dt = clamp(this.now - s.tickAt, 0, 5000), holes = s.objs.filter((o) => o.k === 'deadzone'), grace = this.cfg.zoneGrace * SEC;
    for (const p of this.active()) {
      if (p.team === 'hunter' || p.role === 'operator') continue;
      const at = this.pos(p); if (!at || !this.fresh(p, 30_000)) continue;
      const e = Math.max(edge(z.now, at), ...holes.map((o) => o.r - dist(o.at, at)));
      if (e <= 0) { if (p.out != null) { delete p.out; this.emit('back', [p.id]); } delete p.punished; continue; }
      if (e <= clamp(p.fix!.err, 5, 30)) { if (p.out != null) p.out += dt; continue; } // could be GPS error: stop the clock
      if (p.out == null) { p.out = this.now; this.emit('out', [p.id], { n: this.cfg.zoneGrace }); }
      const sh = this.has(p, 'shield');
      if (sh) { sh.n = (sh.n ?? 0) - dt; p.out += dt; if (sh.n <= 0) this.drop(p, 'shield'); continue; }
      if (this.now - p.out < grace || this.cfg.zoneOut === 'warn') continue;
      if (this.cfg.zoneOut === 'caught') { delete p.out; this.logic.fall(this, p, null, 'zone'); continue; }
      this.fx(p, 'exposed', 3000);
      if (!p.punished) { p.punished = true; this.emit('exposed', [p.id]); this.emit('seen', this.foes(p).map((q) => q.id), { a: p.id }); }
    }
  }

  private blur(p: Player, at: LngLat, r: number): LngLat {
    // Reuse the circle while they stay in it: averaging many random circles would give them away.
    if (p.blur && Math.abs(p.blur.r - r) < 1 && dist(p.blur.c, at) < r * 0.95) return p.blur.c;
    const c = dest(at, rand(this.s.rng) * 360, r * 0.85 * Math.sqrt(rand(this.s.rng))); p.blur = { c, r }; return c;
  }
  private pinned(who: Player, to: Audience, x: Partial<Ping> & Pick<Ping, 'at' | 'r'>): Ping {
    const s = this.s, key = JSON.stringify(to);
    s.pings = s.pings.filter((q) => q.who !== who.id || q.k === 'noise' || q.k === 'echo' || JSON.stringify(q.to) !== key);
    const until = this.cfg.pingShow ? this.now + this.cfg.pingShow * SEC : (s.nextPing > this.now ? s.nextPing : this.now + this.cfg.pingSec * SEC) + 5 * SEC;
    const q: Ping = { id: `p${++s.seq}`, who: who.id, t: this.now, until, to, k: 'pos', age: 0, named: this.cfg.pingNames, ...x }; s.pings.push(q); return q;
  }
  /** Everyone the ping would show right now, before anybody's items. */
  private plan(): PingPlan[] {
    const l = this.logic.pings?.(this) ?? [];
    return this.cfg.pingHunters && MODES[this.s.mode].kind === 'hunt' ? [...l, ...this.active('hunter').filter((p) => !this.has(p, 'ghost')).map((p): PingPlan => ({ p, to: 'hider' }))] : l;
  }
  /** Photos would undo the vague ping that some modes give to one single player. */
  private pictured({ to, r }: PingPlan): boolean { return !(Array.isArray(to) && r); }
  get camOn(): boolean { return this.cfg.pingCam !== 'off' && appliesTo('pingCam', this.s.mode); }
  /** When this phone should have its camera ready, if the next ping is going to show its player. */
  private shotAt(p: Player): number {
    const s = this.s, at = s.phase === 'hiding' ? (this.cfg.pingFirst ? s.huntAt : 0) : s.phase === 'playing' ? s.nextPing : 0;
    if (!at || !this.camOn || !p.cam || p.bot || p.status !== 'active' || (['camo', 'undercover', 'ghost', 'smoke', 'decoy', 'swap'] as const).some((k) => this.has(p, k))) return 0;
    return this.plan().some((q) => q.p === p && this.pictured(q)) ? at : 0;
  }
  doPing(): void {
    const s = this.s; s.nextPing = this.now + this.pingEvery(); s.freshAsked = false;
    if (this.logic.ping) { this.logic.ping(this); this.emit('ping', 'all', { n: 0 }); return; }
    const plan = this.plan(), skip = new Set<string>(), used = new Set<string>(); let shown = 0;
    for (const one of plan) {
      const { p, to, r = 0 } = one;
      const own = this.pos(p); if (!own) continue;
      if (this.has(p, 'camo') || this.has(p, 'undercover') || this.has(p, 'ghost')) { skip.add(p.id); continue; }
      const sw = this.has(p, 'swap'), mate = sw && this.p(sw.who!), de = this.has(p, 'decoy');
      let at = (mate && this.pos(mate)) || own; if (de) at = de.at!;
      const rad = Math.max(r, this.cfg.pingVague, this.has(p, 'smoke') ? 150 : 0);
      const ping = this.pinned(p, to, { at: rad ? this.blur(p, at, rad) : at, r: rad, age: de || mate ? 0 : Math.max(0, this.real - p.fix!.t), floor: rad || de || mate ? null : floorOf(p.alt, s.altRef) });
      // Smoke hides the photo too. A decoy repeats the last one, or its silence would give it away.
      if (this.camOn && p.cam && !p.bot && this.pictured(one) && !this.has(p, 'smoke')) { if (!de && !mate) { ping.ask = true; p.snap = { t: this.now, until: this.now + 30 * SEC }; } else if (p.shots) { ping.cam = p.shots; ping.camAt = this.now + (4 + rand(s.rng) * 5) * SEC; } }
      if (!used.has(p.id)) { shown++; p.st.pinged++; if (!de && !mate) this.emit('pinged', [p.id], { n: rad }); }
      used.add(p.id);
    }
    for (const p of this.list()) for (const k of ['camo', 'decoy', 'smoke', 'swap'] as const) if ((used.has(p.id) || skip.has(p.id)) && this.has(p, k)) { this.drop(p, k); if (k !== 'smoke') this.emit('missed', [p.id], { x: k }); }
    if (plan.length) this.emit('ping', 'all', { n: shown, x: String(skip.size) });
  }
  ripple(at: LngLat, r: number, k: 'noise' | 'echo', who: string): void {
    this.s.pings.push({ id: `p${++this.s.seq}`, who, at, r, t: this.now, until: this.now + 25 * SEC, to: 'hunter', k: 'noise', age: 0, named: false });
    this.emit('noise', 'hunter', { at }); void k;
  }
  /** Tells whoever got these pings that their photo is here. */
  private snapIn(l: Ping[]): void { for (const q of l) this.emit('snapIn', q.to, { x: q.id, ...(q.named && { a: q.who }), ...(q.cam && { cam: q.cam }) }); }
  private snap(p: Player, a: Extract<Act, { k: 'snap' }>): ActResult {
    const w = p.snap, want = this.cfg.pingCam; if (!w || w.t !== a.t) return err('late'); delete p.snap;
    const cam: Shots = { ...(a.back && want !== 'front' && { back: a.back }), ...(a.front && want !== 'back' && { front: a.front }) }; if (!cam.back && !cam.front) return OK;
    p.shots = cam; (this.s.snaps ??= []).push({ t: w.t, who: p.id, cam });
    const l = this.s.pings.filter((q) => q.who === p.id && q.t === w.t && q.ask); for (const q of l) { q.cam = cam; delete q.ask; } this.snapIn(l); return OK;
  }
  askPhoto(p: Player, secs: number): void { p.m.photoUntil = this.now + secs * SEC; this.emit('photo', [p.id], { n: secs }); }
  private foeSide(p: Player): Audience { return p.team === 'solo' ? this.active().filter((q) => q !== p).map((q) => q.id) : p.team === 'hider' ? 'hunter' : p.team === 'hunter' ? 'hider' : p.team === 'red' ? 'blue' : 'red'; }
  caughtMoving(p: Player): void { if (this.has(p, 'exposed')) return; this.fx(p, 'exposed', 10 * SEC); this.emit('moved', [p.id]); this.emit('seen', 'hunter', { a: p.id }); }
  private tickPings(): void {
    const s = this.s; s.pings = s.pings.filter((q) => q.until > this.now);
    if (!this.logic.ping && !this.logic.pings) return;
    if (!s.freshAsked && s.nextPing - this.now < 12 * SEC) { s.freshAsked = true; this.emit('fresh', 'all'); }
    if (this.now >= s.nextPing) this.doPing();
    for (const q of s.pings) if (q.camAt && this.now >= q.camAt) { delete q.camAt; this.snapIn([q]); }
    for (const p of this.list()) if (p.snap && this.now > p.snap.until) delete p.snap;
    for (const p of this.active()) if (p.m.photoUntil && this.now >= p.m.photoUntil) {
      delete p.m.photoUntil; const at = this.pos(p);
      if (at) { this.pinned(p, this.foeSide(p), { at, r: 0, age: this.real - p.fix!.t, floor: floorOf(p.alt, s.altRef) }); p.st.pinged++; this.emit('pinged', [p.id], { n: 0 }); }
    }
  }

  private tickObjs(): void {
    const s = this.s, cfg = this.cfg, now = this.now, people = this.active().filter((p) => this.fresh(p, 12_000) && p.role !== 'operator');
    const coins = s.objs.filter((o) => o.k === 'coin' || o.k === 'core').length;
    if (coins < cfg.coins && now >= s.nextCoin) {
      const first = now - s.huntAt < 4 * SEC; s.nextCoin = now + (first ? 0 : 6 * SEC);
      for (let i = 0; i < (first ? cfg.coins : 1); i++) { const rare = rand(s.rng) < 0.04; this.add({ k: rare ? 'core' : 'coin', at: this.spot(15), r: 10, n: rare ? randInt(s.rng, 1, 3) : pick(s.rng, [5, 5, 10, 10, 10, 15, 25])! }); }
    }
    if (s.nextCrate && now >= s.nextCrate) { s.nextCrate = now + cfg.crateMin * MIN; const o = this.add({ k: 'crate', at: this.spot(), r: 12, until: now + 12 * MIN }); this.emit('crate', 'all', { at: o.at }); }
    for (const o of [...s.objs]) {
      if (o.k === 'coin' || o.k === 'core') {
        const p = people.find((q) => this.within(q, o, this.has(q, 'magnet') ? 35 : 0)); if (!p) continue;
        this.remove(o);
        if (o.k === 'core') { p.cores = Math.min(12, p.cores + o.n!); this.emit('core', [p.id], { n: o.n }); }
        else { this.pay(p, o.n!); p.st.coins += o.n!; p.score += Math.round(o.n! / 5); if (s.mode === 'gold') p.m.gold = (p.m.gold ?? 0) + o.n!; if (p.mission?.k === 'coins') p.mission.prog++; this.emit('coin', [p.id], { n: o.n }); }
      } else if (o.k === 'crate') { const p = people.find((q) => this.hold(q, o, 5 * SEC)); if (p) { this.remove(o); this.open(p); } }
      else if (o.k === 'mine' || o.k === 'glue') {
        const by = this.p(o.by!); if (!by) { this.remove(o); continue; }
        const p = this.foes(by).find((q) => this.fresh(q, 12_000) && this.surelyIn(q, o)); if (!p) continue;
        this.remove(o); const team = by.team === 'solo' ? [by.id] : by.team;
        if (o.k === 'mine') { this.fx(p, 'exposed', 6 * SEC); this.emit('mine', team, { a: p.id, at: o.at }); this.emit('mined', [p.id]); }
        else { this.fx(p, 'stuck', 45 * SEC, { at: o.at }); this.emit('glue', team, { a: p.id, at: o.at }); this.emit('glued', [p.id], { n: 45 }); }
      } else if (o.k === 'drone') { const by = this.p(o.by!); if (by) for (const p of this.foes(by)) if (!this.has(p, 'undercover') && this.within(p, o)) this.fx(p, 'exposed', 2500); }
      else if (o.k === 'nuke' && now >= o.until!) {
        const by = this.p(o.by!); let n = 0;
        if (by) for (const p of this.foes(by)) if (this.fresh(p, 20_000) && this.surelyIn(p, o) && !this.has(p, 'immune') && this.logic.canTag(this, by, p) === null) { n++; this.applyTag(by, p, 'nuke'); }
        this.emit('nuked', 'all', { n, at: o.at }); this.remove(o);
      }
      if (o.until && now >= o.until && o.k !== 'nuke' && o.k !== 'meteor') this.remove(o);
    }
  }
  private open(p: Player): void {
    const s = this.s, r = rand(s.rng), own = shuffle(s.rng, ITEM_IDS).find((i) => this.allowed(p, i) && ITEMS[i].cost <= 160);
    p.st.crates++; p.score += 25;
    if (r < 0.45 && own) { p.bag.push(own); this.emit('opened', 'all', { a: p.id }); this.emit('gift', [p.id], { x: own }); }
    else if (r < 0.55) { const n = randInt(s.rng, 3, 6); p.cores = Math.min(12, p.cores + n); this.emit('opened', 'all', { a: p.id }); this.emit('core', [p.id], { n }); }
    else { const n = randInt(s.rng, 6, 16) * 10; this.pay(p, n); this.emit('opened', 'all', { a: p.id }); this.emit('coin', [p.id], { n }); }
  }

  private tickPeople(): void {
    const s = this.s, cfg = this.cfg, now = this.now, income = now >= s.nextIncome;
    if (income) s.nextIncome += Math.max(MIN, Math.floor((now - s.nextIncome) / MIN) * MIN + MIN);
    const dt = clamp(now - s.tickAt, 0, 2000), jail = s.objs.find((o) => o.k === 'jail');
    for (const p of this.active()) {
      if (income && cfg.wallet !== 'global') this.pay(p, cfg.creditsMin * (this.has(p, 'boost') ? 2 : 1));
      const at = this.pos(p);
      const st = this.has(p, 'stuck');
      if (st?.at && at && this.fresh(p) && dist(at, st.at) - p.fix!.acc > 18) { st.until += dt; if (!this.has(p, 'exposed')) this.emit('exposed', [p.id]); this.fx(p, 'exposed', 3000); }
      const lk = this.has(p, 'locked'); if (lk?.at && at && dist(at, lk.at) - Math.min(15, p.fix!.acc) > 20) lk.until += dt;
      if (p.team !== 'hunter') {
        const h = this.foes(p).filter((q) => !this.has(q, 'ghost') && this.fresh(q, 20_000)), n = this.nearest(p, h), g = n && this.gap(p, n);
        if (g != null) p.st.close = Math.min(p.st.close, Math.round(g));
        const gut = this.has(p, 'gut');
        if (gut && now >= (gut.n ?? 0)) { const fake = (s.m.clones ?? 0) > now; if (g != null && g <= 100) { gut.n = now + 20 * SEC; this.emit('hunch', [p.id], { a: n!.id, n: Math.max(10, Math.round(g / 10) * 10) }); } else if (fake) { gut.n = now + 20 * SEC; const d = pick(s.rng, this.foes(p)); if (d) this.emit('hunch', [p.id], { a: d.id, n: randInt(s.rng, 3, 9) * 10 }); } }
      }
      if ((s.mode === 'hotcold' && p.team === 'hunter') || this.has(p, 'thermal')) {
        const n = this.nearest(p, this.foes(p)), d = n ? this.gap(p, n)! : 9999, old = p.m.temp;
        if (!old || now - old.t >= 4000) p.m.temp = { l: heatOf(d), d, t: now, tr: !old || Math.abs(old.d - d) < 3 ? 0 : d < old.d ? 1 : -1 };
      } else if (p.m.temp) delete p.m.temp;
      this.tickMission(p);
    }
    // rescues
    const need = cfg.thawSec * SEC;
    if (s.mode === 'freeze') for (const t of this.list((p) => p.status === 'frozen')) {
      const at = this.pos(t); if (!at) continue;
      const o: Obj = { id: `ice:${t.id}`, k: 'beacon', at, r: 10, t: 0 }, by = this.active('hider').find((p) => this.hold(p, o, need));
      if (by) { t.status = 'active'; this.fx(t, 'immune', 15 * SEC); by.st.rescues++; by.score += 60; this.pay(by, cfg.creditsTag / 2); this.emit('freed', 'all', { a: t.id, b: by.id }); }
    }
    if (jail) { const inside = this.list((p) => p.status === 'jailed' && this.within(p, jail)), by = inside.length ? this.active('hider').find((p) => this.hold(p, jail, need)) : undefined;
      if (by) { for (const p of inside) { p.status = 'active'; this.fx(p, 'immune', 30 * SEC); } this.fx(by, 'immune', 30 * SEC); by.st.rescues += inside.length; by.score += 60 * inside.length; this.pay(by, cfg.creditsTag / 2); this.emit('jailbreak', 'all', { a: by.id, n: inside.length }); } }
    for (const p of this.list()) {
      if (p.status === 'out' && cfg.ghosts && p.team !== 'spectator') p.ecto = Math.min(100, p.ecto + dt / 6000);
      if (p.team !== 'spectator' && p.status === 'active' && !p.bot && p.role !== 'operator') { const gone = p.fix ? this.real - p.fix.t : this.real - s.started; if (gone > 45 * SEC && gone - (dt || 500) <= 45 * SEC) this.emit('signal', [p.id]); }
    }
    if (cfg.tagAuto && cfg.tagMethods.length) this.autoTag();
  }
  private tickMission(p: Player): void {
    const s = this.s, x = p.mission, at = this.pos(p);
    if (!this.cfg.missions || !at) return;
    if (!x) {
      if (this.now < p.nextMission) return;
      const base = { id: `m${++s.seq}`, prog: 0, until: this.now + 8 * MIN }, r = s.rng;
      const list: Mission[] = [{ ...base, k: 'reach', goal: 1, pay: 40, at: this.spot(), r: 15 }, { ...base, k: 'walk', goal: 400, pay: 35 }];
      if (this.cfg.coins >= 5) list.push({ ...base, k: 'coins', goal: 3, pay: 45 });
      if (p.team === 'hider') list.push({ ...base, k: 'still', goal: 90, pay: 40 }, { ...base, k: 'dare', goal: 20, pay: 70, r: 80 });
      p.mission = pick(r, list)!; this.emit('mission', [p.id], { x: p.mission.k }); return;
    }
    const dt = clamp(this.now - s.tickAt, 0, 2000) / SEC;
    if (x.k === 'reach' && this.within(p, { id: x.id, k: 'task', at: x.at!, r: x.r!, t: 0 })) x.prog = 1;
    if (x.k === 'still') { if (!x.at || dist(x.at, at) > 15 + p.fix!.acc) { x.at = at; x.prog = 0; } else x.prog += dt; }
    if (x.k === 'dare' && this.nearest(p, this.foes(p), 80)) x.prog += dt;
    if (x.prog >= x.goal) { const n = x.pay * (this.has(p, 'boost') ? 2 : 1); this.pay(p, n); p.st.missions++; p.score += 30; p.mission = null; p.nextMission = this.now + 75 * SEC; this.emit('done', [p.id], { n, x: x.k }); }
    else if (this.now > x.until) { p.mission = null; p.nextMission = this.now + 45 * SEC; }
  }

  /* ---------- tagging ---------- */
  canTag(h: Player, t: Player): ActErr | null {
    if (this.s.phase !== 'playing') return 'phase';
    if (h.id === t.id || t.team === 'spectator' || t.status !== 'active') return 'who';
    if (h.status !== 'active' || h.team === 'spectator') return 'status';
    if (this.has(h, 'locked')) return 'locked';
    if (this.has(h, 'tagcd')) return 'wait';
    const e = this.logic.canTag(this, h, t); if (e) return e;
    return this.has(t, 'immune') ? 'immune' : null;
  }
  private reach(h: Player, t: Player): ActErr | null {
    if (!this.fresh(h) || !this.fresh(t)) return 'stale';
    if (this.gap(h, t)! > this.cfg.tagRadius) return 'far';
    return this.cfg.altitude && sameLevel(h.alt, t.alt) === 'other' ? 'floor' : null;
  }
  private autoTag(): void {
    for (const h of this.active()) for (const t of this.foes(h)) {
      const key = `${h.id}>${t.id}`;
      if (this.canTag(h, t) || this.reach(h, t) || h.fix!.acc > 20 || t.fix!.acc > 20 || this.s.claims.some((c) => c.target === t.id)) { this.near.delete(key); continue; }
      const since = this.near.get(key) ?? this.now; this.near.set(key, since);
      if (this.now - since >= 3000) { this.near.delete(key); this.claim(h, t, 'auto'); }
    }
  }
  private claim(h: Player, t: Player, how: Claim['how'], photo?: string): void {
    if (!this.cfg.tagConfirm && how !== 'photo') { this.applyTag(h, t, how); return; }
    const c: Claim = { id: `c${++this.s.seq}`, by: h.id, target: t.id, how, t: this.now, until: this.now + 20 * SEC, state: 'open', ...(photo && { photo }) };
    this.s.claims.push(c); this.emit('claim', [t.id], { a: h.id, x: c.id }); this.emit('claimed', [h.id], { b: t.id });
  }
  private tickClaims(): void {
    for (const c of [...this.s.claims]) {
      const h = this.p(c.by), t = this.p(c.target);
      if (!h || !t || t.status !== 'active' || h.status === 'out') { this.s.claims = this.s.claims.filter((q) => q !== c); continue; }
      if (this.now < c.until) continue;
      this.s.claims = this.s.claims.filter((q) => q !== c);
      if (c.state === 'open') this.applyTag(h, t, c.how); else this.emit('void', [c.by, c.target], { a: c.by, b: c.target });
    }
  }
  applyTag(h: Player, t: Player, how: How): void {
    if (t.status !== 'active') return;
    this.s.claims = this.s.claims.filter((c) => c.target !== t.id);
    if (this.logic.before?.(this, h, t)) { this.check(); return; }
    if (this.has(t, 'secondlife')) { this.drop(t, 'secondlife'); this.fx(t, 'immune', 45 * SEC); this.emit('life', 'all', { a: t.id, b: h.id }); return; }
    h.st.tags++; h.score += 100; this.pay(h, this.cfg.creditsTag);
    if (this.logic.onTag) this.logic.onTag(this, h, t, how); else this.logic.fall(this, t, h, how);
    this.check();
  }
  catchHider(t: Player, by: Player | null, how: How): void {
    this.clear(t); t.caughtAt = this.now; t.caughtBy = by?.id; t.st.survived = this.now - this.s.huntAt;
    this.emit('caught', 'all', { a: by?.id, b: t.id, x: how });
    if (this.cfg.onCaught === 'join' && this.uses('onCaught') && this.s.mode !== 'jail') { t.team = 'hunter'; t.role = 'turned'; }
    else if ((this.cfg.onCaught === 'jail' && this.uses('onCaught')) || this.s.mode === 'jail') { t.status = 'jailed'; delete t.caughtAt; }
    else { t.status = 'out'; this.logic.drop?.(this, t); }
  }
  eliminate(t: Player, by: Player | null, how: How, silent = false): void {
    this.clear(t); t.status = 'out'; t.caughtAt = this.now; t.caughtBy = by?.id; t.st.survived = Math.max(0, this.now - this.s.huntAt);
    if (!silent) this.emit('caught', 'all', { a: by?.id, b: t.id, x: how });
    this.logic.drop?.(this, t);
  }

  /* ---------- items ---------- */
  allowed(p: Player, i: ItemId): boolean { return itemAllowed(i, p.team, this.s.mode, this.cfg); }
  price(i: ItemId): number { return itemPrice(i, this.cfg); }
  private buy(p: Player, a: Extract<Act, { k: 'buy' }>): ActResult {
    const s = this.s, i = a.item, d = Object.hasOwn(ITEMS, i) ? ITEMS[i] : undefined;
    if (!d || !this.allowed(p, i)) return err('item');
    if (p.status !== 'active' || p.team === 'spectator') return err('status');
    if (s.phase !== 'playing' && !(s.phase === 'hiding' && d.early)) return err('phase');
    if (this.has(p, 'jammed')) return err('emp');
    if (d.keep && p.kit?.includes(i)) return err('useless');
    const free = p.bag.indexOf(i), cost = free >= 0 ? 0 : this.price(i), tk = `${p.team === 'solo' ? p.id : p.team}:${i}`, cd = Math.max(p.cds[i] ?? 0, d.team ? s.teamCd[tk] ?? 0 : 0);
    if (cd > this.now) return err('wait', Math.ceil((cd - this.now) / SEC));
    if (p.credits < cost) return err('credits', cost - p.credits);
    if (d.need === 'point' && (!isLngLat(a.at) || !inside(s.area, a.at))) return err('place');
    const e = d.keep ? null : this.use(p, i, a.at, a.who);
    if (e) { if (e === 'useless') p.cds[i] = this.now + 20 * SEC; return err(e); }
    // Paid only once the item is really in play, in the same step.
    if (free >= 0) p.bag.splice(free, 1); else p.credits -= cost;
    if (d.keep) (p.kit ??= []).push(i); else p.cds[i] = this.now + d.cd * SEC; if (d.team) s.teamCd[tk] = this.now + d.cd * SEC;
    p.st.items++; this.emit('buy', [p.id], { x: i, n: cost });
    return OK;
  }
  /** Turns on something already unlocked. */
  private turnOn(p: Player, i: ItemId): ActResult {
    if (i !== 'xray' || !p.kit?.includes(i)) return err('item'); if (p.status !== 'active') return err('status'); if (this.s.phase !== 'playing') return err('phase');
    if (this.has(p, 'jammed')) return err('emp'); if (this.blind(p)) return err('blind'); if (!this.fresh(p, 20_000)) return err('stale');
    const cd = p.cds[i] ?? 0, d = ITEMS[i]; if (cd > this.now) return err('wait', Math.ceil((cd - this.now) / SEC));
    p.cds[i] = this.now + (d.dur! + d.cd) * SEC; this.fx(p, i, d.dur! * SEC, { ids: [] }); this.tickXray(); this.emit('xray', [p.id], { n: this.has(p, i)!.ids!.length }); return OK;
  }
  /** Close enough to be seen through walls, and not hidden from every sensor. */
  private xrays(o: Player, t: Player): boolean { return !!this.has(o, 'xray') && t.status === 'active' && t.team !== 'spectator' && (o.team === 'solo' || o.team !== t.team) && !this.has(t, 'undercover') && !this.has(t, 'ghost') && this.fresh(t, 30_000) && (this.gap(o, t) ?? 1e9) <= ITEMS.xray.r!; }
  /** Whoever comes into view gets one warning per use. */
  private tickXray(): void { for (const p of this.active()) { const f = this.has(p, 'xray'); if (!f) continue; const l = this.foes(p).filter((q) => !f.ids?.includes(q.id) && this.xrays(p, q)).map((q) => q.id); if (l.length) { f.ids = [...(f.ids ?? []), ...l]; this.emit('xrayed', l); } } }
  private use(p: Player, i: ItemId, at?: LngLat, who?: string): ActErr | null {
    const s = this.s, d = ITEMS[i], foes = this.foes(p), here = this.pos(p), dur = (d.dur ?? 0) * SEC, foeIds = foes.map((q) => q.id), mine = p.team === 'solo' ? [p.id] : p.team;
    switch (i) {
      case 'scan': {
        if (!here || !this.fresh(p)) return 'stale';
        const hit = foes.filter((q) => !this.has(q, 'undercover') && this.fresh(q, 30_000) && this.gap(p, q)! <= d.r!);
        for (const q of hit) { this.fx(q, 'exposed', dur); this.emit('scanned', [q.id]); }
        this.emit('scan', mine, { a: p.id, n: hit.length, at: here }); return null;
      }
      case 'track': {
        const t = here && this.nearest(p, foes); if (!t) return 'useless';
        const old = t.trail.findLast((q) => this.now - q.t >= 90 * SEC) ?? t.trail[0], mid = t.trail.findLast((q) => this.now - q.t >= 45 * SEC) ?? t.trail.at(-1);
        const still = !old || !mid || dist(old.p, mid.p) < 12;
        this.emit('track', [p.id], still ? { x: 'still' } : { n: Math.round((bearing(old.p, mid.p) + (this.has(t, 'falsetrail') ? 180 : 0)) % 360) }); this.emit('tracked', [t.id]); return null;
      }
      case 'mine': case 'glue':
        if (!here || dist(here, at!) > 250) return 'far';
        this.add({ k: i, at: at!, r: d.r!, by: p.id, team: p.team, until: this.now + 30 * MIN }); return null;
      case 'drone': this.add({ k: 'drone', at: at!, r: d.r!, by: p.id, team: p.team, until: this.now + dur }); this.emit('drone', 'all', { at }); return null;
      case 'nuke': this.add({ k: 'nuke', at: at!, r: d.r!, by: p.id, team: p.team, until: this.now + dur }); this.emit('nuke', 'all', { at, n: d.dur }); return null;
      case 'deadzone': this.add({ k: 'deadzone', at: at!, r: d.r!, by: p.id, team: p.team, until: this.now + dur }); this.emit('dead', 'all', { at }); return null;
      case 'zonemove': { const z = shiftZone(s.zone, this.now, at!, radiusOf(zoneAt(s.zone, this.now).now)); if (!z) return 'late'; s.zone = z; return null; }
      case 'blackout': for (const q of foes) this.fx(q, 'blackout', dur); this.emit('blackout', foeIds, { n: d.dur }); return null;
      case 'clones': s.m.clones = this.now + dur; return null;
      case 'snapshot': { const t = pick(s.rng, foes.filter((q) => !q.bot && !q.m.photoUntil && q.online)); if (!t) return 'useless'; this.askPhoto(t, d.dur!); return null; }
      case 'decoy': this.fx(p, 'decoy', FOREVER, { at }); return null;
      case 'camo': case 'smoke': case 'secondlife': if (this.has(p, i)) return 'useless'; this.fx(p, i, FOREVER); return null;
      case 'shield': this.fx(p, 'shield', FOREVER, { n: (this.has(p, 'shield')?.n ?? 0) + dur }); return null;
      case 'freeze': {
        const hit = here ? foes.filter((q) => this.fresh(q, 30_000) && this.gap(p, q)! <= d.r!) : []; if (!hit.length) return 'useless';
        for (const q of hit) this.fx(q, 'locked', dur, { at: this.pos(q)! }); this.emit('freeze', hit.map((q) => q.id), { n: d.dur }); return null;
      }
      case 'swap': { const t = who ? this.p(who) : undefined; if (!t || !this.mates(p).includes(t) || !this.pos(t)) return 'who'; this.fx(p, 'swap', FOREVER, { who: t.id }); this.fx(t, 'swap', FOREVER, { who: p.id }); return null; }
      case 'emp': for (const q of foes) this.fx(q, 'jammed', dur); this.emit('emp', foeIds, { n: d.dur }); return null;
      case 'jam': if (!s.nextPing) return 'useless'; s.nextPing += MIN; s.freshAsked = false; this.emit('jam', 'all'); return null;
      case 'oracle': { const z = s.zone.stages.at(-1); if (!z) return 'useless'; this.fx(p, 'oracle', FOREVER, { at: center(z.to), n: radiusOf(z.to) }); this.emit('oracle', [p.id], { at: center(z.to) }); return null; }
      case 'airdrop': this.add({ k: 'crate', at: at!, r: 12, until: this.now + 12 * MIN }); this.emit('crate', 'all', { at }); return null;
      case 'gut': case 'ghost': case 'undercover': case 'falsetrail': case 'magnet': case 'boost': case 'thermal': this.fx(p, i, dur); return null;
      case 'xray': return 'item';
    }
  }

  /* ---------- requests from phones ---------- */
  act(id: string, a: Act, real: number, cid?: string): ActResult {
    this.clock(real);
    const p = this.p(id); if (!p) return err('who');
    // The same request sent twice over a bad connection runs once.
    if (cid) { if (p.cids.includes(cid)) return OK; }
    const r = this.run(p, a);
    if (cid && r.ok) { p.cids.push(cid); if (p.cids.length > 30) p.cids.shift(); }
    if (r.ok && this.live) this.check();
    return r;
  }
  private run(p: Player, a: Act): ActResult {
    const s = this.s, boss = s.host === p.id, lobby = s.phase === 'lobby';
    switch (a.k) {
      case 'ready': p.ready = a.on; return OK;
      case 'want': if (!lobby) return err('phase'); p.want = a.side; if (a.side !== 'watch') p.referee = false; return OK;
      case 'remote': if (!lobby) return err('phase'); p.remote = a.on; return OK;
      case 'pingcam': if (!this.camOn) return err('off'); p.cam = a.on; if (!a.on) delete p.snap; return OK;
      case 'rec': if (!this.cfg.povs && a.on) return err('off'); if (!!p.rec !== a.on) { p.rec = a.on; if (this.live) this.emit('rec', 'all', { a: p.id, x: a.on ? 'on' : 'off' }); } return OK;
      case 'referee': if (!boss) return err('host'); if (!lobby) return err('phase'); p.referee = a.on; p.want = a.on ? 'watch' : null; return OK;
      case 'spots': if (!boss || !Array.isArray(a.spots)) return err('host'); s.spots = a.spots.filter(isLngLat).filter((q) => inside(s.area, q)).slice(0, 400); return OK;
      case 'config': {
        if (!boss) return err('host'); if (!lobby) return err('phase');
        const mode = a.mode && MODE_IDS.includes(a.mode) ? a.mode : s.mode, area = a.area ? cleanShape(a.area) : s.area;
        if (!area) return err('area');
        if (JSON.stringify(area) !== JSON.stringify(s.area)) s.spots = [];
        const base = mode !== s.mode && !a.cfg ? {} : { ...s.cfg, ...((a.cfg ?? {}) as object) };
        const was = this.cfg.pingCam; s.mode = mode; s.area = area; s.zone = { base: area, stages: [] }; s.cfg = cleanSettings(base, MODES[mode].defaults, mode); if (typeof a.name === 'string') s.name = a.name.trim().slice(0, 40);
        // Agreeing to one camera is not agreeing to another.
        if (s.cfg.pingCam !== was) for (const q of this.list()) delete q.cam;
        return OK;
      }
      case 'start': {
        if (!boss) return err('host'); if (!lobby) return err('phase');
        const n = this.list((q) => !q.left && q.want !== 'watch' && !q.referee).length; if (n < MODES[s.mode].min) return err('few', MODES[s.mode].min);
        this.begin(); return OK;
      }
      case 'rematch': {
        if (!boss) return err('host'); if (s.phase !== 'ended') return err('phase');
        // Same code, same settings, same people.
        s.phase = 'lobby'; s.result = null; s.claims = []; s.pings = []; s.objs = s.objs.filter((o) => o.k === 'meet'); s.zone = { base: s.area, stages: [] }; s.m = {};
        for (const q of this.list()) { if (q.left || (!q.online && !q.bot)) { delete s.players[q.id]; continue; } q.team = 'spectator'; q.role = ''; q.status = 'active'; q.ready = !!q.bot; q.fx = []; q.m = {}; q.wallet = 0; q.kit = []; q.rec = false; delete q.snap; delete q.shots; }
        return OK;
      }
      case 'kick': if (!boss || a.who === p.id || !this.p(a.who)) return err('host'); this.leave(a.who, this.real, true); return OK;
      case 'host': { const t = this.p(a.who); if (!boss || !t || t.bot || t.left) return err('host'); s.host = s.owner = t.id; this.emit('host', 'all', { a: t.id }); return OK; }
      case 'pause': if (!boss) return err('host'); if (!this.live || s.pausedAt) return err('phase'); s.pausedAt = this.real; this.emit('pause', 'all'); return OK;
      case 'resume': if (!boss) return err('host'); if (!s.pausedAt || s.sos) return err('phase'); this.unpause(); this.emit('resume', 'all'); return OK;
      case 'extend': if (!boss) return err('host'); if (!this.live || !s.endsAt) return err('phase'); s.endsAt += clamp(Math.round(a.min), 1, 120) * MIN; this.emit('extend', 'all', { n: clamp(Math.round(a.min), 1, 120) }); return OK;
      case 'end': if (!boss) return err('host'); if (!this.live) return err('phase'); if (s.pausedAt) { s.sos = null; this.unpause(); } this.finish(s.phase === 'hiding' ? { side: null, ids: [], why: 'host' } : { ...(this.logic.win(this) ?? { side: null, ids: [] }), why: 'host' }); return OK;
      case 'calibrate': if (!boss) return err('host'); this.calibrate(); return OK;
      case 'meet': if (!boss || !isLngLat(a.at)) return err('host'); s.objs = s.objs.filter((o) => o.k !== 'meet'); this.add({ k: 'meet', at: a.at, r: 15 }); return OK;
      case 'sos': if (!this.live) return err('phase'); if (!s.pausedAt) s.pausedAt = this.real; s.sos = { by: p.id, t: this.real }; this.emit('sos', 'all', { a: p.id, ...(this.pos(p) && { at: this.pos(p)! }) }); return OK;
      case 'sosEnd': if (!s.sos || (s.sos.by !== p.id && !boss)) return err('host'); this.endSos(); return OK;
    }
    if (a.k === 'give') return this.give(p, a);
    if (!this.live) return err('phase');
    if (s.pausedAt) return err('paused');
    const own = this.logic.act?.(this, p, a); if (own) return own;
    switch (a.k) {
      case 'buy': return this.buy(p, a);
      case 'use': return this.turnOn(p, a.item);
      case 'snap': return this.snap(p, a);
      case 'tag': return this.tag(p, a);
      case 'claim': {
        const c = s.claims.find((q) => q.id === a.id && q.target === p.id && q.state === 'open'), h = c && this.p(c.by); if (!c || !h) return err('who');
        if (a.ok) { this.applyTag(h, p, c.how); return OK; }
        const judge = [this.p(s.host)!, ...shuffle(s.rng, this.list((q) => q.online && !q.bot && !q.left))].find((q) => q && q.online && q.id !== c.by && q.id !== c.target);
        if (!judge) { s.claims = s.claims.filter((q) => q !== c); this.emit('void', [c.by, c.target], { a: c.by, b: c.target }); return OK; }
        c.state = 'disputed'; c.judge = judge.id; c.until = this.now + MIN; this.emit('disputed', [c.by, c.target, judge.id], { a: c.by, b: c.target }); return OK;
      }
      case 'judge': {
        const c = s.claims.find((q) => q.id === a.id && q.judge === p.id), h = c && this.p(c.by), t = c && this.p(c.target); if (!c || !h || !t) return err('who');
        s.claims = s.claims.filter((q) => q !== c); if (a.ok) this.applyTag(h, t, c.how); else { this.fx(h, 'tagcd', 5 * SEC); this.emit('void', [c.by, c.target], { a: c.by, b: c.target }); } return OK;
      }
      case 'bribe': {
        const c = s.claims.find((q) => q.id === a.id && q.target === p.id && q.state === 'open'), n = Math.floor(a.n); if (!this.cfg.bribe) return err('off'); if (!c) return err('who');
        if (!(n >= 1)) return err('amount'); if (n > p.credits) return err('credits'); c.bribe = n; c.until = Math.max(c.until, this.now + 15 * SEC); this.emit('bribe', [c.by], { a: p.id, n, x: c.id }); return OK;
      }
      case 'bribeOk': {
        const c = s.claims.find((q) => q.id === a.id && q.by === p.id && q.bribe), t = c && this.p(c.target); if (!c || !t) return err('who');
        if (!a.ok) { delete c.bribe; return OK; } if (t.credits < c.bribe!) return err('credits');
        t.credits -= c.bribe!; p.credits += c.bribe!; s.claims = s.claims.filter((q) => q !== c); this.fx(t, 'immune', 60 * SEC); this.emit('bribed', [t.id, p.id], { a: t.id, b: p.id, n: c.bribe }); return OK;
      }
      case 'bump': {
        if (!this.cfg.tagMethods.includes('bump')) return err('method');
        const t0 = clamp(a.t, this.real - 5000, this.real); this.bumps = this.bumps.filter((b) => this.real - b.t < 4000 && b.id !== p.id);
        for (const b of this.bumps) {
          const q = this.p(b.id); if (!q || Math.abs(b.t - t0) > 700) continue;
          const g = this.gap(p, q); if (g != null && g > 80) continue;
          const [h, t] = !this.canTag(p, q) ? [p, q] : !this.canTag(q, p) ? [q, p] : [null, null]; if (!h || !t) continue;
          this.bumps = []; this.applyTag(h, t, 'bump'); return OK;
        }
        this.bumps.push({ id: p.id, t: t0 }); return { ok: true, x: 'wait' };
      }
      case 'beacon': {
        if (!isLngLat(a.at) || p.team === 'spectator') return err('place'); const mine = s.objs.filter((o) => o.k === 'beacon' && o.by === p.id); if (mine.length >= 3) this.remove(mine[0]!);
        this.add({ k: 'beacon', at: a.at, r: 8, by: p.id, team: p.team, x: String(a.x).slice(0, 12), until: this.now + 90 * SEC }); this.emit('beacon', p.team === 'solo' ? [p.id] : p.team, { a: p.id, x: String(a.x).slice(0, 12), at: a.at }); return OK;
      }
      case 'photo': {
        if (!p.m.photoUntil) return err('late'); delete p.m.photoUntil; const at = this.pos(p); if (!at) return err('stale');
        const to = this.foeSide(p); this.pinned(p, to, { at: this.blur(p, at, 250), r: 250, k: 'photo', media: a.media }); p.st.pinged++; if (!p.bot) (s.snaps ??= []).push({ t: this.now, who: p.id, cam: { back: a.media } }); this.emit('photoIn', to, { a: p.id }); return OK;
      }
      case 'haunt': {
        if (!this.cfg.ghosts || p.status !== 'out' || p.team === 'spectator') return err('status'); const cost = { chill: 20, gift: 40, echo: 60 }[a.x]; if (!cost) return err('item'); if (p.ecto < cost) return err('credits', Math.ceil(cost - p.ecto));
        if (a.x === 'chill') { const t = this.p(a.who ?? ''); if (!t || t.status !== 'active') return err('who'); this.emit('chill', [t.id]); }
        else { if (!isLngLat(a.at) || !inside(s.area, a.at)) return err('place'); if (a.x === 'gift') { for (let i = 0; i < 3; i++) this.add({ k: 'coin', at: dest(a.at, i * 120, 6), r: 10, n: 10 }); } else this.ripple(a.at, 40, 'echo', p.id); }
        p.ecto -= cost; return OK;
      }
    }
    return err('off');
  }
  private give(p: Player, a: Extract<Act, { k: 'give' }>): ActResult {
    const t = this.p(a.to), n = Math.floor(a.n), rule = this.cfg.transfer;
    if (rule === 'off') return err('off'); if (!this.live) return err('phase');
    if (!t || t === p || t.team === 'spectator' || p.team === 'spectator' || t.left) return err('who');
    if (rule === 'team' && (t.team !== p.team || p.team === 'solo')) return err('side');
    if (!Number.isFinite(n) || n < 1) return err('amount'); if (n > p.credits) return err('credits', n - p.credits);
    p.credits -= n; t.credits += n; p.st.given += n; this.emit('give', [p.id, t.id], { a: p.id, b: t.id, n }); return OK;
  }
  private tag(p: Player, a: Extract<Act, { k: 'tag' }>): ActResult {
    const s = this.s, cfg = this.cfg; if (s.phase !== 'playing') return err('phase');
    if (a.how === 'auto' || !cfg.tagMethods.includes(a.how)) return err('method');
    if (a.how === 'self') {
      const h = (a.target && this.p(a.target)) || this.nearest(p, this.foes(p).filter((q) => this.logic.canTag(this, q, p) === null)) || this.foes(p).find((q) => this.logic.canTag(this, q, p) === null);
      if (!h || p.status !== 'active' || this.logic.canTag(this, h, p)) return err('who'); this.applyTag(h, p, 'self'); return OK;
    }
    if (p.status !== 'active' || p.team === 'spectator') return err('status');
    if (a.how === 'pin') {
      if (p.pinLock > this.now) return err('wait', Math.ceil((p.pinLock - this.now) / SEC));
      const t = this.foes(p).find((q) => q.pin === a.pin);
      if (!t) { if (++p.pinFails >= 5) { p.pinFails = 0; p.pinLock = this.now + 30 * SEC; } return err('pin'); }
      const e = this.canTag(p, t); if (e) return err(e); p.pinFails = 0; this.applyTag(p, t, 'pin'); return OK;
    }
    if (a.how === 'qr') { const t = this.foes(p).find((q) => q.qr === a.qr); if (!t) return err('pin'); const e = this.canTag(p, t); if (e) return err(e); t.qr = this.token(); this.applyTag(p, t, 'qr'); return OK; }
    const pool = this.foes(p).filter((q) => !a.target || q.id === a.target); let why: ActErr = 'nobody';
    if (this.has(p, 'locked')) return err('locked'); if (this.has(p, 'tagcd')) return err('wait', Math.ceil((this.has(p, 'tagcd')!.until - this.now) / SEC));
    const ranked = pool.map((q) => ({ q, g: this.gap(p, q) ?? 1e9 })).sort((x, y) => x.g - y.g);
    for (const { q } of ranked) {
      const e = this.canTag(p, q) ?? (a.how === 'photo' && a.target ? null : this.reach(p, q));
      if (!e) { if (s.claims.some((c) => c.target === q.id)) return OK; this.claim(p, q, a.how, a.photo); return OK; }
      if (e === 'immune' || e === 'floor' || (a.target && why === 'nobody')) { if (e !== 'immune' && e !== 'floor' || (this.gap(p, q) ?? 1e9) <= cfg.tagRadius) why = e; }
      if (e === 'stale' && !this.fresh(p)) return err('stale');
    }
    return err(why);
  }
  private unpause(): void { const s = this.s; if (s.pausedAt) { s.pausedMs += this.real - s.pausedAt; s.pausedAt = null; this.clock(this.real); s.tickAt = this.now; } }
  private endSos(): void { if (!this.s.sos) return; this.s.sos = null; this.unpause(); this.emit('sosEnd', 'all'); }

  /* ---------- what each player may know ---------- */
  blind(p: Player): boolean { return this.s.phase === 'playing' && (!!this.logic.blind?.(this, p) || (p.status === 'active' && !!this.has(p, 'blackout'))); }
  sees(o: Player, t: Player): boolean {
    const s = this.s, cfg = this.cfg;
    if (o.id === t.id || s.phase === 'ended' || s.sos?.by === t.id || o.referee) return true;
    if (s.phase === 'lobby') return t.ready;
    if (this.blind(o)) return false;
    if (o.team === 'spectator' || o.status === 'out') return cfg.spectate === 'all' || (cfg.spectate === 'team' && o.team !== 'spectator' && o.team !== 'solo' && o.team === t.team);
    if (t.status === 'out') return false;
    const m = this.logic.sees?.(this, o, t); if (m !== undefined) return m;
    const mates = o.team === t.team && o.team !== 'solo';
    if (mates) return s.phase === 'playing' || !cfg.secret;
    if (s.phase !== 'playing') return false;
    return !!this.has(t, 'exposed') || (!!this.has(o, 'undercover') && t.team === 'hunter') || this.xrays(o, t);
  }
  private objSeen(o: Obj, p: Player): boolean {
    if (p.referee || o.k === 'meet') return true;
    if (this.blind(p)) return o.k === 'task' && o.by === p.id;
    const team = !!o.team && o.team === p.team && p.team !== 'solo';
    switch (o.k) {
      case 'mine': case 'glue': return o.by === p.id || team;
      case 'beacon': return o.by === p.id || team;
      case 'stop': return team;
      case 'task': return o.by === p.id;
      case 'data': return p.team !== 'hunter';
      case 'body': return !!o.named || p.role === 'killer' || (this.pos(p) != null && dist(this.pos(p)!, o.at) < 50);
      default: return true;
    }
  }
  private pub(o: Player, t: Player): PubPlayer {
    const s = this.s, me = o.id === t.id, over = s.phase === 'ended';
    const v: PubPlayer = { id: t.id, name: t.name, look: t.look, level: t.level, status: t.status, online: t.online, ready: t.ready, ...(t.bot && { bot: true }), ...(t.remote && { remote: true }), ...(t.referee && { referee: true }), ...(t.rec && { rec: true }), ...(this.camOn && t.cam != null && { cam: t.cam }) };
    if (s.phase === 'lobby') { v.want = t.want; if (this.pos(t)) v.q = quality(t.fix, this.real); }
    else if (me || over || s.phase === 'playing' || !this.cfg.secret || o.referee) { v.team = t.team; if (t.role && (me || over || ['operator', 'vip', 'mrx', 'zero'].includes(t.role))) v.role = t.role; }
    if (over || s.mode === 'gold' || s.mode === 'summit') v.score = s.mode === 'gold' && !over ? t.m.gold ?? 0 : s.mode === 'summit' && !over ? t.m.pts ?? 0 : Math.round(t.score);
    if (t.m.flag) v.flag = true;
    if (t.fix && this.sees(o, t)) { v.at = this.pos(t)!; v.acc = Math.round(t.fix.acc); v.hdg = t.fix.hdg == null ? null : Math.round(t.fix.hdg); v.spd = +t.fix.spd.toFixed(1); v.q = quality(t.fix, this.real); v.floor = floorOf(t.alt, s.altRef); }
    if (!over) this.logic.mask?.(this, o, t, v);
    return v;
  }
  private danger(p: Player): number {
    if (!this.cfg.heartbeat || this.s.phase !== 'playing' || p.status !== 'active' || !(p.team === 'hider' || p.team === 'solo')) return 0;
    if (this.s.mode === 'mystery' || this.s.mode === 'bomb') return 0;
    if ((this.s.m.clones ?? 0) > this.now && Math.floor(this.now / 9000) % 2) return 3;
    const after = this.s.mode === 'assassin' ? this.active().filter((q) => q.m.target === p.id) : this.foes(p);
    const n = this.nearest(p, after.filter((q) => !this.has(q, 'ghost') && (q.team === 'hunter' || q.team === 'solo'))), g = n ? this.gap(p, n)! : 1e9;
    return g < 25 ? 4 : g < 50 ? 3 : g < 85 ? 2 : g < 130 ? 1 : 0;
  }
  view(id: string, real: number): View | null {
    this.clock(real);
    const s = this.s, p = this.p(id); if (!p) return null;
    const z = zoneAt(s.zone, this.now), blind = this.blind(p), at = this.pos(p), over = s.phase === 'ended', all = p.referee || (p.status === 'out' && this.cfg.spectate === 'all');
    const pings = blind ? [] : s.pings.filter((q) => q.who !== id && (all || (q.to === 'all' || (Array.isArray(q.to) ? q.to.includes(id) : q.to === p.team)))).map(({ to: _to, ask: _ask, cam, camAt, ...q }) => ({ ...q, ...(!q.named && { who: '' }), ...(cam && !camAt && { cam }) }));
    const m2: ModeData = { ...s.m };
    if (!over) { delete m2.killer; delete m2.start; delete m2.nextLab; if (m2.red && this.now < m2.red.warn) delete m2.red; if (m2.bomb && this.cfg.fuseHidden) m2.bomb = { ...m2.bomb, until: 0, next: 0 }; }
    const { temp, ...pm } = p.m, me: MeView = {
      id, team: p.team, role: p.role, status: p.status, credits: Math.round(p.credits), wallet: p.wallet, cores: p.cores, score: Math.round(p.score), pin: p.pin, qr: p.qr, fx: p.fx, cds: this.cds(p), bag: p.bag, mission: p.mission, blind, stats: p.st,
      out: p.out == null ? null : { left: Math.max(0, this.cfg.zoneGrace * SEC - (this.now - p.out)), punished: !!p.punished }, edge: at && this.live ? Math.round(edge(z.now, at)) : null,
      danger: this.danger(p), ecto: Math.floor(p.ecto), mode: temp ? { ...pm, temp: { l: temp.l, tr: temp.tr, d: 0, t: 0 } } : pm, hold: p.hold ? { id: p.hold.id, pct: clamp((this.now - p.hold.since) / p.hold.ms, 0, 1) } : null, ...(p.caughtBy && { caughtBy: p.caughtBy }),
      floor: floorOf(p.alt, s.altRef), q: quality(p.fix, real), kit: p.kit ?? [], shot: this.shotAt(p), snap: p.snap ?? null,
    };
    const side = (t: Team): number => this.active(t).length;
    return {
      id: s.id, code: s.code, name: s.name, round: s.round, mode: s.mode, cfg: s.cfg, area: s.area, phase: s.phase, host: s.host, mt: this.now, paused: !!s.pausedAt, sos: s.sos,
      huntAt: s.huntAt, endsAt: s.endsAt, nextPing: s.nextPing, me, players: this.list((q) => !q.left || over).map((q) => this.pub(p, q)), pings, objs: s.objs.filter((o) => this.objSeen(o, p)),
      claims: s.claims.filter((c) => c.by === id || c.target === id || c.judge === id), zone: s.phase === 'lobby' ? null : { now: z.now, next: z.next, startAt: z.startAt, endAt: z.endAt, moving: z.moving },
      mode2: m2, result: s.result, left: { hunter: side('hunter'), hider: side('hider'), solo: s.mode === 'mystery' && !over ? this.list((q) => q.team === 'solo' && (q.status === 'active' || q.m.unseen)).length : side('solo') },
    };
  }
  private cds(p: Player): Partial<Record<ItemId, number>> {
    const o: Partial<Record<ItemId, number>> = {}, pre = `${p.team === 'solo' ? p.id : p.team}:`;
    for (const [k, v] of Object.entries(p.cds)) if (v > this.now) o[k as ItemId] = v;
    for (const [k, v] of Object.entries(this.s.teamCd)) if (k.startsWith(pre) && v > this.now) { const i = k.slice(pre.length) as ItemId; o[i] = Math.max(o[i] ?? 0, v); }
    return o;
  }
  /** What goes back to a player's global wallet when the match is over. */
  refund(p: Player): number {
    if (this.cfg.wallet === 'match') return 0;
    return Math.max(0, Math.round(Math.min(p.credits, this.cfg.wallet === 'mixed' ? p.wallet : p.wallet + 150)));
  }
}
export type { Status };
