import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { MODES } from '@sigilo/core';
import { ZodError } from 'zod';
import { Ai } from './ai.ts';
import { Auth } from './auth.ts';
import { Awake } from './awake.ts';
import { Chats } from './chat.ts';
import { Db } from './db.ts';
import type { Env } from './env.ts';
import { Hub } from './hub.ts';
import { Media } from './media.ts';
import { review, routes, type Ctx } from './meta.ts';
import { Rooms } from './rooms.ts';
import { Users } from './users.ts';
import { clip, Oops, origin, token } from './util.ts';

export interface App extends Ctx { web: FastifyInstance; awake: Awake; stop(): Promise<void>; daily(): Promise<void> }
const DAY = 86_400_000;
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self' ws: wss: https: blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

export async function build(env: Env, o: { memory?: boolean; quiet?: boolean } = {}): Promise<App> {
  const web = Fastify({ logger: o.quiet ? false : { level: 'warn' }, bodyLimit: 512 * 1024, forceCloseConnections: true });
  const db = new Db(o.memory ? null : env.data); let key = db.kv('secret'); if (!key) { key = token(); db.put('secret', key); }
  const users = new Users(db), hub = new Hub(users), rooms = new Rooms(db, users, hub, key), chats = new Chats(db, users, hub), media = new Media(db, env.data, env.mediaMax), ai = new Ai(env, db), auth = new Auth(env, users), ipOf = origin(env.ipHeader);
  const ctx: Ctx = { env, db, users, hub, rooms, chats, media, ai, auth };

  web.addHook('onRequest', async (r, res) => {
    // Sessions travel in a header, never in cookies, so any origin may ask.
    void res.headers({ 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' });
    if (r.method === 'OPTIONS') return res.code(204).headers({ 'access-control-allow-headers': 'authorization, content-type, x-track, x-heard', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-max-age': '86400' }).send();
  });
  web.setErrorHandler((e, r, res) => {
    if (e instanceof Oops) return res.code(e.status).send({ e: e.tag });
    if (e instanceof ZodError) return res.code(400).send({ e: 'bad', at: e.issues[0]?.path.join('.') });
    const s = (e as { statusCode?: number }).statusCode ?? 500; if (s >= 500) { r.log.error(e); console.error(r.method, r.url.split('?')[0], e); } return res.code(s).send({ e: s === 413 ? 'big' : s < 500 ? 'bad' : 'server' });
  });
  auth.routes(web); media.routes(web); routes(web, ctx);
  const awake = new Awake(web, () => env.url, () => [...rooms.byId.values()].some((r) => r.m.live), env.sleeps);
  web.get('/.well-known/assetlinks.json', async (_, res) => res.header('cache-control', 'public, max-age=3600').send([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: env.scheme, sha256_cert_fingerprints: env.certs } }]));

  /* the game itself, for browsers, and invitation links with a proper preview */
  const index = join(env.web, 'index.html');
  if (existsSync(index)) {
    await web.register(fastifyStatic, { root: env.web, wildcard: false, index: false, preCompressed: true, setHeaders: (res, path) => { void res.header('cache-control', /\/(assets|models)\//.test(path) ? 'public, max-age=31536000, immutable' : /\/sw\.js$/.test(path) ? 'no-cache' : 'public, max-age=300'); } });
    const html = readFileSync(index, 'utf8'), esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const page = (title?: string, about?: string): string => (title ? html.replace(/<title>.*?<\/title>/, `<title>${esc(title)}</title>`).replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`).replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(about ?? '')}`) : html);
    web.setNotFoundHandler((r, res) => {
      const path = r.url.split('?')[0]!; if (r.method !== 'GET' || path.startsWith('/api/') || /\.\w{2,12}$/.test(path)) return res.code(404).send({ e: 'missing' });
      const j = /^\/j\/(\w{5})$/.exec(path), c = /^\/c\/(\w{8})$/.exec(path);
      // The preview says whether a code exists, so nobody may try them one after another.
      const may = !!(j || c) && hub.lim.take(`peek:${ipOf(r)}`, 30, 0.2), room = may && j && rooms.code(j[1]!), comm = may && c && db.get<{ name: string; about: string }>('select name,about from comms where code=?', c[1]!.toUpperCase());
      const body = room ? page(`Partida de ${MODES[room.m.s.mode].name.es} en Sigilo`, `${room.m.p(room.m.s.host)?.name ?? ''} te espera. Código ${room.m.s.code}.`) : comm ? page(`${comm.name} en Sigilo`, comm.about || 'Te invitan a una comunidad.') : page();
      return res.headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-security-policy': CSP, 'permissions-policy': 'geolocation=(self), camera=(self), microphone=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), screen-wake-lock=(self), fullscreen=(self)' }).send(body);
    });
  }

  hub.attach(web.server, ipOf, {
    open(c) { const r = rooms.room(c.user); c.send({ k: 'hi', me: c.user, now: Date.now(), match: r?.m.s.code ?? null, v: 1 }); if (r) rooms.enter(c, r); },
    close(c) { const r = c.room && rooms.byId.get(c.room); if (r && ![...rooms.inside(r)].some((q) => q.user === c.user)) { r.cams.delete(c.user); r.m.connection(c.user, false, Date.now()); rooms.soon(r); } },
    binary(c, b) { if (b[0] === 1) rooms.frame(c.user, b.subarray(1)); },
    message(c, m) {
      try {
        if (m.k !== 'clock' && m.k !== 'hello' && users.get(c.user).birth == null) throw new Oops(403, 'birth');
        switch (m.k) {
          case 'clock': c.send({ k: 'clock', c: m.c, s: Date.now() }); break;
          case 'join': if (!hub.lim.take(`join:${c.user}`, 12, 0.2)) throw new Oops(429, 'slow'); rooms.enter(c, rooms.join(c.user, clip(m.code, 8).toUpperCase())); break;
          case 'part': if (m.quit) rooms.quit(c.user); else { c.room = null; c.sent.clear(); } break;
          case 'full': { const r = rooms.room(c.user); if (r) rooms.enter(c, r); break; }
          case 'fix': rooms.fixes(c.user, m.f); break;
          case 'act': c.send({ k: 'res', cid: m.cid, r: rooms.act(c.user, m.a, m.cid) }); break;
          case 'say': { if (users.get(c.user).muted > Date.now()) throw new Oops(403, 'muted'); if (!hub.lim.take(`say:${c.user}`, 6, 0.8)) throw new Oops(429, 'slow'); const e = rooms.say(c.user, m); if (e) throw new Oops(400, e); break; }
          case 'emote': rooms.emote(c.user, m.x); break;
          case 'cam': rooms.cam(c.user, m.on, m.face); break;
          case 'watch': c.watching = new Set(m.who); break;
          case 'typing': chats.typing(c.user, m.chat); break;
          case 'read': chats.seen(c.user, m.chat, m.id, true); break;
          case 'got': chats.seen(c.user, m.chat, m.id, false); break;
          case 'hello': break;
        }
      } catch (e) { if (e instanceof Oops) c.send({ k: 'err', e: e.tag }); else { console.error('ws', m.k, e); c.send({ k: 'err', e: 'server' }); } }
    },
  });

  const daily = async (): Promise<void> => {
    const now = Date.now(); db.run('update history set replay=null where replay is not null and t<?', now - 7 * DAY); db.run('delete from history where t<?', now - 365 * DAY); db.run("delete from kv where k like 'ai:%' and t<?", now - 30 * DAY); db.run("delete from kv where (k like 'share:%' or k like 'story:%' or k like 'pov:%') and t<?", now - 30 * DAY); db.run("delete from reports where state='closed' and t<?", now - 180 * DAY);
    db.run('delete from sessions where seen<?', now - 400 * DAY); await media.sweep(now); if (ai.on && new Date(now).getDay() === 1 && now - Number(db.get<{ t: number }>("select t from kv where k='review'")?.t ?? 0) > 5 * DAY) await review(ctx); db.raw.exec('pragma optimize');
  };
  rooms.restore(); rooms.run();
  const timer = setInterval(() => { const d = new Date().toISOString().slice(0, 10); if (db.kv('daily') !== d) { db.put('daily', d); void daily().catch((e) => console.error('daily', e)); } }, 60_000); timer.unref();
  for (const t of env.admins) { const u = users.byTag(t); if (u && u.role !== 'admin') users.patch(u, { role: 'admin' }); }
  return { ...ctx, web, awake, daily, async stop() { clearInterval(timer); awake.stop(); rooms.stop(); hub.stop(); await web.close(); db.close(); } };
}
