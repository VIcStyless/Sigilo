import type { FastifyInstance } from 'fastify';
import { token } from './util.ts';

/**
 * Some hosts put the machine to sleep when nobody is connected. A match with every phone in a pocket looks
 * just like that: positions arrive in short requests. While there is one, the server keeps a connection to
 * itself through its own front door, so it counts as somebody.
 */
export class Awake {
  private key = token(); private url: () => string; private ctl: AbortController | null = null; private timer: NodeJS.Timeout; open = 0;
  constructor(web: FastifyInstance, url: () => string, live: () => boolean, on: boolean, every = 10_000) {
    this.url = url;
    web.get('/api/awake', (r, res) => {
      if (r.headers['x-awake'] !== this.key) return res.code(404).send({ e: 'missing' });
      void res.hijack(); const s = res.raw; s.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); s.write('.'); this.open++; const beat = setInterval(() => s.write('.'), 20_000); s.on('close', () => { clearInterval(beat); this.open--; });
    });
    this.timer = setInterval(() => { const want = live(); if (want && !this.ctl) void this.hold(); else if (!want) this.let(); }, every); this.timer.unref(); if (!on) clearInterval(this.timer);
  }
  private let(): void { this.ctl?.abort(); this.ctl = null; }
  private async hold(): Promise<void> {
    const c = (this.ctl = new AbortController());
    try { const r = await fetch(`${this.url()}/api/awake`, { headers: { 'x-awake': this.key }, signal: c.signal }); if (r.body) for await (const _ of r.body) if (c.signal.aborted) break; } catch { /* it tries again on the next turn */ }
    if (this.ctl === c) this.ctl = null;
  }
  stop(): void { clearInterval(this.timer); this.let(); }
}
