import { t, type ItemId, type L10n, type ModeId, type Team } from './ids.ts';
import type { Settings } from './settings.ts';

export interface ItemDef {
  side: 'hunter' | 'hider' | 'any';
  /** `team` cooldowns are shared by everyone on the side. */
  cost: number; cd: number; team?: boolean;
  /** seconds and metres, when they apply */
  dur?: number; r?: number;
  /** what the player must choose before paying */
  need?: 'point' | 'mate';
  /** usable while the others are still hiding */
  early?: boolean;
  /** bought once and kept until the match ends; `cd` runs between uses instead */
  keep?: boolean;
  /** makes no sense in these modes */
  not?: readonly ModeId[];
  name: L10n; desc: L10n;
}
const noPing: ModeId[] = ['hotcold', 'meteor', 'summit', 'bomb'];

export const ITEMS: Record<ItemId, ItemDef> = {
  scan: { side: 'hunter', cost: 80, cd: 90, team: true, dur: 8, r: 150, name: t('Escáner', 'Scanner'), desc: t('Muestra en directo a los rivales a menos de 150 m durante 8 segundos.', 'Shows rivals within 150 m live for 8 seconds.') },
  drone: { side: 'hunter', cost: 120, cd: 120, team: true, dur: 20, r: 60, need: 'point', name: t('Dron', 'Drone'), desc: t('Vigila el punto que elijas: quien esté a menos de 60 m se ve durante 20 segundos.', 'Watches a spot you pick: anyone within 60 m is visible for 20 seconds.') },
  track: { side: 'hunter', cost: 100, cd: 60, name: t('Rastreador', 'Tracker'), desc: t('Indica hacia dónde caminó el rival más cercano hace un minuto. Él recibe un aviso.', 'Shows which way the nearest rival walked a minute ago. They get a warning.') },
  ghost: { side: 'hunter', cost: 90, cd: 120, dur: 60, name: t('Fantasma', 'Ghost'), desc: t('Nadie te detecta durante 60 segundos: ni latidos, ni corazonadas, ni pings.', 'Nobody can sense you for 60 seconds: no heartbeats, hunches or pings.') },
  mine: { side: 'hunter', cost: 60, cd: 30, r: 15, need: 'point', name: t('Mina sónica', 'Sonic mine'), desc: t('Si un rival pasa a menos de 15 m, suena y lo ves durante 6 segundos.', 'If a rival comes within 15 m it goes off and you see them for 6 seconds.') },
  glue: { side: 'hunter', cost: 110, cd: 90, dur: 45, r: 12, need: 'point', name: t('Pegamento', 'Glue trap'), desc: t('Quien la pise debe quedarse allí 45 segundos. Si se aleja, todos lo ven.', 'Whoever steps on it must stay for 45 seconds. If they walk away, everyone sees them.') },
  nuke: { side: 'hunter', cost: 220, cd: 300, team: true, dur: 30, r: 30, need: 'point', name: t('Pulso orbital', 'Orbital pulse'), desc: t('30 segundos después captura a todo el que siga a menos de 30 m. Reciben un aviso.', '30 seconds later it catches anyone still within 30 m. They get a warning.') },
  deadzone: { side: 'hunter', cost: 150, cd: 180, team: true, dur: 180, r: 45, need: 'point', name: t('Zona muerta', 'Dead zone'), desc: t('Abre un agujero de 45 m en la zona durante 3 minutos. Estar dentro cuenta como estar fuera.', 'Opens a 45 m hole in the zone for 3 minutes. Being inside counts as being outside.') },
  zonemove: { side: 'hunter', cost: 160, cd: 240, team: true, need: 'point', not: ['flag', 'mrx'], name: t('Mover zona', 'Zone mover'), desc: t('Arrastra la zona hacia donde digas, despacio y con aviso.', 'Drags the zone where you say, slowly and with a warning.') },
  blackout: { side: 'hunter', cost: 130, cd: 180, team: true, dur: 30, name: t('Apagón', 'Blackout'), desc: t('El mapa de los rivales se apaga durante 30 segundos.', 'Rivals lose their map for 30 seconds.') },
  clones: { side: 'hunter', cost: 70, cd: 120, dur: 60, name: t('Clones', 'Clones'), desc: t('Durante un minuto, los latidos y corazonadas de los rivales saltan aunque no estés.', 'For a minute, rival heartbeats and hunches fire even when you are not there.') },
  thermal: { side: 'hunter', cost: 100, cd: 120, dur: 60, name: t('Visión térmica', 'Thermal vision'), desc: t('Frío o caliente durante un minuto: te dice si te acercas al rival más próximo.', 'Hot or cold for a minute: tells you if you are getting closer to the nearest rival.') },
  snapshot: { side: 'hunter', cost: 140, cd: 180, team: true, dur: 25, name: t('Foto obligada', 'Forced photo'), desc: t('Un rival al azar debe enviar una foto de lo que ve. Si no, sale su posición exacta.', 'A random rival must send a photo of what they see. If not, their exact position is shown.') },

  camo: { side: 'hider', cost: 100, cd: 60, early: true, not: noPing, name: t('Camuflaje', 'Camouflage'), desc: t('Te saltas el próximo ping.', 'You skip the next ping.') },
  decoy: { side: 'hider', cost: 80, cd: 60, need: 'point', early: true, not: noPing, name: t('Señuelo', 'Decoy'), desc: t('En el próximo ping apareces donde tú quieras.', 'The next ping shows you wherever you want.') },
  shield: { side: 'hider', cost: 70, cd: 60, dur: 30, name: t('Escudo de zona', 'Zone shield'), desc: t('30 segundos extra fuera de la zona. Solo se gastan mientras estás fuera.', '30 extra seconds outside the zone. They only run while you are outside.') },
  freeze: { side: 'hider', cost: 200, cd: 180, dur: 20, r: 200, name: t('Congelar', 'Freeze'), desc: t('Los cazadores a menos de 200 m no pueden capturar durante 20 segundos. Si se mueven más de 20 m, su tiempo se detiene.', 'Hunters within 200 m cannot tag for 20 seconds. If they move over 20 m, their timer stops.') },
  undercover: { side: 'hider', cost: 150, cd: 180, dur: 90, name: t('Infiltrado', 'Undercover'), desc: t('Durante 90 segundos no sales en pings ni escáneres, y ves a los cazadores en directo.', 'For 90 seconds you are off pings and scans, and see hunters live.') },
  smoke: { side: 'hider', cost: 60, cd: 60, early: true, not: noPing, name: t('Bomba de humo', 'Smoke bomb'), desc: t('El próximo ping solo enseña un círculo de 150 m.', 'The next ping only shows a 150 m circle.') },
  gut: { side: 'hider', cost: 110, cd: 120, dur: 180, r: 100, name: t('Corazonada', 'Hunch'), desc: t('Durante 3 minutos avisa si hay un cazador a menos de 100 m, y a qué distancia.', 'For 3 minutes it warns you of hunters within 100 m, and how far.') },
  secondlife: { side: 'hider', cost: 250, cd: 600, early: true, not: ['sardines', 'mystery'], name: t('Segunda vida', 'Second life'), desc: t('Anula la próxima captura y te da 45 segundos para huir.', 'Cancels the next tag and gives you 45 seconds to run.') },
  swap: { side: 'hider', cost: 120, cd: 120, need: 'mate', early: true, not: [...noPing, 'mrx', 'vip'], name: t('Intercambio cuántico', 'Quantum swap'), desc: t('En el próximo ping, tú y un compañero aparecéis uno en el sitio del otro.', 'On the next ping, you and a teammate appear in each other’s place.') },
  falsetrail: { side: 'hider', cost: 50, cd: 90, dur: 180, name: t('Rastro falso', 'False trail'), desc: t('Durante 3 minutos, los rastreadores apuntan en dirección contraria.', 'For 3 minutes, trackers point the opposite way.') },
  emp: { side: 'hider', cost: 170, cd: 240, team: true, dur: 45, name: t('PEM', 'EMP'), desc: t('Bloquea la tienda de los cazadores durante 45 segundos.', 'Locks the hunters’ shop for 45 seconds.') },
  jam: { side: 'hider', cost: 160, cd: 300, team: true, not: noPing, name: t('Interferencia', 'Jammer'), desc: t('Retrasa el próximo ping un minuto para todo el equipo.', 'Delays the next ping by a minute for the whole team.') },
  oracle: { side: 'hider', cost: 60, cd: 60, early: true, not: ['flag', 'mrx'], name: t('Oráculo', 'Oracle'), desc: t('Enseña dónde acabará la zona al final de la partida.', 'Shows where the zone will end up.') },

  airdrop: { side: 'any', cost: 120, cd: 300, need: 'point', name: t('Pedir suministros', 'Call supplies'), desc: t('Cae una caja donde digas. Todos la verán.', 'A crate lands where you say. Everyone will see it.') },
  magnet: { side: 'any', cost: 50, cd: 120, dur: 120, r: 45, name: t('Imán', 'Magnet'), desc: t('Durante 2 minutos recoges monedas a 45 m.', 'For 2 minutes you collect coins from 45 m away.') },
  xray: { side: 'any', cost: 250, cd: 90, dur: 10, r: 100, keep: true, not: ['meteor', 'mystery', 'bomb', 'summit', 'operator'], name: t('Rayos X', 'X-ray'), desc: t('Desbloquea la visión de rayos X hasta que acabe la partida. Cada uso dura 10 segundos: los edificios se vuelven transparentes y ves a los rivales a menos de 100 m, con su altura. Ellos reciben un aviso. Se recarga en 90 segundos.', 'Unlocks X-ray vision until the match ends. Each use lasts 10 seconds: buildings turn see-through and you see rivals within 100 m, with their height. They get a warning. It recharges in 90 seconds.') },
  boost: { side: 'any', cost: 90, cd: 240, dur: 300, name: t('Inversión', 'Investment'), desc: t('Durante 5 minutos ganas el doble de créditos por minuto y por misión.', 'For 5 minutes you earn double credits per minute and per mission.') },
};

/** What a side may buy in this match. The shop on the phone and the server ask the same question. */
export function itemAllowed(i: ItemId, team: Team, mode: ModeId, cfg: Pick<Settings, 'items' | 'itemsOff' | 'shrink'>): boolean {
  const d = ITEMS[i], solo = team === 'solo';
  if (!cfg.items || cfg.itemsOff.includes(i) || d.not?.includes(mode) || (d.need === 'mate' && solo) || ((i === 'zonemove' || i === 'oracle') && cfg.shrink === 'none')) return false;
  return d.side === 'any' || solo || team === 'red' || team === 'blue' || d.side === team;
}
export const itemPrice = (i: ItemId, cfg: Pick<Settings, 'prices'>): number => Math.round((ITEMS[i].cost * cfg.prices) / 100);
