import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERM } from '@sigilo/core';
import { place, sha } from '../src/util.ts';
import { befriend, BASE, Phone, serve, type Rig } from './kit.ts';

let rig: Rig, fake: Server, calls: { url: string; body: string }[] = [], reply: (url: string, body: string) => [number, unknown] = () => [404, {}];
beforeAll(async () => {
  fake = createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { calls.push({ url: q.url!, body: b }); const [s, x] = reply(q.url!, b); r.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(x)); }); });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
  rig = await serve({ groqKey: 'test', groqBase: base, googleId: 'cid', googleSecret: 'sec' }); rig.app.auth.google.token = `${base}/token`; rig.app.ai.rpm = 100;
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
    const bare = await serve(); expect((await tries(bare.url, 10, (i) => ({ 'x-real-ip': `203.0.113.${i}`, 'fly-client-ip': `203.0.113.${i}`, 'x-forwarded-for': `203.0.113.${i}` }))).slice(-2)).toEqual([429, 429]); await bare.stop();
    const behind = await serve({ ipHeader: 'x-real-ip' }); expect(await tries(behind.url, 10, (i) => ({ 'x-real-ip': `203.0.113.${i}` }))).not.toContain(429); expect((await tries(behind.url, 10, (i) => ({ 'x-real-ip': `2001:db8:1:2:${i}::9` }))).slice(-2)).toEqual([429, 429]); await behind.stop();
    expect(['::ffff:10.0.0.7', '10.0.0.7', '2001:db8::1', '2001:0db8:0:0:5::1', '::1', 'x'].map(place)).toEqual(['10.0.0.7', '10.0.0.7', '2001:db8:0:0', '2001:db8:0:0', '0:0:0:0', 'x']);
  });
  it('signs in with Google through the browser, once per link, and only for the app that asked', async () => {
    const v = 'v'.repeat(43), start = async (q = ''): Promise<{ state: string; nonce: string }> => { const r = await fetch(`${rig.url}/api/auth/google?to=app&chal=${sha(v)}${q}`, { redirect: 'manual' }); expect(r.status).toBe(302); const u = new URL(r.headers.get('location')!); expect(u.searchParams.get('scope')).toBe('openid profile'); return { state: u.searchParams.get('state')!, nonce: u.searchParams.get('nonce')! }; };
    const jwt = (c: object): string => `x.${Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'cid', sub: '42', exp: Date.now() / 1000 + 60, given_name: 'Vega', ...c })).toString('base64url')}.y`;
    const back = async (state: string): Promise<string> => (await fetch(`${rig.url}/api/auth/google/callback?code=c&state=${state}`, { redirect: 'manual' })).headers.get('location') ?? '';
    let s = await start(); reply = () => [200, { id_token: jwt({ nonce: s.nonce }) }]; const l = await back(s.state); expect(l).toMatch(/^io\.github\.vicstyless\.sigilo:\/\/auth\?h=/); const h = l.split('h=')[1]!, p = new Phone(rig.url, 'g');
    expect((await p.api('POST', '/api/auth/handoff', { h, v: 'w'.repeat(43) })).s).toBe(400); expect((await p.api('POST', '/api/auth/handoff', { h, v })).s).toBe(400); // a failed try burns it
    s = await start(); const h2 = (await back(s.state)).split('h=')[1]!, ok = await p.ok('POST', '/api/auth/handoff', { h: h2, v }); expect(ok).toMatchObject({ me: { name: 'Vega', google: true, birth: null } });
    // Google does not say how old they are: nothing works until they do, and a child's account does not stay.
    p.tok = ok.tok; p.id = ok.me.id; expect(await p.api('POST', '/api/rooms', { mode: 'classic' })).toMatchObject({ s: 403, b: { e: 'birth' } }); expect((await p.api('GET', '/api/sync')).s).toBe(200); await p.live(); p.send({ k: 'join', code: 'AAAAA' }); await p.until(() => p.log.some((m) => m.k === 'err' && m.e === 'birth')); p.bye();
    expect((await p.ok('PATCH', '/api/me', { birth: 2000, name: 'Vega Norte' })).name).toBe('Vega Norte'); expect((await p.api('GET', '/api/friends')).s).not.toBe(403);
    s = await start(); reply = () => [200, { id_token: jwt({ nonce: s.nonce, sub: '43' }) }]; const kid = new Phone(rig.url, 'k'), h3 = (await back(s.state)).split('h=')[1]!, r3 = await kid.ok('POST', '/api/auth/handoff', { h: h3, v }); kid.tok = r3.tok; expect(await kid.api('PATCH', '/api/me', { birth: new Date().getFullYear() - 9 })).toMatchObject({ s: 403, b: { e: 'age' } }); expect((await kid.api('GET', '/api/me')).s).toBe(401);
    s = await start(); reply = () => [200, { id_token: jwt({ nonce: 'other' }) }]; expect(await back(s.state)).toContain('err=google'); expect(await back(s.state)).toBe('');
    const [a] = await people('Bea') as [Phone]; const { ticket } = await a.ok('POST', '/api/auth/link'); s = await start(`&link=${ticket}`); reply = () => [200, { id_token: jwt({ nonce: s.nonce }) }]; expect(await back(s.state)).toContain('err=taken');
  });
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
  const chat = (x: unknown): [number, unknown] => [200, { choices: [{ message: { content: typeof x === 'string' ? x : JSON.stringify(x) } }] }];
  it('answers rules, builds matches from a sentence, and still works without AI', async () => {
    const [a] = await people('Lia') as [Phone]; calls = []; reply = () => chat('Acércate y pulsa Capturar [help.tag].'); expect(await a.ok('POST', '/api/ai/ask', { q: '¿Cómo capturo a alguien?' })).toMatchObject({ x: 'Acércate y pulsa Capturar.', ai: true }); expect(calls[0]!.body).toContain('help.tag'); expect(calls[0]!.body).not.toContain('Lia'); await a.ok('POST', '/api/ai/ask', { q: '¿como capturo a alguien?' }); expect(calls).toHaveLength(1); // cached
    reply = () => chat({ mode: 'infection', name: 'Plaga exprés', why: 'Corta y sin tienda.', set: [{ k: 'durationMin', n: 99_999, b: null, s: null }, { k: 'items', n: null, b: false, s: null }, { k: 'fuseSec', n: 60, b: null, s: null }, { k: 'shrink', n: null, b: null, s: 'nope' }] }); const d = await a.ok('POST', '/api/ai/design', { x: 'infección rápida sin objetos' }); expect(d).toMatchObject({ mode: 'infection', ai: true, cfg: { items: false, durationMin: 1440, shrink: 'stages' } }); expect(d.changed).not.toContain('fuseSec'); expect(JSON.parse(calls.at(-1)!.body).response_format.json_schema.strict).toBe(true);
    reply = () => [429, {}]; expect(await a.ok('POST', '/api/ai/ask', { q: 'qué es la zona muerta' })).toMatchObject({ ai: false }); expect(await a.ok('POST', '/api/ai/design', { x: 'bomba de 20 min, 3 cazadores y sin objetos' })).toMatchObject({ mode: 'bomb', ai: false, cfg: { durationMin: 20, items: false } }); (rig.app.ai as unknown as { until: number }).until = 0;
  });
  it('sends reports to a person, with advice, and pauses someone reported by three people', async () => {
    const [bad, a, b, c, boss] = await people('Malo', 'Ana2', 'Bob2', 'Cis2', 'Boss') as [Phone, Phone, Phone, Phone, Phone]; rig.app.users.patch(rig.app.users.get(boss.id), { role: 'admin' }); reply = () => chat({ risk: 'high', kind: 'threat', summary: 'Amenaza.', suggest: 'Silenciar.' });
    expect((await a.api('GET', '/api/admin')).s).toBe(403); expect((await a.api('POST', '/api/reports', { target: a.id, kind: 'abuse' })).s).toBe(400); for (const p of [a, a, b]) await p.ok('POST', '/api/reports', { target: bad.id, kind: 'abuse', x: 'me amenaza' }); expect((await bad.ok('GET', '/api/me')).muted).toBe(0); await c.ok('POST', '/api/reports', { target: bad.id, kind: 'abuse' }); expect((await bad.ok('GET', '/api/me')).muted).toBeGreaterThan(Date.now());
    await boss.until(() => rig.app.db.get("select 1 from reports where ai is not null")); const l = await boss.ok('GET', '/api/admin/reports'); expect(l[0]).toMatchObject({ target: { name: 'Malo' }, ai: { risk: 'high' } }); await boss.ok('POST', `/api/admin/reports/${l[0].id}`, { act: 'ban', hours: 48, note: 'amenazas' }); expect((await bad.api('GET', '/api/me')).s).toBe(401); expect((await bad.api('POST', '/api/auth/recover', { code: bad.code })).b).toEqual({ e: 'banned' });
  });
  it('collects votes on ideas and pays whoever finds a real bug', async () => {
    const [a, b, boss] = await people('Eli', 'Fer', 'Adm') as [Phone, Phone, Phone]; rig.app.users.patch(rig.app.users.get(boss.id), { role: 'admin' }); reply = () => chat({ kind: 'bug', severity: 3, area: 'mapa', summary: 'El mapa se queda en blanco.', next: 'Reproducir.', same: null }); const { id } = await a.ok('POST', '/api/feedback', { k: 'bug', title: 'Mapa en blanco', x: 'Al girar el móvil.' });
    expect((await b.ok('POST', `/api/feedback/${id}/vote`)).n).toBe(2); await a.until(() => rig.app.db.get('select 1 from feedback where id=? and ai is not null', id)); await boss.ok('POST', `/api/admin/feedback/${id}`, { state: 'done', reply: 'Arreglado.' }); expect(await a.ok('GET', '/api/me')).toMatchObject({ cores: 350, done: ['bug'] }); expect((await a.ok('GET', '/api/me')).owned).toContain('title.bughunter');
    reply = () => chat('Informe: todo bien.'); expect((await boss.ok('POST', '/api/admin/review')).x).toBe('Informe: todo bien.'); expect((await a.api('POST', '/api/admin/review')).s).toBe(403);
  });
  it('saves and shares settings, and invites friends', async () => {
    const [a, b] = await people('Gil', 'Hel') as [Phone, Phone]; await befriend(a, b); await a.ok('POST', '/api/presets', { name: 'Nocturna', mode: 'classic', cfg: { pingSec: 45, durationMin: 1e9 }, shared: true }); const s = (await b.ok('GET', '/api/presets?shared=1')).find((p: { name: string }) => p.name === 'Nocturna'); expect(s.cfg).toMatchObject({ pingSec: 45, durationMin: 1440 });
    const { code } = await a.ok('POST', '/api/rooms', { mode: 'classic', area: { kind: 'circle', c: BASE, r: 300 } }); await a.ok('POST', `/api/rooms/${code}/invite`, { to: [b.id] }); expect((await b.ok('GET', '/api/chats'))[0].last).toMatchObject({ k: 'room', x: `${code}:classic` }); expect(await b.ok('GET', `/api/rooms/${code}`)).toMatchObject({ mode: 'classic', n: 1, host: { name: 'Gil' } });
  });
  it('cleans up old data', async () => { await rig.app.daily(); expect(rig.app.db.get('select 1 x')).toEqual({ x: 1 }); });
});
