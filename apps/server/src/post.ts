import { randomBytes } from 'node:crypto';
import { connect as open, type Socket } from 'node:net';
import { connect as secure } from 'node:tls';
import type { Env } from './env.ts';

const b64 = (x: string): string => Buffer.from(x).toString('base64');
/**
 * The only email Sigilo sends is the code for a forgotten password: a few lines of text. For that it speaks
 * SMTP by itself. The address is only used to deliver the message and is not written down anywhere.
 */
export class Post {
  private o: Env['smtp']; private site: string;
  constructor(env: Env) { this.o = env.smtp; this.site = env.url; }
  get on(): boolean { return !!this.o.user && !!this.o.pass; }

  async send(to: string, subject: string, text: string): Promise<void> {
    const { host, port, user, pass } = this.o, from = this.o.from || user, me = new URL(this.site).hostname; if (/[\s<>]/.test(to + from)) throw new Error('address');
    let s: Socket = port === 465 ? secure({ host, port, servername: host }) : open(port, host), got = '', end: Error | null = null, wake = (): void => {};
    const listen = (): void => { s.setTimeout(20_000, () => s.destroy(new Error('timeout'))); s.setEncoding('utf8'); s.on('data', (d) => { got += String(d); wake(); }); s.on('error', (e) => { end ??= e; wake(); }); s.on('close', () => { end ??= new Error('closed'); wake(); }); };
    // An answer can take several lines. The last one has a space after the number.
    const hear = async (want: number): Promise<string> => { for (;;) { const m = /^(?:\d{3}-.*\r\n)*(\d{3})(?: .*)?\r\n/.exec(got); if (m) { got = got.slice(m[0].length); if (Number(m[1]) !== want) throw new Error(`${want} expected, got ${m[1]}`); return m[0]; } if (end) throw end; await new Promise<void>((r) => { wake = r; }); } };
    const say = (x: string, want: number): Promise<string> => { s.write(`${x}\r\n`); return hear(want); };
    listen();
    try {
      await hear(220); const can = await say(`EHLO ${me}`, 250);
      if (port !== 465 && host !== '127.0.0.1') {
        // The password never travels in the clear, and nothing said before the lock counts.
        if (!/STARTTLS/i.test(can)) throw new Error('no TLS'); await say('STARTTLS', 220); s.removeAllListeners(); s.setTimeout(0); s = secure({ socket: s, servername: host }); got = ''; listen(); await say(`EHLO ${me}`, 250);
      }
      await say(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, 235); await say(`MAIL FROM:<${from}>`, 250); await say(`RCPT TO:<${to}>`, 250); await say('DATA', 354);
      const head = [`From: Sigilo <${from}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${randomBytes(12).toString('hex')}@${me}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated'];
      await say(`${head.join('\r\n')}\r\n\r\n${b64(text).replace(/.{76}/g, '$&\r\n')}\r\n.`, 250); s.write('QUIT\r\n');
    } finally { s.end(); setTimeout(() => s.destroy(), 2000).unref(); }
  }
}
