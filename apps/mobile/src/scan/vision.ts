import type { FaceLandmarker, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision';
import { SERVER } from '../lib/net.ts';

/** Vision models for the scan. They come from our own server, once, and run on the phone. */
const BASE = `${SERVER}/models/v1`, SIZE = { 'vision_wasm_internal.wasm': 13_793_926, 'face.task': 3_758_596, 'pose.task': 5_777_746, 'person.tflite': 249_537 } as const;
type Name = keyof typeof SIZE; const got = new Map<Name, Promise<Uint8Array>>();
async function load(n: Name, seen: (bytes: number) => void): Promise<Uint8Array> {
  const r = await fetch(`${BASE}/${n}`); if (!r.ok || !r.body) throw new Error(`model ${n}: ${r.status}`); const out = new Uint8Array(SIZE[n]), rd = r.body.getReader(); let o = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (o + value.length > out.length) throw new Error(`model ${n}: size`); out.set(value, o); o += value.length; seen(o); } if (o !== out.length) throw new Error(`model ${n}: cut`); return out;
}
async function files(names: Name[], tell: (k: number) => void): Promise<Uint8Array[]> {
  const all = names.reduce((a, n) => a + SIZE[n], 0), at = new Map<Name, number>(); return Promise.all(names.map((n) => { let p = got.get(n); if (!p) { p = load(n, (b) => { at.set(n, b); tell([...at.values()].reduce((x, y) => x + y, 0) / all); }); got.set(n, p); p.catch(() => got.delete(n)); } else at.set(n, SIZE[n]); return p; }));
}
export interface Eyes { face?: FaceLandmarker; pose?: PoseLandmarker; person?: ImageSegmenter; close(): void }
/** Loads what one kind of scan needs. The graphics chip does the work where it can. */
export async function eyes(kind: 'head' | 'body', tell: (k: number) => void = () => {}): Promise<Eyes> {
  const [wasm, main, person] = await files(kind === 'head' ? ['vision_wasm_internal.wasm', 'face.task', 'person.tflite'] : ['vision_wasm_internal.wasm', 'pose.task'], tell) as [Uint8Array, Uint8Array, Uint8Array?], v = await import('@mediapipe/tasks-vision'), url = URL.createObjectURL(new Blob([wasm as Uint8Array<ArrayBuffer>], { type: 'application/wasm' })), set = { wasmLoaderPath: `${BASE}/vision_wasm_internal.js`, wasmBinaryPath: url };
  const make = async (delegate: 'GPU' | 'CPU'): Promise<Eyes> => {
    const base = (b: Uint8Array): { modelAssetBuffer: Uint8Array; delegate: 'GPU' | 'CPU' } => ({ modelAssetBuffer: b.slice(), delegate });
    if (kind === 'body') { const pose = await v.PoseLandmarker.createFromOptions(set, { baseOptions: base(main), runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: true, minPoseDetectionConfidence: 0.6, minTrackingConfidence: 0.6 }); return { pose, close: () => pose.close() }; }
    const face = await v.FaceLandmarker.createFromOptions(set, { baseOptions: base(main), runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true }), seg = await v.ImageSegmenter.createFromOptions(set, { baseOptions: base(person!), runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }); return { face, person: seg, close: () => { face.close(); seg.close(); } };
  };
  try { return await make('GPU'); } catch { return await make('CPU'); } finally { URL.revokeObjectURL(url); }
}
