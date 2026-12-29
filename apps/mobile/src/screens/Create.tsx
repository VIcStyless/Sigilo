import { ArrowLeft, BookmarkSimple, Robot, Sparkle } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cleanSettings, cleanShape, MODES } from '@sigilo/core';
import { useDraft } from '../game/draft.ts';
import { Designer, ModeTab, OptionsTab, Presets, useZoneOnMap, ZoneTab, type Plan } from '../game/Setup.tsx';
import { L, X } from '../lib/i18n.ts';
import { post, send } from '../lib/net.ts';
import { back, home, tryIt, useStore } from '../lib/store.ts';
import { Btn, IB, Range, Seg } from '../ui/kit.tsx';
import { LayersBtn, Side, usePad } from '../ui/MapBits.tsx';

export type Tab = 'zone' | 'mode' | 'opts';
export function Panel({ plan, put, foot, onBack, title, tab, setTab }: { plan: Plan; put: (p: Partial<Plan>) => void; foot: ReactNode; onBack: () => void; title: string; tab: Tab; setTab: (t: Tab) => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), [pick, setPick] = useState<'ai' | 'saved' | null>(null); usePad(box, 70); useZoneOnMap(plan.area); useEffect(() => { body.current?.scrollTo(0, 0); }, [tab]);
  return <div className="ui setup"><div className="s-top"><IB tile icon={ArrowLeft} label={L('Volver', 'Back')} onClick={onBack} /><span className="s-title clip">{title}</span></div><Side><LayersBtn /></Side>
    <div className={`s-panel on-${tab}`} ref={box}><div className="row" style={{ padding: '18px 16px 10px', gap: 4 }}><div className="grow"><Seg value={tab} label={L('Preparar la partida', 'Set up the match')} opts={[['zone', L('Zona', 'Zone')], ['mode', L('Modo', 'Mode')], ['opts', L('Ajustes', 'Options')]]} onChange={setTab} /></div><IB icon={Sparkle} label={L('Describir con palabras', 'Describe in words')} onClick={() => setPick('ai')} /><IB icon={BookmarkSimple} label={L('Ajustes guardados', 'Saved settings')} onClick={() => setPick('saved')} /></div>
      <div className="s-body" ref={body}>{tab === 'zone' ? <ZoneTab plan={plan} put={put} /> : tab === 'mode' ? <ModeTab plan={plan} put={put} /> : <OptionsTab plan={plan} put={put} />}</div><div className="s-foot">{foot}</div></div>
    {pick === 'ai' && <Designer put={(p) => { put(p); setTab('mode'); }} onClose={() => setPick(null)} />}{pick === 'saved' && <Presets plan={plan} put={put} onClose={() => setPick(null)} />}</div>;
}
export function Create(): ReactNode {
  const d = useDraft(), live = useStore((s) => s.live), [tab, setTab] = useState<Tab>('zone'), m = MODES[d.mode], ok = !!d.area && !!cleanShape(d.area), next = tab === 'zone' ? 'mode' : null;
  useStore((s) => s.prefs);
  const make = async (): Promise<void> => { const cfg = cleanSettings(d.cfg, m.defaults, d.mode), r = await tryIt(() => post<{ code: string }>('/api/rooms', { mode: d.mode, area: cleanShape(d.area), cfg, ...(d.name && { name: d.name }), bots: d.bots })); if (r) { send({ k: 'join', code: r.code }); home(); } };
  return <Panel plan={d} put={(p) => useDraft.setState(p)} tab={tab} setTab={setTab} onBack={back} title={d.bots ? L('Práctica', 'Practice') : L('Nueva partida', 'New match')} foot={<>
    {d.bots > 0 && tab !== 'opts' && <Range label={<span className="row g6"><Robot size={18} />{L('Rivales del juego', 'Game rivals')}</span>} value={d.bots} min={1} max={15} show={String} onChange={(bots) => useDraft.setState({ bots })} />}
    <div className="row"><button type="button" className="s-sum" onClick={() => setTab('mode')}><b>{X(m.name)}</b><small className="clip">{X(m.line)}</small></button>{next ? <Btn kind="main" disabled={!ok} onClick={() => setTab(next)}>{L('Elegir modo', 'Pick a mode')}</Btn> : <Btn kind="main" disabled={!ok || !live} onClick={make}>{L('Abrir sala', 'Open room')}</Btn>}</div></>} />;
}
