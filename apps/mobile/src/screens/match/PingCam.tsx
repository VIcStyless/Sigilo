import { Camera, CameraSlash, CheckCircle, CircleNotch } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { appliesTo, type Shots, type View } from '@sigilo/core';
import { useTick } from '../../game/hooks.ts';
import { colorOf } from '../../game/world.ts';
import { frame, jpeg, peek, useCamera, type Side } from '../../lib/camera.ts';
import { L } from '../../lib/i18n.ts';
import { buzz } from '../../lib/native.ts';
import { usePov } from '../../lib/pov.ts';
import { act, upload } from '../../lib/net.ts';
import { play } from '../../lib/sound.ts';
import { matchNow, toast, useStore, type ShotIn } from '../../lib/store.ts';
import { stage } from '../../map/host.ts';
import { ask, Btn, Note, Switch } from '../../ui/kit.tsx';
import { Shot, ShotView, type ShotRow } from '../../ui/Shots.tsx';
import { doAct } from './act.ts';

type Which = Exclude<View['cfg']['pingCam'], 'off'>;
const SIDES: Record<Which, Side[]> = { back: ['environment'], front: ['user'], both: ['environment', 'user'] };
const named = (w: Which): string => (w === 'both' ? L('las dos cámaras', 'both cameras') : w === 'front' ? L('la cámara delantera', 'the front camera') : L('la cámara trasera', 'the rear camera'));
const wanted = (v: View): Which | null => (v.cfg.pingCam !== 'off' && appliesTo('pingCam', v.mode) ? v.cfg.pingCam : null);

/* ---------- agreeing to it ---------- */
/** Opens each camera for a moment, so that the system asks for permission now and not in the middle of a chase. */
async function agree(w: Which): Promise<boolean> {
  for (const s of SIDES[w]) if (!(await peek(s, 160, 0.4))) { toast(L('No puedo abrir la cámara. Revisa el permiso o juega sin fotos.', 'I cannot open the camera. Check the permission or play without photos.'), 'warn'); return false; } return doAct({ k: 'pingcam', on: true });
}
const mine = (v: View) => v.players.find((p) => p.id === v.me.id), asked = (v: View): Which | null => { const w = wanted(v), p = mine(v); return w && p && p.want !== 'watch' && !p.referee && !p.remote ? w : null; };
export function PingCamRow({ v }: { v: View }): ReactNode {
  const w = asked(v), yes = mine(v)?.cam, [busy, setBusy] = useState(false); if (!w) return null; const go = async (on: boolean): Promise<void> => { setBusy(true); if (on) await agree(w); else await doAct({ k: 'pingcam', on: false }); setBusy(false); };
  if (yes != null) return <Switch on={yes} disabled={busy} label={L('Fotos en mis pings', 'Photos on my pings')} help={yes ? L(`Con ${named(w)}. Te avisa 5 segundos antes.`, `With ${named(w)}. You get a 5 second warning.`) : L('Tus pings salen sin foto.', 'Your pings go without a photo.')} onChange={go} />;
  return <Note icon={Camera}><p>{L(`Aquí cada ping lleva una foto de ${named(w)}. Solo la ve quien recibe tu ping, avisa 5 segundos antes y puedes saltártela.`, `Here every ping carries a photo from ${named(w)}. Only whoever gets your ping sees it, you get a 5 second warning and you can skip it.`)}</p><div className="row g6" style={{ marginTop: 8 }}><Btn size="sm" kind="main" onClick={() => go(true)}>{L('De acuerdo', 'I agree')}</Btn><Btn size="sm" onClick={() => go(false)}>{L('Sin fotos', 'No photos')}</Btn></div></Note>;
}
/** Nobody starts without having said yes or no. */
export async function answerCam(v: View): Promise<void> {
  const w = asked(v); if (!w || mine(v)?.cam != null) return;
  if (await ask({ title: L('¿Fotos en tus pings?', 'Photos on your pings?'), text: L(`Cada ping llevaría una foto de ${named(w)}. Solo la ve quien lo recibe, y siempre avisa antes.`, `Every ping would carry a photo from ${named(w)}. Only whoever gets it sees it, and you are always warned first.`), ok: L('Sí', 'Yes'), no: L('Sin fotos', 'No photos') })) { if (await agree(w)) return; } await act({ k: 'pingcam', on: false });
}

/* ---------- taking it ---------- */
interface Plan { t: number; fire: number }
interface Done { urls: string[]; state: 'send' | 'ok' | 'bad' }
/** The last ping already dealt with. It outlives the screen: a ping that went out in pocket mode does not ask for its photo when you take the phone out. */
const over = { current: 0 };
/** Warns, shows what is about to be sent and always lets you say no. A photo never goes out without this. */
export function PingCam({ v }: { v: View }): ReactNode {
  const w = wanted(v), now = useTick(150), clock = performance.now(), [plan, setPlan] = useState<Plan | null>(null), [done, setDone] = useState<Done | null>(null), [busy, setBusy] = useState(false), pocket = useStore((s) => s.pocket), snap = v.me.snap, shot = v.me.shot, sides = w ? SIDES[w] : [], same = (a: number, b: number): boolean => Math.abs(a - b) < 4000;
  // While the other camera is recording, this one only opens for the photo: a preview would cost six seconds of film.
  const film = usePov((s) => !!s.rec && s.rec.side !== sides[0]), { ref, live, err } = useCamera(sides[0] ?? 'environment', { on: !film && (!!plan || (busy && !done)), w: 1280, h: 960 }), left = plan ? plan.fire - clock : 0;
  useEffect(() => {
    if (!w || busy || pocket || document.visibilityState !== 'visible') { if (pocket) { if (snap) over.current = snap.t; if (plan) setPlan(null); } return; }
    if (plan) {
      const off = !snap && !same(shot, plan.t); // somebody delayed the ping, or an item hides me now
      if ((off && left > 0) || left < -6000) { setPlan(null); return; } if (left <= 0 && snap && !same(over.current, snap.t)) void shoot(snap.t); return;
    }
    if (snap && !same(over.current, snap.t)) { setPlan({ t: snap.t, fire: clock + 5000 }); buzz('double'); } // no warning was possible in time: it comes now
    else if (shot && !v.paused && shot - now < 5200 && shot - now > 0 && !same(over.current, shot)) { setPlan({ t: shot, fire: clock + shot - now }); buzz('double'); play('tick'); }
  });
  const skip = (): void => { if (plan) over.current = plan.t; setPlan(null); if (snap) void act({ k: 'snap', t: snap.t }); toast(L('Este ping sale sin foto', 'This ping goes without a photo')); };
  const shoot = async (t: number): Promise<void> => {
    over.current = t; setBusy(true); setPlan(null); const got: [Side, Blob][] = [], urls: string[] = [];
    try {
      for (const [i, s] of sides.entries()) { const e = ref.current, b = i === 0 && e?.videoWidth ? await jpeg(frame(e, 900), 0.68) : await peek(s, 900, 0.68); if (b) { got.push([s, b]); urls.push(URL.createObjectURL(b)); setDone({ urls: [...urls], state: 'send' }); buzz('light'); } }
      const cam: Shots = {}; for (const [s, b] of got) for (let i = 0; i < 4; i++) try { cam[s === 'user' ? 'front' : 'back'] = (await upload('snap', b)).id; break; } catch { await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
      const r = await act({ k: 'snap', t, ...cam }), ok = r.ok && !!(cam.back ?? cam.front); if (!got.length || !ok) toast(L('La foto no ha salido. Tu ping va sin ella.', 'The photo did not go out. Your ping goes without it.'), 'warn'); setDone(got.length ? { urls, state: ok ? 'ok' : 'bad' } : null);
    } finally { setBusy(false); setTimeout(() => { setDone(null); urls.forEach((u) => URL.revokeObjectURL(u)); }, 2600); }
  };
  if (!w || (!plan && !busy && !done)) return null;
  return <div className="shot-ask" role="status"><div className="view">{done ? done.urls.map((u, i) => <img key={u} className={i ? 'in' : ''} src={u} alt="" />) : null}<video ref={ref} playsInline muted style={done ? { display: 'none' } : undefined} className={sides[0] === 'user' ? 'flip' : ''} />{!done && !live && <span className="shot-gone">{err ? <CameraSlash size={26} /> : film ? <Camera size={30} weight="duotone" /> : <CircleNotch size={24} className="spin" />}</span>}</div>
    <div className="grow">{plan ? <><b className="disp">{L('Foto en', 'Photo in')} <span className="mono">{Math.max(0, Math.ceil(left / 1000))}</span></b><small>{L(`Con ${named(w)}. La verá quien reciba este ping.`, `With ${named(w)}. Whoever gets this ping will see it.`)}</small><Btn size="sm" onClick={skip}>{L('Esta vez no', 'Not this time')}</Btn></> : <><b className="disp row g6">{done?.state === 'ok' ? <CheckCircle size={20} weight="fill" className="good" /> : <CircleNotch size={18} className="spin" />}{done?.state === 'ok' ? L('Enviada', 'Sent') : done && done.urls.length < sides.length ? L('Ahora la delantera', 'Now the front one') : L('Enviando', 'Sending')}</b><small>{L('Tu ping lleva esta foto.', 'Your ping carries this photo.')}</small></>}</div></div>;
}

/* ---------- receiving them ---------- */
/** Newest first: what arrived while playing plus whatever the map is showing right now. */
export function useShots(v: View): ShotRow[] {
  const l = useStore((s) => s.shots), now = matchNow(), ago = (t: number): string => { const s = Math.max(0, Math.round((now - t) / 1000)); return s < 60 ? L(`Hace ${s} s`, `${s} s ago`) : L(`Hace ${Math.round(s / 60)} min`, `${Math.round(s / 60)} min ago`); }, all = new Map<string, ShotIn>(l.map((s) => [s.ping, s])); for (const q of v.pings) if (q.cam && !all.has(q.id)) all.set(q.id, { ping: q.id, t: q.t, cam: q.cam, ...(q.who && { who: q.who }) });
  return [...all.values()].sort((a, b) => b.t - a.t).map((s) => { const p = v.players.find((q) => q.id === s.who), here = v.pings.find((q) => q.id === s.ping); return { key: s.ping, cam: s.cam, name: p?.name ?? L('Alguien', 'Someone'), sub: ago(s.t), ...(p && { color: colorOf(v, p), who: p.id }), ...(here && { go: () => { stage()?.setFollow(false); stage()?.goTo(here.at, 18); } }) }; });
}
/** The latest photos drop in for a few seconds. */
export function ShotCards({ v, onOpen }: { v: View; onOpen: (key: string) => void }): ReactNode {
  useTick(500); const now = matchNow(), l = useStore((s) => s.shots).filter((s) => now - s.at < 9000).slice(-3).reverse(); return l.length ? <div className="shot-cards">{l.map((s) => { const p = v.players.find((q) => q.id === s.who); return <Shot key={s.ping} cam={s.cam} name={p?.name} color={p && colorOf(v, p)} onClick={() => onOpen(s.ping)} />; })}</div> : null;
}
export const ShotsScreen = ({ v, first, onClose }: { v: View; first?: string | undefined; onClose: () => void }): ReactNode => { useTick(1000); const l = useShots(v).map((s) => (s.go ? { ...s, go: () => { s.go!(); onClose(); } } : s)); return <ShotView list={l} first={first} onClose={onClose} goLabel={L('Ver en el mapa', 'Show on the map')} />; };
