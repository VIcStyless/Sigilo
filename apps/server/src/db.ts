import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

/** Every step runs once, in order. Never edit a published step: add another. */
const STEPS: string[] = [`
create table users(id text primary key, name text not null, tag text not null, look text not null, bio text not null default '', xp integer not null default 0, cores integer not null default 0 check(cores >= 0),
  life text not null, done text not null default '[]', google text unique, lang text not null default 'es', prefs text not null default '{}', birth integer, role text, created integer not null, seen integer not null,
  muted integer not null default 0, banned integer not null default 0, code text unique, tz integer not null default 60) strict;
create unique index users_tag on users(name collate nocase, tag);
create table owned(user text not null references users on delete cascade, item text not null, t integer not null, primary key(user, item)) strict, without rowid;
create table sessions(hash text primary key, user text not null references users on delete cascade, created integer not null, seen integer not null, ua text not null default '') strict;
create index sessions_user on sessions(user);
create table ledger(id integer primary key, user text not null references users on delete cascade, t integer not null, n integer not null, why text not null, ref text, unique(user, why, ref)) strict;
create table links(a text not null references users on delete cascade, b text not null references users on delete cascade, s text not null, t integer not null, primary key(a, b)) strict, without rowid;
create index links_b on links(b);

create table comms(id text primary key, name text not null, about text not null default '', icon text, color text not null, open integer not null default 0, owner text not null, created integer not null, code text unique, rules text not null default '') strict;
create table commies(comm text not null references comms on delete cascade, user text not null references users on delete cascade, roles text not null default '[]', joined integer not null, primary key(comm, user)) strict, without rowid;
create index commies_user on commies(user);
create table bans(comm text not null references comms on delete cascade, user text not null, by text not null, why text not null default '', t integer not null, primary key(comm, user)) strict, without rowid;
create table roles(id text primary key, comm text not null references comms on delete cascade, name text not null, color text not null, perms integer not null, pos integer not null) strict;
create table events(id text primary key, comm text not null references comms on delete cascade, title text not null, at integer not null, place text not null default '', mode text, by text not null) strict;
create table going(event text not null references events on delete cascade, user text not null references users on delete cascade, primary key(event, user)) strict, without rowid;

create table chats(id text primary key, k text not null, name text not null default '', icon text, owner text, comm text references comms on delete cascade, topic text not null default '', cat text not null default '', pos integer not null default 0,
  slow integer not null default 0, ro integer not null default 0, created integer not null, last integer not null default 0) strict;
create index chats_comm on chats(comm);
create table members(chat text not null references chats on delete cascade, user text not null references users on delete cascade, joined integer not null, got integer not null default 0, read integer not null default 0, muted integer not null default 0, primary key(chat, user)) strict, without rowid;
create index members_user on members(user);
create table msgs(id integer primary key autoincrement, chat text not null references chats on delete cascade, by text not null, t integer not null, k text not null, x text not null default '', media text, meta text, re integer, edited integer not null default 0,
  gone integer not null default 0, pin integer not null default 0, cid text, unique(by, cid)) strict;
create index msgs_chat on msgs(chat, id);
create table reacts(msg integer not null references msgs on delete cascade, user text not null references users on delete cascade, e text not null, primary key(msg, user, e)) strict, without rowid;
create table votes(msg integer not null references msgs on delete cascade, user text not null references users on delete cascade, opt integer not null, primary key(msg, user, opt)) strict, without rowid;

create table media(id text primary key, user text references users on delete cascade, kind text not null, mime text not null, size integer not null, t integer not null) strict;
create index media_user on media(user);
create table live(id text primary key, code text not null, state text not null, t integer not null) strict;
create table history(id text primary key, code text not null, name text not null default '', mode text not null, t integer not null, secs integer not null, humans integer not null, result text not null, people text not null, replay blob, story text) strict;
create index history_t on history(t);
create table played(match text not null, user text not null references users on delete cascade, t integer not null, team text not null, place integer not null, won integer not null, xp integer not null, cores integer not null, primary key(match, user)) strict, without rowid;
create index played_user on played(user, t);
create table progress(user text not null references users on delete cascade, key text not null, n integer not null, paid integer not null default 0, primary key(user, key)) strict, without rowid;
create table presets(id text primary key, user text not null references users on delete cascade, name text not null, mode text not null, cfg text not null, t integer not null, shared integer not null default 0, uses integer not null default 0) strict;
create table usage(day text not null, k text not null, x text not null, n integer not null, primary key(day, k, x)) strict, without rowid;

create table reports(id text primary key, by text not null, target text, kind text not null, ref text, x text not null default '', proof text, t integer not null, state text not null default 'open', ai text, admin text, note text) strict;
create index reports_state on reports(state, t);
create table feedback(id text primary key, by text, k text not null, title text not null, x text not null, info text, t integer not null, state text not null default 'new', ai text, reply text) strict;
create table fvotes(feedback text not null references feedback on delete cascade, user text not null references users on delete cascade, primary key(feedback, user)) strict, without rowid;
create table modlog(id integer primary key, user text not null, by text not null, what text not null, why text not null default '', t integer not null, until integer not null default 0) strict;
create table kv(k text primary key, v text not null, t integer not null) strict;
`, `
create table povs(id text primary key references media on delete cascade, match text not null, user text not null references users on delete cascade, t integer not null, dur integer not null, side text not null, snd integer not null, unique(match, user, t)) strict;
create index media_age on media(kind, t);
`, `
-- Email instead of Google. The address itself is never stored: 'mail' is a keyed hash that finds the account and 'hint' what its owner sees.
update users set google=null;
alter table users rename column google to mail;
alter table users add column hint text;
alter table users add column pass text;
create table resets(user text primary key references users on delete cascade, code text not null, t integer not null, tries integer not null default 0) strict, without rowid;
`];

type Row = Record<string, unknown>;
export class Db {
  readonly raw: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  private depth = 0;
  constructor(dir: string | null) {
    if (dir) mkdirSync(dir, { recursive: true });
    this.raw = new DatabaseSync(dir ? join(dir, 'sigilo.db') : ':memory:');
    this.raw.exec('pragma journal_mode=wal; pragma synchronous=normal; pragma foreign_keys=on; pragma busy_timeout=4000; pragma temp_store=memory;');
    const at = (this.raw.prepare('pragma user_version').get() as { user_version: number }).user_version;
    for (let i = at; i < STEPS.length; i++) this.tx(() => { this.raw.exec(STEPS[i]!); this.raw.exec(`pragma user_version=${i + 1}`); });
  }
  private st(sql: string): StatementSync { let s = this.cache.get(sql); if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); } return s; }
  get<T = Row>(sql: string, ...a: SQLInputValue[]): T | undefined { return this.st(sql).get(...a) as T | undefined; }
  all<T = Row>(sql: string, ...a: SQLInputValue[]): T[] { return this.st(sql).all(...a) as T[]; }
  /** number of rows changed */
  run(sql: string, ...a: SQLInputValue[]): number { return Number(this.st(sql).run(...a).changes); }
  add(sql: string, ...a: SQLInputValue[]): number { return Number(this.st(sql).run(...a).lastInsertRowid); }
  /** All or nothing. Nested calls join the outer transaction. */
  tx<T>(f: () => T): T {
    if (this.depth) return f();
    this.raw.exec('begin immediate'); this.depth++;
    try { const r = f(); this.raw.exec('commit'); return r; } catch (e) { this.raw.exec('rollback'); throw e; } finally { this.depth--; }
  }
  kv(k: string): string | undefined { return this.get<{ v: string }>('select v from kv where k=?', k)?.v; }
  put(k: string, v: string): void { this.run('insert into kv values(?,?,?) on conflict(k) do update set v=excluded.v, t=excluded.t', k, v, Date.now()); }
  close(): void { this.raw.exec('pragma wal_checkpoint(truncate)'); this.raw.close(); }
}
