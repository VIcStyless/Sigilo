import type { Scan } from './format.ts';
import { blur, clamp, ease, grow as spread, links, middle, normals, type Rgb } from './mesh.ts';

/**
 * Builds a 3D head from a handful of pictures of the same face, taken while it turns.
 *
 * Each picture comes with 478 landmarks and the pose of the head. Seen from several sides, the
 * landmarks give the shape: every picture is sure about left-right and up-down, and only guesses the
 * depth, so another angle fills in what the first one guessed. The skull is grown behind the face
 * until it matches the outline of the hair, and every point takes its colour from the picture that
 * saw it best. All of it runs on the phone, and nothing but the finished model leaves it.
 */
export interface Shot {
  /** Picture size the landmarks refer to. */ w: number; h: number;
  /** x, y from 0 to 1 and depth, for every landmark. */ pts: Float32Array;
  /** Pose of the head, 4x4 by columns, in centimetres. */ m: ArrayLike<number>;
  img: Uint8ClampedArray; iw: number; ih: number;
  /** How sure we are that each pixel is the person. */ mask: Float32Array | null; mw: number; mh: number;
}
export interface Edge { start: number; end: number }
export interface Topo { tri: Uint32Array; ring: number[] }

const N = 478, FOV = 63, RAD = Math.PI / 180, CX = 0, CY = 2.2, CZ = -3.6, BASE = -11.4, BACK = 4, UNIT = 0.025;
/** Height of eyes and chin in a finished head, so that glasses and hats know where to sit. */
export const EYES = (2.7 - BASE) * UNIT, CHIN = (-9.4 - BASE) * UNIT;

/* ---------- topology ---------- */
/** The open borders of a mesh, each one as an ordered loop. */
export function borders(tri: ArrayLike<number>): number[][] {
  const B = 2 ** 21, seen = new Set<number>(), next = new Map<number, number>(); for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) seen.add(tri[i + k]! * B + tri[i + ((k + 1) % 3)]!);
  for (const e of seen) { const a = Math.floor(e / B), b = e % B; if (!seen.has(b * B + a)) next.set(a, b); }
  const out: number[][] = []; while (next.size) { const l: number[] = []; let at: number | undefined = next.keys().next().value; while (at != null && next.has(at)) { l.push(at); const n: number = next.get(at)!; next.delete(at); at = n; } out.push(l); } return out.sort((a, b) => b.length - a.length);
}
/** Triangles from the list of edges, all facing forwards and with eyes and mouth closed. */
export function topology(edges: readonly Edge[]): Topo {
  const t: number[][] = []; for (let i = 0; i + 2 < edges.length; i += 3) { const s = [...new Set([edges[i]!, edges[i + 1]!, edges[i + 2]!].flatMap((e) => [e.start, e.end]))]; if (s.length === 3) t.push(s); }
  // Neighbours must run along their common edge in opposite directions.
  const by = new Map<string, number[]>(), key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`); t.forEach((f, i) => { for (let k = 0; k < 3; k++) { const e = key(f[k]!, f[(k + 1) % 3]!); by.set(e, [...(by.get(e) ?? []), i]); } });
  const done = new Set([0]), q = [0]; while (q.length) { const f = t[q.pop()!]!; for (let k = 0; k < 3; k++) { const a = f[k]!, b = f[(k + 1) % 3]!; for (const j of by.get(key(a, b))!) { if (done.has(j)) continue; const g = t[j]!; if (g[(g.indexOf(a) + 1) % 3] === b) g.reverse(); done.add(j); q.push(j); } } }
  let tri = t.flat(), loops = borders(tri); const ring = loops[0]!, L = ring.length;
  // Seen from the front, the border has to go from the forehead (10) to the left of the picture (234) before the right (454).
  if ((ring.indexOf(454) - ring.indexOf(10) + L) % L < L / 2) { tri = t.flatMap((f) => [f[0]!, f[2]!, f[1]!]); loops = borders(tri); }
  // Eyes and mouth are closed with strips that go from one corner to the other.
  for (const l of loops.slice(1)) { const c = Math.max(0, l.findIndex((i) => i === 33 || i === 362 || i === 78)), p = [...l.slice(c), ...l.slice(0, c)].reverse(); p.unshift(p.pop()!); for (let lo = 0, hi = p.length - 1; lo + 1 < hi;) { tri.push(p[lo]!, p[lo + 1]!, p[hi]!); lo++; if (lo + 1 < hi) { tri.push(p[lo]!, p[hi - 1]!, p[hi]!); hi--; } } }
  return { tri: Uint32Array.from(tri), ring: loops[0]! };
}

/* ---------- algebra ---------- */
type M3 = number[];
const mul = (m: M3, x: number, y: number, z: number): [number, number, number] => [m[0]! * x + m[1]! * y + m[2]! * z, m[3]! * x + m[4]! * y + m[5]! * z, m[6]! * x + m[7]! * y + m[8]! * z];
const rotOf = (m: ArrayLike<number>): M3 => { const l = (k: number): number => Math.hypot(m[k]!, m[k + 1]!, m[k + 2]!) || 1, a = l(0), b = l(4), c = l(8); return [m[0]! / a, m[4]! / b, m[8]! / c, m[1]! / a, m[5]! / b, m[9]! / c, m[2]! / a, m[6]! / b, m[10]! / c]; };
function solve3(a: number[], b: number[]): [number, number, number] {
  const [p, q, r, , s, t, , , u] = a as [number, number, number, number, number, number, number, number, number], A = s * u - t * t, B = r * t - q * u, C = q * t - r * s, d = p * A + q * B + r * C || 1e-9, D = p * u - r * r, E = q * r - p * t, F = p * s - q * q;
  return [(A * b[0]! + B * b[1]! + C * b[2]!) / d, (B * b[0]! + D * b[1]! + E * b[2]!) / d, (C * b[0]! + E * b[1]! + F * b[2]!) / d];
}
/** Best rotation and size that take `q` onto `p` (Horn's quaternion method). Both are centred. */
export function align(q: Float64Array, p: Float64Array, w: Float64Array): { r: M3; s: number } {
  const S = new Array<number>(9).fill(0); let qq = 0; for (let i = 0; i < w.length; i++) { const k = w[i]!; for (let a = 0; a < 3; a++) { qq += k * q[i * 3 + a]! ** 2; for (let b = 0; b < 3; b++) S[a * 3 + b]! += k * q[i * 3 + a]! * p[i * 3 + b]!; } }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S as [number, number, number, number, number, number, number, number, number], M = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]];
  let v = [1, 0.01, 0.01, 0.01]; const lift = Math.sqrt(M.flat().reduce((a, x) => a + x * x, 0)); for (let n = 0; n < 160; n++) { const u = M.map((row, i) => row.reduce((a, x, j) => a + x * v[j]!, 0) + lift * v[i]!), l = Math.hypot(...u); v = u.map((x) => x / l); }
  const [a, b, c, d] = v as [number, number, number, number], r = [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c), 2 * (b * c + a * d), a * a - b * b + c * c - d * d, 2 * (c * d - a * b), 2 * (b * d - a * c), 2 * (c * d + a * b), a * a - b * b - c * c + d * d];
  let pr = 0; for (let i = 0; i < w.length; i++) { const o = mul(r, q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!); pr += w[i]! * (o[0] * p[i * 3]! + o[1] * p[i * 3 + 1]! + o[2] * p[i * 3 + 2]!); } return { r, s: pr / (qq || 1) };
}

/* ---------- shape ---------- */
/** The view of one picture: from head to camera, and from camera to pixels. */
interface Pose { r: M3; s: number; c: [number, number, number]; f: number; tz: number; w: number; h: number }
/** Landmarks of one picture in centimetres, with the camera's perspective undone. */
function lift(s: Shot): { p: Float64Array; f: number; tz: number } {
  const f = s.h / 2 / Math.tan((FOV / 2) * RAD), tz = Math.max(12, Math.abs(s.m[14]!)), k = tz / f, p = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) { const z = -s.pts[i * 3 + 2]! * s.w * k, d = tz - z; p[i * 3] = ((s.pts[i * 3]! - 0.5) * s.w * d) / f; p[i * 3 + 1] = (-(s.pts[i * 3 + 1]! - 0.5) * s.h * d) / f; p[i * 3 + 2] = z; } return { p, f, tz };
}
/** Joins what every picture knows into one face, looking straight ahead. */
export function shape(shots: readonly Shot[], topo: Topo): { q: Float64Array; poses: Pose[] } {
  const L = shots.map(lift), w = new Float64Array(N).fill(1), mean = (p: Float64Array): [number, number, number] => { const c: [number, number, number] = [0, 0, 0]; for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) c[k]! += p[i * 3 + k]! / N; return c; }, cs = L.map((l) => mean(l.p)); L.forEach((l, i) => { for (let j = 0; j < N * 3; j++) l.p[j]! -= cs[i]![j % 3]!; });
  let rs = shots.map((s) => ({ r: rotOf(s.m), s: 1 })); const q = new Float64Array(N * 3), put = (first: boolean): void => {
    const nn = first ? null : normals(q, topo.tri); for (let i = 0; i < N; i++) { const A = new Array<number>(9).fill(0), b = [0, 0, 0]; L.forEach((l, k) => { const { r, s } = rs[k]!, see = nn ? 0.12 + Math.max(0, mul(r, nn[i * 3]!, nn[i * 3 + 1]!, nn[i * 3 + 2]!)[2]) ** 2 : 1; for (let a = 0; a < 3; a++) { const g = see * (a === 2 ? 0.12 : 1), v = l.p[i * 3 + a]! / s; for (let m = 0; m < 3; m++) { b[m]! += g * r[a * 3 + m]! * v; for (let n = 0; n < 3; n++) A[m * 3 + n]! += g * r[a * 3 + m]! * r[a * 3 + n]!; } } }); const o = solve3(A, b); q[i * 3] = o[0]; q[i * 3 + 1] = o[1]; q[i * 3 + 2] = o[2]; }
    const c = mean(q); for (let j = 0; j < N * 3; j++) q[j]! -= c[j % 3]!;
  };
  put(true); for (let n = 0; n < 4; n++) { rs = L.map((l) => align(q, l.p, w)); const g = rs.reduce((a, x) => a + x.s, 0) / rs.length; rs = rs.map((x) => ({ r: x.r, s: x.s / g })); put(false); }
  // Straighten it: eyes level, the face looking forwards and the same size as MediaPipe's reference head.
  const at = (i: number): [number, number, number] => [q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!], sub = (a: number[], b: number[]): number[] => a.map((v, i) => v - b[i]!), nor = (a: number[]): number[] => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const X = nor(sub(at(454), at(234))), Y0 = nor(sub(at(10), at(152))), Z = nor(cross(X, Y0)), Y = cross(Z, X), tilt = -0.02, c1 = Math.cos(tilt), s1 = Math.sin(tilt), R: M3 = [...X, ...Y.map((v, i) => v * c1 - Z[i]! * s1), ...Y.map((v, i) => v * s1 + Z[i]! * c1)];
  for (let i = 0; i < N; i++) { const o = mul(R, ...at(i)); q[i * 3] = o[0]; q[i * 3 + 1] = o[1]; q[i * 3 + 2] = o[2]; }
  const size = 15.33 / Math.max(6, Math.hypot(...sub(at(454), at(234)))), off = [(at(454)[0] + at(234)[0]) / 2, (at(33)[1] + at(263)[1]) / 2 - 2.7 / size, at(1)[2] - 7.4 / size]; for (let j = 0; j < N * 3; j++) q[j] = (q[j]! - off[j % 3]!) * size;
  const poses = L.map((l, k): Pose => { const p = new Float64Array(N * 3), cq = mean(q), qq = new Float64Array(N * 3); for (let j = 0; j < N * 3; j++) { p[j] = l.p[j]!; qq[j] = q[j]! - cq[j % 3]!; } const { r, s } = align(qq, p, w), o = mul(r, ...cq); return { r, s, c: [cs[k]![0] - o[0] * s, cs[k]![1] - o[1] * s, cs[k]![2] - o[2] * s], f: l.f, tz: l.tz, w: shots[k]!.w, h: shots[k]!.h }; });
  return { q, poses };
}
/** Where a point of the head falls in a picture, from 0 to 1. */
const project = (P: Pose, x: number, y: number, z: number): [number, number] => { const o = mul(P.r, x, y, z), X = o[0] * P.s + P.c[0], Y = o[1] * P.s + P.c[1], d = P.tz - (o[2] * P.s + P.c[2]); return [((X * P.f) / d) / P.w + 0.5, 0.5 - ((Y * P.f) / d) / P.h]; };

/* ---------- surface ---------- */
/** Loop subdivision of any number of values per vertex: rounder at every step, and still linear. */
export function subdivide(val: Float32Array, stride: number, tri: Uint32Array): { val: Float32Array; tri: Uint32Array } {
  const n = val.length / stride, edge = new Map<number, number>(), ends: number[] = [], opp: number[][] = [], key = (a: number, b: number): number => (a < b ? a * 2 ** 21 + b : b * 2 ** 21 + a), id = (a: number, b: number, o: number): number => { const k = key(a, b); let e = edge.get(k); if (e == null) { e = opp.length; edge.set(k, e); ends.push(a, b); opp.push([]); } opp[e]!.push(o); return e; };
  const out = new Uint32Array(tri.length * 4); for (let i = 0; i < tri.length; i += 3) { const a = tri[i]!, b = tri[i + 1]!, c = tri[i + 2]!, x = n + id(a, b, c), y = n + id(b, c, a), z = n + id(c, a, b); out.set([a, x, z, x, b, y, z, y, c, x, y, z], i * 4); }
  const v = new Float32Array((n + opp.length) * stride), sum = new Float32Array(n * stride), deg = new Uint16Array(n), rim = new Float32Array(n * stride), rims = new Uint8Array(n);
  for (let e = 0; e < opp.length; e++) { const a = ends[e * 2]!, b = ends[e * 2 + 1]!, o = opp[e]!; deg[a]!++; deg[b]!++; if (o.length < 2) { rims[a]!++; rims[b]!++; } for (let k = 0; k < stride; k++) { const p = val[a * stride + k]!, q = val[b * stride + k]!; sum[a * stride + k]! += q; sum[b * stride + k]! += p; if (o.length < 2) { rim[a * stride + k]! += q; rim[b * stride + k]! += p; } v[(n + e) * stride + k] = o.length === 2 ? 0.375 * (p + q) + 0.125 * (val[o[0]! * stride + k]! + val[o[1]! * stride + k]!) : 0.5 * (p + q); } }
  for (let i = 0; i < n; i++) { const d = deg[i]!, border = rims[i]! === 2, b = d === 3 ? 0.1875 : 0.375 / Math.max(1, d); for (let k = 0; k < stride; k++) { const p = val[i * stride + k]!; v[i * stride + k] = border ? 0.75 * p + 0.125 * rim[i * stride + k]! : rims[i]! ? p : (1 - b * d) * p + b * sum[i * stride + k]!; } } return { val: v, tri: out };
}

/* ---------- pictures ---------- */
const inside = (s: Shot, u: number, v: number): number => { if (u < 0 || v < 0 || u > 1 || v > 1) return 1; return s.mask ? s.mask[Math.min(s.mh - 1, Math.floor(v * s.mh)) * s.mw + Math.min(s.mw - 1, Math.floor(u * s.mw))]! : 1; };
/** The mask, shrunk a little: next to the outline the colours belong to whatever is behind. */
function shrink(s: Shot): Float32Array | null {
  if (!s.mask) return null; const { mw: w, mh: h } = s, k = Math.max(1, Math.round(w * 0.022)), a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 1; for (let d = Math.max(0, x - k); d <= Math.min(w - 1, x + k); d++) m = Math.min(m, s.mask[y * w + d]!); a[y * w + x] = m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 1; for (let d = Math.max(0, y - k); d <= Math.min(h - 1, y + k); d++) m = Math.min(m, a[d * w + x]!); b[y * w + x] = m; } return b;
}
function pixel(s: Shot, u: number, v: number, o: Float32Array): void {
  const x = clamp(u * s.iw - 0.5, 0, s.iw - 1.001), y = clamp(v * s.ih - 0.5, 0, s.ih - 1.001), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = (y0 * s.iw + x0) * 4, j = i + s.iw * 4; for (let k = 0; k < 3; k++) o[k] = (s.img[i + k]! * (1 - fx) + s.img[i + 4 + k]! * fx) * (1 - fy) + (s.img[j + k]! * (1 - fx) + s.img[j + 4 + k]! * fx) * fy;
}

/* ---------- the head ---------- */
export interface Head { scan: Scan; /** Average skin, to dress the body in the same tone. */ skin: Rgb }
export function buildHead(shots: readonly Shot[], topo: Topo, levels = 3): Head {
  if (!shots.length) throw new Error('no pictures'); const S = shots.length, W = 3 + S * 2, { q, poses } = shape(shots, topo); let val = new Float32Array(N * W), tri = topo.tri;
  for (let i = 0; i < N; i++) { val.set([q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!], i * W); shots.forEach((s, k) => { val[i * W + 3 + k * 2] = s.pts[i * 3]!; val[i * W + 4 + k * 2] = s.pts[i * 3 + 1]!; }); }
  for (let l = 0; l < levels; l++) { const o = subdivide(val, W, tri); val = o.val as Float32Array<ArrayBuffer>; tri = o.tri as Uint32Array<ArrayBuffer>; }
  // The irises (468 to 477) belong to no triangle. They stay as loose points and are dropped at the end.
  const nf = val.length / W, ring = borders(tri)[0]!, R = ring.length, K = 26, wide = ring.reduce((a, i) => Math.max(a, Math.abs(val[i * W]!)), 6), top = ring.reduce((a, i) => Math.max(a, val[i * W + 1]!), 0), low = ring.reduce((a, i) => Math.min(a, val[i * W + 1]!), 0);
  const start = ring.map((i) => { const x = val[i * W]! - CX, y = val[i * W + 1]! - CY, z = val[i * W + 2]! - CZ, r = Math.hypot(x, y, z); return { a: Math.atan2(y, x), f: Math.acos(clamp(z / r, -1, 1)), r }; });
  const up = Math.max(top - CY + 4.4, 10.6), down = CY - low + 0.4, base = (x: number, y: number, z: number): number => (1 / Math.sqrt((x / (wide * 1.05)) ** 2 + (y / (y > 0 ? up : down)) ** 2 + (z / 10.6) ** 2)) * (1 - 0.34 * ease(0, 1, -y * 1.35) * ease(0, 0.8, -z));
  const dir = (j: number, k: number): [number, number, number] => { const s = start[j]!, f = s.f + (Math.PI - s.f) * (k / K); return [Math.sin(f) * Math.cos(s.a), Math.sin(f) * Math.sin(s.a), Math.cos(f)]; };
  // Grow each direction until it leaves the outline of the person in some picture: that is the hair. Only
  // pictures that see a direction from the side can measure it. The rest is guessed from its neighbours.
  const rows = K + 1, bas = new Float32Array(R * rows), sure = new Float32Array(R * rows), eye = poses.map((P) => [P.r[6]!, P.r[7]!, P.r[8]!]); let grow = new Float32Array(R * rows).fill(1.04);
  for (let k = 0; k <= K; k++) for (let j = 0; j < R; j++) { const d = dir(j, k), at = k * R + j, b = (bas[at] = base(...d)), side = Math.max(...eye.map((e) => (1 - (e[0]! * d[0] + e[1]! * d[1] + e[2]! * d[2]) ** 2) * (d[2] < -0.12 && Math.abs(e[1]!) > 0.12 ? 0.93 : 1))), c = d[1] > -0.3 ? ease(0.9, 0.995, side) : 0; if (!c) continue; let r = b * 1.5; for (; r > b * 0.86; r -= 0.2) { const x = CX + d[0] * r, y = CY + d[1] * r, z = CZ + d[2] * r; if (shots.every((s, n) => inside(s, ...project(poses[n]!, x, y, z)) > 0.5)) break; } grow[at] = r / b; sure[at] = c; }
  let mine = 0, all = 1e-6; for (let i = 0; i < R * rows; i++) { mine += grow[i]! * sure[i]!; all += sure[i]!; } const usual = all > 1 ? clamp(mine / all, 0.95, 1.4) : 1.04, seen0 = grow.slice(); for (let n = 0; n < 90; n++) { const o = grow.slice(); let tip = 0; for (let j = 0; j < R; j++) tip += grow[(K - 1) * R + j]! / R; for (let k = 0; k <= K; k++) for (let j = 0; j < R; j++) { const c = k * R + j, near = (grow[k * R + ((j + 1) % R)]! + grow[k * R + ((j + R - 1) % R)]! + grow[Math.max(0, k - 1) * R + j]! + (k < K ? grow[(k + 1) * R + j]! : tip)) / 4, soft = near * 0.97 + 0.03 * usual; o[c] = k === K ? tip : soft + (seen0[c]! - soft) * sure[c]! * 0.6; } grow = o; }
  const rad = grow.map((g, i) => g * bas[i]!);
  const pole = (() => { let a = 0; for (let j = 0; j < R; j++) a += rad[K * R + j]! / R; return a; })(), NR = 10, NS = 36, total = nf + (K - 1) * R + 1 + NR * NS, out = new Float32Array(total * W), faces: number[] = [...tri]; out.set(val);
  // Pictures and model never match to the pixel. What is off at the border of the face fades out over the skull.
  const drift = ring.map((i) => poses.map((P, n) => { const [u, v] = project(P, val[i * W]!, val[i * W + 1]!, val[i * W + 2]!); return [val[i * W + 3 + n * 2]! - u, val[i * W + 4 + n * 2]! - v] as const; }));
  const add = (at: number, x: number, y: number, z: number, j: number, fade: number): void => { out.set([x, y, z], at * W); poses.forEach((P, n) => { const [u, v] = project(P, x, y, z), e = j < 0 ? [0, 0] : drift[j]![n]!; out[at * W + 3 + n * 2] = u + e[0]! * fade; out[at * W + 4 + n * 2] = v + e[1]! * fade; }); };
  for (let k = 1; k < K; k++) for (let j = 0; j < R; j++) { const d = dir(j, k), t = ease(0, 0.42, k / K), r = start[j]!.r * (1 - t) + (rad[k * R + j]! * (1 - ease(0.7, 1, k / K)) + pole * ease(0.7, 1, k / K)) * t; add(nf + (k - 1) * R + j, CX + d[0] * r, CY + d[1] * r, CZ + d[2] * r, j, 1 - ease(0, 0.4, k / K)); }
  const last = nf + (K - 1) * R; add(last, CX, CY, CZ - pole, -1, 0); const id = (k: number, j: number): number => (k === 0 ? ring[j % R]! : k === K ? last : nf + (k - 1) * R + (j % R));
  for (let k = 0; k < K; k++) for (let j = 0; j < R; j++) { const a = id(k, j), b = id(k, j + 1), c = id(k + 1, j), d = id(k + 1, j + 1); faces.push(b, a, c); if (k + 1 < K) faces.push(b, c, d); }
  for (let k = 0; k < NR; k++) for (let j = 0; j < NS; j++) { const a = (j / NS) * Math.PI * 2, t = k / (NR - 1), r = 4.5 + (t < 0.25 ? 0.5 - t * 2 : 0), at = last + 1 + k * NS + j; add(at, Math.sin(a) * r, -3.4 - t * 11, -4.4 + Math.cos(a) * r, -1, 0); if (k + 1 < NR) { const n = last + 1 + k * NS + ((j + 1) % NS); faces.push(at, at + NS, n, n, at + NS, n + NS); } }
  const used = new Int32Array(total).fill(-1); let m = 0; for (const i of faces) if (used[i]! < 0) used[i] = m++; const pos = new Float32Array(m * 3), uv = new Float32Array(m * S * 2), idx = Uint32Array.from(faces, (i) => used[i]!), part = new Uint8Array(m); for (let i = 0; i < total; i++) { const to = used[i]!; if (to < 0) continue; pos.set(out.subarray(i * W, i * W + 3), to * 3); uv.set(out.subarray(i * W + 3, i * W + W), to * S * 2); part[to] = i < nf ? 0 : i <= last ? 1 : 2; }
  const { col, skin } = paint(shots, poses, pos, uv, idx, part); for (let i = 0; i < m; i++) { pos[i * 3]! *= UNIT; pos[i * 3 + 1] = (pos[i * 3 + 1]! - BASE) * UNIT; pos[i * 3 + 2] = (pos[i * 3 + 2]! + BACK) * UNIT; } return { scan: { kind: 'head', pos, col, idx }, skin };
}
/** Colour of every point, taken from the pictures that look at it most directly. */
function paint(shots: readonly Shot[], poses: Pose[], pos: Float32Array, uv: Float32Array, idx: Uint32Array, part: Uint8Array): { col: Uint8Array; skin: Rgb } {
  const n = pos.length / 3, S = shots.length, nn = normals(pos, idx), acc = new Float32Array(n * 3), sum = new Float32Array(n), o = new Float32Array(3), gain = shots.map(() => [1, 1, 1]), safe = shots.map((s) => ({ ...s, mask: shrink(s) }));
  const face = (i: number, k: number): number => mul(poses[k]!.r, nn[i * 3]!, nn[i * 3 + 1]!, nn[i * 3 + 2]!)[2];
  // The first picture sets the light, and the others are matched to it where both see the same skin.
  for (let k = 1; k < S; k++) { const a = [0, 0, 0], b = [0, 0, 0]; for (let i = 0; i < n; i += 5) { if (part[i] || face(i, 0) < 0.55 || face(i, k) < 0.55) continue; pixel(shots[0]!, uv[i * S * 2]!, uv[i * S * 2 + 1]!, o); for (let c = 0; c < 3; c++) a[c]! += o[c]!; pixel(shots[k]!, uv[(i * S + k) * 2]!, uv[(i * S + k) * 2 + 1]!, o); for (let c = 0; c < 3; c++) b[c]! += o[c]!; } gain[k] = a.map((v, c) => (b[c]! > 1 ? clamp(v / b[c]!, 0.6, 1.6) : 1)); }
  for (let i = 0; i < n; i++) for (let k = 0; k < S && part[i]! < 2; k++) { const f = face(i, k), u = uv[(i * S + k) * 2]!, v = uv[(i * S + k) * 2 + 1]!; if (f < (part[i] ? 0.3 : 0.12) || u < 0 || v < 0 || u > 1 || v > 1) continue; const m = inside(safe[k]!, u, v); if (part[i] && m < 0.8) continue; const w = f ** 6 * (part[i] ? (m - 0.75) * 4 : (k === 0 ? 2.5 : 1) * (m < 0.5 ? 0.002 : 1)); pixel(shots[k]!, u, v, o); for (let c = 0; c < 3; c++) acc[i * 3 + c]! += Math.min(255, o[c]! * gain[k]![c]!) * w; sum[i]! += w; }
  const col = new Float32Array(n * 3), known = new Uint8Array(n); for (let i = 0; i < n; i++) if (sum[i]! > 1e-3) { known[i] = 1; for (let c = 0; c < 3; c++) col[i * 3 + c] = acc[i * 3 + c]! / sum[i]!; }
  const skin = tone(col, pos, part), hair = middle(col, (i) => part[i] === 1 && known[i] === 1 && pos[i * 3 + 1]! > 6.5) ?? skin, l = links(n, idx);
  // Nobody has seen the back of the head: its colour grows from the nearest hair and settles on the average one.
  for (let i = 0; i < n; i++) if (part[i] === 2) { known[i] = 1; const d = 0.95 - 0.1 * ease(-4, -12, pos[i * 3 + 1]!); for (let c = 0; c < 3; c++) col[i * 3 + c] = skin[c]! * d; }
  const blank = known.map((k) => 1 - k), far = spread(col, known, l); for (let i = 0; i < n; i++) if (blank[i]) { const t = far[i]! < 0 ? 1 : ease(0, 9, far[i]!), d = ease(-1.5, -5, pos[i * 3 + 1]!); for (let c = 0; c < 3; c++) col[i * 3 + c] = col[i * 3 + c]! * (1 - t) + (hair[c]! * (1 - d) + skin[c]! * 0.9 * d) * t; }
  blur(col, 3, l, blank, 12); for (let i = 0; i < n; i++) if (blank[i]) { const g = 1 + (((i * 7919) % 97) / 97 - 0.5) * 0.07; for (let c = 0; c < 3; c++) col[i * 3 + c]! *= g; }
  return { col: Uint8Array.from(col, (v) => clamp(Math.round(v), 0, 255)), skin: skin.map(Math.round) as Rgb };
}
/** Median skin of cheeks and nose. */
const tone = (col: ArrayLike<number>, pos: Float32Array, part: Uint8Array): Rgb => middle(col, (i) => !part[i] && Math.abs(pos[i * 3]!) < 5.5 && pos[i * 3 + 1]! < 0.8 && pos[i * 3 + 1]! > -3.2) ?? [200, 150, 120];
