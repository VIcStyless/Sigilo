import * as T from 'three';
import { hasTracker, Tracker } from './native.ts';

/**
 * Where the back of the phone is looking, as a three.js camera: x east, y up, z south. The phone's
 * fused sensor is used when the app has it; the browser's orientation events are the fallback.
 */
export function onOrient(f: (q: T.Quaternion) => void): () => void {
  const q = new T.Quaternion();
  if (hasTracker) {
    let off = (): void => {}, gone = false; const m = new T.Matrix4(); void Tracker.heading({ on: true });
    // The plugin sends a matrix that takes the phone's axes to east, north and up.
    void Tracker.addListener('heading', (e) => { const r = e.m; if (!r || r.length < 9) return; m.set(r[0]!, r[1]!, r[2]!, 0, r[6]!, r[7]!, r[8]!, 0, -r[3]!, -r[4]!, -r[5]!, 0, 0, 0, 0, 1); f(q.setFromRotationMatrix(m)); }).then((s) => { off = () => void s.remove(); if (gone) off(); });
    return () => { gone = true; off(); };
  }
  const D = Math.PI / 180, eu = new T.Euler(), back = new T.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), turn = new T.Quaternion(), Z = new T.Vector3(0, 0, 1); let fix = 0;
  const h = (ev: Event): void => {
    const e = ev as DeviceOrientationEvent & { webkitCompassHeading?: number }; if (e.alpha == null || e.beta == null || e.gamma == null) return;
    // iPhone browsers count alpha from wherever they started, so the compass corrects it little by little.
    if (e.webkitCompassHeading != null && Math.abs(e.beta) < 60) { const want = (360 - e.webkitCompassHeading - e.alpha + 720) % 360, d = ((want - fix + 540) % 360) - 180; fix += Math.abs(d) > 30 ? d : d * 0.05; }
    eu.set(e.beta * D, (e.alpha + fix) * D, -e.gamma * D, 'YXZ'); f(q.setFromEuler(eu).multiply(back).multiply(turn.setFromAxisAngle(Z, -(screen.orientation?.angle ?? 0) * D)));
  };
  const n = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'; addEventListener(n, h); return () => removeEventListener(n, h);
}
