import { ArrowLeft, Copy, DownloadSimple, EnvelopeSimple, ShareNetwork } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { LIMITS, NAME_RE, type Me } from '@sigilo/core';
import { demoWorld } from '../game/demo.ts';
import { canOpenApp, getApp, openInApp, webOn } from '../lib/app.ts';
import { getLang, L } from '../lib/i18n.ts';
import { okMail } from '../lib/mail.ts';
import { copy, openPage, share } from '../lib/native.ts';
import { post, SERVER } from '../lib/net.ts';
import { changeLang, enter, go, toast, useStore } from '../lib/store.ts';
import { DEMO, withStage } from '../map/host.ts';
import { EMPTY } from '../map/stage.ts';
import { bad, Form, Mail, Pass, why, type Bad } from '../ui/forms.tsx';
import { Btn, Field, IB, Logo } from '../ui/kit.tsx';

/** The front page is the game itself: a chase around a park, seen from a slow drone. */
function useDemo(): void { useEffect(() => { const t0 = performance.now() - 60_000; let i = 0, on = true; withStage((s) => { if (!on) return; s.setFollow(false); s.map.stop(); const wide = innerWidth >= 900; s.map.jumpTo({ center: DEMO, zoom: 17.3, pitch: 62, bearing: 20, padding: wide ? { left: 460, right: 0, top: 0, bottom: 0 } : { bottom: Math.round(innerHeight * 0.42), top: 0, left: 0, right: 0 } }); const f = (): void => { const t = performance.now() - t0; s.update(demoWorld(t)); if (!s.calm && !s.map.isMoving()) s.map.easeTo({ bearing: 20 + (t - 60_000) / 260 + 8, duration: 2100, easing: (k) => k }); }; f(); i = window.setInterval(f, 300); }); return () => { on = false; clearInterval(i); withStage((s) => { s.map.stop(); s.update(EMPTY); s.map.jumpTo({ bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } }); }); }; }, []); }

type Step = 'hi' | 'guest' | 'mail' | 'join' | 'lost' | 'key' | 'keep';
interface In { tok: string; me: Me; code: string }
interface Cred { mail: string; pass: string }
interface Part { back: () => void; cred: Cred; put: (x: Partial<Cred>) => void; to: (s: Step) => void }

/** Two ways in: as a guest, or with an email and a password. */
export function Welcome(): ReactNode {
  const [step, to] = useState<Step>('hi'), [got, setGot] = useState<In | null>(null), [cred, set] = useState<Cred>({ mail: '', pass: '' }), sends = useStore((s) => s.conf.mail); useStore((s) => s.prefs); useDemo();
  const part: Part = { cred, put: (x) => set((c) => ({ ...c, ...x })), to, back: () => to(step === 'join' || step === 'lost' ? 'mail' : 'hi') };
  // Whoever can get a code by email does not need to write a key down.
  const made = (r: In): void => { if (r.me.mail && sends) void enter(r.tok, r.me); else { setGot(r); to('keep'); } };
  return <section className="welcome"><div className="w-top"><button type="button" className="chip" onClick={() => changeLang(getLang() === 'es' ? 'en' : 'es')} lang={getLang() === 'es' ? 'en' : 'es'}>{getLang() === 'es' ? 'English' : 'Español'}</button></div><div className="w-panel" key={step}>
    {step === 'hi' ? <><div className="row lime" style={{ gap: 12 }}><Logo size={44} /><h1 style={{ color: 'var(--text)' }}>Sigilo</h1></div><p className="w-line">{L('El escondite de siempre, con tu barrio entero de tablero.', 'Hide and seek, with your whole neighbourhood as the board.')}</p><div className="col"><Btn kind="main" size="lg" full onClick={() => to('guest')}>{L('Jugar como invitado', 'Play as a guest')}</Btn><Btn size="lg" full icon={EnvelopeSimple} onClick={() => to('mail')}>{L('Continuar con correo', 'Continue with email')}</Btn><Btn kind="text" onClick={() => to('key')}>{L('Tengo una clave de recuperación', 'I have a recovery key')}</Btn>{canOpenApp() ? <Btn kind="text" onClick={openInApp}>{L('Abrir en la app', 'Open in the app')}</Btn> : webOn === 'android' && <Btn kind="text" icon={DownloadSimple} onClick={getApp}>{L('Descargar la app', 'Download the app')}</Btn>}</div><p className="tiny mute">{L('Gratis, sin anuncios y de código abierto.', 'Free, no ads and open source.')}</p></>
      : step === 'guest' || step === 'join' ? <Create {...part} full={step === 'join'} made={made} /> : step === 'mail' ? <SignIn {...part} /> : step === 'lost' ? <Lost {...part} /> : step === 'key' ? <WithKey {...part} /> : got && <Keep code={got.code} mail={!!got.me.mail} go={() => enter(got.tok, got.me)} />}
  </div></section>;
}
const Head = ({ back, children }: { back?: () => void; children: ReactNode }): ReactNode => <div className="row" style={{ marginLeft: back ? -10 : 0, gap: 4 }}>{back && <IB icon={ArrowLeft} label={L('Volver', 'Back')} onClick={back} />}<h2 style={{ fontSize: '1.375rem' }}>{children}</h2></div>;
/** A guest only says a name and an age. A whole account has an email and a password too. */
function Create({ back, cred, put, to, full, made }: Part & { full: boolean; made: (r: In) => void }): ReactNode {
  const [name, setName] = useState(''), [year, setYear] = useState(''), [err, setErr] = useState<Bad>(null), now = new Date().getFullYear(), y = Number(year), clean = name.trim(), of = (f: string): string | null => (err?.f === f ? err.x : null);
  const send = async (): Promise<void> => {
    if (!NAME_RE.test(clean)) { setErr(bad('name')); return; } if (!(y > 1900 && y <= now)) { setErr({ f: 'age', x: L('Escribe un año, por ejemplo 2004.', 'Enter a year, for example 2004.') }); return; }
    if (full && !okMail(cred.mail)) { setErr(bad('mail')); return; } if (full && cred.pass.length < LIMITS.pass) { setErr(bad('pass')); return; }
    try { made(await post<In>(full ? '/api/auth/join' : '/api/auth/guest', { name: clean, birth: y, lang: getLang(), ...(full && { mail: cred.mail.trim(), pass: cred.pass }) })); } catch (e) { setErr(why(e)); }
  };
  return <><Head back={back}>{full ? L('Crear tu cuenta', 'Create your account') : L('Tu jugador', 'Your player')}</Head><Form err={err} send={send} ok={full ? L('Crear cuenta', 'Create account') : L('Crear jugador', 'Create player')} ready={clean.length >= 3 && year.length === 4 && (!full || (!!cred.mail && !!cred.pass))}
    after={<>{full && <Btn kind="text" onClick={() => to('mail')}>{L('Ya tengo cuenta', 'I already have an account')}</Btn>}<p className="tiny mute">{full ? L('No guardamos tu correo, solo una huella que sirve para reconocerlo.', 'We do not store your email, only a fingerprint that lets us recognise it.') : L('Tu ubicación solo se usa dentro de una partida y solo la ven quienes juegan contigo.', 'Your location is only used inside a match and only the people playing with you can see it.')} <button type="button" className="link" onClick={() => openPage(`${SERVER}/${L('privacidad', 'privacy')}.html`)}>{L('Privacidad', 'Privacy')}</button></p></>}>
    <Field label={L('Nombre', 'Name')} value={name} maxLength={LIMITS.name} autoCapitalize="words" enterKeyHint="next" placeholder={L('Como te llaman tus amigos', 'What your friends call you')} err={of('name')} onChange={(e) => { setName(e.target.value); setErr(null); }} />
    <Field label={L('Año de nacimiento', 'Year of birth')} value={year} inputMode="numeric" maxLength={4} enterKeyHint={full ? 'next' : 'go'} placeholder="2004" err={of('age')} hint={L('Nadie lo verá. Hay que tener 14 años.', 'Nobody will see it. You must be 14 or over.')} onChange={(e) => { setYear(e.target.value.replace(/\D/g, '')); setErr(null); }} />
    {full && <><Mail value={cred.mail} err={of('mail')} onChange={(mail) => { put({ mail }); setErr(null); }} /><Pass fresh value={cred.pass} err={of('pass')} onChange={(pass) => { put({ pass }); setErr(null); }} /></>}</Form></>;
}
function SignIn({ back, cred, put, to }: Part): ReactNode {
  const [err, setErr] = useState<Bad>(null), send = async (): Promise<void> => { if (!okMail(cred.mail)) { setErr(bad('mail')); return; } try { const r = await post<In>('/api/auth/login', { mail: cred.mail.trim(), pass: cred.pass }); await enter(r.tok, r.me); } catch (e) { setErr(why(e)); } };
  return <><Head back={back}>{L('Entrar con tu correo', 'Sign in with your email')}</Head><Form err={err} send={send} ok={L('Entrar', 'Sign in')} ready={!!cred.mail && !!cred.pass} after={<div className="col"><Btn full onClick={() => to('join')}>{L('Crear una cuenta', 'Create an account')}</Btn><Btn kind="text" onClick={() => to('lost')}>{L('He olvidado la contraseña', 'I forgot my password')}</Btn></div>}>
    <Mail value={cred.mail} err={err?.f === 'mail' ? err.x : null} onChange={(mail) => { put({ mail }); setErr(null); }} /><Pass value={cred.pass} err={err?.f === 'pass' ? err.x : null} onChange={(pass) => { put({ pass }); setErr(null); }} /></Form></>;
}
/** A forgotten password: with a code by email where the server can send it, and always with the recovery key. */
function Lost({ back, cred, put, to }: Part): ReactNode {
  const can = useStore((s) => s.conf.mail), [sent, setSent] = useState(false), [code, setCode] = useState(''), [pass, setPass] = useState(''), [err, setErr] = useState<Bad>(null), mail = cred.mail.trim();
  const ask = async (): Promise<void> => { if (!okMail(mail)) { setErr(bad('mail')); return; } try { await post('/api/auth/forgot', { mail }); setErr(null); setSent(true); } catch (e) { setErr(why(e)); } };
  const reset = async (): Promise<void> => { if (pass.length < LIMITS.pass) { setErr(bad('pass')); return; } try { const r = await post<In>('/api/auth/reset', { mail, code, pass }); await enter(r.tok, r.me); toast(L('Contraseña cambiada. Se ha cerrado la sesión en los demás móviles.', 'Password changed. Your other phones have been signed out.'), 'good'); } catch (e) { setErr(why(e)); } };
  const key = <Btn kind="text" onClick={() => to('key')}>{L('Usar mi clave de recuperación', 'Use my recovery key')}</Btn>;
  if (!can) return <><Head back={back}>{L('Contraseña olvidada', 'Forgotten password')}</Head><p className="dim">{L('Entra con la clave de recuperación que te dimos al crear la cuenta y pon otra contraseña.', 'Sign in with the recovery key you got when you created your account and set a new password.')}</p><p className="dim">{L('¿No la tienes, pero sigues dentro en otro móvil? Allí, en Ajustes, puedes cambiar la contraseña.', 'You do not have it, but you are still signed in on another phone? There, in Settings, you can change the password.')}</p><Btn kind="main" size="lg" full onClick={() => to('key')}>{L('Usar mi clave', 'Use my key')}</Btn></>;
  if (!sent) return <><Head back={back}>{L('Contraseña olvidada', 'Forgotten password')}</Head><Form err={err} send={ask} ok={L('Enviarme un código', 'Send me a code')} ready={!!mail} after={key}><Mail value={cred.mail} err={err?.f === 'mail' ? err.x : null} enterKeyHint="go" onChange={(m) => { put({ mail: m }); setErr(null); }} /></Form></>;
  return <><Head back={() => setSent(false)}>{L('Mira tu correo', 'Check your email')}</Head><p className="dim">{L(`Si hay una cuenta con ${mail}, te llega un código ahora mismo. Mira también en el correo no deseado.`, `If there is an account with ${mail}, a code is on its way. Check your spam folder too.`)}</p><Form err={err} send={reset} ok={L('Cambiar la contraseña', 'Change password')} ready={code.length === 6 && !!pass} after={key}>
    <Field label={L('Código de 6 cifras', '6-digit code')} value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} enterKeyHint="next" className="mono" err={err?.f === 'code' ? err.x : null} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setErr(null); }} /><Pass fresh label={L('Contraseña nueva', 'New password')} value={pass} err={err?.f === 'pass' ? err.x : null} onChange={(v) => { setPass(v); setErr(null); }} /></Form></>;
}
function WithKey({ back }: Part): ReactNode {
  const [code, setCode] = useState(''), [err, setErr] = useState<Bad>(null);
  // Somebody with an email who comes in like this has most likely forgotten the password.
  const send = async (): Promise<void> => { try { const r = await post<In>('/api/auth/recover', { code }); await enter(r.tok, r.me); if (r.me.mail) go({ k: 'settings', open: 'mail' }); } catch (e) { setErr(why(e)); } };
  return <><Head back={back}>{L('Entrar con tu clave', 'Sign in with your key')}</Head><Form err={err} send={send} ok={L('Entrar', 'Sign in')} ready={code.trim().length >= 16}><Field label={L('Clave de recuperación', 'Recovery key')} value={code} autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="go" maxLength={40} placeholder="ABCD-2345-EFGH-6789" className="mono" err={err?.f === 'code' ? err.x : null} hint={L('Te la dimos al crear tu jugador.', 'You got it when you created your player.')} onChange={(e) => { setCode(e.target.value); setErr(null); }} /></Form></>;
}
function Keep({ code, mail, go: on }: { code: string; mail: boolean; go: () => Promise<void> }): ReactNode {
  return <div className="col g16"><Head>{L('Guarda esta clave', 'Keep this key')}</Head><p className="dim">{mail ? L('Entrarás con tu correo y tu contraseña. Si algún día la olvidas, solo podrás volver con esta clave.', 'You will sign in with your email and password. If you ever forget it, this key is the only way back.') : L('Es la única forma de recuperar tu jugador si cambias de móvil. También puedes añadir tu correo más tarde, en Ajustes.', 'It is the only way to get your player back on another phone. You can also add your email later, in Settings.')}</p><div className="code-box mono sel">{code}</div><div className="row"><Btn full icon={Copy} onClick={async () => { await copy(code); toast(L('Clave copiada', 'Key copied'), 'good'); }}>{L('Copiar', 'Copy')}</Btn><Btn full icon={ShareNetwork} onClick={() => share({ title: 'Sigilo', text: L(`Mi clave de Sigilo: ${code}`, `My Sigilo key: ${code}`) })}>{L('Enviar', 'Send')}</Btn></div><Btn kind="main" size="lg" full onClick={on}>{L('Ya la he guardado', 'I have saved it')}</Btn></div>;
}
