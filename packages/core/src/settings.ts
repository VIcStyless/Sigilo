import { clamp } from './geo.ts';
import { ITEM_IDS, TAG_METHODS, t, type L10n, type ModeId } from './ids.ts';

/**
 * Single source of truth for every match option: validation, the settings screen, saved presets
 * and the JSON schema given to the AI are all generated from this table.
 */
export type Group = 'basic' | 'pings' | 'zone' | 'tag' | 'economy' | 'extras' | 'mode';
export const GROUPS: Record<Group, L10n> = {
  basic: t('Partida', 'Match'), pings: t('Pings y radar', 'Pings and radar'), zone: t('Zona', 'Zone'),
  tag: t('Capturas', 'Tagging'), economy: t('Economía y ventajas', 'Economy and items'),
  extras: t('Extras', 'Extras'), mode: t('Ajustes del modo', 'Mode options'),
};
export type Unit = 's' | 'min' | 'm' | '%' | 'cr' | 'km/h' | '';
interface Base { g: Group; label: L10n; help: L10n; modes?: readonly ModeId[]; not?: readonly ModeId[]; adv?: boolean }
export interface NumField extends Base { k: 'num'; min: number; max: number; step: number; def: number; unit: Unit; zero?: L10n }
export interface BoolField extends Base { k: 'bool'; def: boolean }
export interface PickField<O extends string = string> extends Base { k: 'pick'; opts: Record<O, L10n>; def: O }
export interface MultiField<O extends string = string> extends Base { k: 'multi'; opts: readonly O[]; def: readonly O[] }
export type Field = NumField | BoolField | PickField | MultiField;

type X = Partial<Pick<Base, 'modes' | 'not' | 'adv'>> & { zero?: L10n };
const num = (g: Group, min: number, max: number, step: number, def: number, unit: Unit, label: L10n, help: L10n, x: X = {}): NumField =>
  ({ k: 'num', g, min, max, step, def, unit, label, help, ...x });
const bool = (g: Group, def: boolean, label: L10n, help: L10n, x: X = {}): BoolField => ({ k: 'bool', g, def, label, help, ...x });
const opt = <O extends string>(g: Group, opts: Record<O, L10n>, def: NoInfer<O>, label: L10n, help: L10n, x: X = {}): PickField<O> =>
  ({ k: 'pick', g, opts, def, label, help, ...x });
const multi = <O extends string>(g: Group, opts: readonly O[], def: readonly NoInfer<O>[], label: L10n, help: L10n, x: X = {}): MultiField<O> =>
  ({ k: 'multi', g, opts, def, label, help, ...x });

const FFA = ['assassin', 'bomb', 'gold', 'summit', 'royale', 'meteor'] as const satisfies readonly ModeId[];
const NO_PING = ['hotcold', 'meteor', 'summit', 'bomb'] as const satisfies readonly ModeId[];
const none = t('Sin límite', 'No limit'), off = t('Desactivado', 'Off'), auto = t('Automático', 'Automatic');

export const SPEC = {
  durationMin: num('basic', 0, 1440, 5, 30, 'min', t('Duración', 'Length'), t('Desde 5 minutos hasta un día entero. A 0 se juega hasta encontrar a todos.', 'From 5 minutes to a full day. At 0 you play until everyone is found.'), { zero: none }),
  hideSec: num('basic', 0, 3600, 10, 120, 's', t('Tiempo para esconderse', 'Hiding time'), t('Ventaja antes de que empiece la caza.', 'Head start before the hunt begins.')),
  hunters: num('basic', 0, 50, 1, 0, '', t('Cazadores', 'Hunters'), t('En automático hay uno por cada tres escondidos.', 'Automatic picks one for every three hiders.'), { zero: auto, not: [...FFA, 'flag', 'mrx', 'sardines', 'mystery', 'infection'] }),
  onCaught: opt('basic', { join: t('Pasa a cazar', 'Joins the hunt'), out: t('Queda fuera', 'Is out'), jail: t('Va a la cárcel', 'Goes to jail') }, 'join', t('Al ser capturado', 'When caught'), t('Qué ocurre con quien es capturado.', 'What happens to a caught player.'), { modes: ['classic', 'hotcold', 'witness', 'redlight', 'silence', 'mole', 'operator'] }),
  secret: bool('basic', false, t('Roles secretos', 'Secret roles'), t('Nadie sabe quién caza hasta que termina el tiempo de esconderse.', 'Nobody knows who hunts until hiding time ends.'), { not: [...FFA, 'flag', 'mystery'] }),
  maxPlayers: num('basic', 2, 100, 1, 30, '', t('Máximo de jugadores', 'Player limit'), t('Hasta 100, siempre gratis.', 'Up to 100, always free.'), { adv: true }),
  lateJoin: bool('basic', true, t('Entrar con la partida empezada', 'Join in progress'), t('Se puede entrar mientras la gente se esconde. Después, como espectador.', 'Players can join during hiding time. Afterwards, as spectators.'), { adv: true }),

  pingSec: num('pings', 10, 3600, 5, 120, 's', t('Ping cada', 'Ping every'), t('Cada cuánto ven los cazadores dónde estás.', 'How often hunters see where you are.'), { not: NO_PING }),
  pingDynamic: bool('pings', true, t('Pings dinámicos', 'Dynamic pings'), t('Se aceleran hasta el doble según se acerca el final.', 'They speed up to twice as fast towards the end.'), { not: NO_PING }),
  pingVague: num('pings', 0, 500, 10, 0, 'm', t('Pings difusos', 'Vague pings'), t('Enseñan un círculo en el que estás, no el punto exacto.', 'They show a circle you are in, not the exact spot.'), { zero: t('Exactos', 'Exact'), not: NO_PING }),
  pingFirst: bool('pings', true, t('Primer ping inmediato', 'Immediate first ping'), t('La caza empieza con un ping.', 'The hunt starts with a ping.'), { not: NO_PING }),
  pingNames: bool('pings', true, t('Nombres en los pings', 'Names on pings'), t('Los pings dicen de quién son.', 'Pings say who they belong to.'), { adv: true, not: NO_PING }),
  pingShow: num('pings', 0, 600, 5, 0, 's', t('Duración del ping', 'Ping lifetime'), t('Tiempo que se queda en el mapa.', 'How long it stays on the map.'), { zero: t('Hasta el siguiente', 'Until the next one'), adv: true, not: NO_PING }),
  pingCam: opt('pings', { off: t('Sin foto', 'No photo'), back: t('Trasera', 'Rear'), front: t('Delantera', 'Front'), both: t('Las dos', 'Both') }, 'off', t('Cámara en los pings', 'Camera on pings'), t('Cada ping llega con una foto hecha en ese momento. Cada jugador lo acepta antes de empezar y recibe un aviso 5 segundos antes de cada foto.', 'Every ping comes with a photo taken at that moment. Each player agrees before the match and is warned 5 seconds before every photo.'), { not: [...NO_PING, 'witness'] }),
  pingHunters: bool('pings', false, t('Pings mutuos', 'Mutual pings'), t('Los escondidos también ven un ping de los cazadores.', 'Hiders get a ping of the hunters too.'), { not: [...FFA, 'flag', 'mrx', 'sardines', 'mystery'] }),
  heartbeat: bool('pings', true, t('Latido', 'Heartbeat'), t('El móvil late más rápido cuanto más cerca está un cazador. No dice dónde.', 'Your phone beats faster as a hunter gets closer. It never says where.'), { not: ['bomb', 'meteor', 'gold', 'summit'] }),

  shrink: opt('zone', { stages: t('Por fases', 'In stages'), smooth: t('Continua', 'Continuous'), none: t('No encoge', 'Never shrinks') }, 'stages', t('La zona encoge', 'Zone shrinks'), t('Por fases con aviso, segundo a segundo, o nada.', 'In announced stages, second by second, or not at all.'), { not: ['flag', 'mrx'] }),
  stages: num('zone', 1, 10, 1, 4, '', t('Fases', 'Stages'), t('En cuántos pasos se cierra.', 'How many steps it takes to close.'), { adv: true, not: ['flag', 'mrx'] }),
  finalPct: num('zone', 5, 100, 5, 20, '%', t('Tamaño final', 'Final size'), t('Respecto al tamaño inicial.', 'Relative to the starting size.'), { not: ['flag', 'mrx'] }),
  startPct: num('zone', 0, 90, 5, 25, '%', t('Empieza a encoger', 'Starts shrinking'), t('En qué momento de la caza.', 'How far into the hunt.'), { adv: true, not: ['flag', 'mrx'] }),
  zoneOut: opt('zone', { reveal: t('Te ven en directo', 'You are seen live'), caught: t('Quedas capturado', 'You are caught'), warn: t('Solo avisa', 'Only a warning') }, 'reveal', t('Si sales de la zona', 'If you leave the zone'), t('Se aplica al agotar el tiempo de gracia. El margen de error del GPS siempre va a tu favor.', 'Applied once the grace time runs out. GPS error always counts in your favour.')),
  zoneGrace: num('zone', 5, 600, 5, 30, 's', t('Tiempo de gracia', 'Grace time'), t('Lo que puedes estar fuera sin consecuencias.', 'How long you can be outside without consequences.')),

  tagRadius: num('tag', 2, 50, 1, 10, 'm', t('Distancia de captura', 'Tag distance'), t('Ya descuenta el error del GPS de los dos móviles.', 'GPS error of both phones is already discounted.')),
  tagMethods: multi('tag', TAG_METHODS, ['near', 'pin', 'qr', 'bump', 'self'], t('Formas de capturar', 'Ways to tag'), t('Cercanía, PIN, código QR, chocar los móviles, foto o avisar tú mismo. Si el GPS falla, usa cualquiera de las otras.', 'Proximity, PIN, QR code, bumping phones, photo or self-report. If GPS fails, use any of the others.')),
  tagAuto: bool('tag', false, t('Captura automática', 'Automatic tag'), t('Salta al estar 3 segundos a distancia de captura con buena señal.', 'Triggers after 3 seconds within reach with a good signal.')),
  tagConfirm: bool('tag', true, t('Confirmar capturas', 'Confirm tags'), t('El capturado tiene 20 segundos para confirmar o reclamar. Si no responde, vale.', 'The tagged player has 20 seconds to confirm or dispute. No answer counts as caught.')),
  altitude: bool('tag', true, t('Misma planta', 'Same floor'), t('Con barómetro, no se puede capturar a alguien que está en otra planta.', 'With a barometer, you cannot tag someone on another floor.')),

  items: bool('economy', true, t('Tienda de ventajas', 'Item shop'), t('Permite comprar objetos durante la partida.', 'Lets players buy items during the match.')),
  itemsOff: multi('economy', ITEM_IDS, [], t('Objetos prohibidos', 'Banned items'), t('Quita de la tienda los que no quieras.', 'Remove the ones you do not want.'), { adv: true }),
  creditsStart: num('economy', 0, 2000, 10, 100, 'cr', t('Créditos iniciales', 'Starting credits'), t('Con lo que empieza cada jugador.', 'What every player starts with.')),
  creditsMin: num('economy', 0, 100, 1, 10, 'cr', t('Créditos por minuto', 'Credits per minute'), t('A 0 el presupuesto es fijo para toda la partida.', 'At 0 the budget is fixed for the whole match.')),
  creditsTag: num('economy', 0, 500, 5, 60, 'cr', t('Premio por captura', 'Tag reward'), t('También se gana al rescatar o cumplir un objetivo.', 'Also earned for rescues and objectives.')),
  prices: num('economy', 0, 300, 10, 100, '%', t('Precios', 'Prices'), t('Sube o baja toda la tienda. A 0 es gratis.', 'Raises or lowers the whole shop. At 0 it is free.'), { adv: true }),
  wallet: opt('economy', { match: t('Solo de esta partida', 'This match only'), global: t('Monedero global', 'Global wallet'), mixed: t('Mixto', 'Mixed') }, 'match', t('Monedas', 'Coins'), t('Con qué se pagan las ventajas: créditos que nacen y mueren en la partida, Núcleos que recoges en todas, o ambos.', 'What pays for items: credits that live and die in this match, Cores collected across all matches, or both.')),
  walletCap: num('economy', 0, 5000, 50, 300, 'cr', t('Tope del monedero global', 'Global wallet cap'), t('Máximo de Núcleos que cada uno puede traer. Iguala la partida.', 'Most Cores each player may bring. Keeps it fair.'), { adv: true }),
  transfer: opt('economy', { off: t('No', 'No'), team: t('Con tu equipo', 'Within your team'), all: t('Con cualquiera', 'With anyone') }, 'all', t('Transferir puntos', 'Transfer points'), t('Pasa créditos a otro jugador al instante.', 'Send credits to another player instantly.')),
  bribe: bool('economy', true, t('Sobornos', 'Bribes'), t('Al ser capturado puedes ofrecer créditos para que te suelten.', 'When tagged you can offer credits to be let go.'), { not: [...FFA, 'mrx', 'sardines', 'mystery', 'flag'] }),
  coins: num('economy', 0, 80, 1, 12, '', t('Monedas en el mapa', 'Coins on the map'), t('Aparecen en calles peatonales, caminos y parques. Pasa por encima para cogerlas.', 'They appear on footpaths, lanes and parks. Walk over them to collect.'), { zero: off }),
  crateMin: num('economy', 0, 60, 1, 8, 'min', t('Suministros cada', 'Supply drop every'), t('Cae una caja a la vista de todos con créditos u objetos gratis.', 'A crate everyone can see lands with credits or free items.'), { zero: off }),
  missions: bool('economy', true, t('Misiones', 'Missions'), t('Retos personales durante la partida que dan créditos.', 'Personal in-match challenges that pay credits.')),
  perks: bool('economy', false, t('Ventajas por nivel', 'Level perks'), t('Los niveles altos empiezan con unos créditos más.', 'Higher levels start with a few extra credits.'), { adv: true }),

  camera: bool('extras', false, t('Cámara en directo', 'Live camera'), t('Cada jugador puede emitir su cámara, que flota sobre su personaje en el mapa 3D. Siempre lo decide él.', 'Players may stream their camera, floating above their character on the 3D map. Always their choice.')),
  povs: bool('extras', false, t('Grabar la partida', 'Record the match'), t('Quien quiera graba lo que ve con la cámara de su móvil. Al acabar, la repetición enseña la partida desde cada punto de vista. Solo la ven quienes jugaron.', 'Whoever wants to records what they see with their phone camera. Afterwards the replay shows the match from every point of view. Only those who played can watch it.')),
  ghosts: bool('extras', true, t('Fantasmas', 'Ghosts'), t('Los eliminados siguen jugando: asustan, dejan monedas y crean ecos falsos.', 'Eliminated players keep playing: they spook, drop coins and fake echoes.')),
  spectate: opt('extras', { all: t('Todo el mapa', 'The whole map'), team: t('Solo su equipo', 'Their team only'), none: t('Nada', 'Nothing') }, 'team', t('Los eliminados ven', 'Eliminated players see'), t('Evita que alguien chive posiciones.', 'Stops people from leaking positions.'), { adv: true }),
  chatAll: bool('extras', true, t('Chat general', 'All chat'), t('Además del chat de equipo.', 'On top of team chat.')),
  whisper: bool('extras', true, t('Susurros', 'Whispers'), t('Un chat que solo leen quienes están a menos de 40 metros.', 'A chat only people within 40 metres can read.')),
  speedLimit: num('extras', 0, 200, 5, 0, 'km/h', t('Límite de velocidad', 'Speed limit'), t('Avisa a todos si alguien va en vehículo.', 'Tells everyone if someone is using a vehicle.'), { zero: off, adv: true }),

  zeroCount: num('mode', 1, 10, 1, 1, '', t('Pacientes cero', 'Patients zero'), t('Infectados al empezar.', 'Infected players at the start.'), { modes: ['infection'] }),
  cureSec: num('mode', 0, 180, 5, 20, 's', t('Extraer la cura', 'Extract the cure'), t('Tiempo dentro del laboratorio para conseguir el antídoto.', 'Time inside the lab to get the antidote.'), { modes: ['infection'], zero: t('Sin cura', 'No cure') }),
  thawSec: num('mode', 1, 60, 1, 5, 's', t('Tiempo de rescate', 'Rescue time'), t('Lo que tarda un compañero en liberarte.', 'How long a teammate takes to free you.'), { modes: ['freeze', 'jail'] }),
  flagGoal: num('mode', 1, 10, 1, 3, '', t('Banderas para ganar', 'Captures to win'), t('Si hay empate al acabar, decide la bandera de oro.', 'On a tie at time-out, the golden flag decides.'), { modes: ['flag'] }),
  focused: bool('mode', true, t('Pings centrados', 'Focused pings'), t('Solo ves a tu objetivo, y a quien te caza de forma difusa.', 'You only see your target, and your hunter vaguely.'), { modes: ['assassin'] }),
  fuseSec: num('mode', 15, 600, 5, 90, 's', t('Mecha', 'Fuse'), t('Tiempo hasta que explota.', 'Time until it blows.'), { modes: ['bomb'] }),
  fuseHidden: bool('mode', false, t('Mecha oculta', 'Hidden fuse'), t('Nadie sabe cuánto queda.', 'Nobody knows how long is left.'), { modes: ['bomb'] }),
  noReturn: bool('mode', true, t('Sin devolución', 'No tag-backs'), t('No puedes pasársela a quien te la acaba de dar.', 'You cannot pass it back to whoever just gave it to you.'), { modes: ['bomb'] }),
  weaponTasks: num('mode', 1, 10, 1, 3, '', t('Tareas para armarse', 'Tasks to get a weapon'), t('Cada tarea da también una pista sobre el asesino.', 'Every task also gives a clue about the murderer.'), { modes: ['mystery'] }),
  meteorSec: num('mode', 5, 120, 5, 30, 's', t('Oleada cada', 'Wave every'), t('Cada oleada trae más meteoritos.', 'Every wave brings more meteors.'), { modes: ['meteor'] }),
  meteorWarn: num('mode', 5, 90, 5, 20, 's', t('Aviso de impacto', 'Impact warning'), t('Lo que tarda en llenarse el círculo.', 'How long the circle takes to fill.'), { modes: ['meteor'] }),
  meteorR: num('mode', 10, 150, 5, 35, 'm', t('Radio de impacto', 'Impact radius'), t('Tamaño de cada meteorito.', 'Size of each meteor.'), { modes: ['meteor'] }),
  dataGoal: num('mode', 1, 10, 1, 3, '', t('Datos para salir', 'Data to escape'), t('Los que necesita cada escondido para usar la salida.', 'What each hider needs to use the exit.'), { modes: ['extraction'] }),
  photoSec: num('mode', 10, 120, 5, 30, 's', t('Tiempo para la foto', 'Photo time'), t('Si no la envías, sale tu posición exacta.', 'If you do not send it, your exact position is shown.'), { modes: ['witness'] }),
  vipStops: num('mode', 1, 10, 1, 4, '', t('Paradas del VIP', 'VIP stops'), t('Puntos que debe visitar para ganar.', 'Points the VIP must visit to win.'), { modes: ['vip'] }),
  redSec: num('mode', 20, 600, 5, 75, 's', t('Luz roja cada', 'Red light every'), t('De media: nunca sabrás el momento exacto.', 'On average: you never know the exact moment.'), { modes: ['redlight'] }),
  redLen: num('mode', 3, 30, 1, 8, 's', t('Duración de la luz roja', 'Red light length'), t('Si te mueves, te ven.', 'Move and you are seen.'), { modes: ['redlight'] }),
  noise: num('mode', 1, 5, 1, 3, '', t('Sensibilidad al ruido', 'Noise sensitivity'), t('5 oye hasta un susurro. El sonido se mide en tu móvil y nunca se graba ni se envía.', '5 hears a whisper. Sound is measured on your phone and never recorded or sent.'), { modes: ['silence'] }),
} satisfies Record<string, Field>;

export type SettingKey = keyof typeof SPEC;
type ValueOf<F> = F extends { k: 'num' } ? number : F extends { k: 'bool' } ? boolean
  : F extends PickField<infer O> ? O : F extends MultiField<infer O> ? O[] : never;
export type Settings = { -readonly [K in SettingKey]: ValueOf<(typeof SPEC)[K]> };
export const SETTING_KEYS = Object.keys(SPEC) as SettingKey[];

export const appliesTo = (key: SettingKey, mode: ModeId): boolean => {
  const f = SPEC[key] as Field;
  return (!f.modes || f.modes.includes(mode)) && !f.not?.includes(mode);
};

/** Fills gaps with defaults and forces every value into range, whoever wrote it: a host, an old preset or an AI. */
export function cleanSettings(input: unknown, defaults: Partial<Settings> = {}, mode?: ModeId): Settings {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) {
    const f = SPEC[key] as Field, def = defaults[key] ?? f.def, v = Object.hasOwn(src, key) ? src[key] : undefined;
    if (f.k === 'num') {
      const n = typeof v === 'number' && Number.isFinite(v) ? v : (def as number);
      out[key] = clamp(Math.round(n * 100) / 100, f.min, f.max);
    } else if (f.k === 'bool') out[key] = mode && !appliesTo(key, mode) ? false : typeof v === 'boolean' ? v : def;
    else if (f.k === 'pick') out[key] = typeof v === 'string' && Object.hasOwn(f.opts, v) ? v : def;
    else out[key] = Array.isArray(v) ? f.opts.filter((o) => v.includes(o)) : [...(def as string[])];
  }
  return out as Settings;
}
