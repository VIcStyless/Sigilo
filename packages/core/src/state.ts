import type { AltState } from './altitude.ts';
import type { LngLat, Rng, Shape } from './geo.ts';
import type { Fix, GpsState, Quality } from './gps.ts';
import type { ItemId, ModeId, Status, TagMethod, Team } from './ids.ts';
import type { Settings } from './settings.ts';
import type { Zone } from './zone.ts';

export type Phase = 'lobby' | 'hiding' | 'playing' | 'ended';
export type EffectKind = ItemId | 'immune' | 'exposed' | 'stuck' | 'locked' | 'tagcd' | 'antidote' | 'jammed';
export interface Effect { k: EffectKind; until: number; at?: LngLat; who?: string; n?: number; ids?: string[] }

export interface Mission { id: string; k: 'reach' | 'walk' | 'still' | 'coins' | 'dare' | 'task'; goal: number; prog: number; pay: number; at?: LngLat; r?: number; until: number }
export interface Stats {
  dist: number; tags: number; coins: number; rescues: number; pinged: number; items: number; given: number;
  climb: number; survived: number; missions: number; crates: number; close: number; top: number; objectives: number;
}
/** Photos taken when a ping fires: ids of the pictures, from each camera. */
export interface Shots { back?: string; front?: string }
export type Want = 'hunter' | 'hider' | 'watch' | null;

/** Loose per-mode player data. */
export interface PlayerMode {
  target?: string; armed?: boolean; tasks?: number; data?: number; gold?: number; pts?: number; cure?: boolean; labSince?: number;
  flag?: boolean; stops?: number; photoUntil?: number; vote?: string; temp?: { l: number; tr: number; d: number; t: number }; foundAt?: number; clues?: string[]; noiseAt?: number;
  /** mystery: down, but nobody has found the body yet */
  unseen?: boolean;
}
export interface Player {
  id: string; name: string; look: unknown; level: number; bot?: boolean; remote?: boolean; referee?: boolean;
  team: Team; role: string; status: Status; want: Want; ready: boolean; online: boolean; seen: number; joined: number; left?: boolean;
  gps: GpsState | null; fix: Fix | null; alt: AltState; mock?: boolean; fastSince?: number;
  credits: number; wallet: number; cores: number; score: number; pin: string; qr: string; pinFails: number; pinLock: number;
  fx: Effect[]; cds: Partial<Record<ItemId, number>>; bag: ItemId[]; mission: Mission | null; nextMission: number;
  /** match time since they are certainly outside the zone */
  out?: number; punished?: boolean;
  hold?: { id: string; since: number; ms: number };
  /** set when they left on purpose, so coming back within minutes restores them */
  leftAs?: Status; leftAt?: number;
  caughtAt?: number; caughtBy?: string; ecto: number;
  /** every team they have been in during the match, for the replay */
  turns?: [number, Team][];
  st: Stats; odo: LngLat | null; odoAlt: number | null; trail: { t: number; p: LngLat }[];
  m: PlayerMode; cids: string[]; hunted: number; blur?: { c: LngLat; r: number };
  /** unlocked until the match ends */
  kit?: ItemId[];
  /** whether they agree to send photos with their pings, the one being asked for and the last they sent */
  cam?: boolean; snap?: { t: number; until: number }; shots?: Shots;
  /** recording their point of view */
  rec?: boolean;
}

export type ObjKind =
  | 'coin' | 'core' | 'crate' | 'mine' | 'glue' | 'deadzone' | 'nuke' | 'drone' | 'flag' | 'jail' | 'lab' | 'exit' | 'data'
  | 'meteor' | 'body' | 'stop' | 'task' | 'beacon' | 'meet';
export interface Obj {
  id: string; k: ObjKind; at: LngLat; r: number; t: number; until?: number; by?: string; team?: Team; n?: number; x?: string;
  /** flag carrier */
  who?: string; home?: LngLat; named?: boolean;
}
export type Audience = 'all' | Team | string[];
export interface Ping {
  id: string; who: string; at: LngLat; r: number; t: number; until: number; to: Audience; k: 'pos' | 'noise' | 'photo' | 'echo';
  /** ms the position was old when the ping fired */
  age: number; floor?: number | null; media?: string; named: boolean;
  /** `ask`: a photo is on its way. `camAt`: a decoy's old photo waits as long as a real one would take */
  cam?: Shots; camAt?: number; ask?: boolean;
}
export interface Claim { id: string; by: string; target: string; how: TagMethod; t: number; until: number; state: 'open' | 'disputed'; judge?: string; photo?: string; bribe?: number }

export type Outcome = { side: Team | null; ids: string[]; why: string };
export interface RankRow { id: string; place: number; score: number; won: boolean; awards: string[]; xp: number; cores: number }
export interface Result extends Outcome { rank: RankRow[]; at: number; secs: number }

export interface ModeData {
  bomb?: { who: string; from?: string; until: number; next: number };
  red?: { warn: number; from: number; to: number };
  line?: { c: LngLat; deg: number };
  score?: { red: number; blue: number }; golden?: boolean;
  wave?: number; nextWave?: number; labs?: number; nextLab?: number; exit?: boolean; escaped?: number;
  voteAt?: number; moleOut?: boolean; clones?: number; firstClue?: number; nextScore?: number; killer?: string; king?: string; start?: number;
}
export interface MatchState {
  v: 1; id: string; code: string; name: string; round: number;
  mode: ModeId; cfg: Settings; area: Shape; spots: LngLat[];
  phase: Phase; host: string; owner: string; hostGone: number; banned: string[];
  created: number; started: number; huntAt: number; endsAt: number; ended: number;
  pausedAt: number | null; pausedMs: number; sos: { by: string; t: number } | null;
  rng: Rng; seq: number; tickAt: number;
  zone: Zone; zoneTold: number; nextPing: number; freshAsked: boolean; nextIncome: number; nextCrate: number; nextCoin: number;
  players: Record<string, Player>; objs: Obj[]; pings: Ping[]; claims: Claim[];
  altRef: number | null; teamCd: Record<string, number>; m: ModeData; result: Result | null;
  /** every ping photo of the match, for the replay */
  snaps?: { t: number; who: string; cam: Shots }[];
}

/* ---------- what each phone receives: only what that player is allowed to know ---------- */
export interface PubPlayer {
  id: string; name: string; look: unknown; level: number; bot?: boolean; remote?: boolean; referee?: boolean;
  team?: Team; role?: string; status: Status; online: boolean; ready: boolean; want?: Want; score?: number;
  at?: LngLat; acc?: number; hdg?: number | null; spd?: number; q?: Quality; floor?: number | null; gold?: number; flag?: boolean;
  cam?: boolean; rec?: boolean;
}
export interface MeView {
  id: string; team: Team; role: string; status: Status; credits: number; wallet: number; cores: number; score: number; pin: string; qr: string;
  fx: Effect[]; cds: Partial<Record<ItemId, number>>; bag: ItemId[]; mission: Mission | null; blind: boolean; stats: Stats;
  out: { left: number; punished: boolean } | null; edge: number | null; danger: number; ecto: number; mode: PlayerMode;
  hold: { id: string; pct: number } | null; caughtBy?: string; floor: number | null; q: Quality; kit: ItemId[];
  /** match time of the next photo of this player, or 0, and the photo wanted right now */
  shot: number; snap: { t: number; until: number } | null;
}
export interface View {
  id: string; code: string; name: string; round: number; mode: ModeId; cfg: Settings; area: Shape; phase: Phase; host: string;
  mt: number; paused: boolean; sos: { by: string; t: number } | null;
  huntAt: number; endsAt: number; nextPing: number;
  me: MeView; players: PubPlayer[]; pings: Omit<Ping, 'to' | 'camAt' | 'ask'>[]; objs: Obj[]; claims: Claim[];
  zone: { now: Shape; next: Shape | null; startAt: number; endAt: number; moving: boolean } | null;
  mode2: ModeData; result: Result | null; left: { hunter: number; hider: number; solo: number };
}

/* ---------- what a phone may ask for ---------- */
export type Act =
  | { k: 'ready'; on: boolean } | { k: 'want'; side: Want } | { k: 'remote'; on: boolean }
  | { k: 'config'; mode?: ModeId; area?: Shape; cfg?: unknown; name?: string } | { k: 'spots'; spots: LngLat[] }
  | { k: 'start' } | { k: 'rematch' } | { k: 'kick'; who: string } | { k: 'referee'; on: boolean } | { k: 'host'; who: string }
  | { k: 'pause' } | { k: 'resume' } | { k: 'extend'; min: number } | { k: 'end' } | { k: 'calibrate' } | { k: 'meet'; at: LngLat }
  | { k: 'tag'; how: TagMethod; target?: string; pin?: string; qr?: string; photo?: string }
  | { k: 'claim'; id: string; ok: boolean } | { k: 'judge'; id: string; ok: boolean }
  | { k: 'bribe'; id: string; n: number } | { k: 'bribeOk'; id: string; ok: boolean }
  | { k: 'bump'; t: number }
  | { k: 'buy'; item: ItemId; at?: LngLat; who?: string } | { k: 'give'; to: string; n: number }
  | { k: 'beacon'; at: LngLat; x: string } | { k: 'sos' } | { k: 'sosEnd' }
  | { k: 'haunt'; x: 'chill' | 'gift' | 'echo'; who?: string; at?: LngLat }
  | { k: 'use'; item: ItemId } | { k: 'pingcam'; on: boolean } | { k: 'snap'; t: number; back?: string; front?: string } | { k: 'rec'; on: boolean }
  | { k: 'photo'; media: string } | { k: 'noise'; lvl: number } | { k: 'moved' }
  | { k: 'flag' } | { k: 'vote'; who: string } | { k: 'accuse'; who: string } | { k: 'report' };
export type ActErr =
  | 'phase' | 'host' | 'who' | 'far' | 'floor' | 'stale' | 'nobody' | 'pin' | 'wait' | 'immune' | 'locked' | 'side' | 'status' | 'credits' | 'banned'
  | 'item' | 'useless' | 'place' | 'method' | 'off' | 'amount' | 'few' | 'area' | 'paused' | 'late' | 'full' | 'emp' | 'stuck' | 'blind' | 'voted';
export type ActResult = { ok: true; x?: string; n?: number } | { ok: false; err: ActErr; n?: number };

export interface Ev { id: number; t: number; k: EvKind; to: Audience; a?: string; b?: string; n?: number; x?: string; at?: LngLat; cam?: Shots }
export const EV_KINDS = [
  'join', 'leave', 'kicked', 'host', 'start', 'hunt', 'end', 'role', 'fresh', 'ping', 'pinged', 'missed', 'zoneSoon', 'zoneMove', 'out', 'back', 'exposed', 'seen',
  'claim', 'claimed', 'caught', 'disputed', 'void', 'life', 'bribe', 'bribed', 'freed', 'jailbreak', 'buy', 'scan', 'scanned', 'track', 'tracked', 'mine', 'mined', 'glue', 'glued',
  'nuke', 'nuked', 'drone', 'freeze', 'emp', 'blackout', 'jam', 'hunch', 'dead', 'coin', 'core', 'crate', 'opened', 'mission', 'done', 'give', 'target', 'bomb', 'boom', 'flagUp', 'flagDrop',
  'score', 'golden', 'meteor', 'hit', 'lab', 'cure', 'healed', 'data', 'exit', 'escaped', 'photo', 'photoIn', 'vote', 'expelled', 'stop', 'blocked', 'amber', 'red', 'green', 'moved',
  'noise', 'body', 'clue', 'armed', 'summit', 'robbed', 'found', 'sos', 'sosEnd', 'pause', 'resume', 'extend', 'fast', 'mock', 'signal', 'chill', 'gift', 'beacon', 'oracle', 'mole',
  'snapIn', 'xray', 'xrayed', 'rec',
] as const;
export type EvKind = (typeof EV_KINDS)[number];
