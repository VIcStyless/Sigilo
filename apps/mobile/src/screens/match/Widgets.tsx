import { Bomb, FlagBanner, Flask, HardDrives, ShieldCheck, Target, Virus, type Icon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { clueText, dist, ITEMS, mission, type Effect, type ItemId, type View } from '@sigilo/core';
import { ITEM_ICON } from '../../game/meta.ts';
import { myAt } from '../../game/world.ts';
import { useMic, useTick } from '../../game/hooks.ts';
import { clock, L, metres, nth, num, X } from '../../lib/i18n.ts';
import { matchNow } from '../../lib/store.ts';
import { Bar } from '../../ui/kit.tsx';
import { Arrow } from './Overlays.tsx';

const name = (v: View, id?: string): string => (id === v.me.id ? L('tú', 'you') : v.players.find((p) => p.id === id)?.name ?? L('alguien', 'someone'));
const Row = ({ icon: I, tone, children, right }: { icon?: Icon; tone?: string; children: ReactNode; right?: ReactNode }): ReactNode => <div className="wline" style={tone ? { color: tone } : undefined}>{I && <I size={20} weight="fill" />}<span className="grow">{children}</span>{right}</div>;
const HEAT = [['Helado', 'Freezing', '#5aa2ff'], ['Frío', 'Cold', '#7fe7ff'], ['Templado', 'Warm', '#ffd23f'], ['Caliente', 'Hot', '#ff9b2f'], ['Ardiendo', 'Burning', '#ff4a3d']] as const;
export function Heat({ v }: { v: View }): ReactNode { const t = v.me.mode.temp; if (!t || v.phase !== 'playing') return null; const [es, en, c] = HEAT[Math.max(0, Math.min(4, t.l))]!; return <div className="heat" role="status"><b style={{ color: c }}>{L(es, en)}</b><div>{HEAT.map((h, i) => <i key={i} style={{ background: i <= t.l ? h[2] : undefined }} />)}</div><span className="small dim">{t.tr > 0 ? L('te acercas', 'getting closer') : t.tr < 0 ? L('te alejas', 'moving away') : L('igual', 'no change')}</span></div>; }
function Mic({ v }: { v: View }): ReactNode { const { lvl, err } = useMic(v), lim = 0.95 - v.cfg.noise * 0.11; return err ? <Row tone="var(--bad)">{L('Permite el micrófono: sin él, este modo no funciona.', 'Allow the microphone: this mode needs it.')}</Row> : <div className="wline"><span className="small dim">{L('Tu ruido', 'Your noise')}</span><div className="mic grow"><i style={{ transform: `scaleX(${lvl})`, background: lvl > lim ? 'var(--bad)' : 'var(--lime)' }} /><u style={{ left: `${lim * 100}%` }} /></div></div>; }
/** The one line that explains what this mode wants from you right now. */
export function ModeLine({ v }: { v: View }): ReactNode {
  useTick(400); const n = matchNow(), m = v.me.mode, d = v.mode2, me = v.me.id, live = v.phase === 'playing'; if (v.me.hold) return <div className="wline"><span className="small">{L('Aguanta aquí', 'Hold here')}</span><div className="grow"><Bar k={v.me.hold.pct} /></div><span className="mono small">{Math.round(v.me.hold.pct * 100)}%</span></div>;
  switch (v.mode) {
    case 'bomb': return live && d.bomb ? <Row icon={Bomb} tone={d.bomb.who === me ? 'var(--hunt)' : undefined} right={d.bomb.until ? <b className="mono">{clock(d.bomb.until - n)}</b> : <span className="small mute">{L('mecha oculta', 'hidden fuse')}</span>}>{d.bomb.who === me ? L('Tienes la bomba. ¡Pásala!', 'You have the bomb. Pass it on!') : L(`La bomba la tiene ${name(v, d.bomb.who)}`, `${name(v, d.bomb.who)} has the bomb`)}</Row> : null;
    case 'flag': return <Row icon={FlagBanner} right={<b className="mono"><span style={{ color: '#ff5a6e' }}>{d.score?.red ?? 0}</span> · <span style={{ color: '#5aa2ff' }}>{d.score?.blue ?? 0}</span></b>}>{m.flag ? L('Llevas su bandera. Tráela a la tuya.', 'You have their flag. Bring it to yours.') : v.me.status === 'frozen' ? L('Te han pillado: vuelve a tu bandera.', 'You were tagged: go back to your flag.') : d.golden ? L('La próxima bandera gana', 'Next flag wins') : L(`Gana quien llegue a ${v.cfg.flagGoal}`, `First to ${v.cfg.flagGoal} wins`)}</Row>;
    case 'assassin': { const t = v.players.find((p) => p.id === m.target); return live && t && v.me.status === 'active' ? <Row icon={Target} tone="var(--hunt)">{L('Tu objetivo:', 'Your target:')} <b>{t.name}</b></Row> : null; }
    case 'infection': return m.cure ? <Row icon={Flask} tone="var(--good)">{L('Tienes el antídoto. Acércate a un zombi.', 'You have the antidote. Get close to a zombie.')}</Row> : v.me.team === 'hunter' ? <Row icon={Virus}>{L(`Quedan ${v.left.hider} sin infectar`, `${v.left.hider} not infected yet`)}</Row> : null;
    case 'extraction': return v.me.team === 'hider' ? <Row icon={HardDrives} right={<b className="mono">{m.data ?? 0}/{v.cfg.dataGoal}</b>}>{(m.data ?? 0) >= v.cfg.dataGoal ? (d.exit ? L('Corre a la salida', 'Run to the exit') : L('Ya los tienes. Espera a que se abra la salida.', 'You have them. Wait for the exit to open.')) : L('Datos robados', 'Data stolen')}</Row> : <Row icon={HardDrives}>{L(`Han escapado ${d.escaped ?? 0}`, `${d.escaped ?? 0} escaped`)}</Row>;
    case 'gold': return <Row right={<b className="mono gold">{num(m.gold ?? 0)}</b>}>{L('Tu oro', 'Your gold')}{rank(v)}</Row>;
    case 'summit': return <Row right={<b className="mono">{num(m.pts ?? 0)}</b>}>{L('Tus puntos', 'Your points')}{rank(v)}</Row>;
    case 'meteor': return live ? <Row right={d.nextWave ? <b className="mono">{clock(d.nextWave - n)}</b> : null}>{L(`Oleada ${d.wave ?? 0}`, `Wave ${d.wave ?? 0}`)}</Row> : null;
    case 'mystery': return v.me.role === 'killer' ? <Row icon={Target} tone="var(--hunt)">{L('Eres el asesino. Que nadie lo note.', 'You are the murderer. Let nobody notice.')}</Row> : live ? <Clues v={v} /> : null;
    case 'vip': return v.me.team === 'hider' ? <Row icon={ShieldCheck} right={<b className="mono">{v.me.role === 'vip' ? m.stops ?? 0 : Math.max(0, v.cfg.vipStops - v.objs.filter((o) => o.k === 'stop').length)}/{v.cfg.vipStops}</b>}>{v.me.role === 'vip' ? L('Paradas visitadas', 'Stops visited') : L('Protege al VIP. Paradas:', 'Protect the VIP. Stops:')}</Row> : null;
    case 'silence': return v.me.team === 'hider' && live && v.me.status === 'active' ? <Mic v={v} /> : null;
    case 'sardines': return v.me.team === 'hunter' ? <Row>{L(`Seguís buscando ${v.left.hunter}`, `${v.left.hunter} still searching`)}</Row> : <Row>{L(`En el escondite sois ${v.left.hider}`, `${v.left.hider} of you in the hiding place`)}</Row>;
    default: return null;
  }
}
const rank = (v: View): string => { const l = [...v.players].filter((p) => p.team === 'solo').sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), i = l.findIndex((p) => p.id === v.me.id); return i < 0 ? '' : ` · ${nth(i + 1)} ${L('de', 'of')} ${l.length}`; };
function Clues({ v }: { v: View }): ReactNode { const [open, set] = useState(false), l = v.me.mode.clues ?? [], n = v.me.mode.tasks ?? 0; return <><button type="button" className="wline" onClick={() => set(!open)}><span className="grow">{v.me.mode.armed ? L('Tienes un arma: acusa a quien creas', 'You are armed: accuse whoever you suspect') : L('Tareas hechas', 'Tasks done')}</span>{!v.me.mode.armed && <b className="mono">{n}/{v.cfg.weaponTasks}</b>}<span className="small lime disp">{L(`${l.length} pistas`, `${l.length} clues`)}</span></button>{open && <ul className="small dim" style={{ paddingLeft: 18 }}>{l.length ? l.map((x) => <li key={x}>{X(clueText(x, (id) => name(v, id))).replace(/^(Pista|Clue): /, '')}</li>) : <li>{L('Haz tareas para conseguir pistas.', 'Complete tasks to get clues.')}</li>}</ul>}</>; }
export function MissionLine({ v }: { v: View }): ReactNode { useTick(500); const m = v.me.mission, at = myAt(v); if (!m || v.phase !== 'playing' || v.me.status !== 'active') return null; return <div className="wline small">{m.at && at ? <Arrow from={at} to={m.at} size={18} /> : null}<span className="grow">{X(mission(m.k)).replace(/^(Misión|Mission): (.)/, (_, __, c: string) => c.toUpperCase())}{m.at && at ? ` · ${metres(dist(at, m.at))}` : ''}</span>{m.goal > 1 && <span className="mono">{Math.floor(m.prog)}/{m.goal}</span>}<span className="gold mono">+{m.pay}</span></div>; }

const FX: Record<string, [string, string, boolean]> = { immune: ['Inmune', 'Immune', true], exposed: ['Te ven', 'Seen live', false], stuck: ['Atrapado', 'Stuck', false], glue: ['Atrapado', 'Stuck', false], locked: ['Congelado', 'Frozen', false], jammed: ['Tienda bloqueada', 'Shop locked', false], blackout: ['Sin mapa', 'No map', false], antidote: ['Antídoto', 'Antidote', true] };
const BAD = new Set(['exposed', 'stuck', 'glue', 'locked', 'jammed', 'blackout']);
/** What is acting on you right now, and for how long. */
export function Effects({ v }: { v: View }): ReactNode {
  useTick(500); const n = matchNow(), l = v.me.fx.filter((f) => f.k !== 'tagcd' && f.until > n); if (!l.length) return null;
  return <div className="chips fx">{l.map((f: Effect, i) => { const I = ITEM_ICON[f.k as ItemId], own = Object.hasOwn(ITEMS, f.k) && !BAD.has(f.k), left = f.until - n; return <span key={`${f.k}${i}`} className="chip" style={BAD.has(f.k) ? { color: 'var(--bad)' } : { color: 'var(--text)' }}>{I && <I size={16} weight="fill" />}{own ? X(ITEMS[f.k as ItemId].name) : FX[f.k] ? L(FX[f.k]![0], FX[f.k]![1]) : f.k}{left < 86_400_000 / 2 && <span className="mono tiny">{clock(left)}</span>}</span>; })}</div>;
}
/** Whether the danger is near, for those who play without sound. */
export const Danger = ({ level }: { level: number }): ReactNode => (level ? <div className={`danger d${level}`} aria-hidden /> : null);
