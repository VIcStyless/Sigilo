// Scans the made-up head of face.ts and shows the result on a character, from several sides.
import * as T from 'three';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { starterLook } from '@sigilo/core';
import './face.ts';
import { decodeScan, encodeScan } from '../src/scan/format.ts';
import { buildHead, topology, type Shot } from '../src/scan/head.ts';
import { eyes } from '../src/scan/vision.ts';
import { Avatar, lights, primeScan } from '../src/three/avatar.ts';

const w = window as unknown as { face: (y: number, p?: number) => string; ready?: boolean; report?: object; look?: object; view?: (yaw: number, close: boolean) => void }, src = document.querySelector('canvas')!;
const e = await eyes('head'), topo = topology(FaceLandmarker.FACE_LANDMARKS_TESSELATION), grab = document.createElement('canvas'); grab.width = 480; grab.height = 640; const gx = grab.getContext('2d', { willReadFrequently: true })!; let ts = 1; const shots: Shot[] = [];
for (const [y, p] of [[0, 0], [38, 0], [-38, 0], [26, 12], [-26, 12], [26, -12], [-26, -12], [0, 18], [0, -18]] as const) {
  w.face(y, p); let f = e.face!.detectForVideo(src, ts += 40); f = e.face!.detectForVideo(src, ts += 40); const l = f.faceLandmarks[0], m = f.facialTransformationMatrixes[0]; if (!l || !m) continue; gx.drawImage(src, 0, 0); const s = e.person!.segment(src), k = s.confidenceMasks![0]!, full = k.getAsFloat32Array(), mask = Float32Array.from({ length: 240 * 320 }, (_, i) => full[Math.floor(i / 240) * 2 * k.width + (i % 240) * 2]!), pts = new Float32Array(478 * 3); l.forEach((q, i) => pts.set([q.x, q.y, q.z], i * 3)); shots.push({ w: 480, h: 640, pts, m: Array.from(m.data), img: gx.getImageData(0, 0, 480, 640).data, iw: 480, ih: 640, mask, mw: 240, mh: 320 }); s.close();
}
const t0 = performance.now(), head = buildHead(shots, topo), t1 = performance.now(), file = await encodeScan(head.scan), back = await decodeScan(file.buffer as ArrayBuffer); primeScan('testtesttesttest', back); Object.assign(window, { head: back });
document.body.replaceChildren(); const gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); gl.setSize(480, 640); document.body.append(gl.domElement); const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 0.75, 0.05, 20); scene.background = new T.Color('#1d2622'); lights(scene); const a = new Avatar(w.look = { ...starterLook('scan'), scan: 'testtesttesttest', scanK: 'head', ...(new URLSearchParams(location.search).get('hat') && { head: new URLSearchParams(location.search).get('hat'), face: new URLSearchParams(location.search).get('face') ?? 'none' }) }); scene.add(a.group); await new Promise((r) => setTimeout(r, 60));
w.view = (yaw, close) => { a.update(0.016); const y = (yaw * Math.PI) / 180, d = close ? 1.6 : 4.2, h = close ? 1.36 : 0.85; cam.position.set(Math.sin(y) * d, h + 0.05, Math.cos(y) * d); cam.lookAt(0, h, 0); cam.updateProjectionMatrix(); gl.render(scene, cam); };
w.view(0, true); w.report = { shots: shots.length, tri: topo.tri.length / 3, ring: topo.ring.length, ms: Math.round(t1 - t0), verts: head.scan.pos.length / 3, tris: head.scan.idx.length / 3, kb: Math.round(file.length / 1024), skin: head.skin };
