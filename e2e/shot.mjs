// Usage: node e2e/shot.mjs <url> <out.png> [width] [height] : waits for the title to start with "done".
import { chromium } from 'playwright';
const [, , url, out, w = 1280, h = 900] = process.argv;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: Number(w), height: Number(h) } });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 600)); }); let bad = 0; p.on('pageerror', (e) => { bad++; console.log('pageerror', e.message.slice(0, 800)); });
await p.goto(url); for (let i = 0; i < 100 && !bad && !(await p.title()).startsWith('done'); i++) await p.waitForTimeout(250); console.log(await p.title()); await p.screenshot({ path: out, fullPage: true }); await b.close();
