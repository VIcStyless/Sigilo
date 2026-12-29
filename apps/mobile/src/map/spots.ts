import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { bounds, dist, edge, type LngLat, type Shape } from '@sigilo/core';
import { TILES } from './style.ts';

/**
 * Places where people can really walk, taken from the footpaths, squares and quiet streets of the
 * map. Coins, crates and objectives land there and not inside a building or on a motorway.
 */
const Z = 14, N = 2 ** Z; let tpl: Promise<string> | null = null;
const tx = (lng: number): number => Math.floor(((lng + 180) / 360) * N), ty = (lat: number): number => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N); };
const WALK: Record<string, number> = { path: 1, track: 0.7, minor: 0.45, service: 0.25 }, BAD = new Set(['cycleway', 'platform', 'corridor', 'bridleway', 'driveway', 'parking_aisle', 'drive-through']);
export async function walkable(area: Shape, max = 400): Promise<LngLat[]> {
  tpl ??= fetch(`${TILES}/planet`).then(async (r) => ((await r.json()) as { tiles: string[] }).tiles[0]!); tpl.catch(() => { tpl = null; }); const url = await tpl, [a, b] = bounds(area), list: [number, number][] = [];
  for (let x = tx(a[0]); x <= tx(b[0]); x++) for (let y = ty(b[1]); y <= ty(a[1]); y++) list.push([x, y]);
  // A huge zone does not need every tile: a sample gives more than enough places.
  while (list.length > 24) list.splice(Math.floor(Math.random() * list.length), 1); const out: LngLat[] = [];
  await Promise.all(list.map(async ([x, y]) => {
    const r = await fetch(url.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y)), { signal: AbortSignal.timeout(12_000) }).catch(() => null); if (!r?.ok) return; const layer = new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))).layers.transportation; if (!layer) return;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i), p = f.properties, w = WALK[String(p.class)]; if (!w || f.type !== 2 || BAD.has(String(p.subclass)) || BAD.has(String(p.service)) || p.brunnel === 'tunnel' || p.access === 'no' || p.access === 'private') continue; const g = f.toGeoJSON(x, y, Z).geometry; const lines = (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) as LngLat[][];
      for (const l of lines) for (let j = 1, carry = Math.random() * 25; j < l.length; j++) { const p0 = l[j - 1]!, p1 = l[j]!, d = dist(p0, p1); for (; carry < d; carry += 25 / w) { const k = carry / d, q: LngLat = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k]; if (edge(area, q) < -6) out.push([Number(q[0].toFixed(6)), Number(q[1].toFixed(6))]); } carry -= d; }
    }
  }));
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  const keep: LngLat[] = []; for (const p of out) { if (keep.length >= max) break; if (keep.length > 150 || keep.every((q) => dist(p, q) > 12)) keep.push(p); } return keep;
}
