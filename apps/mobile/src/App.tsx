import { Broadcast, ChatCircleDots, MapTrifold, TShirt, UserCircle, UsersThree, type Icon } from '@phosphor-icons/react';
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { MODES } from '@sigilo/core';
import { getApp, later } from './lib/app.ts';
import { onAskGps } from './lib/gps.ts';
import { getLang, L, X } from './lib/i18n.ts';
import { hasTracker, isNative, onBack, Tracker } from './lib/native.ts';
import { getToken, send, SERVER } from './lib/net.ts';
import { povUser } from './lib/pov.ts';
import { back, dropToast, home, setView, toast, useStore, type Screen, type Tab } from './lib/store.ts';
import { lookOf, mountStage, stage } from './map/host.ts';
import { ask, Asker, Btn, Busy, Face } from './ui/kit.tsx';
import { Home } from './screens/Home.tsx';
import { Birth, Welcome } from './screens/Welcome.tsx';
import { Match } from './screens/Match.tsx';

const Chats = lazy(() => import('./screens/Chats.tsx').then((m) => ({ default: m.Chats }))), Chat = lazy(() => import('./screens/Chat.tsx').then((m) => ({ default: m.Chat }))), Comms = lazy(() => import('./screens/Comms.tsx').then((m) => ({ default: m.Comms }))), Comm = lazy(() => import('./screens/Comms.tsx').then((m) => ({ default: m.Comm })));
const Wardrobe = lazy(() => import('./screens/Wardrobe.tsx').then((m) => ({ default: m.Wardrobe }))), Profile = lazy(() => import('./screens/Profile.tsx').then((m) => ({ default: m.Profile }))), Create = lazy(() => import('./screens/Create.tsx').then((m) => ({ default: m.Create }))), Scan = lazy(() => import('./screens/Scan.tsx').then((m) => ({ default: m.Scan }))), Replay = lazy(() => import('./screens/Replay.tsx').then((m) => ({ default: m.Replay })));
const P = () => import('./screens/People.tsx'), People = lazy(() => P().then((m) => ({ default: m.PersonPage }))), Friends = lazy(() => P().then((m) => ({ default: m.Friends }))), MyQr = lazy(() => P().then((m) => ({ default: m.MyQr })));
const Q = () => import('./screens/Progress.tsx'), History = lazy(() => Q().then((m) => ({ default: m.History }))), Awards = lazy(() => Q().then((m) => ({ default: m.Awards }))), Top = lazy(() => Q().then((m) => ({ default: m.Top })));
const H = () => import('./screens/Help.tsx'), Guide = lazy(() => H().then((m) => ({ default: m.Guide }))), AskBot = lazy(() => H().then((m) => ({ default: m.AskBot }))), Feedback = lazy(() => H().then((m) => ({ default: m.Feedback })));
const Settings = lazy(() => import('./screens/Settings.tsx').then((m) => ({ default: m.Settings }))), Privacy = lazy(() => import('./screens/Settings.tsx').then((m) => ({ default: m.Privacy }))), Admin = lazy(() => import('./screens/Admin.tsx').then((m) => ({ default: m.Admin })));

export function route(s: Screen): ReactNode {
  switch (s.k) {
    case 'create': return <Create />; case 'chat': return <Chat id={s.id} />; case 'person': return <People id={s.id} />; case 'replay': return <Replay id={s.id} />; case 'settings': return <Settings />; case 'guide': return <Guide {...(s.card && { card: s.card })} />; case 'ask': return <AskBot />; case 'scan': return <Scan />;
    case 'comm': return <Comm id={s.id} />; case 'feedback': return <Feedback {...(s.tab && { tab: s.tab })} />; case 'friends': return <Friends />; case 'admin': return <Admin />; case 'history': return <History />; case 'awards': return <Awards />; case 'top': return <Top />; case 'privacy': return <Privacy />; case 'qr': return <MyQr />;
  }
}
/** Screens that show the map through instead of covering it. */
const SEE = new Set(['create', 'replay']);

/** Starting again is safe at any time: the match lives on the server, and the phone's own service keeps saying where you are. False when it has just been done and did not help. */
const again = (): boolean => { if (Date.now() - Number(sessionStorage.getItem('again') ?? 0) < 120_000) return false; sessionStorage.setItem('again', String(Date.now())); location.reload(); return true; };
/** A broken screen must never leave a blank phone in the middle of a match. */
export class Safe extends Component<{ children: ReactNode }, { err: string }> {
  override state = { err: '' };
  static getDerivedStateFromError(e: unknown): { err: string } { return { err: e instanceof Error ? e.message : String(e) }; }
  override componentDidCatch(): void { if (import.meta.env.PROD) again(); }
  override render(): ReactNode { return this.state.err ? <div className="dialog"><div><h2>{L('Algo ha fallado', 'Something broke')}</h2><p className="dim">{L('Si estabas en una partida, sigue en marcha. Vuelve a abrir Sigilo y seguirás donde estabas.', 'If you were in a match, it is still on. Open Sigilo again and you will be back where you were.')}</p><p className="tiny mute mono sel">{this.state.err.slice(0, 200)}</p><Btn kind="main" onClick={() => location.reload()}>{L('Volver a abrir', 'Open again')}</Btn></div></div> : this.props.children; }
}

function MapHost(): ReactNode {
  const box = useRef<HTMLDivElement>(null), prefs = useStore((s) => s.prefs), tab = useStore((s) => s.tab), top = useStore((s) => s.stack.at(-1)?.k), boot = useStore((s) => s.boot), inMatch = useStore((s) => !!s.view), [bad, setBad] = useState<'none' | 'lost' | null>(null);
  useEffect(() => { try { return mountStage(box.current!, prefs, () => { if (!again()) setBad('lost'); }); } catch { setBad('none'); return undefined; } }, []);
  useEffect(() => { const s = stage(); if (s) { s.style(lookOf(prefs)); s.saver = prefs.saver; s.calm = prefs.calm; } }, [prefs]);
  // Nothing is drawn under a page that hides the map, unless the screen is wide enough to show both.
  useEffect(() => { const f = (): void => stage()?.show(innerWidth >= 900 || boot === 'out' || (top ? SEE.has(top) : inMatch || tab === 'play')); f(); addEventListener('resize', f); return () => removeEventListener('resize', f); }, [boot, tab, top, inMatch]);
  return <><div ref={box} className="map" />{bad && <div className="empty" style={{ position: 'absolute', inset: 0, top: '20%', padding: '36px 72px' }}><h3>{L('No puedo dibujar el mapa', 'I cannot draw the map')}</h3><p>{bad === 'lost' || isNative ? L('El móvil se ha quedado sin memoria gráfica. Cierra otras apps y prueba otra vez.', 'Your phone has run out of graphics memory. Close other apps and try again.') : L('Activa la aceleración gráfica (WebGL) de este navegador o usa la app.', 'Turn on graphics acceleration (WebGL) in this browser or use the app.')}</p><Btn onClick={() => location.reload()}>{L('Reintentar', 'Retry')}</Btn></div>}</>;
}
const TABS: [Tab, Icon, string, string][] = [['play', MapTrifold, 'Jugar', 'Play'], ['chats', ChatCircleDots, 'Chats', 'Chats'], ['comms', UsersThree, 'Comunidad', 'Community'], ['look', TShirt, 'Personaje', 'Character'], ['me', UserCircle, 'Tú', 'You']];
function Nav(): ReactNode {
  const tab = useStore((s) => s.tab), unread = useStore((s) => s.chats.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0)), mentions = useStore((s) => s.comms.reduce((n, c) => n + c.chans.filter((q) => q.mention).length, 0)), asks = useStore((s) => s.friends.filter((f) => f.s === 'in').length);
  const n: Partial<Record<Tab, number>> = { chats: unread, comms: mentions, me: asks };
  return <nav className="nav">{TABS.map(([k, I, es, en]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => home(k)}><I size={25} weight={tab === k ? 'fill' : 'regular'} />{L(es, en)}{n[k] ? <span className="dot num">{n[k]! > 99 ? '99+' : n[k]}</span> : null}</button>)}</nav>;
}
function Toasts(): ReactNode { const l = useStore((s) => s.toasts); return <div className="toasts" aria-live="polite">{l.map((t) => <div key={t.id} className={`toast t-${t.tone}`} onClick={() => dropToast(t.id)}><span>{t.x}</span>{t.act && <button type="button" className="btn text sm" onClick={() => { t.act!.f(); dropToast(t.id); }}>{t.act.x}</button>}</div>)}</div>; }
const COL = { info: 'var(--text)', good: 'var(--good)', bad: 'var(--bad)', warn: 'var(--warn)', epic: 'var(--lime-text)' } as const, GLYPHS = 'ABCDEFGHJKLMNPRSTUVXYZ0123456789';
/** The big announcement. Its letters settle from left to right, the only place in the app that does this. */
function Banner(): ReactNode {
  const b = useStore((s) => s.banner), calm = useStore((s) => s.prefs.calm), [x, setX] = useState('');
  useEffect(() => { if (!b) return; if (calm) { setX(b.x); return; } const t0 = performance.now(); let r = 0; const f = (): void => { const k = Math.floor((performance.now() - t0) / 16); setX([...b.x].map((c, i) => (i < k || c === ' ' ? c : i < k + 9 ? GLYPHS[(i * 7 + k * 3) % GLYPHS.length] : ' ')).join('')); if (k < b.x.length + 2) r = requestAnimationFrame(f); }; f(); return () => cancelAnimationFrame(r); }, [b, calm]);
  return b ? <div key={b.id} className="banner" role="alert" aria-label={b.x} style={{ '--c': COL[b.tone] } as object}><b aria-hidden>{x}</b></div> : null;
}
function Invite(): ReactNode {
  const i = useStore((s) => s.invite); if (!i) return null; const no = (): void => setView({ invite: null });
  return <div className="dialog" role="alertdialog"><div className="pop"><div className="row"><Face look={i.by.look} size={56} /><div className="grow"><h2 className="clip">{i.by.name}</h2><div className="dim">{L('te invita a jugar a', 'invites you to play')} {X(MODES[i.mode].name)}</div></div></div><div className="row"><Btn full onClick={no}>{L('Ahora no', 'Not now')}</Btn><Btn full kind="main" onClick={() => { send({ k: 'join', code: i.code }); no(); }}>{L('Entrar', 'Join')}</Btn></div></div></div>;
}
function Shell(): ReactNode {
  const tab = useStore((s) => s.tab), stack = useStore((s) => s.stack), inMatch = useStore((s) => !!s.view), over = useStore((s) => s.view?.phase === 'ended'), see = SEE.has(stack.at(-1)?.k ?? ''); useStore((s) => s.prefs);
  useEffect(() => onBack(() => { if (back()) return true; const s = useStore.getState(); if (!s.view && s.tab !== 'play') { home(); return true; } return false; }), []);
  return <><Suspense fallback={<section className="page tab"><main><Busy /></main></section>}>{inMatch ? (see && over ? null : <Match />) : tab === 'play' ? <Home hidden={stack.length > 0} /> : see ? null : tab === 'chats' ? <Chats /> : tab === 'comms' ? <Comms /> : tab === 'look' ? <Wardrobe /> : <Profile />}</Suspense>{!inMatch && !see && <Nav />}{stack.map((s, i) => <Suspense key={JSON.stringify(s)} fallback={<section className="page over"><main><Busy /></main></section>}><div style={{ display: i === stack.length - 1 ? 'contents' : 'none' }}>{route(s)}</div></Suspense>)}<Invite /></>;
}
export function App(): ReactNode {
  const uid = useStore((s) => s.me?.id ?? null); useEffect(() => povUser(uid), [uid]);
  useEffect(() => onAskGps(async () => (await ask({ title: L('Sigilo necesita tu ubicación', 'Sigilo needs your location'), text: L('Solo durante la partida, o cuando centras el mapa en ti. La ven quienes juegan contigo, según las reglas. En la pregunta del móvil, deja marcada «Precisa».', 'Only during a match, or when you centre the map on yourself. Those who play with you see it, as the rules say. When your phone asks, keep “Precise” selected.'), ok: L('Continuar', 'Continue'), no: L('Ahora no', 'Not now') })) != null), []);
  // With the app closed, the phone asks for unread messages now and then.
  useEffect(() => { if (hasTracker) void Tracker.inbox({ url: `${SERVER}/api/inbox`, tok: uid ? getToken() : '', lang: getLang() }).catch(() => {}); }, [uid]);
  const news = useStore((s) => isNative && s.boot === 'in' && !s.view && later(s.conf.v, __VERSION__)); useEffect(() => { if (news) toast(L('Hay una versión nueva de Sigilo', 'There is a new version of Sigilo'), 'info', { x: L('Descargar', 'Download'), f: () => void getApp() }); }, [news]);
  const boot = useStore((s) => s.boot), inMatch = useStore((s) => !!s.view), young = useStore((s) => !!s.me && s.me.birth == null);
  return <div className={`${inMatch ? 'in-match' : ''}`} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}><MapHost />{boot === 'in' ? (young ? <Birth /> : <Shell />) : boot === 'out' ? <Welcome /> : boot === 'old' ? <Old /> : null}<Banner /><Toasts /><Asker /></div>;
}
const Old = (): ReactNode => <div className="dialog"><div><h2>{L('Hay una versión nueva', 'There is a new version')}</h2><p className="dim">{L('Esta ya no puede hablar con el servidor. Actualiza Sigilo para seguir jugando.', 'This one can no longer talk to the server. Update Sigilo to keep playing.')}</p><Btn kind="main" onClick={() => (isNative ? getApp() : location.reload())}>{L('Actualizar', 'Update')}</Btn></div></div>;
