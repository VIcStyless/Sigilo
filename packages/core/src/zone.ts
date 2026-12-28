import { center, clamp, inside, mixShape, moveShape, rand, randomIn, scaleShape, toXY, type LngLat, type Rng, type Shape } from './geo.ts';

export interface ZoneStage { from: Shape; to: Shape; startAt: number; endAt: number }
export interface Zone { base: Shape; stages: ZoneStage[] }
export interface ZoneNow { now: Shape; next: Shape | null; startAt: number; endAt: number; moving: boolean; left: number }

/** A smaller copy of `s` that stays inside it, around a random spot. */
function smaller(s: Shape, k: number, r: Rng): Shape {
  if (s.kind === 'circle') {
    const room = s.r * (1 - k), a = rand(r) * 2 * Math.PI, d = Math.sqrt(rand(r)) * room * 0.9;
    return moveShape({ kind: 'circle', c: s.c, r: s.r * k }, Math.cos(a) * d, Math.sin(a) * d);
  }
  let best = scaleShape(s, k, center(s));
  for (let i = 0; i < 24; i++) {
    const c = scaleShape(s, k, i ? randomIn(s, r) : center(s));
    if (c.kind === 'poly' && c.pts.every((p) => inside(s, p))) { best = c; if (i > 3) break; }
  }
  return best;
}

export interface ZonePlan { shrink: 'none' | 'stages' | 'smooth'; stages: number; finalPct: number; startPct: number }

export function planZone(base: Shape, o: ZonePlan, from: number, to: number, r: Rng): Zone {
  if (o.shrink === 'none' || to <= from) return { base, stages: [] };
  const t0 = from + (to - from) * clamp(o.startPct, 0, 90) / 100, span = to - t0;
  const end = clamp(o.finalPct, 3, 100) / 100;
  if (o.shrink === 'smooth') return { base, stages: [{ from: base, to: smaller(base, end, r), startAt: t0, endAt: to }] };
  const n = clamp(Math.round(o.stages), 1, 12), stages: ZoneStage[] = [];
  let cur = base, scale = 1;
  for (let i = 0; i < n; i++) {
    const target = 1 - (1 - end) * ((i + 1) / n);
    const next = smaller(cur, target / scale, r);
    const startAt = t0 + (span * i) / n;
    // Each stage closes during the first 40 % of its slot (between 20 s and 4 min), then holds.
    stages.push({ from: cur, to: next, startAt, endAt: startAt + clamp((span / n) * 0.4, Math.min(20_000, span / n), 240_000) });
    cur = next; scale = target;
  }
  return { base, stages };
}

export function zoneAt(z: Zone, t: number): ZoneNow {
  let now = z.base;
  for (let i = 0; i < z.stages.length; i++) {
    const s = z.stages[i]!;
    if (t < s.startAt) return { now, next: s.to, startAt: s.startAt, endAt: s.endAt, moving: false, left: z.stages.length - i };
    if (t < s.endAt) return { now: mixShape(s.from, s.to, (t - s.startAt) / (s.endAt - s.startAt)), next: s.to, startAt: s.startAt, endAt: s.endAt, moving: true, left: z.stages.length - i };
    now = s.to;
  }
  return { now, next: null, startAt: 0, endAt: 0, moving: false, left: 0 };
}

/**
 * Slides the zone towards a point by at most a third of its size, over 25 seconds so nobody is
 * left outside without warning. Returns null when a shrink is too close for it to be fair.
 */
export function shiftZone(z: Zone, t: number, to: LngLat, size: number): Zone | null {
  const n = zoneAt(z, t);
  if (n.moving || (n.next && n.startAt - t < 60_000)) return null;
  const v = toXY(center(n.now), to), d = Math.hypot(v.x, v.y), k = d > size / 3 ? size / 3 / d : 1;
  const mv = (s: Shape): Shape => moveShape(s, v.x * k, v.y * k);
  return {
    base: z.base,
    stages: [
      ...z.stages.filter((s) => s.endAt <= t),
      { from: n.now, to: mv(n.now), startAt: t, endAt: t + 25_000 },
      ...z.stages.filter((s) => s.endAt > t).map((s) => ({ ...s, from: mv(s.from), to: mv(s.to) })),
    ],
  };
}
