import { describe, expect, it } from 'vitest';
import { MODE_IDS, MODES } from '../src/index.ts';
import { audit, play } from './play.ts';

// The modes are split across three files so they run in parallel.
describe.each(MODE_IDS.filter((_, i) => i % 3 === 2))('%s', (mode) => {
  it('always ends with a sensible result, survives a restart and leaks nothing', () => {
    for (const seed of [11, 29]) {
      const { m, steps } = play(mode, seed, Math.max(8, MODES[mode].min), {}, seed === 11 ? audit : undefined);
      expect(m.s.phase, `${mode} seed ${seed} still running after ${steps}s`).toBe('ended');
      const r = m.s.result!;
      expect(r.rank.length).toBe(8); expect(new Set(r.rank.map((q) => q.place)).size).toBe(8);
      for (const id of r.ids) expect(m.p(id)).toBeTruthy();
      expect(r.rank.filter((q) => q.won).map((q) => q.id).sort()).toEqual([...r.ids].sort());
      expect(r.rank.every((q) => q.xp >= 0 && q.cores >= 0)).toBe(true);
    }
  });
});
