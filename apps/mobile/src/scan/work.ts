import { buildBody, crown, type Turn } from './body.ts';
import { encodeScan, type Scan } from './format.ts';
import { buildHead, topology, type Edge, type Shot } from './head.ts';
import type { Rgb } from './mesh.ts';

/** Builds the model away from the screen, so that the app keeps moving meanwhile. */
export type Job = { kind: 'head'; shots: Shot[]; edges: Edge[]; /** A body scanned before, to put the new face on. */ body?: Scan | null } | { kind: 'body'; turn: Turn };
export interface Built { scan: Scan; file: Uint8Array; skin: Rgb; /** The same face, on the body of an earlier scan. */ joined?: { scan: Scan; file: Uint8Array } }
export type Done = { ok: true; r: Built } | { ok: false; why: string } | { step: number };
const w = self as unknown as { postMessage: (d: Done) => void; onmessage: ((e: MessageEvent<Job>) => void) | null };
async function run(j: Job): Promise<Built> {
  if (j.kind === 'body') { const { scan, skin } = buildBody(j.turn, (step) => w.postMessage({ step })); return { scan, skin, file: await encodeScan(scan) }; }
  const { scan, skin } = buildHead(j.shots, topology(j.edges)); w.postMessage({ step: 0.8 }); const out: Built = { scan, skin, file: await encodeScan(scan) }; if (j.body?.kind === 'body' && j.body.si) { const s = crown(j.body, scan); out.joined = { scan: s, file: await encodeScan(s) }; } return out;
}
w.onmessage = (e) => { run(e.data).then((r) => w.postMessage({ ok: true, r }), (x: Error) => w.postMessage({ ok: false, why: String(x.message ?? x) })); };
