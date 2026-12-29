/**
 * A 3D scan as it travels: positions in 16 bits, one colour per vertex and, for whole bodies, two
 * bones per vertex. Scans come from other players, so decoding checks every number.
 */
export interface Scan { kind: 'head' | 'body'; pos: Float32Array; col: Uint8Array; idx: Uint32Array; si?: Uint8Array; sw?: Uint8Array }
const MAX_V = 60_000, MAX_I = 360_000, HEAD = 40;
const pipe = async (b: Uint8Array, t: CompressionStream | DecompressionStream, max: number): Promise<Uint8Array> => {
  const r = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader(), out: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > max) { void r.cancel(); throw new Error('scan too big'); } out.push(value); }
  const a = new Uint8Array(n); let o = 0; for (const x of out) { a.set(x, o); o += x.length; } return a;
};
export async function encodeScan(s: Scan): Promise<Uint8Array> {
  const n = s.pos.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < s.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, s.pos[i]!); hi[k] = Math.max(hi[k]!, s.pos[i]!); }
  const body = s.kind === 'body' && s.si && s.sw, raw = new Uint8Array(n * 6 + n * 3 + (body ? n * 3 : 0) + s.idx.length * 4), q = new Uint16Array(raw.buffer, 0, n * 3);
  for (let i = 0; i < s.pos.length; i++) { const k = i % 3; q[i] = Math.round(((s.pos[i]! - lo[k]!) / Math.max(1e-6, hi[k]! - lo[k]!)) * 65535); }
  raw.set(s.col.subarray(0, n * 3), n * 6); let o = n * 9; if (body) { for (let i = 0; i < n; i++) { raw[o++] = s.si![i * 2]!; raw[o++] = s.si![i * 2 + 1]!; raw[o++] = s.sw![i]!; } }
  const d = new DataView(raw.buffer); for (let i = 0; i < s.idx.length; i++) d.setUint32(o + i * 4, s.idx[i]!, true);
  const z = await pipe(raw, new CompressionStream('deflate'), 1e9), out = new Uint8Array(HEAD + z.length), h = new DataView(out.buffer);
  out.set([83, 71, 83, 49, s.kind === 'body' ? 1 : 0, body ? 1 : 0]); h.setUint32(8, n, true); h.setUint32(12, s.idx.length, true); for (let k = 0; k < 3; k++) { h.setFloat32(16 + k * 4, lo[k]!, true); h.setFloat32(28 + k * 4, hi[k]!, true); } out.set(z, HEAD); return out;
}
export async function decodeScan(b: ArrayBuffer): Promise<Scan> {
  const u = new Uint8Array(b), h = new DataView(b); if (u.length < HEAD || u[0] !== 83 || u[1] !== 71 || u[2] !== 83 || u[3] !== 49) throw new Error('not a scan');
  const kind = u[4] === 1 ? 'body' : 'head', body = u[5] === 1, n = h.getUint32(8, true), m = h.getUint32(12, true); if (!n || n > MAX_V || !m || m > MAX_I || m % 3) throw new Error('bad scan size');
  const lo = [0, 1, 2].map((k) => h.getFloat32(16 + k * 4, true)), hi = [0, 1, 2].map((k) => h.getFloat32(28 + k * 4, true)); if (![...lo, ...hi].every((v) => Number.isFinite(v) && Math.abs(v) < 10)) throw new Error('bad scan bounds');
  const want = n * 9 + (body ? n * 3 : 0) + m * 4, raw = await pipe(u.subarray(HEAD), new DecompressionStream('deflate'), want); if (raw.length !== want) throw new Error('bad scan data');
  const d = new DataView(raw.buffer, raw.byteOffset), pos = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) { const k = i % 3; pos[i] = lo[k]! + (d.getUint16(i * 2, true) / 65535) * (hi[k]! - lo[k]!); }
  const col = raw.slice(n * 6, n * 9); let o = n * 9, si: Uint8Array | undefined, sw: Uint8Array | undefined; if (body) { si = new Uint8Array(n * 2); sw = new Uint8Array(n); for (let i = 0; i < n; i++) { si[i * 2] = Math.min(14, raw[o++]!); si[i * 2 + 1] = Math.min(14, raw[o++]!); sw[i] = raw[o++]!; } }
  const idx = new Uint32Array(m); for (let i = 0; i < m; i++) { const v = d.getUint32(o + i * 4, true); if (v >= n) throw new Error('bad scan index'); idx[i] = v; }
  return { kind, pos, col, idx, ...(si && { si }), ...(sw && { sw }) };
}

/** A lighter copy, for characters that are small on screen: points closer than `cell` become one. */
export function lighter(s: Scan, cell: number): Scan {
  const n = s.pos.length / 3, id = new Map<number, number>(), to = new Uint32Array(n), acc: number[] = [], col: number[] = [], cnt: number[] = [], first: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = Math.floor(s.pos[i * 3]! / cell) + 2048, y = Math.floor(s.pos[i * 3 + 1]! / cell) + 2048, z = Math.floor(s.pos[i * 3 + 2]! / cell) + 2048, k = (x * 4096 + y) * 4096 + z; let c = id.get(k); if (c == null) { c = cnt.length; id.set(k, c); cnt.push(0); acc.push(0, 0, 0); col.push(0, 0, 0); first.push(i); }
    to[i] = c; cnt[c]!++; for (let a = 0; a < 3; a++) { acc[c * 3 + a]! += s.pos[i * 3 + a]!; col[c * 3 + a]! += s.col[i * 3 + a]!; }
  }
  const idx: number[] = [], had = new Set<number>(), m = cnt.length; for (let i = 0; i < s.idx.length; i += 3) { const a = to[s.idx[i]!]!, b = to[s.idx[i + 1]!]!, c = to[s.idx[i + 2]!]!; if (a === b || b === c || a === c) continue; const lo = Math.min(a, b, c), key = (lo === a ? [a, b, c] : lo === b ? [b, c, a] : [c, a, b]).reduce((h, v) => h * 60000 + v, 0); if (had.has(key)) continue; had.add(key); idx.push(a, b, c); }
  const out: Scan = { kind: s.kind, pos: Float32Array.from(acc, (v, i) => v / cnt[Math.floor(i / 3)]!), col: Uint8Array.from(col, (v, i) => v / cnt[Math.floor(i / 3)]!), idx: Uint32Array.from(idx) };
  if (s.si && s.sw) { out.si = new Uint8Array(m * 2); out.sw = new Uint8Array(m); first.forEach((f, i) => { out.si![i * 2] = s.si![f * 2]!; out.si![i * 2 + 1] = s.si![f * 2 + 1]!; out.sw![i] = s.sw![f]!; }); } return out;
}
