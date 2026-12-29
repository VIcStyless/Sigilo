import { Crosshair, GpsFix, GpsSlash, Stack } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { L } from '../lib/i18n.ts';
import { gpsInfo, onGps, type GpsInfo } from '../lib/gps.ts';
import { setPrefs, useStore } from '../lib/store.ts';
import { stage, withStage } from '../map/host.ts';
import { IB, Out, Seg, Sheet, Switch } from './kit.tsx';

export const useGps = (): GpsInfo => { const [g, set] = useState(gpsInfo); useEffect(() => onGps(() => set(gpsInfo())), []); return g; };
/** Keeps the centre of the map in the part of the screen that no panel covers. */
export function usePad(ref: RefObject<HTMLElement | null>, top = 60, deps: unknown[] = []): void {
  useEffect(() => {
    const el = ref.current; if (!el) return; let last = ''; const f = (): void => { const r = el.getBoundingClientRect(), wide = innerWidth >= 900, p = wide ? { left: Math.round(r.right), top: 0, bottom: 0 } : { bottom: Math.max(0, Math.round(innerHeight - r.top)), top }, k = JSON.stringify(p); if (k !== last && r.height > 0) { last = k; withStage((s) => s.pad(p)); } };
    f(); const o = new ResizeObserver(f); o.observe(el); addEventListener('resize', f); return () => { o.disconnect(); removeEventListener('resize', f); };
  }, deps);
}
/** Says how far down the header reaches, for all that hangs below it: a warning or a weak signal make it taller. */
export function roof(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return undefined; const s = document.documentElement.style, f = (): void => s.setProperty('--roof', `${Math.round(el.getBoundingClientRect().bottom)}px`), o = new ResizeObserver(f); f(); o.observe(el); return () => { o.disconnect(); s.removeProperty('--roof'); };
}
export const useFollow = (): boolean => { const [on, set] = useState(() => stage()?.follow ?? false); useEffect(() => { withStage((s) => { set(s.follow); s.onFollow = set; }); return () => withStage((s) => { s.onFollow = () => {}; }); }, []); return on; };
/** Free by default. Pressing it goes to you and stays with you; pressing again also turns with you. */
export function FollowBtn(): ReactNode {
  const on = useFollow(), g = useGps(), [turn, setTurn] = useState(false);
  return <IB tile icon={g.state === 'denied' ? GpsSlash : on ? GpsFix : Crosshair} on={on} label={on ? (turn ? L('Norte arriba', 'North up') : L('Girar conmigo', 'Turn with me')) : L('Ir a mí', 'Go to me')} onClick={() => withStage((s) => { if (!s.follow) { s.recenter(); setPrefs({ follow: true }); return; } const t = !s.headingUp; setTurn(t); if (t) s.headingUp = true; else s.north(); })} />;
}
export function LayersBtn(): ReactNode { const [open, set] = useState(false); return <><IB tile icon={Stack} label={L('Mapa', 'Map')} onClick={() => set(true)} />{open && <Out><Layers onClose={() => set(false)} /></Out>}</>; }
export function Layers({ onClose }: { onClose: () => void }): ReactNode {
  const p = useStore((s) => s.prefs);
  return <Sheet title={L('Mapa', 'Map')} onClose={onClose}>
    <Seg label={L('Colores', 'Colours')} value={p.theme} opts={[['night', L('Noche', 'Night')], ['sun', L('Pleno sol', 'Bright sun')]]} onChange={(theme) => setPrefs({ theme })} />
    <Switch label={L('Edificios en 3D', '3D buildings')} on={p.map3d} onChange={(map3d) => setPrefs({ map3d })} />
    <Switch label={L('Foto aérea', 'Aerial photo')} help={L('Gasta más datos.', 'Uses more data.')} on={p.photo} onChange={(photo) => setPrefs({ photo })} />
    <Switch label={L('Relieve', 'Terrain')} help={L('Cuestas y montes con su altura real.', 'Slopes and hills at their real height.')} on={p.relief} onChange={(relief) => setPrefs({ relief })} />
    <Switch label={L('Lluvia, niebla y nieve de verdad', 'Real rain, fog and snow')} on={p.weather} onChange={(weather) => setPrefs({ weather })} />
    <Switch label={L('Ahorrar batería', 'Save battery')} help={L('Menos imágenes por segundo y sin efectos.', 'Fewer frames per second and no effects.')} on={p.saver} onChange={(saver) => setPrefs({ saver })} />
  </Sheet>;
}
/** Buttons that float over the map, always in the same corner. */
export const Side = ({ children }: { children: ReactNode }): ReactNode => <div className="side">{children}</div>;
export function useElementHeight(ref: RefObject<HTMLElement | null>): number { const [h, set] = useState(0), last = useRef(0); useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(() => { const n = Math.round(el.getBoundingClientRect().height); if (n !== last.current) { last.current = n; set(n); } }); o.observe(el); return () => o.disconnect(); }, []); return h; }
