import { Map as Map2, Marker, MercatorCoordinate, setWorkerUrl, type CustomLayerInterface, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, FeatureCollection } from 'geojson';
import * as T from 'three';
import { bounds, center, clamp, dest, dist, mixShape, radiusOf, toLL, toXY, type LngLat, type ObjKind, type Shape, type Shots } from '@sigilo/core';
import { Avatar, lights, lookKey, type Mood } from '../three/avatar.ts';
import { aura, burst, Particles, trail } from '../three/fx.ts';
import { beam, Disc, geo, glowMaterial, GROUND, litMaterial, Screen3, SHOW, thing, Wall } from '../three/things.ts';
import { Xray } from '../three/xray.ts';
import { makeStyle, type MapLook } from './style.ts';

setWorkerUrl(workerUrl);
export interface Body { id: string; at: LngLat; look: unknown; name: string; color: string; self?: boolean; hdg?: number | null; mood?: Mood; floor?: number | null; sub?: string; faded?: boolean; carry?: string; badge?: string; cam?: Shots; xray?: boolean }
/** Something known only for a moment: where somebody was, a noise, the area of a photo. */
export interface Mark { id: string; kind: 'pos' | 'noise' | 'photo'; at: LngLat; r: number; look?: unknown; name?: string; sub?: string; color: string; cam?: Shots }
export interface Thing { id: string; k: ObjKind | 'mission' | 'aim'; at: LngLat; r: number; color?: string; model?: string; from?: number; until?: number; label?: string; born?: number }
export interface Line { pts: LngLat[]; c: string; w: number; dash?: boolean; glow?: boolean; o?: number }
export interface World { bodies: Body[]; marks: Mark[]; things: Thing[]; zone: { now: Shape; next: Shape | null; moving: boolean; at: number; endAt: number; alert: boolean } | null; lines: Line[]; reach: { r: number; hot: boolean } | null; clock: () => number }
export const EMPTY: World = { bodies: [], marks: [], things: [], zone: null, lines: [], reach: null, clock: () => 0 };

/** A photo or a live camera floating over somebody. */
interface Held { screen: Screen3 | null; pic: string }
interface Actor extends Held { b: Body; av: Avatar | null; x: number; z: number; gx: number; gz: number; dir: number; v: number; step: number; steps: number; tag: HTMLDivElement; tagText: string; emote: { x: string; until: number } | null; carry: T.Mesh | null; carryK: string; fresh: boolean; lift: number; fade: number; pole: T.Mesh | null; foot: Disc | null }
interface Node { d: Thing; g: T.Group; m: T.Mesh | null; disc: Disc | null; beam: T.Mesh | null; x: number; z: number; born: number; tag: HTMLDivElement | null; chute: T.Mesh | null }
interface Spot extends Held { d: Mark; g: T.Group; av: Avatar | null; disc: Disc; x: number; z: number; tag: HTMLDivElement; born: number }
const EARTH = 40_075_016.686, D = Math.PI / 180, turnTo = (a: number, b: number, k: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * k;
const tagEl = (cls: string): HTMLDivElement => { const d = document.createElement('div'); d.className = cls; return d; };
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const POLE = new T.CylinderGeometry(0.5, 0.5, 1, 8, 1, true).translate(0, 0.5, 0);
type Goal = { center?: LngLat; zoom?: number; pitch?: number; bearing?: number; padding?: { top: number; bottom: number; left: number; right: number } };
export class Stage {
  readonly map: Map2; readonly tags = tagEl('tags'); follow = false; headingUp = false; heading: number | null = null; saver = false; calm = false; onFollow: (on: boolean) => void = () => {}; onTap: ((at: LngLat, id: string | null, mark: string | null) => void) | null = null; photo: ((c: Shots) => Promise<ImageBitmap | null>) | null = null; onMove: ((c: LngLat, zoom: number) => void) | null = null;
  /** the graphics card was taken away and does not come back */
  onLost: () => void = () => {}; private blind: number | null = null;
  private look: MapLook; private origin: LngLat = [0, 0]; private om = { x: 0, y: 0, s: 1 }; private scene = new T.Scene(); private cam = new T.PerspectiveCamera(); private gl: T.WebGLRenderer | null = null;
  private world: World = EMPTY; private actors = new globalThis.Map<string, Actor>(); private nodes = new globalThis.Map<string, Node>(); private spots = new globalThis.Map<string, Spot>(); private coins: T.InstancedMesh; private coinList: { x: number; z: number; id: string; born: number }[] = [];
  private ps = new Particles(1500); private wall = new Wall(); private zoneShape: Shape | null = null; private zoneSent = 0; private zoneKey = ''; private reach = new Disc('ring', '#c6ff3d', 0.8); private me = new Disc('soft', '#c6ff3d', 0.4); private arrow: T.Mesh; private accR = new Disc('ring', '#c6ff3d', 0.25);
  private t = 0; private last = 0; private lastDraw = 0; private gliding = 0; private raf = 0; private on = true; private touching = false; private data: Record<string, FeatureCollection> = {}; private ready = false; private markers: Marker[] = []; private w = 0; private h = 0; private xr: Xray | null = null; private before: { zoom: number; pitch: number } | null = null; private right = new T.Vector3(1, 0, 0); private pitch = 0; private S = 1; private mpp = 1;

  constructor(box: HTMLElement, look: MapLook, at: LngLat) {
    this.look = look; this.setOrigin(at); this.scene.matrixWorldAutoUpdate = true; this.cam.matrixAutoUpdate = false; this.cam.matrixWorldAutoUpdate = false;
    this.map = new Map2({ container: box, style: makeStyle(look), center: at, zoom: 16.4, pitch: 52, maxPitch: 72, minZoom: 2, maxZoom: 20.5, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' }, dragRotate: true, fadeDuration: 150, pixelRatio: Math.min(devicePixelRatio, 2), refreshExpiredTiles: false });
    // The map's credits are read once and then shrink to a button, like on any phone.
    setTimeout(() => box.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 6000);
    box.append(this.tags); lights(this.scene); this.scene.add(this.ps.mesh, this.wall.mesh, this.reach.mesh, this.me.mesh, this.accR.mesh); this.wall.mesh.visible = false;
    this.coins = new T.InstancedMesh(geo('coin'), [litMaterial, glowMaterial], 260); this.coins.frustumCulled = false; this.coins.count = 0; this.scene.add(this.coins);
    const s = new T.Shape(); s.moveTo(0, 1.75); s.lineTo(0.42, 1.12); s.lineTo(0, 1.27); s.lineTo(-0.42, 1.12); this.arrow = new T.Mesh(new T.ShapeGeometry(s).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ ...GROUND, color: '#c6ff3d', opacity: 0.95, side: T.DoubleSide })); this.arrow.renderOrder = -8; this.arrow.frustumCulled = false; this.scene.add(this.arrow);
    const m = this.map; m.on('style.load', () => { this.ready = true; if (!m.getLayer('stage')) m.addLayer(this.layer()); for (const [k, v] of Object.entries(this.data)) (m.getSource(k) as GeoJSONSource | undefined)?.setData(v); if (this.xr?.on) this.solid(false); });
    // A phone may take the graphics card away while it is in a pocket. When it gives it back, the map loads its style again and the line above puts our scene on it.
    const dark = (on: boolean) => (): void => { this.tags.hidden = on; this.blind = on ? 0 : null; if (on) this.ready = false; }; m.on('webglcontextlost', dark(true)); m.on('webglcontextrestored', dark(false));
    m.on('dragstart', () => { this.letGo(); this.setFollow(false); }); m.on('zoomstart', (e) => { if (e.originalEvent) this.letGo(); }); m.on('rotatestart', (e) => { if (e.originalEvent) this.headingUp = false; }); const c = m.getCanvasContainer(); c.addEventListener('touchstart', () => { this.touching = true; }, { passive: true }); const up = (): void => { setTimeout(() => { this.touching = false; }, 120); }; c.addEventListener('touchend', up); c.addEventListener('touchcancel', up);
    m.on('click', (e) => { if (!this.onTap) return; let best: string | null = null, d = 44; for (const a of this.actors.values()) { const p = this.project(a.x, 0.9 * this.S + a.lift, a.z); if (!p) continue; const q = Math.hypot(p.x - e.point.x, p.y - e.point.y); if (q < d) { d = q; best = a.b.id; } } let mark: string | null = null; for (const s of this.spots.values()) { if (!s.d.cam) continue; const lo = this.project(s.x, this.ground(s.x, s.z), s.z), hi = this.lift(s.x, s.z, 5 * this.S); if (lo && hi && e.point.x > lo.x - 52 && e.point.x < lo.x + 52 && e.point.y < lo.y + 14 && e.point.y > hi.y - 6) mark = s.d.id; }
      this.onTap([e.lngLat.lng, e.lngLat.lat], best, mark); }); m.on('move', () => { if (this.onMove) { const q = m.getCenter(); this.onMove([q.lng, q.lat], m.getZoom()); } });
    // The credits start open and fold by themselves; the button brings them back.
    m.once('idle', () => setTimeout(() => { const e = box.querySelector('.maplibregl-ctrl-attrib'); e?.classList.remove('maplibregl-compact-show'); e?.removeAttribute('open'); }, 7000));
    const loop = (now: number): void => { this.raf = requestAnimationFrame(loop); this.frame(now); }; this.raf = requestAnimationFrame(loop);
  }
  destroy(): void { cancelAnimationFrame(this.raf); this.gl?.dispose(); this.map.remove(); this.tags.remove(); }
  /** Stops drawing while another screen covers the map. */
  show(on: boolean): void { this.on = on; }
  style(look: MapLook): void { if (JSON.stringify(look) === JSON.stringify(this.look)) return; this.look = look; this.ready = false; this.map.setStyle(makeStyle(look), { diff: false }); }

  /* ---------- coordinates ---------- */
  private setOrigin(o: LngLat): void { this.origin = o; const m = MercatorCoordinate.fromLngLat(o); this.om = { x: m.x, y: m.y, s: m.meterInMercatorCoordinateUnits() }; }
  private xz(p: LngLat): [number, number] { const v = toXY(this.origin, p); return [v.x, -v.y]; }
  private project(x: number, y: number, z: number): { x: number; y: number; d: number } | null { const v = new T.Vector3(x, y, z).applyMatrix4(this.cam.matrixWorldInverse), d = -v.z; if (d <= 0) return null; v.applyMatrix4(this.cam.projectionMatrix); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, d }; }
  /** A point above the ground, along the direction that looks up on screen. */
  private lift(x: number, z: number, h: number): { x: number; y: number; d: number } | null { const up = new T.Vector3(0, h, 0).applyAxisAngle(this.right, -clamp(54 - this.pitch, 0, 54) * D); return this.project(x + up.x, this.ground(x, z) + up.y, z + up.z); }
  private ground(x: number, z: number): number { return this.look.relief ? this.map.queryTerrainElevation(toLL(this.origin, { x, y: -z })) ?? 0 : 0; }

  /* ---------- camera ---------- */
  setFollow(on: boolean): void { if (on === this.follow) return; this.follow = on; const o = on ? { around: 'center' as const } : undefined; this.map.touchZoomRotate.enable(o); this.map.scrollZoom.enable(o); this.onFollow(on); }
  private self(): Actor | undefined { for (const a of this.actors.values()) if (a.b.self) return a; return undefined; }
  /** Glides to a player, or to yourself. */
  private goal: Goal = {}; private pads = { top: 0, bottom: 0, left: 0, right: 0 };
  goTo(at?: LngLat, zoom = 17.6, pitch = 56): void { const s = this.self(), c = at ?? (s ? toLL(this.origin, { x: s.x, y: -s.z }) : null); if (c) this.glide({ center: c, zoom, pitch }, 900); }
  /** One move at a time. A new one carries on with whatever the last one had left, and following you starts again when it ends. */
  private glide(o: Goal, ms: number): void { const now = performance.now(), left = Math.max(0, this.gliding - now), d = Math.max(this.calm ? 0 : ms, left); this.goal = left ? { ...this.goal, ...o } : o; this.gliding = now + d; this.map.easeTo({ ...this.goal, duration: d }); }
  private letGo(): void { this.gliding = 0; this.goal = {}; this.before = null; }
  recenter(): void { this.goTo(); this.setFollow(true); }
  pad(p: { top?: number; bottom?: number; left?: number; right?: number }): void { this.pads = { top: 0, bottom: 0, left: 0, right: 0, ...p }; this.glide({ padding: this.pads }, 420); }
  north(): void { this.headingUp = false; this.glide({ bearing: 0 }, 500); }
  pan(at: LngLat): void { this.glide({ center: at }, 250); }
  /** Shows a whole zone in the part of the screen that no panel covers. */
  fit(s: Shape, pitch = 38, extra = 34): void {
    const c = center(s), [a, b] = bounds(s), box = this.map.getContainer(), p = this.pads, w = s.kind === 'circle' ? s.r * 2 : dist([a[0], c[1]], [b[0], c[1]]), h = s.kind === 'circle' ? s.r * 2 : dist([c[0], a[1]], [c[0], b[1]]);
    const mpp = Math.max(w / Math.max(90, box.clientWidth - p.left - p.right - extra * 2), (h * (1 - pitch / 300)) / Math.max(90, box.clientHeight - p.top - p.bottom - extra * 2), 0.1); this.glide({ center: c, zoom: clamp(Math.log2((EARTH * Math.cos(c[1] * D)) / (512 * mpp)) - pitch / 400, 2, 18.4), pitch, bearing: 0 }, 900);
  }
  flat(on: boolean): void { this.glide({ pitch: on ? 0 : 56 }, 500); }
  get center(): LngLat { const c = this.map.getCenter(); return [c.lng, c.lat]; }

  /* ---------- what is on stage ---------- */
  private set(k: 'mask' | 'lines' | 'areas', features: Feature[]): void { const d: FeatureCollection = { type: 'FeatureCollection', features }; this.data[k] = d; if (this.ready) (this.map.getSource(k) as GeoJSONSource | undefined)?.setData(d); }
  update(w: World): void {
    const first = w.bodies[0]?.at ?? (w.zone ? center(w.zone.now) : null); if (first && dist(first, this.origin) > 40_000) { for (const a of this.actors.values()) this.drop(a); this.actors.clear(); for (const n of this.nodes.values()) this.dropNode(n); this.nodes.clear(); for (const s of this.spots.values()) this.dropSpot(s); this.spots.clear(); this.setOrigin(first); this.zoneKey = ''; }
    this.world = w; const seen = new Set<string>();
    for (const b of w.bodies) {
      seen.add(b.id); const [x, z] = this.xz(b.at); let a = this.actors.get(b.id);
      if (!a) { a = { b, av: null, x, z, gx: x, gz: z, dir: b.hdg ?? 180, v: 0, step: 0, steps: 0, tag: tagEl('tag'), tagText: '', emote: null, screen: null, pic: '', carry: null, carryK: '', fresh: true, lift: 0, fade: 0, pole: null, foot: null }; this.tags.append(a.tag); this.actors.set(b.id, a); }
      if (a.av && a.b.look !== b.look) a.av.setLook(b.look); a.b = b; if (Math.hypot(x - a.gx, z - a.gz) > 150) { a.x = x; a.z = z; } a.gx = x; a.gz = z;
      const f = b.floor ? `<i>${b.floor > 0 ? '+' : ''}${b.floor}</i>` : '', html = `${b.badge ? `<em>${esc(b.badge)}</em>` : ''}<b>${esc(b.name)}</b>${f}${b.sub ? `<s>${esc(b.sub)}</s>` : ''}`; if (html !== a.tagText) { a.tagText = html; a.tag.innerHTML = html; } a.tag.style.setProperty('--c', b.color); a.tag.classList.toggle('self', !!b.self); this.still(a, b.cam);
      if (a.carryK !== (b.carry ?? '')) { a.carry?.removeFromParent(); a.carry = b.carry ? thing(b.carry === 'bomb' ? 'mine' : b.carry) : null; a.carryK = b.carry ?? ''; if (a.carry) this.scene.add(a.carry); }
    }
    for (const [id, a] of this.actors) if (!seen.has(id)) { this.drop(a); this.actors.delete(id); }
    const things = new Set<string>(), coins: typeof this.coinList = [];
    for (const d of w.things) {
      const [x, z] = this.xz(d.at); if (d.k === 'coin') { coins.push({ x, z, id: d.id, born: this.coinList.find((c) => c.id === d.id)?.born ?? this.t }); continue; } things.add(d.id); let n = this.nodes.get(d.id);
      if (n && (n.d.model !== d.model || n.d.color !== d.color)) { this.dropNode(n); n = undefined; }
      if (!n) {
        const sh = d.k === 'mission' ? { model: 'mission', disc: 'ring' as const, color: '#c6ff3d', beam: 7, spin: true, bob: 0.1 } : d.k === 'aim' ? { disc: 'scan' as const, color: '#c6ff3d', beam: 6 } : SHOW[d.k], g = new T.Group(), model = d.model ?? ('model' in sh ? sh.model : undefined), c = d.color ?? sh.color; n = { d, g, m: model ? thing(model) : null, disc: 'disc' in sh && sh.disc && d.r > 0 ? new Disc(sh.disc, c, 0.85) : null, beam: 'beam' in sh && sh.beam ? beam(c, 0.42) : null, x, z, born: this.t, tag: d.label ? tagEl('tag thing') : null, chute: d.k === 'crate' && d.born != null ? thing('chute') : null };
        if (n.m) g.add(n.m); if (n.chute) g.add(n.chute); if (n.disc) this.scene.add(n.disc.mesh); if (n.beam) this.scene.add(n.beam); if (n.tag) { n.tag.style.setProperty('--c', c); this.tags.append(n.tag); } this.scene.add(g); this.nodes.set(d.id, n);
      }
      n.d = d; n.x = x; n.z = z; if (n.tag && n.tag.textContent !== d.label) n.tag.textContent = d.label ?? '';
    }
    for (const [id, n] of this.nodes) if (!things.has(id)) { this.dropNode(n); this.nodes.delete(id); }
    // Coins that disappear were picked up: they leave with a flash.
    for (const c of this.coinList) if (!coins.some((q) => q.id === c.id) && this.coinList.length - coins.length < 8) for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28; this.ps.emit({ x: c.x, y: 0.5 * this.S, z: c.z, vx: Math.cos(a) * this.S, vz: Math.sin(a) * this.S, vy: 1.6 * this.S, g: -3 * this.S, life: 0.6, size: 0.2 * this.S, shape: 'star', color: '#ffd23f', spin: 4 }); } this.coinList = coins;
    const marks = new Set<string>();
    for (const d of w.marks) {
      marks.add(d.id); const [x, z] = this.xz(d.at); let s = this.spots.get(d.id);
      if (!s) { s = { d, g: new T.Group(), av: null, disc: new Disc(d.kind === 'pos' && d.r < 5 ? 'ring' : d.kind === 'photo' ? 'scan' : 'wave', d.color, 0.7), x, z, tag: tagEl('tag mark'), born: this.t, screen: null, pic: '' }; s.tag.style.setProperty('--c', d.color); if (d.kind === 'pos' && d.look && d.r < 60) { s.av = new Avatar(d.look, { quality: 0.6 }); s.av.hologram(d.color, 0.75); s.g.add(s.av.group); } this.scene.add(s.g, s.disc.mesh); this.tags.append(s.tag); this.spots.set(d.id, s); }
      s.d = d; this.still(s, d.cam); const html = `${d.name ? `<b>${esc(d.name)}</b>` : ''}${d.sub ? `<s>${esc(d.sub)}</s>` : ''}`; if (s.tag.innerHTML !== html) s.tag.innerHTML = html;
    }
    for (const [id, s] of this.spots) if (!marks.has(id)) { this.dropSpot(s); this.spots.delete(id); }
    this.set('lines', w.lines.filter((l) => l.pts.length > 1).map((l) => ({ type: 'Feature', properties: { c: l.c, w: l.w, dash: !!l.dash, glow: !!l.glow, o: l.o ?? 1 }, geometry: { type: 'LineString', coordinates: l.pts } }))); if (!w.zone && this.zoneKey) { this.zoneKey = ''; this.zoneShape = null; this.set('mask', []); this.wall.mesh.visible = false; }
  }
  /** Hangs the photo of a ping over whoever took it. */
  private still(h: Held, cam: Shots | undefined): void {
    const key = cam ? `${cam.back ?? ''}|${cam.front ?? ''}` : ''; if (key === h.pic) return; h.pic = key; if (!cam) { if (h.screen?.keep) { h.screen.dispose(); h.screen = null; } return; }
    void this.photo?.(cam).then((b) => { if (!b) return; if (h.pic !== key) { b.close(); return; } if (!h.screen) { h.screen = new Screen3(); this.scene.add(h.screen.group); } h.screen.keep = true; h.screen.frame(b); }, () => {});
  }
  private unfoot(a: Actor): void { a.foot?.dispose(); a.foot = null; if (a.pole) { a.pole.removeFromParent(); (a.pole.material as T.Material).dispose(); a.pole = null; } }
  private drop(a: Actor): void { a.pic = '-'; this.unfoot(a); a.av?.dispose(); a.tag.remove(); a.screen?.dispose(); a.carry?.removeFromParent(); }
  private dropNode(n: Node): void { n.g.removeFromParent(); n.disc?.dispose(); n.beam?.removeFromParent(); (n.beam?.material as T.Material | undefined)?.dispose(); n.tag?.remove(); }
  private dropSpot(s: Spot): void { s.pic = '-'; s.screen?.dispose(); s.av?.dispose(); s.g.removeFromParent(); s.disc.dispose(); s.tag.remove(); }
  emote(id: string, x: string): void { const a = this.actors.get(id); if (a) a.emote = { x, until: this.t + 3.6 }; }
  /** Tag effect at a player or at a place. */
  burst(kind: string, id?: string, at?: LngLat): void { const a = id ? this.actors.get(id) : undefined, p = a ? [a.x, a.z] as const : at ? this.xz(at) : null; if (p) burst(this.ps, kind, p[0], this.ground(p[0], p[1]), p[1], this.S); }
  camera(id: string, b: ImageBitmap): void { const a = this.actors.get(id); if (!a) { b.close(); return; } if (!a.screen) { a.screen = new Screen3(); this.scene.add(a.screen.group); } a.screen.keep = false; a.screen.frame(b); }
  /** Turns the city into glass around you, as far as `r` metres, or back into stone. */
  xray(r: number | null): void {
    if (r == null) { if (!this.xr?.on) return; this.xr.stop(); this.solid(true); if (this.before) this.glide(this.before, 1100); this.before = null; return; } if (this.xr?.on) return;
    if (!this.xr) { this.xr = new Xray(); this.scene.add(this.xr.group); } this.xr.start(r); this.solid(false); this.before = { zoom: this.map.getZoom(), pitch: this.map.getPitch() }; this.goTo(undefined, 17.7, 66); this.setFollow(true); this.city(); setTimeout(() => this.city(), 1100);
  }
  private solid(on: boolean): void { for (const [id, k, v] of [['b3d', 'fill-extrusion-opacity', this.look.photo ? 0.5 : 0.9], ['b2d', 'fill-opacity', this.look.photo ? 0.35 : 0.9]] as const) if (this.map.getLayer(id)) this.map.setPaintProperty(id, k, on ? v : 0); }
  /** Again after the move, because more of the map may have arrived. */
  private city(): void { const s = this.self(), x = this.xr; if (!s || !x?.on || !this.ready) return; const l = this.map.querySourceFeatures('omt', { sourceLayer: 'building' }); x.build(l, (p) => this.xz([p[0]!, p[1]!]), s.gx, s.gz, (a, b) => this.ground(a, b)); }
  /** Vertices that can be dragged, to draw a free zone. */
  handles(pts: LngLat[], move: (i: number, p: LngLat) => void, tap: (i: number) => void): void {
    if (this.markers.length !== pts.length) { for (const m of this.markers) m.remove(); this.markers = pts.map((p, i) => { const el = tagEl('handle'); el.addEventListener('click', (e) => { e.stopPropagation(); tap(i); }); const k = new Marker({ element: el, draggable: true }).setLngLat(p).addTo(this.map); k.on('drag', () => { const q = k.getLngLat(); move(i, [q.lng, q.lat]); }); return k; }); }
    else pts.forEach((p, i) => this.markers[i]!.setLngLat(p));
  }

  /* ---------- every frame ---------- */
  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016); this.last = now; if (this.blind != null && document.visibilityState === 'visible' && (this.blind += dt) > 6) { this.blind = null; this.onLost(); } if (!this.on || document.visibilityState !== 'visible' || !this.ready) return; const moving = this.map.isMoving(), gap = moving ? 0 : this.saver ? 66 : 30; if (now - this.lastDraw < gap) return;
    const step = Math.min(0.12, (now - this.lastDraw) / 1000); this.lastDraw = now; this.advance(step); const s = this.self();
    if (s && this.follow && !this.touching && now > this.gliding + 40 && !this.map.isZooming()) { const c = toLL(this.origin, { x: s.x, y: -s.z }), b = this.headingUp && this.heading != null ? turnTo(this.map.getBearing(), this.heading, 1 - Math.exp(-dt * 5)) : this.map.getBearing(); const q = this.map.getCenter(); if (Math.abs(q.lng - c[0]) > 1e-8 || Math.abs(q.lat - c[1]) > 1e-8 || Math.abs(b - this.map.getBearing()) > 0.05) { this.map.jumpTo({ center: c, bearing: b }); return; } }
    this.map.triggerRepaint();
  }
  /** Size of a player, so that they always look the same on screen. */
  private measure(): void { const m = this.map; this.pitch = m.getPitch(); this.mpp = (EARTH * Math.cos(m.getCenter().lat * D)) / (512 * 2 ** m.getZoom()); this.S = clamp((74 * this.mpp) / 1.7, 1, 900); }
  private advance(dt: number): void {
    this.t += dt; this.measure(); let budget = 2; const q = this.actors.size > 24 ? 0.5 : 0.75;
    for (const a of this.actors.values()) {
      if (!a.av && budget-- > 0) { a.av = new Avatar(a.b.look, { quality: a.b.self ? 1 : q, through: this.actors.size < 40 }); this.scene.add(a.av.group); } const px = a.x, pz = a.z, k = 1 - Math.exp(-dt * (a.b.self ? 3.2 : 1.7)); a.x += (a.gx - a.x) * k; a.z += (a.gz - a.z) * k; const dx = a.x - px, dz = a.z - pz, v = Math.hypot(dx, dz) / Math.max(dt, 1e-3); a.v += (Math.min(v, 7) - a.v) * Math.min(1, dt * 5);
      const face = a.b.self && this.heading != null ? this.heading : a.v > 0.35 && v > 0.05 ? (Math.atan2(dx, -dz) / D + 360) % 360 : a.b.hdg ?? a.dir; a.dir = turnTo(a.dir, face, 1 - Math.exp(-dt * 6)); if (a.emote && a.emote.until < this.t) a.emote = null; a.step += Math.hypot(dx, dz) / this.S; a.fade = Math.min(1, a.fade + dt * 2.2);
      const y = this.ground(a.x, a.z) + (a.b.floor ? a.b.floor * 4.2 : 0); a.lift = y; if (a.av) { a.av.xray(a.b.xray ? a.b.color : null); if (a.b.xray) { /* its own look */ } else if (a.b.mood === 'ghost' || a.b.faded) a.av.hologram(a.b.color, a.b.faded ? 0.42 : 0.6); else { a.av.hologram(null); if (a.av.ghost) a.av.ghost.visible = true; a.av.tint(a.b.color, a.b.mood === 'frozen'); } a.av.update(dt, { speed: a.v < 0.22 ? 0 : a.v, ...(a.b.mood && { mood: a.b.mood }), emote: a.emote?.x ?? null }); const l = a.av.look; if (!this.saver && !a.b.faded && !a.b.xray) { if (l.aura !== 'none') aura(this.ps, l, a.x, y, a.z, this.S, dt, this.t); if (l.trail !== 'none' && a.step > 0.62) { a.step = 0; trail(this.ps, l, a.x - Math.sin(a.dir * D) * 0.3 * this.S, y, a.z + Math.cos(a.dir * D) * 0.3 * this.S, this.S, a.dir * D, a.steps++); } } }
    }
    const z = this.world.zone; if (z) { const t = this.world.clock(), s = z.moving && z.next ? mixShape(z.now, z.next, clamp((t - z.at) / Math.max(1, z.endAt - z.at), 0, 1)) : z.now, key = JSON.stringify([s, z.next, z.alert]); if (key !== this.zoneKey && (this.t - this.zoneSent > 0.25 || !this.zoneKey)) { this.zoneKey = key; this.zoneSent = this.t; this.zoneShape = s; this.drawZone(s, z.next); } }
    this.ps.tick(dt); if (this.xr) { const s = this.self(); this.xr.tick(this.t, dt, s?.x ?? 0, s ? this.ground(s.x, s.z) : 0, s?.z ?? 0); }
  }
  private drawZone(s: Shape, next: Shape | null): void {
    const o = outline(s), hole = [...o, o[0]!], n = next ? outline(next) : null; this.set('mask', [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], hole.map((p) => [...p])] } }]); this.wall.shape(o.map((p) => this.xz(p))); this.wall.mesh.visible = true;
    const w = this.world.lines, c = this.look.theme === 'sun' ? '#2f3a33' : '#edebe0'; this.set('lines', [...w, ...(n ? [{ pts: [...n, n[0]!], c, w: 1.8, dash: true } as Line] : [])].filter((l) => l.pts.length > 1).map((l) => ({ type: 'Feature', properties: { c: l.c, w: l.w, dash: !!l.dash, glow: !!l.glow, o: l.o ?? 1 }, geometry: { type: 'LineString', coordinates: l.pts } })));
  }
  /** Puts a screen over a head, above the name, facing the camera. */
  private hang(sc: Screen3, x: number, y: number, z: number, head: number, s: number, tilt: T.Quaternion, color: string, vis: boolean): void {
    const h = sc.keep ? 2.5 : 1.9, up = new T.Vector3(0, (head + 0.78 + h / 2) * s, 0).applyQuaternion(tilt), r = sc.group.scale.x / sc.group.scale.y; sc.tick(this.t, color); sc.group.position.set(x + up.x, y + up.y, z + up.z); sc.group.quaternion.setFromRotationMatrix(this.cam.matrixWorld); sc.group.scale.set(r * h * s, h * s, 1); if (!vis) sc.group.visible = false;
  }
  private place(): void {
    const S = this.S, t = this.t, lean = clamp(54 - this.pitch, 0, 54) * D, tilt = new T.Quaternion().setFromAxisAngle(this.right, -lean), yaw = new T.Quaternion(), Y = new T.Vector3(0, 1, 0), sun = this.look.theme === 'sun'; const me = this.self(); let self: Actor | undefined;
    for (const a of this.actors.values()) {
      const y = a.lift, p = this.project(a.x, y + S, a.z), hid = !!a.b.xray && !!me && Math.hypot(a.x - me.x, a.z - me.z) > (this.xr?.front ?? 1e9), vis = !hid && !!p && p.x > -90 && p.x < this.w + 90 && p.y > -120 && p.y < this.h + 160; if (a.b.self) self = a; const s = S * (a.b.self ? 1.12 : 1) * a.fade;
      if (a.av) { a.av.group.visible = vis; a.av.group.position.set(a.x, y, a.z); a.av.group.scale.setScalar(s); a.av.group.quaternion.copy(tilt).multiply(yaw.setFromAxisAngle(Y, Math.PI - a.dir * D)); }
      const head = new T.Vector3(0, ((a.av?.height ?? 1.7) + 0.12) * s, 0).applyQuaternion(tilt), h = vis ? this.project(a.x + head.x, y + head.y, a.z + head.z) : null; a.tag.style.display = h ? '' : 'none'; if (h) a.tag.style.transform = `translate3d(${h.x.toFixed(1)}px,${h.y.toFixed(1)}px,0) translate(-50%,-100%)`;
      if (a.b.xray) { // How high they are: a post from the street up to their feet.
        const g = y - (a.b.floor ? a.b.floor * 4.2 : 0), low = Math.min(g, y); if (!a.foot) { a.foot = new Disc('ring', a.b.color, 0.95); a.pole = new T.Mesh(POLE, new T.MeshBasicMaterial({ color: a.b.color, transparent: true, opacity: 0.85, depthTest: false })); a.pole.frustumCulled = false; a.pole.renderOrder = 3; this.scene.add(a.foot.mesh, a.pole); }
        a.foot.mesh.visible = vis; a.foot.mesh.position.set(a.x, g + 0.08, a.z); a.foot.set(S * (0.95 + 0.12 * Math.sin(t * 5)), t); a.pole!.visible = vis && Math.abs(y - g) > 0.5; a.pole!.position.set(a.x, low, a.z); a.pole!.scale.set(2.2 * this.mpp, Math.abs(y - g), 2.2 * this.mpp);
      } else if (a.foot) this.unfoot(a);
      if (a.screen) this.hang(a.screen, a.x, y, a.z, a.av?.height ?? 1.7, s, tilt, a.b.color, vis);
      if (a.carry) { const up = new T.Vector3(0.45 * s, 0.7 * s + Math.sin(t * 3) * 0.05 * s, 0).applyQuaternion(tilt); a.carry.position.set(a.x + up.x, y + up.y, a.z + up.z); a.carry.scale.setScalar(s * 0.8); a.carry.quaternion.copy(tilt); }
    }
    const show = !!self; this.me.mesh.visible = this.arrow.visible = show; this.accR.mesh.visible = false; this.reach.mesh.visible = show && !!this.world.reach;
    if (self) { const y = self.lift + 0.05; this.me.mesh.position.set(self.x, y, self.z); this.me.set(S * 1.5, t, 0, sun ? 0.75 : 0.5, self.b.color); this.arrow.position.set(self.x, y, self.z); this.arrow.scale.setScalar(S * 0.86); this.arrow.rotation.y = -self.dir * D; (this.arrow.material as T.MeshBasicMaterial).color.set(self.b.color); const r = this.world.reach; if (r) { this.reach.mesh.position.set(self.x, y, self.z); this.reach.set(r.r, t, 0, r.hot ? 0.95 : 0.4, r.hot ? '#ff5a36' : self.b.color, Math.max(0.02, (1.6 * this.mpp) / r.r)); } }
    const mat = new T.Matrix4(), pos = new T.Vector3(), rot = new T.Quaternion(), sc = new T.Vector3(); let i = 0; for (const c of this.coinList) { if (i >= 260) break; const age = t - c.born, k = Math.min(1, age * 2.5) * S * 0.72; pos.set(c.x, this.ground(c.x, c.z) + Math.abs(Math.sin(t * 2 + i)) * 0.1 * S, c.z); rot.copy(tilt).multiply(yaw.setFromAxisAngle(Y, t * 2.4 + i)); mat.compose(pos, rot, sc.setScalar(k)); this.coins.setMatrixAt(i++, mat); } this.coins.count = i; this.coins.instanceMatrix.needsUpdate = true;
    for (const n of this.nodes.values()) {
      const d = n.d, sh = d.k === 'mission' ? { spin: true, bob: 0.1 } : d.k === 'aim' ? {} : SHOW[d.k], clock = this.world.clock(), y = this.ground(n.x, n.z), age = t - n.born, grow = Math.min(1, age * 2.6), size = S * (('size' in sh && sh.size) || 0.85) * grow, pr = d.from != null && d.until ? clamp((clock - d.from) / Math.max(1, d.until - d.from), 0, 1) : 0; n.g.position.set(n.x, y + (('bob' in sh && sh.bob) || 0) * S * (1 + Math.sin(t * 2.2)), n.z);
      if (d.k === 'drone') { n.g.position.set(n.x + Math.cos(t * 0.6) * d.r * 0.3, y + (2.3 + Math.sin(t * 2) * 0.1) * S, n.z + Math.sin(t * 0.6) * d.r * 0.3); } if (d.k === 'meteor' && d.until) { const left = Math.max(0, d.until - clock) / 1000; n.g.position.set(n.x + left * 14 * this.mpp * 6, y + Math.max(0.2, left * 60 * this.mpp * 6), n.z - left * 9 * this.mpp * 6); if (n.m) { n.m.rotation.set(t * 3, t * 2, 0); if (left < 4) this.ps.emit({ x: n.g.position.x, y: n.g.position.y, z: n.g.position.z, life: 0.6, size: 0.7 * S, grow: -0.7, shape: 'dot', color: Math.random() < 0.5 ? '#ff9b2f' : '#ff5a36' }); } n.g.visible = left < 5; } if (d.k === 'nuke' && n.m) n.g.position.y = y + (1 - pr) * 260 * this.mpp + 0.3 * S;
      if (n.chute) { const k = clamp(age / 4.5, 0, 1); n.g.position.y = y + (1 - k) ** 2 * 420 * this.mpp; n.chute.scale.set(1, Math.max(0.01, 1 - Math.max(0, age - 4.5) * 1.5), 1); n.chute.visible = age < 5.2; } n.g.scale.setScalar(size); n.g.quaternion.copy(tilt); if ('spin' in sh && sh.spin) n.g.quaternion.multiply(yaw.setFromAxisAngle(Y, t * 1.3)); else n.g.quaternion.multiply(yaw.setFromAxisAngle(Y, -this.map.getBearing() * D * 0 + 0.5));
      if (n.disc) { n.disc.mesh.position.set(n.x, y + 0.06, n.z); n.disc.set(Math.max(d.r, d.k === 'deadzone' || d.k === 'meteor' || d.k === 'nuke' ? 0 : S * 0.5) * grow, t, pr, undefined, undefined, clamp((1.7 * this.mpp) / Math.max(1, d.r), 0.012, 0.12)); }
      if (n.beam) { n.beam.position.set(n.x, y, n.z); const b = ('beam' in sh && sh.beam) || 7; n.beam.scale.set(0.16 * S, b * S * grow, 0.16 * S); } if (n.tag) { const p = this.project(n.x, y + 1.7 * S, n.z); n.tag.style.display = p ? '' : 'none'; if (p) n.tag.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) translate(-50%,-100%)`; }
    }
    for (const s of this.spots.values()) { const y = this.ground(s.x, s.z), age = t - s.born, d = s.d; s.g.position.set(s.x, y, s.z); s.g.scale.setScalar(S * Math.min(1, age * 3)); s.g.quaternion.copy(tilt).multiply(yaw.setFromAxisAngle(Y, -this.map.getBearing() * D)); s.av?.update(0.03, { mood: 'idle' }); const r = d.r > 5 ? d.r : S * (1 + Math.max(0, 1.4 - age) * 1.6); s.disc.mesh.position.set(s.x, y + 0.06, s.z); s.disc.set(r, t, 0, d.kind === 'noise' ? 0.95 : 0.6, undefined, clamp((1.7 * this.mpp) / r, 0.012, 0.12)); const p = this.project(s.x, y + (s.av ? 1.95 : 0.3) * S, s.z); s.tag.style.display = p ? '' : 'none'; if (p) s.tag.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) translate(-50%,-100%)`; if (s.screen) this.hang(s.screen, s.x, y, s.z, s.av ? 1.7 : 0.1, S * Math.min(1, age * 3), tilt, d.color, !!p); }
    if (this.wall.mesh.visible) { const z = this.world.zone; this.wall.tick(t, clamp(105 * this.mpp, 10, 2600), z?.alert ? '#ff3d4d' : z?.moving ? '#ffb13d' : sun ? '#4f8f00' : '#c6ff3d', sun ? 1 : 0.95); }
  }
  /** Splits the map's matrix into a real camera, so that light and depth behave like in any 3D scene. */
  private aimCamera(main: ArrayLike<number>): void {
    const { x, y, s } = this.om, M = new T.Matrix4().fromArray([...main as number[]]).multiply(new T.Matrix4().set(s, 0, 0, x, 0, 0, s, y, 0, s, 0, 0, 0, 0, 0, 1)), e = M.elements, row = (i: number): [T.Vector3, number] => [new T.Vector3(e[i]!, e[i + 4]!, e[i + 8]!), e[i + 12]!], [a, aw] = row(0), [b, bw] = row(1), [w, ww] = row(3);
    const det = a.dot(b.clone().cross(w)), C = b.clone().cross(w).multiplyScalar(-aw).add(w.clone().cross(a).multiplyScalar(-bw)).add(a.clone().cross(b).multiplyScalar(-ww)).divideScalar(det || 1e-12), f = w.clone().normalize(), r = a.clone().addScaledVector(f, -a.dot(f)).normalize(), u = r.clone().cross(f);
    this.cam.matrixWorld.makeBasis(r, u, f.clone().negate()).setPosition(C); this.cam.matrixWorldInverse.copy(this.cam.matrixWorld).invert(); this.cam.projectionMatrix.copy(M).multiply(this.cam.matrixWorld); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert(); this.right.set(r.x, 0, r.z).normalize();
  }
  private layer(): CustomLayerInterface {
    return { id: 'stage', type: 'custom', renderingMode: '3d',
      onAdd: (m, gl) => { if (!this.gl || this.gl.getContext() !== gl) { this.gl = new T.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); this.gl.autoClear = false; } },
      render: (_gl, o) => { if (!this.gl) return; const c = this.map.getCanvas(); this.w = c.clientWidth; this.h = c.clientHeight; this.aimCamera(o.defaultProjectionData.mainMatrix as ArrayLike<number>); this.measure(); this.place(); this.gl.resetState(); this.gl.render(this.scene, this.cam); } };
  }
  get stats(): object { return { actors: this.actors.size, tris: this.gl?.info.render.triangles, calls: this.gl?.info.render.calls, S: this.S, w: this.w, look: [...this.actors.values()].map((a) => (a.av ? lookKey(a.av.look).length : 0)) }; }
}
/** Closed outline of a zone with enough points to look smooth. */
export function outline(s: Shape): LngLat[] {
  if (s.kind === 'circle') return Array.from({ length: 128 }, (_, i) => dest(s.c, (i / 128) * 360, s.r)); const n = s.pts.length, step = Math.max(8, (radiusOf(s) * 6.3) / 110), out: LngLat[] = [];
  for (let i = 0; i < n; i++) { const a = s.pts[i]!, b = s.pts[(i + 1) % n]!, k = Math.max(1, Math.min(40, Math.round(dist(a, b) / step))); for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); } return out;
}
