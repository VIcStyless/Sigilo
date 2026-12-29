import type { Scan } from './format.ts';
import { CHIN, EYES } from './head.ts';
import { blur, clamp, ease, grow, largest, links, middle, normals, surface, type Rgb } from './mesh.ts';

/**
 * Builds a whole person from one slow turn in front of the camera.
 *
 * The outline of the body in each picture carves a block of space until only the person is left. The
 * joints found in the pictures say where every limb is, and with them the body is relaxed out of the
 * pose it was filmed in and given the proportions of the characters in the game, so that it walks,
 * waves and dances like any other. Lengths are measured in heights of the person: 0 is the floor and
 * 1 the top of the head. Everything happens on the phone.
 */
export interface View { /** Picture cut around the person. */ img: Uint8ClampedArray; iw: number; ih: number; /** Outline, from 0 to 255. */ mask: Uint8Array; mw: number; mh: number; /** 33 joints: x and y in pixels of `img`, and how visible. */ pts: Float32Array; /** Turn of the body, in radians. 0 looks at the camera. */ yaw: number }
export interface Turn { views: View[]; /** A scan of the face made before, sharper than the one seen from three metres away. */ head?: Scan | null }

const DIST = 2.3, EYE = 0.72, CELL = 1 / 150, R = 0.46, LOOSE = 1.25;
interface Cam { c: number; s: number; cx: number; foot: number; h: number }
/** Bones of the game's skeleton, by number: see BONES in three/kit.ts. */
export const BONE = { hips: 1, chest: 2, head: 3, armL: 4, foreL: 5, armR: 6, foreR: 7, legL: 8, shinL: 9, legR: 10, shinR: 11 } as const;

/** Where the person stands in each picture. */
function stand(v: View): { cx: number; foot: number; h: number } {
  const k = v.iw / v.mw, wide = Math.max(2, v.mw * 0.012); let top = -1, foot = 0; for (let y = 0; y < v.mh; y++) { let q = 0; for (let x = 0; x < v.mw; x++) if (v.mask[y * v.mw + x]! > 127) q++; if (q >= wide) { if (top < 0) top = y; foot = y + 1; } }
  const x = (i: number): number => v.pts[i * 3]!; return { cx: (x(11) + x(12) + x(23) + x(24)) / 4, foot: foot * k, h: Math.max(20, (foot - top) * k) };
}
/** Refines the turn and finds every joint in space, from where they appear in all the pictures. */
export function rig(views: readonly View[]): { cams: Cam[]; J: Float64Array } {
  const at = views.map(stand), yaw = views.map((v) => v.yaw), J = new Float64Array(33 * 3), U = views.map((v, i) => Float64Array.from({ length: 66 }, (_, k) => { const j = k >> 1; return k % 2 ? (at[i]!.foot - v.pts[j * 3 + 1]!) / at[i]!.h : (v.pts[j * 3]! - at[i]!.cx) / at[i]!.h; })), W = views.map((v) => Float64Array.from({ length: 33 }, (_, j) => clamp(v.pts[j * 3 + 2]!, 0.02, 1) ** 2));
  const pf = (i: number, j: number): number => 1 / (1 - (-J[j * 3]! * Math.sin(yaw[i]!) + J[j * 3 + 2]! * Math.cos(yaw[i]!)) / DIST);
  for (let n = 0; n < 14; n++) {
    for (let j = 0; j < 33; j++) { let a = 0.004, b = 0, d = 0.004, p = 0, q = 0, y = 0, w = 0; for (let i = 0; i < views.length; i++) { const k = W[i]![j]!, c = Math.cos(yaw[i]!), s = Math.sin(yaw[i]!), f = pf(i, j), u = U[i]![j * 2]! / f; a += k * c * c; b += k * c * s; d += k * s * s; p += k * u * c; q += k * u * s; y += k * (EYE + (U[i]![j * 2 + 1]! - EYE) / f); w += k; } const det = a * d - b * b; J[j * 3] = (d * p - b * q) / det; J[j * 3 + 2] = (a * q - b * p) / det; J[j * 3 + 1] = y / w; }
    const X = J[33]! - J[36]! + J[69]! - J[72]!, Z = J[35]! - J[38]! + J[71]! - J[74]!, turn = Math.atan2(Z, X), c = Math.cos(turn), s = Math.sin(turn); for (let j = 0; j < 33; j++) { const x = J[j * 3]!, z = J[j * 3 + 2]!; J[j * 3] = x * c + z * s; J[j * 3 + 2] = z * c - x * s; } for (let i = 0; i < yaw.length; i++) yaw[i]! -= turn;
    if (n < 13) for (let i = 0; i < views.length; i++) { let g = 0, h = 1e-3; const cc = Math.cos(yaw[i]!), ss = Math.sin(yaw[i]!); for (let j = 0; j < 33; j++) { const x = J[j * 3]!, z = J[j * 3 + 2]!, e = U[i]![j * 2]! / pf(i, j) - (x * cc + z * ss), d = z * cc - x * ss, k = W[i]![j]!; g += k * e * d; h += k * d * d; } yaw[i]! += clamp(g / h, -0.25, 0.25); }
  }
  return { J, cams: at.map((a, i) => ({ ...a, c: Math.cos(yaw[i]!), s: Math.sin(yaw[i]!) })) };
}

interface Shape { pos: Float32Array; idx: Uint32Array }
/** What is left of a block after cutting it with every outline. */
function carve(views: readonly View[], cams: readonly Cam[]): Shape {
  const nx = Math.ceil((2 * R) / CELL), ny = Math.ceil(1.06 / CELL), f = new Float32Array(nx * ny * nx).fill(-1), wide = new Float32Array(ny), loose = LOOSE * Math.max(1, views.length / 24);
  views.forEach((v, i) => { const c = cams[i]!, k = v.mw / v.iw; for (let y = 0; y < ny; y++) { const row = Math.floor((c.foot - (y * CELL - 0.02) * c.h) * k); if (row < 0 || row >= v.mh) continue; for (let x = 0; x < v.mw; x++) if (v.mask[row * v.mw + x]! > 100) wide[y] = Math.max(wide[y]!, Math.abs((x / k - c.cx) / c.h)); } });
  for (let y = 1; y < ny - 1; y++) { const m = Math.max(wide[y]!, wide[y - 1]!, wide[y + 1]!); wide[y] = m; }
  for (let z = 1; z < nx - 1; z++) for (let x = 1; x < nx - 1; x++) {
    const X = (x + 0.5) * CELL - R, Z = (z + 0.5) * CELL - R, d = Math.hypot(X, Z); if (d > R) continue; /* Hands are thin and far from the axis: a small mistake in the turn would erase them. */ const slack = loose * (1 + 2.2 * ease(0.13, 0.27, d)), pre = views.map((v, i) => { const c = cams[i]!, p = 1 / (1 - (Z * c.c - X * c.s) / DIST), k = v.mw / v.iw; return { col: Math.round((c.cx + (X * c.c + Z * c.s) * p * c.h) * k), a: (c.foot - EYE * (1 - p) * c.h + 0.02 * p * c.h) * k, b: -CELL * p * c.h * k, m: v.mask, w: v.mw, h: v.mh }; });
    for (let y = 1; y < ny - 1; y++) { if (d > wide[y]! * 1.12 + 0.02) continue; let out = 0; for (const e of pre) { const r = Math.round(e.a + e.b * y); out += e.col < 0 || r < 0 || e.col >= e.w ? 1 : r >= e.h ? 0.5 : 1 - e.m[r * e.w + e.col]! / 255; if (out > slack + 1) break; } f[x + nx * (y + ny * z)] = clamp(slack - out, -1, 1); }
  }
  // Two gentle passes take the steps out of the block.
  const S = [1, nx, nx * ny], o = new Float32Array(f.length); for (let r = 0; r < 2; r++) for (const s of S) { for (let i = s; i < f.length - s; i++) o[i] = f[i]! * 0.5 + (f[i - s]! + f[i + s]!) * 0.25; f.set(o.subarray(s, f.length - s), s); }
  const raw = surface(f, nx, ny, nx); if (raw.idx.length < 3000) throw new Error('no body'); const ok = largest(raw.pos.length / 3, raw.idx), to = new Int32Array(ok.length).fill(-1); let n = 0; for (let i = 0; i < ok.length; i++) if (ok[i]) to[i] = n++;
  const pos = new Float32Array(n * 3); for (let i = 0; i < ok.length; i++) if (ok[i]) { const j = to[i]! * 3; pos[j] = (raw.pos[i * 3]! + 0.5) * CELL - R; pos[j + 1] = raw.pos[i * 3 + 1]! * CELL - 0.02; pos[j + 2] = (raw.pos[i * 3 + 2]! + 0.5) * CELL - R; }
  const idx: number[] = []; for (let i = 0; i < raw.idx.length; i += 3) if (ok[raw.idx[i]!]) idx.push(to[raw.idx[i]!]!, to[raw.idx[i + 1]!]!, to[raw.idx[i + 2]!]!); return { pos, idx: Uint32Array.from(idx) };
}

/** Colour of every point, from the pictures that see it best and with nothing in between. */
function paint(views: readonly View[], cams: readonly Cam[], pos: Float32Array, idx: Uint32Array): Float32Array {
  const n = pos.length / 3, nn = normals(pos, idx), acc = new Float32Array(n * 4), G = 150, gw = 150, gh = 172, near = new Float32Array(gw * gh), P = new Float32Array(n * 3);
  views.forEach((v, i) => {
    const c = cams[i]!; near.fill(-9); for (let k = 0; k < n; k++) { const x = pos[k * 3]!, y = pos[k * 3 + 1]!, z = pos[k * 3 + 2]!, d = z * c.c - x * c.s, p = 1 / (1 - d / DIST), u = (x * c.c + z * c.s) * p, w = EYE + (y - EYE) * p; P[k * 3] = u; P[k * 3 + 1] = w; P[k * 3 + 2] = d; const gx = Math.round((u + 0.5) * G), gy = Math.round((w + 0.06) * G); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = gx + a + (gy + b) * gw; if (gx + a >= 0 && gx + a < gw && gy + b >= 0 && gy + b < gh && d > near[q]!) near[q] = d; } }
    const mk = v.mw / v.iw, e = Math.max(1, Math.round(v.mw * 0.014)); for (let k = 0; k < n; k++) {
      const f = nn[k * 3 + 2]! * c.c - nn[k * 3]! * c.s; if (f < 0.2) continue; const u = P[k * 3]!, w = P[k * 3 + 1]!, gx = Math.round((u + 0.5) * G), gy = Math.round((w + 0.06) * G); if (gx < 0 || gy < 0 || gx >= gw || gy >= gh || P[k * 3 + 2]! < near[gx + gy * gw]! - 0.03) continue;
      const px = c.cx + u * c.h, py = c.foot - w * c.h, mx = Math.round(px * mk), my = Math.min(v.mh - 1 - e, Math.round(py * mk)); if (mx < e || my < e || mx >= v.mw - e) continue; const m = Math.min(v.mask[my * v.mw + mx]!, v.mask[my * v.mw + mx - e]!, v.mask[my * v.mw + mx + e]!, v.mask[(my - e) * v.mw + mx]!, v.mask[(my + e) * v.mw + mx]!); if (m < 190) continue;
      const x = clamp(px, 0, v.iw - 2), y = clamp(py, 0, v.ih - 2), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, a = (y0 * v.iw + x0) * 4, b = a + v.iw * 4, g = f ** 8 * (m - 170); for (let q = 0; q < 3; q++) acc[k * 4 + q]! += g * ((v.img[a + q]! * (1 - fx) + v.img[a + 4 + q]! * fx) * (1 - fy) + (v.img[b + q]! * (1 - fx) + v.img[b + 4 + q]! * fx) * fy); acc[k * 4 + 3]! += g;
    }
  });
  const col = new Float32Array(n * 3), known = new Uint8Array(n), l = links(n, idx); for (let k = 0; k < n; k++) if (acc[k * 4 + 3]! > 0.01) { known[k] = 1; for (let q = 0; q < 3; q++) col[k * 3 + q] = acc[k * 4 + q]! / acc[k * 4 + 3]!; } grow(col, known, l); blur(col, 3, l, known.map((k) => 1 - k), 6); return col;
}

type V3 = readonly [number, number, number];
/** One limb: from where to where it goes in the person and in the character, and how much thicker it gets. */
interface Limb { bone: number; a: V3; b: V3; r: number; to: readonly [V3, V3]; k: number; flat?: number }
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = (a: V3): number => Math.hypot(a[0], a[1], a[2]) || 1e-6, unit = (a: V3): V3 => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mid = (a: V3, b: V3, t = 0.5): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Moves a point with a limb: along it with its change of length, and across it with its change of girth. */
function mover(l: Limb): (p: V3) => V3 {
  const axis = (a: V3, b: V3): [V3, V3, V3] => { const y = unit(sub(b, a)), z0: V3 = [0, 0, 1], x = unit(cross(y, z0)); return [x, y, cross(x, y)]; }, A = axis(l.a, l.b), B = axis(l.to[0], l.to[1]), s = len(sub(l.to[1], l.to[0])) / len(sub(l.b, l.a)), kz = l.k * (l.flat ?? 1);
  return (p) => { const d = sub(p, l.a), x = dot(d, A[0]) * l.k, y = dot(d, A[1]) * s, z = dot(d, A[2]) * kz; return [l.to[0][0] + B[0][0] * x + B[1][0] * y + B[2][0] * z, l.to[0][1] + B[0][1] * x + B[1][1] * y + B[2][1] * z, l.to[0][2] + B[0][2] * x + B[1][2] * y + B[2][2] * z]; };
}
const away = (p: V3, a: V3, b: V3): number => { const d = sub(b, a), t = clamp(dot(sub(p, a), d) / dot(d, d), 0, 1); return len(sub(p, mid(a, b, t))); };

export function buildBody(turn: Turn, tell: (k: number) => void = () => {}): { scan: Scan; skin: Rgb; yaw: number[] } {
  const { views } = turn; if (views.length < 8) throw new Error('few pictures'); const { cams, J } = rig(views); tell(0.1);
  const { pos, idx } = carve(views, cams), n = pos.length / 3; tell(0.6);
  const l = links(n, idx); blur(pos, 3, l, null, 2, 0.45); const col = paint(views, cams, pos, idx); tell(0.75);
  // The joints of this person, and where they go in the character.
  const at = (i: number): V3 => [J[i * 3]!, J[i * 3 + 1]!, J[i * 3 + 2]!], hipL = at(23), hipR = at(24), shL = at(11), shR = at(12), hip = mid(hipL, hipR), sh = mid(shL, shR), waist = mid(hip, sh, 0.42), eyes = mid(at(2), at(5)), mouth = mid(at(9), at(10)), ears = mid(at(7), at(8)), chin = clamp(mouth[1] - (eyes[1] - mouth[1]) * 0.62, sh[1] + 0.015, 0.878), neck: V3 = [sh[0], sh[1] + 0.012, sh[2]], S = clamp((0.55 / Math.max(0.08, 1 - chin) + (EYES - CHIN) / Math.max(0.04, eyes[1] - chin)) / 2, 3.2, 4.8);
  const top: V3 = [ears[0], 1, ears[2]], foot = (k: number): V3 => { const a = at(k ? 28 : 27); return [a[0], 0, a[2]]; }, tip = (e: V3, w: V3): V3 => mid(e, w, 1.62), arm = (s: 1 | -1): [V3, V3, V3] => [[s * 0.178, 0.985, 0], [s * 0.214, 0.785, 0], [s * 0.232, 0.555, 0.012]], leg = (s: 1 | -1): [V3, V3, V3] => [[s * 0.078, 0.6, 0], [s * 0.088, 0.33, 0], [s * 0.092, 0, 0]], [aL, aR, lL, lR] = [arm(1), arm(-1), leg(1), leg(-1)] as const, span = 0.33 / clamp(Math.abs(shL[0] - shR[0]), 0.13, 0.3), girth = clamp(span, 1.35, 1.9);
  const limbs: Limb[] = [
    { bone: BONE.hips, a: [hip[0], hip[1] - 0.02, hip[2]], b: waist, r: 0.088, to: [[0, 0.585, 0], [0, 0.755, 0]], k: girth, flat: 0.92 }, { bone: BONE.chest, a: waist, b: neck, r: 0.092, to: [[0, 0.755, 0], [0, 1.055, 0]], k: girth, flat: 0.92 },
    { bone: BONE.armL, a: shL, b: at(13), r: 0.034, to: [aL[0], aL[1]], k: 1.6 }, { bone: BONE.foreL, a: at(13), b: tip(at(13), at(15)), r: 0.03, to: [aL[1], aL[2]], k: 1.6 }, { bone: BONE.armR, a: shR, b: at(14), r: 0.034, to: [aR[0], aR[1]], k: 1.6 }, { bone: BONE.foreR, a: at(14), b: tip(at(14), at(16)), r: 0.03, to: [aR[1], aR[2]], k: 1.6 },
    { bone: BONE.legL, a: hipL, b: at(25), r: 0.05, to: [lL[0], lL[1]], k: 1.72 }, { bone: BONE.shinL, a: at(25), b: foot(0), r: 0.042, to: [lL[1], lL[2]], k: 1.72 }, { bone: BONE.legR, a: hipR, b: at(26), r: 0.05, to: [lR[0], lR[1]], k: 1.72 }, { bone: BONE.shinR, a: at(26), b: foot(1), r: 0.042, to: [lR[1], lR[2]], k: 1.72 },
  ];
  const Bn = limbs.length + 1, wt = new Float32Array(n * Bn), H = Bn - 1; for (let i = 0; i < n; i++) {
    const p: V3 = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!]; let best = 1e9, who = 0; if (p[1] > chin - 0.006 && len(sub([p[0], 0, p[2]], [top[0], 0, top[2]])) < 0.13) who = H; else { limbs.forEach((q, k) => { let d = away(p, q.a, q.b) / q.r; if (k === 1) d = Math.min(d, away(p, mid(shL, shR, 0.12), mid(shR, shL, 0.12)) / 0.05); if (k === 0) d = Math.min(d, away(p, hipL, hipR) / 0.062); if (d < best) { best = d; who = k; } }); } wt[i * Bn + who] = 1;
  }
  blur(wt, Bn, l, null, 9, 0.7); tell(0.85); const go = limbs.map(mover), head = (p: V3): V3 => [(p[0] - ears[0]) * S * 0.95, 1.06 + CHIN + (p[1] - chin) * S, (p[2] - ears[2]) * S * 0.95 + 0.01];
  const out = new Float32Array(n * 3), si = new Uint8Array(n * 2), sw = new Uint8Array(n); for (let i = 0; i < n; i++) {
    const p: V3 = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!]; let x = 0, y = 0, z = 0, t = 0, a = -1, b = -1, wa = 0, wb = 0; for (let k = 0; k < Bn; k++) { const w = wt[i * Bn + k]!; if (w < 0.004) continue; const q = k === H ? head(p) : go[k]!(p); x += q[0] * w; y += q[1] * w; z += q[2] * w; t += w; if (w > wa) { b = a; wb = wa; a = k; wa = w; } else if (w > wb) { b = k; wb = w; } }
    out[i * 3] = x / t; out[i * 3 + 1] = Math.max(0, y / t); out[i * 3 + 2] = z / t; const id = (k: number): number => (k === H ? BONE.head : limbs[Math.max(0, k)]!.bone); si[i * 2] = id(a); si[i * 2 + 1] = b < 0 ? id(a) : id(b); sw[i] = b < 0 ? 0 : Math.round((255 * wb) / (wa + wb));
  }
  // Whatever the outline lost under the shoes, the character still has to stand on the floor.
  for (const s of [BONE.shinL, BONE.shinR]) { let low = 9; for (let i = 0; i < n; i++) if (si[i * 2] === s) low = Math.min(low, out[i * 3 + 1]!); if (low < 0.16) for (let i = 0; i < n; i++) { const on = si[i * 2] === s ? 1 - sw[i]! / 255 : si[i * 2 + 1] === s ? sw[i]! / 255 : 0; if (on) out[i * 3 + 1] = Math.max(0, out[i * 3 + 1]! - low * on * ease(0.33, 0.12, out[i * 3 + 1]!)); } }
  let scan: Scan = { kind: 'body', pos: out, col: Uint8Array.from(col, (v) => clamp(Math.round(v), 0, 255)), idx, si, sw }; const face = middle(col, (i) => wt[i * Bn + H]! > 0.6 && pos[i * 3 + 2]! - ears[2] > 0.028 && pos[i * 3 + 1]! < eyes[1] && pos[i * 3 + 1]! > mouth[1]) ?? [200, 150, 120];
  if (turn.head) scan = crown(scan, turn.head); tell(1); return { scan, skin: face.map(Math.round) as Rgb, yaw: cams.map((c) => Math.atan2(c.s, c.c)) };
}
/** Swaps the head of the body for one scanned up close. */
export function crown(b: Scan, h: Scan): Scan {
  const n = b.pos.length / 3, cut = (i: number): boolean => b.si![i * 2] === BONE.head && b.pos[i * 3 + 1]! > 1.075, to = new Int32Array(n).fill(-1), tri: number[] = []; let m = 0; for (let i = 0; i < b.idx.length; i += 3) { const t = [b.idx[i]!, b.idx[i + 1]!, b.idx[i + 2]!]; if (t.some(cut)) continue; for (const v of t) { if (to[v]! < 0) to[v] = m++; tri.push(to[v]!); } }
  const k = h.pos.length / 3, out: Scan = { kind: 'body', pos: new Float32Array((m + k) * 3), col: new Uint8Array((m + k) * 3), si: new Uint8Array((m + k) * 2), sw: new Uint8Array(m + k), idx: new Uint32Array(tri.length + h.idx.length) }; for (let i = 0; i < n; i++) { const j = to[i]!; if (j < 0) continue; for (let c = 0; c < 3; c++) { out.pos[j * 3 + c] = b.pos[i * 3 + c]!; out.col[j * 3 + c] = b.col[i * 3 + c]!; } out.si![j * 2] = b.si![i * 2]!; out.si![j * 2 + 1] = b.si![i * 2 + 1]!; out.sw![j] = b.sw![i]!; }
  for (let i = 0; i < k; i++) { const j = m + i; out.pos[j * 3] = h.pos[i * 3]!; out.pos[j * 3 + 1] = 1.06 + h.pos[i * 3 + 1]!; out.pos[j * 3 + 2] = h.pos[i * 3 + 2]!; for (let c = 0; c < 3; c++) out.col[j * 3 + c] = h.col[i * 3 + c]!; out.si![j * 2] = out.si![j * 2 + 1] = BONE.head; } out.idx.set(tri); for (let i = 0; i < h.idx.length; i++) out.idx[tri.length + i] = m + h.idx[i]!; return out;
}
