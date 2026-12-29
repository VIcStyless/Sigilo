// Usage: node e2e/modes.mjs <out dir> <mode[:side],...> : one picture of the match screen per mode, and any error it throws.
import { mkdirSync } from 'node:fs';
import { browser, call, guest, HOME, phone } from './lib.mjs';
const [, , out, list] = process.argv; mkdirSync(out, { recursive: true });
const b = await browser(), a = await guest('Prueba Uno', process.env.LANG_APP ?? 'es'), p = await phone(b, { tok: a.tok, lang: process.env.LANG_APP ?? 'es', w: Number(process.env.W ?? 390), h: Number(process.env.H ?? 844), prefs: { theme: process.env.THEME ?? 'night', volume: 0 } });
await p.waitForFunction(() => window.__app.S().live, null, { timeout: 10_000 }); let bad = 0;
for (const it of list.split(',')) {
  const [mode, side = 'any'] = it.split(':'); try {
    const { code } = await call('/api/rooms', { tok: a.tok, body: { mode, area: { kind: 'circle', c: HOME, r: 220 }, cfg: { hideSec: 0, durationMin: 20, creditsStart: 300 }, name: '', bots: 9 } });
    await p.app((A, c) => A.send({ k: 'join', code: c }), code); await p.waitForFunction((c) => window.__app.S().view?.code === c, code, { timeout: 6000 }); await p.app((A, s) => A.act({ k: 'want', side: s === 'any' ? null : s }), side);
    const r = await p.app((A) => A.act({ k: 'start' })); if (!r.ok) throw new Error(`start ${JSON.stringify(r)}`); await p.waitForTimeout(4600); await p.screenshot({ path: `${out}/${mode}-${side}.png` });
    const s = await p.app((A) => { const v = A.S().view; return `${v.phase} ${v.me.team} ${v.me.role} ${v.me.status} mode=${JSON.stringify(v.me.mode).slice(0, 200)} mode2=${JSON.stringify(v.mode2).slice(0, 160)} objs=${[...new Set(v.objs.map((o) => o.k))]}`; }); console.log(it.padEnd(16), s);
  } catch (e) { bad++; console.log(it.padEnd(16), 'FAIL', e.message.split('\n')[0].slice(0, 260)); }
}
await b.close(); console.log('done, failures:', bad, 'console errors:', p.bad.length);
