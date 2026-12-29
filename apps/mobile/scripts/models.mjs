// Puts the vision models used by the 3D scan in public/models. They are Google's MediaPipe models
// (Apache 2.0), checked against a known fingerprint, and served by our own server: the app never asks
// Google for anything while scanning, and the pictures never leave the phone. Browsers keep these files
// for a year, so a new set of models needs a new folder, here and in src/scan/vision.ts.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'public/models/v1'), wasm = join(dirname(createRequire(join(root, 'package.json')).resolve('@mediapipe/tasks-vision')), 'wasm');
const FROM = 'https://storage.googleapis.com/mediapipe-models/';
const FILES = {
  'face.task': ['face_landmarker/face_landmarker/float16/1/face_landmarker.task', '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
  'pose.task': ['pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'],
  'person.tflite': ['image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite', '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b'],
};
const sha = (b) => createHash('sha256').update(b).digest('hex'); mkdirSync(out, { recursive: true });
await Promise.all(Object.entries(FILES).map(async ([name, [path, want]]) => {
  const to = join(out, name); if (existsSync(to) && sha(readFileSync(to)) === want) return;
  const r = await fetch(FROM + path); if (!r.ok) throw new Error(`${name}: ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (sha(b) !== want) throw new Error(`${name} is not the file we expected: ${sha(b)}`); writeFileSync(to, b); console.log(name, b.length);
}));
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const from = join(wasm, f), to = join(out, f), b = readFileSync(from); if (existsSync(`${to}.br`) && existsSync(to) && sha(readFileSync(to)) === sha(b)) continue;
  copyFileSync(from, to); const z = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24 } }); writeFileSync(`${to}.br`, z); console.log(f, b.length, '->', z.length);
}
console.log('models ready');
