import { describe, expect, it } from 'vitest';
import {
  altCalibrate, altUpdate, area, baroHeight, bearing, center, cleanShape, dest, dist, edge, floorOf, gpsAt, gpsUpdate, inside, newAlt,
  planZone, quality, rand, randomIn, sameLevel, shiftZone, sureGap, toLL, toXY, zoneAt, type GpsState, type LngLat, type RawFix, type Rng, type Shape,
} from '../src/index.ts';

const BASE: LngLat = [2.1874, 41.3881];
const gauss = (r: Rng) => Math.sqrt(-2 * Math.log(rand(r) + 1e-12)) * Math.cos(2 * Math.PI * rand(r));

describe('geometry', () => {
  it('round-trips metres and matches great-circle distance', () => {
    const p = toLL(BASE, { x: 300, y: -400 });
    expect(dist(BASE, p)).toBeCloseTo(500, 0);
    expect(toXY(BASE, p).x).toBeCloseTo(300, 6);
    expect(bearing(BASE, dest(BASE, 90, 200))).toBeCloseTo(90, 1);
  });
  it('gives signed distances for concave polygons', () => {
    const at = (x: number, y: number) => toLL(BASE, { x, y });
    const L: Shape = { kind: 'poly', pts: [at(0, 0), at(200, 0), at(200, 100), at(100, 100), at(100, 200), at(0, 200)] };
    expect(edge(L, at(50, 50))).toBeCloseTo(-50, 1);
    expect(inside(L, at(150, 150))).toBe(false);
    expect(edge(L, at(150, 150))).toBeCloseTo(50, 1);
    expect(area(L)).toBeCloseTo(30000, -1);
    const r = { s: 5 };
    for (let i = 0; i < 200; i++) expect(inside(L, randomIn(L, r, 5))).toBe(true);
  });
  it('rejects unusable areas', () => {
    const at = (x: number, y: number) => toLL(BASE, { x, y });
    expect(cleanShape({ kind: 'poly', pts: [at(0, 0), at(200, 200), at(200, 0), at(0, 200)] })).toBeNull(); // bow tie
    expect(cleanShape({ kind: 'poly', pts: [at(0, 0), at(5, 0), at(0, 5)] })).toBeNull(); // tiny
    expect(cleanShape({ kind: 'circle', c: [NaN, 0], r: 100 })).toBeNull();
    expect(cleanShape({ kind: 'circle', c: BASE, r: 9e9 })).toEqual({ kind: 'circle', c: BASE, r: 50000 });
  });
});

describe('zone', () => {
  const shapes: Shape[] = [
    { kind: 'circle', c: BASE, r: 400 },
    { kind: 'poly', pts: [[0, 0], [500, 40], [560, 420], [200, 520], [-60, 260]].map(([x, y]) => toLL(BASE, { x: x!, y: y! })) },
  ];
  it.each(shapes)('always shrinks inside itself (%#)', (base) => {
    for (let seed = 1; seed < 40; seed++) {
      const z = planZone(base, { shrink: 'stages', stages: 5, finalPct: 15, startPct: 20 }, 0, 1_800_000, { s: seed });
      expect(z.stages).toHaveLength(5);
      for (const s of z.stages) {
        const pts = s.to.kind === 'poly' ? s.to.pts : [0, 90, 180, 270].map((d) => dest((s.to as { c: LngLat }).c, d, (s.to as { r: number }).r));
        for (const p of pts) expect(edge(s.from, p)).toBeLessThan(1);
        expect(s.endAt).toBeGreaterThan(s.startAt);
      }
      expect(Math.sqrt(area(z.stages.at(-1)!.to) / area(base))).toBeCloseTo(0.15, 2);
    }
  });
  it('is continuous over time and warns about the next stage', () => {
    const z = planZone(shapes[0]!, { shrink: 'stages', stages: 4, finalPct: 20, startPct: 25 }, 0, 1_200_000, { s: 3 });
    let prev = Math.sqrt(area(zoneAt(z, 0).now));
    for (let t = 0; t <= 1_200_000; t += 1000) {
      const a = Math.sqrt(area(zoneAt(z, t).now));
      expect(prev - a).toBeLessThan(14); expect(a).toBeLessThanOrEqual(prev + 1e-3); prev = a;
    }
    expect(zoneAt(z, 0)).toMatchObject({ moving: false, startAt: 300_000 });
  });
  it('moves smoothly, never right before a shrink', () => {
    const z = planZone(shapes[0]!, { shrink: 'stages', stages: 4, finalPct: 20, startPct: 25 }, 0, 1_200_000, { s: 3 });
    expect(shiftZone(z, 250_000, dest(BASE, 90, 900), 400)).toBeNull();
    const m = shiftZone(z, 100_000, dest(BASE, 90, 900), 400)!;
    expect(dist(center(zoneAt(m, 100_100).now), BASE)).toBeLessThan(2);
    expect(dist(center(zoneAt(m, 130_000).now), BASE)).toBeCloseTo(133.3, 0);
  });
});

describe('gps: the bugs people report in other apps', () => {
  const run = (path: (t: number) => { x: number; y: number }, o: { secs: number; sigma: number; still?: boolean; jump?: number; seed: number }) => {
    const r = { s: o.seed }; let s: GpsState | null = null; let raw = 0, fil = 0, worst = 0, n = 0;
    for (let i = 0; i < o.secs; i++) {
      const p = path(i), bad = o.jump && rand(r) < o.jump;
      const e = { x: p.x + gauss(r) * o.sigma + (bad ? 150 + rand(r) * 300 : 0), y: p.y + gauss(r) * o.sigma };
      const [lng, lat] = toLL(BASE, e);
      s = gpsUpdate(s, { lat, lng, acc: o.sigma * 1.515, t: 1e6 + i * 1000, still: o.still }).s;
      if (i < 20) continue;
      const f = gpsAt(s), q = toXY(BASE, [f.lng, f.lat]), d = Math.hypot(q.x - p.x, q.y - p.y);
      raw += Math.hypot(e.x - p.x, e.y - p.y) ** 2; fil += d * d; worst = Math.max(worst, d); n++;
    }
    return { raw: Math.sqrt(raw / n), fil: Math.sqrt(fil / n), worst };
  };
  it('«me he movido 100 m sentado en la cama»: at rest it does not wander', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = run(() => ({ x: 0, y: 0 }), { secs: 600, sigma: 12, still: true, jump: 0.08, seed });
      expect(r.worst).toBeLessThan(13); expect(r.fil).toBeLessThan(6);
    }
  });
  it('walks and runs better than the raw signal, ignoring wild jumps', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const walk = run((t) => ({ x: 1.5 * t, y: 40 * Math.sin(t / 40) }), { secs: 400, sigma: 7, jump: 0.05, seed });
      expect(walk.fil).toBeLessThan(walk.raw * 0.5); expect(walk.worst).toBeLessThan(30);
      const sprint = run((t) => ({ x: 6 * (t % 60 < 30 ? t % 60 : 60 - (t % 60)), y: t }), { secs: 400, sigma: 5, seed });
      expect(sprint.fil).toBeLessThan(9);
    }
  });
  it('follows a smooth ride even if the phone says it is at rest', () => {
    let s: GpsState | null = null, worst = 0; const r = { s: 7 };
    for (let i = 0; i < 180; i++) { const v = i < 30 ? 0 : 6, p = dest(BASE, 90, Math.max(0, i - 30) * 6), e = dest(p, rand(r) * 360, 4 * rand(r)); s = gpsUpdate(s, { lat: e[1], lng: e[0], acc: 6, t: 1e6 + i * 1000, still: true, spd: v, hdg: 90 }).s; if (i > 34) worst = Math.max(worst, dist([gpsAt(s).lng, gpsAt(s).lat], p)); }
    expect(worst).toBeLessThan(12);
  });
  it('accepts a real relocation (tunnel, bus) once several fixes agree', () => {
    let s: GpsState | null = null; const far = dest(BASE, 45, 700);
    for (let i = 0; i < 20; i++) s = gpsUpdate(s, { lat: BASE[1], lng: BASE[0], acc: 6, t: i * 1000 }).s;
    let moved = -1;
    for (let i = 20; i < 40; i++) { const g = gpsUpdate(s, { lat: far[1], lng: far[0], acc: 6, t: i * 1000 }); s = g.s; if (g.relocated) { moved = i - 20; break; } }
    expect(moved).toBeGreaterThanOrEqual(2); expect(moved).toBeLessThan(6);
    expect(dist([gpsAt(s!).lng, gpsAt(s!).lat], far)).toBeLessThan(5);
  });
  it('ignores late and duplicate packets, and never yields NaN', () => {
    const f = (t: number): RawFix => ({ lat: BASE[1], lng: BASE[0], acc: 5, t });
    const a = gpsUpdate(null, f(5000)).s;
    expect(gpsUpdate(a, f(5000)).accepted).toBe(false);
    expect(gpsUpdate(a, f(1000)).s).toBe(a);
    const b = gpsUpdate(a, { ...f(500_000), acc: 3000 });
    expect(b.relocated).toBe(true); expect(Number.isFinite(gpsAt(b.s).lat)).toBe(true);
  });
  it('labels stale signals and discounts uncertainty', () => {
    expect(quality({ acc: 5, t: 0 }, 60_000)).toBe('lost'); expect(quality({ acc: 5, t: 0 }, 1000)).toBe('good'); expect(quality(null, 0)).toBe('lost');
    expect(sureGap(20, 10, 10)).toBeCloseTo(11.5, 1); expect(sureGap(20, 500, 500)).toBe(2);
  });
});

describe('altitude', () => {
  const press = (h: number) => 1013.25 * (1 - h / 44330.77) ** (1 / 0.190263);
  it('tells floors apart after the group calibrates, even when the weather changes', () => {
    const r = { s: 9 }; let a = newAlt(), b = newAlt();
    const feed = (ha: number, hb: number, weather: number, t: number) => {
      a = altUpdate(a, { alt: ha + gauss(r) * 12, altAcc: 12, baro: press(ha) + weather, t });
      b = altUpdate(b, { alt: hb + 50 + gauss(r) * 12, altAcc: 12, baro: press(hb) + weather + 0.9, t }); // different sensor and datum
    };
    for (let i = 0; i < 30; i++) feed(650, 650, 0, i * 1000);
    a = altCalibrate(a, 650); b = altCalibrate(b, 650);
    for (let i = 30; i < 60; i++) feed(650, 650.8, 0.5, i * 1000);
    expect(sameLevel(a, b)).toBe('same');
    for (let i = 60; i < 90; i++) feed(650, 656.4, 1.5, i * 1000);
    expect(sameLevel(a, b)).toBe('other');
    expect(floorOf(b, a.alt)).toBe(2);
  });
  it('never blocks a tag on a guess', () => {
    const a = altUpdate(newAlt(), { alt: 650, altAcc: 15, t: 0 }), b = altUpdate(newAlt(), { alt: 700, altAcc: 15, t: 0 });
    expect(sameLevel(a, b)).toBe('unknown'); expect(floorOf(a, 600)).toBeNull(); expect(sameLevel(newAlt(), a)).toBe('unknown');
    expect(baroHeight(1013.25)).toBeCloseTo(0, 5);
  });
});
