import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Small modelling kit: every character is built from these parts, painted per vertex and merged into one skinned mesh. */
export const BONES = ['root', 'hips', 'chest', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR', 'back', 'tail', 'prop'] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;
export type V3 = [number, number, number];
export type Paint = T.Color | ((v: T.Vector3) => T.Color);
/** One bone, or two with the weight of the second. */
export type Skin = number | ((v: T.Vector3) => [number, number, number]);
export interface Put { p?: V3; r?: V3; s?: number | V3; glow?: boolean }

export const col = (h: string): T.Color => new T.Color(h);
export const mixc = (a: T.Color, b: T.Color, t: number): T.Color => a.clone().lerp(b, t);
export const dark = (c: T.Color, k = 0.3): T.Color => mixc(c, col('#050807'), k);
export const light = (c: T.Color, k = 0.3): T.Color => mixc(c, col('#ffffff'), k);
export const step = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let Q = 1; const seg = (n: number): number => Math.max(5, Math.round(n * Q));
export const setDetail = (q: number): void => { Q = q; };
export const box = (w: number, h: number, d: number, r = 0.03): T.BufferGeometry => new RoundedBoxGeometry(w, h, d, Q < 1 ? 1 : 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const ball = (r: number, n = 14): T.BufferGeometry => new T.SphereGeometry(r, seg(n), seg(n * 0.75));
export const cap = (r: number, len: number, n = 11): T.BufferGeometry => new T.CapsuleGeometry(r, len, seg(4), seg(n), 5);
export const cyl = (top: number, bot: number, h: number, n = 16, open = false): T.BufferGeometry => new T.CylinderGeometry(top, bot, h, seg(n), 2, open);
export const cone = (r: number, h: number, n = 12): T.BufferGeometry => new T.ConeGeometry(r, h, seg(n), 2);
export const ring = (r: number, tube: number, arc = Math.PI * 2, n = 24): T.BufferGeometry => new T.TorusGeometry(r, tube, seg(7), seg(n), arc);
export const lathe = (pts: [number, number][], n = 20): T.BufferGeometry => new T.LatheGeometry((pts[0]![1] > pts.at(-1)![1] ? [...pts].reverse() : pts).map(([x, y]) => new T.Vector2(x, y)), seg(n));
export function plate(draw: (s: T.Shape) => void, depth: number, bevel = 0.008): T.BufferGeometry { const s = new T.Shape(); draw(s); const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8 }); g.translate(0, 0, -depth / 2); return g; }
export const heartShape = (s: T.Shape, k: number): void => { s.moveTo(0, -0.9 * k); s.bezierCurveTo(-1.5 * k, 0.1 * k, -0.9 * k, 1.1 * k, 0, 0.45 * k); s.bezierCurveTo(0.9 * k, 1.1 * k, 1.5 * k, 0.1 * k, 0, -0.9 * k); };

/** Rounded volume between a ball and a box. `bulge` moves each point in or out along its direction. */
export function blob(a: number, b: number, c: number, n = 2.6, w = 26, h = 19, bulge?: (d: T.Vector3) => number): T.BufferGeometry {
  const g = new T.SphereGeometry(1, seg(w), seg(h)), p = g.getAttribute('position') as T.BufferAttribute, v = new T.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = (Math.abs(v.x) ** n + Math.abs(v.y) ** n + Math.abs(v.z) ** n) ** (-1 / n) * (bulge ? bulge(v) : 1); p.setXYZ(i, v.x * k * a, v.y * k * b, v.z * k * c); }
  g.computeVertexNormals(); seam(g); return g;
}
/** Averages the normals of the duplicated column of a sphere, which would otherwise show as a line. */
function seam(g: T.BufferGeometry): void {
  const p = g.getAttribute('position') as T.BufferAttribute, n = g.getAttribute('normal') as T.BufferAttribute, m = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`, l = m.get(k); if (l) l.push(i); else m.set(k, [i]); }
  for (const l of m.values()) if (l.length > 1) { let x = 0, y = 0, z = 0; for (const i of l) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); } const d = Math.hypot(x, y, z) || 1; for (const i of l) n.setXYZ(i, x / d, y / d, z / d); }
}

/** Narrows a part sideways from top to bottom. */
export function taper(g: T.BufferGeometry, bottom: number, top = 1): T.BufferGeometry { g.computeBoundingBox(); const p = g.getAttribute('position'), { min, max } = g.boundingBox!; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (bottom + (top - bottom) * ((p.getY(i) - min.y) / (max.y - min.y)))); g.computeVertexNormals(); return g; }

export class Model {
  private lit: T.BufferGeometry[] = []; private glowing: T.BufferGeometry[] = [];
  /** Moves whatever is added from now on, to fit hats to another head. */
  fit: T.Matrix4 | null = null; mask: T.Matrix4 | null = null;
  add(g: T.BufferGeometry, paint: Paint, skin: Skin, o: Put = {}): this {
    const m = new T.Matrix4().compose(new T.Vector3(...(o.p ?? [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(o.r ?? [0, 0, 0]))), new T.Vector3(...(typeof o.s === 'number' ? [o.s, o.s, o.s] as V3 : o.s ?? [1, 1, 1] as V3)));
    if (this.fit) m.premultiply(this.fit); g.applyMatrix4(m); if (m.determinant() < 0 && g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]!; a[i] = a[i + 1]!; a[i + 1] = t; } }
    const pos = g.getAttribute('position'), n = pos.count, c = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), v = new T.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i); const k = typeof paint === 'function' ? paint(v) : paint; c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b;
      if (typeof skin === 'number') { si[i * 4] = skin; sw[i * 4] = 1; } else { const [a, b, w] = skin(v); si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w; }
    }
    const out = new T.BufferGeometry(); out.setAttribute('position', pos); out.setAttribute('normal', g.getAttribute('normal')); out.setAttribute('color', new T.BufferAttribute(c, 3)); out.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); out.setAttribute('skinWeight', new T.BufferAttribute(sw, 4));
    out.setIndex(g.index ?? new T.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1)); (o.glow ? this.glowing : this.lit).push(out); return this;
  }
  /** The same part on both sides of the body. */
  pair(g: () => T.BufferGeometry, paint: Paint, skin: [Skin, Skin], o: Put): this {
    const [x, y, z] = o.p ?? [0, 0, 0], [a, b, c] = o.r ?? [0, 0, 0]; return this.add(g(), paint, skin[0], { ...o, p: [x, y, z], r: [a, b, c] }).add(g(), paint, skin[1], { ...o, p: [-x, y, z], r: [a, -b, -c] });
  }
  raw(g: T.BufferGeometry): this { this.lit.push(g); return this; }
  build(): T.BufferGeometry {
    // Two groups, painted and glowing. A part may have only one of them.
    const kinds = [this.lit, this.glowing], full = kinds.filter((k) => k.length).map((k) => mergeGeometries(k)), g = full.length > 1 ? mergeGeometries(full, true) : full[0]!;
    if (full.length === 1) g.addGroup(0, g.index!.count, this.lit.length ? 0 : 1); g.computeBoundingSphere(); return g;
  }
}
