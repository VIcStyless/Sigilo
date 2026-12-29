// The made-up person of doll.ts in a plain room, to film it turning.
import * as T from 'three';
import { doll } from './doll.ts';
const W = 480, H = 720, gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), scene = new T.Scene(), cam = new T.PerspectiveCamera(36, W / H, 0.1, 20); gl.setSize(W, H); document.body.append(gl.domElement); cam.position.set(0, 0.72, 2.3); cam.lookAt(0, 0.5, 0); scene.background = new T.Color('#b9b3a6'); scene.add(doll, new T.HemisphereLight('#ffffff', '#8a7f74', 1.8)); const sun = new T.DirectionalLight('#fff', 1.9); sun.position.set(2, 4, 5); scene.add(sun);
const floor = new T.Mesh(new T.PlaneGeometry(8, 8), new T.MeshStandardMaterial({ color: '#7d7466' })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.012; scene.add(floor);
Object.assign(window, { pose: (yaw: number): string => { doll.rotation.y = yaw; gl.render(scene, cam); return gl.domElement.toDataURL('image/jpeg', 0.9); }, ready: true });
