import { create } from 'zustand';
import { EVENTS, LIMITS, type Challenge, type ChatInfo, type Community, type Ev, type FriendRow, type Me, type ModeId, type Msg, type Person, type Reward, type Said, type SayTo, type Shots, type ToClient, type Tone, type View } from '@sigilo/core';
import { errText, getLang, L, setLang } from './i18n.ts';
import { barStyle, buzz, hush, load, pocketed, save, setFeel, speak, Tracker } from './native.ts';
import { api, ApiError, connect, disconnect, get, newId, onMessage, onState, post, send, serverNow, setToken, upload, whenLoggedOut } from './net.ts';
import { play, setVolume } from './sound.ts';

export type Tab = 'play' | 'chats' | 'comms' | 'look' | 'me';
export type Screen =
  | { k: 'create' } | { k: 'chat'; id: string } | { k: 'person'; id: string } | { k: 'replay'; id: string } | { k: 'settings'; open?: 'mail' } | { k: 'guide'; card?: string } | { k: 'ask' } | { k: 'scan' } | { k: 'comm'; id: string }
  | { k: 'feedback'; tab?: 'bug' | 'idea' } | { k: 'friends' } | { k: 'admin' } | { k: 'history' } | { k: 'awards' } | { k: 'top' } | { k: 'privacy' } | { k: 'qr' };
export interface Toast { id: number; x: string; tone: Tone; act?: { x: string; f: () => void } }
export interface Line { id: number; t: number; x: string; tone: Tone; at?: [number, number]; who?: string }
/** The photo of a ping. `t` is when the ping fired and `at` when the photo arrived, both in match time. */
export interface ShotIn { ping: string; t: number; at?: number; who?: string; cam: Shots }
export interface ChallengeRow extends Challenge { n: number; done: boolean }
export interface Challenges { day: ChallengeRow[]; week: ChallengeRow[]; dayEnds: number; weekEnds: number }
export interface Prefs { theme: 'night' | 'sun'; volume: number; feel: boolean; voice: boolean; map3d: boolean; follow: boolean; saver: boolean; relief: boolean; photo: boolean; weather: boolean; big: boolean; calm: boolean; povSound: boolean; povLater: boolean; hiddenTips: string[] }
export const PREFS: Prefs = { theme: 'night', volume: 0.8, feel: true, voice: false, map3d: true, follow: false, saver: false, relief: false, photo: false, weather: true, big: false, calm: false, povSound: false, povLater: false, hiddenTips: [] };
interface Sync { me: Me; friends: FriendRow[]; chats: ChatInfo[]; comms: Community[]; challenges: Challenges; room: string | null }
export interface State {
  boot: 'load' | 'out' | 'in' | 'old'; conf: { v: string; ai: boolean; mail: boolean; notice: string | null }; live: boolean;
  me: Me | null; friends: FriendRow[]; chats: ChatInfo[]; comms: Community[]; ch: Challenges | null; prefs: Prefs;
  tab: Tab; stack: Screen[]; toasts: Toast[]; banner: { id: number; x: string; tone: Tone } | null; invite: { by: Person; code: string; mode: ModeId } | null; pending: { join?: string; comm?: string; who?: string };
  view: View | null; clock: { mt: number; rt: number; run: boolean }; track: string | null; feed: Line[]; said: Said[]; heard: number; reward: Reward | null; cams: Record<string, boolean>; emotes: Record<string, { x: string; t: number }>; pocket: boolean; coins: { id: number; n: number }[]; shots: (ShotIn & { at: number })[];
  msgs: Record<string, Msg[]>; more: Record<string, boolean>; typing: Record<string, Record<string, number>>;
}
export const useStore = create<State>()(() => ({
  boot: 'load', conf: { v: '', ai: false, mail: false, notice: null }, live: false, me: null, friends: [], chats: [], comms: [], ch: null, prefs: PREFS, tab: 'play', stack: [], toasts: [], banner: null, invite: null, pending: {},
  view: null, clock: { mt: 0, rt: 0, run: false }, track: null, feed: [], said: [], heard: 0, reward: null, cams: {}, emotes: {}, pocket: false, coins: [], shots: [], msgs: {}, more: {}, typing: {},
}));
const set = useStore.setState, S = useStore.getState;
let n = 1;

/* ---------- small actions ---------- */
export function toast(x: string, tone: Tone = 'info', act?: Toast['act']): void { const id = n++; set((s) => ({ toasts: [...s.toasts.filter((t) => t.x !== x).slice(-2), { id, x, tone, ...(act && { act }) }] })); setTimeout(() => dropToast(id), act ? 7000 : tone === 'bad' || tone === 'warn' ? 4600 : 3400); }
export const dropToast = (id: number): void => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
export const fail = (e: unknown): void => toast(errText(e instanceof ApiError ? e.message : 'bad'), 'bad');
/** Runs a request and tells the player if it fails. */
export async function tryIt<T>(f: () => Promise<T>): Promise<T | null> { try { return await f(); } catch (e) { fail(e); return null; } }
export const go = (s: Screen): void => set((q) => ({ stack: [...q.stack.filter((x) => JSON.stringify(x) !== JSON.stringify(s)), s] }));
export const back = (): boolean => { if (!S().stack.length) return false; set((s) => ({ stack: s.stack.slice(0, -1) })); return true; };
export const home = (tab: Tab = 'play'): void => set({ tab, stack: [] });
export function setPrefs(p: Partial<Prefs>): void { const prefs = { ...S().prefs, ...p }; set({ prefs }); applyPrefs(prefs); void save('prefs', JSON.stringify(prefs)); }
function applyPrefs(p: Prefs): void { setVolume(p.volume); setFeel(p.feel); const d = document.documentElement; d.dataset.theme = p.theme; d.dataset.big = String(p.big); d.dataset.calm = String(p.calm); document.querySelector('meta[name=theme-color]')?.setAttribute('content', p.theme === 'sun' ? '#f2efe2' : '#070b0a'); barStyle(p.theme === 'sun'); }
export const lang = getLang;
export function changeLang(l: 'es' | 'en'): void { setLang(l); set((s) => ({ prefs: { ...s.prefs } })); if (S().me) void api('PATCH', '/api/me', { lang: l }).catch(() => {}); }

/* ---------- match clock ---------- */
export const matchNow = (): number => { const c = S().clock; return c.run ? c.mt + (serverNow() - c.rt) : c.mt; };
const nameOf = (id?: string): string => S().view?.players.find((p) => p.id === id)?.name ?? S().friends.find((f) => f.p.id === id)?.p.name ?? L('Alguien', 'Someone');
export const evText = (e: Ev, mode: ModeId): string => EVENTS[e.k].text({ ev: e, me: S().me?.id ?? '', mode, name: nameOf })[getLang()];

function onEvent(e: Ev): void {
  const d = EVENTS[e.k], v = S().view, me = S().me?.id; if (!v) return; const x = evText(e, v.mode), about = e.a === me || e.b === me;
  // A hit on yourself is bad news; the same event about a rival is not.
  const tone: Tone = e.k === 'caught' ? (e.b === me ? 'bad' : e.a === me ? 'good' : 'warn') : e.k === 'end' ? 'epic' : d.tone;
  if (d.show === 'feed' || d.show === 'toast' || d.show === 'banner') set((s) => ({ feed: [...s.feed.slice(-120), { id: e.id, t: e.t, x, tone, ...(e.at && { at: e.at }), ...((e.a ?? e.b) && { who: e.a ?? e.b }) }] }));
  // Being out of the zone has its own red bar, with the time left, and once it is over the result says it all.
  if (d.show === 'toast' && e.k !== 'out' && v.phase !== 'ended' && (e.k !== 'opened' || about)) toast(x, tone);
  if (d.show === 'banner') { const id = n++; set({ banner: { id, x, tone } }); setTimeout(() => set((s) => (s.banner?.id === id ? { banner: null } : {})), 3600); }
  if (e.k === 'coin' || e.k === 'core') { const id = n++; set((s) => ({ coins: [...s.coins.slice(-5), { id, n: e.n ?? 0 }] })); setTimeout(() => set((s) => ({ coins: s.coins.filter((c) => c.id !== id) })), 1400); }
  if (e.k === 'snapIn' && e.cam && e.x) { const q = v.pings.find((p) => p.id === e.x), one = { ping: e.x, t: q?.t ?? e.t, at: e.t, cam: e.cam, ...(e.a && { who: e.a }) }; set((s) => ({ shots: [...s.shots.filter((p) => p.ping !== one.ping).slice(-79), one] })); }
  if (pocketed()) return; if (d.sfx) play(d.sfx); if (d.hap) buzz(d.hap); if (d.say && (S().prefs.voice || S().pocket)) speak(x, getLang());
}
const upsert = (l: Msg[] | undefined, m: Msg): Msg[] => { if (!l) return [m]; const i = l.findIndex((q) => q.id === m.id || (!!q.cid && q.cid === m.cid)); if (i < 0) return [...l, m].sort((a, b) => a.id - b.id); const c = [...l]; c[i] = m; return c; };
export const openChat = (): string | null => { const t = S().stack.at(-1); return t?.k === 'chat' && document.visibilityState === 'visible' ? t.id : null; };

function handle(m: ToClient): void {
  switch (m.k) {
    case 'joined': set((s) => ({ track: m.track, feed: s.view?.id === m.id ? s.feed : [], said: s.view?.id === m.id ? s.said : [], shots: s.view?.id === m.id ? s.shots : [], heard: 0, reward: null })); break;
    case 'view': {
      if (m.full) set({ view: m.full, clock: { mt: m.mt, rt: m.rt, run: m.run } });
      else set((s) => {
        if (!s.view || !m.d) return {}; const { set: ch, del, ...rest } = m.d, was = s.view.phase; let players = s.view.players;
        if (del?.length) players = players.filter((p) => !del.includes(p.id));
        if (ch?.length) { players = [...players]; for (const p of ch) { const i = players.findIndex((q) => q.id === p.id); if (i < 0) players.push(p); else players[i] = p.look === undefined ? { ...p, look: players[i]!.look } : p; } }
        return { view: { ...s.view, ...rest, players }, clock: { mt: m.mt, rt: m.rt, run: m.run }, ...(was === 'ended' && rest.phase === 'lobby' && { reward: null, feed: [], shots: [] }) };
      });
      break;
    }
    case 'gone': set({ view: null, track: null, cams: {}, pocket: false, reward: null, feed: [], said: [], shots: [] }); hush(); if (m.why === 'kicked') toast(L('Ya no estás en esa sala.', 'You are no longer in that room.'), 'warn'); else if (m.why === 'closed') toast(L('La sala se ha cerrado.', 'The room was closed.')); break;
    case 'ev': for (const e of m.e) onEvent(e); break;
    case 'said': { const mine = S().me?.id, blocked = new Set(S().friends.filter((f) => f.s === 'blocked').map((f) => f.p.id)), fresh = m.m.filter((x) => !blocked.has(x.by)); set((s) => { const l = [...s.said]; for (const x of fresh) { const i = l.findIndex((q) => q.id === x.id || (q.cid && q.cid === x.cid && q.by === x.by)); if (i < 0) l.push(x); else l[i] = x; } return { said: l.slice(-300) }; }); if (m.m.length === 1 && fresh[0] && fresh[0].by !== mine) { play('tick'); if (fresh[0].media) walkie(fresh[0].media); else if (S().pocket) speak(`${nameOf(fresh[0].by)}: ${fresh[0].x}`, getLang()); } break; }
    case 'emote': set((s) => ({ emotes: { ...s.emotes, [m.who]: { x: m.x, t: Date.now() } } })); break;
    case 'cam': set((s) => { const c = { ...s.cams }; if (m.on) c[m.who] = !!m.face; else delete c[m.who]; return { cams: c }; }); break;
    case 'msg': {
      const mine = m.m.by === S().me?.id, open = openChat() === m.m.chat; set((s) => ({ msgs: s.msgs[m.m.chat] || open ? { ...s.msgs, [m.m.chat]: upsert(s.msgs[m.m.chat], m.m) } : s.msgs }));
      const up = (c: ChatInfo): ChatInfo => (c.id === m.m.chat ? { ...c, last: m.m, unread: open || mine ? 0 : c.unread + 1, mention: c.mention || (!mine && !open && (m.m.x.includes(`<@${S().me?.id}>`) || m.m.x.includes('<@all>'))) } : c);
      if (![...S().chats, ...S().comms.flatMap((c) => c.chans)].some((c) => c.id === m.m.chat)) void refresh('chats'); set((s) => ({ chats: s.chats.map(up).sort((a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0)), comms: s.comms.map((c) => (c.chans.some((x) => x.id === m.m.chat) ? { ...c, chans: c.chans.map(up) } : c)) }));
      if (!mine) {
        send({ k: open ? 'read' : 'got', chat: m.m.chat, id: m.m.id }); const c = [...S().chats, ...S().comms.flatMap((q) => q.chans)].find((q) => q.id === m.m.chat); if (open || !c || c.muted || (c.comm && !c.mention)) break;
        if (!pocketed()) { play('tick'); buzz('light'); break; }
        const who = c.members?.find((p) => p.id === m.m.by)?.name ?? nameOf(m.m.by), x = m.m.k === 'text' ? m.m.x.replace(/<@\w+>/g, '@') : m.m.k === 'img' ? L('Foto', 'Photo') : m.m.k === 'voice' ? L('Nota de voz', 'Voice note') : m.m.k === 'room' ? L('Te invita a jugar', 'Invites you to play') : L('Mensaje nuevo', 'New message');
        void Tracker.note({ key: `c:${c.id}:${m.m.id}`, id: `c:${c.id}`, title: c.k === 'dm' ? who : c.name, text: c.k === 'dm' ? x : `${who}: ${x}` }).catch(() => {});
      } break;
    }
    case 'msgUp': set((s) => (s.msgs[m.m.chat] ? { msgs: { ...s.msgs, [m.m.chat]: s.msgs[m.m.chat]!.map((q) => (q.id === m.m.id ? m.m : q)) } } : {})); set((s) => ({ chats: s.chats.map((c) => (c.last?.id === m.m.id ? { ...c, last: m.m } : c)) })); break;
    case 'seen': set((s) => ({ chats: s.chats.map((c) => (c.id === m.chat ? { ...c, seen: { ...c.seen, [m.who]: [m.got, m.read] } } : c)) })); break;
    case 'typing': set((s) => ({ typing: { ...s.typing, [m.chat]: { ...s.typing[m.chat], [m.who]: Date.now() } } })); setTimeout(() => set((s) => ({ typing: { ...s.typing } })), 4200); break;
    case 'on': set((s) => ({ friends: s.friends.map((f) => (f.p.id === m.who ? { ...f, p: { ...f.p, on: m.s } } : f)), chats: s.chats.map((c) => (c.members?.some((p) => p.id === m.who) ? { ...c, members: c.members.map((p) => (p.id === m.who ? { ...p, on: m.s } : p)) } : c)) })); break;
    case 'sync': void refresh(...m.what); break;
    case 'invite': if (S().view?.phase === 'playing') toast(L(`${m.by.name} te invita a una partida`, `${m.by.name} invites you to a match`)); else { set({ invite: { by: m.by, code: m.code, mode: m.mode } }); if (pocketed()) void Tracker.note({ key: `i:${m.code}`, id: `i:${m.code}`, title: m.by.name, text: L('Te invita a jugar', 'Invites you to play') }).catch(() => {}); else { play('claim'); buzz('double'); } } break;
    case 'reward': set({ reward: m.r }); break;
    case 'err': if (m.e === 'update') set({ boot: 'old' }); else toast(errText(m.e), 'bad'); break;
  }
}
let radio: HTMLAudioElement | null = null; const line: string[] = [];
/** Walkie-talkie clips play one after another. */
function walkie(id: string): void { line.push(id); if (line.length > 1) return; const next = (): void => { const m = line[0]; if (!m) return; import('./net.ts').then(({ media }) => { radio = new Audio(media(m)); radio.volume = Math.min(1, S().prefs.volume + 0.2); const end = (): void => { line.shift(); next(); }; radio.onended = end; radio.onerror = end; void radio.play().catch(end); }).catch(() => {}); }; next(); }

/* ---------- account and data ---------- */
export async function refresh(...what: ('me' | 'friends' | 'chats' | 'comms' | 'feedback')[]): Promise<void> {
  try {
    if (what.length === 1 && what[0] === 'chats') set({ chats: await get<ChatInfo[]>('/api/chats') }); else if (what.length === 1 && what[0] === 'comms') set({ comms: await get<Community[]>('/api/comms') });
    else { const s = await get<Sync>('/api/sync'); set({ me: s.me, friends: s.friends, chats: s.chats, comms: s.comms, ch: s.challenges }); void save('sync', JSON.stringify({ ...s, room: null })); }
  } catch { /* the live connection asks again when it is back */ }
}
export async function enter(tok: string, me: Me): Promise<void> { setToken(tok); await save('tok', tok); set({ me, boot: 'in' }); connect(); await refresh('me', 'friends'); }
export function leaveAccount(): void { disconnect(); setToken(''); void save('tok', null); void save('sync', null); set({ boot: 'out', me: null, friends: [], chats: [], comms: [], ch: null, view: null, stack: [], tab: 'play', msgs: {} }); }
export async function start(): Promise<void> {
  const [t, p, c] = await Promise.all([load('tok'), load('prefs'), load('sync')]); try { if (p) set({ prefs: { ...PREFS, ...(JSON.parse(p) as Partial<Prefs>) } }); } catch { /* broken prefs start over */ } applyPrefs(S().prefs); setLang(getLang()); void save('code', null); // earlier versions left the recovery key on the phone, even after signing out
  whenLoggedOut(() => { if (S().boot === 'in') { leaveAccount(); toast(errText('auth'), 'warn'); } }); onMessage(handle); onState((live) => { set({ live }); if (live) { void refresh('me', 'friends'); const ch = openChat(); if (ch) void loadChat(ch, true); } });
  void get<State['conf']>('/api/config').then((conf) => set({ conf })).catch(() => {});
  if (!t) { set({ boot: 'out' }); return; }
  setToken(t); try { if (c) { const s = JSON.parse(c) as Sync; set({ me: s.me, friends: s.friends, chats: s.chats, comms: s.comms, ch: s.challenges, boot: 'in' }); } } catch { /* fetched below */ }
  connect(); await refresh('me', 'friends'); set((s) => ({ boot: s.boot === 'load' ? (s.me ? 'in' : 'out') : s.boot }));
  if (S().boot === 'out' && t) { setToken(t); const retry = setInterval(() => { void refresh('me', 'friends').then(() => { if (S().me) { set({ boot: 'in' }); clearInterval(retry); } }); }, 4000); }
}
export async function loadChat(id: string, again = false): Promise<void> {
  const have = S().msgs[id]; if (have && !again && have.length > 1) { const first = have[0]!.id, l = await get<Msg[]>(`/api/chats/${id}/msgs?before=${first}`); set((s) => ({ msgs: { ...s.msgs, [id]: [...l, ...(s.msgs[id] ?? [])] }, more: { ...s.more, [id]: l.length >= 50 } })); return; }
  const l = await get<Msg[]>(`/api/chats/${id}/msgs`); set((s) => ({ msgs: { ...s.msgs, [id]: [...l, ...(s.msgs[id] ?? []).filter((m) => m.id < 0)] }, more: { ...s.more, [id]: l.length >= 50 } }));
}
export function markRead(id: string): void { const l = S().msgs[id]?.filter((m) => m.id > 0).at(-1); if (l) send({ k: 'read', chat: id, id: l.id }); const z = (c: ChatInfo): ChatInfo => (c.id === id && (c.unread || c.mention) ? { ...c, unread: 0, mention: false } : c); set((s) => ({ chats: s.chats.map(z), comms: s.comms.map((c) => (c.chans.some((x) => x.id === id && (x.unread || x.mention)) ? { ...c, chans: c.chans.map(z) } : c)) })); }
/** Shows the message at once and confirms it when the server answers. */
export async function sendMsg(chat: string, m: { k: Msg['k']; x?: string; media?: Blob; dur?: number; wave?: number[]; ratio?: number; re?: number; poll?: { q: string; opts: string[]; multi: boolean } }, cid = newId()): Promise<void> {
  const tmp: Msg = { id: -Date.now(), chat, by: S().me!.id, t: serverNow(), k: m.k, x: (m.x ?? '').slice(0, LIMITS.text), cid, ...(m.media && { media: URL.createObjectURL(m.media) }), ...(m.dur && { dur: m.dur }), ...(m.wave && { wave: m.wave }), ...(m.ratio && { ratio: m.ratio }), ...(m.re && { re: m.re }), ...(m.poll && { poll: { ...m.poll, opts: m.poll.opts.map((x) => ({ x, v: [] })) } }) };
  set((s) => ({ msgs: { ...s.msgs, [chat]: [...(s.msgs[chat] ?? []), tmp] } }));
  for (let i = 0; ; i++) try { const id = m.media && (await upload(m.k === 'voice' ? 'voice' : 'img', m.media)).id, r = await post<Msg>(`/api/chats/${chat}/msgs`, { cid, k: m.k, x: m.x, media: id, dur: m.dur, wave: m.wave, ratio: m.ratio, re: m.re, poll: m.poll }); set((s) => ({ msgs: { ...s.msgs, [chat]: upsert(s.msgs[chat]?.filter((q) => q.id !== tmp.id || q.cid !== r.cid), r) } })); return; }
    catch (e) { if (e instanceof ApiError && e.message === 'offline' && i < 6) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); continue; } set((s) => ({ msgs: { ...s.msgs, [chat]: (s.msgs[chat] ?? []).filter((q) => q.cid !== cid) } })); fail(e); return; }
}
export function say(to: SayTo, x: string, more: { media?: string; dur?: number } = {}): void { if (!send({ k: 'say', cid: newId(), to, x, ...more })) toast(errText('offline'), 'warn'); }
export const setView = set;
