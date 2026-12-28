import { COSMETICS } from './cosmetics.ts';
import { MODE_IDS, t, type L10n, type ModeId } from './ids.ts';
import { MODES } from './modes.ts';
import { randInt, shuffle } from './geo.ts';
import type { Team } from './ids.ts';
import type { RankRow, Stats } from './state.ts';

/* ---------- levels ---------- */
export const xpToNext = (level: number): number => 80 + 30 * level;
export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1, into = Math.max(0, Math.floor(xp));
  while (into >= xpToNext(level) && level < 200) { into -= xpToNext(level); level++; }
  return { level, into, need: xpToNext(level) };
}
export interface LevelReward { cores: number; items: string[] }
export const levelReward = (level: number): LevelReward => ({ cores: level % 10 === 0 ? 150 : level % 5 === 0 ? 75 : 25, items: Object.values(COSMETICS).filter((c) => c.level === level).map((c) => c.id) });

/* ---------- what one finished match adds ---------- */
export interface Played { mode: ModeId; team: Team; won: boolean; caught: boolean; st: Stats; row: RankRow; humans: number; secs: number; /** local hour when it ended */ hour: number }
export interface Lifetime {
  matches: number; wins: number; huntWins: number; hideWins: number; tags: number; dist: number; coins: number; rescues: number; climb: number; survived: number; missions: number; crates: number;
  given: number; items: number; close: number; night: number; big: number; far: number; modes: ModeId[]; awards: number; bugs: number; scans: number; friends: number;
}
export const emptyLife = (): Lifetime => ({ matches: 0, wins: 0, huntWins: 0, hideWins: 0, tags: 0, dist: 0, coins: 0, rescues: 0, climb: 0, survived: 0, missions: 0, crates: 0, given: 0, items: 0, close: 0, night: 0, big: 0, far: 0, modes: [], awards: 0, bugs: 0, scans: 0, friends: 0 });
/** Practice with bots and very short rounds do not count, so nobody farms rewards alone. */
export const counts = (p: Pick<Played, 'humans' | 'secs'>): boolean => p.humans >= 2 && p.secs >= 180;
export function addPlayed(l: Lifetime, p: Played): Lifetime {
  const hid = p.team !== 'hunter', s = p.st;
  return {
    ...l, matches: l.matches + 1, wins: l.wins + Number(p.won), huntWins: l.huntWins + Number(p.won && !hid), hideWins: l.hideWins + Number(p.won && hid && !p.caught), tags: l.tags + s.tags, dist: l.dist + Math.round(s.dist), coins: l.coins + s.coins,
    rescues: l.rescues + s.rescues, climb: l.climb + Math.round(s.climb), survived: l.survived + Math.round(s.survived / 1000), missions: l.missions + s.missions, crates: l.crates + s.crates, given: l.given + s.given, items: l.items + s.items,
    close: l.close + Number(hid && !p.caught && s.close <= 15), night: l.night + Number(p.hour >= 21 || p.hour < 6), big: Math.max(l.big, p.humans), far: Math.max(l.far, Math.round(s.dist)), modes: l.modes.includes(p.mode) ? l.modes : [...l.modes, p.mode], awards: l.awards + p.row.awards.length,
  };
}

/* ---------- achievements ---------- */
export interface Achievement { id: string; name: L10n; desc: L10n; goal: number; cores: number; of: (l: Lifetime) => number }
const a = (id: string, goal: number, cores: number, of: Achievement['of'], name: L10n, desc: L10n): Achievement => ({ id, goal, cores, of, name, desc });
export const ACHIEVEMENTS: Achievement[] = [
  a('first', 1, 50, (l) => l.matches, t('Primer paso', 'First step'), t('Termina una partida.', 'Finish a match.')),
  a('play25', 25, 150, (l) => l.matches, t('Habitual', 'Regular'), t('Termina 25 partidas.', 'Finish 25 matches.')),
  a('play100', 100, 400, (l) => l.matches, t('De toda la vida', 'Lifer'), t('Termina 100 partidas.', 'Finish 100 matches.')),
  a('wins10', 10, 150, (l) => l.wins, t('Buena racha', 'On a roll'), t('Gana 10 partidas.', 'Win 10 matches.')),
  a('wins50', 50, 400, (l) => l.wins, t('Laureles', 'Laurels'), t('Gana 50 partidas.', 'Win 50 matches.')),
  a('tags10', 10, 80, (l) => l.tags, t('Buen olfato', 'Good nose'), t('Captura a 10 jugadores.', 'Tag 10 players.')),
  a('tags100', 100, 350, (l) => l.tags, t('Sabueso', 'Bloodhound'), t('Captura a 100 jugadores.', 'Tag 100 players.')),
  a('hide5', 5, 100, (l) => l.hideWins, t('Ni rastro', 'Without a trace'), t('Gana 5 veces sin que te capturen.', 'Win 5 times without being caught.')),
  a('hide20', 20, 300, (l) => l.hideWins, t('Invisible', 'Unseen'), t('Gana 20 veces sin que te capturen.', 'Win 20 times without being caught.')),
  a('close5', 5, 150, (l) => l.close, t('Contener la respiración', 'Hold your breath'), t('Ten a un cazador a menos de 15 m en 5 partidas y sal libre.', 'Have a hunter within 15 m in 5 matches and stay free.')),
  a('dist10', 10_000, 100, (l) => l.dist, t('Buenas piernas', 'Good legs'), t('Anda 10 km jugando.', 'Walk 10 km while playing.')),
  a('dist50', 50_000, 300, (l) => l.dist, t('Suela gastada', 'Worn soles'), t('Anda 50 km jugando.', 'Walk 50 km while playing.')),
  a('far5', 5000, 150, (l) => l.far, t('De punta a punta', 'End to end'), t('Anda 5 km en una sola partida.', 'Walk 5 km in a single match.')),
  a('climb100', 100, 80, (l) => l.climb, t('Cuesta arriba', 'Uphill'), t('Sube 100 m de desnivel.', 'Climb 100 m in total.')),
  a('climb1000', 1000, 300, (l) => l.climb, t('Cabra montesa', 'Mountain goat'), t('Sube 1.000 m de desnivel.', 'Climb 1,000 m in total.')),
  a('rescue5', 5, 100, (l) => l.rescues, t('Contad conmigo', 'Count on me'), t('Rescata a 5 compañeros.', 'Rescue 5 teammates.')),
  a('rescue25', 25, 300, (l) => l.rescues, t('Al rescate', 'To the rescue'), t('Rescata a 25 compañeros.', 'Rescue 25 teammates.')),
  a('coins1000', 1000, 120, (l) => l.coins, t('Bolsillos llenos', 'Full pockets'), t('Recoge 1.000 créditos del suelo.', 'Pick up 1,000 credits.')),
  a('crates10', 10, 100, (l) => l.crates, t('Paquetería', 'Special delivery'), t('Abre 10 cajas de suministros.', 'Open 10 supply crates.')),
  a('missions25', 25, 150, (l) => l.missions, t('Con encargo', 'On assignment'), t('Cumple 25 misiones.', 'Complete 25 missions.')),
  a('given500', 500, 120, (l) => l.given, t('Hoy por ti', 'Pass it on'), t('Regala 500 créditos a otros.', 'Give 500 credits to others.')),
  a('night5', 5, 100, (l) => l.night, t('Nocturno', 'Night owl'), t('Juega 5 partidas de noche.', 'Play 5 matches at night.')),
  a('big10', 10, 120, (l) => l.big, t('Cuantos más, mejor', 'The more the merrier'), t('Juega con 10 personas a la vez.', 'Play with 10 people at once.')),
  a('big25', 25, 300, (l) => l.big, t('Medio barrio', 'Half the neighbourhood'), t('Juega con 25 personas a la vez.', 'Play with 25 people at once.')),
  a('modes5', 5, 100, (l) => l.modes.length, t('Con curiosidad', 'Curious'), t('Prueba 5 modos.', 'Try 5 modes.')),
  a('modes22', MODE_IDS.length, 500, (l) => l.modes.length, t('De todo', 'All-rounder'), t('Prueba todos los modos.', 'Try every mode.')),
  a('scan', 1, 80, (l) => l.scans, t('Doble digital', 'Digital double'), t('Escanéate en 3D.', 'Scan yourself in 3D.')),
  a('friends5', 5, 80, (l) => l.friends, t('Cuadrilla', 'Crew'), t('Ten 5 amistades en Sigilo.', 'Have 5 friends on Sigilo.')),
  a('bug', 1, 250, (l) => l.bugs, t('Cazabugs', 'Bug hunter'), t('Avisa de un fallo que acabe corregido.', 'Report a bug that gets fixed.')),
];

/* ---------- challenges ---------- */
export interface Challenge { id: string; text: L10n; goal: number; cores: number; xp: number; mode?: ModeId }
interface Kind { id: string; day: number; week: number; pay: number; text: (n: number, m: ModeId) => L10n; of: (p: Played, m: ModeId) => number }
const min = (n: number): number => Math.round(n / 60);
const KINDS: Kind[] = [
  { id: 'play', day: 1, week: 5, pay: 25, text: (n) => (n === 1 ? t('Juega una partida', 'Play a match') : t(`Juega ${n} partidas`, `Play ${n} matches`)), of: () => 1 },
  { id: 'win', day: 1, week: 3, pay: 40, text: (n) => (n === 1 ? t('Gana una partida', 'Win a match') : t(`Gana ${n} partidas`, `Win ${n} matches`)), of: (p) => Number(p.won) },
  { id: 'walk', day: 1500, week: 8000, pay: 35, text: (n) => t(`Anda ${n / 1000} km jugando`, `Walk ${n / 1000} km while playing`), of: (p) => Math.round(p.st.dist) },
  { id: 'coins', day: 80, week: 400, pay: 30, text: (n) => t(`Recoge ${n} créditos del suelo`, `Pick up ${n} credits`), of: (p) => p.st.coins },
  { id: 'tag', day: 2, week: 10, pay: 35, text: (n) => t(`Captura a ${n} jugadores`, `Tag ${n} players`), of: (p) => p.st.tags },
  { id: 'hide', day: 900, week: 5400, pay: 35, text: (n) => t(`Aguanta ${min(n)} minutos sin que te pillen`, `Last ${min(n)} minutes without being caught`), of: (p) => (p.team === 'hunter' ? 0 : Math.round(p.st.survived / 1000)) },
  { id: 'mission', day: 2, week: 10, pay: 30, text: (n) => t(`Cumple ${n} misiones`, `Complete ${n} missions`), of: (p) => p.st.missions },
  { id: 'rescue', day: 1, week: 5, pay: 40, text: (n) => (n === 1 ? t('Rescata a alguien', 'Rescue someone') : t(`Rescata a ${n} compañeros`, `Rescue ${n} teammates`)), of: (p) => p.st.rescues },
  { id: 'crate', day: 1, week: 4, pay: 35, text: (n) => (n === 1 ? t('Abre una caja de suministros', 'Open a supply crate') : t(`Abre ${n} cajas de suministros`, `Open ${n} supply crates`)), of: (p) => p.st.crates },
  { id: 'items', day: 3, week: 12, pay: 25, text: (n) => t(`Usa ${n} objetos`, `Use ${n} items`), of: (p) => p.st.items },
  { id: 'climb', day: 15, week: 80, pay: 35, text: (n) => t(`Sube ${n} metros de desnivel`, `Climb ${n} metres`), of: (p) => Math.round(p.st.climb) },
  { id: 'give', day: 40, week: 200, pay: 25, text: (n) => t(`Regala ${n} créditos a otros`, `Give ${n} credits to others`), of: (p) => p.st.given },
  { id: 'crowd', day: 1, week: 3, pay: 35, text: (n) => (n === 1 ? t('Juega con 5 personas o más', 'Play with 5 or more people') : t(`Juega ${n} veces con 5 personas o más`, `Play ${n} times with 5 or more people`)), of: (p) => Number(p.humans >= 5) },
  { id: 'nerve', day: 1, week: 3, pay: 45, text: (n) => (n === 1 ? t('Ten a un cazador a menos de 25 m y sal libre', 'Have a hunter within 25 m and stay free') : t(`Ten ${n} veces a un cazador a menos de 25 m y sal libre`, `Stay free ${n} times with a hunter within 25 m`)), of: (p) => Number(p.team !== 'hunter' && !p.caught && p.st.close <= 25) },
  { id: 'mode', day: 1, week: 2, pay: 40, text: (n, m) => (n === 1 ? t(`Juega a ${MODES[m].name.es}`, `Play ${MODES[m].name.en}`) : t(`Juega ${n} veces a ${MODES[m].name.es}`, `Play ${MODES[m].name.en} ${n} times`)), of: (p, m) => Number(p.mode === m) },
];
const seedOf = (s: string): number => { let h = 9; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 387420489); return h ^ (h >>> 9); };
/** Three a day and three a week, the same for everyone, so friends can chase them together. `key` is like `d2026-12-28` or `w2026-53`. */
export function challengesFor(key: string): Challenge[] {
  const week = key.startsWith('w'), rng = { s: seedOf(key) }, mode = MODE_IDS[randInt(rng, 0, MODE_IDS.length - 1)]!;
  const play = KINDS[0]!, rest = shuffle(rng, KINDS.slice(1)).slice(0, 2);
  return [play, ...rest].map((k) => { const goal = week ? k.week : k.day; return { id: `${key}:${k.id}`, text: k.text(goal, mode), goal, cores: week ? k.pay * 3 : k.pay, xp: week ? 120 : 40, ...(k.id === 'mode' && { mode }) }; });
}
export const challengeGain = (c: Challenge, p: Played): number => { const k = KINDS.find((q) => q.id === c.id.split(':')[1]); return k && counts(p) ? k.of(p, c.mode ?? p.mode) : 0; };
export function challengeKeys(now: number, offsetMin = 0): { day: string; week: string; dayEnds: number; weekEnds: number } {
  const DAY = 86_400_000, local = now + offsetMin * 60_000, d0 = Math.floor(local / DAY), week = Math.floor((d0 + 3) / 7); // weeks start on Monday
  return { day: `d${new Date(d0 * DAY).toISOString().slice(0, 10)}`, week: `w${week}`, dayEnds: (d0 + 1) * DAY - offsetMin * 60_000, weekEnds: ((week + 1) * 7 - 3) * DAY - offsetMin * 60_000 };
}
