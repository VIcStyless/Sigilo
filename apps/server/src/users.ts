import { ACHIEVEMENTS, cleanLook, COSMETICS, emptyLife, levelOf, levelReward, NAME_RE, starterLook, type Friendship, type Lang, type Lifetime, type Look, type Me, type Person, type Presence, type Profile } from '@sigilo/core';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Db } from './db.ts';
import { clip, code, id, need, Oops, recovery, same, sha, token } from './util.ts';

export interface User {
  id: string; name: string; tag: string; look: Look; bio: string; xp: number; cores: number; life: Lifetime; done: string[]; lang: Lang; prefs: Record<string, unknown>;
  /** a keyed hash of the address, and a hint such as v•••@gmail.com for its owner */
  mail: string | null; hint: string | null; birth: number; role: 'admin' | 'mod' | null; created: number; seen: number; muted: number; banned: number; tz: number;
}
type Raw = Omit<User, 'look' | 'life' | 'done' | 'prefs'> & { look: string; life: string; done: string; prefs: string };

/** Accounts, wallets and friendships. */
export class Users {
  private cache = new Map<string, User>();
  readonly db: Db;
  /** the hub fills this in */
  presence: (id: string) => Presence = () => 'off';
  constructor(db: Db) { this.db = db; }

  find(uid: string): User | null {
    const hit = this.cache.get(uid); if (hit) return hit;
    const r = this.db.get<Raw>('select id,name,tag,look,bio,xp,cores,life,done,mail,hint,lang,prefs,birth,role,created,seen,muted,banned,tz from users where id=?', uid); if (!r) return null;
    const u: User = { ...r, look: JSON.parse(r.look), life: { ...emptyLife(), ...JSON.parse(r.life) }, done: JSON.parse(r.done), prefs: JSON.parse(r.prefs) };
    this.cache.set(uid, u); if (this.cache.size > 5000) this.cache.delete(this.cache.keys().next().value!);
    return u;
  }
  get(uid: string): User { return need(this.find(uid), 'user'); }
  byTag(s: string): User | null { const m = /^(.+)#([A-Z0-9]{4})$/i.exec(s.trim()); const r = m && this.db.get<{ id: string }>('select id from users where name=? collate nocase and tag=?', m[1]!.trim(), m[2]!.toUpperCase()); return r ? this.find(r.id) : null; }
  private save(u: User): void {
    this.db.run('update users set name=?,tag=?,look=?,bio=?,xp=?,life=?,done=?,mail=?,hint=?,lang=?,prefs=?,role=?,seen=?,muted=?,banned=?,tz=? where id=?',
      u.name, u.tag, JSON.stringify(u.look), u.bio, u.xp, JSON.stringify(u.life), JSON.stringify(u.done), u.mail, u.hint, u.lang, JSON.stringify(u.prefs), u.role, u.seen, u.muted, u.banned, u.tz, u.id);
  }
  private freeTag(name: string): string { for (let i = 0; i < 60; i++) { const c = code(4); if (!this.db.get('select 1 from users where name=? collate nocase and tag=?', name, c)) return c; } throw new Oops(409, 'name'); }
  static name(s: unknown): string { const n = clip(s, 24).normalize('NFC').replace(/\s+/g, ' '); if (!NAME_RE.test(n)) throw new Oops(400, 'name'); return n; }

  create(o: { name: string; birth: number; lang: Lang; mail?: string; hint?: string; pass?: string }): { user: User; code: string } {
    const uid = id(12), now = Date.now(), c = recovery(), name = Users.name(o.name);
    this.db.run('insert into users(id,name,tag,look,life,mail,hint,pass,lang,birth,created,seen,code) values(?,?,?,?,?,?,?,?,?,?,?,?,?)', uid, name, this.freeTag(name), JSON.stringify(starterLook(uid)), JSON.stringify(emptyLife()), o.mail ?? null, o.hint ?? null, o.pass ?? null, o.lang, o.birth, now, now, sha(c));
    this.earn(uid, 100, 'welcome', 'welcome');
    return { user: this.get(uid), code: c };
  }
  newCode(uid: string): string { const c = recovery(); this.db.run('update users set code=? where id=?', sha(c), uid); return c; }
  byCode(c: string): User | null { const r = this.db.get<{ id: string }>('select id from users where code=?', sha(c.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-'))); return r ? this.find(r.id) : null; }
  byMail(h: string): User | null { const r = this.db.get<{ id: string }>('select id from users where mail=?', h); return r ? this.find(r.id) : null; }
  /** The password's hash stays out of User, so it cannot end up anywhere by mistake. */
  pass(uid: string): string | null { return this.db.get<{ pass: string | null }>('select pass from users where id=?', uid)?.pass ?? null; }
  setPass(uid: string, hash: string): void { this.db.run('update users set pass=? where id=?', hash, uid); this.db.run('delete from resets where user=?', uid); }
  reset(uid: string, code: string): void { this.db.run('insert into resets values(?,?,?,0) on conflict(user) do update set code=excluded.code, t=excluded.t, tries=0', uid, code, Date.now()); }
  /** Five guesses for each code, and it only works once. */
  redeem(uid: string, code: string, ms: number): boolean {
    const q = this.db.get<{ code: string; t: number; tries: number }>('select code,t,tries from resets where user=?', uid); if (!q || q.tries >= 5 || Date.now() - q.t > ms) return false;
    const ok = same(q.code, code); this.db.run(ok ? 'delete from resets where user=?' : 'update resets set tries=tries+1 where user=?', uid); return ok;
  }
  dropCode(uid: string): void { this.db.run('update users set code=null where id=?', uid); }
  patch(u: User, x: Partial<User>): void { Object.assign(u, x); this.save(u); }
  rename(u: User, name: unknown): void { const n = Users.name(name); if (n === u.name) return; u.tag = n.toLowerCase() === u.name.toLowerCase() ? u.tag : this.freeTag(n); u.name = n; this.save(u); }

  /* ---------- sessions ---------- */
  login(uid: string, ua = ''): string { const t = token(), now = Date.now(); this.db.run('insert into sessions values(?,?,?,?,?)', sha(t), uid, now, now, clip(ua, 160)); return t; }
  session(tok: string): User | null {
    if (tok.length < 20 || tok.length > 100) return null;
    const h = sha(tok), s = this.db.get<{ user: string; seen: number }>('select user, seen from sessions where hash=?', h); if (!s) return null;
    const now = Date.now(); if (now - s.seen > 3_600_000) { this.db.run('update sessions set seen=? where hash=?', now, h); this.db.run('update users set seen=? where id=?', now, s.user); }
    const u = this.find(s.user); return u && u.banned <= now ? u : null;
  }
  logout(tok: string): void { this.db.run('delete from sessions where hash=?', sha(tok)); }
  alive(hash: string): boolean { return !!this.db.get('select 1 from sessions where hash=?', hash); }
  /** Every phone but the one that asks. */
  logoutAll(uid: string, but = ''): void { this.db.run('delete from sessions where user=? and hash<>?', uid, sha(but)); }
  /** Everything that belongs to the account goes. Messages stay without an author so other people's chats keep their sense. */
  erase(uid: string): string[] {
    const files = this.db.all<{ id: string }>('select id from media where user=?', uid).map((r) => r.id);
    this.db.tx(() => {
      this.db.run("update msgs set gone=1, x='', media=null, meta=null where by=?", uid); this.db.run("update feedback set by=null, info=null where by=?", uid); this.db.run('delete from reports where by=?', uid);
      for (const c of this.db.all<{ id: string }>('select id from comms where owner=?', uid)) {
        const heir = this.db.get<{ user: string }>('select user from commies where comm=? and user<>? order by joined limit 1', c.id, uid);
        if (heir) this.db.run('update comms set owner=? where id=?', heir.user, c.id); else this.db.run('delete from comms where id=?', c.id);
      }
      for (const c of this.db.all<{ id: string }>("select id from chats where owner=? and k='group'", uid)) { const heir = this.db.get<{ user: string }>('select user from members where chat=? and user<>? order by joined limit 1', c.id, uid); this.db.run('update chats set owner=? where id=?', heir?.user ?? null, c.id); }
      for (const h of this.db.all<{ id: string; people: string; replay: Uint8Array | null }>('select h.id,h.people,h.replay from history h join played p on p.match=h.id where p.user=?', uid)) {
        const hide = <T extends { id: string }>(ps: T[]): T[] => ps.map((p) => (p.id === uid ? { ...p, name: '—', look: null } : p)); let blob: Uint8Array | null = null;
        if (h.replay) { const d = JSON.parse(gunzipSync(h.replay).toString()); d.people = hide(d.people); delete d.tracks[uid]; blob = gzipSync(JSON.stringify(d)); }
        this.db.run('update history set people=?, replay=?, story=null where id=?', JSON.stringify(hide(JSON.parse(h.people))), blob, h.id);
      }
      this.db.run('delete from users where id=?', uid);
      this.db.run("delete from chats where k in ('dm','group') and not exists(select 1 from members where chat=chats.id)");
    });
    this.cache.delete(uid); return files;
  }

  /* ---------- what others see ---------- */
  person(uid: string): Person {
    const u = this.find(uid); if (!u) return { id: uid, name: '—', tag: '', look: starterLook(uid), level: 1 };
    return { id: u.id, name: u.name, tag: u.tag, look: u.look, level: levelOf(u.xp).level, ...(u.bio && { bio: u.bio }), ...(u.role && { role: u.role }), ...(u.prefs.hidden !== true && { on: this.presence(uid) }) };
  }
  me(u: User): Me {
    return { ...this.person(u.id), on: 'on', xp: u.xp, cores: u.cores, owned: this.db.all<{ item: string }>('select item from owned where user=?', u.id).map((r) => r.item), life: u.life, done: u.done, mail: u.hint, created: u.created, lang: u.lang, prefs: u.prefs, birth: u.birth, muted: u.muted };
  }
  profile(uid: string, viewer: string): Profile {
    const u = this.get(uid); const l = this.db.get<{ s: Friendship }>('select s from links where a=? and b=?', viewer, uid);
    const same = this.db.get<{ n: number }>('select count(*) n from commies x join commies y on x.comm=y.comm where x.user=? and y.user=?', viewer, uid)!.n;
    return { p: this.person(uid), life: u.life, done: u.done, created: u.created, s: l?.s ?? null, same };
  }

  /* ---------- wallet: every movement is written down, and the same one never twice ---------- */
  earn(uid: string, n: number, why: string, ref: string): boolean {
    n = Math.floor(n); if (n <= 0) return false;
    return this.db.tx(() => { if (!this.db.run('insert or ignore into ledger(user,t,n,why,ref) values(?,?,?,?,?)', uid, Date.now(), n, why, ref)) return false; this.db.run('update users set cores=cores+? where id=?', n, uid); const u = this.cache.get(uid); if (u) u.cores += n; return true; });
  }
  spend(uid: string, n: number, why: string, ref: string): boolean {
    n = Math.ceil(n); if (n < 0) throw new Oops(400, 'amount');
    return this.db.tx(() => {
      if (this.db.get('select 1 from ledger where user=? and why=? and ref=?', uid, why, ref)) return true;
      if (!this.db.run('update users set cores=cores-? where id=? and cores>=?', n, uid, n)) return false;
      this.db.run('insert into ledger(user,t,n,why,ref) values(?,?,?,?,?)', uid, Date.now(), -n, why, ref); const u = this.cache.get(uid); if (u) u.cores -= n; return true;
    });
  }
  owns(uid: string, item: string): boolean { return !!this.db.get('select 1 from owned where user=? and item=?', uid, item); }
  grant(uid: string, item: string): boolean { return !!COSMETICS[item] && this.db.run('insert or ignore into owned values(?,?,?)', uid, item, Date.now()) > 0; }
  buy(u: User, item: string): void {
    const c = need(Object.hasOwn(COSMETICS, item) && COSMETICS[item], 'item'); if (c.level || c.award || !c.price) throw new Oops(400, 'item');
    this.db.tx(() => { if (this.owns(u.id, item)) throw new Oops(409, 'owned'); if (!this.spend(u.id, c.price, 'shop', item)) throw new Oops(402, 'cores'); this.grant(u.id, item); });
  }
  setLook(u: User, look: unknown): void {
    const l = cleanLook(look, (x) => this.owns(u.id, x), u.look);
    if (l.scan && l.scan !== u.look.scan && !this.db.get("select 1 from media where id=? and user=? and kind='scan'", l.scan, u.id)) { delete l.scan; delete l.scanK; }
    this.patch(u, { look: l });
  }
  /** Adds experience and pays every level reached. */
  addXp(u: User, n: number): { up: number[]; items: string[]; cores: number } {
    const from = levelOf(u.xp).level; u.xp += Math.max(0, Math.round(n)); const to = levelOf(u.xp).level, up: number[] = [], items: string[] = []; let cores = 0;
    for (let l = from + 1; l <= to; l++) { const r = levelReward(l); up.push(l); if (this.earn(u.id, r.cores, 'level', String(l))) cores += r.cores; for (const i of r.items) if (this.grant(u.id, i)) items.push(i); }
    this.save(u); return { up, items, cores };
  }
  /** Pays achievements that have just been completed. */
  achieve(u: User): { id: string; cores: number }[] {
    const won = ACHIEVEMENTS.filter((a) => !u.done.includes(a.id) && a.of(u.life) >= a.goal); if (!won.length) return [];
    u.done = [...u.done, ...won.map((a) => a.id)];
    for (const a of won) { this.earn(u.id, a.cores, 'achievement', a.id); for (const c of Object.values(COSMETICS)) if (c.award === a.id) this.grant(u.id, c.id); }
    this.save(u); return won.map((a) => ({ id: a.id, cores: a.cores }));
  }

  /* ---------- friends ---------- */
  link(a: string, b: string): Friendship | null { return this.db.get<{ s: Friendship }>('select s from links where a=? and b=?', a, b)?.s ?? null; }
  blocked(a: string, b: string): boolean { return this.link(a, b) === 'blocked' || this.link(b, a) === 'blocked'; }
  friends(uid: string): string[] { return this.db.all<{ b: string }>("select b from links where a=? and s='friend'", uid).map((r) => r.b); }
  private setLink(a: string, b: string, s: Friendship | null): void { if (s) this.db.run('insert into links values(?,?,?,?) on conflict(a,b) do update set s=excluded.s, t=excluded.t', a, b, s, Date.now()); else this.db.run('delete from links where a=? and b=?', a, b); }
  /** returns the relation as `a` sees it afterwards */
  befriend(a: string, b: string): Friendship {
    if (a === b) throw new Oops(400, 'self'); this.get(b); const mine = this.link(a, b);
    if (this.blocked(a, b)) throw new Oops(403, 'blocked');
    if (mine === 'friend' || mine === 'out') return mine;
    if (this.db.get<{ n: number }>("select count(*) n from links where a=? and s in('friend','out')", a)!.n >= 500) throw new Oops(400, 'limit');
    return this.db.tx(() => {
      if (mine === 'in') { this.setLink(a, b, 'friend'); this.setLink(b, a, 'friend'); for (const x of [a, b]) { const u = this.get(x); u.life.friends = this.friends(x).length; this.save(u); this.achieve(u); } return 'friend' as const; }
      this.setLink(a, b, 'out'); this.setLink(b, a, 'in'); return 'out' as const;
    });
  }
  unfriend(a: string, b: string): void { this.db.tx(() => { if (this.link(a, b) !== 'blocked') this.setLink(a, b, null); if (this.link(b, a) !== 'blocked') this.setLink(b, a, null); }); }
  block(a: string, b: string, on: boolean): void { if (a === b) throw new Oops(400, 'self'); this.get(b); this.db.tx(() => { if (on) { this.setLink(a, b, 'blocked'); if (this.link(b, a) !== 'blocked') this.setLink(b, a, null); } else if (this.link(a, b) === 'blocked') this.setLink(a, b, null); }); }
}
