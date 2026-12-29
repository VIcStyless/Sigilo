import * as T from 'three';
import type { Look } from '@sigilo/core';

/** One draw call for every spark, footprint, snowflake and confetti in the scene. */
const SHAPES = ['dot', 'star', 'snow', 'petal', 'heart', 'leaf', 'paw', 'foot', 'square', 'bolt', 'ring', 'smoke', 'ghost', 'spark', 'hex', 'ribbon'] as const;
export type Shape = (typeof SHAPES)[number];
function atlas(): T.CanvasTexture {
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n * 4; const g = c.getContext('2d')!; g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  const draw: Record<Shape, () => void> = {
    dot: () => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 28); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.75)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(-32, -32, 64, 64); g.fillStyle = '#fff'; },
    star: () => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 ? 7 : 28; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); },
    snow: () => { g.lineWidth = 4; for (let i = 0; i < 3; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, -24); g.lineTo(0, 24); g.moveTo(-7, -20); g.lineTo(0, -13); g.lineTo(7, -20); g.moveTo(-7, 20); g.lineTo(0, 13); g.lineTo(7, 20); g.stroke(); } },
    petal: () => { g.beginPath(); g.moveTo(0, 24); g.bezierCurveTo(-22, 8, -16, -22, 0, -14); g.bezierCurveTo(16, -22, 22, 8, 0, 24); g.fill(); },
    heart: () => { g.beginPath(); g.moveTo(0, 22); g.bezierCurveTo(-36, -4, -20, -28, 0, -11); g.bezierCurveTo(20, -28, 36, -4, 0, 22); g.fill(); },
    leaf: () => { g.beginPath(); g.moveTo(0, -27); g.quadraticCurveTo(23, -4, 0, 24); g.quadraticCurveTo(-23, -4, 0, -27); g.fill(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -16); g.lineTo(0, 26); g.stroke(); g.globalCompositeOperation = 'source-over'; },
    paw: () => { g.beginPath(); g.ellipse(0, 9, 14, 12, 0, 0, 7); g.fill(); for (const [x, y] of [[-17, -6], [-7, -16], [7, -16], [17, -6]] as const) { g.beginPath(); g.ellipse(x, y, 5.6, 7.5, 0, 0, 7); g.fill(); } },
    foot: () => { for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 11, s * 8 - 6, 6.6, 11, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(s * 11, s * 8 + 11, 5, 4.6, 0, 0, 7); g.fill(); } },
    square: () => g.fillRect(-20, -20, 40, 40), bolt: () => { g.beginPath(); for (const [x, y] of [[4, -28], [-14, 4], [-2, 4], [-5, 28], [15, -7], [2, -7]] as const) g.lineTo(x, y); g.fill(); },
    ring: () => { g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 24, 0, 7); g.stroke(); },
    smoke: () => { for (const [x, y, r] of [[-8, 4, 17], [9, 6, 16], [0, -8, 18]] as const) { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.55)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(-32, -32, 64, 64); } g.fillStyle = '#fff'; },
    ghost: () => { g.beginPath(); g.arc(0, -5, 18, Math.PI, 0); g.lineTo(18, 24); for (let i = 0; i < 4; i++) g.lineTo(18 - 9 * i - 4.5, i % 2 ? 24 : 16); g.lineTo(-18, 24); g.fill(); g.globalCompositeOperation = 'destination-out'; for (const x of [-7, 7]) { g.beginPath(); g.ellipse(x, -5, 3.6, 5.4, 0, 0, 7); g.fill(); } g.globalCompositeOperation = 'source-over'; },
    spark: () => { g.beginPath(); g.ellipse(0, 0, 3.4, 28, 0, 0, 7); g.fill(); }, hex: () => { g.lineWidth = 6; g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(Math.cos((i * Math.PI) / 3) * 23, Math.sin((i * Math.PI) / 3) * 23); g.closePath(); g.stroke(); }, ribbon: () => g.fillRect(-9, -22, 18, 44),
  };
  SHAPES.forEach((s, i) => { g.save(); g.translate((i % 4) * n + 32, Math.floor(i / 4) * n + 32); draw[s](); g.restore(); }); const t = new T.CanvasTexture(c); t.flipY = false; t.generateMipmaps = true; return t;
}
export interface Puff { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; shape: Shape; color: string | T.Color; flat?: boolean; rot?: number; spin?: number; g?: number; grow?: number }
const C = new T.Color();
export class Particles {
  readonly mesh: T.Mesh; private n: number; private i = 0; private t = 0; private dirty = false; private a: Record<'aPos' | 'aVel' | 'aLife' | 'aCol' | 'aMisc', T.InstancedBufferAttribute>;
  constructor(n: number) {
    this.n = n;    const g = new T.InstancedBufferGeometry(); g.instanceCount = n; g.setAttribute('position', new T.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (k: number): T.InstancedBufferAttribute => new T.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(T.DynamicDrawUsage); this.a = { aPos: at(3), aVel: at(3), aLife: at(4), aCol: at(3), aMisc: at(4) }; for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, v);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uT: { value: 0 }, uMap: { value: atlas() } }, vertexShader: /* glsl */ `attribute vec3 aPos, aVel, aCol; attribute vec4 aLife, aMisc; uniform float uT; varying vec2 vU; varying vec4 vC;
      void main() { float age = uT - aLife.x, k = age / max(aLife.y, 0.001); if (aLife.y <= 0.0 || k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vec3 c = aPos + aVel * age + vec3(0.0, 0.5 * aMisc.w * age * age, 0.0); float s = aLife.z * (1.0 + aMisc.x * k), flatten = step(100.0, aLife.w), id = mod(aLife.w, 100.0), r = aMisc.y + aMisc.z * age; vec2 q = mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * s;
        vec4 p; if (flatten > 0.5) p = viewMatrix * modelMatrix * vec4(c + vec3(q.x, 0.0, -q.y), 1.0); else { p = viewMatrix * modelMatrix * vec4(c, 1.0); p.xy += q; } gl_Position = projectionMatrix * p; vU = (vec2(mod(id, 4.0), floor(id / 4.0)) + vec2(position.x + 0.5, 0.5 - position.y)) / 4.0; vC = vec4(aCol, smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.55, 1.0, k))); }`,
      fragmentShader: 'uniform sampler2D uMap; varying vec2 vU; varying vec4 vC; void main() { float a = texture2D(uMap, vU).a * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a); #include <colorspace_fragment>\n}' });
    m.fragmentShader = m.fragmentShader.replace('; #include', ';\n#include'); this.mesh = new T.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  emit(p: Puff): void {
    const i = this.i; this.i = (i + 1) % this.n; const { aPos, aVel, aLife, aCol, aMisc } = this.a; aPos.setXYZ(i, p.x, p.y, p.z); aVel.setXYZ(i, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0); aLife.setXYZW(i, this.t, p.life, p.size, SHAPES.indexOf(p.shape) + (p.flat ? 100 : 0)); const c = typeof p.color === 'string' ? C.set(p.color) : p.color; aCol.setXYZ(i, c.r, c.g, c.b); aMisc.setXYZW(i, p.grow ?? 0, p.rot ?? 0, p.spin ?? 0, p.g ?? 0); this.dirty = true;
  }
  tick(dt: number): void { this.t += dt; (this.mesh.material as T.ShaderMaterial).uniforms.uT!.value = this.t; if (this.dirty) { for (const a of Object.values(this.a)) a.needsUpdate = true; this.dirty = false; } }
}

const R = (a: number, b: number): number => a + Math.random() * (b - a), RAIN = ['#ff3d6e', '#ff9b2f', '#ffd23f', '#5fd35f', '#3aa7ff', '#8a6bff'];
/** Particles around a character. `s` is the scale it is drawn at; positions are on the ground. */
export function aura(ps: Particles, l: Look, x: number, y: number, z: number, s: number, dt: number, t: number): void {
  const go = (rate: number, f: () => Puff): void => { let n = rate * dt; while (n > 0) { if (Math.random() < n) { const p = f(); ps.emit({ ...p, x: x + p.x * s, y: y + p.y * s, z: z + p.z * s, vx: (p.vx ?? 0) * s, vy: (p.vy ?? 0) * s, vz: (p.vz ?? 0) * s, g: (p.g ?? 0) * s, size: p.size * s }); } n--; } }, a = R(0, 6.28), r = R(0.35, 0.7), cx = Math.cos(a) * r, cz = Math.sin(a) * r;
  switch (l.aura) {
    case 'spark': go(9, () => ({ x: cx, y: R(0.1, 1.7), z: cz, vy: 0.25, life: 0.9, size: R(0.08, 0.17), shape: 'star', color: Math.random() < 0.5 ? '#fff6c9' : '#ffd23f', spin: 2 })); break;
    case 'snow': go(12, () => ({ x: cx * 1.2, y: 2.1, z: cz * 1.2, vy: -0.75, vx: R(-0.15, 0.15), life: 2.6, size: R(0.07, 0.13), shape: 'snow', color: '#dff6ff', spin: R(-1, 1) })); break;
    case 'petal': go(8, () => ({ x: cx * 1.3, y: 2, z: cz * 1.3, vy: -0.55, vx: R(-0.35, 0.35), vz: R(-0.3, 0.3), life: 3, size: R(0.08, 0.14), shape: 'petal', color: Math.random() < 0.5 ? '#ffb3cf' : '#ff7ad1', spin: R(-3, 3), rot: a })); break;
    case 'fly': go(7, () => ({ x: cx * 1.4, y: R(0.2, 1.8), z: cz * 1.4, vx: R(-0.25, 0.25), vy: R(-0.12, 0.25), vz: R(-0.25, 0.25), life: 1.7, size: R(0.09, 0.16), shape: 'dot', color: '#d9ff6a' })); break;
    case 'radar': go(0.75, () => ({ x: 0, y: 0.03, z: 0, life: 1.7, size: 0.3, grow: 8, shape: 'ring', color: '#c6ff3d', flat: true })); break;
    case 'smoke': go(11, () => ({ x: cx * 0.8, y: R(0, 0.35), z: cz * 0.8, vy: 0.4, life: 1.7, size: 0.5, grow: 1.1, shape: 'smoke', color: '#27322f', spin: R(-0.6, 0.6), rot: a })); break;
    case 'orbit': for (let i = 0; i < 3; i++) { const o = t * 2.6 + i * 2.09, c = ['#ffd23f', '#7fe7ff', '#ff7ad1'][i]!; ps.emit({ x: x + Math.cos(o) * 0.62 * s, y: y + (0.95 + Math.sin(o * 0.7 + i) * 0.35) * s, z: z + Math.sin(o) * 0.62 * s, life: 0.36, size: 0.17 * s, grow: -0.8, shape: 'dot', color: c }); } break;
    case 'fire': go(26, () => ({ x: cx * 0.75, y: R(0, 0.25), z: cz * 0.75, vy: R(0.9, 1.5), life: 0.75, size: R(0.18, 0.34), grow: -0.75, shape: 'dot', color: ['#ff5a36', '#ff9b2f', '#ffd23f'][Math.floor(R(0, 3))]! })); break;
    case 'glitch': go(13, () => ({ x: cx * 0.8, y: R(0.1, 1.7), z: cz * 0.8, vx: R(-1, 1) > 0.6 ? 2 : 0, life: 0.16, size: R(0.06, 0.24), shape: 'square', color: ['#c6ff3d', '#ff3d6e', '#7fe7ff'][Math.floor(R(0, 3))]! })); break;
  }
}
/** One step of a trail. */
export function trail(ps: Particles, l: Look, x: number, y: number, z: number, s: number, dir: number, n: number): void {
  const e = (shape: Shape, color: string, size: number, life: number, more: Partial<Puff> = {}): void => ps.emit({ x, y: y + 0.02 * s, z, size: size * s, life, shape, color, flat: true, rot: -dir, ...more });
  switch (l.trail) {
    case 'steps': e('foot', '#edebe0', 0.42, 5); break; case 'paw': e('paw', '#ffc78a', 0.34, 5); break; case 'neon': e('dot', '#c6ff3d', 0.62, 3.4); break; case 'rainbow': e('dot', RAIN[n % 6]!, 0.6, 3.6); break;
    case 'leaf': e('leaf', ['#ff9b2f', '#d9692f', '#7fbf4a'][n % 3]!, 0.26, 4, { flat: false, vy: 0.35 * s, g: -0.35 * s, spin: 2, y: y + 0.3 * s }); break; case 'heart': e('heart', '#ff7ad1', 0.26, 2.2, { flat: false, vy: 0.42 * s, rot: 0, y: y + 0.3 * s }); break;
    case 'pixel': for (let i = 0; i < 3; i++) e('square', ['#c6ff3d', '#7fe7ff', '#ffd23f'][i]!, R(0.08, 0.2), 1.9, { flat: false, x: x + R(-0.3, 0.3) * s, y: y + R(0.05, 0.6) * s, vy: 0.3 * s, rot: 0 }); break; case 'bolt': e('bolt', '#fff27a', 0.42, 0.9, { flat: false, y: y + 0.4 * s, rot: R(-0.5, 0.5) }); e('dot', '#ffd23f', 0.5, 1.4); break;
  }
}
/** What you see when somebody is tagged. */
export function burst(ps: Particles, kind: string, x: number, y: number, z: number, s: number): void {
  const many = (n: number, f: (a: number, i: number) => Puff): void => { for (let i = 0; i < n; i++) { const p = f((i / n) * 6.283, i); ps.emit({ ...p, x: x + p.x * s, y: y + p.y * s, z: z + p.z * s, vx: (p.vx ?? 0) * s, vy: (p.vy ?? 0) * s, vz: (p.vz ?? 0) * s, g: (p.g ?? 0) * s, size: p.size * s }); } };
  const wave = (c: string, n = 2): void => many(n, (_, i) => ({ x: 0, y: 0.04, z: 0, life: 0.9 + i * 0.35, size: 0.4, grow: 9 + i * 3, shape: 'ring', color: c, flat: true }));
  switch (kind) {
    case 'confetti': many(70, (a, i) => ({ x: 0, y: 1.2, z: 0, vx: Math.cos(a) * R(0.4, 1.9), vz: Math.sin(a) * R(0.4, 1.9), vy: R(2.4, 4.6), g: -4.6, life: R(1.5, 2.3), size: R(0.09, 0.17), shape: i % 3 ? 'ribbon' : 'square', color: RAIN[i % 6]!, spin: R(-9, 9), rot: a })); break;
    case 'ice': wave('#bfeaff'); many(34, (a) => ({ x: 0, y: 0.8, z: 0, vx: Math.cos(a) * R(0.6, 2), vz: Math.sin(a) * R(0.6, 2), vy: R(0.4, 2.2), g: -2, life: 1.3, size: R(0.12, 0.26), shape: 'snow', color: '#dff6ff', spin: R(-4, 4) })); break;
    case 'glitch': many(60, (_, i) => ({ x: R(-0.7, 0.7), y: R(0, 2), z: R(-0.7, 0.7), vx: R(-1, 1), life: R(0.15, 0.75), size: R(0.08, 0.42), shape: 'square', color: ['#c6ff3d', '#ff3d6e', '#7fe7ff', '#ffffff'][i % 4]! })); break;
    case 'ghost': wave('#d9d3ff', 1); many(9, (a) => ({ x: Math.cos(a) * 0.4, y: 0.5, z: Math.sin(a) * 0.4, vx: Math.cos(a) * 0.45, vz: Math.sin(a) * 0.45, vy: R(0.8, 1.5), life: R(1.4, 2.2), size: R(0.35, 0.6), shape: 'ghost', color: '#f1efe6' })); break;
    case 'bolt': wave('#fff27a', 1); many(12, (a) => ({ x: R(-0.2, 0.2), y: R(0.3, 3.4), z: R(-0.2, 0.2), life: R(0.18, 0.5), size: R(0.8, 1.5), shape: 'bolt', color: '#fffbd0', rot: R(-0.3, 0.3) + a * 0 })); many(26, (a) => ({ x: 0, y: 0.2, z: 0, vx: Math.cos(a) * R(1, 3), vz: Math.sin(a) * R(1, 3), vy: R(0.5, 2.4), g: -5, life: 0.7, size: 0.16, shape: 'dot', color: '#ffd23f' })); break;
    case 'portal': many(56, (a, i) => ({ x: Math.cos(a) * 0.75, y: 0.05 + (i % 7) * 0.05, z: Math.sin(a) * 0.75, vx: -Math.sin(a) * 1.7, vz: Math.cos(a) * 1.7, vy: 1.1, life: 1.4, size: 0.24, grow: -0.7, shape: 'dot', color: i % 2 ? '#8a6bff' : '#ff7ad1' })); wave('#8a6bff'); break;
    default: wave('#c6ff3d', 3); many(18, (a) => ({ x: 0, y: 0.7, z: 0, vx: Math.cos(a) * 1.9, vz: Math.sin(a) * 1.9, vy: 1, g: -3, life: 0.7, size: 0.2, shape: 'spark', color: '#f4ffd6', rot: a }));
  }
}
