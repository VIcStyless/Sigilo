import { t, type L10n } from './ids.ts';

/** Purely visual. Nothing here ever changes the odds of a match, and nothing costs real money. */
export const SLOTS = ['body', 'hair', 'eyes', 'top', 'bottom', 'shoes', 'head', 'face', 'back', 'aura', 'trail', 'catch', 'frame', 'title', 'emote'] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_NAMES: Record<Slot, L10n> = {
  body: t('Cuerpo', 'Body'), hair: t('Pelo', 'Hair'), eyes: t('Ojos', 'Eyes'), top: t('Arriba', 'Top'), bottom: t('Abajo', 'Bottom'), shoes: t('Calzado', 'Shoes'), head: t('Cabeza', 'Headwear'), face: t('Cara', 'Face'),
  back: t('Espalda', 'Back'), aura: t('Aura', 'Aura'), trail: t('Rastro', 'Trail'), catch: t('Efecto al capturar', 'Tag effect'), frame: t('Marco', 'Frame'), title: t('Título', 'Title'), emote: t('Gestos', 'Emotes'),
};
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY: L10n[] = [t('Común', 'Common'), t('Rara', 'Rare'), t('Épica', 'Epic'), t('Legendaria', 'Legendary')];
export interface Cosmetic { id: string; slot: Slot; name: L10n; price: number; rarity: Rarity; /** given at this level, never sold */ level?: number; /** given by an achievement, never sold */ award?: string }

export const PALETTE = ['#101513', '#2b3330', '#5d6a66', '#a9b5b0', '#f1efe6', '#6b4a35', '#a3754f', '#d9b38c', '#c6ff3d', '#5fd35f', '#1f8f63', '#14574a', '#7fe7ff', '#3aa7ff', '#2457d6', '#1b2a6b', '#8a6bff', '#c65bff', '#ff7ad1', '#ff3d6e', '#ff5a36', '#ff9b2f', '#ffd23f', '#7a1f2b'] as const;
export const SKINS = ['#ffe0c7', '#f3c6a2', '#dfa67a', '#c4865a', '#a0653f', '#7a4a2d', '#553220', '#3a2218', '#9fd8b0', '#8fb4ff', '#c8ced0', '#3b4442'] as const;

type Row = [id: string, es: string, en: string, price?: number, extra?: { level?: number; award?: string }];
const rar = (p: number): Rarity => (p >= 700 ? 3 : p >= 300 ? 2 : p >= 100 ? 1 : 0);
const rows: Record<Slot, Row[]> = {
  body: [['mid', 'Estándar', 'Standard'], ['slim', 'Fino', 'Slim'], ['strong', 'Fuerte', 'Strong'], ['small', 'Pequeño', 'Small'], ['tall', 'Alto', 'Tall'], ['chibi', 'Cabezón', 'Big head', 120]],
  hair: [['none', 'Sin pelo', 'None'], ['short', 'Corto', 'Short'], ['buzz', 'Rapado', 'Buzz cut'], ['bob', 'Media melena', 'Bob'], ['long', 'Largo', 'Long'], ['curly', 'Rizado', 'Curly'], ['bun', 'Moño', 'Bun'], ['pony', 'Coleta', 'Ponytail'], ['afro', 'Afro', 'Afro'], ['braids', 'Trenzas', 'Braids'], ['spikes', 'Pinchos', 'Spikes', 80], ['mohawk', 'Cresta', 'Mohawk', 80], ['flame', 'Llama', 'Flame', 350]],
  eyes: [['dot', 'Normales', 'Normal'], ['focus', 'Concentrados', 'Focused'], ['happy', 'Contentos', 'Happy'], ['sleepy', 'Con sueño', 'Sleepy'], ['wide', 'Abiertos', 'Wide'], ['led', 'Barra LED', 'LED bar', 150], ['heart', 'Corazones', 'Hearts', 120], ['cross', 'Cruces', 'Crosses', 120], ['cyclops', 'Cíclope', 'Cyclops', 320]],
  top: [['hoodie', 'Sudadera', 'Hoodie'], ['tee', 'Camiseta', 'T-shirt'], ['jacket', 'Cazadora', 'Jacket'], ['stripe', 'Rayas', 'Striped'], ['puffer', 'Plumífero', 'Puffer', 120], ['vest', 'Chaleco táctico', 'Tactical vest', 140], ['reflect', 'Reflectante', 'Reflective', 90], ['poncho', 'Poncho', 'Poncho', 120], ['trench', 'Gabardina', 'Trench coat', 220], ['ninja', 'Ninja', 'Ninja', 350], ['armor', 'Armadura', 'Armour', 450], ['astro', 'Traje espacial', 'Space suit', 800]],
  bottom: [['jeans', 'Vaqueros', 'Jeans'], ['shorts', 'Pantalón corto', 'Shorts'], ['cargo', 'Cargo', 'Cargo'], ['skirt', 'Falda', 'Skirt'], ['track', 'Chándal', 'Track pants', 60], ['kilt', 'Kilt', 'Kilt', 100], ['plate', 'Grebas', 'Greaves', 300]],
  shoes: [['sneaker', 'Zapatillas', 'Sneakers'], ['boot', 'Botas', 'Boots'], ['high', 'Altas', 'High-tops', 60], ['led', 'Con luces', 'Light-up', 160], ['roller', 'Patines', 'Skates', 200], ['hover', 'Levitantes', 'Hover', 480]],
  head: [['none', 'Nada', 'None'], ['cap', 'Gorra', 'Cap'], ['beanie', 'Gorro', 'Beanie'], ['bucket', 'Pescador', 'Bucket hat', 70], ['phones', 'Cascos', 'Headphones', 90], ['antenna', 'Antenas', 'Antennae', 100], ['pot', 'Maceta', 'Plant pot', 130], ['cone', 'Cono de obra', 'Traffic cone', 150], ['box', 'Caja de cartón', 'Cardboard box', 180], ['cat', 'Orejas de gato', 'Cat ears', 200], ['fox', 'Orejas de zorro', 'Fox ears', 200], ['bunny', 'Orejas de conejo', 'Bunny ears', 200], ['wizard', 'Mago', 'Wizard hat', 260], ['helmet', 'Casco', 'Helmet', 260], ['halo', 'Halo', 'Halo', 400], ['horns', 'Cuernos', 'Horns', 400], ['ufo', 'Platillo', 'Saucer', 600], ['crown', 'Corona', 'Crown', 0, { level: 30 }]],
  face: [['none', 'Nada', 'None'], ['glasses', 'Gafas', 'Glasses'], ['mask', 'Mascarilla', 'Face mask', 40], ['shades', 'Gafas de sol', 'Shades', 60], ['bandana', 'Pañuelo', 'Bandana', 60], ['nose', 'Nariz roja', 'Red nose', 40], ['stache', 'Bigote', 'Moustache', 50], ['vr', 'Visor', 'Headset', 180], ['nvg', 'Visión nocturna', 'Night vision', 240], ['gas', 'Máscara antigás', 'Gas mask', 280]],
  back: [['none', 'Nada', 'None'], ['pack', 'Mochila', 'Backpack'], ['balloon', 'Globo', 'Balloon', 150], ['guitar', 'Guitarra', 'Guitar', 180], ['shell', 'Caparazón', 'Shell', 220], ['cape', 'Capa', 'Cape', 220], ['katana', 'Katana', 'Katana', 260], ['bush', 'Arbusto', 'Bush', 300], ['jet', 'Mochila cohete', 'Jetpack', 500], ['wings', 'Alas', 'Wings', 750]],
  aura: [['none', 'Nada', 'None'], ['spark', 'Chispas', 'Sparks', 200], ['snow', 'Nieve', 'Snow', 240], ['petal', 'Pétalos', 'Petals', 240], ['fly', 'Luciérnagas', 'Fireflies', 300], ['radar', 'Radar', 'Radar', 340], ['smoke', 'Sombra', 'Shadow', 360], ['orbit', 'Órbita', 'Orbit', 450], ['fire', 'Fuego', 'Fire', 520], ['glitch', 'Interferencia', 'Glitch', 720]],
  trail: [['none', 'Nada', 'None'], ['steps', 'Huellas', 'Footprints', 90], ['neon', 'Neón', 'Neon', 150], ['leaf', 'Hojas', 'Leaves', 150], ['paw', 'Patitas', 'Paw prints', 180], ['heart', 'Corazones', 'Hearts', 180], ['pixel', 'Píxeles', 'Pixels', 220], ['bolt', 'Rayos', 'Lightning', 420], ['rainbow', 'Arcoíris', 'Rainbow', 420]],
  catch: [['shock', 'Onda', 'Shockwave'], ['confetti', 'Confeti', 'Confetti', 120], ['ice', 'Hielo', 'Ice', 240], ['glitch', 'Interferencia', 'Glitch', 260], ['ghost', 'Fantasmas', 'Ghosts', 300], ['bolt', 'Rayo', 'Lightning', 360], ['portal', 'Portal', 'Portal', 520]],
  frame: [['line', 'Línea', 'Line'], ['hex', 'Hexágono', 'Hexagon', 90], ['scan', 'Escáner', 'Scanner', 200], ['glitch', 'Interferencia', 'Glitch', 320], ['bronze', 'Bronce', 'Bronze', 0, { level: 10 }], ['silver', 'Plata', 'Silver', 0, { level: 20 }], ['gold', 'Oro', 'Gold', 0, { level: 35 }], ['laurel', 'Laurel', 'Laurel', 0, { award: 'wins50' }]],
  title: [['none', 'Sin título', 'No title'], ['rookie', 'Recién llegado', 'Newcomer'], ['scout', 'Explorador', 'Scout', 0, { level: 5 }], ['shadow', 'Sombra', 'Shadow', 0, { level: 15 }], ['legend', 'Leyenda urbana', 'Urban legend', 0, { level: 40 }], ['walker', 'Suela gastada', 'Worn soles', 0, { award: 'dist50' }], ['hound', 'Sabueso', 'Bloodhound', 0, { award: 'tags100' }], ['unseen', 'Invisible', 'Unseen', 0, { award: 'hide20' }], ['medic', 'Al rescate', 'To the rescue', 0, { award: 'rescue25' }], ['goat', 'Cabra montesa', 'Mountain goat', 0, { award: 'climb1000' }], ['allmodes', 'De todo', 'All-rounder', 0, { award: 'modes22' }], ['bughunter', 'Cazabugs', 'Bug hunter', 0, { award: 'bug' }], ['founder', 'De los primeros', 'Early bird', 0, { award: 'early' }]],
  emote: [['wave', 'Saludo', 'Wave'], ['shh', 'Silencio', 'Shush'], ['point', 'Señalar', 'Point'], ['shrug', 'Ni idea', 'Shrug', 50], ['clap', 'Aplauso', 'Clap', 50], ['laugh', 'Risa', 'Laugh', 80], ['sleep', 'Siesta', 'Nap', 80], ['flex', 'Fuerza', 'Flex', 100], ['spin', 'Pirueta', 'Spin', 120], ['dance', 'Baile', 'Dance', 160], ['robot', 'Robot', 'Robot', 200], ['float', 'Meditar', 'Meditate', 320]],
};
export const COSMETICS: Record<string, Cosmetic> = Object.fromEntries(SLOTS.flatMap((slot) => rows[slot].map(([id, es, en, price = 0, x]) => {
  const key = `${slot}.${id}`; return [key, { id: key, slot, name: t(es, en), price, rarity: x?.level ? (x.level >= 30 ? 3 : x.level >= 15 ? 2 : 1) : x?.award ? 2 : rar(price), ...x } satisfies Cosmetic];
})));
export const cosmeticsOf = (slot: Slot): Cosmetic[] => rows[slot].map(([id]) => COSMETICS[`${slot}.${id}`]!);
export const isFree = (c: Cosmetic): boolean => c.price === 0 && !c.level && !c.award;

export type Look = { [S in Exclude<Slot, 'emote'>]: string } & {
  emotes: string[]; skin: number; hairC: number; topC: number; accC: number; botC: number; shoeC: number;
  /** id of the player's own 3D scan, and whether it covers the whole body or only the head */
  scan?: string; scanK?: 'body' | 'head';
};
const first: Look = { body: 'mid', hair: 'short', eyes: 'dot', top: 'hoodie', bottom: 'jeans', shoes: 'sneaker', head: 'none', face: 'none', back: 'none', aura: 'none', trail: 'none', catch: 'shock', frame: 'line', title: 'rookie', emotes: ['wave', 'shh', 'point'], skin: 1, hairC: 5, topC: 8, accC: 0, botC: 15, shoeC: 4 };
export const DEFAULT_LOOK: Readonly<Look> = first;
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** Everyone starts with a different character, always the same for the same id. */
export function starterLook(id: string): Look {
  let h = hash(id); const n = (k: number): number => { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return h % k; };
  const free = (s: Slot): string[] => cosmeticsOf(s).filter(isFree).map((c) => c.id.slice(s.length + 1)), one = (s: Slot): string => { const f = free(s); return f[n(f.length)]!; };
  const vivid = [8, 9, 10, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22];
  return { ...first, emotes: [...first.emotes], hair: one('hair'), top: one('top'), bottom: one('bottom'), shoes: one('shoes'), eyes: 'dot', skin: n(8), hairC: [0, 1, 5, 6, 7, 21][n(6)]!, topC: vivid[n(vivid.length)]!, accC: [0, 1, 4][n(3)]!, botC: [0, 1, 2, 5, 11, 15][n(6)]!, shoeC: [0, 4, 8, 20][n(4)]! };
}
/** Drops anything that does not exist or is not owned. */
export function cleanLook(input: unknown, owns: (id: string) => boolean = () => true, base: Look = first): Look {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>, ok = (slot: Slot, v: unknown): v is string => typeof v === 'string' && Object.hasOwn(COSMETICS, `${slot}.${v}`) && (isFree(COSMETICS[`${slot}.${v}`]!) || owns(`${slot}.${v}`));
  const out = { ...base, emotes: [...base.emotes] } as Look, rec = out as unknown as Record<string, unknown>;
  for (const slot of SLOTS) if (slot !== 'emote' && ok(slot, src[slot])) rec[slot] = src[slot];
  if (Array.isArray(src.emotes)) out.emotes = [...new Set(src.emotes.filter((e) => ok('emote', e)))].slice(0, 6) as string[];
  for (const k of ['skin', 'hairC', 'topC', 'accC', 'botC', 'shoeC'] as const) { const v = src[k]; if (Number.isInteger(v) && (v as number) >= 0 && (v as number) < (k === 'skin' ? SKINS : PALETTE).length) out[k] = v as number; }
  if (typeof src.scan === 'string' && /^[\w-]{8,64}$/.test(src.scan)) { out.scan = src.scan; out.scanK = src.scanK === 'body' ? 'body' : 'head'; } else if (src.scan === null) { delete out.scan; delete out.scanK; }
  return out;
}
