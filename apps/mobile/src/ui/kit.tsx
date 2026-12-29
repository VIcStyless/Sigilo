import { ArrowLeft, CircleNotch, type Icon as IconType, User, X } from '@phosphor-icons/react';
import { createContext, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { Presence } from '@sigilo/core';
import { L, num } from '../lib/i18n.ts';
import { onBack } from '../lib/native.ts';
import { tap } from '../lib/sound.ts';
import { portrait, portraitNow } from '../three/portrait.ts';

export type Kind = 'main' | 'soft' | 'bad' | 'hunt' | 'text';
interface BtnProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> { kind?: Kind; size?: 'sm' | 'lg'; icon?: IconType; busy?: boolean; full?: boolean; onClick?: () => unknown }
/** Waits for what it started: while that runs it cannot be pressed twice. */
export function Btn({ kind = 'soft', size, icon: I, busy, full, onClick, children, className = '', disabled, ...p }: BtnProps): ReactNode {
  const [run, setRun] = useState(false), live = useRef(true); useEffect(() => { live.current = true; return () => { live.current = false; }; }, []); const b = busy || run;
  return <button type="button" {...p} disabled={disabled || b} className={`btn ${kind} ${size ?? ''} ${full ? 'full' : ''} ${className}`} onClick={() => { tap(); const r = onClick?.(); if (r instanceof Promise) { setRun(true); void r.finally(() => { if (live.current) setRun(false); }); } }}>{b ? <CircleNotch className="spin" size={18} weight="bold" /> : I && <I size={size === 'sm' ? 16 : 20} weight="bold" />}{children}</button>;
}
interface IBProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> { icon: IconType; label: string; on?: boolean; tile?: boolean; size?: number; n?: number; onClick?: () => unknown }
export const IB = ({ icon: I, label, on, tile, size = 22, n, onClick, className = '', ...p }: IBProps): ReactNode => <button type="button" {...p} aria-label={label} title={label} className={`ib ${tile ? 'tile' : ''} ${on ? 'on' : ''} ${className}`} onClick={() => { tap(); onClick?.(); }}><I size={size} weight={on ? 'fill' : 'bold'} />{n ? <span className="num" style={{ position: 'absolute', top: 3, right: 3 }}>{n > 99 ? '99+' : n}</span> : null}</button>;

export function Page({ title, sub, onBack: back, actions, children, foot, flush, over, cls = '', lead }: { title?: ReactNode; sub?: ReactNode; onBack?: () => void; actions?: ReactNode; children: ReactNode; foot?: ReactNode; flush?: boolean; over?: boolean; cls?: string; lead?: ReactNode }): ReactNode {
  return <section className={`page ${over ? 'over' : 'tab'} ${cls}`}>{title != null && <header className={back ? 'has-back' : ''}>{back && <IB icon={ArrowLeft} label={L('Volver', 'Back')} onClick={back} />}{lead}<div className="grow"><h1 className="clip">{title}</h1>{sub && <div className="sub clip">{sub}</div>}</div>{actions}</header>}<main className={flush ? 'flush' : ''}>{children}</main>{foot && <footer>{foot}</footer>}</section>;
}
/** Bottom panel. It closes with the back button, by touching outside or by dragging it down. */
export function Sheet({ title, onClose, children, tall, foot, lock }: { title?: ReactNode; onClose: () => void; children: ReactNode; tall?: boolean; foot?: ReactNode; lock?: boolean }): ReactNode {
  const el = useRef<HTMLDivElement>(null), y0 = useRef(0), close = useRef(onClose), id = useId(); close.current = onClose;
  useEffect(() => { const was = document.activeElement as HTMLElement | null; el.current?.focus({ preventScroll: true }); const off = onBack(() => { if (!lock) close.current(); return true; }), key = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !lock) close.current(); }; addEventListener('keydown', key); return () => { off(); removeEventListener('keydown', key); was?.focus?.({ preventScroll: true }); }; }, [lock]);
  const move = (dy: number, end: boolean): void => { const s = el.current; if (!s) return; s.style.transition = end ? 'transform .25s var(--ease)' : 'none'; s.style.transform = end ? '' : `translateY(${Math.max(0, dy)}px)`; };
  return <><div className="veil" onClick={() => !lock && onClose()} /><div ref={el} className={`sheet ${tall ? 'tall' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} style={{ outline: 'none' }}>
    <header onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; y0.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.clientY - y0.current, false); }} onPointerUp={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const d = e.clientY - y0.current; move(0, true); if (d > 90 && !lock) onClose(); }}><h2 id={id} className="grow">{title}</h2>{!lock && <IB icon={X} label={L('Cerrar', 'Close')} onClick={onClose} />}</header>
    <div className="body">{children}</div>{foot && <footer>{foot}</footer>}</div></>;
}
/** `end` is a button inside the box, at the end. */
export function Field({ label, hint, err, area, end, ...p }: { label: string; hint?: ReactNode; err?: string | null; area?: boolean; end?: ReactNode } & InputHTMLAttributes<HTMLInputElement>): ReactNode {
  const id = useId(), Tag = (area ? 'textarea' : 'input') as 'input', box = <label className="field" htmlFor={id}><span>{label}</span><Tag id={id} autoComplete="off" {...p} aria-invalid={!!err} aria-describedby={err || hint ? `${id}h` : undefined} />{(err || hint) && <small id={`${id}h`} className={err ? 'err' : ''}>{err || hint}</small>}</label>;
  return end ? <div className="with-end">{box}{end}</div> : box;
}
export const Switch = ({ on, onChange, label, help, disabled }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode; help?: ReactNode; disabled?: boolean }): ReactNode => <button type="button" className="sw" role="switch" aria-checked={on} disabled={disabled} onClick={() => { tap(); onChange(!on); }}><span className="t">{label}{help && <small>{help}</small>}</span><span className="k" /></button>;
/** Slider with an optional curve, for ranges that go from metres to kilometres. */
export function Range({ label, help, value, min, max, step = 1, show, onChange, curve = 1, disabled }: { label?: ReactNode; help?: ReactNode; value: number; min: number; max: number; step?: number; show: (v: number) => string; onChange: (v: number) => void; curve?: number; disabled?: boolean }): ReactNode {
  const to = (v: number): number => ((v - min) / (max - min || 1)) ** (1 / curve), from = (k: number): number => Math.min(max, Math.max(min, Math.round((min + k ** curve * (max - min)) / step) * step)), id = useId();
  return <div className="rng"><label htmlFor={id} className="top">{label}<b>{show(value)}</b></label>{help && <small>{help}</small>}<input id={id} type="range" min={0} max={1000} value={Math.round(to(value) * 1000)} disabled={disabled} aria-valuetext={show(value)} style={{ '--p': `${to(value) * 100}%` } as object} onChange={(e) => { const v = from(Number(e.target.value) / 1000); if (v !== value) onChange(Number(v.toFixed(4))); }} onKeyDown={(e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); onChange(Math.min(max, Math.max(min, value + d * step))); } }} /></div>;
}
export const Seg = <V extends string>({ value, opts, onChange, label }: { value: V; opts: [V, ReactNode][]; onChange: (v: V) => void; label?: string }): ReactNode => <div className="seg" role="group" aria-label={label}>{opts.map(([v, x]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => { tap(); onChange(v); }}>{x}</button>)}</div>;
export const Chip = ({ on, onClick, icon: I, children, ...p }: { on?: boolean; onClick?: () => void; icon?: IconType; children?: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>): ReactNode => onClick ? <button type="button" className="chip" aria-pressed={!!on} {...p} onClick={() => { tap(); onClick(); }}>{I && <I size={16} weight="bold" />}{children}</button> : <span className={`chip ${on ? 'on' : ''}`}>{I && <I size={16} weight="bold" />}{children}</span>;
export const Empty = ({ icon: I, title, children, action }: { icon: IconType; title: string; children?: ReactNode; action?: ReactNode }): ReactNode => <div className="empty"><I size={40} weight="duotone" /><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
export const Note = ({ icon: I, tone = '', children }: { icon: IconType; tone?: '' | 'bad' | 'warn' | 'good'; children: ReactNode }): ReactNode => <div className={`note ${tone}`} role={tone === 'bad' ? 'alert' : undefined}><I size={20} weight="bold" /><div className="grow">{children}</div></div>;
export const Bar = ({ k, color }: { k: number; color?: string }): ReactNode => <div className="bar" style={color ? { '--c': color } as object : undefined}><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, k))})` }} /></div>;
export const Busy = (): ReactNode => <div className="empty"><CircleNotch className="spin" size={28} weight="bold" /></div>;

/** Head shot of somebody's character with their frame. */
export function Face({ look, size = 44, on, name }: { look: unknown; size?: number; on?: Presence; name?: string }): ReactNode {
  const [src, setSrc] = useState(() => portraitNow(look)), key = JSON.stringify(look); useEffect(() => { let live = true; const q = portraitNow(look); if (q) setSrc(q); else void portrait(look).then((u) => { if (live) setSrc(u); }); return () => { live = false; }; }, [key]);
  const f = (look as { frame?: string } | null)?.frame ?? 'line'; return <span className={`face f-${f}`} style={{ width: size, height: size }}>{src ? <img src={src} alt={name ?? ''} draggable={false} /> : src === '' && <User size={size * 0.72} weight="fill" color="var(--mute)" />}{on && on !== 'off' && <span className={`st ${on}`} title={on === 'play' ? L('Jugando', 'Playing') : L('En línea', 'Online')} />}</span>;
}
const SIG = (id: string): string => {
  // A mirrored mark on a 5x5 grid: every group gets its own, and it always looks like a badge.
  let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; const bit = (n: number): number => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; return h % n; }, P = (x: number, y: number): string => `${8 + x * 12} ${8 + y * 12}`, both = (a: [number, number][]): string => [a, a.map(([x, y]) => [4 - x, y] as [number, number])].map((l) => `M${l.map(([x, y]) => P(x, y)).join('L')}`).join('');
  const top = ([[[2, 0], [0, 1]], [[2, 0], [1, 0], [0, 1]], [[1, 0], [0, 1]], [[0, 0], [0, 1]]] as [number, number][][])[bit(4)]!, side = ([[[0, 1], [0, 3]], [[0, 1], [1, 2], [0, 3]], [[0, 1], [0, 2], [1, 3]]] as [number, number][][])[bit(3)]!, end = side.at(-1)!, low = ([[end, [2, 4]], [end, [1, 4]], [end, [1, 4], [2, 4]]] as [number, number][][])[bit(3)]!, mid = ['M32 32h0', 'M32 20v24', 'M20 32h24', 'M32 20L20 32L32 44L44 32Z', 'M26 32h12'][bit(5)]!;
  return both(top) + both(side) + both(low) + mid;
};
/** A mark drawn from an id with the same stroke as the logo: nobody shares theirs. */
export const Sigil = ({ id, size = 24, w = 5 }: { id: string; size?: number; w?: number }): ReactNode => <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="square" strokeLinejoin="miter" aria-hidden><path d={SIG(id)} /></svg>;
export const Logo = ({ size = 40 }: { size?: number }): ReactNode => <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth={6} strokeLinecap="square" aria-label="Sigilo"><path d="M46 12H26L14 24v8h22v8L24 52H14" /><path d="M46 25v7" /></svg>;
export const CoreIcon = ({ size = 15 }: { size?: number }): ReactNode => <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden><path d="M8 0l5.5 8L8 16 2.5 8z" fill="var(--core)" /><path d="M8 0l5.5 8H8z" fill="#fff" opacity=".45" /></svg>;
export const CreditIcon = ({ size = 15 }: { size?: number }): ReactNode => <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7.5" fill="var(--gold)" /><path d="M10.8 4.6H7L5 6.6V8h4v1.4l-2 2H5" fill="none" stroke="#3a2a00" strokeWidth="1.5" /></svg>;
export const Cores = ({ n, size }: { n: number; size?: number }): ReactNode => <span className="money core"><CoreIcon {...(size && { size })} />{num(n)}<span className="sr">{L('Núcleos', 'Cores')}</span></span>;
export const Credits = ({ n, size }: { n: number; size?: number }): ReactNode => <span className="money gold"><CreditIcon {...(size && { size })} />{num(n)}<span className="sr">{L('créditos', 'credits')}</span></span>;

/* ---------- questions ---------- */
interface Ask { title: string; text?: ReactNode; ok: string; no?: string; kind?: Kind; input?: { label: string; value?: string; max?: number; area?: boolean; placeholder?: string }; done: (v: string | null) => void }
const useAsk = create<{ q: Ask | null }>()(() => ({ q: null }));
/** Resolves to true, or to the text when there is a field, and to null when cancelled. */
export const ask = (q: Omit<Ask, 'done'>): Promise<string | null> => new Promise((ok) => useAsk.setState({ q: { ...q, done: (v) => { useAsk.setState({ q: null }); ok(v); } } }));
export function Asker(): ReactNode {
  const q = useAsk((s) => s.q), [v, setV] = useState(''); useEffect(() => { setV(q?.input?.value ?? ''); return q ? onBack(() => { q.done(null); return true; }) : undefined; }, [q]); if (!q) return null;
  return <div className="dialog" role="alertdialog" aria-modal="true" aria-label={q.title} onClick={(e) => e.target === e.currentTarget && q.done(null)}><div className="pop"><h2>{q.title}</h2>{q.text && <div className="dim">{q.text}</div>}{q.input && <Field autoFocus label={q.input.label} value={v} maxLength={q.input.max} placeholder={q.input.placeholder} {...(q.input.area && { area: true })} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !q.input?.area && v.trim()) q.done(v.trim()); }} />}<div className="row" style={{ marginTop: 6 }}><Btn full onClick={() => q.done(null)}>{q.no ?? L('Cancelar', 'Cancel')}</Btn><Btn full kind={q.kind ?? 'main'} disabled={!!q.input && !v.trim()} onClick={() => q.done(q.input ? v.trim() : 'yes')}>{q.ok}</Btn></div></div></div>;
}
/** Takes a panel out of the small box of the button that opened it, up to the whole screen. */
export const Out = ({ children }: { children: ReactNode }): ReactNode => { const at = document.querySelector('.ar') ?? document.querySelector('.ui') ?? document.querySelector('#root')!; return createPortal(children, at); };
/** Tells children whether they are being shown on top of the map. */
export const OnMap = createContext(false); export const useOnMap = (): boolean => useContext(OnMap);
export function useNow(ms = 500): number { const [n, set] = useState(Date.now); useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, [ms]); return n; }
export function useAsync<T>(f: () => Promise<T>, deps: unknown[]): { data: T | null; err: string | null; reload: () => void } { const [s, set] = useState<{ data: T | null; err: string | null }>({ data: null, err: null }), [k, again] = useState(0); useEffect(() => { let on = true; f().then((data) => on && set({ data, err: null }), (e: Error) => on && set((q) => ({ ...q, err: e.message }))); return () => { on = false; }; }, [...deps, k]); return { ...s, reload: () => again((n) => n + 1) }; }
