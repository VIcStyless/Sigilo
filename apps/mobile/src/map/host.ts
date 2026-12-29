import type { LngLat } from '@sigilo/core';
import { load, save } from '../lib/native.ts';
import { getLang } from '../lib/i18n.ts';
import { picture } from '../lib/shots.ts';
import type { Prefs } from '../lib/store.ts';
import { Stage } from './stage.ts';
import type { MapLook } from './style.ts';

/** One map lives behind every screen, so moving around the app never loads it again. */
let s: Stage | null = null; const waiting: ((s: Stage) => void)[] = [];
export const DEMO: LngLat = [2.1874, 41.3881];
export const stage = (): Stage | null => s;
/** Runs now, or as soon as there is a map. */
export function withStage(f: (s: Stage) => void): void { if (s) f(s); else waiting.push(f); }
export const lookOf = (p: Prefs): MapLook => ({ theme: p.theme, buildings: p.map3d, relief: p.relief, photo: p.photo, lang: getLang() });
/** `lost` runs when the map has gone blank for good. */
export function mountStage(box: HTMLElement, p: Prefs, lost: () => void): () => void {
  s = new Stage(box, lookOf(p), DEMO); s.onLost = lost; s.saver = p.saver; s.calm = p.calm; s.photo = picture; for (const f of waiting.splice(0)) f(s);
  if (import.meta.env.DEV) (window as unknown as { __stage: Stage }).__stage = s;
  return () => { s?.destroy(); s = null; };
}
/** Last place seen, kept only on this phone, so the map opens where you live. */
let at: LngLat | null = null;
export const lastAt = (): LngLat | null => at;
export async function loadAt(): Promise<void> { try { const v = JSON.parse((await load('at')) ?? 'null') as LngLat | null; if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) at = v; } catch { /* starts empty */ } }
export function rememberAt(p: LngLat): void { at = [Number(p[0].toFixed(4)), Number(p[1].toFixed(4))]; void save('at', JSON.stringify(at)); }
