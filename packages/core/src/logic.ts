import { center, clamp, dest, dist, inside, lerp, pick, radiusOf, rand, randInt, shuffle, toXY, type LngLat } from './geo.ts';
import { sureGap } from './gps.ts';
import type { ModeId, TagMethod, Team } from './ids.ts';
import type { Act, ActErr, ActResult, Audience, Obj, Outcome, Player, PubPlayer } from './state.ts';
import type { Match } from './engine.ts';

export type How = TagMethod | 'zone' | 'nuke' | 'bomb' | 'meteor' | 'accuse' | 'vote' | 'left';
export interface PingPlan { p: Player; to: Audience; r?: number }
/** Everything that makes one mode different. The engine does the rest. */
export interface Logic {
  /** can be played until everyone is found */
  endless?: boolean;
  assign(m: Match, ps: Player[]): void;
  begin?(m: Match): void;
  hunt?(m: Match): void;
  tick?(m: Match): void;
  pings?(m: Match): PingPlan[];
  /** replaces the regular ping */
  ping?(m: Match): void;
  sees?(m: Match, o: Player, t: Player): boolean | undefined;
  canTag(m: Match, h: Player, t: Player): ActErr | null;
  /** returns true when it already dealt with the tag */
  before?(m: Match, h: Player, t: Player): boolean;
  onTag?(m: Match, h: Player, t: Player, how: How): void;
  /** someone goes down, by tag, zone, meteor... */
  fall(m: Match, t: Player, by: Player | null, how: How): void;
  /** clean up when a player is out or gone */
  drop?(m: Match, p: Player): void;
  win(m: Match): Outcome | null;
  /** null keeps playing */
  timeUp(m: Match): Outcome | null;
  late?(m: Match, p: Player): Team;
  act?(m: Match, p: Player, a: Act): ActResult | null;
  mask?(m: Match, o: Player, t: Player, v: PubPlayer): void;
  blind?(m: Match, p: Player): boolean;
}
const SEC = 1000, MIN = 60_000;
const ids = (ps: Player[]): string[] => ps.map((p) => p.id);

/** Volunteers first, then whoever has hunted least, then luck. */
function draft(m: Match, ps: Player[], n: number, side: 'hunter' | 'hider'): Player[] {
  const rank = (p: Player) => (p.want === side ? 0 : p.want == null ? 1 : 2);
  const turns = (p: Player) => (side === 'hunter' ? p.hunted : -p.hunted);
  return shuffle(m.s.rng, ps).sort((a, b) => rank(a) - rank(b) || turns(a) - turns(b)).slice(0, n);
}
function split(m: Match, ps: Player[], hunters: number): Player[] {
  const h = new Set(draft(m, ps, clamp(hunters, 1, Math.max(1, ps.length - 1)), 'hunter'));
  for (const p of ps) { p.team = h.has(p) ? 'hunter' : 'hider'; if (h.has(p)) p.hunted++; }
  return [...h];
}
const auto = (m: Match, n: number): number => m.cfg.hunters || Math.max(1, Math.round(n / 4));
const field = (m: Match, team: Team): Player[] => m.active(team).filter((p) => p.role !== 'operator');

const hunt: Logic = {
  endless: true,
  assign: (m, ps) => void split(m, ps, auto(m, ps.length)),
  pings: (m) => field(m, 'hider').map((p) => ({ p, to: 'hunter' })),
  canTag: (_m, h, t) => (h.team === 'hunter' && t.team === 'hider' ? null : 'side'),
  fall: (m, t, by, how) => m.catchHider(t, by, how),
  win(m) {
    if (!field(m, 'hider').length) return m.hunters('caught');
    if (!field(m, 'hunter').length) return m.hiders('alone');
    return null;
  },
  timeUp: (m) => m.hiders('time'),
};

const solo: Logic = {
  endless: true,
  assign: (_m, ps) => { for (const p of ps) p.team = 'solo'; },
  pings: (m) => m.active('solo').map((p) => ({ p, to: 'solo' })),
  canTag: () => null,
  fall: (m, t, by, how) => m.eliminate(t, by, how),
  win(m) {
    const left = m.active('solo'), n = m.s.m.start ?? 2;
    return left.length <= (n > 1 ? 1 : 0) ? { side: null, ids: ids(left), why: 'last' } : null;
  },
  timeUp: (m) => ({ side: null, ids: ids(m.active('solo')), why: 'time' }),
};
/** Scoring modes: whoever has most when time runs out. */
const byPoints = (m: Match, f: (p: Player) => number): Outcome => {
  const ps = m.active('solo'), best = Math.max(0, ...ps.map(f));
  for (const p of ps) p.score = f(p);
  return { side: null, ids: best > 0 ? ids(ps.filter((p) => f(p) === best)) : [], why: 'points' };
};
const rob = (m: Match, h: Player, t: Player, n: number): void => {
  m.fx(t, 'immune', 60 * SEC); m.fx(h, 'tagcd', 5 * SEC);
  m.emit('robbed', 'all', { a: h.id, b: t.id, n });
};

/* ---------- capture the flag ---------- */
const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red');
/** Metres into the red half (positive) or the blue half (negative). */
export function side(line: { c: LngLat; deg: number }, p: LngLat): number {
  const v = toXY(line.c, p), a = (line.deg * Math.PI) / 180;
  return v.x * Math.cos(a) - v.y * Math.sin(a);
}
const flagOf = (m: Match, team: Team): Obj | undefined => m.s.objs.find((o) => o.k === 'flag' && o.team === team);
const flagHome = (m: Match, p: Player): void => {
  const f = p.m.flag && flagOf(m, other(p.team));
  if (f) { f.at = f.home!; delete f.who; m.emit('flagDrop', 'all', { x: f.team }); }
  delete p.m.flag;
};
const flag: Logic = {
  assign(m, ps) {
    const red = new Set(draft(m, ps, Math.ceil(ps.length / 2), 'hunter'));
    for (const p of ps) p.team = red.has(p) ? 'red' : 'blue';
  },
  begin(m) {
    const c = center(m.s.area), line = { c, deg: randInt(m.s.rng, 0, 359) };
    m.s.m.line = line; m.s.m.score = { red: 0, blue: 0 };
    for (const team of ['red', 'blue'] as const) {
      const s = team === 'red' ? 1 : -1;
      const best = Array.from({ length: 40 }, () => m.spot()).sort((a, b) => s * (side(line, b) - side(line, a)))[4]!;
      m.add({ k: 'flag', at: best, home: best, r: 12, team });
    }
  },
  tick(m) {
    const st = m.s.m;
    for (const p of m.list()) {
      if (p.team !== 'red' && p.team !== 'blue') continue;
      const own = flagOf(m, p.team)!, foe = flagOf(m, other(p.team))!, at = m.pos(p);
      if (!at || !m.fresh(p)) continue;
      if (p.status === 'frozen') {
        if (sureGap(dist(at, own.home!), p.fix!.acc, 0) <= 20) { p.status = 'active'; m.fx(p, 'immune', 8 * SEC); m.emit('freed', 'all', { a: p.id }); }
        continue;
      }
      if (p.status !== 'active') continue;
      if (foe.who === p.id) {
        foe.at = at;
        if (sureGap(dist(at, own.home!), p.fix!.acc, 0) <= 15) {
          foe.at = foe.home!; delete foe.who; delete p.m.flag;
          st.score![p.team]++; p.score += 150; p.st.objectives++; m.pay(p, m.cfg.creditsTag);
          m.emit('score', 'all', { a: p.id, x: p.team, n: st.score![p.team] });
        }
      } else if (!foe.who && sureGap(dist(at, foe.at), p.fix!.acc, 0) <= foe.r) {
        foe.who = p.id; p.m.flag = true; p.score += 40; m.emit('flagUp', 'all', { a: p.id, x: foe.team });
      }
    }
  },
  pings: (m) => m.list().filter((p) => p.status === 'active' && (p.team === 'red' || p.team === 'blue') && m.pos(p) &&
    side(m.s.m.line!, m.pos(p)!) * (p.team === 'red' ? 1 : -1) < 0).map((p) => ({ p, to: other(p.team) })),
  sees: (m, o, t) => (t.m.flag && o.team !== t.team ? true : undefined),
  canTag(m, h, t) {
    if (h.team === t.team || t.team === 'spectator') return 'side';
    if (t.m.flag) return null;
    const at = m.pos(t);
    return at && side(m.s.m.line!, at) * (h.team === 'red' ? 1 : -1) > Math.min(8, t.fix!.acc / 2) ? null : 'side';
  },
  fall(m, t, by, how) { flagHome(m, t); t.status = 'frozen'; m.emit('caught', 'all', { a: by?.id, b: t.id, x: how }); },
  drop: (m, p) => flagHome(m, p),
  win(m) {
    const s = m.s.m.score!, goal = m.cfg.flagGoal;
    for (const team of ['red', 'blue'] as const) {
      if (s[team] >= goal || (m.s.m.golden && s[team] > s[other(team) as 'red'])) return m.side(team, 'flags');
      if (!m.list().some((p) => p.team === team && p.status !== 'out')) return m.side(other(team), 'alone');
    }
    return null;
  },
  timeUp(m) {
    const s = m.s.m.score!;
    if (s.red !== s.blue) return m.side(s.red > s.blue ? 'red' : 'blue', 'flags');
    if (m.s.m.golden) return { side: null, ids: [], why: 'draw' };
    m.s.m.golden = true; m.s.endsAt = m.now + 10 * MIN; m.emit('golden', 'all'); return null;
  },
  late: (m) => (m.list((p) => p.team === 'red').length <= m.list((p) => p.team === 'blue').length ? 'red' : 'blue'),
  act(m, p, a) {
    if (a.k !== 'flag') return null;
    const f = flagOf(m, p.team), at = m.pos(p);
    if (m.s.phase !== 'hiding' || !f) return { ok: false, err: 'phase' };
    if (!at || !m.fresh(p)) return { ok: false, err: 'stale' };
    if (side(m.s.m.line!, at) * (p.team === 'red' ? 1 : -1) < 25 || !inside(m.s.area, at)) return { ok: false, err: 'place' };
    f.at = at; f.home = at; f.by = p.id;
    return { ok: true };
  },
};

/* ---------- mystery ---------- */
function newClue(m: Match, p: Player): void {
  const k = m.p(m.s.m.killer!)!, known = (p.m.clues ??= []);
  const innocent = shuffle(m.s.rng, m.list((q) => q.team === 'solo' && q !== k && q !== p && !known.includes(`not:${q.id}`)));
  const walked = Math.max(50, Math.round(k.st.dist / 100) * 100), a = m.pos(p), b = m.pos(k);
  const options = [
    ...(innocent[0] ? [`not:${innocent[0].id}`, `not:${innocent[0].id}`] : []),
    k.st.dist >= walked ? `more:${walked}` : `less:${walked}`,
    ...(a && b ? [`near:${Math.ceil(dist(a, b) / 100) * 100}`] : []),
  ];
  const x = pick(m.s.rng, options)!;
  known.push(x); m.emit('clue', [p.id], { x });
}
const task = (m: Match, p: Player): void => void m.add({ k: 'task', at: m.spot(), r: 15, by: p.id });
const mystery: Logic = {
  ...solo, endless: false,
  assign(m, ps) {
    solo.assign(m, ps);
    const k = draft(m, ps, 1, 'hunter')[0]!; k.hunted++;
    for (const p of ps) p.role = p === k ? 'killer' : 'civil';
    m.s.m.killer = k.id;
  },
  hunt: (m) => { for (const p of m.active('solo')) if (p.role === 'civil') task(m, p); },
  tick(m) {
    for (const o of m.s.objs.filter((q) => q.k === 'task')) {
      const p = m.p(o.by!);
      if (!p || p.status !== 'active') { m.remove(o); continue; }
      if (!m.hold(p, o, 8 * SEC)) continue;
      m.remove(o); p.m.tasks = (p.m.tasks ?? 0) + 1; p.score += 40; p.st.objectives++;
      newClue(m, p);
      if (p.m.tasks === m.cfg.weaponTasks) { p.m.armed = true; m.emit('armed', [p.id]); }
      task(m, p);
    }
  },
  pings: (m) => m.active('solo').filter((p) => p.role !== 'killer').map((p) => ({ p, to: [m.s.m.killer!] })),
  sees: () => false,
  canTag: (_m, h) => (h.role === 'killer' ? null : 'side'),
  fall(m, t, by, how) {
    if (by?.role !== 'killer' || how === 'accuse') { m.eliminate(t, by, how); return; }
    m.eliminate(t, by, how, true); t.m.unseen = true;
    m.emit('caught', [t.id, by.id], { a: by.id, b: t.id, x: how });
    m.add({ k: 'body', at: m.pos(t) ?? center(m.s.area), r: 25, x: t.id });
    m.fx(by, 'tagcd', 60 * SEC);
  },
  win(m) {
    const k = m.p(m.s.m.killer!)!, civil = m.active('solo').filter((p) => p !== k);
    if (k.status !== 'active') return { side: null, ids: ids(m.list((p) => p.role === 'civil' && !p.left)), why: 'justice' };
    return civil.length <= ((m.s.m.start ?? 0) >= 4 ? 1 : 0) ? { side: null, ids: [k.id], why: 'murder' } : null;
  },
  timeUp: (m) => ({ side: null, ids: ids(m.list((p) => p.role === 'civil' && p.status === 'active')), why: 'time' }),
  act(m, p, a) {
    if (a.k !== 'accuse' && a.k !== 'report') return null;
    if (m.s.phase !== 'playing' || p.status !== 'active') return { ok: false, err: 'phase' };
    if (a.k === 'report') {
      const o = m.s.objs.find((q) => q.k === 'body' && !q.named && m.within(p, q));
      if (!o) return { ok: false, err: 'nobody' };
      o.named = true; delete m.p(o.x!)!.m.unseen; p.score += 30;
      m.emit('body', 'all', { a: p.id, b: o.x, at: o.at });
      if (p.role === 'civil') newClue(m, p);
      return { ok: true };
    }
    const t = m.p(a.who);
    if (!p.m.armed) return { ok: false, err: 'item' };
    if (!t || t === p || t.status !== 'active') return { ok: false, err: 'who' };
    const g = m.gap(p, t);
    if (g == null || !m.fresh(p) || !m.fresh(t)) return { ok: false, err: 'stale' };
    if (g > m.cfg.tagRadius * 2) return { ok: false, err: 'far' };
    p.m.armed = false;
    if (t.role === 'killer') { p.score += 300; p.st.tags++; m.eliminate(t, p, 'accuse'); }
    else { m.eliminate(t, p, 'accuse'); m.eliminate(p, null, 'accuse'); }
    return { ok: true };
  },
  mask(_m, o, t, v) {
    if (t.m.unseen && o.id !== t.id && o.role !== 'killer' && o.status === 'active') { v.status = 'active'; v.online = true; }
    if (o.id !== t.id) delete v.role;
  },
};

/* ---------- the rest ---------- */
const nextFuse = (m: Match, who: string, from?: string): void => {
  const until = m.now + m.cfg.fuseSec * SEC * lerp(0.75, 1.25, rand(m.s.rng));
  m.s.m.bomb = { who, from, until, next: until };
  m.emit('bomb', 'all', { a: who, b: from });
};
const setKing = (m: Match, f: (p: Player) => number): void => {
  const top = m.active('solo').filter((p) => f(p) > 0).sort((a, b) => f(b) - f(a))[0];
  if (top && top.id !== m.s.m.king) { m.s.m.king = top.id; m.emit('summit', 'all', { a: top.id }); }
};
const heat = [25, 60, 120, 250];
export const heatOf = (d: number): number => { const i = heat.findIndex((h) => d <= h); return i < 0 ? 0 : 4 - i; };

export const LOGIC: Record<ModeId, Logic> = {
  classic: hunt,
  hotcold: { ...hunt, pings: () => [] },
  jail: {
    ...hunt, endless: false,
    win(m) {
      if (!m.list().some((p) => p.team === 'hider' && p.status === 'active')) return m.hunters('caught');
      return m.active('hunter').length ? null : m.hiders('alone');
    },
  },
  freeze: {
    ...hunt, endless: false,
    fall(m, t, by, how) { m.clear(t); t.status = 'frozen'; m.emit('caught', 'all', { a: by?.id, b: t.id, x: how }); },
  },
  infection: {
    ...hunt,
    assign: (m, ps) => { for (const p of split(m, ps, m.cfg.zeroCount)) p.role = 'zero'; },
    hunt: (m) => { m.s.m.nextLab = m.now + (m.s.endsAt ? (m.s.endsAt - m.now) * 0.25 : 3 * MIN); },
    tick(m) {
      const st = m.s.m;
      if (m.cfg.cureSec && st.nextLab && m.now >= st.nextLab) { st.nextLab = 0; const o = m.add({ k: 'lab', at: m.spot(), r: 22 }); m.emit('lab', 'all', { at: o.at }); }
      for (const o of m.s.objs.filter((q) => q.k === 'lab')) for (const p of m.active('hider')) {
        if (p.m.cure || !m.hold(p, o, m.cfg.cureSec * SEC)) continue;
        p.m.cure = true; p.st.objectives++; p.score += 80; m.remove(o); st.nextLab = m.now + 4 * MIN; m.emit('cure', 'all', { a: p.id }); break;
      }
      for (const p of m.active('hider')) {
        if (!p.m.cure) continue;
        const z = m.nearest(p, m.active('hunter'), m.cfg.tagRadius * 2);
        if (z) LOGIC.infection.before!(m, z, p);
      }
    },
    /** The cure wins a tie with a simultaneous bite. */
    before(m, h, t) {
      if (!t.m.cure) return false;
      delete t.m.cure; h.team = 'hider'; h.role = ''; h.fx = []; delete h.caughtAt; t.st.rescues++; t.score += 80;
      m.fx(h, 'immune', 20 * SEC); m.fx(t, 'immune', 20 * SEC); m.emit('healed', 'all', { a: t.id, b: h.id });
      return true;
    },
    fall(m, t, by, how) {
      m.clear(t); delete t.m.cure; t.st.survived = m.now - m.s.huntAt; t.team = 'hunter'; t.role = 'zombie'; t.caughtAt = m.now; t.caughtBy = by?.id;
      m.emit('caught', 'all', { a: by?.id, b: t.id, x: how });
    },
    win(m) {
      if (!m.active('hider').length) return m.hunters('caught');
      return m.active('hunter').length ? null : m.hiders('cured');
    },
  },
  flag,
  assassin: {
    ...solo,
    assign(m, ps) {
      solo.assign(m, ps);
      const ring = shuffle(m.s.rng, ps);
      ring.forEach((p, i) => { p.m.target = ring[(i + 1) % ring.length]!.id; });
    },
    hunt: (m) => { for (const p of m.active('solo')) m.emit('target', [p.id], { b: p.m.target }); },
    pings: (m) => m.active('solo').flatMap((p): PingPlan[] => {
      if (!m.cfg.focused) return [{ p, to: 'solo' }];
      const hunter = m.active('solo').find((q) => q.m.target === p.id);
      return [...(hunter ? [{ p, to: [hunter.id] }] : []), ...(p.m.target ? [{ p, to: [p.m.target], r: 150 }] : [])];
    }),
    canTag: (_m, h, t) => (h.m.target === t.id ? null : 'side'),
    drop(m, p) {
      const h = m.list().find((q) => q.m.target === p.id && q !== p);
      if (h && p.m.target) { h.m.target = p.m.target === h.id ? undefined : p.m.target; if (h.m.target) m.emit('target', [h.id], { b: h.m.target }); }
      delete p.m.target;
    },
  },
  bomb: {
    ...solo,
    hunt: (m) => nextFuse(m, pick(m.s.rng, m.active('solo'))!.id),
    tick(m) {
      const b = m.s.m.bomb, p = b && m.p(b.who);
      if (!b || (m.now < b.until && p?.status === 'active')) return;
      if (p?.status === 'active') { m.emit('boom', 'all', { a: p.id }); m.eliminate(p, null, 'bomb', true); }
      const next = pick(m.s.rng, m.active('solo'));
      if (next && m.active('solo').length > 1) nextFuse(m, next.id); else delete m.s.m.bomb;
    },
    pings: () => [],
    sees: (m, o, t) => m.s.phase === 'playing' && (m.s.m.bomb?.who === t.id || m.s.m.bomb?.who === o.id),
    canTag: (m, h, t) => (m.s.m.bomb?.who !== h.id ? 'side' : m.cfg.noReturn && m.s.m.bomb.from === t.id && m.active('solo').length > 2 ? 'wait' : null),
    onTag(m, h, t) { const b = m.s.m.bomb!; m.s.m.bomb = { ...b, who: t.id, from: h.id }; m.fx(t, 'tagcd', 3 * SEC); m.emit('bomb', 'all', { a: t.id, b: h.id }); },
  },
  mrx: {
    ...hunt, endless: false,
    assign(m, ps) { const x = draft(m, ps, 1, 'hider')[0]!; for (const p of ps) { p.team = p === x ? 'hider' : 'hunter'; if (p !== x) p.hunted++; } x.role = 'mrx'; },
    sees: (_m, o, t) => (o.role === 'mrx' && t.team === 'hunter' ? true : undefined),
    fall: (m, t, by, how) => m.eliminate(t, by, how),
  },
  sardines: {
    ...hunt,
    assign(m, ps) { const x = draft(m, ps, 1, 'hider')[0]!; for (const p of ps) p.team = p === x ? 'hider' : 'hunter'; x.role = 'first'; m.s.m.killer = x.id; },
    pings(m) {
      const k = m.s.endsAt ? (m.now - m.s.huntAt) / (m.s.endsAt - m.s.huntAt) : clamp((m.now - m.s.huntAt) / (40 * MIN), 0, 1);
      const x = m.p(m.s.m.killer!);
      return k < 0.33 || !x || x.status !== 'active' ? [] : [{ p: x, to: 'hunter', r: lerp(radiusOf(m.s.area) * 0.6, 40, (k - 0.33) / 0.67) }];
    },
    onTag(m, h, t) {
      m.clear(h); h.team = 'hider'; h.role = 'sardine'; h.m.foundAt = m.now; h.score += Math.max(20, 200 - m.active('hider').length * 20);
      m.emit('found', ids(m.active('hider')), { a: h.id, b: t.id });
    },
    fall: (m, t, by, how) => m.eliminate(t, by, how),
    win(m) {
      const seekers = m.active('hunter');
      if (seekers.length <= 1 && m.active('hider').length > 1) return { side: 'hider', ids: ids(m.active('hider')), why: 'found' };
      if (!m.active('hider').length) return { side: 'hunter', ids: ids(seekers), why: 'alone' };
      return seekers.length ? null : m.hiders('alone');
    },
  },
  mystery,
  meteor: {
    ...solo,
    canTag: () => 'off', pings: () => [], sees: () => true,
    tick(m) {
      const st = m.s.m;
      if (m.now >= (st.nextWave ?? 0)) {
        st.wave = (st.wave ?? 0) + 1; st.nextWave = m.now + m.cfg.meteorSec * SEC;
        const n = Math.min(3 + st.wave * 2, 60), ps = shuffle(m.s.rng, m.active('solo').filter((p) => m.pos(p)));
        for (let i = 0; i < n; i++) {
          // Some fall near players, so standing still is never safe.
          const near = i < Math.ceil(ps.length / 2) && ps[i] ? dest(m.pos(ps[i]!)!, rand(m.s.rng) * 360, rand(m.s.rng) * m.cfg.meteorR * 0.8) : m.spot();
          m.add({ k: 'meteor', at: near, r: m.cfg.meteorR * lerp(0.7, 1.2, rand(m.s.rng)), until: m.now + (m.cfg.meteorWarn + rand(m.s.rng) * 6) * SEC });
        }
        m.emit('meteor', 'all', { n: st.wave });
      }
      for (const o of m.s.objs.filter((q) => q.k === 'meteor' && m.now >= q.until!)) {
        m.remove(o);
        for (const p of m.active('solo')) if (m.surelyIn(p, o)) { m.emit('hit', 'all', { a: p.id }); m.eliminate(p, null, 'meteor', true); }
      }
    },
  },
  extraction: {
    ...hunt, endless: false,
    begin(m) { const n = Math.ceil(m.active('hider').length * m.cfg.dataGoal * 1.3); for (let i = 0; i < n; i++) m.add({ k: 'data', at: m.spot(), r: 12 }); },
    tick(m) {
      const st = m.s.m, goal = m.cfg.dataGoal;
      for (const p of m.active('hider')) {
        const d = m.s.objs.find((o) => o.k === 'data' && m.within(p, o));
        if (d && (p.m.data ?? 0) < goal && m.hold(p, d, 3 * SEC)) { m.remove(d); p.m.data = (p.m.data ?? 0) + 1; p.score += 40; p.st.objectives++; m.pay(p, 20); m.emit('data', [p.id], { n: p.m.data }); }
        const e = (p.m.data ?? 0) >= goal && m.s.objs.find((o) => o.k === 'exit');
        if (e && m.hold(p, e, 10 * SEC)) { m.clear(p); p.status = 'safe'; p.st.survived = m.now - m.s.huntAt; st.escaped = (st.escaped ?? 0) + 1; p.score += 200; m.emit('escaped', 'all', { a: p.id }); }
      }
      const soon = lerp(m.s.huntAt, m.s.endsAt, 0.3), late = lerp(m.s.huntAt, m.s.endsAt, 0.6);
      if (!st.exit && (m.now > late || (m.now > soon && m.active('hider').some((p) => (p.m.data ?? 0) >= goal)))) {
        st.exit = true; const o = m.add({ k: 'exit', at: m.spot(), r: 20 }); m.emit('exit', 'all', { at: o.at });
      }
    },
    fall(m, t, by, how) {
      const at = m.pos(t) ?? center(m.s.area);
      for (let i = 0; i < (t.m.data ?? 0); i++) m.add({ k: 'data', at: dest(at, rand(m.s.rng) * 360, 5 + rand(m.s.rng) * 20), r: 12 });
      t.m.data = 0; m.eliminate(t, by, how);
    },
    win: (m) => (m.active('hider').length ? (m.active('hunter').length ? null : m.hiders('alone')) : LOGIC.extraction.timeUp(m)),
    timeUp(m) {
      const safe = m.list((p) => p.team === 'hider' && p.status === 'safe'), all = m.list((p) => p.team === 'hider');
      return safe.length * 2 >= all.length && safe.length ? { side: 'hider', ids: ids(safe), why: 'escaped' } : m.hunters('time');
    },
  },
  witness: {
    ...hunt,
    ping(m) { for (const p of m.active('hider')) m.askPhoto(p, m.cfg.photoSec); },
  },
  mole: {
    ...hunt,
    assign(m, ps) {
      const h = split(m, ps, m.cfg.hunters || Math.max(2, Math.round(ps.length / 3)));
      if (h.length > 1) pick(m.s.rng, h)!.role = 'mole';
    },
    hunt: (m) => m.emit('mole', 'all'),
    win(m) {
      const r = hunt.win(m), mole = m.list((p) => p.role === 'mole')[0];
      if (r && mole) r.ids = r.side === 'hider' ? [...r.ids, mole.id] : r.ids.filter((i) => i !== mole.id);
      return r;
    },
    timeUp(m) { const r = m.hiders('time'), mole = m.list((p) => p.role === 'mole' && p.status === 'active')[0]; if (mole) r.ids.push(mole.id); return r; },
    act(m, p, a) {
      if (a.k !== 'vote') return null;
      const t = m.p(a.who), jury = m.active('hunter'), st = m.s.m;
      if (m.s.phase !== 'playing' || p.team !== 'hunter' || p.status !== 'active') return { ok: false, err: 'status' };
      if (!t || t === p || t.team !== 'hunter' || t.status !== 'active' || jury.length < 3) return { ok: false, err: 'who' };
      if (st.voteAt && m.now - st.voteAt > 90 * SEC) for (const q of jury) delete q.m.vote;
      if (!jury.some((q) => q.m.vote)) st.voteAt = m.now;
      p.m.vote = t.id;
      const n = jury.filter((q) => q.m.vote === t.id).length;
      m.emit('vote', 'hunter', { a: p.id, b: t.id, n });
      if (n * 2 > jury.length - 1) {
        for (const q of jury) delete q.m.vote;
        const hit = t.role === 'mole'; if (hit) st.moleOut = true;
        m.eliminate(t, null, 'vote', true); m.emit('expelled', 'all', { b: t.id, x: hit ? 'mole' : 'innocent' });
        if (hit) m.doPing();
      }
      return { ok: true, n };
    },
    mask(_m, o, t, v) { if (o.id !== t.id) delete v.role; },
  },
  vip: {
    ...hunt, endless: false,
    assign(m, ps) { split(m, ps, auto(m, ps.length)); const h = ps.filter((p) => p.team === 'hider'), v = draft(m, h, 1, 'hider')[0]!; for (const p of h) p.role = p === v ? 'vip' : 'guard'; },
    hunt: (m) => void m.add({ k: 'stop', at: m.spot(), r: 15, team: 'hider' }),
    tick(m) {
      const v = m.active('hider').find((p) => p.role === 'vip'), o = m.s.objs.find((q) => q.k === 'stop');
      for (const p of m.list((q) => q.status === 'frozen' && !m.has(q, 'stuck'))) { p.status = 'active'; m.fx(p, 'immune', 10 * SEC); m.emit('freed', 'all', { a: p.id }); }
      if (!v || !o || !m.hold(v, o, 5 * SEC)) return;
      m.remove(o); v.m.stops = (v.m.stops ?? 0) + 1; v.st.objectives++;
      for (const p of m.active('hider')) { p.score += 60; m.pay(p, 30); }
      m.emit('stop', 'all', { n: v.m.stops });
      if (v.m.stops < m.cfg.vipStops) m.add({ k: 'stop', at: m.spot(), r: 15, team: 'hider' });
    },
    pings: (m) => m.active('hider').filter((p) => p.role === 'vip').map((p) => ({ p, to: 'hunter' })),
    canTag: (_m, h, t) => (h.team !== t.team && h.role !== 'vip' && h.team !== 'spectator' && t.team !== 'spectator' ? null : 'side'),
    fall(m, t, by, how) {
      if (t.role === 'vip') { m.eliminate(t, by, how); return; }
      const hunter = t.team === 'hunter';
      t.status = 'frozen'; m.fx(t, 'stuck', (hunter ? 45 : 60) * SEC); m.emit(hunter ? 'blocked' : 'caught', 'all', { a: by?.id, b: t.id, x: how });
    },
    win(m) {
      const v = m.list((p) => p.role === 'vip')[0];
      if (!v || v.status === 'out') return m.hunters('vip');
      if ((v.m.stops ?? 0) >= m.cfg.vipStops) return m.hiders('vip', true);
      return m.list((p) => p.team === 'hunter' && p.status !== 'out').length ? null : m.hiders('alone', true);
    },
    timeUp: (m) => m.hunters('time'),
  },
  gold: {
    ...solo, endless: false,
    tick: (m) => setKing(m, (p) => p.m.gold ?? 0),
    sees: (m, _o, t) => (m.s.m.king === t.id ? true : undefined),
    onTag(m, h, t) {
      const n = Math.floor((t.m.gold ?? 0) * 0.3);
      t.m.gold = (t.m.gold ?? 0) - n; h.m.gold = (h.m.gold ?? 0) + n; rob(m, h, t, n);
    },
    fall(m, t) { const n = Math.floor((t.m.gold ?? 0) * 0.3); t.m.gold = (t.m.gold ?? 0) - n; m.fx(t, 'immune', 60 * SEC); m.emit('robbed', 'all', { b: t.id, n }); },
    timeUp: (m) => byPoints(m, (p) => p.m.gold ?? 0),
  },
  summit: {
    ...solo, endless: false, pings: () => [],
    tick(m) {
      const st = m.s.m;
      if (m.now < (st.nextScore ?? 0)) return;
      st.nextScore = m.now + 10 * SEC;
      const up = m.active('solo').filter((p) => p.alt.alt != null && p.alt.sig < 15 && m.fresh(p, 30_000)).sort((a, b) => b.alt.alt! - a.alt.alt!);
      const prizes = up.length >= 4 ? [3, 2, 1] : [1];
      prizes.forEach((n, i) => { const p = up[i]; if (p) p.m.pts = (p.m.pts ?? 0) + n; });
      if (up[0] && up[0].id !== st.king) { st.king = up[0].id; m.emit('summit', 'all', { a: up[0].id }); }
    },
    sees: (m, _o, t) => (m.s.m.king === t.id ? true : undefined),
    onTag(m, h, t) { const n = Math.floor((t.m.pts ?? 0) * 0.2); t.m.pts = (t.m.pts ?? 0) - n; h.m.pts = (h.m.pts ?? 0) + n; rob(m, h, t, n); },
    fall(m, t) { const n = Math.floor((t.m.pts ?? 0) * 0.2); t.m.pts = (t.m.pts ?? 0) - n; m.fx(t, 'immune', 60 * SEC); m.emit('robbed', 'all', { b: t.id, n }); },
    timeUp: (m) => byPoints(m, (p) => p.m.pts ?? 0),
  },
  operator: {
    ...hunt,
    assign(m, ps) {
      const field = ps.filter((p) => !p.remote), home = ps.filter((p) => p.remote);
      split(m, field.length >= 2 ? field : ps, auto(m, field.length));
      for (const p of field.length >= 2 ? home : []) p.team = m.list((q) => q.team === 'hider' && q.role === 'operator').length ? 'hunter' : 'hider', p.role = 'operator';
      for (const team of ['hunter', 'hider'] as const) {
        const side = ps.filter((p) => p.team === team);
        if (!side.some((p) => p.role === 'operator') && side.length > 1) pick(m.s.rng, side)!.role = 'operator';
      }
    },
    pings: (m) => [...field(m, 'hider').map((p): PingPlan => ({ p, to: 'hunter' })), ...field(m, 'hunter').map((p): PingPlan => ({ p, to: 'hider' }))],
    canTag: (m, h, t) => (h.role === 'operator' || t.role === 'operator' ? 'side' : hunt.canTag(m, h, t)),
    blind: (_m, p) => p.role !== 'operator' && p.status === 'active' && p.team !== 'spectator',
  },
  redlight: {
    ...hunt,
    tick(m) {
      const st = m.s.m, plan = (): void => { const warn = m.now + m.cfg.redSec * SEC * lerp(0.6, 1.4, rand(m.s.rng)), from = warn + 3 * SEC; st.red = { warn, from, to: from + m.cfg.redLen * SEC }; };
      const r = st.red, prev = m.s.tickAt;
      if (!r) { plan(); return; }
      if (prev < r.warn && m.now >= r.warn) m.emit('amber', 'all');
      if (prev < r.from && m.now >= r.from) m.emit('red', 'all', { n: m.cfg.redLen });
      if (m.now >= r.to) { m.emit('green', 'all'); plan(); return; }
      if (m.now > r.from + 1500) for (const p of m.active('hider')) if (m.fresh(p, 4000) && p.fix!.acc < 15 && p.fix!.spd > 1.4) m.caughtMoving(p);
    },
    act(m, p, a) {
      if (a.k !== 'moved') return null;
      const r = m.s.m.red;
      if (!r || m.now < r.from + 300 || m.now > r.to || p.team !== 'hider' || p.status !== 'active') return { ok: false, err: 'phase' };
      m.caughtMoving(p); return { ok: true };
    },
  },
  silence: {
    ...hunt,
    act(m, p, a) {
      if (a.k !== 'noise') return null;
      const at = m.pos(p);
      if (m.s.phase !== 'playing' || p.team !== 'hider' || p.status !== 'active' || !at) return { ok: false, err: 'phase' };
      if (m.now - (p.m.noiseAt ?? 0) < 8 * SEC) return { ok: false, err: 'wait' };
      p.m.noiseAt = m.now; const r = 30 + 40 * (1 - clamp(a.lvl, 0, 1));
      m.ripple(dest(at, rand(m.s.rng) * 360, rand(m.s.rng) * r * 0.7), r, 'noise', p.id);
      return { ok: true };
    },
  },
  royale: {
    ...solo,
    onTag(m, h, t, how) { const n = Math.floor(t.credits / 2); t.credits -= n; h.credits += n; m.eliminate(t, h, how); },
  },
};
