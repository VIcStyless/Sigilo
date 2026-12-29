import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { LIMITS, type Lang } from '@sigilo/core';
import { z } from 'zod';
import type { Env } from './env.ts';
import type { User, Users } from './users.ts';
import { clip, Limiter, Oops, sha, token } from './util.ts';

export const bearer = (r: FastifyRequest): string => /^Bearer (\S+)$/.exec(r.headers.authorization ?? '')?.[1] ?? '';
export const ipOf = (r: FastifyRequest): string => String(r.headers['fly-client-ip'] ?? r.ip);
interface Trip { chal: string; to: 'app' | 'web'; link: string | null; ver: string; nonce: string; t: number }
interface Pass { user: string; chal: string; fresh: boolean; t: number }
const birthYear = z.number().int().min(1900).max(2100);
export const oldEnough = (year: number): boolean => new Date().getFullYear() - year >= LIMITS.minAge;

/** Guest accounts with a recovery code, and Google through the system browser. */
export class Auth {
  private env: Env; private users: Users; private lim = new Limiter(); private trips = new Map<string, Trip>(); private passes = new Map<string, Pass>(); private tickets = new Map<string, { user: string; t: number }>();
  /** replaced in tests */
  google = { page: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' };
  constructor(env: Env, users: Users) { this.env = env; this.users = users; }
  get on(): boolean { return !!this.env.googleId && !!this.env.googleSecret; }
  private tidy(): void { const old = Date.now() - 600_000; for (const m of [this.trips, this.passes, this.tickets]) for (const [k, v] of m) if (v.t < old) m.delete(k); }

  user(r: FastifyRequest): User { const t = bearer(r), u = t ? this.users.session(t) : null; if (!u) throw new Oops(401, 'auth'); this.lim.must(`u:${u.id}`, 120, 12);
    // Google does not say how old people are: until they do, an account can only finish its profile or be deleted.
    if (u.birth == null && !/^\/api\/(me|sync|auth)\b/.test(r.url)) throw new Oops(403, 'birth'); return u; }

  routes(app: FastifyInstance): void {
    const ua = (r: FastifyRequest): string => clip(r.headers['user-agent'], 160);
    app.post('/api/auth/guest', async (r) => {
      // A whole class behind one wifi must be able to sign up at once.
      this.lim.must(`guest:${ipOf(r)}`, 60, 1 / 20); const b = z.object({ name: z.string(), birth: birthYear, lang: z.enum(['es', 'en']).default('es') }).parse(r.body); if (!oldEnough(b.birth)) throw new Oops(403, 'age');
      const { user, code } = this.users.create({ name: b.name, birth: b.birth, lang: b.lang }); return { tok: this.users.login(user.id, ua(r)), code, me: this.users.me(user) };
    });
    app.post('/api/auth/recover', async (r) => {
      this.lim.must(`rec:${ipOf(r)}`, 8, 1 / 60); const u = this.users.byCode(z.object({ code: z.string().max(40) }).parse(r.body).code); if (!u) throw new Oops(404, 'code'); if (u.banned > Date.now()) throw new Oops(403, 'banned');
      return { tok: this.users.login(u.id, ua(r)), me: this.users.me(u) };
    });
    app.post('/api/auth/code', async (r) => ({ code: this.users.newCode(this.user(r).id) }));
    app.post<{ Querystring: { all?: string } }>('/api/auth/logout', async (r) => { this.user(r); this.users.logout(bearer(r), r.query.all === '1'); return { ok: true }; });

    /* The app opens this page in the system browser: Google does not allow signing in inside a web view. */
    app.post('/api/auth/link', async (r) => { const u = this.user(r); this.tidy(); const t = token(); this.tickets.set(t, { user: u.id, t: Date.now() }); return { ticket: t }; });
    app.get<{ Querystring: { chal?: string; to?: string; link?: string } }>('/api/auth/google', async (r, res) => {
      if (!this.on) throw new Oops(503, 'google'); this.lim.must(`g:${ipOf(r)}`, 20, 1 / 20); this.tidy(); const { chal = '', to, link } = r.query; if (!/^[\w-]{43}$/.test(chal)) throw new Oops(400, 'chal');
      const tk = link ? this.tickets.get(link) : null; if (link && !tk) throw new Oops(400, 'link'); if (link) this.tickets.delete(link);
      const state = token(), ver = randomBytes(40).toString('base64url'), nonce = token(); this.trips.set(state, { chal, to: to === 'web' ? 'web' : 'app', link: tk?.user ?? null, ver, nonce, t: Date.now() });
      return res.redirect(`${this.google.page}?${new URLSearchParams({ client_id: this.env.googleId, redirect_uri: `${this.env.url}/api/auth/google/callback`, response_type: 'code', scope: 'openid profile', state, nonce, code_challenge: sha(ver), code_challenge_method: 'S256', prompt: 'select_account' })}`);
    });
    app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/api/auth/google/callback', async (r, res) => {
      const trip = this.trips.get(r.query.state ?? ''); this.trips.delete(r.query.state ?? ''); if (!trip) throw new Oops(400, 'expired');
      const back = (q: string): string => (trip.to === 'web' ? `${this.env.url}/?${q}` : `${this.env.scheme}://auth?${q}`); if (!r.query.code) return res.redirect(back('err=cancel'));
      try {
        const x = await fetch(this.google.token, { method: 'POST', signal: AbortSignal.timeout(15_000), body: new URLSearchParams({ code: r.query.code, client_id: this.env.googleId, client_secret: this.env.googleSecret, redirect_uri: `${this.env.url}/api/auth/google/callback`, grant_type: 'authorization_code', code_verifier: trip.ver }) });
        if (!x.ok) throw new Error(`token ${x.status}`); const jwt = ((await x.json()) as { id_token?: string }).id_token ?? '';
        // It comes straight from Google over TLS, so the claims are checked but the signature is not needed.
        const c = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString()) as { iss: string; aud: string; sub: string; exp: number; nonce: string; name?: string; given_name?: string };
        if (!/^(https:\/\/)?accounts\.google\.com$/.test(c.iss) || c.aud !== this.env.googleId || c.nonce !== trip.nonce || c.exp * 1000 < Date.now() || !c.sub) throw new Error('claims');
        const sub = sha(`google:${c.sub}`); let u = this.users.byGoogle(sub), fresh = false;
        if (trip.link) { if (u && u.id !== trip.link) return res.redirect(back('err=taken')); u = this.users.get(trip.link); this.users.patch(u, { google: sub }); }
        else if (!u) { const raw = clip(c.given_name ?? c.name, 24).replace(/[^\p{L}\p{N} ._-]/gu, ''), lang: Lang = /^en/i.test(r.headers['accept-language'] ?? '') ? 'en' : 'es'; u = this.users.create({ name: raw.length >= 3 ? raw : lang === 'es' ? 'Jugador' : 'Player', birth: null, lang, google: sub }).user; fresh = true; }
        if (u.banned > Date.now()) return res.redirect(back('err=banned'));
        const h = token(); this.passes.set(h, { user: u.id, chal: trip.chal, fresh, t: Date.now() }); return res.redirect(back(`h=${h}`));
      } catch (e) { r.log.error(e); return res.redirect(back('err=google')); }
    });
    /** Only the app that started the trip knows the verifier, so a stolen link is useless. */
    app.post('/api/auth/handoff', async (r) => {
      this.lim.must(`h:${ipOf(r)}`, 20, 1 / 10); const b = z.object({ h: z.string().max(100), v: z.string().min(20).max(200) }).parse(r.body), p = this.passes.get(b.h); this.passes.delete(b.h);
      if (!p || Date.now() - p.t > 120_000 || sha(b.v) !== p.chal) throw new Oops(400, 'expired'); const u = this.users.get(p.user); return { tok: this.users.login(u.id, ua(r)), me: this.users.me(u), fresh: p.fresh };
    });
  }
}
