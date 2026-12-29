import { LIMITS, MODE_IDS, PERM, PERM_ALL, PERM_MEMBER, type ChatInfo, type ChatKind, type CommEvent, type Community, type Lang, type ModeId, type Msg, type MsgKind, type Poll, type Role, type ToClient } from '@sigilo/core';
import type { Db } from './db.ts';
import type { Hub } from './hub.ts';
import type { Users } from './users.ts';
import { clip, code, id, need, Oops } from './util.ts';

interface ChatRow { id: string; k: ChatKind; name: string; icon: string | null; owner: string | null; comm: string | null; topic: string; cat: string; pos: number; slow: number; ro: number; created: number; last: number }
interface MsgRow { id: number; chat: string; by: string; t: number; k: MsgKind; x: string; media: string | null; meta: string | null; re: number | null; edited: number; gone: number; pin: number; cid: string | null }
interface CommRow { id: string; name: string; about: string; icon: string | null; color: string; open: number; owner: string; created: number; code: string | null; rules: string }
export interface Draft { cid: string; k: MsgKind; x?: string; media?: string; dur?: number; wave?: number[]; ratio?: number; re?: number; poll?: { q: string; opts: string[]; multi: boolean } }
const HEX = /^#[0-9a-f]{6}$/i;

/** Private chats, groups and communities. A channel is a chat whose members are the community's. */
export class Chats {
  private db: Db; private users: Users; private hub: Hub;
  onMessage: (m: Msg, comm: string | null) => void = () => {};
  constructor(db: Db, users: Users, hub: Hub) { this.db = db; this.users = users; this.hub = hub; }

  /* ---------- access ---------- */
  row(c: string): ChatRow { return need(this.db.get<ChatRow>('select * from chats where id=?', c), 'chat'); }
  private isMember(c: string, u: string): boolean { return !!this.db.get('select 1 from members where chat=? and user=?', c, u); }
  inComm(comm: string, u: string): boolean { return !!this.db.get('select 1 from commies where comm=? and user=?', comm, u); }
  people(c: ChatRow): string[] { return c.comm ? this.db.all<{ user: string }>('select user from commies where comm=?', c.comm).map((r) => r.user) : this.db.all<{ user: string }>('select user from members where chat=?', c.id).map((r) => r.user); }
  see(c: string, u: string): ChatRow { const r = this.row(c); if (r.comm ? !this.inComm(r.comm, u) : !this.isMember(c, u)) throw new Oops(403, 'chat'); return r; }
  perms(comm: string, u: string): number {
    const c = this.comm(comm); if (c.owner === u) return PERM_ALL;
    const me = this.db.get<{ roles: string }>('select roles from commies where comm=? and user=?', comm, u); if (!me) return 0;
    const mine = new Set(JSON.parse(me.roles) as string[]); const p = this.db.all<Role>('select id,name,color,perms,pos from roles where comm=?', comm).reduce((a, r) => (r.pos === 0 || mine.has(r.id) ? a | r.perms : a), 0);
    return p & PERM.manage ? PERM_ALL : p;
  }
  must(comm: string, u: string, p: number): void { if ((this.perms(comm, u) & p) !== p) throw new Oops(403, 'perm'); }
  private tell(c: ChatRow, m: ToClient): void { this.hub.many(this.people(c), m); }

  /* ---------- messages ---------- */
  private msg(r: MsgRow): Msg {
    const meta = r.meta ? (JSON.parse(r.meta) as { dur?: number; wave?: number[]; ratio?: number; poll?: { q: string; opts: string[]; multi: boolean } }) : {}, rx: Record<string, string[]> = {};
    for (const x of this.db.all<{ user: string; e: string }>('select user,e from reacts where msg=?', r.id)) (rx[x.e] ??= []).push(x.user);
    let poll: Poll | undefined;
    if (meta.poll) { const v = this.db.all<{ user: string; opt: number }>('select user,opt from votes where msg=?', r.id); poll = { q: meta.poll.q, multi: meta.poll.multi, opts: meta.poll.opts.map((x, i) => ({ x, v: v.filter((q) => q.opt === i).map((q) => q.user) })) }; }
    return { id: r.id, chat: r.chat, by: r.by, t: r.t, k: r.k, x: r.x, ...(r.media && { media: r.media }), ...(meta.dur && { dur: meta.dur }), ...(meta.wave && { wave: meta.wave }), ...(meta.ratio && { ratio: meta.ratio }), ...(r.re && { re: r.re }), ...(r.edited && { edited: true }), ...(r.gone && { gone: true }), ...(r.pin && { pin: true }), ...(Object.keys(rx).length && { rx }), ...(poll && { poll }), ...(r.cid && { cid: r.cid }) };
  }
  one(n: number): Msg { return this.msg(need(this.db.get<MsgRow>('select * from msgs where id=?', n), 'message')); }
  page(c: string, u: string, before = Number.MAX_SAFE_INTEGER, n = 50): Msg[] { this.see(c, u); return this.db.all<MsgRow>('select * from msgs where chat=? and id<? order by id desc limit ?', c, before, Math.min(100, n)).reverse().map((r) => this.msg(r)); }
  search(u: string, q: string, c?: string): Msg[] {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`; if (q.trim().length < 2) return []; if (c) this.see(c, u);
    return this.db.all<MsgRow>(`select m.* from msgs m join chats c on c.id=m.chat where m.gone=0 and m.x like ? escape '\\' and ${c ? 'm.chat=?' : '(exists(select 1 from members where chat=m.chat and user=? and c.comm is null) or exists(select 1 from commies where comm=c.comm and user=?))'} order by m.id desc limit 40`, like, ...(c ? [c] : [u, u])).map((r) => this.msg(r));
  }
  pins(c: string, u: string): Msg[] { this.see(c, u); return this.db.all<MsgRow>('select * from msgs where chat=? and pin=1 and gone=0 order by id desc limit 50', c).map((r) => this.msg(r)); }

  send(u: string, chat: string, d: Draft): Msg {
    const old = this.db.get<MsgRow>('select * from msgs where by=? and cid=?', u, d.cid); if (old) return this.msg(old); // same message sent twice over a bad connection
    const c = this.see(chat, u), me = this.users.get(u), now = Date.now(); if (me.muted > now) throw new Oops(403, 'muted');
    if (c.k === 'dm') { const o = this.people(c).find((x) => x !== u); if (!o || this.users.blocked(u, o) || this.users.link(u, o) !== 'friend') throw new Oops(403, 'friend'); }
    if (c.comm) {
      const p = this.perms(c.comm, u); if (!(p & PERM.write) || (c.ro && !(p & PERM.announce))) throw new Oops(403, 'perm');
      if (c.slow && !(p & PERM.messages)) { const l = this.db.get<{ t: number }>('select t from msgs where chat=? and by=? order by id desc limit 1', chat, u); if (l && now - l.t < c.slow * 1000) throw new Oops(429, 'slow'); }
    }
    const x = clip(d.x, LIMITS.text), meta: Record<string, unknown> = {};
    if (d.media) { if (!this.db.get('select 1 from media where id=? and user=?', d.media, u)) throw new Oops(400, 'media'); if (d.dur) meta.dur = Math.min(LIMITS.voice, Math.round(d.dur * 10) / 10); if (d.wave) meta.wave = d.wave.slice(0, 48).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100); if (d.ratio) meta.ratio = Math.round(Math.max(0.3, Math.min(3, d.ratio)) * 100) / 100; }
    if (d.k === 'poll') { const opts = (d.poll?.opts ?? []).map((o) => clip(o, 80)).filter(Boolean).slice(0, LIMITS.opts), q = clip(d.poll?.q, 200); if (!q || opts.length < 2) throw new Oops(400, 'poll'); meta.poll = { q, opts, multi: !!d.poll?.multi }; }
    else if ((d.k === 'img' || d.k === 'voice') !== !!d.media || (!d.media && !x)) throw new Oops(400, 'empty');
    if (d.re && !this.db.get('select 1 from msgs where id=? and chat=?', d.re, chat)) delete d.re;
    return this.post(c, u, d.k, x, { media: d.media, meta, re: d.re, cid: d.cid });
  }
  /** Stores and delivers. */
  post(c: ChatRow, by: string, k: MsgKind, x: string, o: { media?: string; meta?: object; re?: number; cid?: string } = {}): Msg {
    const now = Date.now(), n = this.db.tx(() => { const n = this.db.add('insert into msgs(chat,by,t,k,x,media,meta,re,cid) values(?,?,?,?,?,?,?,?,?)', c.id, by, now, k, x, o.media ?? null, o.meta && Object.keys(o.meta).length ? JSON.stringify(o.meta) : null, o.re ?? null, o.cid ?? null); this.db.run('update chats set last=? where id=?', n, c.id); this.mark(c, by, n, true); return n; });
    const m = this.one(n); this.tell(c, { k: 'msg', m }); this.onMessage(m, c.comm); return m;
  }
  private mine(n: number, u: string): { r: MsgRow; c: ChatRow } { const r = need(this.db.get<MsgRow>('select * from msgs where id=?', n), 'message'); return { r, c: this.see(r.chat, u) }; }
  private up(c: ChatRow, n: number): Msg { const m = this.one(n); this.tell(c, { k: 'msgUp', m }); return m; }
  edit(u: string, n: number, x: unknown): Msg { const { r, c } = this.mine(n, u), v = clip(x, LIMITS.text); if (r.by !== u || r.gone || r.k !== 'text' || !v) throw new Oops(403, 'message'); this.db.run('update msgs set x=?, edited=1 where id=?', v, n); return this.up(c, n); }
  wipe(u: string, n: number, force = false): Msg {
    const { r, c } = force ? { r: need(this.db.get<MsgRow>('select * from msgs where id=?', n), 'message'), c: this.row(need(this.db.get<{ chat: string }>('select chat from msgs where id=?', n)).chat) } : this.mine(n, u);
    if (!force && r.by !== u && !(c.comm ? this.perms(c.comm, u) & PERM.messages : c.k === 'group' && c.owner === u)) throw new Oops(403, 'perm');
    this.db.tx(() => { this.db.run("update msgs set gone=1, x='', media=null, meta=null, pin=0 where id=?", n); this.db.run('delete from reacts where msg=?', n); }); return this.up(c, n);
  }
  react(u: string, n: number, e: string): Msg { const { r, c } = this.mine(n, u); if (r.gone || !/^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]{0,10}$/u.test(e)) throw new Oops(400, 'emoji'); if (!this.db.run('delete from reacts where msg=? and user=? and e=?', n, u, e)) { if (this.db.get<{ n: number }>('select count(distinct e) n from reacts where msg=?', n)!.n >= 16) throw new Oops(400, 'limit'); this.db.run('insert into reacts values(?,?,?)', n, u, e); } return this.up(c, n); }
  vote(u: string, n: number, opt: number): Msg {
    const { r, c } = this.mine(n, u), p = r.meta && (JSON.parse(r.meta) as { poll?: { opts: string[]; multi: boolean } }).poll; if (!p || r.gone || !p.opts[opt]) throw new Oops(400, 'poll');
    this.db.tx(() => { if (this.db.run('delete from votes where msg=? and user=? and opt=?', n, u, opt)) return; if (!p.multi) this.db.run('delete from votes where msg=? and user=?', n, u); this.db.run('insert into votes values(?,?,?)', n, u, opt); }); return this.up(c, n);
  }
  pin(u: string, n: number, on: boolean): Msg { const { c } = this.mine(n, u); if (c.comm) this.must(c.comm, u, PERM.messages); this.db.run('update msgs set pin=? where id=? and gone=0', Number(on), n); return this.up(c, n); }
  private mark(c: ChatRow, u: string, n: number, read: boolean): boolean {
    if (c.comm) this.db.run('insert or ignore into members(chat,user,joined) values(?,?,?)', c.id, u, Date.now());
    return this.db.run(read ? 'update members set read=max(read,?1), got=max(got,?1) where chat=?2 and user=?3 and read<?1' : 'update members set got=max(got,?1) where chat=?2 and user=?3 and got<?1', n, c.id, u) > 0;
  }
  seen(u: string, chat: string, n: number, read: boolean): void {
    let c: ChatRow; try { c = this.see(chat, u); } catch { return; }
    if (!this.mark(c, u, Math.min(Math.floor(n), c.last), read) || c.comm) return;
    const m = this.db.get<{ got: number; read: number }>('select got,read from members where chat=? and user=?', chat, u)!; this.tell(c, { k: 'seen', chat, who: u, got: m.got, read: this.users.get(u).prefs.noTicks === true ? 0 : m.read });
  }
  typing(u: string, chat: string): void { try { const c = this.see(chat, u); this.hub.many(this.people(c).filter((x) => x !== u), { k: 'typing', chat, who: u }); } catch { /* not theirs */ } }

  /* ---------- private chats and groups ---------- */
  info(c: ChatRow, u: string): ChatInfo {
    const m = this.db.get<{ read: number; muted: number }>('select read,muted from members where chat=? and user=?', c.id, u), read = m?.read ?? 0, last = c.last ? this.db.get<MsgRow>('select * from msgs where id=?', c.last) : undefined;
    const unread = c.last > read ? this.db.get<{ n: number }>('select count(*) n from (select 1 from msgs where chat=? and id>? and by<>? and gone=0 limit 100)', c.id, read, u)!.n : 0;
    const base: ChatInfo = { id: c.id, k: c.k, name: c.name, unread, mention: unread > 0 && !!this.db.get("select 1 from msgs where chat=? and id>? and by<>? and (x like ? or x like '%<@all>%') limit 1", c.id, read, u, `%<@${u}>%`), muted: !!m?.muted, ...(c.icon && { icon: c.icon }), ...(c.owner && { owner: c.owner }), ...(last && { last: this.msg(last) }) };
    if (c.comm) return { ...base, comm: c.comm, topic: c.topic, cat: c.cat, pos: c.pos, slow: c.slow, ro: !!c.ro };
    const all = this.db.all<{ user: string; got: number; read: number }>('select user,got,read from members where chat=?', c.id);
    return { ...base, members: all.map((x) => this.users.person(x.user)), seen: Object.fromEntries(all.map((x) => [x.user, [x.got, this.users.find(x.user)?.prefs.noTicks === true ? 0 : x.read]])) };
  }
  list(u: string): ChatInfo[] { return this.db.all<ChatRow>('select c.* from chats c join members m on m.chat=c.id where m.user=? and c.comm is null order by c.last desc', u).map((c) => this.info(c, u)); }
  dm(u: string, o: string): ChatInfo {
    if (this.users.link(u, o) !== 'friend') throw new Oops(403, 'friend'); const key = `dm_${[u, o].sort().join('_')}`;
    if (!this.db.get('select 1 from chats where id=?', key)) this.db.tx(() => { const now = Date.now(); this.db.run("insert into chats(id,k,created) values(?,'dm',?)", key, now); for (const x of [u, o]) this.db.run('insert into members(chat,user,joined) values(?,?,?)', key, x, now); });
    return this.info(this.row(key), u);
  }
  group(u: string, name: unknown, who: string[]): ChatInfo {
    const n = clip(name, 40), ids = [...new Set(who)].filter((x) => x !== u).slice(0, LIMITS.group - 1); if (!n) throw new Oops(400, 'name'); for (const x of ids) if (this.users.link(u, x) !== 'friend') throw new Oops(403, 'friend');
    const key = id(14), now = Date.now(); this.db.tx(() => { this.db.run("insert into chats(id,k,name,owner,created) values(?,'group',?,?,?)", key, n, u, now); for (const x of [u, ...ids]) this.db.run('insert into members(chat,user,joined) values(?,?,?)', key, x, now); });
    this.hub.many(ids, { k: 'sync', what: ['chats'] }); return this.info(this.row(key), u);
  }
  editGroup(u: string, c: string, x: { name?: string; icon?: string; add?: string[]; drop?: string[] }): ChatInfo {
    const r = this.see(c, u); if (r.k !== 'group') throw new Oops(400, 'chat'); const boss = r.owner === u, before = this.people(r);
    if (x.name != null && clip(x.name, 40)) this.db.run('update chats set name=? where id=?', clip(x.name, 40), c);
    if (x.icon && this.db.get("select 1 from media where id=? and user=? and kind='img'", x.icon, u)) this.db.run('update chats set icon=? where id=?', x.icon, c);
    for (const a of x.add ?? []) { if (this.users.link(u, a) !== 'friend') throw new Oops(403, 'friend'); if (this.people(r).length >= LIMITS.group) throw new Oops(400, 'limit'); this.db.run('insert or ignore into members(chat,user,joined,got,read) values(?,?,?,?,?)', c, a, Date.now(), r.last, r.last); }
    for (const d of x.drop ?? []) { if (d !== u && !boss) throw new Oops(403, 'perm'); this.db.run('delete from members where chat=? and user=?', c, d); }
    const left = this.people(r); if (!left.length) this.db.run('delete from chats where id=?', c); else if (!left.includes(r.owner ?? '')) this.db.run('update chats set owner=? where id=?', left[0]!, c);
    this.hub.many([...before, ...left], { k: 'sync', what: ['chats'] }); return left.includes(u) ? this.info(this.row(c), u) : { id: c, k: 'group', name: '', unread: 0, mention: false, muted: false };
  }
  mute(u: string, c: string, on: boolean): void { const r = this.see(c, u); if (r.comm) this.mark(r, u, 0, false); this.db.run('update members set muted=? where chat=? and user=?', Number(on), c, u); }

  /* ---------- communities ---------- */
  comm(c: string): CommRow { return need(this.db.get<CommRow>('select * from comms where id=?', c), 'community'); }
  community(c: string, u: string): Community {
    const r = this.comm(c), me = this.db.get<{ roles: string }>('select roles from commies where comm=? and user=?', c, u); if (!me && !r.open) throw new Oops(403, 'community'); const perms = me ? this.perms(c, u) : 0;
    return {
      id: r.id, name: r.name, about: r.about, color: r.color, open: !!r.open, owner: r.owner, rules: r.rules, ...(r.icon && { icon: r.icon }), ...(r.code && perms & PERM.invite && { code: r.code }), count: this.db.get<{ n: number }>('select count(*) n from commies where comm=?', c)!.n, mine: me ? { roles: JSON.parse(me.roles), perms } : null,
      chans: me ? this.db.all<ChatRow>('select * from chats where comm=? order by pos, created', c).map((x) => this.info(x, u)) : [], roles: this.db.all<Role>('select id,name,color,perms,pos from roles where comm=? order by pos desc', c),
      events: me ? this.db.all<Omit<CommEvent, 'going'>>('select id,title,at,place,mode,by from events where comm=? and at>? order by at limit 20', c, Date.now() - 6 * 3_600_000).map((e) => ({ ...e, going: this.db.all<{ user: string }>('select user from going where event=?', e.id).map((g) => g.user) })) : [],
    };
  }
  /** Unread messages worth a notification: the last one of every chat that is not muted, and mentions in channels. */
  inbox(u: string, lang: Lang): { key: string; id: string; title: string; text: string }[] {
    const es = lang === 'es', out: { key: string; id: string; title: string; text: string }[] = [], all = [...this.list(u), ...this.communities(u).flatMap((c) => c.chans.filter((x) => x.mention).map((x) => ({ ...x, name: `#${x.name} · ${c.name}` })))];
    for (const c of all) {
      const m = c.last; if (c.muted || !c.unread || !m || m.by === u || m.gone) continue; const who = this.users.find(m.by)?.name ?? '', of = (x: string): string => (x === 'all' ? (es ? 'todos' : 'everyone') : this.users.find(x)?.name ?? '');
      const x = m.k === 'img' ? m.x || (es ? 'Foto' : 'Photo') : m.k === 'voice' ? (es ? 'Nota de voz' : 'Voice note') : m.k === 'poll' ? `${es ? 'Encuesta' : 'Poll'}: ${m.poll?.q ?? ''}` : m.k === 'room' ? (es ? 'Te invita a jugar' : 'Invites you to play') : m.k === 'replay' ? (es ? 'Una repetición' : 'A replay') : m.x.replace(/<@(\w+)>/g, (_, i: string) => `@${of(i)}`);
      out.push({ key: `c:${c.id}:${m.id}`, id: `c:${c.id}`, title: c.k === 'dm' ? who : c.name, text: clip(`${c.k === 'dm' ? '' : `${who}: `}${x}`, 160) + (c.unread > 1 ? ` (+${c.unread - 1})` : '') });
    }
    return out.slice(0, 12);
  }
  communities(u: string): Community[] { return this.db.all<{ comm: string }>('select comm from commies where user=? order by joined', u).map((r) => this.community(r.comm, u)); }
  discover(q: string): { id: string; name: string; about: string; icon: string | null; color: string; count: number }[] { return this.db.all("select id,name,about,icon,color,(select count(*) from commies where comm=comms.id) count from comms where open=1 and (?1='' or name like '%'||?1||'%' or about like '%'||?1||'%') order by count desc limit 40", clip(q, 40).replace(/[%_]/g, '')); }
  found(u: string, d: { name: string; about?: string; color?: string; open?: boolean }): Community {
    const n = clip(d.name, 40); if (n.length < 2) throw new Oops(400, 'name'); if (this.db.get<{ n: number }>('select count(*) n from comms where owner=?', u)!.n >= 10) throw new Oops(400, 'limit');
    const c = id(12), now = Date.now(), es = this.users.get(u).lang === 'es';
    this.db.tx(() => {
      this.db.run('insert into comms(id,name,about,color,open,owner,created,code) values(?,?,?,?,?,?,?,?)', c, n, clip(d.about, 300), HEX.test(d.color ?? '') ? d.color! : '#c6ff3d', Number(!!d.open), u, now, code(8)); this.db.run('insert into commies(comm,user,joined) values(?,?,?)', c, u, now);
      this.db.run('insert into roles values(?,?,?,?,?,0)', id(10), c, es ? 'Todos' : 'Everyone', '#a9b5b0', PERM_MEMBER);
      this.db.run('insert into roles values(?,?,?,?,?,1)', id(10), c, es ? 'Moderación' : 'Moderators', '#7fe7ff', PERM_MEMBER | PERM.kick | PERM.messages | PERM.events | PERM.announce);
      for (const [i, [name, cat, ro]] of ([[es ? 'anuncios' : 'announcements', '', 1], [es ? 'general' : 'general', '', 0], [es ? 'quedadas' : 'meet-ups', es ? 'Partidas' : 'Matches', 0], [es ? 'repeticiones' : 'replays', es ? 'Partidas' : 'Matches', 0]] as const).entries()) this.db.run("insert into chats(id,k,name,comm,cat,pos,ro,created) values(?,'channel',?,?,?,?,?,?)", id(14), name, c, cat, i, ro, now);
    });
    return this.community(c, u);
  }
  editComm(u: string, c: string, d: { name?: string; about?: string; color?: string; open?: boolean; icon?: string; rules?: string; newCode?: boolean }): Community {
    this.must(c, u, PERM.manage); const r = this.comm(c), icon = d.icon && this.db.get("select 1 from media where id=? and user=? and kind='img'", d.icon, u) ? d.icon : r.icon;
    this.db.run('update comms set name=?,about=?,color=?,open=?,icon=?,rules=?,code=? where id=?', clip(d.name ?? r.name, 40) || r.name, clip(d.about ?? r.about, 300), HEX.test(d.color ?? '') ? d.color! : r.color, d.open == null ? r.open : Number(d.open), icon, clip(d.rules ?? r.rules, 2000), d.newCode ? code(8) : r.code, c); return this.changed(c, u);
  }
  private changed(c: string, u: string): Community { this.hub.many(this.db.all<{ user: string }>('select user from commies where comm=?', c).map((r) => r.user), { k: 'sync', what: ['comms'] }); return this.community(c, u); }
  enter(u: string, key: string): Community {
    const r = this.db.get<CommRow>('select * from comms where code=? or (id=? and open=1)', key.toUpperCase(), key); if (!r) throw new Oops(404, 'invite'); if (this.db.get('select 1 from bans where comm=? and user=?', r.id, u)) throw new Oops(403, 'banned');
    if (this.db.get<{ n: number }>('select count(*) n from commies where user=?', u)!.n >= 100) throw new Oops(400, 'limit');
    if (this.db.run('insert or ignore into commies(comm,user,joined) values(?,?,?)', r.id, u, Date.now())) for (const x of this.db.all<ChatRow>('select * from chats where comm=?', r.id)) this.mark(x, u, x.last, true);
    return this.changed(r.id, u);
  }
  exit(u: string, c: string, who = u, ban = false, why = ''): void {
    const r = this.comm(c); if (who === r.owner) throw new Oops(400, 'owner'); if (who !== u) { this.must(c, u, PERM.kick); if (u !== r.owner && this.perms(c, who) & PERM.kick) throw new Oops(403, 'perm'); }
    this.db.tx(() => { this.db.run('delete from commies where comm=? and user=?', c, who); this.db.run('delete from members where user=? and chat in (select id from chats where comm=?)', who, c); this.db.run('delete from going where user=? and event in (select id from events where comm=?)', who, c); if (ban) this.db.run('insert or replace into bans values(?,?,?,?,?)', c, who, u, clip(why, 200), Date.now()); });
    this.hub.to(who, { k: 'sync', what: ['comms'] }); this.hub.many(this.db.all<{ user: string }>('select user from commies where comm=?', c).map((x) => x.user), { k: 'sync', what: ['comms'] });
  }
  destroy(u: string, c: string): void { const r = this.comm(c); if (r.owner !== u) throw new Oops(403, 'perm'); const all = this.db.all<{ user: string }>('select user from commies where comm=?', c).map((x) => x.user); this.db.run('delete from comms where id=?', c); this.hub.many(all, { k: 'sync', what: ['comms'] }); }
  folk(u: string, c: string): { p: ReturnType<Users['person']>; roles: string[] }[] { if (!this.inComm(c, u)) throw new Oops(403, 'community'); return this.db.all<{ user: string; roles: string }>('select user,roles from commies where comm=? order by joined limit 500', c).map((r) => ({ p: this.users.person(r.user), roles: JSON.parse(r.roles) as string[] })); }
  channel(u: string, c: string, d: { id?: string; name?: string; topic?: string; cat?: string; slow?: number; ro?: boolean; pos?: number; drop?: boolean }): Community {
    this.must(c, u, PERM.channels); const name = clip(d.name, 32).toLowerCase().replace(/\s+/g, '-');
    if (!d.id) { if (!name) throw new Oops(400, 'name'); const n = this.db.get<{ n: number }>('select count(*) n from chats where comm=?', c)!.n; if (n >= 60) throw new Oops(400, 'limit'); this.db.run("insert into chats(id,k,name,comm,cat,topic,pos,ro,slow,created) values(?,'channel',?,?,?,?,?,?,?,?)", id(14), name, c, clip(d.cat, 32), clip(d.topic, 200), n, Number(!!d.ro), Math.max(0, Math.min(3600, Math.round(d.slow ?? 0))), Date.now()); return this.changed(c, u); }
    const r = this.row(d.id); if (r.comm !== c) throw new Oops(404, 'chat'); if (d.drop) { this.db.run('delete from chats where id=?', d.id); return this.changed(c, u); }
    this.db.run('update chats set name=?,topic=?,cat=?,slow=?,ro=?,pos=? where id=?', name || r.name, clip(d.topic ?? r.topic, 200), clip(d.cat ?? r.cat, 32), d.slow == null ? r.slow : Math.max(0, Math.min(3600, Math.round(d.slow))), d.ro == null ? r.ro : Number(d.ro), d.pos ?? r.pos, d.id); return this.changed(c, u);
  }
  role(u: string, c: string, d: { id?: string; name?: string; color?: string; perms?: number; drop?: boolean }): Community {
    this.must(c, u, PERM.roles); const mine = this.perms(c, u), perms = d.perms == null ? undefined : d.perms & PERM_ALL & mine; // nobody can hand out more than they have
    if (!d.id) { const n = this.db.get<{ n: number }>('select count(*) n from roles where comm=?', c)!.n; if (n >= 30) throw new Oops(400, 'limit'); this.db.run('insert into roles values(?,?,?,?,?,?)', id(10), c, clip(d.name, 24) || 'Rol', HEX.test(d.color ?? '') ? d.color! : '#c6ff3d', perms ?? 0, n); return this.changed(c, u); }
    const r = need(this.db.get<Role>('select id,name,color,perms,pos from roles where id=? and comm=?', d.id, c), 'role'); if (r.perms & ~mine) throw new Oops(403, 'perm');
    if (d.drop) { if (r.pos === 0) throw new Oops(400, 'role'); this.db.run('delete from roles where id=?', d.id); } else this.db.run('update roles set name=?,color=?,perms=? where id=?', clip(d.name ?? r.name, 24) || r.name, HEX.test(d.color ?? '') ? d.color! : r.color, perms ?? r.perms, d.id); return this.changed(c, u);
  }
  assign(u: string, c: string, who: string, roles: string[]): Community {
    this.must(c, u, PERM.roles); const mine = this.perms(c, u), all = this.db.all<Role>('select id,name,color,perms,pos from roles where comm=?', c), ok = all.filter((r) => r.pos > 0 && roles.includes(r.id)); if (ok.some((r) => r.perms & ~mine)) throw new Oops(403, 'perm');
    if (!this.db.run('update commies set roles=? where comm=? and user=?', JSON.stringify(ok.map((r) => r.id)), c, who)) throw new Oops(404, 'user'); return this.changed(c, u);
  }
  event(u: string, c: string, d: { id?: string; title?: string; at?: number; place?: string; mode?: string; drop?: boolean; going?: boolean }): Community {
    if (d.id && d.going != null) { if (!this.inComm(c, u) || !this.db.get('select 1 from events where id=? and comm=?', d.id, c)) throw new Oops(404, 'event'); this.db.run(d.going ? 'insert or ignore into going values(?,?)' : 'delete from going where event=? and user=?', d.id, u); return this.changed(c, u); }
    this.must(c, u, PERM.events); if (d.id) { if (d.drop) this.db.run('delete from events where id=? and comm=?', d.id, c); return this.changed(c, u); }
    const at = Number(d.at), title = clip(d.title, 80); if (!title || !(at > Date.now() - 60_000 && at < Date.now() + 400 * 86_400_000)) throw new Oops(400, 'event');
    const e = id(12); this.db.run('insert into events values(?,?,?,?,?,?,?)', e, c, title, Math.round(at), clip(d.place, 120), MODE_IDS.includes(d.mode as ModeId) ? d.mode! : null, u); this.db.run('insert into going values(?,?)', e, u); return this.changed(c, u);
  }
}
