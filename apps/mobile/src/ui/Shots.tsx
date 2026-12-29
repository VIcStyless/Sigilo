import { ArrowsClockwise, CameraSlash, Flag, MapPinLine, X as XIcon } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Shots } from '@sigilo/core';
import { L } from '../lib/i18n.ts';
import { onBack } from '../lib/native.ts';
import { media } from '../lib/net.ts';
import { Btn, IB } from './kit.tsx';
import { ReportSheet } from './Report.tsx';

function Pic({ id, className, alt = '' }: { id?: string | undefined; className?: string; alt?: string }): ReactNode { const [bad, setBad] = useState(false); useEffect(() => setBad(false), [id]); return bad || !id ? <span className={`shot-gone ${className ?? ''}`}><CameraSlash size={26} /></span> : <img className={className} src={media(id)} alt={alt} draggable={false} onError={() => setBad(true)} />; }
/** Small version of the photo of a ping: the front camera sits in the corner of the rear one. */
export const Shot = ({ cam, name, color, on, w = 88, onClick }: { cam: Shots; name?: string | undefined; color?: string | undefined; on?: boolean; w?: number; onClick: () => void }): ReactNode => <button type="button" className="shot" aria-pressed={!!on} aria-label={name ? L(`Foto de ${name}`, `Photo from ${name}`) : L('Foto', 'Photo')} style={{ width: w, '--c': color ?? 'var(--line2)' } as object} onClick={onClick}><Pic id={cam.back ?? cam.front} />{cam.back && cam.front && <Pic id={cam.front} className="in" />}{name && <span className="clip">{name}</span>}</button>;

export interface ShotRow { key: string; cam: Shots; name: string; color?: string; sub?: string; who?: string; go?: () => void }
/** The photos of the pings, one by one and as big as the screen allows. */
export function ShotView({ list, first, onClose, goLabel }: { list: ShotRow[]; first?: string | undefined; onClose: () => void; goLabel: string }): ReactNode {
  const [key, setKey] = useState(first ?? list[0]?.key), [flip, setFlip] = useState(false), [rep, setRep] = useState(false), i = Math.max(0, list.findIndex((s) => s.key === key)), s = list[i]; useEffect(() => onBack(() => { onClose(); return true; }), []); useEffect(() => setFlip(false), [key]); if (!s) return null;
  const both = !!s.cam.back && !!s.cam.front, main = flip ? s.cam.front : s.cam.back ?? s.cam.front, other = flip ? s.cam.back : s.cam.front;
  return <div className="cover shots" role="dialog" aria-modal="true" aria-label={L('Fotos de los pings', 'Ping photos')}><header><div className="grow"><h2 className="clip" style={{ color: s.color }}>{s.name}</h2>{s.sub && <p className="small dim">{s.sub}</p>}</div>{s.who && <IB icon={Flag} label={L('Denunciar esta foto', 'Report this photo')} onClick={() => setRep(true)} />}<IB icon={XIcon} label={L('Cerrar', 'Close')} onClick={onClose} /></header>
    <div className="shot-big" onClick={() => list.length > 1 && !both && setKey(list[(i + 1) % list.length]!.key)}><Pic id={main} alt={L(`Lo que ve ${s.name}`, `What ${s.name} sees`)} />{both && <button type="button" className="in" aria-label={L('Cambiar de cámara', 'Switch camera')} onClick={(e) => { e.stopPropagation(); setFlip(!flip); }}><Pic id={other} /><ArrowsClockwise size={18} weight="bold" /></button>}</div>
    {list.length > 1 && <div className="chips shot-strip">{list.map((q) => <Shot key={q.key} cam={q.cam} w={58} on={q.key === s.key} color={q.color} onClick={() => setKey(q.key)} />)}</div>}{s.go && <Btn full kind="main" icon={MapPinLine} onClick={s.go}>{goLabel}</Btn>}{rep && s.who && <ReportSheet target={s.who} refer={`snap:${main}`} onClose={() => setRep(false)} />}</div>;
}
