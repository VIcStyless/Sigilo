import { cameBy } from './app.ts';
import { L } from './i18n.ts';
import { isNative, onLink } from './native.ts';
import { post, send, SERVER } from './net.ts';
import { back, go, setView, tryIt, toast, useStore } from './store.ts';

/* ---------- links that open the app ---------- */
export const roomLink = (code: string): string => `${SERVER}/j/${code}`;
export const commLink = (code: string): string => `${SERVER}/c/${code}`;
export const userLink = (id: string): string => `${SERVER}/u/${id}`;
export function openLink(url: string): void {
  let u: URL; try { u = new URL(url); } catch { return; }
  const path = u.protocol.startsWith('http') ? u.pathname : `/${u.host}${u.pathname}`, room = /^\/j\/([A-Za-z0-9]{5})\/?$/.exec(path), comm = /^\/c\/([A-Za-z0-9]{8})\/?$/.exec(path), who = /^\/u\/([\w-]{4,40})\/?$/.exec(path);
  if (room) setView({ pending: { join: room[1]!.toUpperCase() } }); if (comm) setView({ pending: { comm: comm[1]! } }); if (who) setView({ pending: { who: who[1]! } });
  settle();
}
/** Joins what a link pointed to, once there is an account and a connection. */
export function settle(): void {
  const { boot, live, pending, view } = useStore.getState(); if (boot !== 'in' || !live) return;
  if (pending.join) { const code = pending.join; setView({ pending: {} }); if (view?.code !== code) send({ k: 'join', code }); }
  if (pending.comm) { const code = pending.comm; setView({ pending: {} }); void joinComm(code); }
  if (pending.who) { const id = pending.who; setView({ pending: {} }); go({ k: 'person', id }); }
}
export async function joinComm(code: string): Promise<boolean> { const c = await tryIt(() => post<{ id: string; name: string }>('/api/comms/join', { code })); if (!c) return false; const { refresh } = await import('./store.ts'); await refresh('comms'); go({ k: 'comm', id: c.id }); toast(L(`Ya estás en ${c.name}`, `You joined ${c.name}`), 'good'); return true; }
export function watchLinks(): void {
  onLink(openLink); if (!isNative && /^\/(j|c|u)\//.test(location.pathname)) { cameBy(location.pathname); openLink(location.href); history.replaceState(null, '', `/${location.search}`); }
  useStore.subscribe((s, p) => { if ((s.live !== p.live || s.boot !== p.boot) && s.live) settle(); });
  // The browser's back button behaves like the one on the phone.
  if (!isNative) { let depth = 0; useStore.subscribe((s, p) => { if (s.stack.length > p.stack.length) { depth++; history.pushState(depth, ''); } }); addEventListener('popstate', () => { if (depth > 0) { depth--; back(); } }); }
}
