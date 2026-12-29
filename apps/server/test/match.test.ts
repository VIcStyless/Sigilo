import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '@sigilo/core';
import { Phone, serve, skip, BASE, type Rig } from './kit.ts';

const area = { kind: 'circle' as const, c: BASE, r: 400 };
let rig: Rig; beforeAll(async () => { rig = await serve(); }); afterAll(() => rig.stop());
const crew = async (...names: string[]): Promise<Phone[]> => Promise.all(names.map(async (n) => (await new Phone(rig.url, n).signup()).live()));
async function game(names: string[], cfg: object = {}, mode = 'classic'): Promise<{ ps: [Phone, Phone, Phone]; code: string }> {
  const ps = await crew(...names), h = ps[0]!, { code } = await h.ok('POST', '/api/rooms', { mode, area, cfg: { hideSec: 0, durationMin: 10, coins: 0, crateMin: 0, missions: false, shrink: 'none', ...cfg } });
  for (const p of ps) await p.join(code); await h.act({ k: 'want', side: 'hunter' }); for (const p of ps.slice(1)) await p.act({ k: 'want', side: 'hider' }); ps.forEach((p, i) => p.at(i * 60)); return { ps: ps as [Phone, Phone, Phone], code };
}

describe.concurrent('a match over the network', () => {
  it('is played from the lobby to the prizes by three phones', async () => {
    const { ps: [h, a, b], code } = await game(['Ana', 'Beto', 'Caro']);
    await h.until(() => h.v!.players.length === 3 && h.v!.players.every((p) => p.q)); expect(a.v!.players.find((p) => p.id === h.id)!.at).toBeUndefined();
    expect(await a.act({ k: 'start' })).toMatchObject({ err: 'host' }); expect(await h.act({ k: 'start' })).toEqual({ ok: true }); await h.until(() => h.v!.phase === 'playing');
    await h.until(() => h.v!.pings.length === 2); expect(a.v!.pings).toHaveLength(0); // hunters see the ping, hiders do not
    expect(a.v!.players.find((p) => p.id === h.id)?.at).toBeUndefined(); expect(JSON.stringify(a.v)).not.toContain(`"${h.v!.me.pin}"`);
    expect(await a.act({ k: 'give', to: b.id, n: 40 })).toEqual({ ok: true }); await b.until(() => b.v!.me.credits === 140); expect(a.v!.me.credits).toBe(60);
    a.at(4); a.at(4); await new Promise((r) => setTimeout(r, 60)); rig.app.rooms.code(code)!.m.p(a.id)!.gps = null; a.at(4);
    await a.until(() => (rig.app.rooms.code(code)!.m.gap(rig.app.rooms.code(code)!.m.p(h.id)!, rig.app.rooms.code(code)!.m.p(a.id)!) ?? 99) < 10);
    expect(await h.act({ k: 'tag', how: 'near' })).toEqual({ ok: true }); const c = await a.until(() => a.v!.claims[0]); expect(await a.act({ k: 'claim', id: c.id, ok: true })).toEqual({ ok: true }); await a.until(() => a.v!.me.team === 'hunter');
    skip(rig.app, code, 400); expect(await h.act({ k: 'tag', how: 'pin', pin: b.v!.me.pin })).toEqual({ ok: true });
    const end = await h.until(() => h.v!.result); expect(end).toMatchObject({ side: 'hunter', why: 'caught', ids: [h.id] });
    const rw = await h.until(() => h.log.find((m) => m.k === 'reward')); expect(rw).toMatchObject({ r: { counted: true, achievements: [{ id: 'first', cores: 50 }] } });
    const me = await h.ok('GET', '/api/me'), won = rw as { r: { xp: number; cores: number } }; expect(me.xp).toBeGreaterThan(20); expect(me.life).toMatchObject({ matches: 1, wins: 1, tags: 2 }); expect(me.cores).toBeGreaterThan(150); expect(won.r.cores).toBeGreaterThan(0);
    const past = await h.ok('GET', '/api/history'); expect(past).toHaveLength(1); const rp = await h.ok('GET', `/api/replay/${past[0].id}`); expect(rp.people).toHaveLength(3); expect(rp.evs.some((e: { k: string }) => e.k === 'caught')).toBe(true);
    const x = await new Phone(rig.url, 'Otro').signup(); expect((await x.api('GET', `/api/replay/${past[0].id}`)).s).toBe(403); const st = await b.ok('POST', `/api/story/${past[0].id}`); expect(st.x).toContain('Beto'); expect(st.ai).toBe(false);
    expect(await h.act({ k: 'rematch' })).toEqual({ ok: true }); await b.until(() => b.v!.phase === 'lobby'); expect(b.v!.code).toBe(code);
  });
  it('survives a server restart in the middle, with the same roles, money and clock', async () => {
    const one = await serve(), names = ['Dani', 'Eva', 'Fran'], ps = await Promise.all(names.map(async (n) => (await new Phone(one.url, n).signup()).live())) as [Phone, Phone, Phone];
    const { code } = await ps[0].ok('POST', '/api/rooms', { mode: 'classic', area, cfg: { hideSec: 0, durationMin: 10, coins: 0 } }); for (const p of ps) await p.join(code); ps.forEach((p, i) => p.at(i * 60)); await ps[0].act({ k: 'start' }); await ps[1].until(() => ps[1].v!.phase === 'playing');
    await ps[1].act({ k: 'give', to: ps[2].id, n: 30 }); const was = structuredClone(ps[2].v!); ps.forEach((p) => p.bye()); await one.app.stop();
    const two = await serve({}, one.dir); for (const p of ps) { p.url = two.url; p.log = []; p.v = null; await p.live(); await p.until(() => p.v); }
    expect(ps[2].v).toMatchObject({ code, phase: 'playing', endsAt: was.endsAt, me: { team: was.me.team, pin: was.me.pin } }); expect(ps[2].v!.me.credits).toBeGreaterThanOrEqual(130); ps.forEach((p) => p.bye()); await two.stop();
  });
  it('keeps the machine awake while there is a match, and only then', async () => {
    const { Awake } = await import('../src/awake.ts'), Fastify = (await import('fastify')).default, web = Fastify(); let live = false, url = ''; const w = new Awake(web, () => url, () => live, true, 30); url = await web.listen({ port: 0, host: '127.0.0.1' }); const wait = async (n: number): Promise<void> => { for (let i = 0; i < 200 && w.open !== n; i++) await new Promise((q) => setTimeout(q, 10)); expect(w.open).toBe(n); };
    await new Promise((q) => setTimeout(q, 100)); expect(w.open).toBe(0); live = true; await wait(1); live = false; await wait(0); expect((await fetch(`${url}/api/awake`)).status).toBe(404); w.stop(); await web.close();
  });
  it('lets the native tracker report with the app closed, for that match only', async () => {
    const { ps: [h, a], code } = await game(['Gema', 'Hugo'], { durationMin: 5 }); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing'); const key = a.track; a.bye(); await h.until(() => h.v!.players.find((p) => p.id === a.id)!.online === false);
    const f = [{ lng: BASE[0], lat: BASE[1] + 0.001, acc: 5, t: Date.now(), alt: 660, altAcc: 4 }], r = await a.api('POST', '/api/track', f, { 'x-track': key }); expect(r).toMatchObject({ s: 200, b: { on: true } }); expect(r.b.note).toContain('Clásico'); await h.until(() => h.v!.players.find((p) => p.id === a.id)!.online);
    expect((await a.api('POST', '/api/track', f, { 'x-track': key.slice(0, -2) + 'xx' })).s).toBe(401); expect((await a.api('POST', '/api/track', f, { 'x-track': `${h.id}.${key.split('.').slice(1).join('.')}` })).s).toBe(401);
    // Android measures from the ellipsoid, 50 m under Barcelona's sea; and the pocket hears what the screen would say, once.
    const post = async (dLat: number, heard = 0, extra: object = {}): Promise<any> => (await a.api('POST', '/api/track', [{ lng: BASE[0], lat: BASE[1] + dLat, acc: 4, t: Date.now(), ...extra }], { 'x-track': key, 'x-heard': String(heard) })).b;
    const alt = rig.app.rooms.code(code)!.m.p(a.id)!; alt.alt = { b: null, bs: 60, alt: null, sig: 60, t: 0, baro: false }; await post(0.001, 0, { alt: 70, altAcc: 3, ell: true }); expect(alt.alt.alt).toBeGreaterThan(18); expect(alt.alt.alt).toBeLessThan(23);
    let told: any[] = []; for (let i = 0; i < 40 && !told.length; i++) { told = (await post(0.03 + i * 1e-6)).say ?? []; await new Promise((q) => setTimeout(q, 150)); } expect(told.map((x) => x.x).join()).toContain('Fuera de la zona'); expect(told.at(-1).hap).toBeTruthy(); expect((await post(0.0301, told.at(-1).n)).say ?? []).toEqual([]);
    skip(rig.app, code, 301); await h.until(() => h.v!.phase === 'ended'); expect((await a.api('POST', '/api/track', f, { 'x-track': key })).b).toMatchObject({ on: false, every: 0 });
  });
  it('reserves global coins, pays with them and returns what is left', async () => {
    const { ps: [h, a], code } = await game(['Iris', 'Jon'], { wallet: 'global', walletCap: 80, durationMin: 5 }); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing');
    expect(a.v!.me).toMatchObject({ credits: 80, wallet: 80 }); expect((await a.ok('GET', '/api/me')).cores).toBe(20); expect(await a.act({ k: 'buy', item: 'oracle' })).toMatchObject({ err: 'item' }); expect(await a.act({ k: 'buy', item: 'magnet' })).toEqual({ ok: true }); await a.until(() => a.v!.me.credits === 30);
    skip(rig.app, code, 301); await a.until(() => a.log.find((m) => m.k === 'reward')); const w = await a.ok('GET', '/api/wallet'); expect(w.find((x: { why: string }) => x.why === 'refund').n).toBe(30); expect(w.find((x: { why: string }) => x.why === 'escrow').n).toBe(-80);
  });
  it('delivers match chat only to whoever may read it', async () => {
    const { ps: [h, a, b] } = await game(['Kira', 'Luis', 'Mara'], { onCaught: 'out' }); const got = (p: Phone, x: string): boolean => p.log.some((m) => m.k === 'said' && m.m.some((s) => s.x === x));
    b.send({ k: 'say', cid: 's0', to: 'team', x: 'en la sala' }); await h.until(() => got(h, 'en la sala')); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing');
    a.send({ k: 'say', cid: 's1', to: 'team', x: 'solo equipo' }); await b.until(() => got(b, 'solo equipo')); a.send({ k: 'say', cid: 's2', to: 'near', x: 'susurro' }); b.send({ k: 'say', cid: 's3', to: 'all', x: 'hola a todos' }); await h.until(() => got(h, 'hola a todos')); expect(got(h, 'solo equipo')).toBe(false); expect(got(b, 'susurro')).toBe(false); expect(got(a, 'susurro')).toBe(true);
    await h.act({ k: 'tag', how: 'pin', pin: a.v!.me.pin }); await a.until(() => a.v!.me.status === 'out'); a.send({ k: 'say', cid: 's4', to: 'team', x: 'está en el parque' }); await a.until(() => got(a, 'está en el parque')); await new Promise((r) => setTimeout(r, 80)); expect(got(b, 'está en el parque')).toBe(false); expect(got(h, 'está en el parque')).toBe(false);
  });
  it('relays camera frames only to people allowed to see that player', async () => {
    const { ps: [h, a, b] } = await game(['Nora', 'Omar', 'Pau'], { camera: true }); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing'); const jpg = Buffer.concat([Buffer.from([1, 0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
    for (const p of [h, b]) p.send({ k: 'watch', who: [a.id] }); a.send({ k: 'cam', on: true }); await b.until(() => b.log.some((m) => m.k === 'cam' && m.on)); a.ws!.send(jpg); await b.until(() => b.bins.length); expect(b.bins[0]!.subarray(2, 2 + a.id.length).toString()).toBe(a.id); expect(h.bins).toHaveLength(0);
    a.send({ k: 'cam', on: false }); await b.until(() => b.log.some((m) => m.k === 'cam' && !m.on)); a.ws!.send(jpg); await new Promise((r) => setTimeout(r, 80)); expect(b.bins).toHaveLength(1);
  });
  it('attaches the photos of a ping for whoever receives it, and only real ones', async () => {
    const { ps: [h, a, b], code } = await game(['Uxia', 'Vera', 'Yago'], { pingCam: 'both', pingSec: 60 }); expect(await a.act({ k: 'pingcam', on: true })).toEqual({ ok: true }); await h.until(() => h.v!.players.find((p) => p.id === a.id)!.cam); await h.act({ k: 'start' });
    const w = await a.until(() => a.v?.me.snap), pic = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 3)]); expect(b.v!.me.snap).toBeNull();
    const back = (await a.ok('POST', '/api/media?k=snap', pic)).id, img = (await a.ok('POST', '/api/media?k=img', pic)).id, other = (await b.ok('POST', '/api/media?k=snap', pic)).id;
    expect(await a.act({ k: 'snap', t: w.t, back: img })).toMatchObject({ err: 'item' }); expect(await a.act({ k: 'snap', t: w.t, back: other })).toMatchObject({ err: 'item' }); expect(await a.act({ k: 'snap', t: w.t, back })).toEqual({ ok: true });
    await h.until(() => h.v!.pings.find((q) => q.who === a.id)?.cam?.back === back); await h.until(() => h.evs.some((e) => e.k === 'snapIn' && e.cam?.back === back)); await new Promise((r) => setTimeout(r, 80)); expect(JSON.stringify(b.log)).not.toContain(back); expect((await fetch(`${rig.url}/m/${back}`)).headers.get('content-type')).toBe('image/jpeg');
    skip(rig.app, code, 700); await h.until(() => h.v!.phase === 'ended'); const id = (await h.ok('GET', '/api/history'))[0].id, r = await h.ok('GET', `/api/replay/${id}`); expect(r.snaps).toEqual([{ t: w.t, who: a.id, cam: { back } }]); expect(JSON.stringify(r.evs)).not.toContain(back);
    await h.ok('POST', `/api/replay/${id}/share`); const x = await new Phone(rig.url, 'Fuera').signup(), pub = await x.ok('GET', `/api/replay/${id}`); expect(pub.people).toHaveLength(3); expect(JSON.stringify(pub)).not.toContain(back);
  });
  it('keeps recordings for those who played, within limits, and deletes them on request', async () => {
    const { ps: [h, a], code } = await game(['Zoe', 'Alba'], { povs: true, durationMin: 5 }); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing'); const ref = `${a.v!.id}-${a.v!.round}`, t = a.v!.mt, mp4 = (n: number): Buffer => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(n, 5)]);
    const up = (p: Phone, at: number, body = mp4(2000), r = ref): Promise<{ s: number; b: any }> => p.api('POST', `/api/pov/${r}?t=${at}&d=10000&s=back&a=0`, body); const one = await up(a, t); expect(one.s).toBe(200); expect((await up(a, t)).b.id).toBe(one.b.id); expect((await up(a, t + 10_000)).s).toBe(200); expect((await up(h, t + 500)).s).toBe(200);
    expect((await up(a, t + 20_000, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(99)]))).s).toBe(415); expect((await up(a, t + 20_000, mp4(LIMITS.pov + 10))).s).toBe(413); const x = await new Phone(rig.url, 'Mirona').signup(); expect((await up(x, t)).s).toBe(403); expect((await x.api('GET', `/api/pov/${ref}`)).s).toBe(403);
    skip(rig.app, code, 400); await h.until(() => h.v!.phase === 'ended'); expect((await up(a, t + 20_000)).s).toBe(200); // the last pieces arrive after the end
    const r = await h.ok('GET', `/api/replay/${ref}`); expect(r.povs.map((p: { who: string; t: number }) => [p.who, p.t])).toEqual([[a.id, t], [h.id, t + 500], [a.id, t + 10_000], [a.id, t + 20_000]]); const f = await fetch(`${rig.url}/m/${r.povs[0].id}`, { headers: { range: 'bytes=0-9' } }); expect(f.status).toBe(206); expect(f.headers.get('content-type')).toBe('video/mp4');
    await a.ok('POST', `/api/replay/${ref}/share`); expect(await x.ok('GET', `/api/replay/${ref}`)).not.toHaveProperty('povs'); expect(await a.ok('DELETE', `/api/pov/${ref}`)).toEqual({ n: 3 }); expect((await h.ok('GET', `/api/replay/${ref}`)).povs).toHaveLength(1); expect((await fetch(`${rig.url}/m/${one.b.id}`)).status).toBe(404);
    // A week later nobody can see any of it, with or without the daily clean-up, which then empties the disk.
    const left = r.povs[1].id as string, see = async (): Promise<number> => (await fetch(`${rig.url}/m/${left}`)).status, file = rig.app.media.file(left); const old = await fetch(`${rig.url}/m/${left}`); expect(old.headers.get('cache-control')).toMatch(/max-age=60\d{4},/); expect((await h.ok('GET', '/api/history'))[0].has).toBe(1);
    rig.app.db.run('update history set t=t-? where id=?', 8 * 86_400_000, ref); rig.app.db.run('update media set t=t-? where id=?', 8 * 86_400_000, left); expect((await h.api('GET', `/api/replay/${ref}`)).s).toBe(410); expect((await h.ok('GET', '/api/history'))[0].has).toBe(0); expect(await see()).toBe(404); expect(existsSync(file)).toBe(true);
    await rig.app.daily(); expect(existsSync(file)).toBe(false); expect(rig.app.db.get('select 1 x from history where id=? and replay is not null', ref)).toBeUndefined();
    const plain = await game(['Bea', 'Ciro']); await plain.ps[0].act({ k: 'start' }); await plain.ps[1].until(() => plain.ps[1].v!.phase === 'playing'); expect((await up(plain.ps[1], t, mp4(500), `${plain.ps[1].v!.id}-1`)).s).toBe(403);
  });
  it('makes room by dropping the oldest recordings, never the running ones', async () => {
    const one = await serve({ mediaMax: 9000 }), p = await new Phone(one.url, 'Dora').signup(), pic = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3996, 3)]), add = () => p.api('POST', '/api/media?k=snap', pic); const a = (await add()).b.id, b = (await add()).b.id; expect((await add()).s).toBe(507);
    one.app.db.run('update media set t=t-? where id=?', 5 * 3_600_000, a); expect((await add()).s).toBe(200); expect((await fetch(`${one.url}/m/${a}`)).status).toBe(404); expect((await fetch(`${one.url}/m/${b}`)).status).toBe(200); await one.stop();
  });
  it('sends little: only what changed', async () => {
    const { ps: [h, a] } = await game(['Quim', 'Rosa']); await h.act({ k: 'start' }); await a.until(() => a.v!.phase === 'playing'); await new Promise((r) => setTimeout(r, 700)); a.log = []; await new Promise((r) => setTimeout(r, 2600)); const bytes = JSON.stringify(a.log).length; expect(bytes / 2.6).toBeLessThan(2500); expect(JSON.stringify(a.log)).not.toContain('"cfg"');
  });
  it('practises against bots without prizes', async () => {
    const h = (await crew('Sara'))[0]!; const { code } = await h.ok('POST', '/api/rooms', { mode: 'infection', area, cfg: { hideSec: 0, durationMin: 5 }, bots: 6 }); await h.join(code); h.at(0); expect(await h.act({ k: 'start' })).toEqual({ ok: true }); await h.until(() => h.v!.players.length === 7 && h.v!.phase === 'playing');
    skip(rig.app, code, 400); await h.until(() => h.log.find((m) => m.k === 'reward')); expect(h.log.find((m) => m.k === 'reward')).toMatchObject({ r: { counted: false, xp: 0, cores: 0 } }); expect((await h.ok('GET', '/api/me')).cores).toBe(100);
    // It keeps its replay, but it does not count for the ranking.
    const past = await h.ok('GET', '/api/history'); expect(past).toHaveLength(1); expect(past[0]).toMatchObject({ mode: 'infection', humans: 1, xp: 0, cores: 0, has: 1 }); expect((await h.ok('GET', `/api/replay/${past[0].id}`)).people).toHaveLength(7); expect((await h.ok('GET', '/api/top?scope=all')).some((q: { p: { id: string } }) => q.p.id === h.id)).toBe(false);
  });
  it('refuses strangers, bad codes and garbage', async () => {
    const h = (await crew('Tono'))[0]!; h.send({ k: 'join', code: 'ZZZZZ' }); await h.until(() => h.log.some((m) => m.k === 'err' && m.e === 'room')); h.ws!.send('{"k":"act","cid":"x","a":{"k":"give","to":5}}'); h.ws!.send('nope'); h.ws!.send(Buffer.alloc(10)); h.send({ k: 'clock', c: 5 }); await h.until(() => h.log.some((m) => m.k === 'clock' && m.c === 5));
    const x = new Phone(rig.url, 'x'); x.tok = 'a'.repeat(43); expect((await x.api('GET', '/api/me')).s).toBe(401); await expect(x.live()).rejects.toThrow(); expect((await h.api('POST', '/api/rooms', { mode: 'classic', area: { kind: 'poly', pts: [[0, 0]] } })).s).toBe(400); expect((await h.api('POST', '/api/media?k=img', Buffer.from('<script>alert(1)</script>'))).s).toBe(415); expect(LIMITS.minAge).toBe(14);
  });
});
