import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { isIPv6 } from 'node:net';

export const id = (n = 16): string => randomBytes(Math.ceil((n * 3) / 4) + 1).toString('base64url').replace(/[-_]/g, '0').slice(0, n);
export const token = (): string => randomBytes(32).toString('base64url');
export const sha = (s: string): string => createHash('sha256').update(s).digest('base64url');
export const sign = (key: string, s: string): string => createHmac('sha256', key).update(s).digest('base64url').slice(0, 27);
export const same = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
/** No vowels that form words and no characters that look alike. */
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const code = (n: number): string => Array.from({ length: n }, () => ABC[randomInt(ABC.length)]).join('');
/** Four groups of four, about 80 bits: enough to be the only key of an account without Google. */
export const recovery = (): string => [0, 1, 2, 3].map(() => code(4)).join('-');
export const clip = (s: unknown, n: number): string => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);

export class Oops extends Error {
  readonly status: number; readonly tag: string;
  constructor(status: number, tag: string) { super(tag); this.status = status; this.tag = tag; }
}
export const need = <T>(v: T | null | undefined | false, tag = 'missing', status = 404): T => { if (v == null || v === false) throw new Oops(status, tag); return v; };

/** A home with IPv6 has millions of addresses, all with the same first half: they count as one. */
export function place(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (v4) return v4[1]!; if (!isIPv6(ip)) return ip;
  const [a = '', b] = ip.replace(/%.*/, '').split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [], all = b === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}
/** Where a request comes from, for the limits. Anybody can write a header, so only the one that the server's own proxy fills in counts. */
export const origin = (header: string) => (r: { headers: IncomingHttpHeaders; socket: { remoteAddress?: string | undefined } }): string => {
  const h = header ? r.headers[header] : undefined, said = (Array.isArray(h) ? h.at(-1) : h)?.split(',').at(-1)?.trim(); return place(said || r.socket.remoteAddress || '');
};

/** Token buckets. `take` is false when the caller must slow down. */
export class Limiter {
  private m = new Map<string, { n: number; t: number }>(); private swept = 0;
  take(key: string, max: number, perSec: number, cost = 1, now = Date.now()): boolean {
    const b = this.m.get(key) ?? { n: max, t: now };
    b.n = Math.min(max, b.n + ((now - b.t) / 1000) * perSec); b.t = now; this.m.set(key, b);
    if (this.m.size > 20_000 && now - this.swept > 60_000) { this.swept = now; for (const [k, v] of this.m) if (now - v.t > 600_000) this.m.delete(k); }
    if (b.n < cost) return false;
    b.n -= cost; return true;
  }
  must(key: string, max: number, perSec: number, cost = 1): void { if (!this.take(key, max, perSec, cost)) throw new Oops(429, 'slow'); }
}
