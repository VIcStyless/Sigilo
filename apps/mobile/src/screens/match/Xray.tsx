import { CubeTransparent, LockSimple } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { itemAllowed, itemPrice, ITEMS, type View } from '@sigilo/core';
import { useTick } from '../../game/hooks.ts';
import { clock, L, metres, X } from '../../lib/i18n.ts';
import { matchNow } from '../../lib/store.ts';
import { withStage } from '../../map/host.ts';
import { Btn, Credits, Out, Sheet } from '../../ui/kit.tsx';
import { doAct } from './act.ts';

const D = ITEMS.xray;
/** Time left of X-ray, or 0. */
export const xrayLeft = (v: View): number => Math.max(0, (v.me.fx.find((f) => f.k === 'xray')?.until ?? 0) - matchNow());
const usable = (v: View): boolean => v.me.status === 'active' && itemAllowed('xray', v.me.team, v.mode, v.cfg);
/** Locked, ready, working or charging, all in the same button. */
export function XrayBtn({ v }: { v: View }): ReactNode {
  const n = useTick(300), [open, setOpen] = useState(false); if (!usable(v)) return null; const has = v.me.kit.includes('xray'), left = xrayLeft(v), cd = (v.me.cds.xray ?? 0) - n, whole = (D.cd + D.dur!) * 1000, k = left ? 1 : cd > 0 ? 1 - cd / whole : 1, text = !has ? L('Rayos X, sin desbloquear', 'X-ray, locked') : left ? L('Rayos X en marcha', 'X-ray is on') : cd > 0 ? L(`Rayos X, listos en ${clock(cd)}`, `X-ray, ready in ${clock(cd)}`) : L('Usar los rayos X', 'Use X-ray');
  return <><button type="button" className={`ib tile xr-btn ${left ? 'on' : has && cd <= 0 ? 'ready' : ''}`} aria-label={text} title={text} style={{ '--k': k } as object} onClick={() => { if (!has) setOpen(true); else if (!left) void doAct({ k: 'use', item: 'xray' }); }}><CubeTransparent size={22} weight={left ? 'fill' : 'bold'} />{!has ? <LockSimple className="lock" size={13} weight="fill" /> : !left && cd > 0 ? <span className="mono">{Math.ceil(cd / 1000)}</span> : null}</button>{open && <Out><Unlock v={v} onClose={() => setOpen(false)} /></Out>}</>;
}
function Unlock({ v, onClose }: { v: View; onClose: () => void }): ReactNode {
  const cost = v.me.bag.includes('xray') ? 0 : itemPrice('xray', v.cfg), early = v.phase === 'hiding', short = cost > v.me.credits;
  return <Sheet title={X(D.name)} onClose={onClose} foot={<Btn full size="lg" kind="main" disabled={early || short} onClick={async () => { if (await doAct({ k: 'buy', item: 'xray' })) onClose(); }}>{early ? L('Cuando empiece la caza', 'Once the hunt starts') : short ? L(`Te faltan ${cost - v.me.credits} créditos`, `You need ${cost - v.me.credits} more credits`) : <>{L('Desbloquear', 'Unlock')} <Credits n={cost} /></>}</Btn>}><div className="xr-hero"><CubeTransparent size={72} weight="duotone" /></div><p>{L(`Durante ${D.dur} segundos la ciudad se vuelve de cristal y ves a tus rivales a través de las paredes, a menos de ${metres(D.r!)} y a la altura a la que están.`, `For ${D.dur} seconds the city turns to glass and you see your rivals through the walls, within ${metres(D.r!)} and at the height they are at.`)}</p><p className="small dim" style={{ marginTop: 10 }}>{L(`Se recarga en ${D.cd} segundos y dura hasta que acabe la partida. A quien veas le llega un aviso.`, `It recharges in ${D.cd} seconds and lasts until the match ends. Whoever you see gets a warning.`)}</p></Sheet>;
}
/** What is over the screen while it works, on the map and through the camera. */
export function XrayView({ v, map = true }: { v: View; map?: boolean }): ReactNode {
  useTick(200); const left = xrayLeft(v), on = left > 0, seen = v.me.fx.find((f) => f.k === 'xray')?.ids?.length ?? 0;
  useEffect(() => { if (!map || !on) return; withStage((s) => s.xray(D.r!)); return () => withStage((s) => s.xray(null)); }, [map, on]); if (!on) return null;
  return <div className="xr-view" aria-hidden><i /><i /><i /><i /><div className="xr-top"><b className="disp">{X(D.name)}</b><span className="mono">{(left / 1000).toFixed(1)}</span><div className="bar"><i style={{ transform: `scaleX(${Math.min(1, left / (D.dur! * 1000))})` }} /></div><small>{seen ? L(`${seen} ${seen === 1 ? 'rival localizado' : 'rivales localizados'}`, `${seen} ${seen === 1 ? 'rival found' : 'rivals found'}`) : L('Nadie a la vista', 'Nobody in sight')}</small></div></div>;
}
