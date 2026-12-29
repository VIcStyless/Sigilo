import { BEACONS, dest, dist, ITEMS, MODES, radiusOf, sureGap, type LngLat, type Obj, type PubPlayer, type Team, type View } from '@sigilo/core';
import { L, metres, X } from '../lib/i18n.ts';
import { gpsInfo } from '../lib/gps.ts';
import { matchNow } from '../lib/store.ts';
import { outline, type Body, type Line, type Mark, type Thing, type World } from '../map/stage.ts';
import { TEAM_COLOR } from './meta.ts';

const ME = '#c6ff3d', AMBER = '#ffb648', BONE = '#e9e2cc';
/** Where I am: this phone's own filter is ahead of what the server sends back. */
export const myAt = (v: View): LngLat | null => { const f = gpsInfo().fix; return f ? [f.lng, f.lat] : v.players.find((p) => p.id === v.me.id)?.at ?? null; };
export const colorOf = (v: View, p: Pick<PubPlayer, 'id' | 'team'>): string => (p.id === v.me.id ? ME : v.mode === 'assassin' && v.me.mode.target === p.id ? TEAM_COLOR.hunter : TEAM_COLOR[p.team ?? 'solo']);
/** Whoever this player could tag, nearest first, with the distance the server would use. */
export function targets(v: View): { p: PubPlayer; d: number }[] {
  const at = myAt(v), acc = gpsInfo().fix?.acc ?? 10; if (!at) return []; return v.players.filter((p) => p.id !== v.me.id && p.at && p.status === 'active' && isFoe(v, p)).map((p) => ({ p, d: sureGap(dist(at, p.at!), acc, p.acc ?? 8) })).sort((a, b) => a.d - b.d);
}
export function isFoe(v: View, p: PubPlayer): boolean { const m = v.me.team, t = p.team; if (p.referee || t === 'spectator') return false; if (v.mode === 'assassin') return v.me.mode.target === p.id; if (m === 'solo') return true; if (m === 'red' || m === 'blue') return t !== m && (t === 'red' || t === 'blue'); return !!t && t !== m; }
/** Whether my side is the one that tags right now. */
export function canHunt(v: View): boolean {
  if (v.phase !== 'playing' || v.me.status !== 'active' || !v.cfg.tagMethods.length) return false; const { team, role } = v.me; if (role === 'operator') return false;
  if (team === 'hunter' || team === 'red' || team === 'blue') return true; if (v.mode === 'vip') return team === 'hider' && role !== 'vip'; if (team !== 'solo') return false;
  return v.mode === 'bomb' ? v.mode2.bomb?.who === v.me.id : v.mode === 'mystery' ? v.me.role === 'killer' : v.mode !== 'meteor';
}
const label = (o: Obj, v: View): string | undefined => {
  if (o.k === 'beacon') { const who = v.players.find((p) => p.id === o.by)?.name; return `${X(BEACONS[(o.x ?? 'here') as keyof typeof BEACONS] ?? BEACONS.here)}${who && o.by !== v.me.id ? ` · ${who}` : ''}`; }
  if (o.k === 'exit') return L('Salida', 'Exit'); if (o.k === 'lab') return L('Laboratorio', 'Lab'); if (o.k === 'jail') return L('Cárcel', 'Jail'); if (o.k === 'meet') return L('Punto de encuentro', 'Meeting point'); if (o.k === 'stop') return L('Parada', 'Stop'); if (o.k === 'task') return L('Tarea', 'Task'); if (o.k === 'body') return L('Cuerpo', 'Body'); return undefined;
};
let path: LngLat[] = [], pathOf = '';
export interface Extra { aim?: { at: LngLat; r: number; bad: boolean } | null; focus?: string | null }
export function matchWorld(v: View, x: Extra = {}): World {
  const now = matchNow(), mine = myAt(v), me = v.players.find((p) => p.id === v.me.id), bodies: Body[] = [], marks: Mark[] = [], things: Thing[] = [], lines: Line[] = [], blind = v.me.blind;
  if (pathOf !== `${v.id}${v.round}`) { pathOf = `${v.id}${v.round}`; path = []; } if (mine && (v.phase === 'playing' || v.phase === 'hiding') && (!path.length || dist(path.at(-1)!, mine) > 7)) { path.push(mine); if (path.length > 900) path = path.filter((_, i) => i % 2 === 0); }
  const flagOf = (p: PubPlayer): string | undefined => (v.mode2.bomb?.who === p.id ? 'bomb' : p.flag ? (p.team === 'red' ? 'flagblue' : 'flagred') : undefined);
  const mood = (p: PubPlayer): Body['mood'] => (p.status === 'frozen' ? 'frozen' : p.status === 'jailed' ? 'caught' : p.status === 'out' ? 'ghost' : p.status === 'safe' ? 'cheer' : p.team === 'hider' && v.phase === 'playing' && (p.spd ?? 0) < 0.3 ? 'crouch' : 'idle');
  if (mine && me) bodies.push({ id: me.id, at: mine, look: me.look, name: me.name, color: v.me.status === 'out' ? '#9fb0a7' : ME, self: true, hdg: gpsInfo().fix?.hdg ?? me.hdg ?? null, mood: mood({ ...me, status: v.me.status, spd: gpsInfo().fix?.spd ?? 0 }), ...(flagOf(me) && { carry: flagOf(me)! }) });
  const xr = v.me.fx.some((f) => f.k === 'xray' && f.until > now);
  if (!blind) for (const p of v.players) {
    if (p.id === v.me.id || !p.at) continue; const c = flagOf(p), lost = p.q === 'lost' || !p.online, far = mine ? dist(mine, p.at) : 1e9, bones = xr && isFoe(v, p) && p.status === 'active' && far < ITEMS.xray.r! * 1.25;
    bodies.push({ id: p.id, at: p.at, look: p.look, name: p.name, color: colorOf(v, p), hdg: p.hdg ?? null, mood: mood(p), floor: v.cfg.altitude ? p.floor ?? null : null, ...(lost && { sub: L('sin señal', 'no signal'), faded: true }), ...(bones && { xray: true, sub: metres(far) }), ...(c && { carry: c }), ...(p.role === 'vip' ? { badge: 'VIP' } : v.mode === 'assassin' && v.me.mode.target === p.id ? { badge: L('objetivo', 'target') } : p.role === 'operator' ? { badge: 'OP' } : {}) });
  }
  for (const q of v.pings) {
    const p = v.players.find((a) => a.id === q.who), old = Math.max(0, now - q.t + q.age) / 1000, c = q.k === 'pos' ? (p ? colorOf(v, p) : v.me.team === 'hider' ? TEAM_COLOR.hunter : v.me.team === 'solo' ? BONE : TEAM_COLOR.hider) : q.k === 'photo' ? BONE : AMBER;
    // A ghost's echo has to look exactly like a real noise.
    marks.push({ id: q.id, kind: q.k === 'echo' ? 'noise' : q.k, at: q.at, r: q.r, color: c, sub: q.k === 'noise' || q.k === 'echo' ? L('ruido', 'noise') : old < 5 ? L('ahora', 'now') : old < 90 ? L(`hace ${Math.round(old / 5) * 5} s`, `${Math.round(old / 5) * 5} s ago`) : L(`hace ${Math.round(old / 60)} min`, `${Math.round(old / 60)} min ago`), ...(p && { look: p.look, name: p.name }), ...(q.cam && { cam: q.cam }) });
  }
  for (const o of v.objs) {
    if (o.k === 'flag' && o.who) continue; const t = label(o, v), team = o.k === 'flag' ? (o.team === 'red' ? 'flagred' : 'flagblue') : undefined;
    things.push({ id: o.id, k: o.k, at: o.at, r: o.k === 'flag' || o.k === 'task' || o.k === 'data' ? Math.min(o.r, 8) : o.r, ...(team && { model: team, color: o.team === 'red' ? TEAM_COLOR.red : TEAM_COLOR.blue }), ...((o.k === 'meteor' || o.k === 'nuke') && { from: o.t, until: o.until ?? o.t + 20_000 }), ...(t && { label: t }), ...(o.k === 'crate' && now - o.t < 4000 && { born: o.t }) });
  }
  const m = v.me.mission; if (m?.at) things.push({ id: `m${m.id}`, k: 'mission', at: m.at, r: m.r ?? 15, label: L('Misión', 'Mission') });
  if (x.aim) things.push({ id: 'aim', k: 'aim', at: x.aim.at, r: x.aim.r, ...(x.aim.bad && { color: '#ff6b62' }) });
  for (const f of v.me.fx) { if (f.k === 'decoy' && f.at) things.push({ id: 'decoy', k: 'aim', at: f.at, r: 4, color: TEAM_COLOR.hider, label: L('Señuelo', 'Decoy') }); if (f.k === 'glue' && f.at) things.push({ id: 'stuck', k: 'glue', at: f.at, r: 12 }); if (f.k === 'oracle' && f.at) { const o = outline({ kind: 'circle', c: f.at, r: f.n ?? 60 }); lines.push({ pts: [...o, o[0]!], c: '#cbb0ff', w: 2.5, dash: true, glow: true }); } }
  if (path.length > 1 && !blind) lines.push({ pts: mine ? [...path, mine] : path, c: ME, w: 2.5, o: 0.35 });
  if (v.mode2.line && v.phase !== 'lobby') { const { c, deg } = v.mode2.line, R = radiusOf(v.area) * 1.5, at = (off: number, col: string): Line => { const o = dest(c, deg + 90, off); return { pts: [dest(o, deg, R), dest(o, deg + 180, R)], c: col, w: 3, glow: true }; }; lines.push(at(3, TEAM_COLOR.red), at(-3, TEAM_COLOR.blue)); }
  const near = canHunt(v) ? targets(v)[0] : undefined, z = v.phase === 'lobby' ? { now: v.area, next: null, startAt: 0, endAt: 0, moving: false } : v.zone;
  return { bodies, marks: blind ? [] : marks, things: blind && v.me.role !== 'operator' ? things.filter((t) => t.k === 'task' || t.k === 'mission') : things, lines, clock: matchNow, reach: canHunt(v) ? { r: v.cfg.tagRadius, hot: !!near && near.d <= v.cfg.tagRadius } : null, zone: z && { now: z.now, next: z.next, moving: z.moving, at: z.startAt, endAt: z.endAt, alert: !!v.me.out } };
}
export const sides = (v: View): [Team, number][] => (MODES[v.mode].kind === 'hunt' ? [['hunter', v.left.hunter], ['hider', v.left.hider]] : MODES[v.mode].kind === 'teams' ? (['red', 'blue'] as const).map((t) => [t, v.players.filter((p) => p.team === t && p.status !== 'out').length]) : [['solo', v.left.solo]]);
