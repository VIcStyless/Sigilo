import * as T from 'three';
import { cleanLook, type Look } from '@sigilo/core';
import { media } from '../lib/net.ts';
import { decodeScan, lighter, type Scan } from '../scan/format.ts';
import { addBack, addBody, addHead, buildBody, HEAD, NECK, SHAPES } from './body.ts';
import { CHIN, EYES } from '../scan/head.ts';
import { B, BONES, Model, setDetail, type BoneName } from './kit.ts';
import { boneMat, skeleton } from './xray.ts';

export type Mood = 'idle' | 'frozen' | 'caught' | 'ghost' | 'cheer' | 'crouch';
export interface Move { speed?: number; mood?: Mood; emote?: string | null }

/* ---------- geometry, shared by equal characters ---------- */
const cache = new Map<string, T.BufferGeometry>(), scans = new Map<string, Promise<Scan | null>>();
export const lookKey = (l: Look): string => [l.body, l.hair, l.eyes, l.top, l.bottom, l.shoes, l.head, l.face, l.back, l.skin, l.hairC, l.topC, l.accC, l.botC, l.shoeC, l.scan ?? '', l.scanK ?? ''].join('|');
function geometry(l: Look, q: number, scan?: Scan): T.BufferGeometry {
  const k = `${lookKey(scan ? l : { ...l, scan: undefined, scanK: undefined } as unknown as Look)}#${q}`, had = cache.get(k); if (had) { cache.delete(k); cache.set(k, had); return had; }
  setDetail(q); const g = scan ? scanned(l, q < 1 ? small(scan) : scan) : buildBody(l); setDetail(1); cache.set(k, g); if (cache.size > 160) { const [old, o] = cache.entries().next().value!; cache.delete(old); o.dispose(); } return g;
}
export const getScan = (id: string): Promise<Scan | null> => { let p = scans.get(id); if (!p) { p = fetch(media(id)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing')))).then(decodeScan).catch(() => null); scans.set(id, p); } return p; };
export const primeScan = (id: string, s: Scan): void => { scans.set(id, Promise.resolve(s)); };
const lights1 = new WeakMap<Scan, Scan>(), small = (s: Scan): Scan => { let l = lights1.get(s); if (!l) { l = lighter(s, s.kind === 'head' ? 0.0125 : 0.018); lights1.set(s, l); } return l; };
/** Hats and glasses are drawn for the cartoon head. This takes them to the size and place of a scanned one. */
function fitting(m: Model, p: Float32Array, k: number, eyes: number, chin: number, ok: (i: number) => boolean): void {
  let w = 0, top = -9, front = -9, back = 9, nose = -9; const cy = NECK + HEAD.b * k * 0.93; for (let i = 0; i * 3 < p.length; i++) { if (!ok(i)) continue; const x = Math.abs(p[i * 3]!), y = p[i * 3 + 1]!, z = p[i * 3 + 2]!; if (y > chin) nose = Math.max(nose, z); if (y < eyes) continue; w = Math.max(w, x); top = Math.max(top, y); back = Math.min(back, z); if (y > eyes + 0.04 * k) front = Math.max(front, z); }
  if (top < eyes + 0.05) return; const make = (line: number, to: number, sy: number, wide: number, f: number): T.Matrix4 => new T.Matrix4().compose(new T.Vector3(0, to - line * sy, (f + back) / 2), new T.Quaternion(), new T.Vector3((w * wide) / (HEAD.a * k), sy, ((f - back) / 2) * 1.03 / (HEAD.c * k)));
  const line = cy + 0.012 * k; m.fit = make(line, eyes, (top - eyes) / (cy + HEAD.b * k - line), 1.03, front); m.mask = make(cy - 0.022 * k, eyes - 0.075 * k, (eyes - chin - 0.06 * k) / (0.185 * k), 1.04, nose + 0.012);
}
/** A scanned head sits on the player's own clothes. A scanned body brings its own, and still wears hats and backpacks. */
function scanned(l: Look, s: Scan): T.BufferGeometry {
  const m = new Model(), n = s.pos.length / 3, k = SHAPES[l.body]?.hd ?? 1, g = new T.BufferGeometry(), p = new Float32Array(s.pos), c = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), t = new T.Color();
  for (let i = 0; i < n; i++) {
    if (s.kind === 'head') { p[i * 3] = p[i * 3]! * k; p[i * 3 + 1] = NECK - 0.03 + p[i * 3 + 1]! * k; p[i * 3 + 2] = p[i * 3 + 2]! * k; si[i * 4] = B.head; sw[i * 4] = 1; } else { si[i * 4] = s.si?.[i * 2] ?? B.chest; si[i * 4 + 1] = s.si?.[i * 2 + 1] ?? B.chest; const w = (s.sw?.[i] ?? 0) / 255; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w; }
    t.setRGB(s.col[i * 3]! / 255, s.col[i * 3 + 1]! / 255, s.col[i * 3 + 2]! / 255, T.SRGBColorSpace); c[i * 3] = t.r; c[i * 3 + 1] = t.g; c[i * 3 + 2] = t.b;
  }
  g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setIndex(new T.BufferAttribute(new Uint32Array(s.idx), 1)); g.computeVertexNormals(); g.setAttribute('color', new T.BufferAttribute(c, 3)); g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(sw, 4)); m.raw(g);
  if (s.kind === 'head') { addBody(m, l); fitting(m, p, k, NECK - 0.03 + EYES * k, NECK - 0.03 + CHIN * k, () => true); addHead(m, l, true); } else {
    let z = 0; for (let i = 0; i < n; i++) if (si[i * 4] === B.chest && Math.abs(p[i * 3]!) < 0.1 && p[i * 3 + 1]! > 0.74 && p[i * 3 + 1]! < 1) z = Math.min(z, p[i * 3 + 2]!); addBack(m, l, z);
    fitting(m, p, k, NECK - 0.03 + EYES, NECK - 0.03 + CHIN, (i) => si[i * 4] === B.head && p[i * 3 + 1]! > 1.1); addHead(m, l, true);
  }
  return m.build();
}

/* ---------- materials ---------- */
export interface SkinUniforms { uRim: { value: T.Color }; uRimK: { value: number }; uTint: { value: T.Color }; uTintK: { value: number } }
function litMat(): T.MeshLambertMaterial {
  const m = new T.MeshLambertMaterial({ vertexColors: true }), u: SkinUniforms = { uRim: { value: new T.Color('#c6ff3d') }, uRimK: { value: 0.42 }, uTint: { value: new T.Color('#9fdcff') }, uTintK: { value: 0 } }; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform float uRimK; uniform vec3 uTint; uniform float uTintK;')
      .replace('#include <opaque_fragment>', 'float rf = 1.0 - clamp(dot(normalize(vViewPosition), normalize(normal)), 0.0, 1.0); outgoingLight = mix(outgoingLight, uTint * (0.3 + 0.95 * dot(outgoingLight, vec3(0.3, 0.6, 0.1))), uTintK); outgoingLight += uRim * rf * rf * rf * rf * uRimK;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'sigilo-skin'; return m;
}
const glowMat = new T.MeshBasicMaterial({ vertexColors: true });
/** Hologram: for last known positions and for ghosts. */
export function holoMat(c: T.ColorRepresentation, alpha = 0.55): T.MeshBasicMaterial {
  const m = new T.MeshBasicMaterial({ color: c, transparent: true, opacity: alpha, depthWrite: false, side: T.FrontSide }), u = { uT: { value: 0 } }; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH; varying vec3 vN2; varying vec3 vP2;').replace('#include <project_vertex>', '#include <project_vertex>\nvH = position.y; vP2 = mvPosition.xyz;\n#ifdef USE_SKINNING\nvec4 hn = skinIndex * 0.0; mat4 sm = skinWeight.x * getBoneMatrix(skinIndex.x) + skinWeight.y * getBoneMatrix(skinIndex.y); vN2 = normalize(normalMatrix * (bindMatrixInverse * sm * bindMatrix * vec4(normal, 0.0)).xyz);\n#else\nvN2 = normalize(normalMatrix * normal);\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uT; varying float vH; varying vec3 vN2; varying vec3 vP2;').replace('#include <opaque_fragment>', 'float hf = 1.0 - abs(dot(normalize(-vP2), normalize(vN2))); float ln = 0.62 + 0.38 * step(0.45, fract(vH * 16.0 - uT * 0.9)); diffuseColor.a *= clamp((0.22 + hf * hf * 1.5) * ln, 0.0, 1.0);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'sigilo-holo'; return m;
}

/* ---------- skeleton ---------- */
const JOINT: Record<BoneName, [BoneName | null, number, number, number]> = {
  root: [null, 0, 0, 0], hips: ['root', 0, 0.62, 0], chest: ['hips', 0, 0.76, 0], head: ['chest', 0, NECK - 0.02, 0], armL: ['chest', 0.225, 1.0, 0], foreL: ['armL', 0.255, 0.79, 0], armR: ['chest', -0.225, 1.0, 0], foreR: ['armR', -0.255, 0.79, 0],
  legL: ['hips', 0.112, 0.6, 0], shinL: ['legL', 0.112, 0.33, 0], legR: ['hips', -0.112, 0.6, 0], shinR: ['legR', -0.112, 0.33, 0], back: ['chest', 0, 1.02, -0.16], tail: ['back', 0, 0.68, -0.2], prop: ['chest', 0.12, 1.1, -0.2],
};
const DOWN = new T.Vector3(0, -1, 0), E = new T.Euler(), V = new T.Vector3();
type Rot = Record<BoneName, T.Quaternion>;

export class Avatar {
  readonly group = new T.Group(); readonly bones: Record<BoneName, T.Bone>; look: Look; mesh: T.SkinnedMesh; ghost: T.SkinnedMesh | null = null;
  private mat = litMat(); private holo: T.MeshBasicMaterial | null = null; private goal: Rot; private lift = 0; private y = 0; private phase = Math.random() * 6; private t = Math.random() * 20; private spin = 0; private q: number; private alive = true; private through = false;
  constructor(look: unknown, o: { quality?: number; through?: boolean } = {}) {
    this.look = cleanLook(look); this.q = o.quality ?? 1; this.through = !!o.through; const bones = {} as Record<BoneName, T.Bone>, list: T.Bone[] = [];
    for (const n of BONES) { const [parent, x, y, z] = JOINT[n], b = new T.Bone(), p = parent ? JOINT[parent] : null; b.name = n; b.position.set(x - (p?.[1] ?? 0), y - (p?.[2] ?? 0), z - (p?.[3] ?? 0)); bones[n] = b; list.push(b); if (parent) bones[parent].add(b); }
    this.bones = bones; this.goal = Object.fromEntries(BONES.map((n) => [n, new T.Quaternion()])) as Rot;
    this.mesh = new T.SkinnedMesh(geometry(this.look, this.q), [this.mat, glowMat]); this.mesh.frustumCulled = false; this.mesh.add(bones.root); this.mesh.bind(new T.Skeleton(list)); this.group.add(this.mesh); this.shape(); this.fetchScan(); this.setThrough();
  }
  get uniforms(): SkinUniforms { return this.mat.userData.u as SkinUniforms; }
  private shape(): void { const s = SHAPES[this.look.body] ?? SHAPES.mid!; this.mesh.scale.setScalar(this.look.scan && this.look.scanK === 'body' ? 1 : s.h); }
  /** Height of the head top, to place names. */
  get height(): number { return (this.mesh.scale.y * (1.62 + ((SHAPES[this.look.body]?.hd ?? 1) - 1) * 0.5)) + this.y; }
  setLook(look: unknown): void { const l = cleanLook(look); if (lookKey(l) === lookKey(this.look)) { this.look = l; return; } this.look = l; this.swap(geometry(l, this.q)); this.shape(); this.fetchScan(); }
  private swap(g: T.BufferGeometry): void { this.mesh.geometry = g; if (this.ghost) this.ghost.geometry = g; }
  private fetchScan(): void { const id = this.look.scan; if (id) void getScan(id).then((s) => { if (s && this.alive && this.look.scan === id) { this.swap(geometry(this.look, this.q, s)); this.shape(); } }); }
  /** A faint silhouette where buildings cover the character. */
  private setThrough(): void { if (!this.through || this.ghost) return; // Drawn before the bodies, so that only buildings and hills can uncover it.
    const m = new T.MeshBasicMaterial({ color: '#c6ff3d', opacity: 0.45, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthFunc: T.GreaterDepth, depthWrite: false }); this.ghost = new T.SkinnedMesh(this.mesh.geometry, m); this.ghost.frustumCulled = false; this.ghost.bind(this.mesh.skeleton, this.mesh.bindMatrix); this.ghost.renderOrder = -1; this.mesh.add(this.ghost); }
  tint(rim: string, frozen = false): void { const u = this.uniforms; u.uRim.value.set(rim); u.uTintK.value = frozen ? 0.72 : 0; if (this.ghost) (this.ghost.material as T.MeshBasicMaterial).color.set(rim); }
  /** Turns into a hologram, or back into flesh. */
  hologram(c: string | null, alpha = 0.6): void { if (!c) { if (this.holo) { this.mesh.material = [this.mat, glowMat]; this.holo.dispose(); this.holo = null; } return; } if (!this.holo) this.holo = holoMat(c, alpha); this.holo.color.set(c); this.holo.opacity = alpha; this.mesh.material = this.holo; if (this.ghost) this.ghost.visible = false; }
  private inner: T.SkinnedMesh | null = null;
  /** Only an outline with the bones inside, or back to normal. */
  xray(c: string | null): void {
    if (!c) { this.inner?.removeFromParent(); this.inner = null; return; } this.hologram(c, 0.95);
    if (!this.inner) { this.inner = new T.SkinnedMesh(skeleton(this.look.scan && this.look.scanK === 'body' ? 0.62 : SHAPES[this.look.body]?.hd ?? 1), boneMat); this.inner.frustumCulled = false; this.inner.bind(this.mesh.skeleton, this.mesh.bindMatrix); this.mesh.add(this.inner); }
  }
  dispose(): void { this.alive = false; this.mat.dispose(); this.holo?.dispose(); if (this.ghost) (this.ghost.material as T.Material).dispose(); this.mesh.skeleton.dispose(); this.group.removeFromParent(); }

  private set(b: BoneName, x: number, y = 0, z = 0): void { this.goal[b].setFromEuler(E.set(x, y, z)); }
  /** Points a hanging limb in a direction, in the space of its parent. */
  private aim(b: BoneName, x: number, y: number, z: number): void { this.goal[b].setFromUnitVectors(DOWN, V.set(x, y, z).normalize()); }
  update(dt: number, mv: Move = {}): void {
    const sp = mv.speed ?? 0, mood = mv.mood ?? 'idle', em = mv.emote; this.t += dt; const t = this.t, s = Math.sin, hold = mood === 'frozen'; if (this.holo) (this.holo.userData.u as { uT: { value: number } }).uT.value = t; if (hold) { this.settle(dt); return; }
    for (const b of BONES) this.goal[b].identity(); this.lift = 0; let turn = 0;
    const br = s(t * 1.9), out = 0.13; this.set('chest', 0.02 + br * 0.018); this.set('head', -0.01 - br * 0.02, s(t * 0.43) * 0.16); this.set('armL', 0.02 + br * 0.02, 0, out); this.set('armR', 0.02 + br * 0.02, 0, -out); this.set('foreL', -0.22); this.set('foreR', -0.22); this.set('tail', 0.1 + s(t * 1.6) * 0.05); this.set('prop', s(t * 0.9) * 0.08, 0, s(t * 0.7) * 0.1);
    if (em) turn = this.emote(em, t);
    else if (sp > 0.25) {
      const run = Math.min(1, Math.max(0, (sp - 1.8) / 1.8)), k = Math.min(1, sp / 1.1); this.phase += dt * (5.2 + Math.min(sp, 5) * 1.75); const a = s(this.phase), c = Math.cos(this.phase), st = (0.52 + run * 0.38) * k;
      this.set('legL', -a * st); this.set('legR', a * st); this.set('shinL', Math.max(0, -c) * (0.75 + run * 0.95) * k + 0.05); this.set('shinR', Math.max(0, c) * (0.75 + run * 0.95) * k + 0.05); this.set('armL', a * st * 1.02, 0, out); this.set('armR', -a * st * 1.02, 0, -out); this.set('foreL', -0.32 - run * 1.15); this.set('foreR', -0.32 - run * 1.15);
      this.set('hips', 0, a * 0.1); this.set('chest', 0.06 + run * 0.16, -a * 0.17); this.set('head', -0.04 - run * 0.12, a * 0.07); this.lift = Math.abs(c) * (0.022 + run * 0.045) * k; this.set('tail', 0.4 + run * 0.7 + s(t * 11) * 0.09); this.set('prop', -0.25 - run * 0.35, 0, s(t * 3) * 0.1);
    } else if (mood === 'caught') { this.aim('armL', 0.55, 1, 0.05); this.aim('armR', -0.55, 1, 0.05); this.set('foreL', 0, 0, 0.35 + s(t * 7) * 0.05); this.set('foreR', 0, 0, -0.35 - s(t * 7) * 0.05); this.set('head', 0.12, s(t * 2.2) * 0.24); }
    else if (mood === 'cheer') { const j = Math.max(0, s(t * 6.4)); this.lift = j * 0.22; this.aim('armL', 0.42, 1, 0.1); this.aim('armR', -0.42, 1, 0.1); this.set('foreL', 0, 0, s(t * 12.8) * 0.3); this.set('foreR', 0, 0, -s(t * 12.8) * 0.3); this.set('legL', -0.25 * j); this.set('legR', 0.2 * j); this.set('shinL', 0.5 * j); this.set('shinR', 0.3 * j); this.set('head', -0.2); }
    else if (mood === 'crouch') { this.lift = -0.2; this.set('legL', -1.25); this.set('legR', -1.05); this.set('shinL', 1.75); this.set('shinR', 1.6); this.set('chest', 0.42 + br * 0.02); this.set('head', -0.34, s(t * 0.8) * 0.55); this.set('armL', -0.55, 0, 0.1); this.set('armR', -0.55, 0, -0.1); this.set('foreL', -0.7); this.set('foreR', -0.7); }
    if (mood === 'ghost') { this.lift += 0.16 + s(t * 1.7) * 0.05; this.set('legL', 0.3); this.set('legR', 0.42); this.set('shinL', 0.5); this.set('shinR', 0.6); }
    if (this.look.shoes === 'hover' && em !== 'sleep') this.lift += 0.075 + s(t * 2.4) * 0.018;
    this.spin = turn; this.settle(dt);
  }
  private settle(dt: number): void { const k = 1 - Math.exp(-dt * 13); for (const b of BONES) this.bones[b].quaternion.slerp(this.goal[b], k); this.y += (this.lift - this.y) * k; this.bones.root.position.y = this.y; if (this.spin) this.bones.root.rotation.y = this.spin; }
  private emote(e: string, t: number): number {
    const s = Math.sin, both = (x: number, y: number, z: number): void => { this.aim('armL', x, y, z); this.aim('armR', -x, y, z); };
    switch (e) {
      case 'wave': this.aim('armR', -0.6, 0.9, 0.12); this.set('foreR', 0, 0, -0.1 + s(t * 9) * 0.5); this.set('head', 0, 0, -0.1); break;
      case 'shh': this.aim('armR', 0.12, 0.05, 1); this.goal.foreR.setFromUnitVectors(DOWN, V.set(0.62, 0.45, 0.62).normalize()).premultiply(this.goal.armR.clone().invert()); this.set('chest', 0.12); this.set('head', 0.05, 0.1 + s(t * 1.5) * 0.12); break;
      case 'point': this.aim('armR', -0.05, 0.05, 1); this.set('foreR', 0); this.set('chest', 0.05, 0.25); this.set('head', 0, -0.05); break;
      case 'shrug': { const u = Math.max(0, s(t * 2.6)); this.set('armL', -0.25, 0, 0.35 + u * 0.2); this.set('armR', -0.25, 0, -0.35 - u * 0.2); this.set('foreL', -1.2, 0, 1.0); this.set('foreR', -1.2, 0, -1.0); this.set('head', 0.05, 0, 0.18 * u); break; }
      case 'clap': { const u = Math.abs(s(t * 8)); this.aim('armL', -0.22 + u * 0.4, -0.35, 0.9); this.aim('armR', 0.22 - u * 0.4, -0.35, 0.9); this.set('foreL', -0.45, 0, -0.55); this.set('foreR', -0.45, 0, 0.55); this.lift = u * 0.02; break; }
      case 'laugh': { const u = s(t * 16); this.set('chest', -0.16 + u * 0.035); this.set('head', -0.3 + u * 0.05); this.set('armL', -0.35, 0, -0.08); this.set('armR', -0.35, 0, 0.08); this.set('foreL', -1.55, 0, -0.5); this.set('foreR', -1.55, 0, 0.5); this.lift = Math.abs(u) * 0.012; break; }
      case 'sleep': this.set('root', -Math.PI / 2 + 0.05); this.lift = 0.2; this.set('legL', -0.1, 0, 0.1); this.set('legR', -0.35, 0, -0.1); this.set('shinR', 0.6); this.aim('armL', 0.75, 0.65, -0.2); this.set('foreL', 0, 0, 1.9); this.set('chest', s(t * 1.4) * 0.05); this.set('head', -0.1, 0.25); break;
      case 'flex': { const u = s(t * 4) * 0.12; this.aim('armL', 1, 0.12, 0.1); this.aim('armR', -1, 0.12, 0.1); this.set('foreL', 0, 0, 1.6 + u); this.set('foreR', 0, 0, -1.6 - u); this.set('chest', -0.06, s(t * 2) * 0.14); break; }
      case 'spin': both(1, 0.1, 0); this.lift = Math.abs(s(t * 4.5)) * 0.14; this.set('legR', 0.5); this.set('shinR', 0.9); return t * 9;
      case 'dance': { const a = s(t * 6), b = s(t * 12); this.set('hips', 0, a * 0.24, a * 0.13); this.set('chest', 0.04, -a * 0.3, -a * 0.16); this.set('head', b * 0.05, a * 0.2, a * 0.08); this.aim('armL', 0.7, a * 0.9, 0.5); this.aim('armR', -0.7, -a * 0.9, 0.5); this.set('foreL', -0.9); this.set('foreR', -0.9); this.set('legL', -0.14 - Math.max(0, a) * 0.42, 0, 0.1); this.set('shinL', 0.28 + Math.max(0, a) * 0.6); this.set('legR', -0.14 - Math.max(0, -a) * 0.42, 0, -0.1); this.set('shinR', 0.28 + Math.max(0, -a) * 0.6); this.lift = -0.03 + Math.abs(b) * 0.03; break; }
      case 'robot': { const q = Math.floor(t * 2.6), r = (n: number): number => (((q * n) % 5) - 2) / 2; this.set('chest', 0, r(3) * 0.5); this.set('head', 0, -r(2) * 0.6, r(4) * 0.12); this.set('armL', -0.8 + r(2) * 0.8, 0, 0.12); this.set('armR', -0.8 + r(3) * 0.8, 0, -0.12); this.set('foreL', -1.5); this.set('foreR', -1.5); break; }
      case 'float': this.lift = 0.3 + s(t * 1.8) * 0.05; this.aim('legL', 0.75, -0.18, 0.7); this.aim('legR', -0.75, -0.18, 0.7); this.set('shinL', 1.9, 0, -0.95); this.set('shinR', 1.9, 0, 0.95); this.set('armL', -0.5, 0, 0.42); this.set('armR', -0.5, 0, -0.42); this.set('foreL', -0.75); this.set('foreR', -0.75); this.set('head', 0.1); break;
      default: this.aim('armR', -0.6, 0.9, 0.12);
    }
    return 0;
  }
}
/** Light that suits every scene. */
export function lights(scene: T.Object3D, k = 1): void { scene.add(new T.HemisphereLight('#f6fff4', '#6b7a80', 2.35 * k)); const d = new T.DirectionalLight('#fff4dd', 2.3 * k); d.position.set(3, 6, 5); scene.add(d); }
