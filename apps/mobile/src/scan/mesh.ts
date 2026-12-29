/** Small tools shared by the head and the body scan. */
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const ease = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Direction every point of the surface looks at. */
export function normals(pos: ArrayLike<number>, tri: ArrayLike<number>): Float32Array {
  const n = pos.length / 3, out = new Float32Array(n * 3); for (let i = 0; i < tri.length; i += 3) { const a = tri[i]! * 3, b = tri[i + 1]! * 3, c = tri[i + 2]! * 3, ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!, vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { out[v]! += x; out[v + 1]! += y; out[v + 2]! += z; } }
  for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1; out[i]! /= l; out[i + 1]! /= l; out[i + 2]! /= l; } return out;
}
/** The neighbours of every point: those of `i` are in `to`, from `at[i]` to `at[i + 1]`. */
export interface Links { at: Uint32Array; to: Uint32Array }
export function links(n: number, tri: ArrayLike<number>): Links {
  const at = new Uint32Array(n + 1); for (let i = 0; i < tri.length; i++) at[tri[i]! + 1]!++; for (let i = 0; i < n; i++) at[i + 1]! += at[i]!; const to = new Uint32Array(at[n]!), o = at.slice(0, n); for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) to[o[tri[i + k]!]!++] = tri[i + ((k + 1) % 3)]!; return { at, to };
}
/** Paints the points nobody saw with the colour of the nearest ones that somebody did. Returns how far each one was. */
export function grow(col: Float32Array, known: Uint8Array, l: Links): Int16Array {
  const n = known.length, far = new Int16Array(n).fill(-1); let edge: number[] = []; for (let i = 0; i < n; i++) if (known[i]) { far[i] = 0; edge.push(i); }
  for (let round = 1; edge.length && round < 400; round++) { const next: number[] = []; for (const i of edge) for (let e = l.at[i]!; e < l.at[i + 1]!; e++) { const j = l.to[e]!; if (far[j]! < 0) { far[j] = round; next.push(j); } } for (const j of next) { let r = 0, g = 0, b = 0, q = 0; for (let e = l.at[j]!; e < l.at[j + 1]!; e++) { const k = l.to[e]!; if (far[k]! >= 0 && far[k]! < round) { r += col[k * 3]!; g += col[k * 3 + 1]!; b += col[k * 3 + 2]!; q++; } } if (q) { col[j * 3] = r / q; col[j * 3 + 1] = g / q; col[j * 3 + 2] = b / q; } } edge = next; } return far;
}
/** Evens out a value per point among neighbours, only where `who` says so. */
export function blur(v: Float32Array, size: number, l: Links, who: ArrayLike<number> | null, times: number, k = 0.6): void {
  const n = l.at.length - 1; for (let r = 0; r < times; r++) for (let i = 0; i < n; i++) { if (who && !who[i]) continue; const a = l.at[i]!, b = l.at[i + 1]!; if (a === b) continue; for (let c = 0; c < size; c++) { let q = 0; for (let e = a; e < b; e++) q += v[l.to[e]! * size + c]!; v[i * size + c] = v[i * size + c]! * (1 - k) + (q / (b - a)) * k; } }
}
export type Rgb = [number, number, number];
export const middle = (col: ArrayLike<number>, ok: (i: number) => boolean): Rgb | null => { const l: Rgb[] = []; for (let i = 0; i * 3 < col.length; i += 2) if (ok(i)) l.push([col[i * 3]!, col[i * 3 + 1]!, col[i * 3 + 2]!]); l.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])); return l.length > 20 ? l[l.length >> 1]! : null; };

/** Turns a block of numbers into the surface where they change sign. Inside is positive. */
export function surface(f: Float32Array, nx: number, ny: number, nz: number): { pos: Float32Array; idx: Uint32Array } {
  const id = new Int32Array(f.length).fill(-1), pos: number[] = [], idx: number[] = [], sx = 1, sy = nx, sz = nx * ny, E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const, C = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0, i = y * sy + z * sz; x < nx - 1; x++, i++) {
    let m = 0; for (let c = 0; c < 8; c++) if (f[i + C[c]!]! > 0) m |= 1 << c; if (m === 0 || m === 255) continue; let px = 0, py = 0, pz = 0, q = 0;
    for (const [a, b] of E) { if (((m >> a) & 1) === ((m >> b) & 1)) continue; const va = f[i + C[a]!]!, vb = f[i + C[b]!]!, t = va / (va - vb); px += (a & 1) + ((b & 1) - (a & 1)) * t; py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; q++; }
    id[i] = pos.length / 3; pos.push(x + px / q, y + py / q, z + pz / q);
  }
  const S = [sx, sy, sz]; for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1, i = 1 + y * sy + z * sz; x < nx - 1; x++, i++) { const v = f[i]! > 0; for (let k = 0; k < 3; k++) { if (v === f[i + S[k]!]! > 0) continue; const u = S[(k + 1) % 3]!, w = S[(k + 2) % 3]!, a = id[i - u - w]!, b = id[i - w]!, c = id[i]!, d = id[i - u]!; if (v) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); } }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
/** Drops the loose bits: anything much smaller than the biggest piece. */
export function largest(n: number, idx: Uint32Array, keep = 0.08): Uint8Array {
  const up = Uint32Array.from({ length: n }, (_, i) => i), root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; }; for (let i = 0; i < idx.length; i += 3) { const a = root(idx[i]!); up[root(idx[i + 1]!)] = a; up[root(idx[i + 2]!)] = root(a); }
  const size = new Uint32Array(n); let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, ++size[root(i)]!); return Uint8Array.from({ length: n }, (_, i) => (size[root(i)]! >= top * keep ? 1 : 0));
}
