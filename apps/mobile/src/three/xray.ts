import type { Geometry, Position } from 'geojson';
import * as T from 'three';
import { B, ball, blob, box, col, cone, cyl, light, Model, ring, type Skin } from './kit.ts';

/* ---------- a city made of glass ---------- */
interface Feature { geometry: Geometry; properties: Record<string, unknown> | null }
type XZ = [number, number];
/** How far there are lines, and how far there is also glass between them, which costs more to paint. */
export const FAR = 330, GLASS = 125; const FLOOR = 3.1, WALLS = 15_000;
/** Walls and edges of the buildings around a point. The nearest go first, in case there are too many. */
export function glass(list: Feature[], to: (p: Position) => XZ, cx: number, cz: number, ground: (x: number, z: number) => number): { walls: T.BufferGeometry; edges: T.BufferGeometry; n: number; close: number } {
  const all: { q: XZ[]; y0: number; y1: number; d: number }[] = [], seen = new Set<string>();
  for (const f of list) {
    const g = f.geometry, top = Number(f.properties?.render_height ?? 6), low = Number(f.properties?.render_min_height ?? 0); if (f.properties?.hide_3d === true || !(top > low)) continue;
    for (const p of g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) for (const r of p) {
      const a = to(r[0]!); if (Math.hypot(a[0] - cx, a[1] - cz) > FAR + 120) continue; const q = r.map(to), e = q.at(-1)!; if (Math.hypot(e[0] - a[0], e[1] - a[1]) < 0.05) q.pop(); if (q.length < 3) continue;
      const k = `${Math.round(a[0])},${Math.round(a[1])},${q.length},${top}`; if (seen.has(k)) continue; seen.add(k); let d = 1e9; for (const [x, z] of q) d = Math.min(d, Math.hypot(x - cx, z - cz)); if (d < FAR) all.push({ q, y0: low, y1: top, d });
    }
  }
  // Houses that touch share a wall. Drawing it twice turns whole blocks white, so only what sticks out is kept.
  const pt = ([x, z]: XZ): string => `${Math.round(x * 3)},${Math.round(z * 3)}`, side = (a: XZ, b: XZ): string => { const p = pt(a), q = pt(b); return p < q ? `${p}|${q}` : `${q}|${p}`; }, shared = new Map<string, number[]>(), posts = new Map<string, number>();
  all.sort((a, b) => a.d - b.d); let total = 0; const some = all.filter(({ q }) => (total += q.length) <= WALLS); for (const { q, y1 } of some) q.forEach((a, k) => { const e = side(a, q[(k + 1) % q.length]!), l = shared.get(e); if (l) l.push(y1); else shared.set(e, [y1]); });
  const wp: number[] = [], wf: number[] = [], wi: number[] = [], ep: number[] = [], ef: number[] = []; let close = 0;
  for (const { q, y0, y1, d } of some) {
    const g = ground(q[0]![0], q[0]![1]), line = (a: XZ, ya: number, b: XZ, yb: number): void => { ep.push(a[0], g + ya, a[1], b[0], g + yb, b[1]); ef.push(ya, y1, yb, y1); if (d < 110) close++; };
    for (let i = 0; i < q.length; i++) {
      const p = q[(i + q.length - 1) % q.length]!, a = q[i]!, b = q[(i + 1) % q.length]!, l = shared.get(side(a, b))!, next = l.length > 1 ? Math.max(...l.filter((_, k) => k !== l.indexOf(y1))) : 0, from = Math.max(y0, next);
      if (y1 - from > 0.4) { const o = wp.length / 3; if (d < GLASS) wp.push(a[0], g + from, a[1], b[0], g + from, b[1], b[0], g + y1, b[1], a[0], g + y1, a[1]), wf.push(from, y1, from, y1, y1, y1, y1, y1), wi.push(o, o + 1, o + 2, o, o + 2, o + 3); line(a, y1, b, y1); if (l.length < 2) line(a, y0, b, y0); }
      // Round towers are drawn with many short walls: only real corners get a line, and only one.
      const u = Math.atan2(a[1] - p[1], a[0] - p[0]), v = Math.atan2(b[1] - a[1], b[0] - a[0]), k = pt(a), was = posts.get(k) ?? y0; if (y1 - was > 0.4 && Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) > 0.36) { posts.set(k, y1); line(a, was, a, y1); }
    }
  }
  const make = (p: number[], f: number[], i?: number[]): T.BufferGeometry => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('aF', new T.Float32BufferAttribute(f, 2)); if (i) g.setIndex(i); return g; };
  return { walls: make(wp, wf, wi), edges: make(ep, ef), n: some.length, close };
}

const VERT = 'attribute vec2 aF; varying vec3 vP; varying vec2 vF; void main() { vP = position; vF = aF; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** `seen` is what the first wave has already uncovered; `wave` is the ones that keep coming after it. */
const HEAD = 'uniform vec3 uC; uniform vec2 uO; uniform float uT, uR, uK, uW, uQ; varying vec3 vP; varying vec2 vF; float seen(float d) { return smoothstep(uW, uW - 16.0, d) * uK; } float wave(float d) { float f = mod(uT * 82.0, 246.0); return smoothstep(15.0, 0.0, abs(d - f)) * max(0.0, 1.0 - d / 250.0) + smoothstep(12.0, 0.0, abs(d - uW)) * 1.2; }';
const END = '\n#include <colorspace_fragment>\n}';
export class Xray {
  readonly group = new T.Group(); on = false; reach = 0; private u = { uC: { value: new T.Color('#b9ffdf') }, uO: { value: new T.Vector2() }, uT: { value: 0 }, uR: { value: 100 }, uK: { value: 0 }, uW: { value: 0 }, uQ: { value: 1 } }; private dimA = { value: 0 };
  private walls: T.Mesh; private edges: T.LineSegments; private floor: T.Mesh; private dim: T.Mesh; count = 0;
  constructor() {
    const mat = (frag: string, vert = VERT, blending: T.Blending = T.AdditiveBlending): T.ShaderMaterial => new T.ShaderMaterial({ transparent: true, depthWrite: false, blending, side: T.DoubleSide, uniforms: this.u, vertexShader: vert, fragmentShader: `${HEAD} void main() { float d = distance(vP.xz, uO), near = 1.0 - smoothstep(uR * 0.94, uR * 1.12, d); ${frag}${END}` });
    this.walls = new T.Mesh(new T.BufferGeometry(), mat(`float y = vF.x, h = max(vF.y, 1.0), fy = y / ${FLOOR.toFixed(1)}, w = fwidth(fy) * 1.3, line = (1.0 - smoothstep(w, w * 2.0, abs(fract(fy + 0.5) - 0.5))) * step(0.5, fy) * (1.0 - smoothstep(0.14, 0.4, w)); gl_FragColor = vec4(vec3(0.02, 0.21, 0.155) + uC * (line * 0.16 * near * uQ + wave(d) * 0.12), clamp(0.1 + 0.16 * pow(1.0 - y / h, 2.0) + line * 0.24 * near * uQ + wave(d) * 0.22, 0.0, 0.8) * seen(d) * (1.0 - smoothstep(uR * 0.85, uR * 1.3, d)) * smoothstep(3.0, 15.0, d));`, VERT, T.NormalBlending));
    this.edges = new T.LineSegments(new T.BufferGeometry(), mat('gl_FragColor = vec4(uC, clamp(0.1 + 0.5 * near * uQ + wave(d) * 0.55 * uQ, 0.0, 1.0) * seen(d) * (1.0 - smoothstep(210.0, 330.0, d)));'));
    const plane = new T.PlaneGeometry(FAR * 2, FAR * 2).rotateX(-Math.PI / 2); this.floor = new T.Mesh(plane, mat('vec2 g = abs(fract(vP.xz / 20.0) - 0.5), w = fwidth(vP.xz / 20.0) * 1.1; vec2 l = 1.0 - smoothstep(w, w * 2.0, 0.5 - g); float cell = max(l.x, l.y) * (1.0 - smoothstep(0.1, 0.35, max(w.x, w.y))), f = max(fwidth(d), 0.001), ring = 1.0 - smoothstep(0.8, 2.0, abs(mod(d + 12.5, 25.0) - 12.5) / f), edge = 1.0 - smoothstep(1.4, 3.0, abs(d - uR) / f); gl_FragColor = vec4(uC, clamp(cell * 0.13 + ring * 0.24 * near + edge * 0.95 + near * 0.03 + wave(d) * 0.2, 0.0, 1.0) * seen(d) * (1.0 - smoothstep(200.0, 320.0, d)));', 'varying vec3 vP; varying vec2 vF; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; vF = vec2(0.0); gl_Position = projectionMatrix * viewMatrix * p; }'));
    // Goes with the solid things, before everybody: it darkens the map and nothing else.
    this.dim = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ transparent: false, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthTest: false, depthWrite: false, uniforms: { uA: this.dimA }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform float uA; void main() { gl_FragColor = vec4(0.012, 0.047, 0.039, uA); }' }));
    for (const [m, o] of [[this.dim, -30], [this.floor, -12], [this.walls, -11], [this.edges, -10]] as const) { m.renderOrder = o; m.frustumCulled = false; this.group.add(m); } this.group.visible = false;
  }
  private slow = 0;
  start(r: number): void { this.on = true; this.slow = 0; this.walls.visible = true; this.reach = r; this.u.uR.value = r; this.u.uW.value = 0; this.group.visible = true; }
  stop(): void { this.on = false; }
  /** How far the first wave has got. */
  get front(): number { return this.on ? this.u.uW.value : 1e9; }
  build(list: Feature[], to: (p: Position) => XZ, x: number, z: number, ground: (x: number, z: number) => number): number { const g = glass(list, to, x, z, ground); this.walls.geometry.dispose(); this.edges.geometry.dispose(); this.walls.geometry = g.walls; this.edges.geometry = g.edges; this.count = g.n; this.u.uQ.value = Math.min(1, Math.max(0.34, (900 / Math.max(1, g.close)) ** 0.5)); return g.n; }
  tick(t: number, dt: number, x: number, y: number, z: number): void {
    if (!this.group.visible) return; const u = this.u; u.uT.value = t; u.uO.value.set(x, z); this.floor.position.set(x, y + 0.03, z); u.uK.value = Math.min(1, Math.max(0, u.uK.value + (this.on ? dt * 3 : -dt * 2.4))); if (this.on) u.uW.value = Math.min(FAR + 40, u.uW.value + dt * 190); this.dimA.value = u.uK.value * 0.86;
    // A phone that cannot keep up gets the lines alone.
    if (this.on && this.walls.visible) { this.slow = dt > 0.075 ? this.slow + 1 : Math.max(0, this.slow - 0.5); if (this.slow > 9) this.walls.visible = false; }
    if (!this.on && u.uK.value === 0) { this.group.visible = false; this.walls.geometry.dispose(); this.edges.geometry.dispose(); }
  }
}

/* ---------- bones ---------- */
const made = new Map<number, T.BufferGeometry>();
/** A small cartoon skeleton that moves with the character. `k` is the size of the head. */
export function skeleton(k = 1): T.BufferGeometry {
  const had = made.get(k); if (had) return had; const m = new Model(), W = col('#eafff4'), G = light(col('#8fd8bd'), 0.2), D = col('#04130e'), limb: (a: number, b: number) => [Skin, Skin] = (a, b) => [a, b], up = limb(B.armL, B.armR), fore = limb(B.foreL, B.foreR), leg = limb(B.legL, B.legR), shin = limb(B.shinL, B.shinR), y = (h: number): number => 1.075 + h * k;
  m.add(blob(0.178 * k, 0.165 * k, 0.185 * k, 2.2, 20, 14), W, B.head, { p: [0, y(0.29), -0.012 * k] }).add(blob(0.115 * k, 0.072 * k, 0.125 * k, 2.6, 16, 10), W, B.head, { p: [0, y(0.115), 0.035 * k] }).add(cone(0.026 * k, 0.05 * k, 4), D, B.head, { p: [0, y(0.215), 0.166 * k] }).pair(() => ball(0.054 * k, 12), D, [B.head, B.head], { p: [0.074 * k, y(0.285), 0.14 * k], s: [1, 1.1, 0.7] });
  for (let i = -2; i <= 2; i++) m.add(box(0.03 * k, 0.042 * k, 0.02 * k, 0.006), i % 2 ? G : W, B.head, { p: [i * 0.034 * k, y(0.135), (0.158 - Math.abs(i) * 0.008) * k] });
  for (let i = 0; i < 8; i++) m.add(box(0.05, 0.034, 0.05, 0.01), i % 2 ? G : W, i < 3 ? B.hips : B.chest, { p: [0, 0.66 + i * 0.054, -0.035] });
  for (const [i, r] of [0.115, 0.145, 0.155, 0.145].entries()) m.add(ring(r, 0.0135, Math.PI * 2, 22), W, B.chest, { p: [0, 1.005 - i * 0.062, 0], r: [Math.PI / 2 + 0.16, 0, 0], s: [1.12, 0.74, 1] }); m.add(box(0.04, 0.2, 0.02, 0.008), W, B.chest, { p: [0, 0.915, 0.112] });
  m.add(ring(0.098, 0.03, Math.PI * 2, 18), W, B.hips, { p: [0, 0.635, 0], r: [Math.PI / 2, 0, 0], s: [1.25, 0.8, 1.3] }).pair(() => cyl(0.013, 0.015, 0.2, 8), W, [B.chest, B.chest], { p: [0.115, 1.035, 0.03], r: [0, 0, Math.PI / 2 - 0.12] }).pair(() => plate3(), W, [B.chest, B.chest], { p: [0.13, 0.95, -0.095] });
  m.pair(() => ball(0.036, 10), W, up, { p: [0.232, 1.0, 0] }).pair(() => cyl(0.017, 0.019, 0.17, 8), W, up, { p: [0.245, 0.9, 0], r: [0, 0, 0.12] }).pair(() => ball(0.026, 9), W, fore, { p: [0.255, 0.795, 0] }).pair(() => cyl(0.011, 0.012, 0.15, 7), W, fore, { p: [0.241, 0.708, 0] }).pair(() => cyl(0.011, 0.012, 0.15, 7), W, fore, { p: [0.27, 0.708, 0] }).pair(() => box(0.056, 0.035, 0.03, 0.01), W, fore, { p: [0.255, 0.622, 0] });
  for (const i of [-1, 0, 1]) m.pair(() => cyl(0.0085, 0.0075, 0.06, 6), W, fore, { p: [0.255 + i * 0.021, 0.576, 0.004], r: [0, 0, i * 0.1] });
  m.pair(() => ball(0.038, 10), W, leg, { p: [0.105, 0.59, 0] }).pair(() => cyl(0.02, 0.023, 0.225, 9), W, leg, { p: [0.11, 0.465, 0] }).pair(() => ball(0.034, 10), W, shin, { p: [0.112, 0.335, 0.012] }).pair(() => cyl(0.019, 0.014, 0.22, 8), W, shin, { p: [0.106, 0.205, 0.006] }).pair(() => cyl(0.009, 0.009, 0.21, 6), W, shin, { p: [0.139, 0.2, -0.004] }).pair(() => box(0.068, 0.036, 0.17, 0.014), W, shin, { p: [0.112, 0.05, 0.045] });
  const g = m.build(); made.set(k, g); return g;
}
const plate3 = (): T.BufferGeometry => box(0.085, 0.12, 0.014, 0.006);
export const boneMat = new T.MeshLambertMaterial({ vertexColors: true, emissive: '#7dffc9', emissiveIntensity: 0.34 });
