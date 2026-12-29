import { ArrowsClockwise, CameraRotate, Check, Person, ShieldCheck, SmileyWink, X as XIcon } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SKINS, type Look, type Me } from '@sigilo/core';
import { frame, useCamera, type Side } from '../lib/camera.ts';
import { getLang, L } from '../lib/i18n.ts';
import { awake, buzz, hush, speak } from '../lib/native.ts';
import { api, upload } from '../lib/net.ts';
import { play } from '../lib/sound.ts';
import { back, setView, toast, tryIt, useStore } from '../lib/store.ts';
import type { Scan as Model } from '../scan/format.ts';
import type { View as Shot2 } from '../scan/body.ts';
import type { Shot } from '../scan/head.ts';
import type { Rgb } from '../scan/mesh.ts';
import type { Eyes } from '../scan/vision.ts';
import { BINS, bodyHint, bodyNow, cut, faceHint, faceNow, facePoints, lightOf, LOOKS, served, Spin, type BodyHint, type FaceHint } from '../scan/watch.ts';
import type { Built, Done, Job } from '../scan/work.ts';
import { getScan, primeScan } from '../three/avatar.ts';
import { Doll } from '../ui/Doll.tsx';
import { Bar, Btn, IB, Note, Page, Switch } from '../ui/kit.tsx';
import { NoCam } from '../ui/Qr.tsx';

type Kind = 'head' | 'body';
type Step = { k: 'pick' } | { k: 'load'; what: Kind; at: number } | { k: 'shoot'; what: Kind; eyes: Eyes } | { k: 'work'; what: Kind; at: number } | { k: 'done'; what: Kind; r: Built } | { k: 'fail'; what: Kind; why: string };
const last = (me: Me): { id: string; k: Kind } | null => (me.look.scan ? { id: me.look.scan, k: me.look.scanK ?? 'head' } : ((me.prefs.lastScan as { id: string; k: Kind } | undefined) ?? null));
/** The skin in the palette closest to the one in the scan, so that hands and face match. */
const nearest = (c: Rgb): number => { let k = 0, d = 1e9; SKINS.slice(0, 8).forEach((h, i) => { const v = [1, 3, 5].map((p) => parseInt(h.slice(p, p + 2), 16)), e = 0.3 * (v[0]! - c[0]) ** 2 + 0.59 * (v[1]! - c[1]) ** 2 + 0.11 * (v[2]! - c[2]) ** 2; if (e < d) { d = e; k = i; } }); return k; };

export function Scan(): ReactNode {
  const me = useStore((s) => s.me)!, [st, set] = useState<Step>({ k: 'pick' }), live = useRef(true), eyes = useRef<Eyes | null>(null), w = useRef<Worker | null>(null), old = last(me);
  useEffect(() => { live.current = true; awake(true); return () => { live.current = false; awake(false); eyes.current?.close(); eyes.current = null; w.current?.terminate(); }; }, []);
  const begin = async (what: Kind): Promise<void> => { set({ k: 'load', what, at: 0 }); eyes.current?.close(); eyes.current = null; try { const { eyes: open } = await import('../scan/vision.ts'), e = await open(what, (at) => live.current && set({ k: 'load', what, at })); if (!live.current) { e.close(); return; } eyes.current = e; set({ k: 'shoot', what, eyes: e }); } catch (e) { console.warn(e); if (live.current) set({ k: 'fail', what, why: 'load' }); } };
  const build = async (what: Kind, job: Job): Promise<void> => {
    set({ k: 'work', what, at: 0 }); eyes.current?.close(); eyes.current = null; hush(); w.current?.terminate(); const k = (w.current = new Worker(new URL('../scan/work.ts', import.meta.url), { type: 'module' }));
    const fail = (why: string): void => { k.terminate(); if (live.current) set({ k: 'fail', what, why }); }; k.onerror = (e) => { console.warn(e.message); fail('build'); }; k.onmessage = (e: MessageEvent<Done>) => { const d = e.data; if ('step' in d) set({ k: 'work', what, at: d.step }); else if (d.ok) { k.terminate(); if (live.current) { play('win'); buzz('heavy'); set({ k: 'done', what, r: d.r }); } } else { console.warn(d.why); fail('build'); } };
    k.postMessage(job, job.kind === 'head' ? job.shots.map((s) => s.img.buffer as ArrayBuffer) : job.turn.views.map((v) => v.img.buffer as ArrayBuffer));
  };
  if (st.k === 'shoot') return st.what === 'head' ? <FaceShoot eyes={st.eyes} onBack={() => set({ k: 'pick' })} onDone={async (j) => build('head', { ...j, body: old?.k === 'body' ? await getScan(old.id) : null })} /> : <BodyShoot eyes={st.eyes} onBack={() => set({ k: 'pick' })} onDone={async (views) => build('body', { kind: 'body', turn: { views, head: old?.k === 'head' ? await getScan(old.id) : null } })} />;
  if (st.k === 'done') return <Result me={me} what={st.what} r={st.r} again={() => void begin(st.what)} />;
  const busy = st.k === 'load' || st.k === 'work';
  return <Page over title={L('Entra tú en el mapa', 'Put yourself on the map')} onBack={st.k === 'pick' ? back : () => { w.current?.terminate(); set({ k: 'pick' }); }}>
    {busy ? <div className="scan-wait"><Turning /><h2>{st.k === 'load' ? L('Preparando la cámara', 'Getting the camera ready') : L('Dándote forma', 'Giving you shape')}</h2><Bar k={st.at} /><p className="dim small">{st.k === 'load' ? L('La primera vez se descargan unos 8 MB. Después ya se quedan en el móvil.', 'The first time it downloads about 8 MB. After that they stay on your phone.') : L('Lo hace tu móvil. Las fotos se borran al terminar.', 'Your phone does it. The pictures are deleted when it finishes.')}</p></div>
      : <>{st.k === 'fail' && <Note icon={XIcon} tone="bad">{st.why === 'load' ? L('No he podido preparar el escáner. Comprueba tu conexión y vuelve a intentarlo.', 'The scanner could not start. Check your connection and try again.') : L('No ha salido bien. Repítelo con más luz y un fondo despejado.', 'That did not work. Try again with more light and a clear background.')}</Note>}
        <div className="scan-pick">
          <button type="button" className="scan-card" onClick={() => void begin('head')}><SmileyWink size={46} weight="duotone" /><b>{L('Tu cara', 'Your face')}</b><span>{L('Medio minuto y tú solo. Mueves la cabeza en círculo y sale tu cara sobre la ropa que lleves en el juego.', 'Half a minute, on your own. You move your head in a circle, and your face goes on the clothes you wear in the game.')}</span></button>
          <button type="button" className="scan-card" onClick={() => void begin('body')}><Person size={46} weight="duotone" /><b>{L('Cuerpo entero', 'Whole body')}</b><span>{L('Alguien te graba a unos tres metros mientras das una vuelta. También vale apoyar el móvil.', 'Somebody films you from about three metres while you turn around once. Leaning the phone against something works too.')}</span></button>
        </div>
        {old && <p className="dim small">{old.k === 'head' ? L('Ya tienes tu cara. Si ahora haces el cuerpo, se juntan.', 'You already have your face. If you do the body now, they are joined.') : L('Ya tienes tu cuerpo. Si ahora haces la cara, se ve mucho más nítida.', 'You already have your body. If you do your face now, it looks much sharper.')}</p>}
        <Note icon={ShieldCheck}>{L('Las fotos no salen de tu móvil. Solo se guarda el muñeco en 3D, lo ve quien juega contigo y lo borras cuando quieras.', 'The pictures never leave your phone. Only the 3D figure is saved, it is seen by whoever plays with you, and you can delete it whenever you want.')}</Note></>}
  </Page>;
}
const Turning = (): ReactNode => <svg className="scan-orb" viewBox="0 0 120 120" aria-hidden>{Array.from({ length: 7 }, (_, i) => <ellipse key={i} cx="60" cy="60" rx={Math.abs(Math.cos((i / 7) * Math.PI)) * 46 + 0.5} ry="46" fill="none" stroke="currentColor" strokeWidth="1.4" style={{ animationDelay: `${i * -0.34}s` }} />)}{[-28, 0, 28].map((y) => <ellipse key={y} cx="60" cy={60 + y} rx={Math.sqrt(46 ** 2 - y ** 2)} ry="5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".55" />)}</svg>;

/* ---------- the face ---------- */
const FACE: Record<Exclude<FaceHint, null>, [string, string]> = { none: ['Pon la cara dentro del óvalo', 'Put your face inside the oval'], near: ['Acércate un poco', 'Come a little closer'], far: ['Aléjate un poco', 'Move back a little'], center: ['Centra la cara', 'Centre your face'], eyes: ['Abre los ojos', 'Open your eyes'], mouth: ['Cierra la boca', 'Close your mouth'], dark: ['Falta luz: ponte de cara a una ventana', 'Too dark: face a window'], front: ['Mira de frente', 'Look straight ahead'], turn: ['Mueve la cabeza en círculo, despacio', 'Move your head in a circle, slowly'] };
type FaceJob = Extract<Job, { kind: 'head' }>;
function FaceShoot({ eyes, onBack, onDone }: { eyes: Eyes; onBack: () => void; onDone: (j: FaceJob) => void }): ReactNode {
  const { ref, err } = useCamera('user'), [hint, setHint] = useState<FaceHint>('none'), [got, setGot] = useState(0), dot = useRef<HTMLElement>(null), [ends, setEnds] = useState(false), finish = useRef(() => {});
  useEffect(() => {
    let on = true, over = false, ts = 0, n = 0, light = 120, still = 0; const t0 = performance.now(), best = new Array<{ d: number; c: HTMLCanvasElement; pts: Float32Array; m: number[] } | null>(LOOKS.length).fill(null), tmp = document.createElement('canvas');
    const end = async (): Promise<void> => {
      if (over) return; over = true; on = false; const { FaceLandmarker } = await import('@mediapipe/tasks-vision'), shots: Shot[] = []; for (const b of best) { if (!b) continue; const { width: w, height: h } = b.c, img = b.c.getContext('2d')!.getImageData(0, 0, w, h).data, mw = w >> 1, mh = h >> 1, mask = new Float32Array(mw * mh); const s = eyes.person!.segment(b.c), k = s.confidenceMasks?.[0]; if (k) { const f = k.getAsFloat32Array(); for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) mask[y * mw + x] = f[Math.floor(((y + 0.5) / mh) * k.height) * k.width + Math.floor(((x + 0.5) / mw) * k.width)]!; } s.close(); shots.push({ w, h, pts: b.pts, m: b.m, img, iw: w, ih: h, mask: k ? mask : null, mw, mh }); }
      onDone({ kind: 'head', shots, edges: FaceLandmarker.FACE_LANDMARKS_TESSELATION });
    }; finish.current = () => void end();
    const look = (): void => {
      if (!on) return; const v = ref.current; if (v?.videoWidth && v.readyState >= 2) {
        const now = Math.max(ts + 1, performance.now()), r = eyes.face!.detectForVideo(v, (ts = now)), f = faceNow(r, v.videoWidth, v.videoHeight); if (f && n++ % 6 === 0) light = lightOf(v, [(f.x - 0.12) * v.videoWidth, (f.y - 0.1) * v.videoHeight, 0.24 * v.videoWidth, 0.2 * v.videoHeight], tmp);
        const h = faceHint(f, light, !best[0]); setHint(h); if (dot.current) { dot.current.style.transform = f ? `translate(${Math.max(-1.15, Math.min(1.15, -f.yaw / 33)) * 46}cqw, ${Math.max(-1.15, Math.min(1.15, f.pitch / 16)) * 46}cqw)` : ''; dot.current.style.opacity = f ? '1' : '0'; }
        if (f && (h === 'front' || h === 'turn')) { const { k, d } = served(f), had = best[k]; if (d < 1 && (k === 0 || best[0]) && (!had || d < had.d * 0.7)) { if (k || had || ++still > 3) { best[k] = { d, c: frame(v, 960, had?.c), pts: facePoints(r.faceLandmarks[0]!), m: Array.from(r.facialTransformationMatrixes[0]!.data) }; if (!had) { play('tick'); buzz('light'); setGot((g) => g | (1 << k)); } } } }
        if (best.every(Boolean)) { setTimeout(() => void end(), 250); return; } if (best.filter(Boolean).length >= 6 && performance.now() - t0 > 22_000) setEnds(true);
      } setTimeout(look, 45);
    }; look(); return () => { on = false; };
  }, [eyes]);
  const ticks = useMemo(() => Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2; let k = 1, d = 9; LOOKS.forEach(([y, p], j) => { if (!j) return; const e = Math.abs(Math.atan2(Math.sin(a - Math.atan2(p / 16, -y / 33)), Math.cos(a - Math.atan2(p / 16, -y / 33)))); if (e < d) { d = e; k = j; } }); return { a, k }; }), []);
  if (err) return <Page over title={L('Tu cara', 'Your face')} onBack={onBack}><NoCam err={err} /></Page>;
  return <section className="page over scan"><video ref={ref} className="mirror" playsInline muted /><div className="scan-mask" /><IB tile className="scan-x" icon={XIcon} label={L('Salir', 'Leave')} onClick={onBack} />
    <div className="scan-ring"><svg viewBox="-50 -50 100 100" aria-hidden>{ticks.map(({ a, k }) => <line key={a} x1={Math.cos(a) * 43} y1={Math.sin(a) * 43} x2={Math.cos(a) * (got & (1 << k) ? 49 : 46)} y2={Math.sin(a) * (got & (1 << k) ? 49 : 46)} className={got & (1 << k) ? 'on' : ''} />)}</svg><i ref={dot} /></div>
    <div className="scan-say" role="status"><b>{hint ? L(...FACE[hint]) : ''}</b><Bar k={ones(got) / LOOKS.length} />{ends && <Btn onClick={() => finish.current()}>{L('Con esto vale', 'That is enough')}</Btn>}</div></section>;
}
const ones = (x: number): number => { let n = 0; for (; x; x &= x - 1) n++; return n; };

/* ---------- the body ---------- */
const BODY: Record<Exclude<BodyHint, null>, [string, string]> = { none: ['No veo a nadie de cuerpo entero', 'I cannot see a whole person'], feet: ['No se ven los pies', 'I cannot see the feet'], head: ['No se ve la cabeza', 'I cannot see the head'], near: ['Acércate un poco', 'Get a little closer'], far: ['Aléjate un poco', 'Move back a little'], center: ['Ponle en el centro', 'Put them in the centre'], front: ['Tiene que mirar a la cámara', 'They must look at the camera'], arms: ['Brazos un poco separados del cuerpo', 'Arms a little away from the body'] };
function BodyShoot({ eyes, onBack, onDone }: { eyes: Eyes; onBack: () => void; onDone: (v: Shot2[]) => void }): ReactNode {
  const [side, setSide] = useState<Side>('environment'), { ref, err } = useCamera(side), [hint, setHint] = useState<BodyHint>('none'), [phase, setPhase] = useState<'aim' | 'count' | 'turn'>('aim'), [n, setN] = useState(3), [bins, setBins] = useState<boolean[]>(() => new Array<boolean>(BINS).fill(false)), [ends, setEnds] = useState(false), hand = useRef<SVGLineElement>(null), finish = useRef(() => {});
  useEffect(() => {
    let on = true, over = false, ts = 0, ok = 0, ph: 'aim' | 'count' | 'turn' = 'aim', t0 = 0, said = 0, lastSay = ''; const spin = new Spin(), views = new Array<Shot2 | null>(BINS).fill(null), c = document.createElement('canvas'), tell = (es: string, en: string, gap = 4000): void => { const x = L(es, en); if (x === lastSay && performance.now() - said < gap * 2) return; if (performance.now() - said < gap) return; said = performance.now(); lastSay = x; speak(x, getLang()); };
    const end = (): void => { if (over) return; over = true; on = false; speak(L('Listo, ya está', 'Done, that is it'), getLang()); onDone(views.filter((v) => !!v)); }; finish.current = end; setPhase('aim'); setBins(new Array<boolean>(BINS).fill(false));
    const look = (): void => {
      if (!on) return; const v = ref.current; if (v?.videoWidth && v.readyState >= 2) {
        frame(v, 1280, c); const now = Math.max(ts + 1, performance.now()), r = eyes.pose!.detectForVideo(c, (ts = now)), b = bodyNow(r); try {
          if (ph !== 'turn') { const h = bodyHint(b); setHint(h); ok = h ? 0 : ok + 1; if (ph === 'aim') { if (h) { if (h !== 'none') tell(...BODY[h]); } else if (ok > 6) { ph = 'count'; setPhase('count'); t0 = now; setN(3); said = 0; tell('Quieto. Cuando diga ya, gira despacio sobre ti, como la aguja de un reloj', 'Hold still. When I say go, turn slowly on the spot, like the hand of a clock', 0); } } else { const left = 6 - Math.floor((now - t0) / 1000); if (left <= 3) setN(Math.max(1, left)); if (left <= 0) { ph = 'turn'; setPhase('turn'); t0 = now; play('start'); said = 0; tell('Ya, gira despacio', 'Go, turn slowly', 0); } } }
          else if (b && b.seen > 0.4) {
            const { bin, flip, yaw } = spin.add(b, now), m = r.segmentationMasks?.[0]; if (hand.current) hand.current.style.transform = `rotate(${yaw}rad)`; if (bin != null && m) { const had = views[bin], x = cut(c, c.width, c.height, r, m.getAsFloat32Array(), m.width, m.height, flip, yaw); if (x) { views[bin] = x; if (!had) { play('tick'); setBins(views.map(Boolean)); } } }
            if (Math.abs(spin.speed) > 1.05) { setHint('far'); tell('Más despacio', 'Slower', 3500); } else setHint(null); const q = views.filter(Boolean).length; if (q >= BINS - 1 || (q >= BINS - 3 && spin.turned > 6)) { r.close(); end(); return; } if (q >= 14 && now - t0 > 45_000) setEnds(true); if (now - t0 > 14_000 && q < 6) tell('Sigue girando, siempre hacia el mismo lado', 'Keep turning, always the same way', 9000);
          }
        } finally { r.close(); }
      } setTimeout(look, ph === 'turn' ? 25 : 90);
    }; look(); return () => { on = false; hush(); };
  }, [eyes, side]);
  if (err) return <Page over title={L('Cuerpo entero', 'Whole body')} onBack={onBack}><NoCam err={err} /></Page>;
  const q = bins.filter(Boolean).length; return <section className="page over scan"><video ref={ref} className={side === 'user' ? 'mirror' : ''} playsInline muted /><IB tile className="scan-x" icon={XIcon} label={L('Salir', 'Leave')} onClick={onBack} />{phase === 'aim' && <IB tile className="scan-flip" icon={CameraRotate} label={L('Cambiar de cámara', 'Switch camera')} onClick={() => setSide(side === 'user' ? 'environment' : 'user')} />}
    {phase === 'count' && <div className="scan-count mono" key={n}>{n}</div>}
    <div className="scan-dial"><svg viewBox="-50 -50 100 100" aria-hidden>{bins.map((on, i) => { const a = (i / BINS) * Math.PI * 2 + Math.PI / 2; return <line key={i} x1={Math.cos(a) * 36} y1={Math.sin(a) * 36} x2={Math.cos(a) * 47} y2={Math.sin(a) * 47} className={on ? 'on' : ''} />; })}<line ref={hand} x1="0" y1="0" x2="0" y2="29" className="hand" /></svg></div>
    <div className="scan-say" role="status"><b>{phase === 'count' ? L('Quieto un momento', 'Hold still for a moment') : phase === 'turn' ? (hint === 'far' ? L('Más despacio', 'Slower') : L('Gira despacio sobre ti', 'Turn slowly on the spot')) : hint ? L(...BODY[hint]) : L('Perfecto, no te muevas', 'Perfect, do not move')}</b>{phase === 'turn' && <Bar k={q / BINS} />}{ends && <Btn onClick={() => finish.current()}>{L('Con esto vale', 'That is enough')}</Btn>}</div></section>;
}

/* ---------- the result ---------- */
function Result({ me, what, r, again }: { me: Me; what: Kind; r: Built; again: () => void }): ReactNode {
  const [join, setJoin] = useState(!!r.joined), [close, setClose] = useState(what === 'head'), cur: { scan: Model; file: Uint8Array } = join && r.joined ? r.joined : r, id = useMemo(() => { const x = `prueba-${Math.random().toString(36).slice(2, 10)}`; primeScan(x, cur.scan); return x; }, [cur]);
  const wear = { ...me.look, scan: id, scanK: cur.scan.kind, skin: nearest(r.skin) } as Look, save = async (): Promise<void> => {
    const up = await tryIt(() => upload('scan', cur.file)); if (!up) return; primeScan(up.id, cur.scan); const look = { ...wear, scan: up.id }, prefs = { lastScan: { id: up.id, k: cur.scan.kind } }, m = await tryIt(() => api<Me>('PATCH', '/api/me', { look, prefs })); if (!m) return; setView({ me: m }); toast(L('Ya eres tú en el mapa', 'That is you on the map now')); back();
  };
  return <Page over title={L('Así sales', 'This is you')} onBack={back} foot={<div className="row"><Btn full icon={ArrowsClockwise} onClick={again}>{L('Repetir', 'Again')}</Btn><Btn full kind="main" icon={Check} onClick={save}>{L('Usar este', 'Use this one')}</Btn></div>}>
    <button type="button" className="scan-stage" onClick={() => setClose(!close)} aria-label={L('Acercar o alejar', 'Zoom in or out')}><Doll look={wear} shot={close ? 'head' : 'full'} height="min(56vh, 460px)" /></button>
    {r.joined && <Switch on={join} onChange={setJoin} label={L('Con mi cuerpo escaneado', 'With my scanned body')} help={L('Apágalo para llevar la ropa del juego.', 'Turn it off to wear the clothes from the game.')} />}
    <p className="dim small">{what === 'body' ? L('Para que la cara se vea nítida, escanéala después de cerca. Se juntan solas.', 'For a sharp face, scan it up close afterwards. They join by themselves.') : L('Toca el muñeco para verlo entero y arrástralo para girarlo. Los gorros y las gafas también le valen.', 'Tap the figure to see all of it, and drag to turn it. Hats and glasses fit too.')}</p>
  </Page>;
}
