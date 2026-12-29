import { Compass, X as XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as T from 'three';
import { clamp, toXY, type View } from '@sigilo/core';
import { matchWorld, myAt } from '../../game/world.ts';
import { useCamera } from '../../lib/camera.ts';
import { askMotion } from '../../lib/gps.ts';
import { L, metres } from '../../lib/i18n.ts';
import { toast } from '../../lib/store.ts';
import { onBack } from '../../lib/native.ts';
import { onOrient } from '../../lib/orient.ts';
import { matchNow } from '../../lib/store.ts';
import { outline } from '../../map/stage.ts';
import { Avatar, lights } from '../../three/avatar.ts';
import { Particles } from '../../three/fx.ts';
import { beam, Disc, SHOW, thing, Wall } from '../../three/things.ts';
import { IB } from '../../ui/kit.tsx';
import { NoCam } from '../../ui/Qr.tsx';
import { XrayBtn, xrayLeft, XrayView } from './Xray.tsx';

/** What matters on the map, standing on the real street. Far things come closer so they can be seen. */
interface Item { g: T.Group; av: Avatar | null; disc: Disc | null; ray: T.Mesh | null; tag: HTMLDivElement; far: number; seen: number; mood?: string; bones?: string | null }
export function Ar({ v, onClose }: { v: View; onClose: () => void }): ReactNode {
  const { ref: vid, err } = useCamera('environment'), box = useRef<HTMLDivElement>(null), [lost, setLost] = useState(true), ref = useRef(v); ref.current = v; useEffect(() => onBack(() => { onClose(); return true; }), []);
  useEffect(() => { void askMotion(); }, []);
  useEffect(() => {
    const host = box.current!; let gl: T.WebGLRenderer; try { gl = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch { toast(L('El móvil no puede abrir esta vista ahora', 'Your phone cannot open this view now'), 'warn'); onClose(); return; }
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(60, 1, 0.1, 400), items = new Map<string, Item>(), ps = new Particles(400), wall = new Wall(); lights(scene); scene.add(ps.mesh, wall.mesh); gl.setPixelRatio(Math.min(devicePixelRatio, 2)); host.prepend(gl.domElement);
    // A phone's main camera sees about 69 degrees along its long side; cropping to the screen reduces it.
    const size = (): void => { const w = host.clientWidth, h = host.clientHeight, e = vid.current, long = e?.videoWidth ? Math.max(e.videoWidth, e.videoHeight) / Math.min(e.videoWidth, e.videoHeight) : 16 / 9, k = h > w ? Math.min(1, h / w / long) : 1 / long; gl.setSize(w, h); cam.aspect = w / h; cam.fov = (2 * Math.atan(Math.tan((69 * Math.PI) / 360) * k) * 180) / Math.PI; cam.updateProjectionMatrix(); }; size(); addEventListener('resize', size); vid.current?.addEventListener('loadedmetadata', size);
    const aim = new T.Quaternion(); let got = false; const off = onOrient((q) => { aim.copy(q); if (!got) { got = true; cam.quaternion.copy(q); setLost(false); } }); cam.position.set(0, 1.55, 0);
    const near = (d: number): number => (d < 25 ? d : 25 + Math.sqrt(d - 25) * 1.6), put = (id: string, at: [number, number], o: { name: string; color: string; look?: unknown; model?: string; ray?: boolean; r?: number; mood?: string; up?: number; bones?: string | null }): void => {
      const me = myAt(ref.current); if (!me) return; const p = toXY(me, at), d = Math.hypot(p.x, p.y); if (d > 1500) return; let i = items.get(id);
      if (!i) { i = { g: new T.Group(), av: null, disc: null, ray: null, tag: document.createElement('div'), far: d, seen: 0 }; i.tag.className = 'tag'; i.tag.style.setProperty('--c', o.color); host.append(i.tag); if (o.look) { i.av = new Avatar(o.look, { quality: 0.8 }); i.g.add(i.av.group); } else if (o.model) i.g.add(thing(o.model)); if (o.r) { i.disc = new Disc('ring', o.color, 0.8); scene.add(i.disc.mesh); } if (o.ray !== false) { i.ray = beam(o.color, 0.4); scene.add(i.ray); } scene.add(i.g); items.set(id, i); }
      const k = near(d) / Math.max(0.5, d); i.seen = performance.now(); i.far = d; if (o.mood) i.mood = o.mood; i.bones = o.bones ?? null; i.g.position.lerp(new T.Vector3(p.x * k, (o.up ?? 0) * k, -p.y * k), i.g.position.lengthSq() ? 0.25 : 1); i.g.scale.setScalar(Math.max(1, near(d) / 14)); if (i.disc && o.r) { i.disc.mesh.position.copy(i.g.position).setY(0.02); i.disc.set(Math.max(0.6, o.r * k), performance.now() / 1000); } if (i.ray) { i.ray.position.copy(i.g.position); i.ray.scale.set(0.12, 9, 0.12); }
      const x = `${o.name ? `<b>${o.name.replace(/[<&]/g, '')}</b>` : ''}<s>${metres(d)}</s>`; if (i.tag.innerHTML !== x) i.tag.innerHTML = x;
    };
    const drop = (i: Item): void => { i.av?.dispose(); i.g.removeFromParent(); i.disc?.dispose(); i.ray?.removeFromParent(); i.tag.remove(); };
    const sync = (): void => {
      const w = matchWorld(ref.current), me = myAt(ref.current); for (const b of w.bodies) if (!b.self) put(b.id, b.at, { name: b.name, color: b.color, look: b.look, ray: false, up: b.floor == null ? 0 : (b.floor - (ref.current.me.floor ?? 0)) * 3.1, bones: b.xray ? b.color : null, ...(b.mood && { mood: b.mood }) }); for (const m of w.marks) put(m.id, m.at, { name: `${m.name ?? ''} ${m.sub ?? ''}`.trim(), color: m.color, ...(m.look && m.kind === 'pos' ? { look: m.look } : {}), ...(m.r > 5 && { r: m.r }) });
      for (const t of w.things) { const s = t.k === 'mission' ? { model: 'mission', color: '#c6ff3d' } : t.k === 'aim' ? { color: '#c6ff3d' } : SHOW[t.k]; put(t.id, t.at, { name: t.label ?? '', color: t.color ?? s.color, ...((t.model ?? ('model' in s ? s.model : undefined)) && { model: t.model ?? (s as { model?: string }).model! }), ray: t.k !== 'coin', ...(t.k !== 'coin' && t.r > 0 && { r: t.r }) }); }
      if (w.zone && me) { wall.shape(outline(w.zone.now).map((p) => { const q = toXY(me, p); return [q.x, -q.y]; })); wall.mesh.visible = true; } else wall.mesh.visible = false; const now = performance.now(); for (const [id, i] of items) if (now - i.seen > 1600) { drop(i); items.delete(id); }
    }; sync(); const every = setInterval(sync, 400); let raf = 0, last = performance.now(); const p = new T.Vector3();
    const loop = (t: number): void => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (t - last) / 1000); last = t; cam.quaternion.slerp(aim, 1 - Math.exp(-dt * 14)); wall.tick(t / 1000, 14, ref.current.me.out ? '#ff3d4d' : '#c6ff3d', 0.8); ps.tick(dt);
      const w = host.clientWidth, h = host.clientHeight; for (const [, i] of items) { if (i.av) { if (!i.bones) i.av.hologram(null); i.av.xray(i.bones ?? null); } i.av?.update(dt, { mood: (i.mood ?? 'idle') as 'idle' }); if (i.av) i.g.rotation.y = Math.atan2(-i.g.position.x, -i.g.position.z); else i.g.rotation.y += dt; p.copy(i.g.position).setY((i.av ? 2 : 1.1) * i.g.scale.x).project(cam); const on = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1; i.tag.style.display = on ? '' : 'none'; if (on) i.tag.style.transform = `translate3d(${(((p.x + 1) / 2) * w).toFixed(1)}px,${(((1 - p.y) / 2) * h).toFixed(1)}px,0) translate(-50%,-100%) scale(${clamp(1.15 - i.far / 900, 0.75, 1.1).toFixed(2)})`; } gl.render(scene, cam);
    }; raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); clearInterval(every); off(); removeEventListener('resize', size); for (const i of items.values()) drop(i); gl.dispose(); gl.domElement.remove(); };
  }, []);
  return <div className={`ar ${xrayLeft(v) ? 'xr' : ''}`}><video ref={vid} playsInline muted />{err && <NoCam err={err} />}<div ref={box} className="ar-box" /><XrayView v={v} map={false} /><div className="ar-side"><XrayBtn v={v} /></div><IB tile className="ar-x" icon={XIcon} label={L('Volver al mapa', 'Back to the map')} onClick={onClose} /><p className="ar-tip small">{lost ? <><Compass size={18} />{L('Mueve el móvil en forma de ocho para orientarlo', 'Move your phone in a figure of eight to orient it')}</> : L('Mira quieto. Para andar, vuelve al mapa.', 'Look while standing still. To walk, go back to the map.')}</p></div>;
}
