import { beforeEach, describe, expect, it } from 'vitest';
import { dest, dist, Match, type Act, type ActResult, type LngLat, type ModeId, type RawFix } from '../src/index.ts';

const BASE: LngLat = [2.1874, 41.3881];
/** A match with hand-driven phones. `names[0]` hosts and hunts unless told otherwise. */
class Rig {
  real = 1_800_000_000_000; m: Match; names: string[]; at = new Map<string, LngLat>(); alt = new Map<string, number>(); acc = 4;
  constructor(mode: ModeId, names: string[], cfg: object = {}, hunters = [names[0]!]) {
    this.names = names;
    this.m = Match.create({ id: 'm', code: 'ABCDE', host: { id: names[0]!, name: names[0]! }, mode, area: { kind: 'circle', c: BASE, r: 500 }, cfg: { hideSec: 60, durationMin: 30, coins: 0, crateMin: 0, missions: false, shrink: 'none', ...cfg }, real: this.real, seed: 7 });
    for (const n of names.slice(1)) this.m.join({ id: n, name: n }, this.real);
    for (const n of names) { this.act(n, { k: 'want', side: hunters.includes(n) ? 'hunter' : 'hider' }); this.at.set(n, BASE); }
  }
  act(id: string, a: Act, cid?: string): ActResult { return this.m.act(id, a, this.real, cid); }
  p(id: string) { return this.m.p(id)!; }
  put(id: string, x: number, y = 0): this { this.at.set(id, dest(dest(BASE, 90, x), 0, y)); return this; }
  /** Teleports without upsetting the GPS filter. */
  warp(id: string, x: number, y = 0): this { this.put(id, x, y); this.p(id).gps = null; return this; }
  run(secs: number, offline: string[] = []): this {
    for (let i = 0; i < secs; i++) {
      this.real += 1000;
      for (const n of this.names) if (!offline.includes(n) && this.m.p(n)) { const a = this.at.get(n)!; this.m.fix(n, { lng: a[0], lat: a[1], acc: this.acc, t: this.real, ...(this.alt.has(n) && { alt: this.alt.get(n)!, altAcc: 5, baro: 1013.25 * (1 - this.alt.get(n)! / 44330.77) ** (1 / 0.190263) }) } as RawFix, this.real); }
      this.m.tick(this.real);
    }
    return this;
  }
  start(): this { this.run(3); expect(this.act(this.names[0]!, { k: 'start' })).toEqual({ ok: true }); return this; }
  hunt(): this { this.start(); this.run(62); expect(this.m.s.phase).toBe('playing'); return this; }
  evs(k: string) { return this.log.filter((e) => e.k === k); }
  get log() { this.kept.push(...this.m.drain()); return this.kept; }
  private kept: ReturnType<Match['drain']> = [];
}
const far = (r: Rig) => { r.names.forEach((n, i) => r.put(n, i * 90 - 150, 0)); return r; };

describe('what players complain about in other games of this kind', () => {
  it('1. a tag next to someone always registers, with bad GPS too', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c'])).hunt();
    r.acc = 18; r.warp('h', 200).warp('a', 212).run(8);
    expect(r.act('h', { k: 'tag', how: 'near' })).toEqual({ ok: true });
    const c = r.m.view('a', r.real)!.claims[0]!; expect(c.by).toBe('h');
    expect(r.act('a', { k: 'claim', id: c.id, ok: true })).toEqual({ ok: true });
    expect(r.p('a').team).toBe('hunter');
  });
  it('1a. two phones side by side that disagree by 25 m still count, if they admit the error', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c'])).hunt(); r.acc = 18; r.warp('h', 200).warp('a', 224).run(20);
    expect(r.act('h', { k: 'tag', how: 'near' })).toEqual({ ok: true });
  });
  it('1b. nobody is tagged from a distance, whatever the phone claims', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c'])).hunt(); r.acc = 400; r.warp('h', 0).warp('a', 120).warp('b', 300).warp('c', 400).run(5);
    expect(r.act('h', { k: 'tag', how: 'near' })).toMatchObject({ ok: false });
  });
  it('2. PIN tags work without GPS, and cannot be guessed', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c'])).hunt().run(60, ['h', 'a']);
    const pin = r.p('a').pin; expect(new Set(r.names.map((n) => r.p(n).pin)).size).toBe(4);
    expect(r.act('h', { k: 'tag', how: 'near' })).toMatchObject({ ok: false, err: 'stale' });
    expect(r.act('h', { k: 'tag', how: 'pin', pin })).toEqual({ ok: true }); expect(r.p('a').team).toBe('hunter');
    for (let i = 0; i < 5; i++) r.act('h', { k: 'tag', how: 'pin', pin: '0000' });
    expect(r.act('h', { k: 'tag', how: 'pin', pin: r.p('b').pin })).toMatchObject({ err: 'wait' });
    r.run(31); expect(r.act('h', { k: 'tag', how: 'pin', pin: r.p('b').pin })).toEqual({ ok: true });
  });
  it('3. pings never stop, and always say how old they are', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { pingSec: 60, pingDynamic: false, durationMin: 60 })).hunt();
    for (let i = 0; i < 40; i++) { r.run(60, i % 3 ? [] : ['a']); const v = r.m.view('h', r.real)!; expect(v.pings.filter((q) => q.k === 'pos')).toHaveLength(2); expect(v.nextPing).toBeGreaterThan(v.mt); }
    r.run(130, ['a']); expect(r.m.view('h', r.real)!.pings.find((q) => q.who === 'a')!.age).toBeGreaterThan(60_000);
  });
  it('6. the host leaving never ends the match, and they come back as host', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c', 'd'], {}, ['a'])).hunt();
    r.m.connection('h', false, r.real); r.run(45, ['h']); expect(r.m.s.host).toBe('a'); expect(r.m.s.phase).toBe('playing');
    r.m.connection('h', true, r.real); expect(r.m.s.host).toBe('h'); expect(r.p('h')).toMatchObject({ team: 'hider', status: 'active' });
    r.m.leave('h', r.real); expect(r.m.s.host).toBe('a'); expect(r.p('h').status).toBe('out');
    r.m.join({ id: 'h', name: 'h' }, r.real); expect(r.p('h').status).toBe('active'); expect(r.m.s.host).toBe('h');
  });
  it('7. two hunters using Ghost at once is just two ghosts', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b', 'c'], { creditsStart: 500 }, ['h', 'a'])); r.act('h', { k: 'config', cfg: { hunters: 2 } }); r.hunt();
    expect(r.act('h', { k: 'buy', item: 'ghost' })).toEqual({ ok: true }); expect(r.act('a', { k: 'buy', item: 'ghost' })).toEqual({ ok: true });
    r.run(200); expect(r.m.s.phase).toBe('playing');
  });
  it('8. a trap is paid only when it is placed, and is never lost', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { creditsStart: 300, creditsMin: 0 })).hunt(), c0 = r.p('h').credits;
    expect(r.act('h', { k: 'buy', item: 'mine' })).toMatchObject({ err: 'place' }); expect(r.p('h').credits).toBe(c0);
    expect(r.act('h', { k: 'buy', item: 'mine', at: dest(BASE, 0, 480) })).toMatchObject({ err: 'far' }); expect(r.p('h').credits).toBe(c0);
    expect(r.act('h', { k: 'buy', item: 'mine', at: dest(r.at.get('h')!, 0, 60) })).toEqual({ ok: true }); expect(r.p('h').credits).toBe(c0 - 60);
    r.run(100); expect(r.m.view('h', r.real)!.objs.some((o) => o.k === 'mine')).toBe(true); expect(r.m.view('a', r.real)!.objs.some((o) => o.k === 'mine')).toBe(false);
    r.warp('a', -150, 60).run(4); expect(r.evs('mine')).toHaveLength(1); expect(r.m.view('h', r.real)!.players.find((p) => p.id === 'a')!.at).toBeTruthy();
  });
  it('8b. the same purchase sent twice over a bad connection is charged once', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { creditsStart: 300, creditsMin: 0 })).hunt(), c0 = r.p('a').credits;
    r.act('a', { k: 'buy', item: 'camo' }, 'x1'); r.act('a', { k: 'buy', item: 'camo' }, 'x1'); expect(r.p('a').credits).toBe(c0 - 100);
  });
  it('9. infection ends the moment nobody is healthy', () => {
    const r = far(new Rig('infection', ['h', 'a', 'b'])).hunt(); for (const n of ['a', 'b']) r.act('h', { k: 'tag', how: 'pin', pin: r.p(n).pin });
    expect(r.m.s.phase).toBe('ended'); expect(r.m.s.result).toMatchObject({ side: 'hunter', why: 'caught', ids: ['h'] });
  });
  it('10. GPS error near the border never punishes; really leaving does, after the grace time', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { zoneOut: 'caught', zoneGrace: 20 })).hunt(); r.acc = 25;
    r.warp('a', 515).run(120); expect(r.p('a').team).toBe('hider');
    r.acc = 5; r.warp('a', 560).run(15); expect(r.p('a').team).toBe('hider'); r.run(10); expect(r.p('a').team).toBe('hunter');
  });
  it('11. playing again keeps the code, the settings and the people', () => {
    const r = far(new Rig('classic', ['h', 'a'], { pingSec: 45, tagRadius: 7 })).hunt(); r.act('h', { k: 'tag', how: 'pin', pin: r.p('a').pin });
    expect(r.m.s.phase).toBe('ended'); expect(r.act('h', { k: 'rematch' })).toEqual({ ok: true });
    expect(r.m.s).toMatchObject({ code: 'ABCDE', phase: 'lobby', cfg: { pingSec: 45, tagRadius: 7 } }); expect(Object.keys(r.m.s.players)).toEqual(['h', 'a']);
    r.start(); expect(r.m.s.round).toBe(2);
  });
  it('12. the end shows a podium, awards and everyone on the map', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'])).hunt(); r.act('h', { k: 'tag', how: 'pin', pin: r.p('a').pin }); r.run(31 * 60);
    const v = r.m.view('a', r.real)!; expect(v.phase).toBe('ended'); expect(v.result).toMatchObject({ side: 'hider', why: 'time', ids: ['b'] });
    expect(v.result!.rank[0]).toMatchObject({ id: 'b', place: 1, won: true }); expect(v.players.every((p) => p.at)).toBe(true);
  });
  it('15. timers are absolute server times, so a frozen phone shows the right number', () => {
    const r = far(new Rig('classic', ['h', 'a'])).start(); const a = r.m.view('a', r.real)!; r.run(30); const b = r.m.view('a', r.real)!;
    expect(b.huntAt).toBe(a.huntAt); expect(b.huntAt - b.mt).toBe(a.huntAt - a.mt - 30_000);
  });
  it('21. a hundred players, a whole day, an hour to hide', () => {
    const r = new Rig('classic', Array.from({ length: 100 }, (_, i) => `p${i}`), { maxPlayers: 100, durationMin: 1440, hideSec: 3600, hunters: 20 });
    expect(r.m.list()).toHaveLength(100); r.start(); expect(r.m.active('hunter')).toHaveLength(20); expect(r.m.s.endsAt - r.m.s.huntAt).toBe(86_400_000);
    expect(r.m.join({ id: 'extra', name: 'x' }, r.real)).toMatchObject({ err: 'full' });
  });
});

describe('what the owner asked for', () => {
  let r: Rig; beforeEach(() => { r = far(new Rig('classic', ['h', 'a', 'b', 'c'], { creditsStart: 200, creditsMin: 0 })).hunt(); });
  it('transfers points atomically, within limits', () => {
    expect(r.act('a', { k: 'give', to: 'b', n: 70 })).toEqual({ ok: true }); expect([r.p('a').credits, r.p('b').credits]).toEqual([130, 270]);
    for (const n of [0, -5, NaN, 0.4]) expect(r.act('a', { k: 'give', to: 'b', n })).toMatchObject({ err: 'amount' });
    expect(r.act('a', { k: 'give', to: 'b', n: 131 })).toMatchObject({ err: 'credits' }); expect(r.act('a', { k: 'give', to: 'a', n: 5 })).toMatchObject({ err: 'who' });
    r.m.s.cfg.transfer = 'team'; expect(r.act('a', { k: 'give', to: 'h', n: 5 })).toMatchObject({ err: 'side' }); expect(r.act('a', { k: 'give', to: 'c', n: 5 })).toEqual({ ok: true });
    r.m.s.cfg.transfer = 'off'; expect(r.act('a', { k: 'give', to: 'c', n: 5 })).toMatchObject({ err: 'off' });
  });
  it('uses altitude: no tagging someone two floors up', () => {
    const q = new Rig('classic', ['h', 'a', 'b']); for (const n of q.names) q.alt.set(n, 650); far(q).hunt();
    q.warp('h', 50).warp('a', 52); q.alt.set('a', 657); q.run(6);
    expect(q.m.view('a', q.real)!.me.floor).toBe(2); expect(q.act('h', { k: 'tag', how: 'near' })).toMatchObject({ err: 'floor' });
    q.alt.set('a', 650); q.run(6); expect(q.act('h', { k: 'tag', how: 'near' })).toEqual({ ok: true });
  });
  it('pays with global coins only up to the reserved amount, and returns the rest', () => {
    const q = far(new Rig('classic', ['h', 'a', 'b'], { wallet: 'global' })); q.p('a').wallet = 250; q.p('b').wallet = 0; q.hunt();
    expect([q.p('a').credits, q.p('b').credits]).toEqual([250, 0]); expect(q.act('a', { k: 'buy', item: 'camo' })).toEqual({ ok: true }); expect(q.act('b', { k: 'buy', item: 'camo' })).toMatchObject({ err: 'credits' });
    expect(q.m.refund(q.p('a'))).toBe(150);
    const x = far(new Rig('classic', ['h', 'a'], { wallet: 'mixed', creditsStart: 100, creditsMin: 0 })); x.p('a').wallet = 50; x.hunt(); expect(x.p('a').credits).toBe(150); expect(x.m.refund(x.p('a'))).toBe(50); x.act('a', { k: 'buy', item: 'camo' }); expect(x.m.refund(x.p('a'))).toBe(50); x.p('a').credits = 20; expect(x.m.refund(x.p('a'))).toBe(20);
  });
  it('lets a tagged player bribe their way out', () => {
    r.warp('h', 100).warp('a', 103).run(5); r.act('h', { k: 'tag', how: 'near' }); const id = r.m.s.claims[0]!.id;
    expect(r.act('a', { k: 'bribe', id, n: 999 })).toMatchObject({ err: 'credits' }); expect(r.act('a', { k: 'bribe', id, n: 90 })).toEqual({ ok: true }); expect(r.act('h', { k: 'bribeOk', id, ok: true })).toEqual({ ok: true });
    expect([r.p('h').credits, r.p('a').credits, r.p('a').team]).toEqual([290, 110, 'hider']); expect(r.act('h', { k: 'tag', how: 'near' })).toMatchObject({ err: 'immune' });
  });
  it('settles disputes through someone neutral', () => {
    r.warp('b', 100).warp('h', 103).run(5); r.act('h', { k: 'tag', how: 'near' }); const c = r.m.s.claims[0]!; r.act('b', { k: 'claim', id: c.id, ok: false });
    expect(['a', 'c']).toContain(c.judge); expect(r.act('h', { k: 'judge', id: c.id, ok: true })).toMatchObject({ err: 'who' }); expect(r.act(c.judge!, { k: 'judge', id: c.id, ok: false })).toEqual({ ok: true }); expect(r.p('b').team).toBe('hider');
  });
  it('counts silence as a yes after 20 seconds', () => { r.warp('b', 100).warp('h', 103).run(5); r.act('h', { k: 'tag', how: 'near' }); r.run(21); expect(r.p('b').team).toBe('hunter'); });
  it('tags by bumping phones together, only between real rivals', () => {
    r.warp('h', 100).warp('a', 104).warp('b', 104).run(4);
    expect(r.act('b', { k: 'bump', t: r.real })).toMatchObject({ x: 'wait' }); expect(r.act('a', { k: 'bump', t: r.real })).toMatchObject({ x: 'wait' }); expect(r.p('a').team).toBe('hider');
    r.run(5); r.act('a', { k: 'bump', t: r.real - 300 }); expect(r.act('h', { k: 'bump', t: r.real })).toEqual({ ok: true }); expect(r.p('a').team).toBe('hunter');
  });
  it('stops everything on an emergency and shows where they are', () => {
    const left = r.m.s.endsAt - r.m.now; r.act('a', { k: 'sos' }); r.run(120); const v = r.m.view('h', r.real)!;
    expect(v.paused).toBe(true); expect(v.sos?.by).toBe('a'); expect(v.players.find((p) => p.id === 'a')!.at).toBeTruthy(); expect(r.act('h', { k: 'tag', how: 'near' })).toMatchObject({ err: 'paused' });
    r.act('a', { k: 'sosEnd' }); expect(r.m.s.endsAt - r.m.now).toBe(left);
  });
  it('runs the hiders’ tricks: decoy, camouflage, smoke and swap', () => {
    r.m.s.cfg.creditsStart = 0; for (const n of ['a', 'b', 'c']) r.p(n).credits = 900; const spot = dest(BASE, 0, 300);
    r.act('a', { k: 'buy', item: 'decoy', at: spot }); r.act('b', { k: 'buy', item: 'camo' }); r.m.doPing(); let v = r.m.view('h', r.real)!;
    expect(v.pings.find((q) => q.who === 'a')!.at).toEqual(spot); expect(v.pings.find((q) => q.who === 'b')?.t).not.toBe(v.mt); expect(JSON.stringify(v.pings)).not.toContain('decoy');
    r.run(130); r.act('c', { k: 'buy', item: 'smoke' }); r.act('a', { k: 'buy', item: 'swap', who: 'b' }); r.m.doPing(); v = r.m.view('h', r.real)!;
    expect(v.pings.find((q) => q.who === 'c')!.r).toBe(150); expect(v.pings.find((q) => q.who === 'a')!.at).toEqual(r.m.pos(r.p('b')));
  });
  it('gives eliminated players something to do', () => {
    const q = far(new Rig('classic', ['h', 'a', 'b'], { onCaught: 'out' })).hunt(); q.act('h', { k: 'tag', how: 'pin', pin: q.p('a').pin }); expect(q.p('a').status).toBe('out');
    q.run(400); expect(q.p('a').ecto).toBeGreaterThan(60); expect(q.act('a', { k: 'haunt', x: 'gift', at: BASE })).toEqual({ ok: true }); expect(q.m.s.objs.filter((o) => o.k === 'coin')).toHaveLength(3); expect(q.act('b', { k: 'haunt', x: 'gift', at: BASE })).toMatchObject({ err: 'status' });
  });
  it('refuses nonsense from a tampered client', () => {
    expect(r.act('a', { k: 'config', mode: 'bomb' })).toMatchObject({ err: 'host' }); expect(r.act('a', { k: 'buy', item: 'scan' })).toMatchObject({ err: 'item' }); expect(r.act('a', { k: 'buy', item: '__proto__' as never })).toMatchObject({ err: 'item' });
    expect(r.act('nobody', { k: 'ready', on: true })).toMatchObject({ err: 'who' }); expect(r.act('a', { k: 'kick', who: 'b' })).toMatchObject({ err: 'host' }); expect(r.act('a', { k: 'end' })).toMatchObject({ err: 'host' });
    expect(r.m.fix('a', { lat: 91, lng: 0, acc: 5, t: r.real }, r.real)).toBe(false); expect(r.act('a', { k: 'nope' } as never)).toMatchObject({ ok: false });
  });
});

describe('photos on pings', () => {
  const setup = (cfg: object = {}, names = ['h', 'a', 'b', 'c']) => far(new Rig('classic', names, { pingCam: 'both', pingSec: 60, pingDynamic: false, ...cfg }));
  const look = (r: Rig, id: string) => r.m.view(id, r.real)!, of = (r: Rig, id: string, who: string) => look(r, id).pings.find((q) => q.who === who);
  it('asks only those who agreed, warns them in time and shows the photo to whoever got the ping', () => {
    const r = setup(); expect(r.act('a', { k: 'pingcam', on: true })).toEqual({ ok: true }); r.act('b', { k: 'pingcam', on: false }); r.start(); r.run(30);
    expect(look(r, 'a').me.shot).toBe(r.m.s.huntAt); expect(look(r, 'b').me.shot).toBe(0); expect(look(r, 'h').me.shot).toBe(0);
    r.run(32); const w = look(r, 'a').me.snap!; expect(w).toBeTruthy(); expect(look(r, 'b').me.snap).toBeNull(); expect(of(r, 'h', 'a')).toBeTruthy(); expect(of(r, 'h', 'a')!.cam).toBeUndefined();
    expect(r.act('a', { k: 'snap', t: w.t, back: 'B1', front: 'F1' })).toEqual({ ok: true });
    expect(of(r, 'h', 'a')!.cam).toEqual({ back: 'B1', front: 'F1' }); expect(of(r, 'h', 'b')!.cam).toBeUndefined(); expect(JSON.stringify(look(r, 'c'))).not.toContain('B1');
    const e = r.evs('snapIn'); expect(e).toHaveLength(1); expect(e[0]).toMatchObject({ to: 'hunter', a: 'a', cam: { back: 'B1' } }); expect(r.m.s.snaps).toHaveLength(1);
    expect(r.act('a', { k: 'snap', t: w.t, back: 'B2' })).toMatchObject({ err: 'late' });
  });
  it('sends nothing but what the host asked for, and skipping one is fine', () => {
    const r = setup({ pingCam: 'back' }); r.act('a', { k: 'pingcam', on: true }); r.hunt(); const w = look(r, 'a').me.snap!;
    r.act('a', { k: 'snap', t: w.t, back: 'B', front: 'F' }); expect(of(r, 'h', 'a')!.cam).toEqual({ back: 'B' });
    r.run(61); const next = look(r, 'a').me.snap!; expect(next.t).toBeGreaterThan(w.t); expect(r.act('a', { k: 'snap', t: next.t })).toEqual({ ok: true }); expect(of(r, 'h', 'a')!.cam).toBeUndefined();
    r.act('a', { k: 'pingcam', on: false }); r.run(61); expect(look(r, 'a').me.snap).toBeNull(); expect(of(r, 'h', 'a')).toBeTruthy();
  });
  it('a late photo never lands on a newer ping', () => {
    const r = setup({ pingSec: 10 }); r.act('a', { k: 'pingcam', on: true }); r.hunt(); const old = look(r, 'a').me.snap!; r.run(12);
    expect(look(r, 'a').me.snap!.t).toBeGreaterThan(old.t); expect(r.act('a', { k: 'snap', t: old.t, back: 'OLD' })).toMatchObject({ err: 'late' }); expect(JSON.stringify(look(r, 'h'))).not.toContain('OLD');
  });
  it('smoke covers the photo and a decoy repeats the last one, after a believable wait', () => {
    const r = setup({ creditsStart: 500 }); r.act('a', { k: 'pingcam', on: true }); r.hunt(); r.act('a', { k: 'snap', t: look(r, 'a').me.snap!.t, back: 'REAL' });
    r.act('a', { k: 'buy', item: 'decoy', at: dest(BASE, 0, 100) }); expect(look(r, 'a').me.shot).toBe(0); r.run(60); const at = of(r, 'h', 'a')!;
    expect(dist(at.at, dest(BASE, 0, 100))).toBeLessThan(1); expect(look(r, 'a').me.snap).toBeNull(); expect(at.cam).toBeUndefined(); expect(JSON.stringify(look(r, 'h').pings)).not.toContain('camAt');
    r.run(10); expect(of(r, 'h', 'a')!.cam).toEqual({ back: 'REAL' });
    r.act('a', { k: 'buy', item: 'smoke' }); r.run(55); expect(of(r, 'h', 'a')!.r).toBe(150); expect(look(r, 'a').me.snap).toBeNull(); r.run(12); expect(of(r, 'h', 'a')!.cam).toBeUndefined();
  });
  it('anonymous pings stay anonymous', () => {
    const r = setup({ pingNames: false }); r.act('a', { k: 'pingcam', on: true }); r.hunt(); r.act('a', { k: 'snap', t: look(r, 'a').me.snap!.t, back: 'B' });
    const q = look(r, 'h').pings.find((x) => x.cam)!; expect(q.who).toBe(''); expect(r.evs('snapIn')[0]).not.toHaveProperty('a');
  });
  it('asks again when the host changes the camera, and never in modes without pings', () => {
    const r = setup({ pingCam: 'back' }); r.act('a', { k: 'pingcam', on: true }); expect(look(r, 'h').players.find((p) => p.id === 'a')!.cam).toBe(true);
    r.act('h', { k: 'config', cfg: { pingCam: 'both' } }); expect(r.p('a').cam).toBeUndefined(); r.act('a', { k: 'pingcam', on: true }); r.act('h', { k: 'config', cfg: { durationMin: 20 } }); expect(r.p('a').cam).toBe(true);
    expect(new Rig('hotcold', ['h', 'a'], { pingCam: 'both' }).act('a', { k: 'pingcam', on: true })).toMatchObject({ err: 'off' }); expect(setup({ pingCam: 'off' }).act('a', { k: 'pingcam', on: true })).toMatchObject({ err: 'off' });
  });
  it('in Assassins the vague ping of your hunter comes without a photo', () => {
    const r = far(new Rig('assassin', ['a', 'b', 'c'], { pingCam: 'back', items: false })); for (const n of r.names) r.act(n, { k: 'pingcam', on: true }); r.hunt();
    for (const n of r.names) r.act(n, { k: 'snap', t: look(r, n).me.snap!.t, back: `P${n}` });
    for (const n of r.names) { const v = look(r, n), prey = v.me.mode.target!; expect(v.pings.find((q) => q.who === prey)!.cam).toEqual({ back: `P${prey}` }); for (const q of v.pings) if (q.who !== prey) expect(q.cam).toBeUndefined(); }
  });
});

describe('X-ray', () => {
  const start = (cfg: object = {}) => { const r = new Rig('classic', ['h', 'a', 'b', 'c'], { creditsStart: 600, pingFirst: false, pingSec: 3600, heartbeat: false, ...cfg }); r.put('h', 0).put('a', 60).put('b', 95, 60).put('c', -400); return r.hunt(); };
  const seen = (r: Rig, id: string) => r.m.view(id, r.real)!.players.filter((p) => p.id !== id && p.at).map((p) => p.id);
  it('is bought once, works many times with a recharge, and starts over in the next match', () => {
    const r = start(); expect(r.act('h', { k: 'use', item: 'xray' })).toMatchObject({ err: 'item' }); expect(r.act('h', { k: 'buy', item: 'xray' })).toEqual({ ok: true }); expect(r.p('h').credits).toBe(350 + 0); expect(r.m.view('h', r.real)!.me.kit).toEqual(['xray']);
    expect(seen(r, 'h')).toEqual([]); expect(r.act('h', { k: 'buy', item: 'xray' })).toMatchObject({ err: 'useless' }); expect(r.p('h').credits).toBe(350);
    expect(r.act('h', { k: 'use', item: 'xray' })).toEqual({ ok: true }); expect(seen(r, 'h')).toEqual(['a']); expect(r.act('h', { k: 'use', item: 'xray' })).toMatchObject({ err: 'wait' });
    r.run(11); expect(seen(r, 'h')).toEqual([]); r.run(90); expect(r.act('h', { k: 'use', item: 'xray' })).toEqual({ ok: true }); expect(r.p('h').credits).toBeLessThan(400);
    r.act('h', { k: 'end' }); r.act('h', { k: 'rematch' }); r.hunt(); expect(r.m.view('h', r.real)!.me.kit).toEqual([]); expect(r.act('h', { k: 'use', item: 'xray' })).toMatchObject({ err: 'item' });
  });
  it('only its owner sees through walls, and those in view are warned once', () => {
    const r = start(); r.act('h', { k: 'buy', item: 'xray' }); r.act('h', { k: 'use', item: 'xray' }); expect(r.evs('xrayed').map((e) => e.to)).toEqual([['a']]);
    r.warp('c', 40).run(3); expect(seen(r, 'h').sort()).toEqual(['a', 'c']); expect(r.evs('xrayed').map((e) => e.to)).toEqual([['a'], ['c']]); expect(seen(r, 'a').includes('h')).toBe(false);
  });
  it('hiders can use it too, and Undercover, Ghost, an EMP or a blackout beat it', () => {
    const r = start(); for (const n of r.names) r.p(n).credits = 900; r.act('a', { k: 'buy', item: 'xray' }); r.act('a', { k: 'use', item: 'xray' }); expect(seen(r, 'a').sort()).toEqual(['b', 'c', 'h']);
    r.act('h', { k: 'buy', item: 'ghost' }); expect(seen(r, 'a')).not.toContain('h');
    r.act('h', { k: 'buy', item: 'xray' }); r.act('b', { k: 'buy', item: 'undercover' }); r.warp('b', 20).run(2); r.act('h', { k: 'use', item: 'xray' }); expect(seen(r, 'h')).toEqual(['a']);
    r.run(105); r.act('a', { k: 'buy', item: 'emp' }); expect(r.act('h', { k: 'use', item: 'xray' })).toMatchObject({ err: 'emp' });
  });
});

describe('recording', () => {
  it('is only possible when the host allows it, and everyone sees who records', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { povs: true })).hunt(); expect(r.act('a', { k: 'rec', on: true })).toEqual({ ok: true }); expect(r.m.view('h', r.real)!.players.find((p) => p.id === 'a')!.rec).toBe(true); expect(r.evs('rec')).toHaveLength(1);
    r.act('a', { k: 'rec', on: true }); expect(r.evs('rec')).toHaveLength(1); r.act('a', { k: 'rec', on: false }); expect(r.m.view('h', r.real)!.players.find((p) => p.id === 'a')!.rec).toBeUndefined();
    expect(far(new Rig('classic', ['h', 'a'])).act('a', { k: 'rec', on: true })).toMatchObject({ err: 'off' });
  });
  it('remembers which side everybody was on at each moment', () => {
    const r = far(new Rig('classic', ['h', 'a', 'b'], { onCaught: 'join' })).hunt(); r.run(3); r.act('h', { k: 'tag', how: 'pin', pin: r.m.p('a')!.pin }); r.run(2);
    const t = r.m.p('a')!.turns!; expect(t.map(([, x]) => x)).toEqual(['hider', 'hunter']); expect(t[1]![0]).toBeGreaterThan(t[0]![0]); expect(r.m.p('b')!.turns).toHaveLength(1);
    r.act('h', { k: 'tag', how: 'pin', pin: r.m.p('b')!.pin }); expect(r.m.s.phase).toBe('ended'); expect(r.m.p('b')!.turns!.map(([, x]) => x)).toEqual(['hider', 'hunter']);
  });
});
