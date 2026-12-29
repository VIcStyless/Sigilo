import type { LngLat } from './geo.ts';
import type { RawFix } from './gps.ts';
import type { Lang, ModeId } from './ids.ts';
import type { Haptic } from './events.ts';
import type { Look } from './cosmetics.ts';
import type { Achievement, Lifetime } from './progress.ts';
import type { Act, ActResult, Ev, PubPlayer, Shots, View } from './state.ts';

/** Bumped when an old app can no longer talk to the server. */
export const PROTOCOL = 1;

/* ---------- people ---------- */
export type Presence = 'on' | 'play' | 'off';
export interface Person { id: string; name: string; tag: string; look: Look; level: number; bio?: string; on?: Presence; role?: 'admin' | 'mod' }
export type Friendship = 'friend' | 'in' | 'out' | 'blocked';
export interface FriendRow { p: Person; s: Friendship; chat?: string; code?: string }
export interface Me extends Person {
  xp: number; cores: number; owned: string[]; life: Lifetime; done: string[]; created: number; lang: Lang; prefs: Record<string, unknown>; birth: number; muted: number;
  /** what its owner sees of the email, such as v•••@gmail.com; null for a guest */
  mail: string | null;
}
export interface Profile { p: Person; life: Lifetime; done: Achievement['id'][]; created: number; s: Friendship | null; same: number }

/* ---------- chats: private, group, community channel and match, all the same thing ---------- */
export type ChatKind = 'dm' | 'group' | 'channel' | 'match';
export type MsgKind = 'text' | 'img' | 'voice' | 'poll' | 'room' | 'sys' | 'replay';
export interface Poll { q: string; multi: boolean; ends?: number; opts: { x: string; v: string[] }[] }
export interface Msg {
  id: number; chat: string; by: string; t: number; k: MsgKind; x: string;
  /** media id, voice length in seconds and its shape for drawing */
  media?: string; dur?: number; wave?: number[]; ratio?: number;
  re?: number; edited?: boolean; gone?: boolean; rx?: Record<string, string[]>; poll?: Poll; pin?: boolean; cid?: string;
}
export interface ChatInfo {
  id: string; k: ChatKind; name: string; icon?: string; members?: Person[]; owner?: string; comm?: string; last?: Msg; unread: number; mention: boolean; muted: boolean;
  /** last message each member has received and read, for the ticks */
  seen?: Record<string, [got: number, read: number]>; slow?: number; ro?: boolean; topic?: string; cat?: string; pos?: number;
}
export interface Role { id: string; name: string; color: string; perms: number; pos: number }
/** Community permissions, one bit each. */
export const PERM = { manage: 1, channels: 2, roles: 4, kick: 8, messages: 16, events: 32, invite: 64, write: 128, announce: 256, matches: 512 } as const;
export const PERM_ALL = 1023, PERM_MEMBER = PERM.write | PERM.invite | PERM.matches;
export interface CommEvent { id: string; title: string; at: number; place: string; mode?: ModeId; by: string; going: string[] }
export interface Community { id: string; name: string; about: string; icon?: string; color: string; open: boolean; owner: string; count: number; chans: ChatInfo[]; roles: Role[]; mine: { roles: string[]; perms: number } | null; events: CommEvent[]; code?: string; rules: string }

/* ---------- live connection ---------- */
export type ToServer =
  | { k: 'hello'; tok: string; v: number; lang?: Lang; tz?: number }
  | { k: 'clock'; c: number }
  | { k: 'join'; code: string } | { k: 'part'; quit?: boolean } | { k: 'full' }
  | { k: 'fix'; f: RawFix[] }
  | { k: 'act'; cid: string; a: Act }
  | { k: 'say'; cid: string; to: SayTo; x: string; media?: string; dur?: number }
  | { k: 'emote'; x: string }
  | { k: 'cam'; on: boolean; face?: boolean } | { k: 'watch'; who: string[] }
  | { k: 'typing'; chat: string } | { k: 'read'; chat: string; id: number } | { k: 'got'; chat: string; id: number };
export type SayTo = 'all' | 'team' | 'near' | 'ghost';
export interface Said { id: number; cid?: string; by: string; to: SayTo; x: string; t: number; /** walkie-talkie: plays by itself */ media?: string; dur?: number }
/** Sections of the view that changed since the last message. Players travel one by one. */
export type ViewPatch = Partial<Omit<View, 'players' | 'mt'>> & { set?: PubPlayer[]; del?: string[] };
export type ToClient =
  | { k: 'hi'; me: string; now: number; match: string | null; v: number }
  | { k: 'clock'; c: number; s: number }
  | { k: 'view'; full?: View; d?: ViewPatch; mt: number; rt: number; run: boolean }
  /** `track` lets the native tracker report positions for this match and nothing else */
  | { k: 'joined'; id: string; code: string; track: string }
  | { k: 'gone'; why: 'closed' | 'kicked' | 'left' | 'none' }
  | { k: 'ev'; e: Ev[] } | { k: 'res'; cid: string; r: ActResult } | { k: 'said'; m: Said[] }
  | { k: 'emote'; who: string; x: string } | { k: 'cam'; who: string; on: boolean; face?: boolean }
  | { k: 'msg'; m: Msg } | { k: 'msgUp'; m: Msg } | { k: 'seen'; chat: string; who: string; got: number; read: number } | { k: 'typing'; chat: string; who: string }
  | { k: 'on'; who: string; s: Presence } | { k: 'sync'; what: ('me' | 'friends' | 'chats' | 'comms' | 'feedback')[] }
  | { k: 'invite'; by: Person; code: string; mode: ModeId }
  | { k: 'reward'; r: Reward } | { k: 'err'; e: string };
export interface Reward { xp: number; cores: number; level: number; up: number[]; items: string[]; challenges: { id: string; cores: number }[]; achievements: { id: string; cores: number }[]; refund: number; before: { xp: number }; counted: boolean }
/** First byte of a binary message. */
export const BIN = { cam: 1 } as const;

/* ---------- native tracker: works with the app closed ---------- */
/** What the phone's own service hears back every time it posts positions. */
export interface TrackReply {
  on: boolean;
  /** seconds between positions, server clock and seconds until the next ping */
  every: number; now: number; ping?: number;
  /** line for the notification */
  note?: string;
  /** warnings to say or vibrate when the app is not on screen, numbered so none is repeated */
  say?: { n: number; x: string; hap?: Haptic }[];
}
export interface ReplayData { id: string; code: string; mode: ModeId; at: number; from: number; to: number; area: View['area']; zone: { at: number; shape: View['area'] }[]; result: View['result']; people: { id: string; name: string; look: Look; team: string }[]; tracks: Record<string, number[]>; evs: Ev[]; c: LngLat;
  /** only for those who played: photos of the pings and recordings, in match time */
  snaps?: { t: number; who: string; cam: Shots }[]; povs?: Pov[];
  /** who changed teams, and when */
  turns?: Record<string, [number, string][]> }
/** A piece of somebody's recording. Every piece plays on its own. */
export interface Pov { id: string; who: string; t: number; dur: number; side: 'back' | 'front'; snd: boolean }

/* ---------- limits shared by both ends ---------- */
export const LIMITS = { name: 24, bio: 160, text: 2000, say: 240, group: 64, media: 2_500_000, voice: 120, scan: 4_000_000, pov: 4_000_000, povMine: 150_000_000, povMatch: 600_000_000, opts: 10, bug: 4000, minAge: 14, pass: 8 } as const;
export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,22}[\p{L}\p{N}.]$/u;
export const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
