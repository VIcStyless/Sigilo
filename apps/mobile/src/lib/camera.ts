import { useEffect, useRef, useState } from 'react';

/**
 * One camera for the whole app. Most phones open a single camera, once, and several things may want it
 * during a match: augmented reality, the live view, the recording or the photo of a ping. They all ask
 * here. Those who want the same side share the picture; when somebody needs the other side for a
 * moment, the rest wait and get theirs back afterwards.
 */
export type Side = 'environment' | 'user';
export type CamErr = 'denied' | 'none';
interface Holder { side: Side; w: number; h: number; has: MediaStream | null; give: (s: MediaStream | null) => void; fail: (e: CamErr) => void }
const holders: Holder[] = []; let open: { side: Side; stream: MediaStream; w: number } | null = null, line: Promise<void> = Promise.resolve();
const shut = (): void => { open?.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }); open = null; }, tell = (h: Holder, s: MediaStream | null): void => { if (h.has !== s) { h.has = s; h.give(s); } };
async function settle(): Promise<void> {
  const top = holders.at(-1); if (open && (open.side !== top?.side || open.stream.getVideoTracks()[0]?.readyState !== 'live')) { shut(); for (const h of holders) tell(h, null); } if (!top) return;
  const same = holders.filter((h) => h.side === top.side), w = Math.max(...same.map((h) => h.w)), h = Math.max(...same.map((x) => x.h));
  if (!open) try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: top.side }, width: { ideal: w }, height: { ideal: h } } }); open = { side: top.side, stream, w }; const t = stream.getVideoTracks()[0]; if (t) t.onended = () => queue();
  } catch (e) { const why: CamErr = (e as Error).name === 'NotAllowedError' ? 'denied' : 'none'; for (const x of same) { holders.splice(holders.indexOf(x), 1); x.fail(why); } return settle(); }
  else if (w > open.w) { open.w = w; await open.stream.getVideoTracks()[0]?.applyConstraints({ width: { ideal: w }, height: { ideal: h } }).catch(() => {}); }
  for (const x of holders) tell(x, open && x.side === open.side ? open.stream : null);
}
const queue = (): void => { line = line.then(settle, settle); };
/** Asks for a camera until the returned function is called. `give` gets null while somebody else has it. */
export function hold(side: Side, give: Holder['give'], fail: Holder['fail'], w = 1280, h = 720): () => void { const me: Holder = { side, w, h, has: null, give, fail }; holders.push(me); queue(); return () => { const i = holders.indexOf(me); if (i >= 0) { holders.splice(i, 1); queue(); } }; }
// Coming back from another app, some systems have already closed the camera.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && holders.length) queue(); });

/** Shows a camera on a video element while the component is on screen. */
export function useCamera(side: Side, o: { on?: boolean; w?: number; h?: number } = {}): { ref: React.RefObject<HTMLVideoElement | null>; err: CamErr | null; live: boolean; stream: MediaStream | null } {
  const ref = useRef<HTMLVideoElement>(null), [err, setErr] = useState<CamErr | null>(null), [stream, setStream] = useState<MediaStream | null>(null), { on = true, w, h } = o;
  useEffect(() => { if (!on) return; setErr(null); const off = hold(side, setStream, setErr, w, h); return () => { off(); setStream(null); }; }, [side, on, w, h]);
  useEffect(() => { const v = ref.current; if (!v) return; v.srcObject = stream; if (stream) void v.play().catch(() => {}); }, [stream]); return { ref, err, live: !!stream, stream };
}
/** The picture on a video, no longer than `max` pixels on its long side. */
export function frame(v: HTMLVideoElement, max: number, c: HTMLCanvasElement = document.createElement('canvas')): HTMLCanvasElement { const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0, c.width, c.height); return c; }
export const jpeg = (c: HTMLCanvasElement, q = 0.8): Promise<Blob | null> => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
/** One picture from one side, borrowing the camera for as little as possible. Null when there is no way. */
export function peek(side: Side, max = 960, q = 0.72): Promise<Blob | null> {
  return new Promise((done) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; let over = false; const end = (b: Blob | null): void => { if (over) return; over = true; clearTimeout(t); off(); v.srcObject = null; done(b); }, t = setTimeout(() => end(null), 6000);
    const off = hold(side, (s) => { if (!s || over) return; v.srcObject = s; void v.play().catch(() => {}); const look = (n: number): void => { if (over) return; if (!v.videoWidth || n < 6) { setTimeout(() => look(v.videoWidth ? n + 1 : n), 70); return; } /* a few frames, for the light to settle */ void jpeg(frame(v, max), q).then(end); }; look(0); }, () => end(null));
  });
}
