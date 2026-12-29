// What the published web needs besides the game: the privacy pages, the worker that opens the app with
// no connection, and compressed copies of every text file (WEB=1). For the phone apps (NATIVE=1) none
// of that travels inside, and the scan models are fetched from the server when someone scans.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import type { Plugin } from 'vite';
import { POLICY, REPO, UPDATED } from '../src/privacy.ts';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export function privacyPage(i: 0 | 1): string {
  const t = i === 0 ? { lang: 'es', title: 'Privacidad de Sigilo', lead: 'Qué guarda Sigilo, para qué, cuánto tiempo y cómo borrarlo.', upd: 'Última actualización', other: '<a href="/privacy.html" lang="en" hreflang="en">English</a>', home: 'Abrir Sigilo', code: 'Ver el código' } : { lang: 'en', title: 'Sigilo privacy', lead: 'What Sigilo stores, what for, for how long and how to delete it.', upd: 'Last updated', other: '<a href="/privacidad.html" lang="es" hreflang="es">Español</a>', home: 'Open Sigilo', code: 'See the code' };
  return `<!doctype html>
<html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t.title}</title><meta name="description" content="${t.lead}"><meta name="theme-color" content="#0a100e"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>:root{color-scheme:dark;--bg:#0a100e;--text:#edebe0;--dim:#a9b9b0;--line:#263630;--lime:#c6ff3d}@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f2efe2;--text:#141b17;--dim:#3f4b44;--line:#d2ccb6;--lime:#3f6d00}}body{margin:0;background:var(--bg);color:var(--text);font:400 1.0625rem/1.6 system-ui,sans-serif}main{max-width:40rem;margin:0 auto;padding:2rem 1.25rem 4rem}header,footer{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;align-items:center;justify-content:space-between}h1{font-size:1.875rem;line-height:1.15;margin:2.5rem 0 .75rem;text-wrap:balance}h2{font-size:1.1875rem;line-height:1.25;margin:0 0 .5rem}section{border-top:1px solid var(--line);padding:1.5rem 0 .75rem;scroll-margin-top:1rem}p{margin:0 0 .75rem;text-wrap:pretty}.dim{color:var(--dim)}a{color:var(--lime)}footer{border-top:1px solid var(--line);padding-top:1.5rem;margin-top:.75rem}</style></head>
<body><main><header><a href="/">${t.home}</a>${t.other}</header><h1>${t.title}</h1><p class="dim">${t.lead}</p>
${POLICY.map((s) => `<section id="${s.id}"><h2>${esc(s.h[i])}</h2>${s.p.map((p) => `<p>${esc(p[i])}</p>`).join('')}</section>`).join('\n')}
<footer><span class="dim">${t.upd}: ${UPDATED[i]}</span><a href="${REPO}">${t.code}</a></footer></main></body></html>
`;
}

const PAGES: Record<string, () => string> = { 'privacidad.html': () => privacyPage(0), 'privacy.html': () => privacyPage(1) };
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(join(d, f.name)) : [join(d, f.name)]));

export function web(): Plugin {
  const native = process.env.NATIVE === '1', small = process.env.WEB === '1'; let out = 'dist', root = '.';
  return {
    name: 'sigilo-web',
    // Every icon brings six thicknesses and the app draws four.
    transform(code, id) { return /@phosphor-icons\/react\/dist\/defs\//.test(id) ? { code: code.replace(/ {2}\[\n {4}"(?:light|thin)",[\s\S]*?\n {2}\],?\n(?= {2}\[|\]\);)/g, ''), map: null } : null; },
    configResolved(c) { out = join(c.root, c.build.outDir); root = c.root; },
    configureServer(s) { s.middlewares.use((q, r, next) => { const page = PAGES[(q.url ?? '').split('?')[0]!.slice(1)]; if (!page) { next(); return; } r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(page()); }); },
    generateBundle(_, bundle) {
      if (native) return;
      for (const [fileName, page] of Object.entries(PAGES)) this.emitFile({ type: 'asset', fileName, source: page() });
      // Everything the first screen needs, and every other screen. Letters from alphabets the app does not use stay out.
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map') && !/vision/.test(f) && !(f.endsWith('.woff2') && !/-latin(-ext)?-/.test(f)) && !f.endsWith('.woff')).sort(), list = ['/', '/icon.svg', '/icon-192.png', '/manifest.webmanifest', ...files.map((f) => `/${f}`)];
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(join(root, 'src/sw.js'), 'utf8').replace("'__FILES__'", JSON.stringify(list)).replace('__BUILD__', `${Date.now().toString(36)}-${createHash('sha256').update(list.join()).digest('hex').slice(0, 8)}`) });
    },
    closeBundle() {
      if (native) { rmSync(join(out, 'models'), { recursive: true, force: true }); rmSync(join(out, 'og.png'), { force: true }); return; }
      if (small) for (const f of walk(out)) if (/\.(js|css|html|svg|json|webmanifest|txt)$/.test(f) && !f.includes(`${join(out, 'models')}`) && statSync(f).size > 900) writeFileSync(`${f}.br`, brotliCompressSync(readFileSync(f), { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22 } }));
    },
  };
}
