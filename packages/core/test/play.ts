import { expect } from 'vitest';
import { Bots, dist, Match, type LngLat, type MatchState, type ModeId } from '../src/index.ts';

const BASE: LngLat = [2.1874, 41.3881];
export function play(mode: ModeId, seed: number, n = 8, cfg: object = {}, each?: (m: Match, real: number) => void) {
  let real = 1_800_000_000_000;
  let m = Match.create({ id: 'x', code: 'ABCDE', host: { id: 'b0', name: 'Bot 0', bot: true }, mode, area: { kind: 'circle', c: BASE, r: 220 }, cfg: { durationMin: 15, hideSec: 60, ...cfg }, real, seed });
  for (let i = 1; i < n; i++) m.join({ id: `b${i}`, name: `Bot ${i}`, bot: true }, real);
  let bots = new Bots(m, seed);
  bots.height = (p) => 650 + dist(BASE, p) / 10;
  for (let i = 0; i < 5; i++) { real += 1000; bots.step(real); }
  const res = m.act('b0', { k: 'start' }, real);
  if (!res.ok) throw new Error(`start: ${JSON.stringify(res)}`);
  const kinds = new Set<string>(); let steps = 0;
  while (m.s.phase !== 'ended' && steps++ < 4500) {
    real += 1000;
    if (steps === 200) { // the server restarts in the middle of the match
      const copy = JSON.parse(JSON.stringify(m.s)) as MatchState; expect(copy).toEqual(m.s);
      for (const e of m.drain()) kinds.add(e.k); m = new Match(copy); const h = bots.height; bots = new Bots(m, seed + 1); bots.height = h;
    }
    bots.step(real); m.tick(real);
    for (const e of m.drain()) kinds.add(e.k);
    if (steps % 10 === 0) each?.(m, real);
  }
  for (const e of m.drain()) kinds.add(e.k);
  return { m, real, kinds, steps };
}

export const audit = (m: Match, real: number): void => {
  const s = m.s;
  for (const p of m.list()) {
    expect(p.credits, p.name).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(p.credits + p.score + p.st.dist)).toBe(true);
    if (p.fix) expect(Number.isFinite(p.fix.lat + p.fix.lng + p.fix.acc)).toBe(true);
  }
  if (s.phase !== 'playing') return;
  // Nobody's phone may receive a position its owner is not allowed to see.
  for (const o of m.list()) {
    const v = m.view(o.id, real)!, raw = JSON.stringify(v), pinged = new Set(v.pings.map((q) => String(q.at)));
    for (const t of m.list()) {
      if (m.sees(o, t) || !t.fix || pinged.has(String([t.fix.lng, t.fix.lat]))) continue;
      expect(raw.includes(String(t.fix.lng)) && raw.includes(String(t.fix.lat)), `${s.mode}: ${o.name} (${o.team}) can read ${t.name}`).toBe(false);
      expect(v.players.find((q) => q.id === t.id)?.at).toBeUndefined();
    }
    if (s.mode === 'mystery' && o.role === 'civil' && o.status === 'active') { expect(v.players.some((q) => q.role === 'killer')).toBe(false); expect(raw).not.toContain('"killer"'); }
    if (s.mode === 'mole' && o.role !== 'mole') expect(v.players.some((q) => q.role === 'mole')).toBe(false);
  }
};
