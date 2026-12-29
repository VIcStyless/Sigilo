// A whole match in the emulator with everything that usually breaks GPS games: the screen off, no coverage, the GPS
// switched off, the app closed and Android killing it. About three minutes.
// Needs an emulator, the test build installed (sh scripts/droid.sh) and a local server on port 8787.
import { dist } from '../../packages/core/src/index.ts';
import { BASE, Phone } from '../../apps/server/test/kit.ts';
import { adb, device, done, fix, MAIN, notes, ok, page, PKG, road, service, sh, shot, sleep, tap } from './droid.ts';

const OUT = process.argv[2] ?? '.', API = 'http://127.0.0.1:8787', t0 = Date.now(), step = (x: string): void => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${x}`);
let at: [number, number] = [BASE[0], BASE[1]], walk = true;
const feed = setInterval(() => { if (walk) at = [at[0], at[1] + 1.2e-5]; void fix(at[0], at[1], 70, walk ? 1.33 : 0); }, 1000); feed.unref();

const net = road(8788, 8787); await adb('reverse', 'tcp:8787', 'tcp:8788'); await sh('svc power stayon false; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; settings put system screen_off_timeout 600000; cmd location set-location-enabled true');
await sh(`am force-stop ${PKG}`); await sh(`pm clear ${PKG}`); await sh(`cmd locale set-app-locales ${PKG} --locales es-ES`); await fix(at[0], at[1]); await sleep(2500); await sh(`am start -W -n ${MAIN}`);
let d = await device(), p = await page(d);

step('account'); await p.getByRole('button', { name: 'Jugar', exact: true }).click(); await p.getByLabel('Nombre').fill('Droide'); await p.getByLabel('Año de nacimiento').fill('2000'); await p.getByRole('button', { name: 'Crear jugador' }).click(); await p.getByRole('button', { name: 'Lo tengo' }).click();
const h = await new Phone(API, 'Vega').signup(), c = await new Phone(API, 'Olmo').signup(); await h.live(); await c.live();
const { code } = await h.ok('POST', '/api/rooms', { mode: 'classic', area: { kind: 'circle', c: BASE, r: 220 }, cfg: { hideSec: 0, durationMin: 30, pingSec: 60 }, name: 'Prueba' }); await h.join(code); await c.join(code); const near = setInterval(() => { h.at(20); c.at(-150); }, 2000); near.unref();

step('link'); await sh(`am start -W -a android.intent.action.VIEW -d "io.github.vicstyless.sigilo://j/${code}" ${PKG}`); await h.until(() => h.v!.players.length === 3, 15_000); ok(true, 'a link opens the app in the match'); const me = () => h.v!.players.find((x) => x.name === 'Droide')!, gap = (): number => (me().at ? Math.round(dist(me().at!, at)) : 9999);
await p.getByText('Sigilo necesita tu ubicación').waitFor(); await shot(`${OUT}/b1.png`); ok(await service() === 'none', 'nothing runs before asking'); await p.getByRole('button', { name: 'Continuar' }).click(); await tap(/permission_allow_foreground_only/); await sleep(3500);
ok(await service() === 'true', 'the service runs in the foreground', await service()); await p.getByRole('button', { name: 'Permitir', exact: true }).click(); await tap(/permission_allow_button/); await sleep(1500); await shot(`${OUT}/b2.png`); ok((await notes()).length === 1, 'one notification', await notes());

step('start'); await h.act({ k: 'want', side: 'hider' }); await c.act({ k: 'want', side: 'hunter' }); await p.getByRole('button', { name: 'Esconderme' }).click(); await p.getByRole('button', { name: 'Estoy listo' }).click(); await h.until(() => me().ready, 5000); console.log('start', await h.act({ k: 'start' }));
await h.until(() => h.v!.phase === 'playing', 8000); await sleep(6000); await shot(`${OUT}/b3.png`); ok(me().team === 'hider' && gap() < 15, 'a teammate sees where it is', { team: me().team, gap: gap(), q: me().q });

step('screen off'); await d.close(); await sh('input keyevent KEYCODE_SLEEP'); await sleep(40_000); ok(/Asleep|Dozing/.test(await sh('dumpsys power | grep mWakefulness=')), 'the phone sleeps'); ok(gap() < 20 && me().q === 'good', 'and is still followed', { gap: gap(), q: me().q, notes: await notes() });

step('no coverage'); net.on = false; const was = me().at!, from = at; await sleep(33_000); console.log('  meanwhile', { gap: gap(), q: me().q, online: me().online }); ok(dist(was, me().at ?? was) < 12, 'nothing gets through'); net.on = true; await sleep(9000); ok(gap() < 15 && me().q === 'good', 'catches up when coverage returns', { gap: gap(), q: me().q, walked: Math.round(dist(from, at)) });

step('GPS switched off'); await sh('cmd location set-location-enabled false'); await sleep(8000); ok((await notes()).join().includes('Enciende la ubicación'), 'says that the location is off', await notes()); await sh('cmd location set-location-enabled true'); await sleep(9000); ok(gap() < 20, 'and goes on by itself when it is back', { gap: gap(), q: me().q });

step('app closed from the list'); await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; input keyevent KEYCODE_HOME'); const task = /taskId=(\d+)[^\n]*sigilo/.exec(await sh('am stack list'))?.[1]; console.log('  task', task, await sh(`am stack remove ${task}`)); await sleep(12_000); ok(!(await sh('am stack list')).includes('sigilo'), 'the app is gone'); ok(await service() === 'true' && gap() < 20, 'and the match goes on', { service: await service(), gap: gap() });

step('back in'); await sh(`am start -W -n ${MAIN}`); await sleep(5000); d = await device(); p = await page(d); ok(await p.getByText(/Cuando seas presa|ping/i).first().isVisible().catch(() => false), 'the match is on screen again'); await shot(`${OUT}/b4.png`);

step('Android kills it'); await d.close(); await sh('input keyevent KEYCODE_HOME'); await sleep(1500); await adb('root').catch(() => ''); await sleep(2500); await adb('reverse', 'tcp:8787', 'tcp:8788'); const pid = await sh(`pidof ${PKG}`); await sh(`kill -9 ${pid}`); await sleep(9000);
const again = await service(), asks = (await notes()).join(); ok(again === 'true' || asks.includes('La partida sigue'), 'it comes back, or asks the player to', { again, asks, pid, now: await sh(`pidof ${PKG}`) }); await sh(`am start -W -n ${MAIN}`); await sleep(7000); ok((await service()) === 'true' && gap() < 15, 'and with one tap all is as before', { service: await service(), gap: gap(), notes: await notes() });

step('end'); await sh('input keyevent KEYCODE_HOME'); await sleep(1500); await h.act({ k: 'end' }); await sleep(9000); ok(await service() === 'none', 'the service leaves with the match', { s: await service(), notes: await notes() });
await sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard'); await sh(`am start -W -n ${MAIN}`); await sleep(2500); await shot(`${OUT}/b5.png`); clearInterval(feed); clearInterval(near); h.bye(); c.bye(); done();
