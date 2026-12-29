import { useEffect, useRef, useState, type ReactNode } from 'react';
import { center, type Shape } from '@sigilo/core';
import { get } from '../lib/net.ts';
import { useStore } from '../lib/store.ts';

/** The weather outside, drawn over the map. It never hides anything you need to read. */
interface Sky { temp: number; code: number; wind: number; dir: number; day: boolean }
const kind = (c: number): 'rain' | 'snow' | 'fog' | null => (c === 45 || c === 48 ? 'fog' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95 ? 'rain' : null);
export function Weather({ at }: { at: Shape }): ReactNode {
  const on = useStore((s) => s.prefs.weather && !s.prefs.saver && !s.prefs.calm), [sky, setSky] = useState<Sky | null>(null), ref = useRef<HTMLCanvasElement>(null), c = center(at), key = `${c[1].toFixed(1)},${c[0].toFixed(1)}`, k = on && sky ? kind(sky.code) : null;
  useEffect(() => { if (!on) return; const f = (): void => { const [lat, lng] = key.split(','); get<Sky>(`/api/weather?lat=${lat}&lng=${lng}`).then(setSky, () => {}); }; f(); const i = setInterval(f, 900_000); return () => clearInterval(i); }, [key, on]);
  useEffect(() => {
    const e = ref.current; if (!e || !k || k === 'fog') return; const x = e.getContext('2d')!, n = k === 'snow' ? 70 : sky!.code >= 63 ? 130 : 70, p = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 0.5 })); let r = 0, last = 0; const size = (): void => { e.width = innerWidth; e.height = innerHeight; }; size(); addEventListener('resize', size); const slant = Math.max(-0.35, Math.min(0.35, (Math.sin((sky!.dir * Math.PI) / 180) * -sky!.wind) / 90)), style = getComputedStyle(document.documentElement).getPropertyValue('--dim');
    const f = (t: number): void => { r = requestAnimationFrame(f); if (t - last < 40) return; const dt = Math.min(0.1, (t - last) / 1000); last = t; x.clearRect(0, 0, e.width, e.height); x.strokeStyle = x.fillStyle = style; x.globalAlpha = k === 'snow' ? 0.6 : 0.28; x.lineWidth = 1; x.beginPath(); for (const q of p) { q.y += dt * q.s * (k === 'snow' ? 0.09 : 1.5); q.x += dt * (slant * q.s * (k === 'snow' ? 0.3 : 1.5) + (k === 'snow' ? Math.sin(t / 900 + q.s * 9) * 0.02 : 0)); if (q.y > 1) { q.y = -0.03; q.x = Math.random() * 1.3 - 0.15; } const X = q.x * e.width, Y = q.y * e.height; if (k === 'snow') { x.moveTo(X, Y); x.arc(X, Y, 1 + q.s * 1.4, 0, 6.3); } else { x.moveTo(X, Y); x.lineTo(X - slant * 16 * q.s, Y - 15 * q.s); } } if (k === 'snow') x.fill(); else x.stroke(); };
    r = requestAnimationFrame(f); return () => { cancelAnimationFrame(r); removeEventListener('resize', size); };
  }, [k, sky]);
  return k === 'fog' ? <div className="fog" /> : k ? <canvas ref={ref} className="sky" /> : null;
}
