import { bearing, center, clamp, dest, dist, edge, inside, isLngLat, pick, rand, randomIn, type LngLat, type Rng } from './geo.ts';
import type { Match } from './engine.ts';
import { ITEM_IDS } from './ids.ts';
import { ITEMS } from './items.ts';
import { side } from './logic.ts';
import type { Act, PubPlayer, View } from './state.ts';

interface Brain { at: LngLat; goal: LngLat | null; speed: number; think: number; buy: number; rest: number; next: number }

/**
 * Practice opponents. They decide from the same filtered view a phone gets, so they cannot cheat,
 * and playing thousands of rounds with them checks every mode.
 */
export class Bots {
  private brains = new Map<string, Brain>();
  private last = 0;
  private m: Match; private r: Rng; private noise: number;
  /** ground height, for the altitude mode in tests */
  height: (p: LngLat) => number = () => 650;
  constructor(m: Match, seed: number, noise = 3) { this.m = m; this.r = { s: seed | 0 }; this.noise = noise; }

  private act(id: string, a: Act, real: number): boolean { return this.m.act(id, a, real).ok; }

  step(real: number): void {
    const m = this.m, dt = this.last ? clamp((real - this.last) / 1000, 0, 5) : 1; this.last = real;
    for (const p of m.list((q) => q.bot && !q.left)) {
      let b = this.brains.get(p.id);
      if (!b) { b = { at: p.fix ? [p.fix.lng, p.fix.lat] : dest(center(m.s.area), rand(this.r) * 360, rand(this.r) * 15), goal: null, speed: 1.4 + rand(this.r) * 1.8, think: 0, buy: 0, rest: 0, next: 0 }; this.brains.set(p.id, b); }
      if (m.s.phase === 'lobby' || m.s.phase === 'ended' || m.s.pausedAt) b.goal = null;
      else if (real >= b.think) { b.think = real + 2500 + rand(this.r) * 2500; const v = m.view(p.id, real); if (v) this.decide(p.id, b, v, real); }
      let still = true;
      if (b.goal) {
        const d = dist(b.at, b.goal), go = Math.min(d, b.speed * dt);
        if (d < 1.5) b.goal = null; else { b.at = dest(b.at, bearing(b.at, b.goal) + (rand(this.r) - 0.5) * 12, go); still = false; }
      }
      const e = this.noise * Math.sqrt(-2 * Math.log(1 - rand(this.r) * 0.999)), h = this.height(b.at);
      const [lng, lat] = dest(b.at, rand(this.r) * 360, still ? e * 0.3 : e);
      m.fix(p.id, { lat, lng, acc: this.noise * 1.6 + 2, t: real, still, alt: h, altAcc: 6, baro: 1013.25 * (1 - h / 44330.77) ** (1 / 0.190263), spd: still ? 0 : b.speed }, real);
    }
  }

  private wander(v: View): LngLat { const z = v.zone; return randomIn(z?.next ?? z?.now ?? v.area, this.r, 12); }

  private decide(id: string, b: Brain, v: View, real: number): void {
    const r = this.r, me = v.me, near = (list: { at?: LngLat }[]): LngLat | null => list.filter((o) => o.at).map((o) => o.at!).sort((x, y) => dist(b.at, x) - dist(b.at, y))[0] ?? null;
    for (const c of v.claims) {
      if (c.target === id && c.state === 'open') { const k = rand(r); if (k < 0.1 && me.credits > 20 && !c.bribe) this.act(id, { k: 'bribe', id: c.id, n: Math.floor(me.credits / 2) }, real); else if (k < 0.85) this.act(id, { k: 'claim', id: c.id, ok: rand(r) < 0.9 }, real); }
      if (c.by === id && c.bribe) this.act(id, { k: 'bribeOk', id: c.id, ok: rand(r) < 0.5 }, real);
      if (c.judge === id && c.state === 'disputed') this.act(id, { k: 'judge', id: c.id, ok: rand(r) < 0.6 }, real);
    }
    if (me.mode.photoUntil) this.act(id, { k: 'photo', media: 'bot' }, real);
    if (me.status === 'out' || me.team === 'spectator') { b.goal = null; if (me.ecto > 60 && rand(r) < 0.1) this.act(id, { k: 'haunt', x: pick(r, ['gift', 'echo'] as const)!, at: this.wander(v) }, real); return; }
    const enemy = (p: PubPlayer): boolean => p.id !== id && p.status === 'active' && p.team !== 'spectator' && (me.team === 'solo' || p.team !== me.team);
    const seen = v.players.filter((p) => enemy(p) && p.at), prey = seen.length ? seen : v.pings.filter((q) => q.who !== id), obj = (k: string): LngLat | null => near(v.objs.filter((o) => o.k === k));
    if (me.kit.includes('xray') && !me.cds.xray && !prey.some((q) => q.at && dist(q.at, b.at) < 90) && rand(r) < 0.1) this.act(id, { k: 'use', item: 'xray' }, real);
    if (v.phase === 'playing' && real > b.buy) { b.buy = real + 15_000 + rand(r) * 40_000; this.shop(id, b, v, real); }
    if (v.phase === 'playing' && rand(r) < 0.04 && me.credits > 30) { const t = pick(r, v.players.filter((p) => p.id !== id)); if (t) this.act(id, { k: 'give', to: t.id, n: 5 }, real); }
    if (v.phase === 'hiding') { b.speed = 1.6 + rand(r) * 1.6; b.goal = me.team === 'hunter' ? null : (b.goal ?? this.wander(v)); return; }
    const hunts = me.team === 'hunter' || (me.team === 'solo' && v.mode !== 'meteor') || me.role === 'guard';
    if (hunts && this.m.cfg.tagMethods.length) {
      this.act(id, { k: 'tag', how: 'near' }, real);
      if (v.mode === 'mystery' && me.mode.armed) { const t = pick(r, v.players.filter((p) => p.id !== id && p.status === 'active')); if (t) this.act(id, { k: 'accuse', who: t.id }, real); }
    }
    if (v.mode === 'mystery') this.act(id, { k: 'report' }, real);
    if (v.mode === 'mole' && me.team === 'hunter' && rand(r) < 0.03) { const t = pick(r, v.players.filter((p) => p.id !== id && p.team === 'hunter')); if (t) this.act(id, { k: 'vote', who: t.id }, real); }
    if (v.mode === 'silence' && rand(r) < 0.05) this.act(id, { k: 'noise', lvl: rand(r) }, real);
    b.speed = 1.4 + rand(r) * 2.2;

    // Safety first: the zone and falling rocks.
    if (v.zone && me.team !== 'hunter') {
      const e = edge(v.zone.now, b.at), rock = v.objs.find((o) => (o.k === 'meteor' || o.k === 'nuke' || o.k === 'deadzone') && dist(o.at, b.at) < o.r + 6);
      if (rock && rand(r) < 0.9) { b.goal = dest(rock.at, bearing(rock.at, b.at), rock.r + 25); b.speed = 4.5; return; }
      if (e > -15 || (v.zone.next && !inside(v.zone.next, b.at) && v.zone.startAt - v.mt < 90_000)) { const c = center(v.zone.next ?? v.zone.now); b.goal = dest(c, rand(r) * 360, rand(r) * 20); b.speed = 3; return; }
    }
    if (me.status !== 'active') {
      const home = me.status === 'jailed' ? obj('jail') : me.team === 'red' || me.team === 'blue' ? v.objs.find((o) => o.k === 'flag' && o.team === me.team)?.home ?? null : null;
      b.goal = home; return;
    }
    const line = v.mode2.line;
    const own = v.objs.find((o) => o.k === 'flag' && o.team === me.team), foe = v.objs.find((o) => o.k === 'flag' && o.team !== me.team);
    if (line && own && foe) {
      const intruder = seen.find((p) => p.at && side(line, p.at) * (me.team === 'red' ? 1 : -1) > 0);
      this.act(id, { k: 'tag', how: 'near' }, real);
      b.speed = 2 + rand(r) * 2.5; b.goal = me.mode.flag ? own.home! : intruder ? intruder.at! : id.charCodeAt(id.length - 1) % 3 ? foe.at : dest(own.home!, rand(r) * 360, 40); return;
    }
    const goal =
      v.mode === 'mystery' && me.role !== 'killer' ? obj('task')
      : v.mode === 'bomb' ? (v.mode2.bomb?.who === id ? near(seen) : seen[0] ? dest(b.at, bearing(seen[0].at!, b.at), 60) : null)
      : v.mode === 'gold' ? (rand(r) < 0.8 ? obj('coin') : near(prey))
      : v.mode === 'extraction' && me.team === 'hider' ? ((me.mode.data ?? 0) >= v.cfg.dataGoal ? obj('exit') : obj('data'))
      : me.role === 'vip' ? obj('stop')
      : v.mode === 'infection' && me.team === 'hider' && !me.mode.cure ? obj('lab')
      : hunts ? near(prey)
      : (v.mode === 'freeze' || v.mode === 'jail') && rand(r) < 0.6 ? (near(v.players.filter((p) => p.status === 'frozen' && p.team === me.team)) ?? (v.players.some((p) => p.status === 'jailed') ? obj('jail') : null))
      : null;
    if (goal && isLngLat(goal)) { b.goal = dest(goal, rand(r) * 360, rand(r) * 3); if (hunts) b.speed = 2 + rand(r) * 2.5; return; }
    if (!hunts && me.danger >= 3) { b.goal = dest(b.at, rand(r) * 360, 80); b.speed = 4; return; }
    if (me.mission?.at && rand(r) < 0.5) { b.goal = me.mission.at; return; }
    if (!b.goal && rand(r) < (hunts || v.mode === 'summit' ? 0.9 : 0.2)) b.goal = (rand(r) < 0.3 && obj('coin')) || (rand(r) < 0.5 && obj('crate')) || this.wander(v);
  }

  private shop(id: string, b: Brain, v: View, real: number): void {
    const me = v.me, p = this.m.p(id)!, can = ITEM_IDS.filter((i) => this.m.allowed(p, i) && !me.kit.includes(i) && (p.bag.includes(i) || this.m.price(i) <= p.credits)), i = pick(this.r, can); if (!i) return;
    const mate = pick(this.r, v.players.filter((q) => q.id !== id && q.team === v.me.team && q.status === 'active'));
    this.act(id, { k: 'buy', item: i, ...(ITEMS[i].need === 'point' && { at: v.pings[0]?.at ?? dest(b.at, rand(this.r) * 360, 40) }), ...(mate && { who: mate.id }) }, real);
  }
}
