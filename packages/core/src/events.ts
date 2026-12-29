import { ITEMS } from './items.ts';
import { t, type ItemId, type L10n, type ModeId } from './ids.ts';
import { MODES } from './modes.ts';
import type { Ev, EvKind } from './state.ts';

/**
 * How every event reads, sounds and feels. The live feed, notifications, the spoken pocket mode,
 * the replay and the AI narrator all use this one table.
 */
export type Tone = 'info' | 'good' | 'bad' | 'warn' | 'epic';
export type Sfx = 'tick' | 'ping' | 'pinged' | 'coin' | 'core' | 'buy' | 'alarm' | 'caught' | 'free' | 'win' | 'zone' | 'boom' | 'drop' | 'claim' | 'hush' | 'red' | 'green' | 'bomb' | 'spook' | 'start';
export type Haptic = 'light' | 'heavy' | 'double' | 'long' | 'alarm';
export interface EvCtx { ev: Ev; me: string; mode: ModeId; name: (id?: string) => string }
export interface EvDef {
  tone: Tone; sfx?: Sfx; hap?: Haptic;
  /** none: only sound or logic. feed: one line. toast: also on top of the map. banner: takes over the screen for a moment. */
  show: 'none' | 'feed' | 'toast' | 'banner';
  /** read aloud in pocket mode */
  say?: boolean;
  text: (c: EvCtx) => L10n;
}
type T = EvDef['text'];
const d = (tone: Tone, show: EvDef['show'], text: T, x: Partial<EvDef> = {}): EvDef => ({ tone, show, text, ...x });
const same = (es: string, en: string): T => () => t(es, en);
/** One text for the player it happens to and another for the rest. */
const mine = (who: 'a' | 'b', me: T, rest: T): T => (c) => (c.ev[who] === c.me ? me(c) : rest(c));
const item = (x?: string): L10n => ITEMS[x as ItemId]?.name ?? t('Objeto', 'Item');
const A = (c: EvCtx): string => c.name(c.ev.a), B = (c: EvCtx): string => c.name(c.ev.b), N = (c: EvCtx): number => c.ev.n ?? 0;
const team = (x?: string): L10n => (x === 'red' ? t('rojo', 'red') : t('azul', 'blue'));

const why: Record<string, T> = {
  zone: (c) => t(`${B(c)} cae fuera de la zona`, `${B(c)} is lost outside the zone`),
  nuke: (c) => t(`El pulso orbital alcanza a ${B(c)}`, `The orbital pulse gets ${B(c)}`),
  accuse: (c) => t(`${B(c)} cae tras una acusación`, `${B(c)} falls after an accusation`),
  self: (c) => t(`${B(c)} reconoce que le han pillado`, `${B(c)} admits being caught`),
};
const roles: Record<string, L10n> = {
  hunter: t('Te toca cazar. Espera a que se escondan.', 'You are hunting. Wait while they hide.'),
  hider: t('Te toca esconderte. ¡Corre!', 'You are hiding. Run!'),
  solo: t('Vas por tu cuenta. Todos son rivales.', 'You are on your own. Everyone is a rival.'),
  red: t('Equipo rojo. Colocad bien vuestra bandera.', 'Red team. Place your flag well.'), blue: t('Equipo azul. Colocad bien vuestra bandera.', 'Blue team. Place your flag well.'),
  killer: t('Eres el asesino. Que nadie lo sepa.', 'You are the murderer. Let nobody know.'), civil: t('Eres inocente. Haz tareas y ata cabos.', 'You are innocent. Do tasks and connect the dots.'),
  zero: t('Eres el paciente cero. Contágialos a todos.', 'You are patient zero. Infect them all.'), mrx: t('Eres Mr. X. Que no te rodeen.', 'You are Mr. X. Do not get surrounded.'),
  first: t('Escóndete donde quepan todos.', 'Hide somewhere everyone can fit.'), vip: t('Eres el VIP. Visita todas las paradas.', 'You are the VIP. Visit every stop.'), guard: t('Protege al VIP: puedes frenar a los cazadores.', 'Protect the VIP: you can hold hunters back.'),
  operator: t('Eres los ojos del equipo. Tú ves el mapa, ellos no.', 'You are the eyes of the team. You see the map, they do not.'), mole: t('Eres el infiltrado. Ayuda a los escondidos sin que se note.', 'You are the mole. Help the hiders without being noticed.'),
};

export const EVENTS: Record<EvKind, EvDef> = {
  join: d('info', 'feed', (c) => t(`${A(c)} entra`, `${A(c)} joined`)),
  leave: d('info', 'feed', (c) => t(`${A(c)} se va`, `${A(c)} left`)),
  kicked: d('info', 'feed', (c) => t(`${A(c)} sale de la sala por decisión del anfitrión`, `${A(c)} was removed by the host`)),
  host: d('info', 'feed', mine('a', same('Ahora llevas tú la partida', 'You are the host now'), (c) => t(`${A(c)} lleva ahora la partida`, `${A(c)} is the host now`))),
  start: d('epic', 'banner', (c) => t(`¡A esconderse! ${Math.round(N(c) / 60) || 1} min`, `Hide! ${Math.round(N(c) / 60) || 1} min`), { sfx: 'start', hap: 'heavy', say: true }),
  hunt: d('epic', 'banner', same('Empieza la caza', 'The hunt begins'), { sfx: 'alarm', hap: 'long', say: true }),
  end: d('epic', 'none', same('Fin de la partida', 'Match over'), { sfx: 'win', hap: 'long', say: true }),
  role: d('epic', 'banner', (c) => roles[c.ev.x ?? ''] ?? MODES[c.mode].line, { sfx: 'claim', hap: 'heavy', say: true }),
  fresh: d('info', 'none', same('Ping en unos segundos', 'Ping in a few seconds'), { sfx: 'tick' }),
  ping: d('info', 'none', same('Ping', 'Ping'), { sfx: 'ping' }),
  pinged: d('warn', 'toast', (c) => (N(c) ? t('Ping: ven la zona donde estás', 'Ping: they see roughly where you are') : t('Ping: acaban de ver dónde estás', 'Ping: they just saw where you are')), { sfx: 'pinged', hap: 'double', say: true }),
  missed: d('good', 'toast', (c) => (c.ev.x === 'camo' ? t('El camuflaje te ha ocultado', 'Camouflage kept you hidden') : c.ev.x === 'decoy' ? t('Han visto tu señuelo', 'They saw your decoy') : t('El intercambio ha funcionado', 'The swap worked')), { sfx: 'hush', hap: 'light', say: true }),
  snapIn: d('good', 'feed', (c) => (c.ev.a ? t(`Llega la foto del ping de ${A(c)}`, `The photo of ${A(c)}’s ping arrives`) : t('Llega la foto de un ping', 'The photo of a ping arrives')), { sfx: 'tick', hap: 'light' }),
  xray: d('good', 'toast', (c) => (N(c) ? t(`Rayos X: ${N(c)} ${N(c) === 1 ? 'rival' : 'rivales'} cerca`, `X-ray: ${N(c)} ${N(c) === 1 ? 'rival' : 'rivals'} nearby`) : t('Rayos X: no hay nadie cerca', 'X-ray: nobody nearby')), { sfx: 'ping', hap: 'heavy', say: true }),
  xrayed: d('bad', 'toast', same('Alguien te ve con rayos X', 'Someone sees you with X-ray'), { sfx: 'pinged', hap: 'alarm', say: true }),
  rec: d('info', 'feed', (c) => (c.ev.x === 'on' ? t(`${A(c)} graba lo que ve`, `${A(c)} is recording what they see`) : t(`${A(c)} deja de grabar`, `${A(c)} stops recording`))),
  zoneSoon: d('warn', 'toast', (c) => t(`La zona se mueve en ${N(c)} s`, `The zone moves in ${N(c)} s`), { sfx: 'zone', say: true }),
  zoneMove: d('warn', 'toast', same('La zona se está cerrando', 'The zone is closing'), { sfx: 'zone', hap: 'light', say: true }),
  out: d('bad', 'toast', (c) => t(`Fuera de la zona. Vuelve en ${N(c)} s`, `Outside the zone. Get back in ${N(c)} s`), { sfx: 'alarm', hap: 'alarm', say: true }),
  back: d('good', 'toast', same('Estás dentro otra vez', 'You are back inside'), { hap: 'light', say: true }),
  exposed: d('bad', 'toast', same('Te están viendo en directo', 'You are visible live'), { sfx: 'alarm', hap: 'alarm', say: true }),
  seen: d('good', 'toast', (c) => t(`${A(c)} está a la vista`, `${A(c)} is in sight`), { sfx: 'ping', hap: 'light', say: true }),
  claim: d('warn', 'none', (c) => t(`${A(c)} dice que te ha pillado`, `${A(c)} says they caught you`), { sfx: 'claim', hap: 'long', say: true }),
  claimed: d('info', 'toast', (c) => t(`Esperando a ${B(c)}`, `Waiting for ${B(c)}`), { hap: 'light' }),
  caught: d('bad', 'toast', mine('b', (c) => (c.ev.a ? t(`${A(c)} te ha capturado`, `${A(c)} caught you`) : t('Has caído', 'You are down')), mine('a', (c) => t(`Has capturado a ${B(c)}`, `You caught ${B(c)}`), (c) => why[c.ev.x ?? '']?.(c) ?? t(`${A(c)} captura a ${B(c)}`, `${A(c)} catches ${B(c)}`))), { sfx: 'caught', hap: 'heavy', say: true }),
  disputed: d('warn', 'toast', (c) => t(`${B(c)} no está de acuerdo. Alguien neutral decide.`, `${B(c)} disagrees. Someone neutral decides.`), { sfx: 'claim', hap: 'double' }),
  void: d('info', 'toast', (c) => t(`La captura de ${B(c)} no vale`, `The tag on ${B(c)} does not count`), { sfx: 'free' }),
  life: d('epic', 'toast', mine('a', same('Segunda vida: tienes 45 segundos para huir', 'Second life: you have 45 seconds to run'), (c) => t(`${A(c)} escapa con una segunda vida`, `${A(c)} escapes with a second life`)), { sfx: 'free', hap: 'heavy', say: true }),
  bribe: d('warn', 'none', (c) => t(`${A(c)} te ofrece ${N(c)} créditos`, `${A(c)} offers you ${N(c)} credits`), { sfx: 'coin', hap: 'double', say: true }),
  bribed: d('good', 'toast', mine('a', (c) => t(`${B(c)} acepta y te deja ir`, `${B(c)} accepts and lets you go`), (c) => t(`Te quedas ${N(c)} créditos de ${A(c)}`, `You keep ${N(c)} credits from ${A(c)}`)), { sfx: 'coin', hap: 'heavy', say: true }),
  freed: d('good', 'toast', mine('a', same('Libertad. Tienes unos segundos de ventaja', 'Free again. You get a few seconds head start'), (c) => (c.ev.b ? t(`${B(c)} rescata a ${A(c)}`, `${B(c)} rescues ${A(c)}`) : t(`${A(c)} vuelve a moverse`, `${A(c)} can move again`))), { sfx: 'free', hap: 'heavy', say: true }),
  jailbreak: d('epic', 'banner', (c) => t(`¡Fuga! ${A(c)} libera a ${N(c)}`, `Jailbreak! ${A(c)} frees ${N(c)}`), { sfx: 'free', hap: 'heavy', say: true }),
  buy: d('good', 'none', (c) => t(`${item(c.ev.x).es} en marcha`, `${item(c.ev.x).en} is on`), { sfx: 'buy', hap: 'light' }),
  scan: d('good', 'toast', (c) => (N(c) ? t(`El escáner ve a ${N(c)}`, `The scanner sees ${N(c)}`) : t('El escáner no ve a nadie', 'The scanner sees nobody')), { sfx: 'ping', hap: 'light', say: true }),
  scanned: d('bad', 'toast', same('Un escáner te ha encontrado', 'A scanner found you'), { sfx: 'pinged', hap: 'alarm', say: true }),
  track: d('good', 'toast', (c) => (c.ev.x === 'still' ? t('El rastro dice que apenas se ha movido', 'The trail says they barely moved') : t(`El rastro va hacia ${compass(N(c)).es}`, `The trail leads ${compass(N(c)).en}`)), { sfx: 'ping', say: true }),
  tracked: d('warn', 'toast', same('Alguien sigue tu rastro', 'Someone is following your trail'), { sfx: 'pinged', hap: 'double', say: true }),
  mine: d('good', 'toast', (c) => t(`${A(c)} ha activado una mina`, `${A(c)} set off a mine`), { sfx: 'boom', hap: 'heavy', say: true }),
  mined: d('bad', 'toast', same('Has pisado una mina sónica: te ven 6 segundos', 'You hit a sonic mine: they see you for 6 seconds'), { sfx: 'boom', hap: 'alarm', say: true }),
  glue: d('good', 'toast', (c) => t(`${A(c)} se ha quedado en el pegamento`, `${A(c)} is stuck in the glue`), { sfx: 'boom', hap: 'heavy', say: true }),
  glued: d('bad', 'toast', (c) => t(`Pegamento: quédate aquí ${N(c)} s o te verán`, `Glue: stay here for ${N(c)} s or be seen`), { sfx: 'alarm', hap: 'alarm', say: true }),
  nuke: d('bad', 'banner', (c) => t(`Pulso orbital en ${N(c)} s. Mira el mapa`, `Orbital pulse in ${N(c)} s. Check the map`), { sfx: 'alarm', hap: 'alarm', say: true }),
  nuked: d('epic', 'toast', (c) => (N(c) ? t(`El pulso alcanza a ${N(c)}`, `The pulse hits ${N(c)}`) : t('El pulso no alcanza a nadie', 'The pulse hits nobody')), { sfx: 'boom', hap: 'long', say: true }),
  drone: d('warn', 'toast', same('Hay un dron vigilando', 'A drone is watching'), { sfx: 'zone', say: true }),
  freeze: d('bad', 'toast', (c) => t(`Congelación: no puedes capturar en ${N(c)} s`, `Frozen: you cannot tag for ${N(c)} s`), { sfx: 'alarm', hap: 'long', say: true }),
  emp: d('bad', 'toast', (c) => t(`PEM: tienda bloqueada ${N(c)} s`, `EMP: shop locked for ${N(c)} s`), { sfx: 'spook', hap: 'long', say: true }),
  blackout: d('bad', 'toast', (c) => t(`Apagón: sin mapa durante ${N(c)} s`, `Blackout: no map for ${N(c)} s`), { sfx: 'spook', hap: 'long', say: true }),
  jam: d('info', 'toast', same('Interferencia: el próximo ping llega un minuto tarde', 'Jammed: the next ping is a minute late'), { sfx: 'hush', say: true }),
  hunch: d('warn', 'toast', (c) => t(`Corazonada: alguien a unos ${N(c)} m`, `Hunch: someone about ${N(c)} m away`), { sfx: 'pinged', hap: 'double', say: true }),
  dead: d('warn', 'toast', same('Se ha abierto una zona muerta', 'A dead zone has opened'), { sfx: 'zone', say: true }),
  coin: d('good', 'none', (c) => t(`+${N(c)} créditos`, `+${N(c)} credits`), { sfx: 'coin', hap: 'light' }),
  core: d('epic', 'toast', (c) => t(`+${N(c)} Núcleos para tu monedero`, `+${N(c)} Cores for your wallet`), { sfx: 'core', hap: 'light' }),
  crate: d('info', 'toast', same('Cae una caja de suministros', 'A supply crate is landing'), { sfx: 'drop', say: true }),
  opened: d('info', 'feed', (c) => t(`${A(c)} abre los suministros`, `${A(c)} opens the supplies`)),
  mission: d('info', 'toast', (c) => mission(c.ev.x), { sfx: 'claim' }),
  done: d('good', 'toast', (c) => t(`Misión cumplida: +${N(c)} créditos`, `Mission done: +${N(c)} credits`), { sfx: 'coin', hap: 'light', say: true }),
  give: d('good', 'toast', mine('a', (c) => t(`Envías ${N(c)} créditos a ${B(c)}`, `You send ${N(c)} credits to ${B(c)}`), (c) => t(`${A(c)} te envía ${N(c)} créditos`, `${A(c)} sends you ${N(c)} credits`)), { sfx: 'coin', hap: 'light' }),
  target: d('epic', 'banner', (c) => t(`Tu objetivo: ${B(c)}`, `Your target: ${B(c)}`), { sfx: 'claim', hap: 'heavy', say: true }),
  bomb: d('warn', 'toast', mine('a', same('¡Tienes la bomba! Pásala', 'You have the bomb! Pass it on'), (c) => t(`${A(c)} tiene la bomba`, `${A(c)} has the bomb`)), { sfx: 'bomb', hap: 'heavy', say: true }),
  boom: d('epic', 'banner', mine('a', same('La bomba te ha explotado', 'The bomb went off on you'), (c) => t(`La bomba explota con ${A(c)}`, `The bomb goes off on ${A(c)}`)), { sfx: 'boom', hap: 'long', say: true }),
  flagUp: d('warn', 'toast', (c) => t(`${A(c)} lleva la bandera del equipo ${team(c.ev.x).es}`, `${A(c)} has the ${team(c.ev.x).en} flag`), { sfx: 'alarm', hap: 'double', say: true }),
  flagDrop: d('info', 'toast', (c) => t(`La bandera del equipo ${team(c.ev.x).es} vuelve a su sitio`, `The ${team(c.ev.x).en} flag returns to base`), { sfx: 'free', say: true }),
  score: d('epic', 'banner', (c) => t(`Punto para el equipo ${team(c.ev.x).es}`, `The ${team(c.ev.x).en} team scores`), { sfx: 'win', hap: 'long', say: true }),
  golden: d('epic', 'banner', same('Empate. La próxima bandera gana', 'Tied. Next flag wins'), { sfx: 'alarm', hap: 'long', say: true }),
  meteor: d('warn', 'toast', (c) => t(`Oleada ${N(c)}: aléjate de los círculos`, `Wave ${N(c)}: stay clear of the circles`), { sfx: 'alarm', hap: 'double', say: true }),
  hit: d('bad', 'toast', mine('a', same('Te ha caído un meteorito', 'A meteor hit you'), (c) => t(`Un meteorito alcanza a ${A(c)}`, `A meteor hits ${A(c)}`)), { sfx: 'boom', hap: 'long', say: true }),
  lab: d('epic', 'toast', same('Ha aparecido un laboratorio con la cura', 'A lab with the cure has appeared'), { sfx: 'drop', hap: 'double', say: true }),
  cure: d('good', 'toast', mine('a', same('Tienes el antídoto: acércate a un zombi', 'You have the antidote: get close to a zombie'), (c) => t(`${A(c)} consigue el antídoto`, `${A(c)} gets the antidote`)), { sfx: 'free', hap: 'heavy', say: true }),
  healed: d('good', 'toast', mine('b', same('Te han curado', 'You have been cured'), (c) => t(`${A(c)} cura a ${B(c)}`, `${A(c)} cures ${B(c)}`)), { sfx: 'free', hap: 'heavy', say: true }),
  data: d('good', 'toast', (c) => t(`Datos conseguidos: ${N(c)}`, `Data collected: ${N(c)}`), { sfx: 'core', hap: 'light', say: true }),
  exit: d('epic', 'banner', same('Se abre la salida', 'The exit is open'), { sfx: 'drop', hap: 'long', say: true }),
  escaped: d('good', 'toast', mine('a', same('Has escapado', 'You escaped'), (c) => t(`${A(c)} escapa`, `${A(c)} escapes`)), { sfx: 'win', hap: 'heavy', say: true }),
  photo: d('warn', 'none', (c) => t(`Haz una foto en ${N(c)} s o saldrá tu posición exacta`, `Take a photo within ${N(c)} s or your exact position is shown`), { sfx: 'claim', hap: 'long', say: true }),
  photoIn: d('info', 'toast', (c) => t(`Llega una foto de ${A(c)}`, `A photo from ${A(c)} arrives`), { sfx: 'ping', hap: 'light' }),
  vote: d('info', 'feed', (c) => t(`${A(c)} sospecha de ${B(c)} (${N(c)})`, `${A(c)} suspects ${B(c)} (${N(c)})`)),
  expelled: d('epic', 'banner', (c) => (c.ev.x === 'mole' ? t(`${B(c)} era el infiltrado`, `${B(c)} was the mole`) : t(`${B(c)} no tenía culpa`, `${B(c)} was innocent`)), { sfx: 'caught', hap: 'long', say: true }),
  stop: d('good', 'toast', (c) => t(`El VIP completa la parada ${N(c)}`, `The VIP completes stop ${N(c)}`), { sfx: 'core', hap: 'light', say: true }),
  blocked: d('good', 'toast', mine('b', (c) => t(`${A(c)} te ha frenado 45 segundos`, `${A(c)} holds you for 45 seconds`), (c) => t(`${A(c)} frena a ${B(c)}`, `${A(c)} holds back ${B(c)}`)), { sfx: 'caught', hap: 'heavy', say: true }),
  amber: d('warn', 'banner', same('Prepárate para parar', 'Get ready to stop'), { sfx: 'tick', hap: 'double', say: true }),
  red: d('bad', 'banner', same('¡Luz roja! Quieto', 'Red light! Freeze'), { sfx: 'red', hap: 'long', say: true }),
  green: d('good', 'toast', same('Luz verde', 'Green light'), { sfx: 'green', hap: 'light', say: true }),
  moved: d('bad', 'toast', same('Te has movido: te ven 10 segundos', 'You moved: they see you for 10 seconds'), { sfx: 'alarm', hap: 'alarm', say: true }),
  noise: d('good', 'toast', same('Se ha oído algo', 'Something was heard'), { sfx: 'spook', hap: 'light', say: true }),
  body: d('epic', 'banner', (c) => t(`${A(c)} encuentra a ${B(c)} sin vida`, `${A(c)} finds ${B(c)} dead`), { sfx: 'spook', hap: 'long', say: true }),
  clue: d('info', 'toast', (c) => clueText(c.ev.x ?? '', c.name), { sfx: 'claim', hap: 'light' }),
  armed: d('epic', 'toast', same('Tienes un arma. Solo una acusación: acierta', 'You are armed. One accusation only: make it count'), { sfx: 'core', hap: 'heavy' }),
  summit: d('info', 'toast', mine('a', same('Vas en cabeza: todos te ven', 'You are in the lead: everyone sees you'), (c) => t(`${A(c)} se pone en cabeza`, `${A(c)} takes the lead`)), { sfx: 'claim', say: true }),
  robbed: d('warn', 'toast', mine('b', (c) => t(`Pierdes ${N(c)}`, `You lose ${N(c)}`), mine('a', (c) => t(`Robas ${N(c)} a ${B(c)}`, `You steal ${N(c)} from ${B(c)}`), (c) => (c.ev.a ? t(`${A(c)} roba a ${B(c)}`, `${A(c)} robs ${B(c)}`) : t(`${B(c)} pierde ${N(c)}`, `${B(c)} loses ${N(c)}`)))), { sfx: 'coin', hap: 'double' }),
  found: d('good', 'toast', (c) => t(`${A(c)} os ha encontrado y se queda`, `${A(c)} found you and stays`), { sfx: 'hush', hap: 'light' }),
  sos: d('bad', 'banner', (c) => t(`Emergencia: ${A(c)} necesita ayuda. Partida detenida`, `Emergency: ${A(c)} needs help. Match stopped`), { sfx: 'alarm', hap: 'alarm', say: true }),
  sosEnd: d('good', 'toast', same('Todo en orden. La partida sigue', 'All clear. The match goes on'), { sfx: 'free', say: true }),
  pause: d('info', 'banner', same('Partida en pausa', 'Match paused'), { hap: 'light', say: true }),
  resume: d('info', 'toast', same('La partida sigue', 'The match goes on'), { sfx: 'start', hap: 'heavy', say: true }),
  extend: d('info', 'toast', (c) => t(`${N(c)} minutos más`, `${N(c)} more minutes`), { say: true }),
  fast: d('warn', 'toast', (c) => t(`${A(c)} va demasiado rápido. ¿Un vehículo?`, `${A(c)} is moving too fast. A vehicle?`)),
  mock: d('warn', 'toast', (c) => t(`El móvil de ${A(c)} usa una ubicación simulada`, `${A(c)}’s phone is using a mock location`)),
  signal: d('warn', 'toast', same('Tu móvil lleva un rato sin GPS. Sal a cielo abierto o usa el PIN', 'Your phone has had no GPS for a while. Get under open sky or use your PIN'), { hap: 'double', say: true }),
  chill: d('warn', 'toast', same('Un escalofrío te recorre la espalda', 'A chill runs down your spine'), { sfx: 'spook', hap: 'long' }),
  gift: d('good', 'toast', (c) => t(`Consigues ${item(c.ev.x).es} gratis`, `You get a free ${item(c.ev.x).en}`), { sfx: 'core', hap: 'light', say: true }),
  beacon: d('info', 'toast', (c) => t(`${A(c)}: ${beacon(c.ev.x).es}`, `${A(c)}: ${beacon(c.ev.x).en}`), { sfx: 'tick', hap: 'light', say: true }),
  oracle: d('good', 'toast', same('El oráculo marca dónde acabará la zona', 'The oracle shows where the zone will end'), { sfx: 'core' }),
  mole: d('warn', 'banner', same('Hay un infiltrado entre los cazadores', 'There is a mole among the hunters'), { sfx: 'spook', hap: 'long', say: true }),
};

const DIRS: L10n[] = [t('el norte', 'north'), t('el noreste', 'north-east'), t('el este', 'east'), t('el sureste', 'south-east'), t('el sur', 'south'), t('el suroeste', 'south-west'), t('el oeste', 'west'), t('el noroeste', 'north-west')];
export function compass(deg: number): L10n { return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!; }
export const BEACONS = { here: t('Aquí', 'Here'), danger: t('Peligro', 'Danger'), go: t('Vamos', 'Go'), help: t('Ayuda', 'Help'), look: t('Mirad esto', 'Look at this') } as const;
const beacon = (x?: string): L10n => BEACONS[x as keyof typeof BEACONS] ?? BEACONS.here;
export function mission(k?: string): L10n {
  return k === 'reach' ? t('Misión: llega al punto marcado', 'Mission: reach the marked spot') : k === 'walk' ? t('Misión: camina 400 metros', 'Mission: walk 400 metres')
    : k === 'coins' ? t('Misión: recoge 3 monedas', 'Mission: collect 3 coins') : k === 'still' ? t('Misión: aguanta 90 segundos sin moverte', 'Mission: stay put for 90 seconds')
    : t('Misión: aguanta 20 segundos cerca de un cazador', 'Mission: last 20 seconds near a hunter');
}
export function clueText(x: string, name: (id?: string) => string): L10n {
  const [k, v = ''] = x.split(':');
  return k === 'not' ? t(`Pista: ${name(v)} es inocente`, `Clue: ${name(v)} is innocent`) : k === 'more' ? t(`Pista: el asesino ha andado más de ${v} m`, `Clue: the murderer has walked over ${v} m`)
    : k === 'less' ? t(`Pista: el asesino ha andado menos de ${v} m`, `Clue: the murderer has walked under ${v} m`) : t(`Pista: el asesino estaba a menos de ${v} m de ti`, `Clue: the murderer was within ${v} m of you`);
}
export const WHY: Record<string, L10n> = {
  caught: t('No queda nadie escondido', 'Nobody is left hiding'), time: t('Se acabó el tiempo', 'Time is up'), last: t('Queda uno en pie', 'Last one standing'), points: t('Más puntos al acabar', 'Most points at the end'),
  flags: t('Banderas capturadas', 'Flags captured'), draw: t('Empate', 'Draw'), alone: t('No quedan rivales', 'No rivals left'), justice: t('El asesino ha caído', 'The murderer is down'), murder: t('El asesino se sale con la suya', 'The murderer gets away with it'),
  vip: t('El VIP decide la partida', 'The VIP decides the match'), escaped: t('Fuga conseguida', 'Escape complete'), cured: t('Infección erradicada', 'Infection wiped out'), found: t('Todos en el escondite', 'Everyone in the hiding place'), host: t('El anfitrión la ha terminado', 'Ended by the host'),
};
export const AWARDS: Record<string, L10n> = {
  mvp: t('Mejor jugada', 'Most valuable'), hunter: t('Más capturas', 'Most tags'), runner: t('Más metros', 'Longest distance'), ghost: t('Invisible', 'Unseen'), rescuer: t('Al rescate', 'To the rescue'), climber: t('Más desnivel', 'Highest climb'),
  rich: t('Más monedas', 'Most coins'), generous: t('Más generoso con el equipo', 'Most generous'), close: t('Por los pelos', 'By a whisker'),
};
export const ERRORS: Record<string, L10n> = {
  phase: t('Ahora no se puede', 'Not right now'), host: t('Solo quien lleva la partida', 'Only the host can do that'), who: t('Con esa persona no', 'Not with that player'), far: t('Demasiado lejos', 'Too far away'),
  floor: t('Está en otra planta', 'They are on another floor'), stale: t('Tu GPS no está al día. Prueba el PIN o el código QR', 'Your GPS is out of date. Try the PIN or QR code'), nobody: t('No hay nadie a tu alcance', 'Nobody within reach'), pin: t('Ese código no es de ningún rival', 'That code matches no rival'),
  wait: t('Espera un momento', 'Wait a moment'), immune: t('Es inmune ahora mismo', 'They are immune right now'), locked: t('Estás congelado', 'You are frozen'), side: t('No es rival tuyo', 'They are not your rival'), status: t('En tu estado no puedes', 'You cannot do that right now'),
  credits: t('No te llega', 'Not enough credits'), banned: t('El anfitrión lo ha prohibido', 'Banned by the host'), item: t('No está disponible en esta partida', 'Not available in this match'), useless: t('Ahora no serviría de nada', 'It would do nothing right now'), place: t('Ahí no se puede', 'Not there'),
  method: t('Esa forma de capturar está desactivada', 'That way of tagging is off'), off: t('Desactivado en esta partida', 'Turned off in this match'), amount: t('Escribe una cantidad válida', 'Enter a valid amount'), few: t('Faltan jugadores', 'Not enough players'), area: t('La zona no es válida', 'The zone is not valid'),
  paused: t('La partida está en pausa', 'The match is paused'), late: t('Ya es tarde para eso', 'Too late for that'), full: t('La sala está llena', 'The room is full'), emp: t('La tienda está bloqueada por un PEM', 'The shop is locked by an EMP'), stuck: t('No puedes moverte', 'You cannot move'), blind: t('No ves el mapa', 'You cannot see the map'), voted: t('Ya has votado', 'You already voted'),
};
