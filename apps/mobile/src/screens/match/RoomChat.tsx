import { Microphone, PaperPlaneRight, StopCircle } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Said, SayTo, View } from '@sigilo/core';
import { colorOf } from '../../game/world.ts';
import { hour, L } from '../../lib/i18n.ts';
import { media, upload } from '../../lib/net.ts';
import { fail, say, setView, tryIt, useStore } from '../../lib/store.ts';
import { recordVoice, type Recording } from '../../lib/voice.ts';
import { Face, IB, Seg, Sheet } from '../../ui/kit.tsx';

const QUICK: [string, string][] = [['Voy', 'On my way'], ['Peligro cerca', 'Danger close'], ['Lo tengo a la vista', 'I can see them'], ['¿Dónde estáis?', 'Where are you?'], ['Quieto', 'Stay still'], ['Necesito ayuda', 'Need help'], ['Todo despejado', 'All clear']];
export const NAMES: Record<SayTo, [string, string]> = { all: ['Todos', 'All'], team: ['Equipo', 'Team'], near: ['A mi lado', 'Nearby'], ghost: ['Fantasmas', 'Ghosts'] };
export function rooms(v: View): SayTo[] {
  if (v.phase === 'lobby' || v.phase === 'ended') return ['all']; if (v.me.status === 'out' || v.me.team === 'spectator') return ['ghost']; const l: SayTo[] = []; if (v.me.team !== 'solo') l.push('team'); if (v.cfg.chatAll) l.push('all'); if (v.cfg.whisper && v.phase === 'playing') l.push('near'); return l;
}
/** Hold to talk. The clip plays on the others' phones by itself, like a walkie-talkie. */
export function Talk({ to, big }: { to: SayTo; big?: boolean }): ReactNode {
  const [rec, setRec] = useState<Recording | null>(null), want = useRef(false); const start = async (): Promise<void> => { want.current = true; const r = await recordVoice(15).catch(() => null); if (!r) { fail(new Error('perm')); return; } if (!want.current) { void r.stop(); return; } setRec(r); }, stop = async (): Promise<void> => { want.current = false; const r = rec; setRec(null); if (!r) return; const o = await r.stop(); if (o.dur < 0.5) return; const m = await tryIt(() => upload('walkie', o.blob)); if (m) say(to, '', { media: m.id, dur: o.dur }); };
  return <button type="button" className={`talk ${rec ? 'on' : ''} ${big ? 'big' : ''}`} aria-label={L('Mantén pulsado para hablar', 'Hold to talk')} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); void start(); }} onPointerUp={() => void stop()} onPointerCancel={() => void stop()}>{rec ? <StopCircle size={big ? 40 : 24} weight="fill" /> : <Microphone size={big ? 40 : 24} weight="bold" />}</button>;
}
export function RoomChat({ v, onClose }: { v: View; onClose: () => void }): ReactNode {
  const said = useStore((s) => s.said), l = rooms(v), [to, setTo] = useState<SayTo>(l[0] ?? 'all'), [x, setX] = useState(''), end = useRef<HTMLDivElement>(null), at = l.includes(to) ? to : l[0];
  useEffect(() => { setView({ heard: said.length }); end.current?.scrollIntoView({ block: 'end' }); }, [said.length]);
  const send = (t: string): void => { if (t.trim() && at) { say(at, t.trim()); setX(''); } };
  return <Sheet tall title={L('Chat de la partida', 'Match chat')} onClose={onClose} foot={at ? <><div className="chips" style={{ marginBottom: 8 }}>{QUICK.map(([es, en]) => <button key={es} type="button" className="chip" onClick={() => send(L(es, en))}>{L(es, en)}</button>)}</div><form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); send(x); }}><input className="input grow" value={x} maxLength={240} enterKeyHint="send" placeholder={`${L('Para', 'To')}: ${L(...NAMES[at])}`} onChange={(e) => setX(e.target.value)} />{x.trim() ? <IB icon={PaperPlaneRight} label={L('Enviar', 'Send')} type="submit" on /> : <Talk to={at} />}</form></> : <p className="small mute">{L('El chat está cerrado en esta partida.', 'Chat is closed in this match.')}</p>}>
    {l.length > 1 && at && <div style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--panel)', paddingBottom: 8 }}><Seg value={at} opts={l.map((k): [SayTo, string] => [k, L(...NAMES[k])])} onChange={setTo} /></div>}
    {!said.length && <p className="mute small" style={{ textAlign: 'center', padding: 24 }}>{L('Nadie ha escrito todavía.', 'Nobody has written yet.')}</p>}{said.map((s, i) => <SaidRow key={s.id} s={s} v={v} same={said[i - 1]?.by === s.by && s.t - (said[i - 1]?.t ?? 0) < 60_000} />)}<div ref={end} /></Sheet>;
}
export function SaidRow({ s, v, same }: { s: Said; v: View; same: boolean }): ReactNode {
  const p = v.players.find((q) => q.id === s.by), mine = s.by === v.me.id; return <div className="said" style={{ marginTop: same ? 2 : 12 }}>{same ? <span style={{ width: 32 }} /> : <Face look={p?.look} size={32} />}<div className="grow">{!same && <div className="row g6 small"><b style={{ color: p ? (mine ? 'var(--lime-text)' : colorOf(v, p)) : undefined }}>{p?.name ?? L('Alguien', 'Someone')}</b>{v.phase !== 'lobby' && <span className="tiny mute">{L(...NAMES[s.to])}</span>}<span className="tiny mute">{hour(s.t)}</span></div>}{s.media ? <audio controls src={media(s.media)} style={{ height: 34, maxWidth: '100%' }} /> : <div className="sel">{s.x}</div>}</div></div>;
}
