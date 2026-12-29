import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { describe, expect, it } from 'vitest';
import { BONE, buildBody, crown, rig, type View } from '../src/scan/body.ts';
import { decodeScan, encodeScan, lighter } from '../src/scan/format.ts';
import { buildHead, CHIN, EYES, shape, subdivide, topology, type Shot } from '../src/scan/head.ts';
import { largest, links, normals, surface } from '../src/scan/mesh.ts';
import { BINS, bodyNow, served, Spin, type BodyNow } from '../src/scan/watch.ts';
import face from './face.json' with { type: 'json' };

let seed = 7; const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const topo = topology(FaceLandmarker.FACE_LANDMARKS_TESSELATION);

/* ---------- a made-up face ---------- */
const F = face.v, W = 270, H = 480, f = H / 2 / Math.tan((63 / 360) * Math.PI);
function shoot(yaw: number, pitch: number, noise = 0): Shot {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch), pts = new Float32Array(478 * 3), D = 38, img = new Uint8ClampedArray(W * H * 4), mask = new Float32Array(W * H);
  // R = Ry * Rx, by columns, with the head 38 cm away from the camera.
  const m = [cy, 0, -sy, 0, sy * sx, cx, cy * sx, 0, sy * cx, -sx, cy * cx, 0, 0, 0, -D, 1], see = (x: number, y: number, z: number): [number, number, number] => [m[0]! * x + m[4]! * y + m[8]! * z, m[1]! * x + m[5]! * y + m[9]! * z, m[2]! * x + m[6]! * y + m[10]! * z];
  for (let i = 0; i < 478; i++) { const j = i < 468 ? i : 1, [x, y, z] = see(F[j * 3]!, F[j * 3 + 1]!, F[j * 3 + 2]!), k = f / (D - z); pts.set([(x * k + noise * rnd()) / W + 0.5, 0.5 - (y * k + noise * rnd()) / H, (-z * f) / D / W], i * 3); }
  const c = see(0, 1.5, -3), k = f / (D - c[2]); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x - W / 2) / k - c[0], v = (H / 2 - y) / k - c[1], on = u * u / 81 + v * v / 182 < 1, i = (y * W + x) * 4; mask[y * W + x] = on ? 1 : 0; img.set(on ? (v > 6.5 ? [70, 40, 25, 255] : [200, 145, 115, 255]) : [30, 90, 200, 255], i); } return { w: W, h: H, pts, m, img, iw: W, ih: H, mask, mw: W, mh: H };
}
const shots = (noise = 0): Shot[] => ([[0, 0], [33, 0], [-33, 0], [25, 11], [-25, 11], [-25, -11], [25, -11], [0, 16], [0, -15]] as const).map(([y, p]) => shoot((y * Math.PI) / 180, (p * Math.PI) / 180, noise));

describe('head scan', () => {
  it('closes the face with triangles that look forwards', () => {
    expect(topo.ring.length).toBe(36); const n = normals(F, topo.tri); expect(n[1 * 3 + 2]).toBeGreaterThan(0.6); expect(n[33 * 3 + 2]).toBeGreaterThan(0); expect(n[234 * 3]).toBeLessThan(-0.5); expect(n[454 * 3]).toBeGreaterThan(0.5);
    const edges = new Map<string, number>(); for (let i = 0; i < topo.tri.length; i += 3) for (let k = 0; k < 3; k++) { const a = topo.tri[i + k]!, b = topo.tri[i + ((k + 1) % 3)]!, e = `${a},${b}`; edges.set(e, (edges.get(e) ?? 0) + 1); } expect([...edges.values()].every((v) => v === 1)).toBe(true);
  });
  it('recovers the shape of the face from pictures at different angles', () => {
    for (const [noise, max] of [[0, 0.25], [1.2, 0.4]] as const) { const { q } = shape(shots(noise), topo); let e = 0, n = 0; const off = [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < 468; i++) s += F[i * 3 + k]! - q[i * 3 + k]!; return s / 468; }); for (let i = 0; i < 468 * 3; i++) { e += (F[i]! - q[i]! - off[i % 3]!) ** 2; n++; } expect(Math.sqrt((3 * e) / n)).toBeLessThan(max); }
  });
  it('builds a whole head with hair behind and no background on it', () => {
    const { scan, skin } = buildHead(shots(0.6), topo, 2), n = scan.pos.length / 3; expect(n).toBeLessThan(60_000); expect(skin[0]).toBeGreaterThan(170); let blue = 0, back = 0, top = 0, chin = 9; for (let i = 0; i < n; i++) { const [x, y, z] = [scan.pos[i * 3]!, scan.pos[i * 3 + 1]!, scan.pos[i * 3 + 2]!]; if (scan.col[i * 3 + 2]! > scan.col[i * 3]!) blue++; back = Math.min(back, z); top = Math.max(top, y); if (Math.abs(x) < 0.03 && z > 0.15) chin = Math.min(chin, y); }
    expect(blue / n).toBeLessThan(0.01); expect(back).toBeLessThan(-0.12); expect(top).toBeGreaterThan(EYES + 0.2); expect(Math.abs(chin - CHIN)).toBeLessThan(0.05); expect([...scan.pos].every(Number.isFinite)).toBe(true);
  });
  it('knows which way each moment looks', () => { const at = (yaw: number, pitch: number): { k: number; d: number } => served({ yaw, pitch, size: 0.6, x: 0.5, y: 0.5, blink: 0, jaw: 0 }); expect(at(1, 1)).toMatchObject({ k: 0 }); expect(at(31, 1)).toMatchObject({ k: 1 }); expect(at(-24, -10)).toMatchObject({ k: 6 }); expect(at(15, 0).d).toBeGreaterThan(1); });
});

/* ---------- a made-up person, drawn with discs ---------- */
type P = [number, number, number]; const J: Record<number, P> = { 0: [0, 0.915, 0.07], 2: [0.018, 0.932, 0.05], 5: [-0.018, 0.932, 0.05], 7: [0.044, 0.925, 0], 8: [-0.044, 0.925, 0], 9: [0.014, 0.89, 0.06], 10: [-0.014, 0.89, 0.06], 11: [0.1, 0.81, 0], 12: [-0.1, 0.81, 0], 13: [0.19, 0.655, 0], 14: [-0.19, 0.655, 0], 15: [0.265, 0.52, 0.02], 16: [-0.265, 0.52, 0.02], 23: [0.055, 0.53, 0], 24: [-0.055, 0.53, 0], 25: [0.07, 0.285, 0], 26: [-0.07, 0.285, 0], 27: [0.085, 0.045, 0], 28: [-0.085, 0.045, 0], 31: [0.095, 0.015, 0.08], 32: [-0.095, 0.015, 0.08] };
const LIMBS: [number | P, number | P, number, [number, number, number]][] = [[[0, 0.56, 0], [0, 0.79, 0], 0.085, [40, 90, 220]], [11, 12, 0.036, [40, 90, 220]], [[0, 0.8, 0], [0, 0.95, 0], 0.05, [200, 145, 115]], [11, 13, 0.032, [40, 90, 220]], [12, 14, 0.032, [40, 90, 220]], [13, 15, 0.022, [200, 145, 115]], [14, 16, 0.022, [200, 145, 115]], [23, 25, 0.05, [40, 50, 70]], [24, 26, 0.05, [40, 50, 70]], [25, 27, 0.034, [40, 50, 70]], [26, 28, 0.034, [40, 50, 70]], [27, 31, 0.02, [230, 90, 40]], [28, 32, 0.02, [230, 90, 40]]];
function film(yaw: number, noise: number): View {
  const iw = 300, ih = 420, h = 380, cx = 150 + rnd() * 8, foot = 400, c = Math.cos(yaw), s = Math.sin(yaw), at = (p: P): [number, number, number, number] => { const x = p[0] * c + p[2] * s, z = p[2] * c - p[0] * s, k = 1 / (1 - z / 2.3); return [cx + x * k * h, foot - (0.72 + (p[1] - 0.72) * k) * h, z, k]; }, img = new Uint8ClampedArray(iw * ih * 4).fill(180), mask = new Uint8Array((iw / 2) * (ih / 2)), near = new Float32Array(iw * ih).fill(-9);
  for (const [a, b, r, col] of LIMBS) { const A = typeof a === 'number' ? J[a]! : a, B = typeof b === 'number' ? J[b]! : b; for (let t = 0; t <= 40; t++) { const p: P = [0, 1, 2].map((k) => A[k]! + (B[k]! - A[k]!) * (t / 40)) as P, [x, y, z, k] = at(p), q = r * k * h; for (let v = Math.max(0, Math.floor(y - q)); v <= Math.min(ih - 1, y + q); v++) for (let u = Math.max(0, Math.floor(x - q)); u <= Math.min(iw - 1, x + q); u++) if ((u - x) ** 2 + (v - y) ** 2 < q * q) { const i = v * iw + u; if (z < near[i]!) continue; near[i] = z; img.set(col, i * 4); mask[(v >> 1) * (iw / 2) + (u >> 1)] = 255; } } }
  const pts = new Float32Array(99); for (const [i, p] of Object.entries(J)) { const [x, y] = at(p); pts.set([x + rnd() * noise, y + rnd() * noise, 0.95], Number(i) * 3); } return { img, iw, ih, mask, mw: iw / 2, mh: ih / 2, pts, yaw: yaw + rnd() * 0.4 };
}
const turn = (n = 24): View[] => Array.from({ length: n }, (_, i) => film((i / n) * Math.PI * 2, 5)), views = turn();

describe('body scan', () => {
  it('finds the joints and corrects the turn', () => {
    const { J: j, cams } = rig(views); for (const k of [11, 12, 13, 14, 15, 16, 25, 26]) for (const a of [0, 1, 2]) expect(Math.abs(j[k * 3 + a]! - J[k]![a]!)).toBeLessThan(0.025); cams.forEach((c, i) => { const d = Math.atan2(c.s, c.c) - (i / 24) * Math.PI * 2; expect(Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))).toBeLessThan(0.08); });
  });
  it('rebuilds a person with the proportions and the bones of the game', async () => {
    const { scan, skin } = buildBody({ views }), n = scan.pos.length / 3; expect(n).toBeGreaterThan(6000); expect(n).toBeLessThan(40_000); expect(skin[0]).toBeGreaterThan(150); let top = 0, low = 9; const box = new Map<number, [number, number, number, number]>(); for (let i = 0; i < n; i++) { const b = scan.si![i * 2]!, x = scan.pos[i * 3]!, y = scan.pos[i * 3 + 1]!, e = box.get(b) ?? [9, -9, 9, -9]; box.set(b, [Math.min(e[0], x), Math.max(e[1], x), Math.min(e[2], y), Math.max(e[3], y)]); top = Math.max(top, y); low = Math.min(low, y); }
    expect(low).toBeLessThan(0.03); expect(top).toBeGreaterThan(1.4); expect(top).toBeLessThan(1.85); for (const b of Object.values(BONE)) expect(box.has(b), `bone ${b}`).toBe(true); expect(box.get(BONE.foreL)![0]).toBeGreaterThan(0.1); expect(box.get(BONE.foreR)![1]).toBeLessThan(-0.1); expect(box.get(BONE.foreL)![2]).toBeLessThan(0.66); expect(box.get(BONE.head)![2]).toBeGreaterThan(0.9); expect(box.get(BONE.shinL)![3]).toBeLessThan(0.45);
    const file = await encodeScan(scan), back = await decodeScan(file.buffer as ArrayBuffer); expect(back.kind).toBe('body'); expect(back.si).toEqual(scan.si); expect(Math.abs(back.pos[100]! - scan.pos[100]!)).toBeLessThan(1e-3); const s = lighter(scan, 0.018); expect(s.pos.length).toBeLessThan(scan.pos.length / 2); expect(s.idx.reduce((a, v) => Math.max(a, v), 0)).toBeLessThan(s.pos.length / 3);
  });
  it('takes a face scanned up close', async () => { const b = buildBody({ views }).scan, h = buildHead(shots(), topo, 2).scan, j = crown(b, h), n = j.pos.length / 3; expect(n).toBeLessThan(60_000); expect(n).toBeGreaterThan(h.pos.length / 3); expect(j.idx.reduce((a, v) => Math.max(a, v), 0)).toBeLessThan(n); expect((await decodeScan((await encodeScan(j)).buffer as ArrayBuffer)).idx.length).toBe(j.idx.length); expect(crown(j, h).pos.length).toBeLessThanOrEqual(j.pos.length + h.pos.length); });
  it('refuses to invent a person', () => { expect(() => buildBody({ views: views.slice(0, 5) })).toThrow(); expect(() => buildBody({ views: views.map((v) => ({ ...v, mask: new Uint8Array(v.mask.length) })) })).toThrow(); });
  it('follows a turn even when the model takes the back for the front', () => {
    const s = new Spin(); let flips = 0; for (let t = 0; t < 22_000; t += 60) { const yaw = (t / 1000) * 0.33, wrong = Math.cos(yaw) < -0.4 && Math.sin(t) > 0.2, y = yaw + (wrong ? Math.PI : 0) + rnd() * 0.3, b: BodyNow = { yaw: Math.atan2(Math.sin(y), Math.cos(y)), tall: 0.7, top: 0.1, foot: 0.8, x: 0.5, seen: 0.9, arms: 0.2 }, r = s.add(b, t + 1); if (r.flip) flips++; expect(Math.abs(r.yaw - yaw)).toBeLessThan(0.5); } expect(flips).toBeGreaterThan(10); expect(s.done).toBe(BINS);
  });
  it('says nothing about an empty picture', () => { expect(bodyNow({ landmarks: [], worldLandmarks: [] })).toBeNull(); });
});

describe('surfaces', () => {
  const n = 24, g = new Float32Array(n ** 3); for (let i = 0; i < g.length; i++) { const x = i % n, y = Math.floor(i / n) % n, z = Math.floor(i / n / n); g[i] = Math.max(8 - Math.hypot(x - 12, y - 12, z - 12), 1.5 - Math.hypot(x - 2, y - 2, z - 2)); }
  it('wraps a ball with the outside facing out, and drops crumbs', () => { const { pos, idx } = surface(g, n, n, n), ok = largest(pos.length / 3, idx), nn = normals(pos, idx); let bits = 0; for (let i = 0; i < ok.length; i++) { const d = [pos[i * 3]! - 12, pos[i * 3 + 1]! - 12, pos[i * 3 + 2]! - 12], r = Math.hypot(...d); if (!ok[i]) { bits++; continue; } expect(Math.abs(r - 8)).toBeLessThan(0.2); expect((d[0]! * nn[i * 3]! + d[1]! * nn[i * 3 + 1]! + d[2]! * nn[i * 3 + 2]!) / r).toBeGreaterThan(0.9); } expect(bits).toBeGreaterThan(0); const l = links(pos.length / 3, idx); expect(l.at.at(-1)).toBe(l.to.length); });
  it('subdivides without moving flat things', () => { const v = Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]), o = subdivide(v, 2, Uint32Array.from([0, 1, 2, 0, 2, 3])); expect(o.tri.length).toBe(24); expect(o.val.length).toBe(18); expect(Math.min(...o.val)).toBeGreaterThanOrEqual(0); expect(Math.max(...o.val)).toBeLessThanOrEqual(1); });
});
