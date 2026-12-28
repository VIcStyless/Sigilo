/** Flat-earth geometry around a match area. Good to centimetres over a few kilometres. */

/** Longitude, latitude in degrees (GeoJSON order). */
export type LngLat = [number, number];
export interface XY { x: number; y: number }
export type Shape =
  | { kind: 'circle'; c: LngLat; r: number }
  | { kind: 'poly'; pts: LngLat[] };

const R = 6371008.8;
const D = Math.PI / 180;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Metres east/north of `o`. */
export function toXY(o: LngLat, p: LngLat): XY {
  return { x: (p[0] - o[0]) * D * R * Math.cos(o[1] * D), y: (p[1] - o[1]) * D * R };
}
export function toLL(o: LngLat, v: XY): LngLat {
  return [o[0] + v.x / (D * R * Math.cos(o[1] * D)), o[1] + v.y / (D * R)];
}
/** Great-circle distance in metres. */
export function dist(a: LngLat, b: LngLat): number {
  const la = a[1] * D, lb = b[1] * D;
  const h = Math.sin((lb - la) / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(((b[0] - a[0]) * D) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Compass bearing from a to b, 0-360, 0 = north. */
export function bearing(a: LngLat, b: LngLat): number {
  const v = toXY(a, b);
  return (Math.atan2(v.x, v.y) / D + 360) % 360;
}
export function dest(p: LngLat, deg: number, m: number): LngLat {
  return toLL(p, { x: Math.sin(deg * D) * m, y: Math.cos(deg * D) * m });
}
export const isLngLat = (p: unknown): p is LngLat =>
  Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;

/* ---------- deterministic randomness: the state lives inside the match ---------- */
export interface Rng { s: number }
export function rand(r: Rng): number {
  r.s = (r.s + 0x6d2b79f5) | 0;
  let t = Math.imul(r.s ^ (r.s >>> 15), 1 | r.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randInt = (r: Rng, lo: number, hi: number): number => lo + Math.floor(rand(r) * (hi - lo + 1));
export const pick = <T>(r: Rng, a: readonly T[]): T | undefined => a[Math.floor(rand(r) * a.length)];
export function shuffle<T>(r: Rng, a: readonly T[]): T[] {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(rand(r) * (i + 1));
    [o[i], o[j]] = [o[j]!, o[i]!];
  }
  return o;
}

/* ---------- shapes ---------- */
function inPoly(q: XY, v: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const a = v[i]!, b = v[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function segDist(q: XY, a: XY, b: XY): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? clamp(((q.x - a.x) * dx + (q.y - a.y) * dy) / l, 0, 1) : 0;
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
}
/** Signed distance in metres from the border: negative inside, positive outside. */
export function edge(s: Shape, p: LngLat): number {
  if (s.kind === 'circle') return dist(s.c, p) - s.r;
  const v = s.pts.map((k) => toXY(p, k)), o = { x: 0, y: 0 };
  let d = Infinity;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) d = Math.min(d, segDist(o, v[j]!, v[i]!));
  return inPoly(o, v) ? -d : d;
}
export const inside = (s: Shape, p: LngLat): boolean => edge(s, p) <= 0;

export function area(s: Shape): number {
  if (s.kind === 'circle') return Math.PI * s.r * s.r;
  const v = s.pts.map((k) => toXY(s.pts[0]!, k));
  let a = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) a += v[j]!.x * v[i]!.y - v[i]!.x * v[j]!.y;
  return Math.abs(a / 2);
}
export function center(s: Shape): LngLat {
  if (s.kind === 'circle') return s.c;
  const o = s.pts[0]!, v = s.pts.map((k) => toXY(o, k));
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const c = v[j]!.x * v[i]!.y - v[i]!.x * v[j]!.y;
    a += c; x += (v[j]!.x + v[i]!.x) * c; y += (v[j]!.y + v[i]!.y) * c;
  }
  if (Math.abs(a) < 1e-6) return o;
  return toLL(o, { x: x / (3 * a), y: y / (3 * a) });
}
export function bounds(s: Shape): [LngLat, LngLat] {
  const pts = s.kind === 'circle' ? [0, 90, 180, 270].map((d) => dest(s.c, d, s.r)) : s.pts;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}
/** Radius of a circle with the same surface. */
export const radiusOf = (s: Shape): number => Math.sqrt(area(s) / Math.PI);

export function scaleShape(s: Shape, k: number, about: LngLat): Shape {
  const f = (p: LngLat): LngLat => { const v = toXY(about, p); return toLL(about, { x: v.x * k, y: v.y * k }); };
  return s.kind === 'circle' ? { kind: 'circle', c: f(s.c), r: s.r * k } : { kind: 'poly', pts: s.pts.map(f) };
}
export function moveShape(s: Shape, dx: number, dy: number): Shape {
  const f = (p: LngLat): LngLat => toLL(p, { x: dx, y: dy });
  return s.kind === 'circle' ? { kind: 'circle', c: f(s.c), r: s.r } : { kind: 'poly', pts: s.pts.map(f) };
}
export function mixShape(a: Shape, b: Shape, t: number): Shape {
  const m = (p: LngLat, q: LngLat): LngLat => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
  if (a.kind === 'circle' && b.kind === 'circle') return { kind: 'circle', c: m(a.c, b.c), r: lerp(a.r, b.r, t) };
  if (a.kind === 'poly' && b.kind === 'poly' && a.pts.length === b.pts.length) return { kind: 'poly', pts: a.pts.map((p, i) => m(p, b.pts[i]!)) };
  return t < 0.5 ? a : b;
}
export function randomIn(s: Shape, r: Rng, margin = 0): LngLat {
  const [a, b] = bounds(s);
  for (let i = 0; i < 80; i++) {
    const p: LngLat = [lerp(a[0], b[0], rand(r)), lerp(a[1], b[1], rand(r))];
    if (edge(s, p) <= -margin) return p;
  }
  const c = center(s);
  return inside(s, c) ? c : s.kind === 'poly' ? s.pts[0]! : c;
}
function crosses(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
export const MIN_AREA = 1000;
export const MAX_RADIUS = 50_000;
/** Accepts only usable play areas; returns null for anything malformed, tiny, huge or self-crossing. */
export function cleanShape(v: unknown): Shape | null {
  const s = v as Partial<{ kind: string; c: unknown; r: unknown; pts: unknown }> | null;
  if (!s || typeof s !== 'object') return null;
  if (s.kind === 'circle' && isLngLat(s.c) && typeof s.r === 'number' && Number.isFinite(s.r)) {
    return { kind: 'circle', c: [s.c[0], s.c[1]], r: clamp(s.r, 20, MAX_RADIUS) };
  }
  if (s.kind !== 'poly' || !Array.isArray(s.pts) || s.pts.length < 3 || s.pts.length > 60 || !s.pts.every(isLngLat)) return null;
  const out: Shape = { kind: 'poly', pts: (s.pts as LngLat[]).map((p) => [p[0], p[1]]) };
  const v2 = out.pts.map((p) => toXY(out.pts[0]!, p)), n = v2.length;
  if (area(out) < MIN_AREA || radiusOf(out) > MAX_RADIUS) return null;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (crosses(v2[i]!, v2[(i + 1) % n]!, v2[j]!, v2[(j + 1) % n]!)) return null;
  }
  return out;
}
