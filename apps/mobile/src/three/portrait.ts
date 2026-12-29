import * as T from 'three';
import { cleanLook, DEFAULT_LOOK, type Look } from '@sigilo/core';
import { Avatar, getScan, lights, lookKey } from './avatar.ts';

/** Pictures of characters, drawn once per look and framing with a single hidden renderer. */
export type Cut = 'face' | 'top' | 'legs' | 'feet' | 'back' | 'full';
const N = 192, done = new Map<string, string>(), waiting = new Map<string, Promise<string>>(); let r: T.WebGLRenderer | null = null, line: Promise<unknown> = Promise.resolve();
const idle = (): Promise<void> => new Promise((ok) => { if ('requestIdleCallback' in window) requestIdleCallback(() => ok(), { timeout: 250 }); else setTimeout(ok, 16); });
async function draw(l: Look, cut: Cut): Promise<string> {
  if (l.scan) await getScan(l.scan); await idle(); if (r?.getContext().isContextLost()) { r.dispose(); r = null; } r ??= new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); r.setPixelRatio(1); r.setSize(N, N, false);
  const s = new T.Scene(), a = new Avatar({ ...l, aura: 'none' }), c = new T.PerspectiveCamera(22, 1, 0.1, 20); lights(s); s.add(a.group); a.group.rotation.y = cut === 'back' ? Math.PI + 0.5 : cut === 'face' ? 0.3 : 0.45; if (l.scan) await Promise.resolve(); for (let i = 0; i < 14; i++) a.update(0.1); const h = a.height, [y, d] = { face: [h - 0.33, 2.75], top: [h - 0.76, 2.9], legs: [0.5, 2.7], feet: [0.17, 1.75], back: [h - 0.72, 3.7], full: [h / 2, 5.1] }[cut]; c.position.set(0, y! + d! * 0.035, d!); c.lookAt(0, y!, 0);
  r.render(s, c); const blob = await new Promise<Blob | null>((ok) => r!.domElement.toBlob(ok, 'image/webp', 0.9)); a.dispose(); if (r!.getContext().isContextLost()) throw new Error('lost'); return blob ? URL.createObjectURL(blob) : '';
}
export const portraitNow = (look: unknown): string | null => done.get(lookKey(cleanLook(look ?? DEFAULT_LOOK))) ?? null;
export function portrait(look: unknown, cut: Cut = 'face'): Promise<string> {
  const l = cleanLook(look ?? DEFAULT_LOOK), k = cut === 'face' ? lookKey(l) : `${cut}:${lookKey(l)}`, had = done.get(k); if (had) return Promise.resolve(had); const w = waiting.get(k); if (w) return w;
  const p = line.then(() => draw(l, cut)).then((u) => { done.set(k, u); waiting.delete(k); if (done.size > 400) { const [o, v] = done.entries().next().value!; done.delete(o); URL.revokeObjectURL(v); } return u; }, () => { waiting.delete(k); return ''; }); line = p; waiting.set(k, p); return p;
}
