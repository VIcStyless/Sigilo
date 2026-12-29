import { CameraRotate, CloudArrowUp, FilmSlate, Record, StopCircle, Trash, WarningCircle } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import type { View } from '@sigilo/core';
import { useCamera, type Side } from '../../lib/camera.ts';
import { clock, L } from '../../lib/i18n.ts';
import { act } from '../../lib/net.ts';
import { canRecord, flipPov, pausePov, povForget, povSecs, povSend, startPov, stopPov, usePov, type PovErr } from '../../lib/pov.ts';
import { matchNow, setPrefs, useStore } from '../../lib/store.ts';
import { ask, Btn, IB, Note, Out, Seg, Sheet, Switch, useNow } from '../../ui/kit.tsx';

const mb = (n: number): string => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`, live = (v: View): boolean => v.phase === 'playing' || v.phase === 'hiding';
const WHY: Record<PovErr, [string, string]> = { denied: ['No tengo permiso para usar la cámara. Actívalo en los ajustes del móvil.', 'I have no permission to use the camera. Turn it on in your phone settings.'], none: ['Este móvil no puede grabar desde aquí.', 'This phone cannot record from here.'], full: ['Esta partida ya ha llenado su espacio para vídeos.', 'This match has used up its space for videos.'], space: ['No queda sitio en el móvil para seguir grabando.', 'There is no room left on this phone to keep recording.'] };
/** Keeps the recording in step with the match, whatever is on the screen. */
export function useRecording(v: View): void {
  const on = usePov((s) => !!s.rec), go = live(v) && v.cfg.povs, still = v.paused; useEffect(() => { if (!go) stopPov(); }, [go]); useEffect(() => pausePov(still), [still, on]); useEffect(() => { if (live(v)) void act({ k: 'rec', on }); }, [on]); useEffect(() => stopPov, []);
}
export function RecBtn({ v }: { v: View }): ReactNode {
  const rec = usePov((s) => s.rec), [open, setOpen] = useState(false); useNow(rec ? 1000 : 60_000); if (!v.cfg.povs || !canRecord() || v.me.team === 'spectator') return null;
  return <><button type="button" className={`ib tile rec-btn ${rec ? 'rolling' : ''}`} aria-label={rec ? L('Grabando. Tocar para verlo o parar', 'Recording. Tap to see it or stop') : L('Grabar lo que veo', 'Record what I see')} onClick={() => setOpen(true)}><Record size={24} weight={rec ? 'fill' : 'bold'} />{rec && <span className="mono">{clock(povSecs() * 1000)}</span>}</button>{open && <Out><RecSheet v={v} onClose={() => setOpen(false)} /></Out>}</>;
}
export function RecSheet({ v, onClose }: { v: View; onClose: () => void }): ReactNode {
  const { rec, err, left } = usePov(), p = useStore((s) => s.prefs), [side, setSide] = useState<Side>('environment'), { ref, live: on } = useCamera(rec?.side ?? side, { w: 854, h: 480 }), id = `${v.id}-${v.round}`, wait = left[id]; useNow(1000); if (!v.cfg.povs) return null;
  return <Sheet tall title={L('Grabar lo que veo', 'Record what I see')} onClose={onClose} foot={rec ? <div className="row"><IB className="d-ib" icon={CameraRotate} size={26} label={L('Cambiar de cámara', 'Switch camera')} onClick={flipPov} /><Btn full size="lg" kind="bad" icon={StopCircle} onClick={() => { stopPov(); onClose(); }}>{L('Parar', 'Stop')} <span className="mono">{clock(povSecs() * 1000)}</span></Btn></div> : <Btn full size="lg" kind="main" icon={Record} disabled={!live(v)} onClick={async () => { if (await startPov({ ref: id, side, snd: p.povSound, wait: p.povLater, clock: matchNow })) onClose(); }}>{live(v) ? L('Empezar a grabar', 'Start recording') : L('Cuando empiece la partida', 'Once the match starts')}</Btn>}>
    <div className="finder rec-view"><video ref={ref} playsInline muted className={(rec?.side ?? side) === 'user' ? 'flip' : ''} />{rec && <span className={`rec-dot ${rec.rolling ? '' : 'off'}`}>{rec.rolling ? 'REC' : L('En pausa', 'Paused')}</span>}{!on && !err && <span className="shot-gone" />}</div>{err && <Note icon={WarningCircle} tone="bad">{L(...WHY[err])}</Note>}
    {!rec && <><div style={{ margin: '12px 0 4px' }}><Seg value={side} opts={[['environment', L('Trasera', 'Rear')], ['user', L('Delantera', 'Front')]]} onChange={setSide} /></div><Switch label={L('Con sonido', 'With sound')} help={L('También se oirá a quien tengas cerca.', 'Whoever is near you will be heard too.')} on={p.povSound} onChange={(povSound) => setPrefs({ povSound })} /><Switch label={L('Subirla al terminar', 'Upload it at the end')} help={L('Hasta entonces se queda en tu móvil y no gasta datos. Son unos 4 MB por minuto.', 'Until then it stays on your phone and uses no data. About 4 MB per minute.')} on={p.povLater} onChange={(povLater) => setPrefs({ povLater })} /></>}
    <p className="small dim" style={{ marginTop: 10 }}>{L('Solo se graba mientras veas el punto rojo. La podrán ver quienes jueguen esta partida, durante 7 días, y puedes borrarla cuando quieras. Graba solo a gente que esté de acuerdo.', 'It only records while you see the red dot. Whoever plays this match can watch it for 7 days, and you can delete it whenever you like. Only film people who agree.')}</p>{wait && <p className="small dim">{L(`Por subir: ${mb(wait.bytes)}`, `To upload: ${mb(wait.bytes)}`)}</p>}</Sheet>;
}
/** After the match: what is still on the phone and what to do with it. */
export function PovLeft({ id, quiet }: { id: string; quiet?: boolean }): ReactNode {
  const l = usePov((s) => s.left[id]), sent = usePov((s) => s.sent[id] ?? 0), live = useStore((s) => s.live); if (!l) return sent && !quiet ? <Note icon={FilmSlate} tone="good">{L('Tu grabación ya está en la repetición.', 'Your recording is already in the replay.')}</Note> : null;
  if (!l.wait) return <Note icon={CloudArrowUp}><p>{live ? L(`Subiendo tu grabación. Quedan ${mb(l.bytes)}.`, `Uploading your recording. ${mb(l.bytes)} to go.`) : L(`Tu grabación se subirá cuando vuelva la conexión. Son ${mb(l.bytes)}.`, `Your recording will upload when you are back online. ${mb(l.bytes)}.`)}</p></Note>;
  return <Note icon={FilmSlate}><p>{L(`Tu grabación sigue en tu móvil. Son ${mb(l.bytes)}.`, `Your recording is still on your phone. ${mb(l.bytes)}.`)}</p><div className="row g6" style={{ marginTop: 8 }}><Btn size="sm" kind="main" icon={CloudArrowUp} onClick={() => povSend(id)}>{L('Subirla', 'Upload it')}</Btn><Btn size="sm" icon={Trash} onClick={async () => { if (await ask({ title: L('¿Borrar tu grabación?', 'Delete your recording?'), text: L('Todavía no está en ningún otro sitio.', 'It is not anywhere else yet.'), ok: L('Borrar', 'Delete'), kind: 'bad' })) await povForget(id); }}>{L('Borrarla', 'Delete it')}</Btn></div></Note>;
}
