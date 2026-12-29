import { ITEM_IDS, LIMITS, MODE_IDS, TAG_METHODS, type Act, type RawFix, type ToServer } from '@sigilo/core';
import { z } from 'zod';

/** Shape of everything a phone may send. Anything else is dropped before it reaches the game. */
const id = z.string().min(1).max(64), txt = (n: number) => z.string().max(n);
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
export const shape = z.union([z.object({ kind: z.literal('circle'), c: point, r: z.number().min(10).max(50_000) }), z.object({ kind: z.literal('poly'), pts: z.array(point).min(3).max(60) })]);
const n = z.number().finite();
export const fix = z.object({
  lat: n, lng: n, acc: n, t: n, alt: n.nullish(), altAcc: n.nullish(), ell: z.boolean().optional(), spd: n.nullish(), hdg: n.nullish(), baro: n.nullish(), still: z.boolean().optional(), mock: z.boolean().optional(),
}) satisfies z.ZodType<RawFix>;
const k = <K extends string, S extends z.ZodRawShape>(name: K, s: S = {} as S) => z.object({ k: z.literal(name), ...s });
export const act = z.discriminatedUnion('k', [
  k('ready', { on: z.boolean() }), k('want', { side: z.enum(['hunter', 'hider', 'watch']).nullable() }), k('remote', { on: z.boolean() }),
  k('config', { mode: z.enum(MODE_IDS).optional(), area: shape.optional(), cfg: z.record(z.string(), z.unknown()).optional(), name: txt(60).optional() }), k('spots', { spots: z.array(point).max(400) }),
  k('start'), k('rematch'), k('kick', { who: id }), k('referee', { on: z.boolean() }), k('host', { who: id }), k('pause'), k('resume'), k('extend', { min: n }), k('end'), k('calibrate'), k('meet', { at: point }),
  k('tag', { how: z.enum([...TAG_METHODS, 'auto']), target: id.optional(), pin: txt(8).optional(), qr: txt(16).optional(), photo: id.optional() }), k('claim', { id, ok: z.boolean() }), k('judge', { id, ok: z.boolean() }),
  k('bribe', { id, n }), k('bribeOk', { id, ok: z.boolean() }), k('bump', { t: n }), k('buy', { item: z.enum(ITEM_IDS), at: point.optional(), who: id.optional() }), k('give', { to: id, n }), k('beacon', { at: point, x: txt(12) }),
  k('use', { item: z.enum(ITEM_IDS) }), k('pingcam', { on: z.boolean() }), k('snap', { t: n, back: id.optional(), front: id.optional() }), k('rec', { on: z.boolean() }),
  k('sos'), k('sosEnd'), k('haunt', { x: z.enum(['chill', 'gift', 'echo']), who: id.optional(), at: point.optional() }), k('photo', { media: id }), k('noise', { lvl: n }), k('moved'), k('flag'), k('vote', { who: id }), k('accuse', { who: id }), k('report'),
]);
const parse = z.discriminatedUnion('k', [
  k('hello', { tok: txt(100), v: n, lang: z.enum(['es', 'en']).optional(), tz: n.optional() }), k('clock', { c: n }), k('join', { code: txt(8) }), k('part', { quit: z.boolean().optional() }), k('full'), k('fix', { f: z.array(fix).max(60) }),
  k('act', { cid: txt(40), a: act }), k('say', { cid: txt(40), to: z.enum(['all', 'team', 'near', 'ghost']), x: txt(LIMITS.say), media: id.optional(), dur: n.optional() }), k('emote', { x: txt(16) }), k('cam', { on: z.boolean(), face: z.boolean().optional() }),
  k('watch', { who: z.array(id).max(12) }), k('typing', { chat: id }), k('read', { chat: id, id: n }), k('got', { chat: id, id: n }),
]);
export function wire(raw: string): ToServer | null { try { const r = parse.safeParse(JSON.parse(raw)); return r.success ? (r.data as ToServer) : null; } catch { return null; } }
export const asAct = (a: unknown): Act | null => { const r = act.safeParse(a); return r.success ? (r.data as Act) : null; };
