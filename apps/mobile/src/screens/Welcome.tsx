import { ArrowLeft, Copy, DownloadSimple, GoogleLogo, Key, ShareNetwork } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { LIMITS, NAME_RE, type Me } from '@sigilo/core';
import { demoWorld } from '../game/demo.ts';
import { canOpenApp, getApp, openInApp, webOn } from '../lib/app.ts';
import { errText, getLang, L } from '../lib/i18n.ts';
import { google } from '../lib/links.ts';
import { copy, load, openPage, save, share } from '../lib/native.ts';
import { api, ApiError, post, SERVER } from '../lib/net.ts';
import { changeLang, enter, leaveAccount, refresh, toast, useStore } from '../lib/store.ts';
import { DEMO, withStage } from '../map/host.ts';
import { EMPTY } from '../map/stage.ts';
import { ask, Btn, Field, IB, Logo } from '../ui/kit.tsx';

/** The front page is the game itself: a chase around a park, seen from a slow drone. */
function useDemo(): void { useEffect(() => { const t0 = performance.now() - 60_000; let i = 0, on = true; withStage((s) => { if (!on) return; s.setFollow(false); s.map.stop(); const wide = innerWidth >= 900; s.map.jumpTo({ center: DEMO, zoom: 17.3, pitch: 62, bearing: 20, padding: wide ? { left: 460, right: 0, top: 0, bottom: 0 } : { bottom: Math.round(innerHeight * 0.42), top: 0, left: 0, right: 0 } }); const f = (): void => { const t = performance.now() - t0; s.update(demoWorld(t)); if (!s.calm && !s.map.isMoving()) s.map.easeTo({ bearing: 20 + (t - 60_000) / 260 + 8, duration: 2100, easing: (k) => k }); }; f(); i = window.setInterval(f, 300); }); return () => { on = false; clearInterval(i); withStage((s) => { s.map.stop(); s.update(EMPTY); s.map.jumpTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 } }); }); }; }, []); }

export function Welcome(): ReactNode {
  const conf = useStore((s) => s.conf), [step, setStep] = useState<'hi' | 'new' | 'code' | 'keep'>('hi'), [got, setGot] = useState<{ tok: string; me: Me; code: string } | null>(null); useStore((s) => s.prefs); useDemo();
  return <section className="welcome"><div className="w-top"><button type="button" className="chip" onClick={() => changeLang(getLang() === 'es' ? 'en' : 'es')} lang={getLang() === 'es' ? 'en' : 'es'}>{getLang() === 'es' ? 'English' : 'Español'}</button></div><div className="w-panel">
    {step === 'hi' ? <><div className="row lime" style={{ gap: 12 }}><Logo size={44} /><h1 style={{ color: 'var(--text)' }}>Sigilo</h1></div><p className="w-line">{L('El escondite de siempre, con tu barrio entero de tablero.', 'Hide and seek, with your whole neighbourhood as the board.')}</p><div className="col"><Btn kind="main" size="lg" full onClick={() => setStep('new')}>{L('Jugar', 'Play')}</Btn>{conf.google && <Btn full icon={GoogleLogo} onClick={() => google()}>{L('Continuar con Google', 'Continue with Google')}</Btn>}<Btn kind="text" onClick={() => setStep('code')}>{L('Ya tengo cuenta', 'I already have an account')}</Btn>{canOpenApp() ? <Btn kind="text" onClick={openInApp}>{L('Abrir en la app', 'Open in the app')}</Btn> : webOn === 'android' && <Btn kind="text" icon={DownloadSimple} onClick={getApp}>{L('Descargar la app', 'Download the app')}</Btn>}</div><p className="tiny mute">{L('Gratis, sin anuncios y de código abierto.', 'Free, no ads and open source.')}</p></>
      : step === 'new' ? <NewPlayer back={() => setStep('hi')} done={(r) => { setGot(r); setStep('keep'); }} /> : step === 'code' ? <WithCode back={() => setStep('hi')} /> : got && <Keep code={got.code} go={() => enter(got.tok, got.me)} />}
  </div></section>;
}
const Head = ({ back, children }: { back?: () => void; children: ReactNode }): ReactNode => <div className="row" style={{ marginLeft: back ? -10 : 0, gap: 4 }}>{back && <IB icon={ArrowLeft} label={L('Volver', 'Back')} onClick={back} />}<h2 style={{ fontSize: '1.375rem' }}>{children}</h2></div>;
function NewPlayer({ back, done }: { back: () => void; done: (r: { tok: string; me: Me; code: string }) => void }): ReactNode {
  const [name, setName] = useState(''), [year, setYear] = useState(''), [err, setErr] = useState<{ f: 'name' | 'age' | 'all'; x: string } | null>(null), now = new Date().getFullYear(), y = Number(year), clean = name.trim();
  const send = async (): Promise<void> => {
    if (!NAME_RE.test(clean)) { setErr({ f: 'name', x: errText('name') }); return; } if (!(y > 1900 && y <= now)) { setErr({ f: 'age', x: L('Escribe un año, por ejemplo 2004.', 'Enter a year, for example 2004.') }); return; }
    try { done(await post('/api/auth/guest', { name: clean, birth: y, lang: getLang() })); } catch (e) { const t = e instanceof ApiError ? e.message : 'bad'; setErr({ f: t === 'name' ? 'name' : t === 'age' ? 'age' : 'all', x: errText(t) }); }
  };
  return <form className="col g16" onSubmit={(e) => { e.preventDefault(); void send(); }}><Head back={back}>{L('Tu jugador', 'Your player')}</Head>
    <Field label={L('Nombre', 'Name')} value={name} maxLength={LIMITS.name} autoCapitalize="words" enterKeyHint="next" placeholder={L('Como te llaman tus amigos', 'What your friends call you')} err={err?.f === 'name' ? err.x : null} onChange={(e) => { setName(e.target.value); setErr(null); }} />
    <Field label={L('Año de nacimiento', 'Year of birth')} value={year} inputMode="numeric" maxLength={4} placeholder="2004" err={err?.f === 'age' ? err.x : null} hint={L('Nadie lo verá. Hay que tener 14 años.', 'Nobody will see it. You must be 14 or over.')} onChange={(e) => { setYear(e.target.value.replace(/\D/g, '')); setErr(null); }} />
    {err?.f === 'all' && <p className="bad small" role="alert">{err.x}</p>}<Btn kind="main" size="lg" full disabled={clean.length < 3 || year.length < 4} onClick={send}>{L('Crear jugador', 'Create player')}</Btn>
    <p className="tiny mute">{L('Tu ubicación solo se usa dentro de una partida y solo la ven quienes juegan contigo.', 'Your location is only used inside a match and only the people playing with you can see it.')} <button type="button" className="link" onClick={() => openPage(`${SERVER}/${L('privacidad', 'privacy')}.html`)}>{L('Privacidad', 'Privacy')}</button></p></form>;
}
/** Google does not say how old somebody is, and gives their real name: both are settled here, once. */
export function Birth(): ReactNode {
  const me = useStore((s) => s.me!), [name, setName] = useState(me.name), [year, setYear] = useState(''), [err, setErr] = useState<{ f: 'name' | 'age'; x: string } | null>(null), now = new Date().getFullYear(), y = Number(year), clean = name.trim();
  const send = async (): Promise<void> => {
    if (!NAME_RE.test(clean)) { setErr({ f: 'name', x: errText('name') }); return; } if (!(y > 1900 && y <= now)) { setErr({ f: 'age', x: L('Escribe un año, por ejemplo 2004.', 'Enter a year, for example 2004.') }); return; }
    // A slip of the finger must not delete an account.
    const young = now - y < 14; if (young && (await ask({ title: L(`¿Naciste en ${y}?`, `Were you born in ${y}?`), text: L('Sigilo es para mayores de 14 años. Si es así, esta cuenta se borra ahora.', 'Sigilo is for people aged 14 and over. If so, this account is deleted now.'), ok: L('Sí, borrar la cuenta', 'Yes, delete the account'), kind: 'bad' })) == null) return;
    try { await api('PATCH', '/api/me', { birth: y, ...(clean !== me.name && { name: clean }) }); await refresh('me', 'friends'); } catch (e) { const t = e instanceof ApiError ? e.message : 'bad'; if (t === 'age' && young) { leaveAccount(); toast(errText('age'), 'warn'); return; } setErr({ f: t === 'name' ? 'name' : 'age', x: errText(t) }); }
  };
  return <section className="welcome"><div className="w-panel"><form className="col g16" onSubmit={(e) => { e.preventDefault(); void send(); }}><Head>{L('Ya casi estás', 'Almost there')}</Head>
    <Field label={L('Nombre', 'Name')} value={name} maxLength={LIMITS.name} autoCapitalize="words" err={err?.f === 'name' ? err.x : null} hint={L('Es el que verán los demás. No hace falta que sea el tuyo.', 'This is what others will see. It does not have to be your real one.')} onChange={(e) => { setName(e.target.value); setErr(null); }} />
    <Field label={L('Año de nacimiento', 'Year of birth')} value={year} inputMode="numeric" maxLength={4} placeholder="2004" err={err?.f === 'age' ? err.x : null} hint={L('Nadie lo verá. Hay que tener 14 años.', 'Nobody will see it. You must be 14 or over.')} onChange={(e) => { setYear(e.target.value.replace(/\D/g, '')); setErr(null); }} />
    <Btn kind="main" size="lg" full disabled={clean.length < 3 || year.length < 4} onClick={send}>{L('Entrar', 'Enter')}</Btn><Btn kind="text" onClick={async () => { await post('/api/auth/logout').catch(() => {}); leaveAccount(); }}>{L('Cerrar sesión', 'Sign out')}</Btn></form></div></section>;
}
function WithCode({ back }: { back: () => void }): ReactNode {
  const conf = useStore((s) => s.conf), [code, setCode] = useState(''), [err, setErr] = useState<string | null>(null);
  const send = async (): Promise<void> => { try { const r = await post<{ tok: string; me: Me }>('/api/auth/recover', { code }); await save('code', code.trim()); await enter(r.tok, r.me); } catch (e) { setErr(errText(e instanceof ApiError ? e.message : 'bad')); } };
  return <form className="col g16" onSubmit={(e) => { e.preventDefault(); void send(); }}><Head back={back}>{L('Entrar en tu cuenta', 'Sign in')}</Head>{conf.google && <Btn full icon={GoogleLogo} onClick={() => google()}>{L('Con Google', 'With Google')}</Btn>}<Field label={L('Código de recuperación', 'Recovery code')} value={code} autoCapitalize="characters" spellCheck={false} className="mono" err={err} hint={L('Te lo dimos al crear el jugador y está en Ajustes.', 'You got it when you created your player. It is in Settings.')} onChange={(e) => { setCode(e.target.value); setErr(null); }} /><Btn kind="main" size="lg" full icon={Key} disabled={code.trim().length < 8} onClick={send}>{L('Entrar', 'Sign in')}</Btn></form>;
}
function Keep({ code, go }: { code: string; go: () => Promise<void> }): ReactNode {
  useEffect(() => { void load('code').then(() => save('code', code)); }, [code]);
  return <div className="col g16"><Head>{L('Guarda este código', 'Keep this code')}</Head><p className="dim">{L('Es la única forma de recuperar tu jugador si cambias de móvil. También puedes enlazar Google más tarde.', 'It is the only way to get your player back on another phone. You can also link Google later.')}</p><div className="code-box mono sel">{code}</div><div className="row"><Btn full icon={Copy} onClick={async () => { await copy(code); toast(L('Código copiado', 'Code copied'), 'good'); }}>{L('Copiar', 'Copy')}</Btn><Btn full icon={ShareNetwork} onClick={() => share({ title: 'Sigilo', text: L(`Mi código de Sigilo: ${code}`, `My Sigilo code: ${code}`) })}>{L('Enviar', 'Send')}</Btn></div><Btn kind="main" size="lg" full onClick={go}>{L('Lo tengo', 'Got it')}</Btn></div>;
}
