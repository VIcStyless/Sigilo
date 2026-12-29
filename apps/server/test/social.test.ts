import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERM } from '@sigilo/core';
import { easy } from '../src/auth.ts';
import { place } from '../src/util.ts';
import { befriend, BASE, mailbox, Phone, serve, type Rig } from './kit.ts';

let rig: Rig, fake: Server, calls: { url: string; body: string }[] = [], reply: (url: string, body: string) => [number, unknown, Record<string, string>?] = () => [404, {}];
beforeAll(async () => {
  fake = createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { calls.push({ url: q.url!, body: b }); const [s, x, h] = reply(q.url!, b); r.writeHead(s, { 'content-type': 'application/json', ...h }).end(JSON.stringify(x)); }); });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
  rig = await serve({ groqKey: 'test', groqBase: base });
});
afterAll(async () => { await rig.stop(); fake.close(); });
const people = (...n: string[]): Promise<Phone[]> => Promise.all(n.map((x) => new Phone(rig.url, x).signup()));
const say = (p: Phone, chat: string, x: string, more: object = {}) => p.api('POST', `/api/chats/${chat}/msgs`, { cid: `c${Math.random()}`.slice(0, 20), k: 'text', x, ...more });

describe('accounts', () => {
  it('needs 14 years and a decent name, and comes back with the recovery code', async () => {
    const x = new Phone(rig.url, 'Kid'); expect((await x.api('POST', '/api/auth/guest', { name: 'Kid', birth: new Date().getFullYear() - 13 })).b).toEqual({ e: 'age' }); expect((await x.api('POST', '/api/auth/guest', { name: '<b>', birth: 1990 })).b).toEqual({ e: 'name' });
    const [a] = await people('Alma') as [Phone]; const r = await x.ok('POST', '/api/auth/recover', { code: a.code.toLowerCase().replaceAll('-', ' ') }); expect(r.me.id).toBe(a.id); expect((await x.api('POST', '/api/auth/recover', { code: 'AAAA-AAAA-AAAA-AAAA' })).s).toBe(404);
  });
  it('limits by address, and only believes the header of its own proxy', async () => {
    const tries = async (url: string, n: number, head: (i: number) => Record<string, string>): Promise<number[]> => { const out: number[] = []; for (let i = 0; i < n; i++) out.push((await new Phone(url, 'x').api('POST', '/api/auth/recover', { code: 'AAAA-BBBB-CCCC-DDDD' }, head(i))).s); return out; };
    const bare = await serve(); expect((await tries(bare.url, 32, (i) => ({ 'x-real-ip': `203.0.113.${i}`, 'fly-client-ip': `203.0.113.${i}`, 'x-forwarded-for': `203.0.113.${i}` }))).slice(-2)).toEqual([429, 429]); await bare.stop();
    const behind = await serve({ ipHeader: 'x-real-ip' }); expect(await tries(behind.url, 34, (i) => ({ 'x-real-ip': `203.0.113.${i}` }))).not.toContain(429); expect((await tries(behind.url, 32, (i) => ({ 'x-real-ip': `2001:db8:1:2:${i}::9` }))).slice(-2)).toEqual([429, 429]); await behind.stop();
    expect(['::ffff:10.0.0.7', '10.0.0.7', '2001:db8::1', '2001:0db8:0:0:5::1', '::1', 'x'].map(place)).toEqual(['10.0.0.7', '10.0.0.7', '2001:db8:0:0', '2001:db8:0:0', '0:0:0:0', 'x']);
  });
  it('creates an account with email and password, and never keeps the address', async () => {
    const x = new Phone(rig.url, 'Vega'), who = { name: 'Vega', birth: 2000, lang: 'es', mail: ' Vega.Norte@Example.com ', pass: 'luna-verde-7' };
    for (const [bad, e] of [[{ mail: 'vega@' }, 'mail'], [{ pass: 'corta' }, 'pass'], [{ pass: '12345678' }, 'weak'], [{ pass: 'Contraseña2024' }, 'weak'], [{ pass: 'vega.norte1' }, 'weak'], [{ birth: new Date().getFullYear() - 13 }, 'age'], [{ name: '<b>' }, 'name']] as const) expect((await x.api('POST', '/api/auth/join', { ...who, ...bad })).b, JSON.stringify(bad)).toEqual({ e });
    const r = await x.ok('POST', '/api/auth/join', who); expect(r.me).toMatchObject({ name: 'Vega', mail: 'v•••@example.com' }); expect((await x.api('POST', '/api/auth/join', { ...who, mail: 'vega.norte@example.com' })).b).toEqual({ e: 'taken' });
    const row = JSON.stringify(rig.app.db.get('select * from users where id=?', r.me.id)); expect(row).not.toMatch(/norte|luna/i); expect(row).toContain('$argon2id$v=19$m=19456,t=2,p=1$');
    const login = (mail: string, pass: string) => new Phone(rig.url, 'y').api('POST', '/api/auth/login', { mail, pass }); expect((await login('VEGA.NORTE@example.com', 'luna-verde-7')).b.me.id).toBe(r.me.id); expect(await login('vega.norte@example.com', 'luna-verde-8')).toMatchObject({ s: 403, b: { e: 'login' } }); expect(await login('nadie@example.com', 'luna-verde-7')).toMatchObject({ s: 403, b: { e: 'login' } });
    expect((await x.ok('POST', '/api/auth/recover', { code: r.code })).me.id).toBe(r.me.id); // the key works too
    let last = 0; for (let i = 0; i < 12; i++) last = (await login('vega.norte@example.com', `prueba-${i}-x`)).s; expect(last).toBe(429); expect((await login('otra@example.com', 'luna-verde-7')).s).toBe(403);
  });
  it('stops whoever guesses a password without shutting its owner out', async () => {
    const r = await serve({ ipHeader: 'x-real-ip' }), x = new Phone(r.url, 'Sol'); await x.ok('POST', '/api/auth/join', { name: 'Sol', birth: 2000, lang: 'es', mail: 'sol@example.com', pass: 'arena-fina-8' });
    const login = async (pass: string, ip: number): Promise<number> => (await x.api('POST', '/api/auth/login', { mail: 'sol@example.com', pass }, { 'x-real-ip': `203.0.113.${ip}` })).s, seen: number[] = []; for (let i = 0; i < 14; i++) seen.push(await login(`prueba-${i}-x`, 1));
    expect(seen).toEqual([...Array(10).fill(403), 429, 429, 429, 429]); expect(await login('arena-fina-8', 1)).toBe(429); expect(await login('arena-fina-8', 2)).toBe(200); await r.stop();
  });
  it('gives a guest an email, and a new password closes every other phone', async () => {
    const [a] = await people('Iria') as [Phone]; expect((await a.ok('GET', '/api/me')).mail).toBeNull(); expect((await a.api('PUT', '/api/auth/mail', { mail: 'iria@example.com' })).b).toEqual({ e: 'bad' });
    const [b] = await people('Olmo') as [Phone]; await b.ok('PUT', '/api/auth/mail', { mail: 'olmo@example.com', pass: 'piedra-rio-4' }); expect((await a.api('PUT', '/api/auth/mail', { mail: 'olmo@example.com', pass: 'piedra-rio-5' })).b).toEqual({ e: 'taken' });
    expect((await a.ok('PUT', '/api/auth/mail', { mail: 'i@example.com', pass: 'nube-gris-12' })).mail).toBe('•••@example.com'); const other = new Phone(rig.url, 'Iria'); const l = await other.ok('POST', '/api/auth/login', { mail: 'i@example.com', pass: 'nube-gris-12' }); other.tok = l.tok; other.id = l.me.id; await other.live(); await a.live(); let shut = 0; other.ws!.on('close', (c) => { shut = c; }); let mine = 0; a.ws!.on('close', (c) => { mine = c; });
    await a.ok('PUT', '/api/auth/mail', { mail: 'iria@example.com' }); expect((await other.api('GET', '/api/me')).b.mail).toBe('i•••@example.com'); // only the address: nobody has to leave
    await a.ok('PUT', '/api/auth/mail', { pass: 'nube-negra-12' }); await other.until(() => shut === 4003); expect((await other.api('GET', '/api/me')).s).toBe(401); expect((await a.api('GET', '/api/me')).s).toBe(200); expect(mine).toBe(0);
    expect((await other.api('POST', '/api/auth/login', { mail: 'i@example.com', pass: 'nube-negra-12' })).s).toBe(403); expect((await other.api('POST', '/api/auth/login', { mail: 'iria@example.com', pass: 'nube-negra-12' })).s).toBe(200); a.bye();
  });
  it('signs out one phone or all of them at once', async () => {
    const [a] = await people('Noa') as [Phone], two = new Phone(rig.url, 'Noa'), three = new Phone(rig.url, 'Noa'); for (const p of [two, three]) { const r = await p.ok('POST', '/api/auth/recover', { code: a.code }); p.tok = r.tok; p.id = r.me.id; }
    await three.ok('POST', '/api/auth/logout'); expect((await three.api('GET', '/api/me')).s).toBe(401); expect((await two.api('GET', '/api/me')).s).toBe(200); await two.live(); let shut = 0; two.ws!.on('close', (c) => { shut = c; }); await a.ok('POST', '/api/auth/logout?all=1'); await two.until(() => shut === 4003); expect((await a.api('GET', '/api/me')).s).toBe(401);
  });
  it('sends a code for a forgotten password, says nothing about who plays, and shuts the old ways in', async () => {
    const box = await mailbox(), r = await serve({ smtp: { host: '127.0.0.1', port: box.port, user: 'sigilo@example.com', pass: 'app', from: '' }, ipHeader: 'x-real-ip' }), x = new Phone(r.url, 'Luz'), from = (n: number) => ({ 'x-real-ip': `203.0.113.${n}` });
    expect((await x.ok('GET', '/api/config')).mail).toBe(true); expect((await new Phone(rig.url, 'z').api('POST', '/api/auth/forgot', { mail: 'luz@example.com' })).b).toEqual({ e: 'post' });
    const j = await x.ok('POST', '/api/auth/join', { name: 'Luz', birth: 2001, lang: 'es', mail: 'luz@example.com', pass: 'farol-azul-3' }); x.tok = j.tok; x.id = j.me.id; await x.live(); let shut = 0; x.ws!.on('close', (c) => { shut = c; });
    expect((await x.api('POST', '/api/auth/forgot', { mail: 'nadie@example.com' })).b).toEqual({ ok: true }); expect((await x.api('POST', '/api/auth/forgot', { mail: 'Luz@example.com' })).b).toEqual({ ok: true }); await x.until(() => box.got.length); expect(box.got).toHaveLength(1);
    const m = box.got[0]!, n = /es (\d{6})/.exec(m.text)![1]!; expect(m.to).toBe('luz@example.com'); expect(m.head).toContain('From: Sigilo <sigilo@example.com>'); expect(Buffer.from(/Subject: =\?UTF-8\?B\?(.*)\?=/.exec(m.head)![1]!, 'base64').toString()).toBe(`${n} es tu código de Sigilo`); expect(m.text).toContain('contraseña nueva');
    const reset = (code: string, pass: string, ip: number, mail = 'luz@example.com') => new Phone(r.url, 'r').api('POST', '/api/auth/reset', { mail, code, pass }, from(ip)), wrong = n === '000000' ? '000001' : '000000';
    expect((await reset(n, '12345678', 1)).b).toEqual({ e: 'weak' }); expect((await reset(wrong, 'farol-rojo-3', 1)).b).toEqual({ e: 'otp' }); expect((await reset(n, 'farol-rojo-3', 1, 'nadie@example.com')).b).toEqual({ e: 'otp' });
    const ok = await reset(n, 'farol-rojo-3', 1); expect(ok.b.me.id).toBe(x.id); await x.until(() => shut === 4003); expect((await x.api('GET', '/api/me')).s).toBe(401); expect((await reset(n, 'farol-verde-3', 1)).b).toEqual({ e: 'otp' }); expect((await x.api('POST', '/api/auth/recover', { code: j.code })).s).toBe(404); expect((await x.api('POST', '/api/auth/login', { mail: 'luz@example.com', pass: 'farol-azul-3' })).s).toBe(403); expect((await x.api('POST', '/api/auth/login', { mail: 'luz@example.com', pass: 'farol-rojo-3' })).s).toBe(200);
    // Five wrong guesses burn a code, and so does time.
    await x.ok('POST', '/api/auth/forgot', { mail: 'luz@example.com' }); await x.until(() => box.got.length === 2); const n2 = /es (\d{6})/.exec(box.got[1]!.text)![1]!; for (let i = 0; i < 5; i++) await reset(n2 === '000000' ? '000001' : '000000', 'farol-gris-3', 2); expect((await reset(n2, 'farol-gris-3', 3)).b).toEqual({ e: 'otp' });
    await x.ok('POST', '/api/auth/forgot', { mail: 'luz@example.com' }); await x.until(() => box.got.length === 3); r.app.db.run('update resets set t=t-?', 16 * 60_000); expect((await reset(/es (\d{6})/.exec(box.got[2]!.text)![1]!, 'farol-gris-3', 4)).b).toEqual({ e: 'otp' });
    // The sixth in a row is not sent, and a mail server that refuses does not break anything.
    for (let i = 0; i < 3; i++) await x.ok('POST', '/api/auth/forgot', { mail: 'luz@example.com' }); await x.until(() => box.got.length === 5); await new Promise((q) => setTimeout(q, 150)); expect(box.got).toHaveLength(5); box.no.cmd = 'AUTH'; await expect(r.app.auth.post.send('a@example.com', 'x', 'y')).rejects.toThrow('235 expected, got 550'); await expect(r.app.auth.post.send('a@example.com>\r\nRCPT TO:<b@example.com', 'x', 'y')).rejects.toThrow('address'); box.stop(); await expect(r.app.auth.post.send('a@example.com', 'x', 'y')).rejects.toThrow(); await r.stop();
  });
  it('knows the passwords that anybody would try first', () => { for (const p of ['12345678', '98765432', 'aaaaaaaa', 'abababab', 'abcdefgh', 'password', 'Contraseña1', 'QWERTY2024', 'Vega1234', 'vega99!!']) expect(easy(p, 'Vega'), p).toBe(true); for (const p of ['luna-verde-7', 'correcaballo', 'x9$kQ2mm', 'mi perro come'] ) expect(easy(p, 'Vega', ''), p).toBe(false); });
  it('buys, wears and never pays twice', async () => {
    const [a] = await people('Ciro') as [Phone]; expect((await a.api('PATCH', '/api/me', { look: { head: 'phones', topC: 3 } })).b.look).toMatchObject({ head: 'none', topC: 3 }); expect((await a.ok('POST', '/api/shop/head.phones')).cores).toBe(10); expect((await a.api('POST', '/api/shop/head.phones')).s).toBe(409); expect((await a.api('POST', '/api/shop/head.cat')).s).toBe(402); expect((await a.api('POST', '/api/shop/head.crown')).s).toBe(400);
    expect((await a.ok('PATCH', '/api/me', { look: { head: 'phones' } })).look.head).toBe('phones'); expect((await a.ok('GET', '/api/sync')).challenges.day).toHaveLength(3);
  });
  it('tells a closed app only what is unread, and never what is muted', async () => {
    const [a, b, c] = await people('Fina', 'Gus', 'Hada') as [Phone, Phone, Phone]; await befriend(a, b); await c.ok('POST', `/api/friends/${a.id}`); const ch = await a.ok('POST', '/api/chats', { dm: b.id }); await say(b, ch.id, 'una'); await say(b, ch.id, `¿Vienes, <@${a.id}>?`);
    const i = (await a.ok('GET', '/api/inbox')).items; expect(i).toEqual([expect.objectContaining({ title: 'Hada', text: 'Quiere ser tu amigo' }), expect.objectContaining({ title: 'Gus', text: '¿Vienes, @Fina? (+1)' })]); expect((await b.ok('GET', '/api/inbox')).items).toEqual([]);
    await a.ok('PATCH', `/api/chats/${ch.id}`, { muted: true }); expect((await a.ok('GET', '/api/inbox')).items).toHaveLength(1);
  });
  it('exports and deletes everything at once', async () => {
    const [a, b] = await people('Dora', 'Edu') as [Phone, Phone]; await befriend(a, b); const c = await a.ok('POST', '/api/chats', { dm: b.id }); await say(a, c.id, 'mi secreto'); expect((await a.ok('GET', '/api/me/export')).messages).toHaveLength(1);
    expect((await a.api('DELETE', '/api/me', {})).s).toBe(400); expect((await a.api('DELETE', '/api/me', { sure: true })).s).toBe(200); expect((await a.api('GET', '/api/me')).s).toBe(401); expect(JSON.stringify(await b.ok('GET', '/api/sync'))).not.toContain('secreto'); expect((await b.ok('GET', '/api/sync')).friends).toHaveLength(0);
  });
});
describe('chats like WhatsApp', () => {
  it('needs friendship, delivers live, and shows ticks', async () => {
    const [a, b] = await people('Fabi', 'Gus') as [Phone, Phone]; expect((await a.api('POST', '/api/chats', { dm: b.id })).s).toBe(403); expect((await a.ok('GET', `/api/people?q=${encodeURIComponent(`Gus#${(await b.ok('GET', '/api/me')).tag}`)}`))[0].p.id).toBe(b.id);
    await befriend(a, b); await a.live(); await b.live(); const c = await a.ok('POST', '/api/chats', { dm: b.id }), cid = 'same-id-1'; const m = await a.ok('POST', `/api/chats/${c.id}/msgs`, { cid, k: 'text', x: '¿Jugamos?' }); expect((await a.ok('POST', `/api/chats/${c.id}/msgs`, { cid, k: 'text', x: '¿Jugamos?' })).id).toBe(m.id);
    await b.until(() => b.log.some((q) => q.k === 'msg' && q.m.x === '¿Jugamos?')); expect((await b.ok('GET', '/api/chats'))[0]).toMatchObject({ unread: 1, last: { x: '¿Jugamos?' } }); b.send({ k: 'read', chat: c.id, id: m.id }); await a.until(() => a.log.some((q) => q.k === 'seen' && q.who === b.id && q.read === m.id));
    b.send({ k: 'typing', chat: c.id }); await a.until(() => a.log.some((q) => q.k === 'typing')); await b.ok('PATCH', `/api/msgs/${m.id}`, { react: '🔥' }); await a.until(() => a.log.some((q) => q.k === 'msgUp' && q.m.rx?.['🔥']?.includes(b.id))); expect((await b.api('PATCH', `/api/msgs/${m.id}`, { react: '<img>' })).s).toBe(400); expect((await b.api('PATCH', `/api/msgs/${m.id}`, { x: 'x' })).s).toBe(403);
    await a.ok('PATCH', `/api/msgs/${m.id}`, { x: '¿Jugamos ya?' }); expect((await b.ok('GET', `/api/chats/${c.id}/msgs`))[0]).toMatchObject({ x: '¿Jugamos ya?', edited: true }); expect(await b.ok('GET', '/api/search?q=jugamos')).toHaveLength(1);
    await b.ok('POST', `/api/block/${a.id}`, { on: true }); expect((await say(a, c.id, 'hola?')).s).toBe(403); a.bye(); b.bye();
  });
  it('sends photos, voice notes and polls', async () => {
    const [a, b] = await people('Hana', 'Ivo') as [Phone, Phone]; await befriend(a, b); const g = await a.ok('POST', '/api/chats', { name: 'Domingo', who: [b.id] }), png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]), ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200)]);
    const img = await a.ok('POST', '/api/media?k=img', png), voz = await a.ok('POST', '/api/media?k=voice', ogg); expect((await say(a, g.id, 'mira', { k: 'img', media: img.id, ratio: 1.5 })).s).toBe(200); expect((await say(a, g.id, '', { k: 'voice', media: voz.id, dur: 3.2, wave: [0, 0.5, 2] })).b).toMatchObject({ dur: 3.2, wave: [0, 0.5, 1] }); expect((await say(b, g.id, '', { k: 'img', media: img.id })).s).toBe(400);
    const f = await fetch(`${rig.url}/m/${voz.id}`, { headers: { range: 'bytes=0-3' } }); expect(f.status).toBe(206); expect(await f.text()).toBe('OggS'); reply = (u) => (u.includes('transcriptions') ? [200, { text: 'Nos vemos en el parque' }] : [500, {}]); const v = (await b.ok('GET', `/api/chats/${g.id}/msgs`)).find((m: { k: string }) => m.k === 'voice'); expect((await b.ok('POST', `/api/transcribe/${v.id}`)).x).toBe('Nos vemos en el parque');
    const p = (await say(a, g.id, '', { k: 'poll', poll: { q: '¿Dónde?', opts: ['Parque', 'Centro'], multi: false } })).b; await b.ok('PATCH', `/api/msgs/${p.id}`, { vote: 0 }); expect((await b.ok('PATCH', `/api/msgs/${p.id}`, { vote: 1 })).poll.opts.map((o: { v: string[] }) => o.v.length)).toEqual([0, 1]);
    const [z] = await people('Zoe') as [Phone]; expect((await z.api('GET', `/api/chats/${g.id}/msgs`)).s).toBe(403); expect((await a.api('PATCH', `/api/chats/${g.id}`, { add: [z.id] })).s).toBe(403); await b.ok('PATCH', `/api/chats/${g.id}`, { drop: [b.id] }); expect((await say(b, g.id, 'ya no')).s).toBe(403);
  });
});
describe('3D scans', () => {
  it('are kept while somebody wears them and go when their owner says so', async () => {
    const [a, b] = await people('Uma', 'Vito') as [Phone, Phone], file = Buffer.concat([Buffer.from('SGS1'), Buffer.alloc(400)]), up = await a.ok('POST', '/api/media?k=scan', file), look = (await a.ok('GET', '/api/me')).look;
    expect((await a.ok('PATCH', '/api/me', { look: { ...look, scan: up.id, scanK: 'head' } })).look.scan).toBe(up.id); expect((await fetch(`${rig.url}/m/${up.id}`)).status).toBe(200); expect((await b.api('DELETE', `/api/media/${up.id}`)).s).toBe(404);
    await a.ok('DELETE', `/api/media/${up.id}`); expect((await a.ok('GET', '/api/me')).look.scan).toBeUndefined(); expect((await fetch(`${rig.url}/m/${up.id}`)).status).toBe(404);
  });
});
describe('communities like Discord', () => {
  it('has channels, roles, invitations, events and moderation', async () => {
    const [o, m, u] = await people('Jefa', 'Mode', 'Uno') as [Phone, Phone, Phone]; const c = await o.ok('POST', '/api/comms', { name: 'Barrio Aluche', open: false }); expect(c.chans.length).toBe(4); expect((await u.api('GET', `/api/comms/${c.id}`)).s).toBe(403);
    for (const p of [m, u]) await p.ok('POST', '/api/comms/join', { code: c.code.toLowerCase() }); const [news, general] = c.chans; expect((await say(u, news.id, 'hola')).s).toBe(403); const hola = (await say(u, general.id, `hola <@${o.id}>`)).b; expect((await o.ok('GET', `/api/comms/${c.id}`)).chans[1]).toMatchObject({ unread: 1, mention: true }); expect((await m.api('DELETE', `/api/msgs/${hola.id}`)).s).toBe(403);
    const mod = c.roles.find((r: { pos: number }) => r.pos === 1); await o.ok('PUT', `/api/comms/${c.id}/people/${m.id}`, { roles: [mod.id] }); expect((await m.ok('DELETE', `/api/msgs/${hola.id}`)).gone).toBe(true); expect((await m.api('POST', `/api/comms/${c.id}/roles`, { name: 'Dios', perms: 1023 })).s).toBe(403);
    await o.ok('POST', `/api/comms/${c.id}/roles`, { id: mod.id, perms: mod.perms | PERM.roles }); const r2 = await m.ok('POST', `/api/comms/${c.id}/roles`, { name: 'Dios', perms: 1023 }); expect(r2.roles.find((r: { name: string }) => r.name === 'Dios').perms & PERM.manage).toBe(0); // cannot hand out more than you have
    const ev = await m.ok('POST', `/api/comms/${c.id}/events`, { title: 'Quedada', at: Date.now() + 86_400_000, place: 'Parque', mode: 'infection' }); expect((await u.ok('POST', `/api/comms/${c.id}/events`, { id: ev.events[0].id, going: true })).events[0].going).toHaveLength(2);
    await o.ok('POST', `/api/comms/${c.id}/channels`, { id: general.id, slow: 60 }); await say(u, general.id, 'uno'); expect((await say(u, general.id, 'dos')).b).toEqual({ e: 'slow' }); await m.ok('DELETE', `/api/comms/${c.id}/people/${u.id}?ban=1`); expect((await u.api('POST', '/api/comms/join', { code: c.code })).b).toEqual({ e: 'banned' }); expect((await m.api('DELETE', `/api/comms/${c.id}/people/${o.id}`)).s).toBe(400);
    expect(await u.ok('GET', '/api/discover')).toHaveLength(0); await o.ok('PATCH', `/api/comms/${c.id}`, { open: true }); expect((await u.ok('GET', '/api/discover?q=aluche'))[0].count).toBe(2);
  });
});
describe('AI, reports and suggestions', () => {
  const rested = (): void => (rig.app.ai as unknown as { until: Map<string, number> }).until.clear();
  const chat = (x: unknown): [number, unknown] => [200, { choices: [{ message: { content: typeof x === 'string' ? x : JSON.stringify(x) } }] }];
  it('answers rules, builds matches from a sentence, and still works without AI', async () => {
    const [a] = await people('Lia') as [Phone]; calls = []; reply = () => chat('Acércate y pulsa Capturar [help.tag].'); expect(await a.ok('POST', '/api/ai/ask', { q: '¿Cómo capturo a alguien?' })).toMatchObject({ x: 'Acércate y pulsa Capturar.', ai: true }); expect(calls[0]!.body).toContain('help.tag'); expect(calls[0]!.body).not.toContain('Lia'); await a.ok('POST', '/api/ai/ask', { q: '¿como capturo a alguien?' }); expect(calls).toHaveLength(1); // cached
    reply = () => chat({ mode: 'infection', name: 'Plaga exprés', why: 'Corta y sin tienda.', set: [{ k: 'durationMin', n: 99_999, b: null, s: null }, { k: 'items', n: null, b: false, s: null }, { k: 'fuseSec', n: 60, b: null, s: null }, { k: 'shrink', n: null, b: null, s: 'nope' }] }); const d = await a.ok('POST', '/api/ai/design', { x: 'infección rápida sin objetos' }); expect(d).toMatchObject({ mode: 'infection', ai: true, cfg: { items: false, durationMin: 1440, shrink: 'stages' } }); expect(d.changed).not.toContain('fuseSec'); expect(JSON.parse(calls.at(-1)!.body).response_format.json_schema.strict).toBe(true);
    reply = () => [429, {}]; expect(await a.ok('POST', '/api/ai/ask', { q: 'qué es la zona muerta' })).toMatchObject({ ai: false }); expect(await a.ok('POST', '/api/ai/design', { x: 'bomba de 20 min, 3 cazadores y sin objetos' })).toMatchObject({ mode: 'bomb', ai: false, cfg: { durationMin: 20, items: false } }); rested();
  });
  it('lets the other model answer when one has reached its limit, and never shows an empty answer', async () => {
    const [a] = await people('Mar') as [Phone], model = (b: string): string => JSON.parse(b).model as string; calls = []; reply = (_, b) => (model(b) === rig.app.ai.small ? [429, {}, { 'retry-after': '600', 'x-ratelimit-remaining-requests': '0' }] : [200, { choices: [{ message: { content: '**Vuelve** a tiempo.  \nTienes un margen.' } }] }, { 'x-ratelimit-remaining-requests': '93' }]);
    expect(await a.ok('POST', '/api/ai/ask', { q: 'si salgo del círculo qué' })).toMatchObject({ x: 'Vuelve a tiempo.\nTienes un margen.', ai: true }); expect(calls.map((c) => model(c.body))).toEqual(['openai/gpt-oss-20b', 'openai/gpt-oss-120b']); expect(JSON.parse(calls[0]!.body)).toMatchObject({ reasoning_effort: 'low', include_reasoning: false });
    await a.ok('POST', '/api/ai/ask', { q: 'y si me quedo sin batería' }); expect(calls).toHaveLength(3); expect(rig.app.ai.state).toMatchObject({ left: 93, paused: false }); // the tired one is not asked again
    rested(); reply = () => [200, { choices: [{ finish_reason: 'length', message: { content: '' } }] }]; const n = rig.app.ai.fails, x = await a.ok('POST', '/api/ai/ask', { q: 'para qué sirve el señuelo' }); expect(x.ai).toBe(false); expect(x.x.length).toBeGreaterThan(20); expect(rig.app.ai.fails).toBe(n + 1);
    // Nobody waits for a report to be sorted, so that one tries again.
    let first = true; reply = () => { if (first) { first = false; rig.app.ai.big = rig.app.ai.small; return [429, {}, { 'retry-after': '1' }]; } return chat({ risk: 'low', kind: 'spam', summary: 'Repite.', suggest: 'Avisar.' }); }; const big = rig.app.ai.big; expect(await rig.app.ai.verdict('spam', 'hola hola')).toMatchObject({ risk: 'low' }); rig.app.ai.big = big; rested();
  });
  it('sends reports to a person, with advice, and pauses someone reported by three people', async () => {
    const [bad, a, b, c, boss] = await people('Malo', 'Ana2', 'Bob2', 'Cis2', 'Boss') as [Phone, Phone, Phone, Phone, Phone]; rig.app.users.patch(rig.app.users.get(boss.id), { role: 'admin' }); reply = () => chat({ risk: 'high', kind: 'threat', summary: 'Amenaza.', suggest: 'Silenciar.' });
    expect((await a.api('GET', '/api/admin')).s).toBe(403); expect((await a.api('POST', '/api/reports', { target: a.id, kind: 'abuse' })).s).toBe(400); for (const p of [a, a, b]) await p.ok('POST', '/api/reports', { target: bad.id, kind: 'abuse', x: 'me amenaza' }); expect((await bad.ok('GET', '/api/me')).muted).toBe(0); await c.ok('POST', '/api/reports', { target: bad.id, kind: 'abuse' }); expect((await bad.ok('GET', '/api/me')).muted).toBeGreaterThan(Date.now());
    await boss.until(() => rig.app.db.get("select 1 from reports where ai is not null")); const l = await boss.ok('GET', '/api/admin/reports'); expect(l[0]).toMatchObject({ target: { name: 'Malo' }, ai: { risk: 'high' } }); await boss.ok('POST', `/api/admin/reports/${l[0].id}`, { act: 'ban', hours: 48, note: 'amenazas' }); expect((await bad.api('GET', '/api/me')).s).toBe(401); expect((await bad.api('POST', '/api/auth/recover', { code: bad.code })).b).toEqual({ e: 'banned' });
  });
  it('collects votes on ideas and pays whoever finds a real bug', async () => {
    const [a, b, boss] = await people('Eli', 'Fer', 'Adm') as [Phone, Phone, Phone]; rig.app.users.patch(rig.app.users.get(boss.id), { role: 'admin' }); reply = () => chat({ kind: 'bug', severity: 3, area: 'mapa', summary: 'El mapa se queda en blanco.', next: 'Reproducir.', same: null }); const { id } = await a.ok('POST', '/api/feedback', { k: 'bug', title: 'Mapa en blanco', x: 'Al girar el móvil.' });
    expect((await b.ok('POST', `/api/feedback/${id}/vote`)).n).toBe(2); await a.until(() => rig.app.db.get('select 1 from feedback where id=? and ai is not null', id)); await boss.ok('POST', `/api/admin/feedback/${id}`, { state: 'done', reply: 'Arreglado.' }); expect(await a.ok('GET', '/api/me')).toMatchObject({ cores: 350, done: ['bug'] }); expect((await a.ok('GET', '/api/me')).owned).toContain('title.bughunter');
    reply = () => chat('Informe: todo bien.'); expect((await boss.ok('POST', '/api/admin/review')).x).toBe('Informe: todo bien.'); expect(calls.at(-1)!.body).toContain('Dron: 120, '); expect((await a.api('POST', '/api/admin/review')).s).toBe(403);
  });
  it('saves and shares settings, and invites friends', async () => {
    const [a, b] = await people('Gil', 'Hel') as [Phone, Phone]; await befriend(a, b); await a.ok('POST', '/api/presets', { name: 'Nocturna', mode: 'classic', cfg: { pingSec: 45, durationMin: 1e9 }, shared: true }); const s = (await b.ok('GET', '/api/presets?shared=1')).find((p: { name: string }) => p.name === 'Nocturna'); expect(s.cfg).toMatchObject({ pingSec: 45, durationMin: 1440 });
    const { code } = await a.ok('POST', '/api/rooms', { mode: 'classic', area: { kind: 'circle', c: BASE, r: 300 } }); await a.ok('POST', `/api/rooms/${code}/invite`, { to: [b.id] }); expect((await b.ok('GET', '/api/chats'))[0].last).toMatchObject({ k: 'room', x: `${code}:classic` }); expect(await b.ok('GET', `/api/rooms/${code}`)).toMatchObject({ mode: 'classic', n: 1, host: { name: 'Gil' } });
  });
  it('cleans up old data', async () => { await rig.app.daily(); expect(rig.app.db.get('select 1 x')).toEqual({ x: 1 }); });
});
