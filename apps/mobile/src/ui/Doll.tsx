import { useEffect, useRef, type ReactNode } from 'react';
import * as T from 'three';
import type { Look } from '@sigilo/core';
import { Avatar, lights } from '../three/avatar.ts';
import { aura, burst, Particles, trail } from '../three/fx.ts';
import { Disc } from '../three/things.ts';
import { useStore } from '../lib/store.ts';

export type Shot = 'full' | 'head' | 'chest' | 'feet' | 'back';
/** A character you can turn with your finger. It walks to show its trail and gets tagged to show the effect. */
export function Doll({ look, shot = 'full', emote, act, height = 320 }: { look: Look; shot?: Shot; emote?: string | null; act?: 'trail' | 'catch' | null; height?: number | string }): ReactNode {
  const box = useRef<HTMLDivElement>(null), now = useRef({ look, shot, emote, act }); now.current = { look, shot, emote, act }; const calm = useStore((s) => s.prefs.calm), quiet = useRef(calm); quiet.current = calm;
  useEffect(() => {
    const host = box.current!; let gl: T.WebGLRenderer; try { gl = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch { return; }
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.1, 60), a = new Avatar(now.current.look, { quality: 1.4 }), ps = new Particles(600), ring = new Disc('ring', '#c6ff3d', 0.55), soft = new Disc('soft', '#000000', 0.34), eye = new T.Vector3(0, 0.95, 5), at = new T.Vector3(0, 0.85, 0);
    lights(scene); scene.add(soft.mesh, ring.mesh, a.group, ps.mesh); a.tint('#c6ff3d'); gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y'; host.append(gl.domElement);
    const size = (): void => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }, ro = new ResizeObserver(size); ro.observe(host); size();
    let yaw = 0.42, vel = 0, drag: number | null = null, touched = 0; const el = gl.domElement;
    const down = (e: PointerEvent): void => { drag = e.clientX; el.setPointerCapture(e.pointerId); }, move = (e: PointerEvent): void => { if (drag == null) return; const d = e.clientX - drag; drag = e.clientX; yaw += d * 0.012; vel = d * 0.6; touched = performance.now(); }, up = (): void => { drag = null; };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    let raf = 0, last = performance.now(), t = 0, walk = 0, step = 0, steps = 0, boom = 0, first = true; const pos = new T.Vector3(), want = new T.Vector3(), wantAt = new T.Vector3();
    const loop = (n: number): void => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.08, (n - last) / 1000); last = n; t += dt; const c = now.current; a.setLook(c.look); const h = a.height, going = c.act === 'trail';
      if (drag == null) { yaw += vel * dt; vel *= Math.exp(-dt * 4); }
      if (going) { walk += dt * 0.85; pos.set(Math.cos(walk) * 0.95, 0, Math.sin(walk) * 0.95); a.group.position.copy(pos); a.group.rotation.y = -walk; step += dt * 0.81; if (step > 0.24) { step = 0; trail(ps, c.look, pos.x, 0, pos.z, 1, Math.PI - walk, steps++); } }
      else { a.group.position.lerp(pos.set(0, 0, 0), 1 - Math.exp(-dt * 8)); const away = c.shot === 'back' ? Math.PI : 0, idle = quiet.current || performance.now() - touched < 6000 ? 0 : Math.sin(t * 0.5) * 0.3; a.group.rotation.y = yaw + away + idle; }
      if (c.act === 'catch') { boom -= dt; if (boom <= 0) { boom = 2.6; burst(ps, c.look.catch, 0, 0, 0, 1); } }
      a.update(dt, going ? { speed: 1.5 } : { emote: c.emote ?? null, mood: c.act === 'catch' ? 'caught' : 'idle' }); aura(ps, c.look, a.group.position.x, 0, a.group.position.z, 1, dt, t); ps.tick(dt);
      // Each part of the outfit has its own framing.
      const [y, d] = c.shot === 'head' ? [h - 0.3, 2.35] : c.shot === 'chest' ? [h - 0.68, 3] : c.shot === 'feet' ? [0.34, 2.7] : c.shot === 'back' ? [h - 0.7, 3.5] : [h * 0.5, going ? 5.8 : 4.5], k = first ? 1 : 1 - Math.exp(-dt * 6), fit = Math.max(1, 0.78 / cam.aspect); first = false; eye.lerp(want.set(0, y + d * 0.12, d * fit), k); at.lerp(wantAt.set(0, y, 0), k); cam.position.copy(eye); cam.lookAt(at);
      ring.mesh.position.set(0, 0.004, 0); ring.set(going ? 1.45 : 0.62, t); soft.mesh.position.set(a.group.position.x, 0.002, a.group.position.z); soft.set(0.52, t); gl.render(scene, cam);
    }; raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); a.dispose(); ring.dispose(); soft.dispose(); gl.dispose(); gl.forceContextLoss(); el.remove(); };
  }, []);
  return <div ref={box} className="doll" style={{ height }} />;
}
