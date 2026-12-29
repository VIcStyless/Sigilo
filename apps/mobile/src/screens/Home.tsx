import { ArrowRight, Crosshair, Lightning, Megaphone, QrCode, Robot, WifiSlash } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CODE_RE, levelOf, MODES, type LngLat } from '@sigilo/core';
import { here } from '../lib/gps.ts';
import { errText, L, span, X } from '../lib/i18n.ts';
import { openLink } from '../lib/links.ts';
import { send } from '../lib/net.ts';
import { go, home, toast, useStore, type ChallengeRow } from '../lib/store.ts';
import { lastAt, rememberAt, withStage } from '../map/host.ts';
import { EMPTY } from '../map/stage.ts';
import { Bar, Btn, Cores, Face, IB, Note, Sheet } from '../ui/kit.tsx';
import { LayersBtn, Side, usePad } from '../ui/MapBits.tsx';
import { QrSheet } from '../ui/Qr.tsx';
import { newDraft } from '../game/draft.ts';

export const codeFrom = (x: string): string | null => { const m = /\/j\/([A-Za-z0-9]{5})/.exec(x)?.[1] ?? x.trim(); return CODE_RE.test(m.toUpperCase()) ? m.toUpperCase() : null; };
export function joinRoom(code: string): void { if (!send({ k: 'join', code })) toast(errText('offline'), 'warn'); }

export function Home({ hidden }: { hidden: boolean }): ReactNode {
  const me = useStore((s) => s.me)!, live = useStore((s) => s.live), notice = useStore((s) => s.conf.notice), ch = useStore((s) => s.ch), friends = useStore((s) => s.friends), panel = useRef<HTMLDivElement>(null), [at, setAt] = useState<LngLat | null>(lastAt), [scan, setScan] = useState(false), [more, setMore] = useState(false), lv = levelOf(me.xp);
  useStore((s) => s.prefs); usePad(panel, 70, [hidden]); const rooms = useMemo(() => friends.filter((f) => f.s === 'friend' && f.code).slice(0, 3), [friends]);
  useEffect(() => { if (hidden) return; withStage((s) => { s.onTap = null; if (!at) { s.update(EMPTY); s.map.jumpTo({ center: [-3.7, 40.2], zoom: 4.6, pitch: 0, bearing: 0 }); return; } s.update({ ...EMPTY, bodies: [{ id: me.id, at, look: me.look, name: me.name, color: '#c6ff3d', self: true, hdg: 180 }] }); s.map.jumpTo({ center: at, zoom: 17, pitch: 56, bearing: 0 }); }); }, [at, me.look, hidden]);
  const locate = async (): Promise<void> => { try { const p = await here(); rememberAt(p); setAt(p); withStage((s) => s.goTo(p, 17.2)); } catch { toast(L('No consigo tu ubicación. Revisa el permiso de Sigilo.', 'I cannot get your location. Check the permission for Sigilo.'), 'warn'); } };
  if (hidden) return null;
  return <div className="ui"><div className="h-top"><button type="button" className="who" onClick={() => home('me')}><Face look={me.look} size={42} /><span className="grow"><b className="clip">{me.name}</b><small>{L('Nivel', 'Level')} {lv.level}<Bar k={lv.into / lv.need} /></small></span></button><button type="button" className="purse" onClick={() => home('look')}><Cores n={me.cores} /></button></div>
    {!live && <div className="h-note"><span className="chip" style={{ background: 'var(--ink)' }}><WifiSlash size={16} weight="bold" />{L('Conectando', 'Connecting')}</span></div>}
    <Side><IB tile icon={Crosshair} label={L('Ir a mí', 'Go to me')} onClick={locate} /><LayersBtn /></Side>
    <div className="h-panel" ref={panel}>
      {notice && <Note icon={Megaphone}>{notice}</Note>}
      {rooms.map((f) => <button key={f.p.id} type="button" className="h-friend" onClick={() => joinRoom(f.code!)}><Face look={f.p.look} size={34} /><span className="grow clip"><b>{f.p.name}</b> {L('está en una sala', 'is in a room')}</span><span className="lime disp small">{L('Entrar', 'Join')}</span></button>)}
      <div className="row" style={{ gap: 8 }}><CodeBox /><IB className="h-qr" icon={QrCode} size={26} label={L('Escanear QR', 'Scan QR')} onClick={() => setScan(true)} /></div>
      <Btn kind="main" size="lg" full onClick={() => { newDraft(0); go({ k: 'create' }); }}>{L('Crear partida', 'Create match')}</Btn>
      <div className="row" style={{ gap: 8 }}><Btn full icon={Robot} onClick={() => { newDraft(5); go({ k: 'create' }); }}>{L('Practicar', 'Practise')}</Btn><Btn full icon={Lightning} onClick={() => setMore(true)}>{L('Retos', 'Challenges')}<span className="ticks">{(ch?.day ?? []).map((c) => <i key={c.id} className={c.done ? 'on' : ''} />)}</span></Btn></div>
    </div>
    {scan && <QrSheet title={L('Escanear código', 'Scan code')} onClose={() => setScan(false)} onRead={(x) => { const c = codeFrom(x); if (c) { setScan(false); joinRoom(c); return true; } if (/\/c\/[A-Za-z0-9]{8}/.test(x)) { setScan(false); openLink(x); return true; } return false; }} />}{more && <Challenges onClose={() => setMore(false)} />}</div>;
}
/** Five letters, without the ones that look alike. A pasted link works too. */
export function CodeBox(): ReactNode {
  const [x, setX] = useState(''), ref = useRef<HTMLInputElement>(null); const put = (v: string): void => { const link = codeFrom(v); if (link && v.length > 5) { setX(link); joinRoom(link); return; } const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); setX(c); if (c.length === 5) { ref.current?.blur(); joinRoom(c); } };
  return <form className="code" onSubmit={(e) => { e.preventDefault(); if (x.length === 5) joinRoom(x); }} onClick={() => ref.current?.focus()}>{[0, 1, 2, 3, 4].map((i) => <span key={i} className={i === x.length ? 'cur' : ''}>{x[i] ?? ''}</span>)}<input ref={ref} value={x} aria-label={L('Código de la partida', 'Match code')} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" onChange={(e) => put(e.target.value)} />{!x && <em>{L('Código de partida', 'Match code')}</em>}{x.length === 5 && <button type="submit" aria-label={L('Entrar', 'Join')}><ArrowRight size={20} weight="bold" /></button>}</form>;
}
export const ChallengeRows = ({ l }: { l: ChallengeRow[] }): ReactNode => l.map((c) => <div key={c.id} className="li" style={{ opacity: c.done ? 0.6 : 1 }}><div className="t"><div className="row between"><span>{X(c.text)}</span>{c.done ? <span className="good small disp">{L('Hecho', 'Done')}</span> : <Cores n={c.cores} />}</div><div className="row" style={{ marginTop: 8 }}><div className="grow"><Bar k={c.n / c.goal} {...(c.done && { color: 'var(--good)' })} /></div><span className="mono tiny mute">{Math.min(c.n, c.goal)}/{c.goal}</span></div>{c.mode && <small>{X(MODES[c.mode].line)}</small>}</div></div>);
export function Challenges({ onClose }: { onClose: () => void }): ReactNode {
  const ch = useStore((s) => s.ch), left = (t: number): string => { const s = (t - Date.now()) / 1000; return s > 86_400 ? L(`quedan ${Math.floor(s / 86_400)} días`, `${Math.floor(s / 86_400)} days left`) : L(`quedan ${span(s)}`, `${span(s)} left`); };
  return <Sheet title={L('Retos', 'Challenges')} onClose={onClose}>{ch ? <><div className="sec"><h3>{L('Hoy', 'Today')}<span className="end mute">{left(ch.dayEnds)}</span></h3><ChallengeRows l={ch.day} /></div><div className="sec"><h3>{L('Esta semana', 'This week')}<span className="end mute">{left(ch.weekEnds)}</span></h3><ChallengeRows l={ch.week} /></div><p className="small mute" style={{ marginTop: 14 }}>{L('Son los mismos para todo el mundo. Cuentan las partidas de 3 minutos o más con otra persona.', 'They are the same for everyone. Matches of 3 minutes or more with another person count.')}</p></> : null}</Sheet>;
}
