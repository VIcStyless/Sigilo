import { ArrowsIn, ArrowsOut, FastForward, SpeakerHigh, SpeakerSlash, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Pov } from '@sigilo/core';
import { L } from '../lib/i18n.ts';
import { media } from '../lib/net.ts';
import { IB } from './kit.tsx';

/** The piece that covers a moment, or the next one if there is none. */
export function pieceAt(l: Pov[], t: number): { now: Pov | null; next: Pov | null } { let now: Pov | null = null, next: Pov | null = null; for (const p of l) { if (p.t <= t && t < p.t + p.dur) now = p; else if (p.t > t && (!next || p.t < next.t)) next = p; } return { now, next }; }
/** Somebody's recording, always at the same moment as the map. Two players take turns so that the cut between pieces does not show. */
export function PovFilm({ list, clock, rate, on, quiet = true, onGap }: { list: Pov[]; clock: RefObject<number>; rate: number; on: boolean; quiet?: boolean; onGap?: (next: Pov | null | undefined) => void }): ReactNode {
  const els = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)] as const, o = useRef({ list, rate, on, quiet, onGap }); o.current = { list, rate, on, quiet, onGap };
  useEffect(() => {
    let top = 0, gap: string | undefined, bad = 0; const load = (e: HTMLVideoElement, p: Pov): void => { if (e.dataset.id === p.id) return; e.dataset.id = p.id; e.src = media(p.id); e.load(); };
    const tick = (): void => {
      const { list: l, rate: r, on: go, quiet: q, onGap: tell } = o.current, t = clock.current, { now, next } = pieceAt(l, t), v = els.map((e) => e.current); if (!v[0] || !v[1]) return; const say = now ? 'film' : next ? next.id : 'none'; if (say !== gap) { gap = say; tell?.(now ? undefined : next); }
      if (!now) { for (const e of v) { e!.pause(); e!.style.opacity = '0'; } if (next) load(v[top]!, next); return; }
      if (v[top]!.dataset.id !== now.id && v[1 - top]!.dataset.id === now.id) top = 1 - top; const e = v[top]!, spare = v[1 - top]!; load(e, now); if (next && spare.dataset.id !== next.id && e.readyState >= 2) load(spare, next);
      const want = Math.max(0, (t - now.t) / 1000); if (e.readyState >= 1) { const off = want - e.currentTime; if (!go) { e.pause(); if (Math.abs(off) > 0.12 && !e.seeking) e.currentTime = want; } else { e.playbackRate = Math.min(16, Math.max(0.25, r * (1 + Math.min(0.4, Math.max(-0.4, off * 0.6))))); if (Math.abs(off) > Math.max(0.7, r * 0.5) && !e.seeking) e.currentTime = want; if (e.paused && !e.ended) void e.play().catch(() => { if (++bad > 3) e.muted = true; }); } }
      e.muted = q || r > 2 || !now.snd; spare.muted = true; if (!spare.paused) spare.pause(); if (e.readyState >= 2) { e.style.opacity = '1'; e.style.zIndex = '1'; spare.style.zIndex = '0'; spare.style.opacity = '0'; }
    };
    tick(); const i = setInterval(tick, 120); return () => { clearInterval(i); for (const e of els) { e.current?.pause(); e.current?.removeAttribute('src'); e.current?.load(); } };
  }, []);
  return <>{els.map((r, i) => <video key={i} ref={r} playsInline muted preload="auto" style={{ opacity: 0 }} />)}</>;
}
export interface PovWho { id: string; name: string; color: string; list: Pov[] }
/** One point of view over the map, or up to four at once. */
export function PovPanel({ who, all, clock, rate, on, big, mine, onBig, onPick, onJump, onDelete }: { who: PovWho | null; all: PovWho[]; clock: RefObject<number>; rate: number; on: boolean; big: boolean; mine: boolean; onBig: () => void; onPick: (id: string) => void; onJump: (t: number) => void; onDelete: () => void }): ReactNode {
  const [quiet, setQuiet] = useState(true), snd = !!who?.list.some((p) => p.snd);
  if (!who) return <div className={`povs n${Math.min(4, all.length)}`}>{all.slice(0, 4).map((w) => <Tile key={w.id} w={w} clock={clock} rate={rate} on={on} onClick={() => onPick(w.id)} onJump={onJump} />)}</div>;
  return <div className={`pov ${big ? 'big' : ''}`} style={{ '--c': who.color } as object}><Tile key={who.id} w={who} clock={clock} rate={rate} on={on} quiet={quiet} onClick={onBig} onJump={onJump} /><div className="pov-tools"><IB icon={big ? ArrowsIn : ArrowsOut} size={18} label={big ? L('Hacer pequeño', 'Make smaller') : L('Ver en grande', 'Make bigger')} onClick={onBig} />{snd && <IB icon={quiet ? SpeakerSlash : SpeakerHigh} size={18} label={quiet ? L('Activar el sonido', 'Turn sound on') : L('Quitar el sonido', 'Mute')} onClick={() => setQuiet(!quiet)} />}{mine && <IB icon={Trash} size={18} label={L('Borrar mi grabación', 'Delete my recording')} onClick={onDelete} />}</div></div>;
}
function Tile({ w, clock, rate, on, quiet = true, onClick, onJump }: { w: PovWho; clock: RefObject<number>; rate: number; on: boolean; quiet?: boolean; onClick: () => void; onJump: (t: number) => void }): ReactNode {
  const [gap, setGap] = useState<Pov | null | undefined>(undefined); return <div className="pov-tile" style={{ '--c': w.color } as object}><button type="button" className="pov-hit" aria-label={L(`Lo que ve ${w.name}`, `What ${w.name} sees`)} onClick={onClick} /><PovFilm list={w.list} clock={clock} rate={rate} on={on} quiet={quiet} onGap={setGap} />{gap !== undefined && <div className="pov-gap"><small>{gap ? L('Aquí no grababa', 'Not recording here') : L('No hay más vídeo', 'No more video')}</small>{gap && <button type="button" className="chip" onClick={() => onJump(gap.t)}><FastForward size={16} weight="fill" />{L('Siguiente', 'Next')}</button>}</div>}<b className="clip">{w.name}</b></div>;
}
