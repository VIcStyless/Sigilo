import { t, type L10n, type ModeId } from './ids.ts';
import type { Settings } from './settings.ts';

export interface ModeInfo {
  name: L10n; line: L10n;
  /** Rules, in the order a new player needs them. Shown in the guide and quoted by the rules bot. */
  rules: L10n[];
  min: number;
  kind: 'hunt' | 'teams' | 'solo';
  /** names shown for each side */
  sides?: { hunter?: L10n; hider?: L10n };
  defaults: Partial<Settings>;
  /** hardware the mode leans on */
  needs?: 'camera' | 'mic' | 'motion' | 'altitude';
  isNew?: boolean;
}
const hunt = { hunter: t('Cazadores', 'Hunters'), hider: t('Escondidos', 'Hiders') };

export const MODES: Record<ModeId, ModeInfo> = {
  classic: {
    name: t('Clásico', 'Classic'), line: t('El escondite de siempre, con toda la ciudad de tablero.', 'Hide and seek with a whole city as the board.'), min: 2, kind: 'hunt', sides: hunt, defaults: {},
    rules: [
      t('Los escondidos tienen unos minutos para desaparecer dentro de la zona.', 'Hiders get a few minutes to vanish inside the zone.'),
      t('Cada cierto tiempo, un ping enseña a los cazadores dónde está cada escondido en ese momento.', 'Every so often a ping shows hunters where each hider is at that moment.'),
      t('Para capturar, acércate y pulsa Capturar, escribe su PIN, escanea su código o chocad los móviles.', 'To tag, get close and press Tag, type their PIN, scan their code or bump phones.'),
      t('La zona encoge por fases. Fuera de ella te ven en directo.', 'The zone shrinks in stages. Outside it you are seen live.'),
      t('Ganan los escondidos si queda alguno libre al acabar el tiempo.', 'Hiders win if anyone is still free when time runs out.'),
    ],
  },
  infection: {
    name: t('Infección', 'Infection'), line: t('Uno está infectado. Pronto serán todos.', 'One is infected. Soon everyone will be.'), min: 3, kind: 'hunt',
    sides: { hunter: t('Zombis', 'Zombies'), hider: t('Supervivientes', 'Survivors') }, defaults: { pingSec: 90, durationMin: 25 },
    rules: [
      t('El paciente cero caza. Cada capturado se convierte en zombi y caza también.', 'Patient zero hunts. Everyone caught turns into a zombie and hunts too.'),
      t('A mitad de partida aparece un laboratorio. Aguanta dentro para conseguir el antídoto.', 'Halfway through, a lab appears. Hold inside it to get the antidote.'),
      t('Con el antídoto, el primer zombi que se te acerque se cura y vuelve a tu bando.', 'With the antidote, the first zombie that gets near you is cured and rejoins your side.'),
      t('Ganan los zombis si no queda nadie sano; los supervivientes, si queda uno al final o curan a todos.', 'Zombies win if nobody is healthy; survivors win if one is left at the end or everyone is cured.'),
    ],
  },
  jail: {
    name: t('Polis y cacos', 'Cops and robbers'), line: t('Te pillan, pero tus amigos pueden sacarte.', 'You get caught, but your friends can break you out.'), min: 4, kind: 'hunt',
    sides: { hunter: t('Polis', 'Cops'), hider: t('Cacos', 'Robbers') }, defaults: { onCaught: 'jail', durationMin: 30 },
    rules: [
      t('Los capturados van andando a la cárcel, marcada en el mapa.', 'Caught players walk to the jail marked on the map.'),
      t('Si un caco libre aguanta unos segundos dentro, salen todos los que estén allí, con 30 segundos de inmunidad.', 'If a free robber holds inside for a few seconds, everyone there gets out with 30 seconds of immunity.'),
      t('Ganan los polis si encierran a todos a la vez.', 'Cops win if everyone is locked up at once.'),
    ],
  },
  freeze: {
    name: t('Congelados', 'Freeze tag'), line: t('Si te tocan, quieto. Hasta que alguien te rescate.', 'Tagged means frozen. Until someone thaws you.'), min: 4, kind: 'hunt', sides: hunt, defaults: { pingSec: 90 },
    rules: [
      t('El capturado se congela donde está y su equipo ve su posición.', 'A tagged player freezes on the spot and their team sees where.'),
      t('Un compañero lo libera quedándose a su lado unos segundos.', 'A teammate frees them by staying next to them for a few seconds.'),
      t('Ganan los cazadores si congelan a todos a la vez.', 'Hunters win if everyone is frozen at once.'),
    ],
  },
  flag: {
    name: t('Captura la bandera', 'Capture the flag'), line: t('Dos equipos, dos banderas, una línea que cruzar.', 'Two teams, two flags, one line to cross.'), min: 4, kind: 'teams', defaults: { hideSec: 90, pingSec: 60, shrink: 'none', onCaught: 'out' },
    rules: [
      t('El mapa se divide en dos campos. Coloca tu bandera antes de empezar o saldrá en un sitio al azar.', 'The map splits in two halves. Place your flag before the start or it lands somewhere random.'),
      t('Entra en el campo rival, coge su bandera y tráela hasta la tuya.', 'Enter the rival half, grab their flag and bring it to yours.'),
      t('En campo contrario te pueden capturar. Si llevas la bandera, en cualquier sitio.', 'You can be tagged in the rival half. Carrying the flag, anywhere.'),
      t('Si te capturan, vuelve a tu bandera para seguir jugando.', 'If you are tagged, walk back to your flag to rejoin.'),
    ],
  },
  assassin: {
    name: t('Asesinos', 'Assassins'), line: t('Todos tienen un objetivo. Tú eres el de alguien.', 'Everyone has a target. You are someone’s.'), min: 3, kind: 'solo', defaults: { pingSec: 60, onCaught: 'out', durationMin: 45, transfer: 'all' },
    rules: [
      t('Recibes el nombre de una persona. Solo puedes capturarla a ella.', 'You get one name. That is the only person you can tag.'),
      t('Al eliminarla heredas su objetivo.', 'Eliminate them and you inherit their target.'),
      t('Alguien tiene tu nombre. Los pings te muestran a tu objetivo y, borroso, a quien te persigue.', 'Someone has your name. Pings show your target and, blurred, whoever is after you.'),
      t('Gana el último en pie.', 'Last one standing wins.'),
    ],
  },
  bomb: {
    name: t('Bomba', 'Bomb tag'), line: t('Pásala antes de que explote.', 'Pass it before it blows.'), min: 3, kind: 'solo', defaults: { hideSec: 30, tagRadius: 8, tagConfirm: false, durationMin: 20, shrink: 'smooth', coins: 0, missions: false },
    rules: [
      t('Alguien lleva la bomba y todos lo ven en directo.', 'Someone has the bomb and everyone sees them live.'),
      t('Captura a otro para pasársela.', 'Tag someone else to pass it on.'),
      t('Cuando la mecha se acaba, quien la tenga queda fuera y la bomba cambia de manos.', 'When the fuse runs out, whoever holds it is out and the bomb moves on.'),
      t('Gana el último.', 'The last one wins.'),
    ],
  },
  mrx: {
    name: t('Mr. X', 'Mr. X'), line: t('Él os ve a todos. Vosotros, solo de vez en cuando.', 'He sees all of you. You only see him now and then.'), min: 3, kind: 'hunt',
    sides: { hunter: t('Detectives', 'Detectives'), hider: t('Mr. X', 'Mr. X') }, defaults: { shrink: 'none', pingSec: 180, durationMin: 45, creditsStart: 150 },
    rules: [
      t('Mr. X juega solo y ve a los detectives en directo.', 'Mr. X plays alone and sees detectives live.'),
      t('Los detectives reciben su posición solo en cada ping: hablad y rodeadlo.', 'Detectives only get his position on each ping: talk and surround him.'),
      t('Mr. X gana si llega libre al final.', 'Mr. X wins by staying free until the end.'),
    ],
  },
  sardines: {
    name: t('Sardinas', 'Sardines'), line: t('El escondite al revés: si lo encuentras, te metes con él.', 'Hide and seek in reverse: find them and squeeze in.'), min: 3, kind: 'hunt',
    sides: { hunter: t('Buscadores', 'Seekers'), hider: t('Sardinas', 'Sardines') }, defaults: { hideSec: 240, shrink: 'none', items: false, coins: 0, crateMin: 0, missions: false, heartbeat: false },
    rules: [
      t('Una sola persona se esconde y el resto la busca.', 'One person hides and everyone else searches.'),
      t('Cuando la encuentres, captúrala en silencio y escóndete con ella.', 'When you find them, tag them quietly and hide together.'),
      t('Con el tiempo aparece un círculo cada vez más pequeño que da una pista.', 'Over time a shrinking circle gives a clue.'),
      t('Pierde el último que siga buscando.', 'The last one still searching loses.'),
    ],
  },
  mystery: {
    name: t('Misterio', 'Mystery'), line: t('Uno de vosotros es el asesino. Y está a tu lado.', 'One of you is the murderer. And they are right next to you.'), min: 4, kind: 'solo', defaults: { pingSec: 60, hideSec: 60, heartbeat: false, items: false, crateMin: 0, coins: 0, onCaught: 'out', tagConfirm: false, shrink: 'none', missions: false },
    rules: [
      t('Solo el asesino sabe quién es, y recibe pings de los demás.', 'Only the murderer knows who they are, and gets pings of everyone else.'),
      t('Los inocentes hacen tareas en el mapa. Cada una da una pista.', 'Innocents complete tasks on the map. Each one gives a clue.'),
      t('Con suficientes tareas consigues un arma de un solo uso: acierta y ganáis; falla y caéis los dos.', 'Enough tasks give you a one-shot weapon: guess right and you all win; guess wrong and you both fall.'),
      t('Si encuentras un cuerpo, denúncialo: avisa a todos y da otra pista.', 'If you find a body, report it: it alerts everyone and gives another clue.'),
    ],
  },
  meteor: {
    name: t('Meteoritos', 'Meteor shower'), line: t('Nadie te persigue. Solo cae el cielo.', 'Nobody is after you. The sky is just falling.'), min: 1, kind: 'solo', defaults: { hideSec: 20, durationMin: 15, items: false, tagMethods: [], shrink: 'smooth', finalPct: 25, crateMin: 0, missions: false },
    rules: [
      t('En el mapa aparecen círculos que se van llenando.', 'Circles appear on the map and start to fill.'),
      t('Sal antes de que se llenen: ahí cae un meteorito.', 'Get out before they fill: that is where a meteor lands.'),
      t('Cada oleada trae más. Gana quien quede en pie.', 'Every wave brings more. Whoever is left standing wins.'),
    ],
  },
  hotcold: {
    name: t('Frío, caliente', 'Hot and cold'), line: t('Sin pings. Solo la temperatura.', 'No pings. Just temperature.'), min: 2, kind: 'hunt', sides: hunt, isNew: true, defaults: { durationMin: 25, heartbeat: true },
    rules: [
      t('Los cazadores no ven posiciones: el móvil dice si están helados, fríos, templados, calientes o ardiendo.', 'Hunters see no positions: the phone says freezing, cold, warm, hot or burning.'),
      t('La temperatura mide la distancia al escondido más cercano.', 'Temperature measures the distance to the nearest hider.'),
      t('Separaos para orientaros mejor.', 'Spread out to work out the direction.'),
    ],
  },
  extraction: {
    name: t('Extracción', 'Extraction'), line: t('Roba los datos y sal antes de que te encierren.', 'Steal the data and get out before they lock you in.'), min: 3, kind: 'hunt', isNew: true,
    sides: { hunter: t('Seguridad', 'Security'), hider: t('Infiltrados', 'Intruders') }, defaults: { onCaught: 'out', durationMin: 35, pingSec: 120 },
    rules: [
      t('Cada infiltrado debe recoger varios paquetes de datos repartidos por la zona.', 'Each intruder must collect several data packets around the zone.'),
      t('Cuando alguien los tiene, se abre una salida que ven todos.', 'Once someone has them, an exit opens that everyone can see.'),
      t('Aguanta 10 segundos en la salida para escapar.', 'Hold at the exit for 10 seconds to escape.'),
      t('Ganan los infiltrados si escapa al menos la mitad.', 'Intruders win if at least half escape.'),
    ],
  },
  witness: {
    name: t('Testigo', 'Witness'), line: t('El ping no es un punto: es una foto de lo que ves.', 'The ping is not a dot: it is a photo of what you see.'), min: 2, kind: 'hunt', sides: hunt, isNew: true, needs: 'camera', defaults: { pingSec: 180, camera: true, durationMin: 40 },
    rules: [
      t('En cada ping, los escondidos hacen una foto de lo que tienen delante.', 'On each ping, hiders take a photo of what is in front of them.'),
      t('Los cazadores reciben la foto y una zona aproximada, y deben reconocer el sitio.', 'Hunters get the photo and a rough area, and must recognise the place.'),
      t('Si no la envías a tiempo, sale tu posición exacta.', 'If you do not send it in time, your exact position is shown.'),
      t('Evita que salgan caras de gente ajena al juego.', 'Avoid showing the faces of people who are not playing.'),
    ],
  },
  mole: {
    name: t('El topo', 'The mole'), line: t('Uno de los cazadores trabaja para los otros.', 'One of the hunters works for the other side.'), min: 5, kind: 'hunt', sides: hunt, isNew: true, defaults: { hunters: 0, durationMin: 35 },
    rules: [
      t('Entre los cazadores hay un topo que gana si ganan los escondidos.', 'Among the hunters there is a mole who wins if the hiders win.'),
      t('El topo puede escribir en el chat de los escondidos sin revelar su nombre.', 'The mole can write in the hiders’ chat without giving their name.'),
      t('Los cazadores pueden votar para expulsar a un sospechoso.', 'Hunters can vote to expel a suspect.'),
      t('Si aciertan, sale un ping de todos los escondidos. Si fallan, pierden a uno de los suyos.', 'If they are right, every hider is pinged. If they are wrong, they lose one of their own.'),
    ],
  },
  vip: {
    name: t('Escolta', 'Escort'), line: t('Lleva al VIP de parada en parada sin que lo toquen.', 'Take the VIP from stop to stop untouched.'), min: 4, kind: 'hunt', isNew: true,
    sides: { hunter: t('Perseguidores', 'Pursuers'), hider: t('Escolta', 'Escort') }, defaults: { shrink: 'none', onCaught: 'out', durationMin: 30, pingSec: 90 },
    rules: [
      t('El VIP debe visitar varias paradas. Solo su equipo las ve.', 'The VIP must visit several stops. Only their team sees them.'),
      t('Solo el VIP sale en los pings.', 'Only the VIP shows up on pings.'),
      t('Los escoltas pueden capturar perseguidores: los dejan parados 45 segundos.', 'Escorts can tag pursuers: it stops them for 45 seconds.'),
      t('Si capturan al VIP, se acabó.', 'If the VIP is tagged, it is over.'),
    ],
  },
  gold: {
    name: t('Fiebre del oro', 'Gold rush'), line: t('El mapa está lleno de monedas. Y de ladrones.', 'The map is full of coins. And thieves.'), min: 2, kind: 'solo', isNew: true, defaults: { hideSec: 20, coins: 45, durationMin: 20, shrink: 'smooth', finalPct: 35, creditsMin: 0, missions: false, pingSec: 60 },
    rules: [
      t('Recoge todas las monedas que puedas antes de que acabe el tiempo.', 'Collect as many coins as you can before time runs out.'),
      t('Si capturas a alguien le robas el 30 % de lo que lleva.', 'Tag someone and you steal 30% of what they carry.'),
      t('El más rico se ve siempre en el mapa.', 'The richest player is always visible.'),
    ],
  },
  summit: {
    name: t('Rey de la altura', 'King of the hill'), line: t('Cuanto más alto estés, más puntos ganas.', 'The higher you are, the more you score.'), min: 2, kind: 'solo', isNew: true, needs: 'altitude', defaults: { hideSec: 30, durationMin: 20, shrink: 'none', missions: false },
    rules: [
      t('Cada 10 segundos puntúan los tres jugadores que estén más altos.', 'Every 10 seconds the three highest players score.'),
      t('Usa cuestas, escaleras y miradores a los que se pueda entrar. No trepes ni te asomes.', 'Use hills, stairs and viewpoints open to the public. Never climb or lean out.'),
      t('Captura a alguien y le robas el 20 % de sus puntos.', 'Tag someone and steal 20% of their points.'),
      t('Funciona mejor en móviles con barómetro.', 'Works best on phones with a barometer.'),
    ],
  },
  operator: {
    name: t('Operador', 'Operator'), line: t('Uno ve el mapa. Los demás solo oyen su voz.', 'One sees the map. The rest only hear their voice.'), min: 4, kind: 'hunt', sides: hunt, isNew: true, defaults: { pingSec: 60 },
    rules: [
      t('Cada equipo tiene un operador que ve el mapa y no corre.', 'Each team has an operator who sees the map and does not run.'),
      t('El resto juega sin mapa: solo recibe instrucciones por voz o chat.', 'Everyone else plays without a map: they only get instructions by voice or chat.'),
      t('El operador puede jugar desde casa.', 'The operator can play from home.'),
    ],
  },
  redlight: {
    name: t('Luz roja', 'Red light'), line: t('Cuando suene, ni respires.', 'When it sounds, do not even breathe.'), min: 2, kind: 'hunt', sides: hunt, isNew: true, needs: 'motion', defaults: { pingSec: 180 },
    rules: [
      t('Sin avisar salta la luz roja: hay 3 segundos para detenerse.', 'Red light hits without warning: you have 3 seconds to stop.'),
      t('Si un escondido se mueve durante la luz roja, los cazadores lo ven en directo 10 segundos.', 'If a hider moves during red light, hunters see them live for 10 seconds.'),
      t('Los cazadores pueden moverse siempre.', 'Hunters can always move.'),
    ],
  },
  silence: {
    name: t('Silencio', 'Silence'), line: t('Tu móvil escucha. Si haces ruido, te delata.', 'Your phone is listening. Make noise and it gives you away.'), min: 2, kind: 'hunt', sides: hunt, isNew: true, needs: 'mic', defaults: { pingSec: 300, pingVague: 0 },
    rules: [
      t('El micrófono de los escondidos mide el volumen a su alrededor.', 'Hiders’ microphones measure the volume around them.'),
      t('Un ruido fuerte crea una onda en el mapa de los cazadores.', 'A loud noise sends a ripple across the hunters’ map.'),
      t('El sonido se mide en tu móvil: nunca se graba ni se envía.', 'Sound is measured on your phone: it is never recorded or sent.'),
      t('Los pings normales son mucho más raros.', 'Regular pings are much rarer.'),
    ],
  },
  royale: {
    name: t('Todos contra todos', 'Free for all'), line: t('Todos cazan. Todos huyen.', 'Everyone hunts. Everyone runs.'), min: 3, kind: 'solo', isNew: true, defaults: { pingSec: 60, onCaught: 'out', durationMin: 25, finalPct: 10, stages: 5 },
    rules: [
      t('Puedes capturar a cualquiera y cualquiera puede capturarte.', 'You can tag anyone and anyone can tag you.'),
      t('Al eliminar a alguien te llevas la mitad de sus créditos.', 'Eliminate someone and you take half their credits.'),
      t('La zona se cierra hasta casi nada. Gana el último.', 'The zone closes to almost nothing. Last one wins.'),
    ],
  },
};
