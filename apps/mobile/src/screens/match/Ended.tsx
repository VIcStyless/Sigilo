import { ArrowsClockwise, BookOpenText, ChatCircleDots, FilmSlate, ShareNetwork, SignOut, Trophy } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { ACHIEVEMENTS, AWARDS, COSMETICS, levelOf, MODES, WHY, type Reward, type View } from '@sigilo/core';
import { teamName, teamVar, winLine } from '../../game/meta.ts';
import { useMatchMap } from '../../game/hooks.ts';
import { L, metres, num, span, X } from '../../lib/i18n.ts';
import { share } from '../../lib/native.ts';
import { post } from '../../lib/net.ts';
import { play } from '../../lib/sound.ts';
import { go, tryIt, useStore } from '../../lib/store.ts';
import { withStage } from '../../map/host.ts';
import { Bar, Btn, Cores, CoreIcon, Face, IB, Sheet } from '../../ui/kit.tsx';
import { doAct } from './act.ts';
import { leaveRoom } from './Lobby.tsx';
import { PovLeft } from './Rec.tsx';
import { RoomChat } from './RoomChat.tsx';

const NONE = {};
export function Ended({ v }: { v: View }): ReactNode {
  const r = v.result, reward = useStore((s) => s.reward), said = useStore((s) => s.said), heard = useStore((s) => s.heard), [chat, setChat] = useState(false), [story, setStory] = useState<string | null>(null), boss = v.host === v.me.id, ref = `${v.id}-${v.round}`, name = (id: string): string => v.players.find((p) => p.id === id)?.name ?? '—'; useMatchMap(v, NONE, true); useEffect(() => { useStore.setState({ toasts: [] }); withStage((s) => { s.setFollow(false); s.fit(v.area, 50); s.map.easeTo({ bearing: s.map.getBearing() + 60, duration: 20_000, easing: (k) => k }); }); }, []);
  if (!r) return null; const won = r.ids.includes(v.me.id) || (!!r.side && v.me.team === r.side), mine = r.rank.find((q) => q.id === v.me.id), title = r.side ? winLine(r.side, v.mode) : r.ids.length === 1 ? L(`Gana ${name(r.ids[0]!)}`, `${name(r.ids[0]!)} wins`) : r.ids.length ? L('Victoria compartida', 'Shared victory') : L('Sin ganador', 'No winner');
  return <section className="page over ended"><main><div className="e-head" style={{ '--c': won ? 'var(--lime-text)' : r.side ? teamVar(r.side) : 'var(--text)' } as object}><small className="dim">{X(MODES[v.mode].name)} · {span(r.secs)}</small><h1>{title}</h1><p className="dim">{X(WHY[r.why])}</p></div>
    <div className="podium">{[1, 0, 2].map((i) => r.rank[i]).map((q, i) => q ? <button type="button" key={q.id} className={`p${i}`} onClick={() => go({ k: 'person', id: q.id })}><Face look={v.players.find((p) => p.id === q.id)?.look} size={i === 1 ? 104 : 76} /><b className="clip">{name(q.id)}</b><span className="mono small">{num(q.score)}</span></button> : <span key={i} />)}</div>
    {reward && <Gains r={reward} />}{mine && <div className="e-stats">{([[metres(v.me.stats.dist), L('andados', 'walked')], [String(v.me.stats.tags), L('capturas', 'tags')], [span(v.me.stats.survived / 1000), L('libre', 'free')], [String(v.me.stats.coins), L('créditos recogidos', 'credits collected')]] as const).map(([a, b]) => <div key={b}><b className="mono">{a}</b><small>{b}</small></div>)}</div>}
    <div className="sec">{r.rank.map((q) => { const p = v.players.find((x) => x.id === q.id); return <div key={q.id} className="li"><span className="mono mute" style={{ width: 22 }}>{q.place}</span><Face look={p?.look} size={38} /><span className="t"><b style={{ color: q.id === v.me.id ? 'var(--lime-text)' : undefined }}>{name(q.id)}</b><small>{[p?.team && MODES[v.mode].kind !== 'solo' ? teamName(p.team, v.mode) : '', ...q.awards.map((a) => X(AWARDS[a]))].filter(Boolean).join(' · ')}</small></span><span className="mono">{num(q.score)}</span></div>; })}</div>
    <div className="col" style={{ marginTop: 16 }}><PovLeft id={ref} /><Btn full icon={FilmSlate} onClick={() => go({ k: 'replay', id: ref })}>{L('Ver la repetición', 'Watch the replay')}</Btn><Btn full icon={BookOpenText} onClick={async () => { const s = await tryIt(() => post<{ x: string }>(`/api/story/${ref}`)); if (s) setStory(s.x); }}>{L('Que me lo cuenten', 'Tell me the story')}</Btn></div></main>
    <footer><div className="row"><IB icon={SignOut} label={L('Salir', 'Leave')} onClick={() => leaveRoom(v)} /><IB icon={ChatCircleDots} label="Chat" n={Math.max(0, said.length - heard)} onClick={() => setChat(true)} />{boss ? <Btn full size="lg" kind="main" icon={ArrowsClockwise} onClick={() => doAct({ k: 'rematch' })}>{L('Otra partida', 'Play again')}</Btn> : <Btn full size="lg" onClick={() => leaveRoom(v)}>{L('Salir', 'Leave')}</Btn>}</div></footer>
    {chat && <RoomChat v={v} onClose={() => setChat(false)} />}{story != null && <Sheet title={L('La crónica', 'The story')} onClose={() => setStory(null)} foot={<Btn full icon={ShareNetwork} onClick={() => share({ title: 'Sigilo', text: story })}>{L('Compartir', 'Share')}</Btn>}><p className="sel" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{story}</p></Sheet>}</section>;
}
/** The bar fills from where it was before the match, level by level. */
export function Gains({ r }: { r: Reward }): ReactNode {
  const calm = useStore((s) => s.prefs.calm), [k, setK] = useState(calm ? 1 : 0), xp = r.before.xp + r.xp * k, lv = levelOf(xp); useEffect(() => { if (calm || !r.xp) return; const t0 = performance.now() + 500; let q = 0, seen = levelOf(r.before.xp).level; const f = (t: number): void => { const x = Math.min(1, Math.max(0, (t - t0) / 1800)), e = 1 - (1 - x) ** 3; setK(e); const l = levelOf(r.before.xp + r.xp * e).level; if (l > seen) { seen = l; play('win'); } if (x < 1) q = requestAnimationFrame(f); }; q = requestAnimationFrame(f); return () => cancelAnimationFrame(q); }, []);
  if (!r.counted && !r.refund) return <p className="small mute" style={{ textAlign: 'center', padding: '6px 0 12px' }}>{L('Las partidas de práctica o de menos de 3 minutos no dan recompensa.', 'Practice matches and those under 3 minutes give no rewards.')}</p>;
  return <div className="box gains"><div className="row between"><b className="disp">{L('Nivel', 'Level')} {lv.level}</b><span className="mono small dim">+{num(r.xp * k)} XP</span><Cores n={Math.round(r.cores * k)} /></div><Bar k={lv.into / lv.need} />{r.challenges.length + r.achievements.length + r.items.length + r.refund > 0 && <div className="col g6" style={{ marginTop: 10 }}>{r.achievements.map((a) => <div key={a.id} className="row small"><Trophy size={18} weight="fill" className="gold" /><span className="grow">{X(ACHIEVEMENTS.find((q) => q.id === a.id)?.name)}</span><Cores n={a.cores} /></div>)}{r.challenges.map((c) => <div key={c.id} className="row small"><CoreIcon /><span className="grow">{L('Reto conseguido', 'Challenge done')}</span><Cores n={c.cores} /></div>)}{r.items.map((i) => <div key={i} className="row small"><Trophy size={18} className="lime" /><span className="grow">{L('Nuevo:', 'New:')} {X(COSMETICS[i]?.name)}</span></div>)}{r.refund > 0 && <div className="row small"><CoreIcon /><span className="grow">{L('Vuelven a tu monedero', 'Back to your wallet')}</span><Cores n={r.refund} /></div>}</div>}</div>;
}
