import type { Me } from '@sigilo/core';
import { cameBy } from './app.ts';
import { errText, L } from './i18n.ts';
import { closePage, isNative, load, onLink, openPage, save } from './native.ts';
import { getToken, post, send, SERVER } from './net.ts';
import { back, enter, go, setView, tryIt, toast, useStore } from './store.ts';

/* ---------- links that open the app ---------- */
export const roomLink = (code: string): string => `${SERVER}/j/${code}`;
export const commLink = (code: string): string => `${SERVER}/c/${code}`;
export const userLink = (id: string): string => `${SERVER}/u/${id}`;
export function openLink(url: string): void {
  let u: URL; try { u = new URL(url); } catch { return; }
  const path = u.protocol.startsWith('http') ? u.pathname : `/${u.host}${u.pathname}`, room = /^\/j\/([A-Za-z0-9]{5})\/?$/.exec(path), comm = /^\/c\/([A-Za-z0-9]{8})\/?$/.exec(path), who = /^\/u\/([\w-]{4,40})\/?$/.exec(path);
  if (room) setView({ pending: { join: room[1]!.toUpperCase() } }); if (comm) setView({ pending: { comm: comm[1]! } }); if (who) setView({ pending: { who: who[1]! } });
  const h = u.searchParams.get('h'), err = u.searchParams.get('err'); if (h) void finishGoogle(h); if (err) { closePage(); toast(errText(err), 'warn'); } settle();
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
  onLink(openLink); if (!isNative) { const has = /^\/(j|c|u)\//.test(location.pathname) || /[?&](h|err)=/.test(location.search); if (has) { if (/^\/(j|c|u)\//.test(location.pathname)) cameBy(location.pathname); openLink(location.href); const keep = new URLSearchParams(location.search); keep.delete('h'); keep.delete('err'); history.replaceState(null, '', `/${keep.size ? `?${keep}` : ''}`); } }
  useStore.subscribe((s, p) => { if ((s.live !== p.live || s.boot !== p.boot) && s.live) settle(); });
  // The browser's back button behaves like the one on the phone.
  if (!isNative) { let depth = 0; useStore.subscribe((s, p) => { if (s.stack.length > p.stack.length) { depth++; history.pushState(depth, ''); } }); addEventListener('popstate', () => { if (depth > 0) { depth--; back(); } }); }
}

/* ---------- Google ---------- */
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Opens Google in the browser. What comes back only works together with a secret that never left this phone. */
export async function google(link = false): Promise<void> {
  const v = b64(crypto.getRandomValues(new Uint8Array(32))), chal = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))); await save('gv', v);
  const t = link && getToken() ? (await post<{ ticket: string }>('/api/auth/link')).ticket : ''; await openPage(`${SERVER}/api/auth/google?chal=${chal}&to=${isNative ? 'app' : 'web'}${t ? `&link=${t}` : ''}`);
}
async function finishGoogle(h: string): Promise<void> { const v = await load('gv'); closePage(); if (!v) { toast(errText('google'), 'bad'); return; } await save('gv', null); const r = await tryIt(() => post<{ tok: string; me: Me; fresh: boolean }>('/api/auth/handoff', { h, v })); if (r) await enter(r.tok, r.me); }
