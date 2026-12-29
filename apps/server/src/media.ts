import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { LIMITS } from '@sigilo/core';
import type { Db } from './db.ts';
import { id, Oops } from './util.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR;
export type MediaKind = 'img' | 'voice' | 'walkie' | 'snap' | 'scan' | 'pov';
/** The content decides the type, never the name or the header. */
export function sniff(b: Buffer): string | null {
  const s = (o: number, t: string): boolean => b.length > o + t.length && b.toString('latin1', o, o + t.length) === t;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(1, 'PNG\r\n')) return 'image/png';
  if (s(0, 'RIFF') && s(8, 'WEBP')) return 'image/webp';
  if (s(0, 'GIF8')) return 'image/gif';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (s(0, 'OggS')) return 'audio/ogg';
  if (s(4, 'ftyp')) return 'audio/mp4';
  if (s(0, 'SGS1')) return 'application/x-sigilo-scan';
  return null;
}
const rule: Record<MediaKind, { mime: RegExp; max: number; keep: number }> = {
  img: { mime: /^image\//, max: LIMITS.media, keep: 180 * DAY }, snap: { mime: /^image\//, max: 900_000, keep: 7 * DAY }, pov: { mime: /^video\//, max: LIMITS.pov, keep: 7 * DAY }, voice: { mime: /^audio\//, max: LIMITS.media, keep: 180 * DAY }, walkie: { mime: /^audio\//, max: 600_000, keep: 2 * DAY }, scan: { mime: /sigilo-scan$/, max: LIMITS.scan, keep: Infinity },
};
export class Media {
  readonly dir: string; private db: Db; private max: number;
  constructor(db: Db, data: string, max = Infinity) { this.db = db; this.max = max; this.dir = join(data, 'media'); mkdirSync(this.dir, { recursive: true }); }
  file(mid: string): string { return join(this.dir, mid.slice(0, 2), mid); }
  async save(user: string, kind: MediaKind, body: Buffer): Promise<{ id: string; mime: string }> {
    const r = rule[kind], seen = body.length > 12 ? sniff(body) : null, mime = kind === 'pov' ? seen?.replace(/^audio\/(?=mp4|webm)/, 'video/') : seen; if (!r || !mime || !r.mime.test(mime)) throw new Oops(415, 'media'); if (body.length > r.max) throw new Oops(413, 'big');
    // What a match records has its own limits and leaves by itself; the rest counts for each person.
    if (kind === 'pov' || kind === 'snap') await this.fit(body.length);
    else if (this.db.get<{ n: number }>("select coalesce(sum(size),0) n from media where user=? and kind not in ('pov','snap')", user)!.n + body.length > 80_000_000) throw new Oops(507, 'quota');
    const mid = id(22); mkdirSync(join(this.dir, mid.slice(0, 2)), { recursive: true }); await writeFile(this.file(mid), body);
    // Walkie-talkie clips are born old, so the regular clean-up removes them in two days.
    this.db.run('insert into media values(?,?,?,?,?,?)', mid, user, kind === 'walkie' ? 'voice' : kind, mime, body.length, Date.now() - (kind === 'walkie' ? 178 * DAY : 0)); return { id: mid, mime };
  }
  /** Makes room for one more: the oldest leave first, but never those of a match that may still be running. */
  private async fit(size: number): Promise<void> {
    let over = this.db.get<{ n: number }>("select coalesce(sum(size),0) n from media where kind in ('pov','snap')")!.n + size - this.max; if (over <= 0) return; const out: string[] = [];
    for (const m of this.db.all<{ id: string; size: number }>("select id,size from media where kind in ('pov','snap') and t<? order by t limit 2000", Date.now() - 3 * HOUR)) { if (over <= 0) break; out.push(m.id); over -= m.size; }
    await this.drop(out); if (over > 0) throw new Oops(507, 'full');
  }
  async drop(ids: string[]): Promise<void> { for (const m of ids) { this.db.run('delete from media where id=?', m); await rm(this.file(m), { force: true }); } }
  async sweep(now = Date.now()): Promise<number> {
    const old = (Object.keys(rule) as MediaKind[]).filter((k) => k !== 'walkie' && Number.isFinite(rule[k].keep)).flatMap((k) => this.db.all<{ id: string }>('select id from media where kind=? and t<? limit 500', k, now - rule[k].keep).map((r) => r.id));
    const scans = this.db.all<{ id: string }>("select m.id from media m join users u on u.id=m.user where m.kind='scan' and m.t<? and coalesce(json_extract(u.look,'$.scan'),'')<>m.id and coalesce(json_extract(u.prefs,'$.lastScan.id'),'')<>m.id limit 200", now - DAY).map((r) => r.id);
    await this.drop([...old, ...scans]); return old.length + scans.length;
  }
  routes(app: FastifyInstance): void {
    app.get<{ Params: { id: string } }>('/m/:id', (req, res) => {
      const m = /^\w{22}$/.test(req.params.id) && this.db.get<{ mime: string; kind: MediaKind; t: number }>('select mime,kind,t from media where id=?', req.params.id), f = m && this.file(req.params.id);
      // What has expired is gone, even if the clean-up has not come by yet, and no phone keeps it for longer.
      const left = m ? rule[m.kind].keep - (Date.now() - m.t) : 0; if (!m || !f || left <= 0 || !existsSync(f)) { void res.code(404).send({ e: 'missing' }); return; }
      const size = statSync(f).size, range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      void res.headers({ 'content-type': m.mime, 'cache-control': `private, max-age=${Math.floor(Math.min(365 * DAY, left) / 1000)}, immutable`, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'accept-ranges': 'bytes', 'cross-origin-resource-policy': 'cross-origin' });
      if (range) { const a = Number(range[1]), z = Math.min(size - 1, range[2] ? Number(range[2]) : size - 1); if (a > z) { void res.code(416).send(); return; } void res.code(206).headers({ 'content-range': `bytes ${a}-${z}/${size}`, 'content-length': z - a + 1 }).send(createReadStream(f, { start: a, end: z })); return; }
      void res.header('content-length', size).send(createReadStream(f));
    });
  }
}
