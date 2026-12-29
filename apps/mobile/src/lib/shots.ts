import type { Shots } from '@sigilo/core';
import { media } from './net.ts';

export const shotKey = (c?: Shots): string => (c ? `${c.back ?? ''}|${c.front ?? ''}` : '');
const load = async (id?: string): Promise<ImageBitmap | null> => { if (!id) return null; const r = await fetch(media(id)); return r.ok ? createImageBitmap(await r.blob()) : null; };
/** Everything a ping saw in one picture: the main camera and, when there are two, the other one in a corner. */
export async function picture(c: Shots): Promise<ImageBitmap | null> {
  const [a, b] = await Promise.all([load(c.back ?? c.front), load(c.back ? c.front : undefined)]); if (!a) { b?.close(); return null; }
  const k = Math.min(1, 560 / Math.max(a.width, a.height)), cv = document.createElement('canvas'), g = cv.getContext('2d')!, w = (cv.width = Math.round(a.width * k)), h = (cv.height = Math.round(a.height * k)); g.drawImage(a, 0, 0, w, h); a.close();
  if (b) { const q = (Math.min(w, h) * 0.38) / Math.max(b.width, b.height), iw = Math.max(b.width * q, 1), ih = Math.max(b.height * q, 1), x = w * 0.06, y = h - ih - h * 0.05; g.fillStyle = '#060a09'; g.fillRect(x - 5, y - 5, iw + 10, ih + 10); g.drawImage(b, x, y, iw, ih); b.close(); }
  return createImageBitmap(cv, { imageOrientation: 'flipY' }); // textures start at the bottom
}
