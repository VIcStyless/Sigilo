import { argon2, randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fold, LIMITS } from '@sigilo/core';
import { z } from 'zod';
import type { Env } from './env.ts';
import type { Hub } from './hub.ts';
import { Post } from './post.ts';
import type { User, Users } from './users.ts';
import { clip, Limiter, Oops, origin, same, sign } from './util.ts';

export const bearer = (r: FastifyRequest): string => /^Bearer (\S+)$/.exec(r.headers.authorization ?? '')?.[1] ?? '';
const text = z.string().max(400), person = { name: text, birth: z.number().int().min(1900).max(2100), lang: z.enum(['es', 'en']).default('es') };
const RESET = 15 * 60_000;

/* ---------- passwords ---------- */
const bare = (b: Buffer): string => b.toString('base64').replace(/=+$/, '');
/** Argon2id as strong as OWASP asks for: 19 MB and two passes, some 20 ms on the small server. */
const hash = (pass: string, salt = randomBytes(16), cost = 'm=19456,t=2,p=1'): Promise<string> => new Promise((ok, no) => {
  const [memory = 0, passes = 0, parallelism = 0] = cost.match(/\d+/g)!.map(Number);
  argon2('argon2id', { message: pass.normalize('NFKC'), nonce: salt, parallelism, tagLength: 32, memory, passes }, (e, k) => (e ? no(e) : ok(`$argon2id$v=19$${cost}$${bare(salt)}$${bare(k)}`)));
});
const matches = async (pass: string, kept: string): Promise<boolean> => { const [, , , cost, salt] = kept.split('$'); return same(await hash(pass, Buffer.from(salt!, 'base64'), cost), kept); };
/** What gets compared when there is no such account, so the answer takes the same time. */
const nobody = hash(randomBytes(16).toString('hex'));
const COMMON = new Set('password passw0rd contrasena micontrasena qwerty qwertyuiop asdfghjk asdfghjkl iloveyou teamo tequiero futbol realmadrid barcelona sigilo pokemon minecraft fortnite princesa'.split(' '));
/** The few that anybody would try first: runs, repeats, famous ones with a number behind, and the person's own name or address. */
export function easy(pass: string, ...own: string[]): boolean {
  const x = fold(pass), word = x.replace(/[\d\W_]+$/, ''); return new Set(x).size < 3 || ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz'].some((s) => s.includes(x)) || COMMON.has(word) || own.some((o) => { const w = fold(o).trim(); return w.length > 2 && (x === w || word === w); });
}
const good = (pass: string, ...own: string[]): string => { if (pass.length < LIMITS.pass || pass.length > 200) throw new Oops(400, 'pass'); if (easy(pass, ...own)) throw new Oops(400, 'weak'); return pass; };
const address = (x: string): string => { const r = z.email().max(254).safeParse(clip(x, 300).toLowerCase()); if (!r.success) throw new Oops(400, 'mail'); return r.data; };
const user = (a: string): string => a.split('@')[0]!;
const hint = (a: string): string => `${user(a).length > 1 ? a[0] : ''}•••${a.slice(a.lastIndexOf('@'))}`;

/** Two ways in: as a guest, whose account comes back with a recovery key, or with an email and a password. */
export class Auth {
  private env: Env; private users: Users; private hub: Hub; private key: string; private lim = new Limiter(); readonly post: Post;
  constructor(env: Env, users: Users, hub: Hub, key: string) { this.env = env; this.users = users; this.hub = hub; this.key = key; this.post = new Post(env); }
  /** The address is never stored: this is how its account is found again. */
  private tag(a: string): string { return sign(this.key, `mail:${a}`); }
  private tries(key: string, max: number, perSec: number): void { if (!this.lim.take(key, max, perSec)) throw new Oops(429, 'tries'); }

  user(r: FastifyRequest): User { const t = bearer(r), u = t ? this.users.session(t) : null; if (!u) throw new Oops(401, 'auth'); this.lim.must(`u:${u.id}`, 120, 12); return u; }

  routes(app: FastifyInstance): void {
    const ipOf = origin(this.env.ipHeader), enter = (u: User, r: FastifyRequest): object => { if (u.banned > Date.now()) throw new Oops(403, 'banned'); return { tok: this.users.login(u.id, clip(r.headers['user-agent'], 160)), me: this.users.me(u) }; };
    const old = (year: number): void => { if (new Date().getFullYear() - year < LIMITS.minAge) throw new Oops(403, 'age'); };
    // A whole class behind one wifi must be able to sign up at once.
    app.post('/api/auth/guest', async (r) => { this.lim.must(`new:${ipOf(r)}`, 60, 1 / 20); const b = z.object(person).parse(r.body); old(b.birth); const { user: u, code } = this.users.create(b); return { ...enter(u, r), code }; });
    app.post('/api/auth/join', async (r) => {
      this.lim.must(`new:${ipOf(r)}`, 60, 1 / 20); const b = z.object({ ...person, mail: text, pass: text }).parse(r.body), a = address(b.mail); old(b.birth); const pass = await hash(good(b.pass, user(a), a, b.name)), mail = this.tag(a);
      if (this.users.byMail(mail)) throw new Oops(409, 'taken'); const { user: u, code } = this.users.create({ name: b.name, birth: b.birth, lang: b.lang, mail, hint: hint(a), pass }); return { ...enter(u, r), code };
    });
    app.post('/api/auth/login', async (r) => {
      const ip = ipOf(r); this.tries(`in:${ip}`, 60, 1 / 20); const b = z.object({ mail: text, pass: text }).parse(r.body), mail = this.tag(address(b.mail));
      // Whoever guesses from one place runs out long before the owner, who is somewhere else, notices anything.
      this.tries(`pw:${mail}:${ip}`, 10, 1 / 60); this.tries(`pw:${mail}`, 60, 1 / 60);
      const u = this.users.byMail(mail), ok = await matches(b.pass, (u && this.users.pass(u.id)) ?? (await nobody)); if (!u || !ok) throw new Oops(403, 'login'); return enter(u, r);
    });
    app.post('/api/auth/recover', async (r) => { this.tries(`rec:${ipOf(r)}`, 30, 1 / 20); const u = this.users.byCode(z.object({ code: z.string().max(40) }).parse(r.body).code); if (!u) throw new Oops(404, 'code'); return enter(u, r); });
    app.post('/api/auth/code', async (r) => ({ code: this.users.newCode(this.user(r).id) }));
    app.post<{ Querystring: { all?: string } }>('/api/auth/logout', async (r) => { const u = this.user(r); if (r.query.all === '1') { this.users.logoutAll(u.id); this.hub.sift(u.id, bearer(r)); } else this.users.logout(bearer(r)); return { ok: true }; });

    /* Gives a guest an email and a password, or changes them. Whoever is inside can already make a new key or
       delete the account, so asking for the old password would only lock out those who forgot it. */
    app.put('/api/auth/mail', async (r) => {
      const u = this.user(r), had = this.users.pass(u.id), b = z.object({ mail: text.optional(), pass: text.optional() }).parse(r.body); if (!had && (!b.mail || !b.pass)) throw new Oops(400, 'bad'); this.tries(`set:${u.id}`, 10, 1 / 60);
      const a = b.mail ? address(b.mail) : null, pass = b.pass ? await hash(good(b.pass, u.name, ...(a ? [user(a), a] : []))) : null, mail = a && this.tag(a), owner = mail && this.users.byMail(mail); if (owner && owner.id !== u.id) throw new Oops(409, 'taken');
      if (a && mail) this.users.patch(u, { mail, hint: hint(a) }); if (pass) this.users.setPass(u.id, pass);
      if (had && pass) { this.users.logoutAll(u.id, bearer(r)); this.hub.sift(u.id); } return this.users.me(u);
    });

    /* A forgotten password. The answer is the same whether the account exists or not, so it tells nobody who plays. */
    app.post('/api/auth/forgot', async (r) => {
      if (!this.post.on) throw new Oops(503, 'post'); this.tries(`ask:${ipOf(r)}`, 30, 1 / 30); const a = address(z.object({ mail: text }).parse(r.body).mail), mail = this.tag(a), u = this.users.byMail(mail);
      // Few codes for each account, because each one can be guessed five times, and fewer than 500 emails a day, which is where Gmail closes the tap.
      if (u && this.lim.take(`to:${mail}`, 5, 1 / 3600) && this.lim.take('post', 60, 1 / 240)) {
        const n = String(randomInt(1e6)).padStart(6, '0'), es = u.lang === 'es'; this.users.reset(u.id, sign(this.key, `${u.id}:${n}`));
        void this.post.send(a, es ? `${n} es tu código de Sigilo` : `${n} is your Sigilo code`, es ? `Tu código es ${n}\n\nEscríbelo en Sigilo para poner una contraseña nueva. Vale durante 15 minutos.\n\nSi no lo has pedido tú, no hagas nada: sin él nadie puede cambiarla.\n\n${this.env.url}\n` : `Your code is ${n}\n\nType it in Sigilo to set a new password. It is valid for 15 minutes.\n\nIf you did not ask for it, do nothing: without it nobody can change your password.\n\n${this.env.url}\n`).catch((e: Error) => console.error('post', e.message));
      } return { ok: true };
    });
    app.post('/api/auth/reset', async (r) => {
      this.tries(`otp:${ipOf(r)}`, 30, 1 / 20); const b = z.object({ mail: text, code: z.string().regex(/^\d{6}$/), pass: text }).parse(r.body), a = address(b.mail), u = this.users.byMail(this.tag(a)), pass = good(b.pass, user(a), a, u?.name ?? '');
      if (!u || !this.users.redeem(u.id, sign(this.key, `${u.id}:${b.code}`), RESET)) throw new Oops(400, 'otp');
      // Whoever owns the address owns the account: every other way in stops working.
      this.users.setPass(u.id, await hash(pass)); this.users.dropCode(u.id); this.users.logoutAll(u.id); this.hub.sift(u.id); return enter(u, r);
    });
  }
}
