import { build } from './app.ts';
import { Db } from './db.ts';
import { env } from './env.ts';
import { Users } from './users.ts';

const cfg = env(), [cmd, ...args] = process.argv.slice(2);
if (cmd === 'grant') {
  // node server.js grant admin "Nombre#ABCD"
  const db = new Db(cfg.data), users = new Users(db), u = users.byTag(args[1] ?? ''), role = args[0] === 'admin' || args[0] === 'mod' ? args[0] : null;
  if (!u) { console.error('No encuentro esa cuenta. Escríbela así: Nombre#ABCD'); process.exit(1); }
  users.patch(u, { role }); console.log(`${u.name}#${u.tag}: ${role ?? 'sin rol'}. Reinicia el servidor para que lo vea.`); db.close();
} else {
  const app = await build(cfg); await app.web.listen({ port: cfg.port, host: cfg.host });
  console.log(`Sigilo ${cfg.version} en ${cfg.url} · IA ${app.ai.on ? 'activa' : 'sin clave'} · correo ${app.auth.post.on ? 'activo' : 'sin configurar'}`);
  let going = false; const bye = (): void => { if (going) return; going = true; void app.stop().finally(() => process.exit(0)); setTimeout(() => process.exit(1), 8000).unref(); };
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
  process.on('unhandledRejection', (e) => console.error('unhandled', e)); process.on('uncaughtException', (e) => console.error('uncaught', e));
}
