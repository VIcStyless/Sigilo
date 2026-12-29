import { dest, starterLook, type LngLat, type Look } from '@sigilo/core';
import type { World } from '../map/stage.ts';
import { DEMO } from '../map/host.ts';

/** A small endless chase for the front page, drawn by the same stage as the real matches. */
const who: [string, Partial<Look>, string, number, number, number][] = [['Vega', { head: 'cone', trail: 'dots' }, '#7fe7ff', 38, 0, 1], ['Nil', { back: 'cape' }, '#7fe7ff', 62, 130, -0.8], ['Olmo', { aura: 'fly' }, '#ff6a48', 26, 205, 1.25], ['Kira', { head: 'fox', trail: 'neon' }, '#7fe7ff', 80, 260, 0.7], ['Bruno', {}, '#ff6a48', 70, 40, -0.9]];
const looks = who.map(([n, x]) => ({ ...starterLook(`demo-${n}`), ...x })), coins = Array.from({ length: 10 }, (_, i): LngLat => dest(DEMO, i * 47, 24 + (i % 5) * 14));
export function demoWorld(ms: number): World {
  const t = ms / 1000, at = (i: number, s: number): LngLat => { const [, , , r, a, v] = who[i]!; return dest(DEMO, a + s * v * 4 + 12 * Math.sin(s * 0.13 + i), r + 9 * Math.sin(s * 0.21 + i * 2)); };
  return { clock: () => ms, reach: null, lines: [], zone: { now: { kind: 'circle', c: DEMO, r: 125 }, next: null, moving: false, at: 0, endAt: 0, alert: false }, bodies: who.map(([name, , color], i) => ({ id: name, at: at(i, t), look: looks[i], name, color, mood: 'idle' as const, hdg: null })), things: coins.map((c, i) => ({ id: `c${i}`, k: 'coin' as const, at: c, r: 8 })), marks: [{ id: `p${Math.floor(t / 14)}`, kind: 'noise', at: at(Math.floor(t / 14) % 4, Math.floor(t / 14) * 14), r: 16, color: '#ffb648' }] };
}
