/** Contact sheet of characters, to check cosmetics by eye. Not part of the app. */
import * as T from 'three';
import { cosmeticsOf, DEFAULT_LOOK, starterLook, type Look, type Slot } from '@sigilo/core';
import { Avatar, lights, type Move } from '../src/three/avatar.ts';

const q = new URLSearchParams(location.search), slot = q.get('slot') as Slot | 'start' | 'pose', back = q.has('back'), W = 1280, cols = Number(q.get('cols') ?? 7), close = q.has('head');
const base = { ...DEFAULT_LOOK, hair: q.get('hair') ?? 'short', topC: 8, accC: 12 } as Look;
const items: { look: Look; name: string; mv?: Move }[] = slot === 'start' ? Array.from({ length: 21 }, (_, i) => ({ look: starterLook(`seed${i}`), name: `${i}` }))
  : slot === 'pose' ? [{ mv: {} }, { mv: { speed: 1.4 } }, { mv: { speed: 4 } }, { mv: { mood: 'caught' as const } }, { mv: { mood: 'cheer' as const } }, { mv: { mood: 'crouch' as const } }, { mv: { mood: 'ghost' as const } }, ...cosmeticsOf('emote').map((c) => ({ mv: { emote: c.id.slice(6) } }))].map((x, i) => ({ look: starterLook(`p${i}`), name: x.mv.emote ?? ('mood' in x.mv ? x.mv.mood : 'speed' in x.mv ? `v${x.mv.speed}` : 'idle') ?? '', mv: x.mv }))
  : cosmeticsOf(slot).map((c, i) => ({ look: { ...base, ...(q.has('mix') && starterLook(`m${i}`)), [slot]: c.id.slice(slot.length + 1) } as Look, name: c.id }));
const rows = Math.ceil(items.length / cols), cw = W / cols, ch = cw * (close ? 1 : 1.45), H = rows * ch, r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W, H); document.body.append(r.domElement); r.setClearColor('#16211e');
r.setScissorTest(true); let tris = 0;
items.forEach((it, i) => {
  const s = new T.Scene(), a = new Avatar(it.look), c = new T.PerspectiveCamera(24, cw / ch, 0.1, 50); lights(s); s.add(a.group); a.group.rotation.y = back ? Math.PI - 0.5 : 0.42; for (let k = 0; k < 70; k++) a.update(1 / 30, it.mv);
  if (close) { c.position.set(0, 1.42, 2.6); c.lookAt(0, 1.4, 0); } else { c.position.set(0, 1.35, 6.2); c.lookAt(0, 1.02, 0); }
  const x = (i % cols) * cw, y = H - (Math.floor(i / cols) + 1) * ch; r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, c); tris += r.info.render.triangles;
  const l = document.createElement('div'); l.textContent = it.name; l.style.cssText = `position:absolute;left:${x + 6}px;top:${Math.floor(i / cols) * ch + 4}px;color:#c6ff3d;font:12px monospace`; document.body.append(l);
});
document.title = `done ${Math.round(tris / items.length)}`;
