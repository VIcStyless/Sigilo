import { Eye, EyeSlash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { errText, L } from '../lib/i18n.ts';
import { suggest } from '../lib/mail.ts';
import { ApiError } from '../lib/net.ts';
import { Btn, Field, IB } from './kit.tsx';

/** What is wrong, and in which field. */
export type Bad = { f: string; x: string } | null;
const AT: Record<string, string> = { name: 'name', age: 'age', mail: 'mail', taken: 'mail', pass: 'pass', weak: 'pass', login: 'pass', otp: 'code', code: 'code' };
export const bad = (tag: string): NonNullable<Bad> => ({ f: AT[tag] ?? 'all', x: errText(tag) });
export const why = (e: unknown): NonNullable<Bad> => bad(e instanceof ApiError ? e.message : 'bad');

/** Fields with one main button. Enter goes on to the next empty field, and the one that is wrong gets the cursor. */
export function Form({ ok, ready, send, err, children, after }: { ok: string; ready: boolean; send: () => Promise<unknown>; err: Bad; children: ReactNode; after?: ReactNode }): ReactNode {
  const el = useRef<HTMLFormElement>(null); useEffect(() => { if (err) el.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [err]);
  return <form ref={el} className="col g16" noValidate onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return; const l = [...e.currentTarget.querySelectorAll('input')], next = l.slice(l.indexOf(e.target) + 1).find((i) => !i.value); if (next) { e.preventDefault(); next.focus(); } }}>
    {children}{err?.f === 'all' && <p className="bad small" role="alert">{err.x}</p>}<Btn type="submit" kind="main" size="lg" full disabled={!ready} onClick={send}>{ok}</Btn>{after}</form>;
}
interface Text { value: string; onChange: (v: string) => void; err?: string | null; hint?: ReactNode; label?: string }
type More = Omit<InputHTMLAttributes<HTMLInputElement>, keyof Text>;
export function Mail({ value, onChange, err, hint, label, ...p }: Text & More): ReactNode {
  const best = suggest(value); return <><Field type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" maxLength={254} {...p} label={label ?? L('Correo', 'Email')} value={value} err={err ?? null} hint={best ? null : hint} onChange={(e) => onChange(e.target.value)} />{best && <p className="small" style={{ marginTop: -8 }}><button type="button" className="link" onClick={() => onChange(best)}>{L(`¿Querías decir ${best}?`, `Did you mean ${best}?`)}</button></p>}</>;
}
/** `fresh` when it is being chosen, so password managers offer to make one up. */
export function Pass({ value, onChange, err, hint, label, fresh, ...p }: Text & More & { fresh?: boolean }): ReactNode {
  const [see, setSee] = useState(false); return <Field type={see ? 'text' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" maxLength={200} {...p} label={label ?? L('Contraseña', 'Password')} value={value} err={err ?? null} hint={hint ?? (fresh ? L('8 caracteres o más.', '8 characters or more.') : null)} onChange={(e) => onChange(e.target.value)} end={<IB icon={see ? EyeSlash : Eye} label={see ? L('Ocultar lo escrito', 'Hide what is typed') : L('Ver lo escrito', 'Show what is typed')} aria-pressed={see} onClick={() => setSee(!see)} />} />;
}
