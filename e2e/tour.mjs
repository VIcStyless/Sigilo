// Usage: node e2e/tour.mjs <out dir> <screens,comma,separated> [width] [height] : one picture per screen.
import { mkdirSync } from 'node:fs';
import { browser, call, guest, phone } from './lib.mjs';
const [, , out, list, w = 390, h = 844] = process.argv, want = list.split(','), theme = process.env.THEME ?? 'night', lang = process.env.LANG_APP ?? 'es'; mkdirSync(out, { recursive: true });
const b = await browser(), a = want[0] === 'welcome' ? null : await guest('Prueba Uno', lang), p = await phone(b, { tok: a?.tok, w, h, lang, scale: Number(process.env.SCALE ?? 1), prefs: { theme } });
const snap = async (n) => { await p.screenshot({ path: `${out}/${n}.png` }); console.log('shot', n); };
for (const s of want) {
  try {
    if (s === 'welcome') { await p.calm(); await snap(s); continue; }
    if (['play', 'chats', 'comms', 'look', 'me'].includes(s)) { await p.app((A, x) => A.home(x), s); if (s === 'play') await p.calm(); else await p.waitForTimeout(1500); await snap(s); continue; }
    await p.app((A, x) => { A.home('me'); A.go(JSON.parse(x)); }, s.startsWith('{') ? s : JSON.stringify({ k: s })); if (s === 'create') await p.calm(); else await p.waitForTimeout(1300); await snap(s.replace(/\W+/g, '_'));
  } catch (e) { console.log('FAIL', s, e.message.slice(0, 300)); }
}
await b.close();
