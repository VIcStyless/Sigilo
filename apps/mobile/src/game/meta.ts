import { AirplaneTakeoff, ArrowsMerge, Binoculars, Bomb, Broadcast, Camera, CloudFog, Coins, Copy, Crosshair, CubeTransparent, Crown, Detective, Drone, DropHalf, Eye, EyeClosed, EyeSlash, Eyes, FishSimple, FlagBanner, Footprints, Ghost, HandFist, HeartStraight, Heartbeat, Knife, Lightning, LockKey, Magnet, MapPinLine, MaskSad, Meteor, MoonStars, Mountains, NavigationArrow, Package, Parachute, PersonSimpleRun, Radioactive, Scan, ShieldCheck, ShieldChevron, Siren, Snowflake, SpeakerSlash, Sword, Swap, Target, ThermometerHot, TrafficSignal, TrendUp, UsersThree, Virus, WifiSlash, type Icon } from '@phosphor-icons/react';
import type { ItemId, ModeId, Team, View } from '@sigilo/core';
import { MODES } from '@sigilo/core';
import { L, X } from '../lib/i18n.ts';

export const MODE_ICON: Record<ModeId, Icon> = { classic: Eyes, infection: Virus, jail: LockKey, freeze: Snowflake, flag: FlagBanner, assassin: Crosshair, bomb: Bomb, mrx: Detective, sardines: FishSimple, mystery: Knife, meteor: Meteor, hotcold: ThermometerHot, extraction: AirplaneTakeoff, witness: Camera, mole: MaskSad, vip: ShieldChevron, gold: Coins, summit: Mountains, operator: Broadcast, redlight: TrafficSignal, silence: SpeakerSlash, royale: Sword };
export const ITEM_ICON: Record<ItemId, Icon> = { scan: Scan, drone: Drone, track: Footprints, ghost: Ghost, mine: Target, glue: DropHalf, nuke: Radioactive, deadzone: Siren, zonemove: NavigationArrow, blackout: MoonStars, clones: Copy, thermal: ThermometerHot, snapshot: Camera, camo: EyeSlash, decoy: MapPinLine, shield: ShieldCheck, freeze: Snowflake, undercover: Detective, smoke: CloudFog, gut: Heartbeat, secondlife: HeartStraight, swap: Swap, falsetrail: ArrowsMerge, emp: Lightning, jam: WifiSlash, oracle: Eye, airdrop: Parachute, magnet: Magnet, boost: TrendUp, xray: CubeTransparent };
export { Binoculars, Crown, EyeClosed, HandFist, Package, PersonSimpleRun, UsersThree };

/** Everything that hunts is orange, what hides is ice, and on equal terms everybody is bone. */
export const TEAM_COLOR: Record<Team, string> = { hunter: '#ff6a48', hider: '#7fe7ff', red: '#ff5a6e', blue: '#5aa2ff', solo: '#e9e2cc', spectator: '#9fb0a7' };
export const teamVar = (t: Team): string => (t === 'hunter' ? 'var(--hunt)' : t === 'hider' ? 'var(--hide)' : t === 'red' ? '#ff5a6e' : t === 'blue' ? '#5aa2ff' : t === 'solo' ? 'var(--text)' : 'var(--mute)');
export function teamName(t: Team, mode: ModeId): string {
  const s = MODES[mode].sides; if (t === 'hunter') return s?.hunter ? X(s.hunter) : L('Cazadores', 'Hunters'); if (t === 'hider') return s?.hider ? X(s.hider) : L('Escondidos', 'Hiders');
  return t === 'red' ? L('Rojos', 'Red') : t === 'blue' ? L('Azules', 'Blue') : t === 'solo' ? L('Jugadores', 'Players') : L('Espectadores', 'Spectators');
}
/** "Hunters win", with the article each name needs. */
export function winLine(t: Team, mode: ModeId): string {
  const n = teamName(t, mode), one: Record<string, string> = { 'Mr. X': 'Gana Mr. X', Escolta: 'Gana la escolta', Sardinas: 'Ganan las sardinas', Seguridad: 'Gana seguridad' }, single = ['Mr. X', 'Escort', 'Security', 'Red', 'Blue'].includes(n);
  return L(one[n] ?? `Ganan los ${n.toLowerCase()}`, `${n} ${single ? 'wins' : 'win'}`);
}
/** What you are, in one word or two. */
export function roleName(v: View): string {
  const { team, role, status } = v.me; if (team === 'spectator') return L('Miras la partida', 'Watching'); if (status === 'out') return L('Fantasma', 'Ghost');
  const r: Record<string, string> = { zero: L('Paciente cero', 'Patient zero'), zombie: L('Zombi', 'Zombie'), mole: L('Topo', 'Mole'), vip: 'VIP', operator: L('Operador', 'Operator'), mrx: 'Mr. X', killer: L('Asesino', 'Murderer'), sheriff: L('Con arma', 'Armed') };
  if (r[role]) return r[role];
  if (team === 'hunter') return { infection: L('Zombi', 'Zombie'), jail: L('Poli', 'Cop'), mrx: L('Detective', 'Detective'), sardines: L('Buscador', 'Seeker'), extraction: L('Seguridad', 'Security'), vip: L('Perseguidor', 'Pursuer') }[v.mode as string] ?? L('Cazador', 'Hunter');
  if (team === 'hider') return { infection: L('Superviviente', 'Survivor'), jail: L('Caco', 'Robber'), sardines: L('Sardina', 'Sardine'), extraction: L('Infiltrado', 'Intruder'), vip: L('Escolta', 'Escort') }[v.mode as string] ?? L('Escondido', 'Hider');
  if (team === 'red') return L('Equipo rojo', 'Red team'); if (team === 'blue') return L('Equipo azul', 'Blue team');
  return { assassin: L('Asesino', 'Assassin'), mystery: L('Inocente', 'Innocent'), gold: L('Buscador de oro', 'Prospector'), summit: L('Escalador', 'Climber') }[v.mode as string] ?? L('Contra todos', 'Against everyone');
}
