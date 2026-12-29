import type { PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import type { View } from './body.ts';
import type { Shot } from './head.ts';

/** What the guide on screen needs to know about each moment of a scan. Nothing here draws or talks. */

/* ---------- face ---------- */
/** Where to look, as turn and tilt in degrees. The first one is straight ahead. */
export const LOOKS: readonly (readonly [number, number])[] = [[0, 0], [33, 0], [25, 11], [0, 16], [-25, 11], [-33, 0], [-25, -11], [0, -15], [25, -11]];
export interface FaceNow { yaw: number; pitch: number; size: number; x: number; y: number; blink: number; jaw: number }
export function faceNow(r: { faceLandmarks: { x: number; y: number; z: number }[][]; facialTransformationMatrixes: { data: number[] }[]; faceBlendshapes: { categories: { categoryName: string; score: number }[] }[] }, w: number, h: number): FaceNow | null {
  const l = r.faceLandmarks[0], m = r.facialTransformationMatrixes[0]?.data; if (!l || !m) return null; const b = (n: string): number => r.faceBlendshapes[0]?.categories.find((c) => c.categoryName === n)?.score ?? 0; let lo = 1, hi = 0, x = 0, y = 0; for (const p of l) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); x += p.x / l.length; y += p.y / l.length; }
  return { yaw: Math.atan2(m[8]!, m[10]!) * 57.3, pitch: Math.asin(Math.max(-1, Math.min(1, -m[9]! / Math.hypot(m[8]!, m[9]!, m[10]!)))) * 57.3, size: ((hi - lo) * h) / Math.min(w * 1.33, h), x, y, blink: Math.max(b('eyeBlinkLeft'), b('eyeBlinkRight')), jaw: b('jawOpen') };
}
/** Which of the looks this moment serves for, and how well: 0 is perfect and more than 1 is of no use. */
export function served(f: FaceNow): { k: number; d: number } { let k = 0, d = 9; LOOKS.forEach(([y, p], i) => { const e = Math.hypot((f.yaw - y) / (i ? 11 : 8), (f.pitch - p) / (i ? 8 : 7)); if (e < d) { d = e; k = i; } }); return { k, d }; }
export type FaceHint = 'none' | 'near' | 'far' | 'center' | 'eyes' | 'mouth' | 'dark' | 'front' | 'turn' | null;
export function faceHint(f: FaceNow | null, light: number, first: boolean): FaceHint { if (!f) return 'none'; if (light < 45) return 'dark'; if (f.size < 0.4) return 'near'; if (f.size > 0.86) return 'far'; if (Math.abs(f.x - 0.5) > 0.17 || Math.abs(f.y - 0.5) > 0.17) return 'center'; if (f.blink > 0.55 && Math.abs(f.pitch) < 12) return 'eyes'; if (f.jaw > 0.32) return 'mouth'; return first ? 'front' : 'turn'; }
export const facePoints = (l: { x: number; y: number; z: number }[]): Float32Array => { const p = new Float32Array(478 * 3); l.slice(0, 478).forEach((q, i) => p.set([q.x, q.y, q.z], i * 3)); return p; };
export type { Shot };

/* ---------- body ---------- */
export const BINS = 24; const TAU = Math.PI * 2, wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export interface BodyNow { /** Turn as the model sees it. It sometimes takes the back for the front. */ yaw: number; tall: number; top: number; foot: number; x: number; seen: number; arms: number }
export function bodyNow(r: Pick<PoseLandmarkerResult, 'landmarks' | 'worldLandmarks'>): BodyNow | null {
  const l = r.landmarks[0], w = r.worldLandmarks[0]; if (!l || !w) return null; const v = (...i: number[]): number => Math.min(...i.map((k) => l[k]!.visibility ?? 0)), dx = w[11]!.x - w[12]!.x + w[23]!.x - w[24]!.x, dz = w[11]!.z - w[12]!.z + w[23]!.z - w[24]!.z, top = Math.min(l[0]!.y, l[7]!.y, l[8]!.y), foot = Math.max(l[27]!.y, l[28]!.y, l[31]!.y, l[32]!.y), out = (s: number, e: number, h: number): number => Math.abs(w[e]!.x - w[s]!.x) - 0.2 * Math.abs(w[h]!.x - w[s]!.x);
  return { yaw: Math.atan2(dz, dx), tall: foot - top, top, foot, x: (l[11]!.x + l[12]!.x + l[23]!.x + l[24]!.x) / 4, seen: Math.min(Math.max(v(11), v(12)), Math.max(v(23), v(24)), Math.max(v(27), v(28))), arms: Math.min(out(11, 15, 23), out(12, 16, 24)) };
}
export type BodyHint = 'none' | 'feet' | 'head' | 'near' | 'far' | 'center' | 'arms' | 'front' | null;
export function bodyHint(b: BodyNow | null): BodyHint { if (!b || b.seen < 0.45) return 'none'; if (b.foot > 0.985) return 'feet'; if (b.top < 0.045) return 'head'; if (b.tall < 0.5) return 'near'; if (b.tall > 0.88) return 'far'; if (Math.abs(b.x - 0.5) > 0.16) return 'center'; if (Math.abs(b.yaw) > 0.5) return 'front'; if (b.arms < 0.1) return 'arms'; return null; }

/** Follows the turn of a person, who starts by looking at the camera, and says which pictures are worth keeping. */
export class Spin {
  yaw = 0; speed = 0; private t = 0; private best = new Array<number>(BINS).fill(9); done = 0; turned = 0;
  /** `flip`: the model has swapped left and right, so its joints must be swapped back. `bin`: keep this picture there. */
  add(b: BodyNow, now: number): { bin: number | null; flip: boolean; yaw: number } {
    const dt = this.t ? Math.min(0.6, (now - this.t) / 1000) : 0; this.t = now; const guess = this.yaw + this.speed * dt, a = wrap(b.yaw - guess), c = wrap(b.yaw + Math.PI - guess), flip = Math.abs(c) < Math.abs(a) && Math.abs(a) > 1.9, e = flip ? c : a; if (Math.abs(e) > 0.9) return { bin: null, flip, yaw: this.yaw };
    const was = this.yaw; this.yaw = guess + e * 0.45; if (dt) this.speed = Math.max(-1.6, Math.min(1.6, this.speed * 0.8 + ((this.yaw - was) / dt) * 0.2)); this.turned = Math.max(this.turned, Math.abs(this.yaw)); const step = TAU / BINS, at = ((this.yaw % TAU) + TAU) % TAU, bin = Math.round(at / step) % BINS, off = Math.abs(wrap(at - bin * step)) / (step / 2) + Math.abs(this.speed) * 0.4 + (1 - Math.min(1, b.seen)) * 0.5;
    if (off > 1.5 || off >= this.best[bin]! - 0.12) return { bin: null, flip, yaw: this.yaw }; if (this.best[bin]! > 8) this.done++; this.best[bin] = off; return { bin, flip, yaw: this.yaw };
  }
  has(k: number): boolean { return this.best[k]! < 8; }
}
/** Joints of the left side for those of the right and the other way round. */
const PAIR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
/** Cuts the person out of a picture, no taller than `max` pixels. */
export function cut(src: CanvasImageSource, w: number, h: number, r: Pick<PoseLandmarkerResult, 'landmarks'>, conf: Float32Array, mw: number, mh: number, flip: boolean, yaw: number, max = 640): View | null {
  const l = r.landmarks[0]; if (!l) return null; let x0 = mw, x1 = 0, y0 = mh, y1 = 0; for (let y = 0; y < mh; y += 2) for (let x = 0; x < mw; x += 2) if (conf[y * mw + x]! > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 - x0 < mw * 0.05 || y1 - y0 < mh * 0.3) return null;
  const px = Math.max(4, (x1 - x0) * 0.08), py = (y1 - y0) * 0.03, a = Math.max(0, (x0 - px) / mw), b = Math.min(1, (x1 + px) / mw), t = Math.max(0, (y0 - py) / mh), d = Math.min(1, (y1 + py) / mh), cw = (b - a) * w, ch = (d - t) * h, k = Math.min(1, max / ch), iw = Math.max(8, Math.round((cw * k) / 2) * 2), ih = Math.max(8, Math.round((ch * k) / 2) * 2), c = document.createElement('canvas'); c.width = iw; c.height = ih; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(src, a * w, t * h, cw, ch, 0, 0, iw, ih);
  const nw = iw / 2, nh = ih / 2, mask = new Uint8Array(nw * nh); for (let y = 0; y < nh; y++) { const my = Math.min(mh - 1, Math.floor((t + ((y + 0.5) / nh) * (d - t)) * mh)); for (let x = 0; x < nw; x++) mask[y * nw + x] = 255 * conf[my * mw + Math.min(mw - 1, Math.floor((a + ((x + 0.5) / nw) * (b - a)) * mw))]!; }
  const pts = new Float32Array(99); for (let i = 0; i < 33; i++) { const p = l[flip ? PAIR[i]! : i]!; pts.set([((p.x - a) / (b - a)) * iw, ((p.y - t) / (d - t)) * ih, p.visibility ?? 0], i * 3); } return { img: g.getImageData(0, 0, iw, ih).data, iw, ih, mask, mw: nw, mh: nh, pts, yaw };
}
/** Average light of a picture, from 0 to 255. */
export function lightOf(c: HTMLCanvasElement | HTMLVideoElement, box: readonly [number, number, number, number], tmp: HTMLCanvasElement): number { tmp.width = tmp.height = 24; const g = tmp.getContext('2d', { willReadFrequently: true })!, [x, y, w, h] = box; g.drawImage(c, x, y, Math.max(1, w), Math.max(1, h), 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!; return s / 576; }
