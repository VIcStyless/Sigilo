import * as T from 'three';
import type { ObjKind } from '@sigilo/core';
import { box, ball, blob, col, cone, cyl, dark, light, Model, mixc, plate, ring, type Paint } from './kit.ts';

/** Models for everything on the map that is not a person. One unit is one metre at avatar scale. */
const lit = new T.MeshLambertMaterial({ vertexColors: true }), glow = new T.MeshBasicMaterial({ vertexColors: true }), made = new Map<string, T.BufferGeometry>();
const LIME = col('#c6ff3d'), GOLD = col('#ffc933'), CORE = col('#cbb0ff'), HUNT = col('#ff5a36'), ICE = col('#7fe7ff'), INK = col('#141b19'), STEEL = col('#8d9996'), WOOD = col('#a9793f'), WHITE = col('#ffffff'), RED = col('#ff3d4d'), BLUE = col('#3aa7ff');
type Build = (m: Model) => void;
const SPIN: Build = (m) => { m.add(cyl(0.3, 0.3, 0.07, 26), GOLD, 0, { p: [0, 0.45, 0], r: [Math.PI / 2, 0, 0] }).add(ring(0.27, 0.035, Math.PI * 2, 26), light(GOLD, 0.35), 0, { p: [0, 0.45, 0] }); for (const z of [0.045, -0.045]) sigil(m, 0, 0.45, z, 0.0058, dark(GOLD, 0.45)); };
/** The Sigilo mark in relief. */
function sigil(m: Model, x: number, y: number, z: number, u: number, c: T.Color): void { const p = [[46, 12], [26, 12], [14, 24], [14, 32], [36, 32], [36, 40], [24, 52], [14, 52]] as const; for (let i = 1; i < p.length; i++) { const [x0, y0] = p[i - 1]!, [x1, y1] = p[i]!, dx = (x1 - x0) * u, dy = (y0 - y1) * u; m.add(box(Math.hypot(dx, dy) + 5 * u, 6 * u, 0.014, 0.002), c, 0, { p: [x + ((x0 + x1) / 2 - 30) * u, y - ((y0 + y1) / 2 - 32) * u, z], r: [0, 0, Math.atan2(dy, dx)] }); } }
const flag = (c: T.Color): Build => (m) => { m.add(cyl(0.03, 0.035, 1.9, 8), STEEL, 0, { p: [0, 0.95, 0] }).add(ball(0.06, 10), GOLD, 0, { p: [0, 1.93, 0] }).add(cyl(0.22, 0.28, 0.09, 18), dark(c, 0.4), 0, { p: [0, 0.045, 0] }); const g = new T.PlaneGeometry(0.95, 0.6, 14, 5), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const k = (p.getX(i) + 0.475) / 0.95; p.setZ(i, Math.sin(k * 7) * 0.075 * k); } g.computeVertexNormals(); const b = g.clone(); b.scale(-1, 1, 1); b.rotateY(Math.PI); const z: Paint = (v) => (Math.abs(v.y - 1.55) < 0.05 ? light(c, 0.5) : c); m.add(g, z, 0, { p: [0.49, 1.55, 0] }); const h = g.clone(); const ix = h.index!.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]!; ix[i] = ix[i + 1]!; ix[i + 1] = q; } h.translate(0, 0, -0.004); h.computeVertexNormals(); m.add(h, z, 0); };
const MODELS: Record<string, Build> = {
  coin: SPIN,
  core: (m) => { m.add(new T.OctahedronGeometry(0.34, 0), CORE, 0, { p: [0, 0.55, 0], s: [0.8, 1.15, 0.8], glow: true }).add(ring(0.42, 0.018, Math.PI * 2, 30), light(CORE, 0.6), 0, { p: [0, 0.55, 0], r: [1.2, 0.3, 0], glow: true }); },
  crate: (m) => { const p: Paint = (v) => (Math.abs(((v.y + v.x * 0.02) * 6) % 1) < 0.1 ? dark(WOOD, 0.35) : WOOD); m.add(box(0.9, 0.78, 0.9, 0.03), p, 0, { p: [0, 0.4, 0] }); for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) m.add(box(0.1, 0.84, 0.1, 0.02), dark(WOOD, 0.3), 0, { p: [x, 0.41, z] }); for (const y of [0.06, 0.76]) { m.add(box(0.96, 0.09, 0.96, 0.02), dark(WOOD, 0.22), 0, { p: [0, y, 0] }); } m.add(box(0.2, 0.2, 0.03, 0.01), LIME, 0, { p: [0, 0.42, 0.465], glow: true }).add(box(0.2, 0.2, 0.03, 0.01), LIME, 0, { p: [0, 0.42, -0.465], glow: true }); },
  chute: (m) => { m.add(new T.SphereGeometry(0.95, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), (v) => (Math.floor(Math.atan2(v.z, v.x) * 2.55) % 2 ? HUNT : WHITE), 0, { p: [0, 1.3, 0] }); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) m.add(cyl(0.008, 0.008, 1.05, 4), WHITE, 0, { p: [x * 0.52, 1.18, z * 0.52], r: [z * 0.34, 0, -x * 0.34] }); },
  mine: (m) => { m.add(cyl(0.3, 0.38, 0.12, 22), INK, 0, { p: [0, 0.06, 0] }).add(cyl(0.2, 0.24, 0.07, 18), dark(STEEL, 0.4), 0, { p: [0, 0.15, 0] }).add(ball(0.085, 12), HUNT, 0, { p: [0, 0.2, 0], glow: true }); for (let i = 0; i < 6; i++) m.add(cone(0.05, 0.12, 6), STEEL, 0, { p: [Math.cos(i * 1.047) * 0.36, 0.09, Math.sin(i * 1.047) * 0.36], r: [Math.sin(i * 1.047) * 1.4, 0, -Math.cos(i * 1.047) * 1.4] }); },
  glue: (m) => { m.add(blob(0.62, 0.06, 0.55, 2.1, 24, 8, (d) => 1 + 0.16 * Math.sin(Math.atan2(d.z, d.x) * 5)), col('#9adf4e'), 0, { p: [0, 0.04, 0] }); for (const [x, z, r] of [[0.2, 0.1, 0.09], [-0.22, -0.12, 0.12], [0.02, -0.26, 0.07]] as const) m.add(ball(r, 10), col('#c5f48a'), 0, { p: [x, 0.09, z] }); },
  drone: (m) => { m.add(blob(0.24, 0.1, 0.24, 2.6, 18, 10), INK, 0, { p: [0, 0, 0] }).add(ball(0.075, 10), RED, 0, { p: [0, -0.07, 0.14], glow: true }); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { m.add(box(0.05, 0.035, 0.46, 0.012), STEEL, 0, { p: [x * 0.24, 0.03, z * 0.24], r: [0, x * z * 0.785, 0] }).add(cyl(0.2, 0.2, 0.012, 18), col('#4a5653'), 0, { p: [x * 0.41, 0.08, z * 0.41] }).add(ball(0.022, 7), x > 0 ? LIME : HUNT, 0, { p: [x * 0.41, 0.02, z * 0.41], glow: true }); } },
  flagred: flag(RED), flagblue: flag(BLUE),
  jail: (m) => { for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; m.add(cyl(0.028, 0.028, 1.5, 7), STEEL, 0, { p: [Math.cos(a) * 0.85, 0.78, Math.sin(a) * 0.85] }); } for (const y of [0.06, 0.8, 1.52]) m.add(ring(0.85, 0.05, Math.PI * 2, 30), dark(STEEL, 0.35), 0, { p: [0, y, 0], r: [Math.PI / 2, 0, 0] }); m.add(box(0.24, 0.26, 0.09, 0.03), GOLD, 0, { p: [0, 0.8, 0.9] }).add(ring(0.08, 0.02, Math.PI, 12), STEEL, 0, { p: [0, 0.93, 0.9] }); },
  lab: (m) => { m.add(cyl(0.85, 0.95, 0.2, 28), col('#dfe7e3'), 0, { p: [0, 0.1, 0] }).add(new T.SphereGeometry(0.72, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), mixc(ICE, WHITE, 0.55), 0, { p: [0, 0.2, 0] }); for (const [w, h] of [[0.4, 0.12], [0.12, 0.4]] as const) m.add(box(w, h, 0.05, 0.02), col('#2fbf6b'), 0, { p: [0, 1.28, 0], glow: true }); m.add(cyl(0.02, 0.02, 0.2, 6), STEEL, 0, { p: [0, 1, 0] }); },
  exit: (m) => { for (const x of [-0.55, 0.55]) m.add(box(0.14, 1.7, 0.2, 0.04), INK, 0, { p: [x, 0.85, 0] }); m.add(box(1.24, 0.2, 0.22, 0.04), INK, 0, { p: [0, 1.72, 0] }).add(box(0.94, 1.6, 0.04, 0.01), (v) => mixc(LIME, WHITE, v.y / 2.4), 0, { p: [0, 0.82, 0], glow: true }).add(plate((s) => { s.moveTo(-0.2, 0.06); s.lineTo(0.02, 0.06); s.lineTo(0.02, 0.15); s.lineTo(0.22, 0); s.lineTo(0.02, -0.15); s.lineTo(0.02, -0.06); s.lineTo(-0.2, -0.06); }, 0.03, 0.004), INK, 0, { p: [0, 0.95, 0.05] }); },
  data: (m) => { m.add(box(0.5, 0.5, 0.5, 0.05), INK, 0, { p: [0, 0.6, 0], r: [0.6, 0.785, 0] }); for (const s of [1, -1]) m.add(box(0.36, 0.36, 0.02, 0.01), ICE, 0, { p: [0, 0.6, s * 0.0], r: [0.6, 0.785, 0], s: [1.45, 1.45, 0.4], glow: true }); m.add(new T.IcosahedronGeometry(0.2, 0), light(ICE, 0.5), 0, { p: [0, 0.6, 0], s: 1.7, glow: true }); },
  meteor: (m) => { m.add(new T.IcosahedronGeometry(0.52, 1), (v) => (Math.sin(v.x * 11) * Math.sin(v.y * 9) * Math.sin(v.z * 10) > 0.12 ? col('#ff8a2a') : col('#3a2a25')), 0, { s: [1, 0.9, 1.1] }); },
  body: (m) => { m.add(ring(0.17, 0.03, Math.PI * 2, 18), WHITE, 0, { p: [0, 0.02, -0.6], r: [Math.PI / 2, 0, 0], glow: true }); const seg = (x0: number, z0: number, x1: number, z1: number): void => { m.add(box(Math.hypot(x1 - x0, z1 - z0) + 0.05, 0.03, 0.06, 0.01), WHITE, 0, { p: [(x0 + x1) / 2, 0.02, (z0 + z1) / 2], r: [0, -Math.atan2(z1 - z0, x1 - x0), 0], glow: true }); }; const p = [[-0.1, -0.42], [-0.55, -0.55], [-0.6, -0.42], [-0.2, -0.2], [-0.22, 0.2], [-0.42, 0.75], [-0.24, 0.78], [0, 0.3], [0.32, 0.72], [0.46, 0.6], [0.2, 0.1], [0.2, -0.2], [0.55, 0.0], [0.62, -0.12], [0.12, -0.42]] as const; for (let i = 1; i < p.length; i++) seg(p[i - 1]![0], p[i - 1]![1], p[i]![0], p[i]![1]); },
  task: (m) => { m.add(cyl(0.3, 0.38, 0.1, 20), INK, 0, { p: [0, 0.05, 0] }).add(box(0.12, 0.75, 0.12, 0.03), STEEL, 0, { p: [0, 0.45, 0] }).add(box(0.72, 0.5, 0.08, 0.03), INK, 0, { p: [0, 1.02, 0.02], r: [-0.25, 0, 0] }).add(box(0.62, 0.4, 0.02, 0.01), col('#5fe39b'), 0, { p: [0, 1.03, 0.066], r: [-0.25, 0, 0], glow: true }); for (const y of [0.1, 0, -0.1]) m.add(box(0.36 + y, 0.035, 0.012, 0.004), INK, 0, { p: [-0.06, 1.035 + y, 0.08 - y * 0.25], r: [-0.25, 0, 0] }); },
  stop: (m) => { m.add(cone(0.3, 0.55, 5), GOLD, 0, { p: [0, 0.6, 0], r: [Math.PI, 0, 0] }).add(new T.OctahedronGeometry(0.3, 0), light(GOLD, 0.3), 0, { p: [0, 0.95, 0], glow: true }); },
  pin: (m) => { m.add(cone(0.24, 0.62, 18), LIME, 0, { p: [0, 0.36, 0], r: [Math.PI, 0, 0] }).add(ball(0.3, 20), LIME, 0, { p: [0, 0.82, 0] }).add(ball(0.13, 12), INK, 0, { p: [0, 0.86, 0.2] }); },
  nuke: (m) => { m.add(cone(0.2, 0.5, 14), HUNT, 0, { p: [0, 0.28, 0], r: [Math.PI, 0, 0], glow: true }); },
  mission: (m) => { m.add(ring(0.42, 0.05, Math.PI * 2, 30), LIME, 0, { p: [0, 0.7, 0], glow: true }).add(ring(0.24, 0.045, Math.PI * 2, 24), LIME, 0, { p: [0, 0.7, 0], glow: true }).add(ball(0.09, 10), WHITE, 0, { p: [0, 0.7, 0], glow: true }); },
};
/** Drops the skinning data these models do not need. */
export function geo(k: string): T.BufferGeometry { let g = made.get(k); if (!g) { const m = new Model(); (MODELS[k] ?? MODELS.pin!)(m); g = m.build(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); made.set(k, g); } return g; }
export const thing = (k: string): T.Mesh => { const m = new T.Mesh(geo(k), [lit, glow]); m.frustumCulled = false; return m; };
export const litMaterial = lit, glowMaterial = glow;

/* ---------- discs on the ground ---------- */
export type DiscKind = 'ring' | 'fill' | 'dead' | 'scan' | 'wave' | 'soft' | 'glue';
const KIND: Record<DiscKind, number> = { ring: 0, fill: 1, dead: 2, scan: 3, wave: 4, soft: 5, glue: 6 };
const plane = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
/** Painted on the ground: with the solid things but before them, so nobody's feet end up under a circle. */
export const GROUND = { transparent: false, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthTest: false, depthWrite: false } as const;
/** A circle with real size: reach of a mine, a meteor about to land, a dead zone. */
export class Disc {
  readonly mesh: T.Mesh; private m: T.ShaderMaterial;
  constructor(kind: DiscKind, color: string, alpha = 1) {
    this.m = new T.ShaderMaterial({ ...GROUND, side: T.DoubleSide, uniforms: { uC: { value: new T.Color(color) }, uK: { value: KIND[kind] }, uP: { value: 0 }, uT: { value: 0 }, uA: { value: alpha }, uW: { value: 0.03 } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `uniform vec3 uC; uniform float uK, uP, uT, uA, uW; varying vec2 vP; void main() { float d = length(vP), w = max(uW, fwidth(d) * 1.6), a = 0.0; if (d > 1.0) discard; float edge = smoothstep(1.0 - w * 1.6, 1.0 - w, d), g = atan(vP.y, vP.x);
        if (uK < 0.5) a = edge * 0.95 + 0.07; else if (uK < 1.5) { a = edge * 0.95 + 0.1 + step(d, uP) * 0.36 + smoothstep(w * 2.0, 0.0, abs(d - uP)) * 0.7; } else if (uK < 2.5) { vec2 q = abs(fract(vP * 7.0) - 0.5); a = edge + 0.24 + step(0.45, max(q.x, q.y)) * 0.3; }
        else if (uK < 3.5) { float s = fract((g + 3.1416) / 6.2832 - uT * 0.32); a = edge * 0.8 + 0.06 + pow(s, 5.0) * 0.5; } else if (uK < 4.5) { float f = fract(d * 3.0 - uT * 0.9); a = smoothstep(0.75, 0.95, f) * (1.0 - d) * 1.3 + edge * 0.4; } else if (uK < 5.5) a = (1.0 - smoothstep(0.0, 1.0, d)) * 0.8; else a = edge * 0.7 + 0.2 + 0.1 * sin(d * 24.0 + sin(g * 5.0) * 2.0);
        gl_FragColor = vec4(uC, clamp(a, 0.0, 1.0) * uA);
        #include <colorspace_fragment>
      }` });
    this.mesh = new T.Mesh(plane, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = -9;
  }
  set(r: number, t: number, progress = 0, alpha?: number, color?: string, width?: number): void { this.mesh.scale.set(r, 1, r); const u = this.m.uniforms; u.uT!.value = t; u.uP!.value = progress; if (alpha != null) u.uA!.value = alpha; if (color) (u.uC!.value as T.Color).set(color); u.uW!.value = width ?? 0.03; }
  dispose(): void { this.m.dispose(); this.mesh.removeFromParent(); }
}
/** A column of light, to find things from afar. */
const beamGeo = new T.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
export function beam(color: string, alpha = 0.5): T.Mesh { const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uC: { value: new T.Color(color) }, uA: { value: alpha } }, vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform vec3 uC; uniform float uA; varying float vY; void main() { gl_FragColor = vec4(uC, pow(1.0 - vY, 1.7) * uA);\n#include <colorspace_fragment>\n}' }), b = new T.Mesh(beamGeo, m); b.frustumCulled = false; b.renderOrder = 4; return b; }

/** How each kind of object is shown: model, disc, column and motion. */
export const SHOW: Record<ObjKind, { model?: string; disc?: DiscKind; color: string; beam?: number; spin?: boolean; bob?: number; size?: number }> = {
  coin: { color: '#ffc933' }, core: { model: 'core', color: '#cbb0ff', beam: 5, spin: true, bob: 0.1, size: 0.9 }, crate: { model: 'crate', disc: 'ring', color: '#c6ff3d', beam: 9, size: 0.95 }, mine: { model: 'mine', disc: 'ring', color: '#ff5a36', size: 0.9 }, glue: { model: 'glue', disc: 'glue', color: '#9adf4e' },
  deadzone: { disc: 'dead', color: '#ff3d4d' }, nuke: { model: 'nuke', disc: 'fill', color: '#ff5a36', beam: 14, bob: 0.5 }, drone: { model: 'drone', disc: 'scan', color: '#ff5a36', size: 1.1 }, flag: { model: 'flagred', disc: 'ring', color: '#ff3d4d', beam: 6 }, jail: { model: 'jail', disc: 'ring', color: '#a9b5b0' }, lab: { model: 'lab', disc: 'scan', color: '#5fe39b', beam: 9 },
  exit: { model: 'exit', disc: 'wave', color: '#c6ff3d', beam: 12 }, data: { model: 'data', disc: 'ring', color: '#7fe7ff', beam: 5, spin: true, bob: 0.1 }, meteor: { model: 'meteor', disc: 'fill', color: '#ff7a2a' }, body: { model: 'body', color: '#ffffff', beam: 4 }, stop: { model: 'stop', disc: 'ring', color: '#ffc933', beam: 8, spin: true, bob: 0.12 }, task: { model: 'task', disc: 'ring', color: '#5fe39b', beam: 4 },
  beacon: { model: 'pin', color: '#c6ff3d', beam: 7, bob: 0.08 }, meet: { model: 'pin', disc: 'ring', color: '#c6ff3d', beam: 9, bob: 0.08 },
};

/* ---------- the edge of the zone ---------- */
export class Wall {
  readonly mesh: T.Mesh; private m: T.ShaderMaterial; private n = 0;
  constructor() {
    this.m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uC: { value: new T.Color('#c6ff3d') }, uT: { value: 0 }, uH: { value: 40 }, uA: { value: 1 } }, vertexShader: 'attribute float along; uniform float uH; varying vec2 vU; void main() { vU = vec2(along, position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, position.y * uH, position.z, 1.0); }',
      fragmentShader: /* glsl */ `uniform vec3 uC; uniform float uT, uH, uA; varying vec2 vU; void main() { float y = vU.y, c = vU.x / uH * 2.4, base = pow(1.0 - y, 2.4) * 0.5, line = smoothstep(0.93, 1.0, fract(y * 5.0 - uT * 0.35)) * (1.0 - y) * 0.42, id = floor(c), cell = fract(c), h = fract(sin(id * 91.7) * 437.5), col = step(0.86, cell) * step(y, 0.16 + h * 0.5) * (1.0 - y) * 0.6, foot = smoothstep(0.035, 0.0, y);
        gl_FragColor = vec4(uC, clamp(base + line + col + foot, 0.0, 0.95) * uA);
        #include <colorspace_fragment>
      }` });
    this.mesh = new T.Mesh(new T.BufferGeometry(), this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  /** `pts` is a closed outline in metres from the origin. */
  shape(pts: [number, number][]): void {
    const n = pts.length; let g = this.mesh.geometry; if (n !== this.n) { g.dispose(); g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array((n + 1) * 6), 3).setUsage(T.DynamicDrawUsage)); g.setAttribute('along', new T.BufferAttribute(new Float32Array((n + 1) * 2), 1).setUsage(T.DynamicDrawUsage)); const ix: number[] = []; for (let i = 0; i < n; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix); this.mesh.geometry = g; this.n = n; }
    const p = g.getAttribute('position') as T.BufferAttribute, a = g.getAttribute('along') as T.BufferAttribute; let d = 0; for (let i = 0; i <= n; i++) { const [x, z] = pts[i % n]!; if (i) { const [px, pz] = pts[i - 1]!; d += Math.hypot(x - px, z - pz); } p.setXYZ(i * 2, x, 0, z); p.setXYZ(i * 2 + 1, x, 1, z); a.setX(i * 2, d); a.setX(i * 2 + 1, d); } p.needsUpdate = a.needsUpdate = true;
  }
  tick(t: number, h: number, color: string, alpha: number): void { const u = this.m.uniforms; u.uT!.value = t; u.uH!.value = h; u.uA!.value = alpha; (u.uC!.value as T.Color).set(color); }
}

/** A floating screen with a player's live camera. */
export class Screen3 {
  readonly group = new T.Group(); private tex: T.Texture | null = null; private m: T.ShaderMaterial; last = 0;
  /** a photo stays; a live camera goes away when nothing new arrives */
  keep = false;
  constructor() {
    this.m = new T.ShaderMaterial({ transparent: true, side: T.DoubleSide, uniforms: { uM: { value: null }, uT: { value: 0 }, uC: { value: new T.Color('#c6ff3d') }, uR: { value: 0.75 } }, vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `uniform sampler2D uM; uniform float uT, uR; uniform vec3 uC; varying vec2 vU; void main() { vec2 p = (vU - 0.5) * vec2(uR, 1.0), b = vec2(uR, 1.0) * 0.5 - 0.055; float cut = max(abs(p.x) - b.x, abs(p.y) - b.y), diag = (abs(p.x) + abs(p.y) - (b.x + b.y - 0.07)) * 0.707, d = max(cut, diag); if (d > 0.05) discard; vec3 c = texture2D(uM, vU).rgb; c *= 0.94 + 0.06 * sin(vU.y * 260.0 - uT * 7.0); float e = smoothstep(0.0, 0.012, d); c = mix(c, uC, e); gl_FragColor = vec4(c, 1.0 - smoothstep(0.038, 0.05, d));
        #include <colorspace_fragment>
      }` });
    const s = new T.Mesh(new T.PlaneGeometry(1, 1), this.m); s.frustumCulled = false; s.renderOrder = 7; this.group.add(s); this.group.visible = false;
  }
  frame(b: ImageBitmap): void { if (!this.tex || (this.tex.image as ImageBitmap).width !== b.width || (this.tex.image as ImageBitmap).height !== b.height) { this.tex?.dispose(); this.tex = new T.Texture(b); this.tex.colorSpace = T.SRGBColorSpace; this.tex.flipY = false; this.tex.generateMipmaps = false; this.tex.minFilter = T.LinearFilter; this.m.uniforms.uM!.value = this.tex; } else { (this.tex.image as ImageBitmap).close(); this.tex.image = b; } this.tex.needsUpdate = true; const r = b.width / b.height; this.m.uniforms.uR!.value = r; this.group.scale.set(r, 1, 1); this.last = performance.now(); this.group.visible = true; }
  tick(t: number, c: string): void { this.m.uniforms.uT!.value = t; (this.m.uniforms.uC!.value as T.Color).set(c); this.group.visible = !!this.tex && (this.keep || performance.now() - this.last < 6000); }
  dispose(): void { this.tex?.dispose(); this.m.dispose(); this.group.removeFromParent(); }
}
