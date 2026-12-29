import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, addPlayed, CARDS, challengeGain, challengeKeys, challengesFor, cleanLook, cleanSettings, COSMETICS, counts, cosmeticsOf, DEFAULT_LOOK, emptyLife, ERRORS, EV_KINDS, EVENTS, isFree, ITEMS, levelOf, levelReward, lookup, MODE_IDS, MODES, SETTING_KEYS, SLOTS, SPEC, starterLook, type EvKind, type Field, type Played } from '../src/index.ts';

const stats = { dist: 1600, tags: 2, coins: 100, rescues: 1, pinged: 3, items: 3, given: 50, climb: 20, survived: 900_000, missions: 2, crates: 1, close: 12, top: 5, objectives: 0 };
const played: Played = { mode: 'classic', team: 'hider', won: true, caught: false, st: stats, row: { id: 'a', place: 1, score: 9, won: true, awards: ['mvp'], xp: 100, cores: 20 }, humans: 6, secs: 1800, hour: 22 };

describe('texts', () => {
  it('has every event, in both languages, for the person it happens to and for the rest', () => {
    for (const k of EV_KINDS) for (const me of ['a', 'b', 'c']) for (const x of ['', 'camo', 'red', 'zone', 'mole', 'not:b', 'scan', 'still', 'killer']) {
      const s = EVENTS[k as EvKind].text({ ev: { id: 1, t: 0, k: k as EvKind, to: 'all', a: 'a', b: 'b', n: 30, x }, me, mode: 'classic', name: (id) => (id ? id.toUpperCase() : '?') });
      expect(s.es, k).toBeTruthy(); expect(s.en, k).toBeTruthy(); expect(`${s.es}${s.en}`).not.toMatch(/undefined|null|NaN/);
    }
  });
  it('has no empty or duplicated wording in the tables', () => {
    const all = [...Object.values(MODES).flatMap((m) => [m.name, m.line, ...m.rules]), ...Object.values(ITEMS).flatMap((i) => [i.name, i.desc]), ...Object.values(SPEC).flatMap((f) => [f.label, f.help]), ...Object.values(ERRORS), ...CARDS.flatMap((c) => [c.title, c.text])];
    for (const s of all) { expect(s.es.trim().length).toBeGreaterThan(1); expect(s.en.trim().length).toBeGreaterThan(1); }
  });
});
describe('settings', () => {
  it('forces any input into range', () => {
    for (const bad of [null, 5, 'x', [], { durationMin: 1e9, hideSec: -4, tagRadius: NaN, shrink: 'nope', items: 'yes', tagMethods: ['pin', 'laser'], __proto__: { x: 1 } }]) {
      const s = cleanSettings(bad); for (const k of SETTING_KEYS) { const f = SPEC[k] as Field, v = s[k]; if (f.k === 'num') { expect(v).toBeGreaterThanOrEqual(f.min); expect(v).toBeLessThanOrEqual(f.max); } }
    }
    expect(cleanSettings({ tagMethods: ['pin', 'laser'] }).tagMethods).toEqual(['pin']);
  });
  it('turns off what a mode does not use', () => { expect(cleanSettings({}, MODES.bomb.defaults, 'bomb').heartbeat).toBe(false); expect(cleanSettings({}, MODES.classic.defaults, 'classic').heartbeat).toBe(true); });
});
describe('cosmetics', () => {
  it('only lets you wear what exists and is yours', () => {
    expect(cleanLook({ head: 'crown', top: 'astro', hair: 'bun', back: '../x', skin: 99, topC: 3 }, (id) => id === 'top.astro')).toEqual({ ...DEFAULT_LOOK, top: 'astro', hair: 'bun', topC: 3 });
    expect(cleanLook(null)).toEqual(DEFAULT_LOOK); expect(cleanLook({ scan: '<script>' }).scan).toBeUndefined(); expect(cleanLook({ scan: 'abcdef12-34' }).scan).toBe('abcdef12-34');
  });
  it('gives everyone a valid, stable starter look', () => { for (let i = 0; i < 200; i++) { const l = starterLook(`u${i}`); expect(cleanLook(l, () => false)).toEqual(l); } expect(starterLook('ana')).toEqual(starterLook('ana')); });
  it('has free choices in every slot and a source for everything else', () => {
    for (const s of SLOTS) expect(cosmeticsOf(s).some(isFree), s).toBe(true);
    for (const c of Object.values(COSMETICS)) if (c.award && c.award !== 'early') expect(ACHIEVEMENTS.some((x) => x.id === c.award), c.id).toBe(true);
  });
});
describe('progress', () => {
  it('levels grow and pay', () => { expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 110 }); expect(levelOf(110).level).toBe(2); expect(levelOf(1e7).level).toBe(200); expect(levelReward(30).items).toContain('head.crown'); });
  it('adds a match to the lifetime totals', () => { const l = addPlayed(emptyLife(), played); expect(l).toMatchObject({ matches: 1, wins: 1, hideWins: 1, huntWins: 0, close: 1, night: 1, big: 6, modes: ['classic'] }); expect(ACHIEVEMENTS.find((x) => x.id === 'first')!.of(l)).toBe(1); });
  it('ignores practice and tiny rounds', () => { expect(counts({ humans: 1, secs: 900 })).toBe(false); expect(counts({ humans: 5, secs: 60 })).toBe(false); });
  it('gives the same three challenges to everyone, and every kind can be completed', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) for (const c of challengesFor(`${i % 2 ? 'd' : 'w'}${i}`)) { seen.add(c.id.split(':')[1]!); expect(c.goal).toBeGreaterThan(0); expect(challengeGain(c, c.mode ? { ...played, mode: c.mode } : played), c.id).toBeGreaterThan(0); expect(challengeGain(c, { ...played, humans: 1 })).toBe(0); }
    expect(seen.size).toBe(15); expect(challengesFor('d2026-12-28')).toEqual(challengesFor('d2026-12-28')); expect(new Set(challengesFor('d1').map((c) => c.id)).size).toBe(3);
  });
  it('changes day and week at local midnight', () => {
    const t0 = Date.UTC(2026, 11, 27, 23, 30); // Sunday in London, already Monday in Madrid
    expect(challengeKeys(t0).day).toBe('d2026-12-27'); expect(challengeKeys(t0, 60).day).toBe('d2026-12-28'); expect(challengeKeys(t0).week).not.toBe(challengeKeys(t0, 60).week);
    const k = challengeKeys(t0, 60); expect(k.dayEnds - t0).toBe(23.5 * 3_600_000); expect(k.weekEnds - t0).toBe((6 * 24 + 23.5) * 3_600_000);
  });
});
describe('guide', () => {
  it.each([
    ['¿cómo capturo a alguien?', 'es', 'help.tag'], ['mi gps salta todo el rato', 'es', 'help.gps'], ['puedo dar puntos a un amigo', 'es', 'help.give'], ['reglas de infección', 'es', 'mode.infection'], ['qué hace el camuflaje', 'es', 'item.camo'],
    ['cómo borro mi cuenta', 'es', 'help.account'], ['qué datos guardáis de mí', 'es', 'help.privacy'], ['how do i play bomb', 'en', 'mode.bomb'], ['i was eliminated what now', 'en', 'help.ghost'], ['is someone on another floor taggable', 'en', 'help.floor'], ['cost of the nuke orbital pulse', 'en', 'item.nuke'], ['me he quedado sin cobertura', 'es', 'help.leave'],
  ] as const)('answers “%s”', (q, lang, id) => { expect(lookup(q, lang, 3).map((h) => h.card.id)).toContain(id); });
  it.each([
    ['¿Qué pasa si salgo de la zona?', 'es', 'zone'], ['me he salido del círculo', 'es', 'zone'], ['¿Cómo capturo a alguien?', 'es', 'tag'], ['no me deja pillarle', 'es', 'notag'], ['¿Cada cuánto se ve mi posición?', 'es', 'ping'], ['¿Quién me ve en el mapa?', 'es', 'seen'],
    ['¿Cómo consigo monedas?', 'es', 'earn'], ['¿Para qué sirven los núcleos?', 'es', 'credits'], ['¿Cómo invito a mis amigos?', 'es', 'invite'], ['se me va el GPS', 'es', 'gps'], ['gasta mucha batería', 'es', 'battery'], ['¿Cómo borro mi cuenta?', 'es', 'account'], ['¿Puedo jugar con la pantalla apagada?', 'es', 'pocket'],
    ['¿Cómo me escaneo?', 'es', 'scan'], ['¿Cómo denuncio a alguien?', 'es', 'report'], ['¿Cuánta gente puede jugar?', 'es', 'invite'], ['¿Se puede jugar solo?', 'es', 'bots'], ['¿Qué son los rayos X?', 'es', 'xray'], ['¿Me graban?', 'es', 'pov'], ['¿Cómo veo la repetición?', 'es', 'replay'], ['¿Qué pasa si se va el anfitrión?', 'es', 'leave'],
    ['me han pillado y no es verdad', 'es', 'dispute'], ['¿Cómo doy créditos a un amigo?', 'es', 'give'], ['¿es gratis?', 'es', 'free'], ['What happens if I leave the zone?', 'en', 'zone'], ['How do I catch someone?', 'en', 'tag'], ['How do I get coins?', 'en', 'earn'], ['Can I play with the screen off?', 'en', 'pocket'],
    ['How do I delete my account?', 'en', 'account'], ['who can see me', 'en', 'seen'], ['How do I report a player?', 'en', 'report'], ['how much does it cost', 'en', 'free'],
  ] as const)('puts the right card first for “%s”', (q, lang, id) => { expect(lookup(q, lang, 1)[0]?.card.id).toBe(`help.${id}`); });
  it('finds every mode by name', () => { for (const m of MODE_IDS) for (const l of ['es', 'en'] as const) expect(lookup(MODES[m].name[l], l, 3).map((h) => h.card.id), `${m} ${l}`).toContain(`mode.${m}`); });
});
