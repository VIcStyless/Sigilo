import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { challengeKeys, challengesFor, cleanSettings, LIMITS, MODE_IDS, MODES, type FriendRow, type Friendship, type ModeId, type Pov, type ReplayData } from '@sigilo/core';
import { z } from 'zod';
import type { Ai, Triage } from './ai.ts';
import { oldEnough, type Auth } from './auth.ts';
import type { Chats, Draft } from './chat.ts';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import type { Hub } from './hub.ts';
import type { Media, MediaKind } from './media.ts';
import type { Rooms } from './rooms.ts';
import type { User, Users } from './users.ts';
import { clip, id, need, Oops } from './util.ts';
import { asAct, fix, shape } from './wire.ts';

const DAY = 86_400_000, mode = z.enum(MODE_IDS), key = z.string().min(1).max(64), lim = (n: number) => z.string().max(n);
export interface Ctx { env: Env; db: Db; users: Users; hub: Hub; rooms: Rooms; chats: Chats; media: Media; ai: Ai; auth: Auth }
type P = { Params: Record<string, string>; Querystring: Record<string, string | undefined> };

export function routes(app: FastifyInstance, x: Ctx): void {
  const { db, users, hub, rooms, chats, media, ai, auth, env } = x, me = auth.user.bind(auth), staff = (r: Parameters<typeof me>[0], admin = false): User => { const u = me(r); if (u.role !== 'admin' && (admin || u.role !== 'mod')) throw new Oops(403, 'perm'); return u; };
  const sync = (u: string, ...what: ('me' | 'friends' | 'chats' | 'comms' | 'feedback')[]): void => hub.to(u, { k: 'sync', what });

  app.get('/api/health', async () => ({ ok: true, v: env.version, rooms: rooms.byId.size, online: hub.conns.size }));
  app.get('/api/config', async () => ({ v: env.version, ai: ai.on, google: auth.on, notice: db.kv('notice') ?? null }));

  /* ---------- me ---------- */
  const friendRows = (u: string): FriendRow[] => db.all<{ b: string; s: Friendship }>('select b,s from links where a=? order by t desc', u).map((l) => ({ p: users.person(l.b), s: l.s }));
  const challenges = (u: User): object => { const k = challengeKeys(Date.now(), u.tz), of = (g: string): object[] => challengesFor(g).map((c) => { const p = db.get<{ n: number; paid: number }>('select n,paid from progress where user=? and key=?', u.id, c.id); return { ...c, n: p?.n ?? 0, done: !!p?.paid }; }); return { day: of(k.day), week: of(k.week), dayEnds: k.dayEnds, weekEnds: k.weekEnds }; };
  app.get('/api/sync', async (r) => { const u = me(r), room = rooms.room(u.id); return { me: users.me(u), friends: friendRows(u.id), chats: chats.list(u.id), comms: chats.communities(u.id), challenges: challenges(u), room: room?.m.s.code ?? null }; });
  app.get('/api/me', async (r) => users.me(me(r)));
  app.patch('/api/me', async (r) => {
    const u = me(r), b = z.object({ name: lim(40).optional(), bio: lim(400).optional(), look: z.record(z.string(), z.unknown()).optional(), prefs: z.record(z.string(), z.unknown()).optional(), lang: z.enum(['es', 'en']).optional(), birth: z.number().int().min(1900).max(2100).optional() }).parse(r.body);
    if (b.birth != null && u.birth == null) { if (!oldEnough(b.birth)) { const files = users.erase(u.id); await media.drop(files); hub.drop(u.id); throw new Oops(403, 'age'); } users.patch(u, { birth: b.birth }); }
    if (b.name != null) users.rename(u, b.name); if (b.bio != null) users.patch(u, { bio: clip(b.bio, LIMITS.bio) }); if (b.lang) users.patch(u, { lang: b.lang }); if (b.look) { const had = u.look.scan; users.setLook(u, b.look); if (u.look.scan && u.look.scan !== had && !u.life.scans) { u.life.scans = 1; users.patch(u, {}); users.achieve(u); } }
    if (b.prefs) { const p = { ...u.prefs, ...b.prefs }; for (const k of Object.keys(p)) if (p[k] === null) delete p[k]; if (JSON.stringify(p).length > 8000) throw new Oops(413, 'big'); users.patch(u, { prefs: p }); }
    const room = rooms.room(u.id), pl = room?.m.p(u.id); if (room && pl) { pl.look = u.look; pl.name = u.name; rooms.soon(room); } return users.me(u);
  });
  app.delete('/api/me', async (r) => { const u = me(r); if (!z.object({ sure: z.literal(true) }).safeParse(r.body).success) throw new Oops(400, 'sure'); rooms.quit(u.id); const fr = users.friends(u.id), files = users.erase(u.id); await media.drop(files); hub.drop(u.id); hub.many(fr, { k: 'sync', what: ['friends', 'chats'] }); return { ok: true }; });
  app.get('/api/me/export', async (r, res) => { const u = me(r); void res.header('content-disposition', 'attachment; filename="sigilo.json"'); return { account: users.me(u), friends: friendRows(u.id), wallet: db.all('select t,n,why,ref from ledger where user=?', u.id), matches: db.all('select * from played where user=?', u.id), messages: db.all('select chat,t,k,x from msgs where by=? and gone=0', u.id), media: db.all('select id,kind,size,t from media where user=?', u.id), reports: db.all('select t,kind,x,state from reports where by=?', u.id), feedback: db.all('select t,k,title,x,state from feedback where by=?', u.id) }; });
  app.post<P>('/api/shop/:item', async (r) => { const u = me(r); users.buy(u, r.params.item!); return users.me(u); });
  app.get('/api/wallet', async (r) => db.all('select t,n,why,ref from ledger where user=? order by id desc limit 100', me(r).id));
  app.get('/api/challenges', async (r) => challenges(me(r)));

  /* ---------- people ---------- */
  app.get<P>('/api/people', async (r) => { const u = me(r), q = clip(r.query.q, 40), t = users.byTag(q); return t && !users.blocked(u.id, t.id) && t.id !== u.id ? [users.profile(t.id, u.id)] : []; });
  app.get<P>('/api/people/:id', async (r) => { const u = me(r), p = r.params.id!; if (users.link(p, u.id) === 'blocked') throw new Oops(404, 'user'); return users.profile(p, u.id); });
  app.post<P>('/api/friends/:id', async (r) => { const u = me(r), s = users.befriend(u.id, r.params.id!); sync(r.params.id!, 'friends', 'chats'); return { s }; });
  app.delete<P>('/api/friends/:id', async (r) => { const u = me(r); users.unfriend(u.id, r.params.id!); sync(r.params.id!, 'friends'); return { ok: true }; });
  app.post<P>('/api/block/:id', async (r) => { users.block(me(r).id, r.params.id!, z.object({ on: z.boolean() }).parse(r.body).on); return { ok: true }; });
  app.get<P>('/api/top', async (r) => {
    const u = me(r), since = Date.now() - 7 * DAY, near = r.query.scope !== 'all', rows = db.all<{ user: string; xp: number; n: number; w: number }>(`select user, sum(xp) xp, count(*) n, sum(won) w from played where t>? and xp>0 ${near ? "and (user=? or user in (select b from links where a=? and s='friend'))" : ''} group by user having xp>0 order by xp desc limit 50`, since, ...(near ? [u.id, u.id] : []));
    return rows.filter((q) => users.find(q.user)?.prefs.hidden !== true || q.user === u.id).map((q) => ({ p: users.person(q.user), xp: q.xp, matches: q.n, wins: q.w }));
  });

  /* ---------- media ---------- */
  app.addContentTypeParser(['application/octet-stream', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/webm', 'audio/ogg', 'audio/mp4', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: LIMITS.scan }, (_r, b, done) => done(null, b));
  app.post<P>('/api/media', { bodyLimit: LIMITS.scan }, async (r) => { const u = me(r); if (u.muted > Date.now()) throw new Oops(403, 'muted'); const k = z.enum(['img', 'voice', 'walkie', 'snap', 'scan']).parse(r.query.k) as MediaKind; if (!hub.lim.take(`${k === 'snap' ? 'snap' : 'media'}:${u.id}`, 20, 0.2)) throw new Oops(429, 'slow'); if (!Buffer.isBuffer(r.body)) throw new Oops(415, 'media'); return media.save(u.id, k, r.body); });
  app.delete<P>('/api/media/:id', async (r) => { const u = me(r), m = need(db.get<{ id: string }>('select id from media where id=? and user=?', r.params.id!, u.id), 'media').id; if (u.look.scan === m) users.setLook(u, { ...u.look, scan: null }); await media.drop([m]); return { ok: true }; });
  /* recordings: small pieces that arrive during the match or later, whenever the phone can */
  const played = (ref: string, uid: string): boolean => { const [mid = '', round] = ref.split('-'), m = rooms.byId.get(mid)?.m; if (m && String(m.s.round) === round) return !!m.p(uid) && m.p(uid)!.team !== 'spectator'; const h = db.get<{ people: string }>('select people from history where id=?', ref); return !!h && (JSON.parse(h.people) as { id: string }[]).some((p) => p.id === uid); };
  const pieces = (ref: string): Pov[] => db.all<Omit<Pov, 'snd'> & { snd: number }>('select id,user who,t,dur,side,snd from povs where match=? order by t', ref).map((p) => ({ ...p, snd: !!p.snd }));
  app.post<P>('/api/pov/:match', { bodyLimit: LIMITS.pov }, async (r) => {
    const u = me(r), ref = r.params.match!, q = z.object({ t: z.coerce.number().int().positive(), d: z.coerce.number().int().min(200).max(60_000), s: z.enum(['back', 'front']), a: z.enum(['0', '1']) }).parse(r.query);
    if (u.muted > Date.now()) throw new Oops(403, 'muted'); if (db.kv(`pov:${ref}`) !== '1' || !played(ref, u.id)) throw new Oops(403, 'match'); if (!hub.lim.take(`pov:${u.id}`, 60, 1)) throw new Oops(429, 'slow'); if (!Buffer.isBuffer(r.body)) throw new Oops(415, 'media');
    const twin = db.get<{ id: string }>('select id from povs where match=? and user=? and t=?', ref, u.id, q.t); if (twin) return twin;
    const sum = (w: string, ...a: string[]): number => db.get<{ n: number }>(`select coalesce(sum(m.size),0) n from povs p join media m on m.id=p.id where p.match=?${w}`, ref, ...a)!.n + (r.body as Buffer).length; if (sum(' and p.user=?', u.id) > LIMITS.povMine || sum('') > LIMITS.povMatch) throw new Oops(507, 'full');
    const m = await media.save(u.id, 'pov', r.body); if (!db.run('insert or ignore into povs values(?,?,?,?,?,?,?)', m.id, ref, u.id, q.t, q.d, q.s, Number(q.a))) { await media.drop([m.id]); return db.get<{ id: string }>('select id from povs where match=? and user=? and t=?', ref, u.id, q.t)!; } return { id: m.id };
  });
  app.get<P>('/api/pov/:match', async (r) => { if (!played(r.params.match!, me(r).id)) throw new Oops(403, 'match'); return pieces(r.params.match!); });
  app.delete<P>('/api/pov/:match', async (r) => { const l = db.all<{ id: string }>('select id from povs where match=? and user=?', r.params.match!, me(r).id).map((p) => p.id); await media.drop(l); return { n: l.length }; });
  app.post<P>('/api/transcribe/:msg', async (r) => {
    const u = me(r), m = chats.one(Number(r.params.msg)); chats.see(m.chat, u.id); if (m.k !== 'voice' || !m.media) throw new Oops(400, 'message'); const k = `stt:${m.media}`, hit = db.kv(k); if (hit) return { x: hit };
    const f = need(db.get<{ mime: string }>('select mime from media where id=?', m.media), 'media'), t = await ai.transcribe(await readFile(media.file(m.media)), f.mime, u.lang); if (!t) throw new Oops(503, 'ai'); db.put(k, t); return { x: t };
  });

  /* ---------- chats ---------- */
  const draft = z.object({ cid: z.string().min(4).max(40), k: z.enum(['text', 'img', 'voice', 'poll', 'room', 'replay']), x: lim(LIMITS.text * 2).optional(), media: key.optional(), dur: z.number().optional(), wave: z.array(z.number()).max(64).optional(), ratio: z.number().optional(), re: z.number().int().optional(), poll: z.object({ q: lim(300), opts: z.array(lim(120)).max(LIMITS.opts), multi: z.boolean() }).optional() });
  app.get('/api/chats', async (r) => chats.list(me(r).id));
  app.post('/api/chats', async (r) => { const u = me(r), b = z.object({ dm: key.optional(), name: lim(60).optional(), who: z.array(key).max(LIMITS.group).optional() }).parse(r.body); return b.dm ? chats.dm(u.id, b.dm) : chats.group(u.id, b.name, b.who ?? []); });
  app.patch<P>('/api/chats/:id', async (r) => { const u = me(r), b = z.object({ name: lim(60).optional(), icon: key.optional(), add: z.array(key).max(64).optional(), drop: z.array(key).max(64).optional(), muted: z.boolean().optional() }).parse(r.body); if (b.muted != null) chats.mute(u.id, r.params.id!, b.muted); return b.name != null || b.icon || b.add || b.drop ? chats.editGroup(u.id, r.params.id!, b) : { ok: true }; });
  app.get<P>('/api/chats/:id/msgs', async (r) => chats.page(r.params.id!, me(r).id, r.query.before ? Number(r.query.before) : undefined));
  app.get<P>('/api/chats/:id/pins', async (r) => chats.pins(r.params.id!, me(r).id));
  app.post<P>('/api/chats/:id/msgs', async (r) => { const u = me(r); if (!hub.lim.take(`msg:${u.id}`, 12, 1.2)) throw new Oops(429, 'slow'); return chats.send(u.id, r.params.id!, draft.parse(r.body) as Draft); });
  app.patch<P>('/api/msgs/:id', async (r) => { const u = me(r).id, n = Number(r.params.id), b = z.object({ x: lim(LIMITS.text * 2).optional(), react: lim(40).optional(), vote: z.number().int().min(0).max(20).optional(), pin: z.boolean().optional() }).parse(r.body); return b.x != null ? chats.edit(u, n, b.x) : b.react ? chats.react(u, n, b.react) : b.vote != null ? chats.vote(u, n, b.vote) : chats.pin(u, n, !!b.pin); });
  app.delete<P>('/api/msgs/:id', async (r) => chats.wipe(me(r).id, Number(r.params.id)));
  app.get<P>('/api/search', async (r) => chats.search(me(r).id, clip(r.query.q, 80), r.query.chat));

  /* ---------- communities ---------- */
  app.get('/api/comms', async (r) => chats.communities(me(r).id));
  app.get<P>('/api/discover', async (r) => { me(r); return chats.discover(r.query.q ?? ''); });
  app.post('/api/comms', async (r) => chats.found(me(r).id, z.object({ name: lim(60), about: lim(400).optional(), color: lim(7).optional(), open: z.boolean().optional() }).parse(r.body)));
  app.post('/api/comms/join', async (r) => { const u = me(r); if (!hub.lim.take(`cj:${u.id}`, 10, 0.1)) throw new Oops(429, 'slow'); return chats.enter(u.id, z.object({ code: lim(40) }).parse(r.body).code.trim()); });
  app.get<P>('/api/comms/:id', async (r) => chats.community(r.params.id!, me(r).id));
  app.patch<P>('/api/comms/:id', async (r) => chats.editComm(me(r).id, r.params.id!, z.object({ name: lim(60), about: lim(400), color: lim(7), open: z.boolean(), icon: key, rules: lim(2500), newCode: z.boolean() }).partial().parse(r.body)));
  app.delete<P>('/api/comms/:id', async (r) => { chats.destroy(me(r).id, r.params.id!); return { ok: true }; });
  app.get<P>('/api/comms/:id/people', async (r) => chats.folk(me(r).id, r.params.id!));
  app.delete<P>('/api/comms/:id/people/:who', async (r) => { const u = me(r); chats.exit(u.id, r.params.id!, r.params.who === 'me' ? u.id : r.params.who!, r.query.ban === '1', r.query.why); return { ok: true }; });
  app.put<P>('/api/comms/:id/people/:who', async (r) => chats.assign(me(r).id, r.params.id!, r.params.who!, z.object({ roles: z.array(key).max(30) }).parse(r.body).roles));
  app.post<P>('/api/comms/:id/channels', async (r) => chats.channel(me(r).id, r.params.id!, z.object({ id: key, name: lim(60), topic: lim(300), cat: lim(40), slow: z.number(), ro: z.boolean(), pos: z.number().int(), drop: z.boolean() }).partial().parse(r.body)));
  app.post<P>('/api/comms/:id/roles', async (r) => chats.role(me(r).id, r.params.id!, z.object({ id: key, name: lim(40), color: lim(7), perms: z.number().int().min(0), drop: z.boolean() }).partial().parse(r.body)));
  app.post<P>('/api/comms/:id/events', async (r) => chats.event(me(r).id, r.params.id!, z.object({ id: key, title: lim(120), at: z.number(), place: lim(200), mode, drop: z.boolean(), going: z.boolean() }).partial().parse(r.body)));

  /* ---------- matches ---------- */
  app.post('/api/rooms', async (r) => { const u = me(r); if (!hub.lim.take(`room:${u.id}`, 10, 0.1)) throw new Oops(429, 'slow'); const b = z.object({ mode, area: shape, cfg: z.record(z.string(), z.unknown()).optional(), name: lim(60).optional(), bots: z.number().int().min(0).max(15).optional() }).parse(r.body); return { code: rooms.create(u.id, b).m.s.code }; });
  app.get<P>('/api/rooms/:code', async (r) => { me(r); const q = need(rooms.code(r.params.code!), 'room').m, h = q.p(q.s.host); return { code: q.s.code, name: q.s.name, mode: q.s.mode, phase: q.s.phase, host: h && { name: h.name, look: h.look, id: h.id }, n: q.list((p) => !p.left).length, max: q.cfg.maxPlayers }; });
  app.post<P>('/api/rooms/:code/invite', async (r) => {
    const u = me(r), q = need(rooms.code(r.params.code!), 'room').m, b = z.object({ to: z.array(key).max(50).optional(), chat: key.optional() }).parse(r.body); if (!q.p(u.id)) throw new Oops(403, 'room');
    if (b.chat) chats.send(u.id, b.chat, { cid: `room-${q.s.id}-${b.chat}`.slice(0, 40), k: 'room', x: `${q.s.code}:${q.s.mode}` });
    for (const t of b.to ?? []) if (users.link(u.id, t) === 'friend') { hub.to(t, { k: 'invite', by: users.person(u.id), code: q.s.code, mode: q.s.mode }); if (!hub.has(t)) { const c = chats.dm(u.id, t); chats.send(u.id, c.id, { cid: `room-${q.s.id}-${t}`.slice(0, 40), k: 'room', x: `${q.s.code}:${q.s.mode}` }); } } return { ok: true };
  });
  app.post<P>('/api/track', async (r) => { const k = String(r.headers['x-track'] ?? ''); if (!hub.lim.take(`track:${k.slice(0, 40)}`, 30, 2)) throw new Oops(429, 'slow'); return rooms.tracker(k, z.array(fix).max(120).parse(r.body), Number(r.headers['x-heard']) || 0); });
  /** What a closed app should tell its owner about. The phone asks every quarter of an hour. */
  app.get('/api/inbox', async (r) => { const u = me(r); return { items: [...friendRows(u.id).filter((f) => f.s === 'in').map((f) => ({ key: `f:${f.p.id}`, id: `f:${f.p.id}`, title: f.p.name, text: u.lang === 'es' ? 'Quiere ser tu amigo' : 'Wants to be your friend' })), ...chats.inbox(u.id, u.lang)] }; });
  /** Same actions as the live connection, for a phone that lost it. */
  app.post('/api/act', async (r) => { const u = me(r), b = z.object({ cid: lim(40), a: z.unknown() }).parse(r.body), a = asAct(b.a); if (!a) throw new Oops(400, 'act'); return rooms.act(u.id, a, b.cid); });

  /* ---------- after the match ---------- */
  interface Past { id: string; mode: ModeId; t: number; secs: number; humans: number; result: string; people: string; has: number; story: string | null; name: string }
  app.get('/api/history', async (r) => { const u = me(r); return db.all<Past & { place: number; won: number; xp: number; cores: number; team: string }>('select h.id,h.name,h.mode,h.t,h.secs,h.humans,(h.replay is not null and h.t>?) has,p.place,p.won,p.xp,p.cores,p.team from history h join played p on p.match=h.id where p.user=? order by h.t desc limit 60', Date.now() - 7 * DAY, u.id); });
  const replay = (mid: string, u: User): { d: ReplayData | null; row: Past } => { const row = need(db.get<Past & { replay: Uint8Array | null }>('select *, replay is not null has from history where id=?', mid), 'match'), ps = JSON.parse(row.people) as { id: string }[]; if (!ps.some((p) => p.id === u.id) && db.kv(`share:${mid}`) !== '1') throw new Oops(403, 'match'); return { row, d: row.replay && row.t > Date.now() - 7 * DAY ? (JSON.parse(gunzipSync(row.replay).toString()) as ReplayData) : null }; };
  // A shared replay shows the routes. The pictures stay among those who played.
  app.get<P>('/api/replay/:id', async (r) => { const u = me(r), { d, row } = replay(r.params.id!, u); if (!d) throw new Oops(410, 'expired'); const { snaps, ...rest } = d; return d.people.some((p) => p.id === u.id) ? { ...rest, ...(snaps && { snaps }), ...(db.kv(`pov:${row.id}`) === '1' && { povs: pieces(row.id) }) } : rest; });
  app.post<P>('/api/replay/:id/share', async (r) => { const u = me(r), b = z.object({ chat: key.optional() }).parse(r.body ?? {}), { row } = replay(r.params.id!, u); db.put(`share:${row.id}`, '1'); if (b.chat) chats.send(u.id, b.chat, { cid: `rp-${row.id}-${b.chat}`.slice(0, 40), k: 'replay', x: `${row.id}:${row.mode}` }); return { ok: true }; });
  app.post<P>('/api/story/:id', async (r) => { const u = me(r), { d, row } = replay(r.params.id!, u), k = `story:${row.id}:${u.lang}`, hit = db.kv(k); if (hit) return { x: hit, ai: true }; if (!d) throw new Oops(410, 'expired'); const s = await ai.story(d, u.lang); if (s.ai) db.put(k, s.x); return s; });

  /* ---------- saved and shared settings ---------- */
  const preset = (q: { id: string; name: string; mode: ModeId; cfg: string; user: string; uses: number; shared: number }): object => ({ id: q.id, name: q.name, mode: q.mode, cfg: cleanSettings(JSON.parse(q.cfg), MODES[q.mode].defaults, q.mode), uses: q.uses, shared: !!q.shared, by: users.person(q.user) });
  app.get<P>('/api/presets', async (r) => { const u = me(r); return (r.query.shared === '1' ? db.all('select * from presets where shared=1 order by uses desc, t desc limit 60') : db.all('select * from presets where user=? order by t desc', u.id)).map((q) => preset(q as Parameters<typeof preset>[0])); });
  app.post('/api/presets', async (r) => { const u = me(r), b = z.object({ id: key.optional(), name: lim(60), mode, cfg: z.record(z.string(), z.unknown()), shared: z.boolean().default(false) }).parse(r.body), n = clip(b.name, 40); if (!n) throw new Oops(400, 'name'); if (db.get<{ n: number }>('select count(*) n from presets where user=?', u.id)!.n >= 40 && !b.id) throw new Oops(400, 'limit'); const i = b.id && db.get('select 1 from presets where id=? and user=?', b.id, u.id) ? b.id : id(10); db.run('insert into presets values(?,?,?,?,?,?,?,0) on conflict(id) do update set name=excluded.name,mode=excluded.mode,cfg=excluded.cfg,shared=excluded.shared', i, u.id, n, b.mode, JSON.stringify(cleanSettings(b.cfg, MODES[b.mode].defaults, b.mode)), Date.now(), Number(b.shared)); return { id: i }; });
  app.post<P>('/api/presets/:id/use', async (r) => { me(r); db.run('update presets set uses=uses+1 where id=?', r.params.id!); return { ok: true }; });
  app.delete<P>('/api/presets/:id', async (r) => { const u = me(r); db.run('delete from presets where id=? and (user=? or ?)', r.params.id!, u.id, Number(u.role === 'admin')); return { ok: true }; });

  /* ---------- AI ---------- */
  const slow = (u: User, k: string, n: number, per: number): void => { if (!hub.lim.take(`${k}:${u.id}`, n, per)) throw new Oops(429, 'slow'); };
  app.post('/api/ai/ask', async (r) => { const u = me(r); slow(u, 'ask', 8, 0.1); const b = z.object({ q: lim(600), past: z.array(z.object({ q: lim(600), a: lim(2000) })).max(6).optional() }).parse(r.body), m = rooms.room(u.id)?.m; return ai.ask(b.q, u.lang, { ...(m && { mode: m.s.mode, cfg: m.cfg }), past: b.past }); });
  app.post('/api/ai/design', async (r) => { const u = me(r); slow(u, 'design', 5, 0.05); return ai.design(z.object({ x: z.string().min(3).max(800) }).parse(r.body).x, u.lang); });

  /* ---------- reports and suggestions ---------- */
  app.post('/api/reports', async (r) => {
    const u = me(r); slow(u, 'report', 6, 0.02); const b = z.object({ target: key.optional(), kind: z.enum(['abuse', 'cheat', 'danger', 'sexual', 'spam', 'underage', 'other']), ref: lim(80).optional(), x: lim(1500).default('') }).parse(r.body), rid = id(12); let proof = '', target = b.target ?? null;
    if (b.ref?.startsWith('msg:')) { const m = chats.one(Number(b.ref.slice(4))); chats.see(m.chat, u.id); target = m.by; proof = `${m.k}: ${m.x}${m.media ? ` [${m.media}]` : ''}`; } else if (b.ref?.startsWith('match') && target) proof = (rooms.room(u.id)?.said ?? []).filter((s) => s.by === target).slice(-15).map((s) => s.x).join('\n');
    if (target === u.id) throw new Oops(400, 'self'); const now = Date.now(); db.run('insert into reports(id,by,target,kind,ref,x,proof,t) values(?,?,?,?,?,?,?,?)', rid, u.id, target, b.kind, b.ref ?? null, clip(b.x, 1000), clip(proof, 3000), now);
    // Three different people on the same day pause someone's chat until a person looks into it.
    const t = target && users.find(target); if (t && !t.role && t.muted < now && db.get<{ n: number }>("select count(distinct by) n from reports where target=? and t>? and state='open'", t.id, now - DAY)!.n >= 3) { users.patch(t, { muted: now + 12 * 3_600_000 }); db.run('insert into modlog(user,by,what,why,t,until) values(?,?,?,?,?,?)', t.id, 'auto', 'mute', '3 reports', now, now + 12 * 3_600_000); sync(t.id, 'me'); }
    void ai.verdict(b.kind, `${proof}\n\nLO QUE DICE QUIEN DENUNCIA: ${b.x}`).then((v) => { if (v) db.run('update reports set ai=? where id=?', JSON.stringify(v), rid); }); return { ok: true };
  });
  app.get<P>('/api/feedback', async (r) => { const u = me(r); return db.all<{ id: string; k: string; title: string; x: string; t: number; state: string; reply: string | null; n: number; mine: number; own: number }>("select f.id,f.k,f.title,f.x,f.t,f.state,f.reply,(select count(*) from fvotes where feedback=f.id) n,exists(select 1 from fvotes where feedback=f.id and user=?1) mine,f.by is ?1 own from feedback f where f.state<>'hidden' and (?2='' or f.k=?2) order by case f.state when 'done' then 1 else 0 end, n desc, f.t desc limit 100", u.id, r.query.k ?? ''); });
  app.post('/api/feedback', async (r) => {
    const u = me(r); slow(u, 'fb', 5, 0.01); const b = z.object({ k: z.enum(['bug', 'idea']), title: z.string().min(4).max(120), x: z.string().min(1).max(LIMITS.bug), info: z.record(z.string(), z.unknown()).optional() }).parse(r.body), fid = id(10), others = db.all<{ id: string; title: string }>("select id,title from feedback where k=? and state not in ('done','hidden') order by t desc limit 40", b.k);
    db.run('insert into feedback(id,by,k,title,x,info,t) values(?,?,?,?,?,?,?)', fid, u.id, b.k, clip(b.title, 100), clip(b.x, LIMITS.bug), JSON.stringify(b.info ?? {}).slice(0, 6000), Date.now()); db.run('insert into fvotes values(?,?)', fid, u.id);
    void ai.triage(b.k, b.title, b.x, JSON.stringify(b.info ?? {}), others).then((t: Triage | null) => { if (t) db.run('update feedback set ai=? where id=?', JSON.stringify(t), fid); }); return { id: fid };
  });
  app.post<P>('/api/feedback/:id/vote', async (r) => { const u = me(r), f = r.params.id!; need(db.get('select 1 from feedback where id=?', f), 'feedback'); if (!db.run('delete from fvotes where feedback=? and user=?', f, u.id)) db.run('insert into fvotes values(?,?)', f, u.id); return { n: db.get<{ n: number }>('select count(*) n from fvotes where feedback=?', f)!.n }; });

  /* ---------- weather over the 3D map ---------- */
  const sky = new Map<string, { t: number; v: object }>();
  app.get<P>('/api/weather', async (r) => {
    me(r); const la = Math.round(Number(r.query.lat) * 10) / 10, lo = Math.round(Number(r.query.lng) * 10) / 10, k = `${la},${lo}`; if (!(Math.abs(la) <= 90) || !(Math.abs(lo) <= 180)) throw new Oops(400, 'place'); const hit = sky.get(k); if (hit && Date.now() - hit.t < 900_000) return hit.v;
    try { const w = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,is_day`, { signal: AbortSignal.timeout(6000) }), c = ((await w.json()) as { current?: Record<string, number> }).current; if (!c) throw new Error('empty'); const v = { temp: c.temperature_2m, code: c.weather_code, wind: c.wind_speed_10m, dir: c.wind_direction_10m, day: c.is_day === 1 }; if (sky.size > 500) sky.clear(); sky.set(k, { t: Date.now(), v }); return v; } catch { throw new Oops(503, 'weather'); }
  });

  /* ---------- team tools ---------- */
  const usage = (days: number): { k: string; x: string; n: number }[] => db.all('select k,x,sum(n) n from usage where day>=? group by k,x order by k,n desc', new Date(Date.now() - days * DAY).toISOString().slice(0, 10));
  app.get('/api/admin', async (r) => { staff(r); const now = Date.now(), n = (q: string, ...a: number[]): number => db.get<{ n: number }>(q, ...a)!.n; return { users: n('select count(*) n from users'), fresh: n('select count(*) n from users where created>?', now - 7 * DAY), active: n('select count(*) n from users where seen>?', now - 7 * DAY), matches: n('select count(*) n from history where humans>1'), week: n('select count(*) n from history where t>?', now - 7 * DAY), online: hub.conns.size, rooms: rooms.byId.size, media: n('select coalesce(sum(size),0) n from media'), ai: ai.state, usage: usage(30), review: db.kv('review') ?? null, reviewAt: db.get<{ t: number }>("select t from kv where k='review'")?.t ?? null }; });
  app.get('/api/admin/reports', async (r) => { staff(r); return db.all<{ by: string; target: string | null; ai: string | null }>("select * from reports order by state='open' desc, json_extract(ai,'$.risk')='high' desc, t desc limit 100").map((q) => ({ ...q, by: users.person(q.by), target: q.target && users.person(q.target), ai: q.ai && JSON.parse(q.ai) })); });
  app.post<P>('/api/admin/reports/:id', async (r) => {
    const a = staff(r), b = z.object({ act: z.enum(['none', 'warn', 'mute', 'ban', 'wipe']), hours: z.number().min(1).max(87_600).default(24), note: lim(400).default('') }).parse(r.body), q = need(db.get<{ target: string | null; ref: string | null }>('select target,ref from reports where id=?', r.params.id!), 'report'), t = q.target ? users.find(q.target) : null, now = Date.now(), until = now + b.hours * 3_600_000;
    if (t && t.role === 'admin' && b.act !== 'none') throw new Oops(403, 'perm'); if (t && b.act === 'mute') users.patch(t, { muted: until }); if (t && b.act === 'none' && t.muted > now) users.patch(t, { muted: 0 }); if (t && b.act === 'ban') { users.patch(t, { banned: until }); rooms.quit(t.id); hub.drop(t.id, 4003, 'banned'); } if (b.act === 'wipe' && q.ref?.startsWith('msg:')) chats.wipe(a.id, Number(q.ref.slice(4)), true);
    db.run("update reports set state='closed', admin=?, note=? where id=?", a.id, `${b.act}: ${b.note}`, r.params.id!); if (t && b.act !== 'none') db.run('insert into modlog(user,by,what,why,t,until) values(?,?,?,?,?,?)', t.id, a.id, b.act, b.note, now, until); if (t) sync(t.id, 'me'); return { ok: true };
  });
  app.get('/api/admin/feedback', async (r) => { staff(r); return db.all<{ by: string | null; ai: string | null; info: string }>('select f.*, (select count(*) from fvotes where feedback=f.id) n from feedback f order by t desc limit 200').map((f) => ({ ...f, by: f.by && users.person(f.by), ai: f.ai && JSON.parse(f.ai) })); });
  app.post<P>('/api/admin/feedback/:id', async (r) => { staff(r); const b = z.object({ state: z.enum(['new', 'plan', 'doing', 'done', 'no', 'hidden']), reply: lim(600).optional() }).parse(r.body), f = need(db.get<{ by: string | null; k: string; state: string }>('select by,k,state from feedback where id=?', r.params.id!), 'feedback'); db.run('update feedback set state=?, reply=coalesce(?,reply) where id=?', b.state, b.reply ?? null, r.params.id!); const u = f.by ? users.find(f.by) : null; if (u && b.state === 'done' && f.state !== 'done' && f.k === 'bug') { u.life.bugs++; users.patch(u, {}); users.achieve(u); sync(u.id, 'me'); } return { ok: true }; });
  app.post('/api/admin/review', async (r) => { staff(r, true); return { x: await review(x) }; });
  app.post('/api/admin/notice', async (r) => { staff(r, true); const v = clip(z.object({ x: lim(400) }).parse(r.body).x, 300); if (v) db.put('notice', v); else db.run("delete from kv where k='notice'"); return { ok: true }; });
  app.post<P>('/api/admin/role/:id', async (r) => { const a = staff(r, true), t = users.get(r.params.id!), role = z.object({ role: z.enum(['admin', 'mod']).nullable() }).parse(r.body).role; if (t.id === a.id) throw new Oops(400, 'self'); users.patch(t, { role }); return { ok: true }; });
}

/** The weekly look at how the game is played: numbers plus what people say. */
export async function review(x: Ctx): Promise<string> {
  const since = new Date(Date.now() - 14 * DAY).toISOString().slice(0, 10), rows = x.db.all<{ k: string; x: string; n: number }>('select k,x,sum(n) n from usage where day>=? group by k,x order by k,n desc', since), by = new Map<string, string[]>();
  for (const r of rows) { const l = by.get(r.k) ?? []; l.push(`${r.x}=${r.n}`); by.set(r.k, l); }
  const stats = [...by].map(([k, v]) => `${k}: ${v.join(', ')}`).join('\n') || 'Sin partidas todavía.', notes = x.db.all<{ k: string; title: string; x: string; n: number }>("select k,title,x,(select count(*) from fvotes where feedback=f.id) n from feedback f where state in ('new','plan') order by n desc limit 40").map((f) => `[${f.k}, ${f.n} votos] ${f.title}: ${f.x.slice(0, 200)}`).join('\n') || 'Sin avisos.';
  const out = (await x.ai.review(stats, notes)) ?? `Informe sin IA (últimos 14 días)\n\n${stats}\n\n${notes}`; x.db.put('review', out); return out;
}
