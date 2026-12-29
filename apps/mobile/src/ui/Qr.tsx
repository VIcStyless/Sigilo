import { CameraSlash } from '@phosphor-icons/react';
import jsQR from 'jsqr';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { encode } from 'uqr';
import { L } from '../lib/i18n.ts';
import { buzz } from '../lib/native.ts';
import { play } from '../lib/sound.ts';
import { Empty, Sheet } from './kit.tsx';

/** Dark on light whatever the theme: many readers fail with inverted codes. */
export function Qr({ x, size = 220 }: { x: string; size?: number }): ReactNode {
  const { d, n } = useMemo(() => { const q = encode(x, { ecc: 'M', border: 2 }); let d = ''; q.data.forEach((r, y) => r.forEach((on, i) => { if (on) d += `M${i} ${y}h1v1h-1z`; })); return { d, n: q.size }; }, [x]);
  return <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={L('Código QR', 'QR code')} style={{ background: '#f6f4ea', maxWidth: '100%', height: 'auto' }}><path d={d} fill="#0a100e" /></svg>;
}
export type CamErr = 'denied' | 'none';
export async function openCamera(facing: 'environment' | 'user', w = 1280, h = 720): Promise<MediaStream> { return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: w }, height: { ideal: h } } }); }
export const NoCam = ({ err }: { err: CamErr }): ReactNode => <Empty icon={CameraSlash} title={err === 'denied' ? L('Sigilo no puede usar la cámara', 'Sigilo cannot use the camera') : L('No encuentro ninguna cámara', 'I cannot find a camera')}>{err === 'denied' ? L('Dale permiso en los ajustes del móvil y vuelve a intentarlo.', 'Allow it in your phone settings and try again.') : null}</Empty>;
/** Reads codes until `onRead` accepts one. */
export function QrReader({ onRead }: { onRead: (x: string) => boolean | Promise<boolean> }): ReactNode {
  const v = useRef<HTMLVideoElement>(null), cb = useRef(onRead), [err, setErr] = useState<CamErr | null>(null); cb.current = onRead;
  useEffect(() => {
    let on = true, st: MediaStream | null = null, last = '', at = 0; const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true })!;
    const Native = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector, det = Native ? new Native({ formats: ['qr_code'] }) : null;
    const look = async (): Promise<void> => {
      const e = v.current; if (!on || !e) return; let x: string | undefined;
      if (e.videoWidth) { if (det) x = (await det.detect(e).catch(() => []))[0]?.rawValue; else { const k = Math.min(1, 640 / e.videoWidth); cv.width = e.videoWidth * k; cv.height = e.videoHeight * k; cx.drawImage(e, 0, 0, cv.width, cv.height); const d = cx.getImageData(0, 0, cv.width, cv.height); x = jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' })?.data; } }
      if (x && (x !== last || Date.now() - at > 2500)) { last = x; at = Date.now(); buzz('light'); play('tick'); if (await cb.current(x)) { on = false; return; } } setTimeout(() => void look(), 160);
    };
    openCamera('environment').then((s) => { if (!on) { s.getTracks().forEach((t) => t.stop()); return; } st = s; v.current!.srcObject = s; void v.current!.play(); void look(); }, (e: Error) => setErr(e.name === 'NotAllowedError' ? 'denied' : 'none'));
    return () => { on = false; st?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return err ? <NoCam err={err} /> : <div className="reader"><video ref={v} playsInline muted /><i /></div>;
}
export const QrSheet = ({ title, onRead, onClose }: { title: string; onRead: (x: string) => boolean | Promise<boolean>; onClose: () => void }): ReactNode => <Sheet title={title} onClose={onClose}><QrReader onRead={onRead} /></Sheet>;
