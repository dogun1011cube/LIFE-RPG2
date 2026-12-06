// Big-inventory regression tests: bulk actions must stay correct and fast with
// thousands of items (they used to rescan / splice the immer draft per item).
import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { ITEMS } from '../data/items';
import { createNewGame } from './state';
import { expForLevel } from './progression';
import type { Ctx } from './core';
import { addItem, grantCache, makeCtx, removeEntries } from './core';
import { seeded } from './rng';
import { autoGacha, gachaPull, pushHistory } from './shop';
import { batchSynthesize, batchSynthPreview, sellAll, sellAllPreview, synthCandidateCounts, synthCandidates } from './inventory';
import { addPet, mergeAllPets } from './pets';
import type { GameState, GachaRecord, Rarity } from './types';
import { RARITIES } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const LOW = ITEMS.filter((i) => i.category === 'equipment' && !i.unique && ['common', 'uncommon', 'rare', 'epic'].includes(i.rarity));

/** A save with `n` low-grade gear pieces (some upgraded, some locked, one equipped). */
function bigBag(n: number): GameState {
  const rng = seeded(5);
  return produce(createNewGame('bulk'), (d) => {
    d.player.totalExp = expForLevel(80);
    d.player.gold = 1e12;
    for (let i = 0; i < n; i++) {
      const it = LOW[Math.floor(rng() * LOW.length)];
      d.inventory.push({ uid: 'p' + i, itemId: it.id, qty: 1, plus: i % 17 === 0 ? 2 : 0, obtainedAt: 0, locked: i % 23 === 0 ? true : undefined });
    }
    d.player.equipment.weapon = 'p5';
  });
}

const ms = (fn: () => unknown) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe('bulk actions on a big inventory', () => {
  const s = bigBag(5000);

  it('chained batch synthesis is fast, keeps locked / equipped gear and is deterministic', () => {
    let r!: ReturnType<typeof run<ReturnType<typeof batchSynthesize>>>;
    const t = ms(() => (r = run(s, (d, c) => batchSynthesize(d, c, 'common', { target: 'mythic' }))));
    expect(t).toBeLessThan(3000); // was ~10 s before the rewrite
    const { s: s1, out } = r;
    expect(out.results.length).toBeGreaterThan(100);
    expect(out.steps.length).toBeGreaterThan(1);
    // inventory size: every synthesis eats 3 pieces and makes 1
    expect(s1.inventory.length).toBe(s.inventory.length - 2 * out.results.length);
    expect(s1.stats.synthesized).toBe(s.stats.synthesized + out.results.length);
    // locked and equipped pieces are never used
    const left = new Set(s1.inventory.map((e) => e.uid));
    for (const e of s.inventory) if (e.locked || e.uid === 'p5') expect(left.has(e.uid)).toBe(true);
    expect(s1.player.equipment.weapon).toBe('p5');
    // `final` = the made pieces still in the bag; uids are unique and in creation order
    for (const f of out.final) expect(left.has(f.uid)).toBe(true);
    const made = out.results.map((x) => x.uid);
    expect(new Set(made).size).toBe(made.length);
    expect(made.slice().sort()).toEqual(made);
    // no duplicate codex entries
    expect(new Set(s1.discovered).size).toBe(s1.discovered.length);
    // same seed → same pieces (ties between equal materials are broken the same way)
    const again = run(s, (d, c) => batchSynthesize(d, c, 'common', { target: 'mythic' })).out;
    expect(again.results.map((x) => x.itemId + x.plus)).toEqual(out.results.map((x) => x.itemId + x.plus));
    // the preview predicts the first step exactly
    const pv = batchSynthPreview(s, 'common', { target: 'mythic' });
    expect(pv.steps[0].trios).toBe(out.steps[0].trios);
  });

  it('synthCandidateCounts matches synthCandidates for every grade', () => {
    const counts = synthCandidateCounts(s);
    for (const r of RARITIES) expect(counts[r] || 0).toBe(synthCandidates(s, r).length);
  });

  it('sell all removes exactly the previewed entries in one pass', () => {
    const pv = sellAllPreview(s, 'equipment', 'rare');
    let r!: ReturnType<typeof run<ReturnType<typeof sellAll>>>;
    expect(ms(() => (r = run(s, (d, c) => sellAll(d, c, 'equipment', 'rare'))))).toBeLessThan(1000);
    const sold = new Set(pv.entries.map((e) => e.uid));
    expect(r.s.inventory.length).toBe(s.inventory.length - sold.size);
    expect(r.s.inventory.some((e) => sold.has(e.uid))).toBe(false);
    expect(r.s.player.gold).toBe(s.player.gold + pv.gold);
    expect(r.s.player.equipment.weapon).toBe('p5');
  });

  it('auto summon ×1000 is fast and keeps the history newest-first', () => {
    let r!: ReturnType<typeof run<ReturnType<typeof autoGacha>>>;
    expect(ms(() => (r = run(s, (d, c) => autoGacha(d, c, { stopAt: 'universal', maxPulls: 1000 }), 7)))).toBeLessThan(2000);
    const { s: s1, out } = r;
    expect(out.results.length).toBe(1000);
    expect(s1.gacha.history.length).toBe(200);
    expect(s1.gacha.history.slice(0, 5).map((h) => h.itemId)).toEqual(out.results.slice(-5).reverse().map((x) => x.itemId));
    expect(new Set(s1.discovered).size).toBe(s1.discovered.length);
    // a following 10-pull goes in front
    const r2 = run(s1, (d, c) => gachaPull(d, c, 10), 9);
    expect(r2.s.gacha.history.length).toBe(200);
    expect(r2.s.gacha.history[0].itemId).toBe(r2.out[9].itemId);
    expect(r2.s.gacha.history[10].itemId).toBe(s1.gacha.history[0].itemId);
  });
});

describe('bulk helpers', () => {
  it('removeEntries: partial / full removal, unequips, refuses missing or short stacks', () => {
    const base = produce(createNewGame('t'), (d) => {
      d.inventory.push({ uid: 'a', itemId: LOW[0].id, qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'b', itemId: 'p_small', qty: 5, plus: 0, obtainedAt: 0 });
      d.player.equipment.weapon = 'a';
    });
    const { s } = run(base, (d) => removeEntries(d, new Map([['a', 1], ['b', 2]])));
    expect(s.inventory.find((e) => e.uid === 'a')).toBeUndefined();
    expect(s.inventory.find((e) => e.uid === 'b')!.qty).toBe(3);
    expect(s.player.equipment.weapon).toBeNull();
    expect(() => run(base, (d) => removeEntries(d, new Map([['b', 6]])))).toThrow('수량이 부족');
    expect(() => run(base, (d) => removeEntries(d, new Map([['zz', 1]])))).toThrow('찾을 수 없');
  });

  it('pushHistory puts the newest record first and keeps 200', () => {
    const rec = (i: number): GachaRecord => ({ at: i, itemId: 'x' + i, rarity: 'common' as Rarity });
    const s = produce(createNewGame('t'), (d) => {
      d.gacha.history = Array.from({ length: 150 }, (_, i) => rec(-i - 1));
      pushHistory(d, Array.from({ length: 80 }, (_, i) => rec(i + 1)));
    });
    expect(s.gacha.history.length).toBe(200);
    expect(s.gacha.history[0].at).toBe(80);
    expect(s.gacha.history[79].at).toBe(1);
    expect(s.gacha.history[80].at).toBe(-1);
  });

  it('addItem with a grant cache stacks and records the codex like the plain path', () => {
    const grant = (useCache: boolean) =>
      produce(createNewGame('t'), (d) => {
        const cache = useCache ? grantCache(d) : undefined;
        for (const id of ['p_small', LOW[0].id, 'p_small', LOW[0].id, 'p_small']) addItem(d, id, 2, undefined, false, cache);
      });
    const a = grant(false);
    const b = grant(true);
    const shape = (s: GameState) => s.inventory.map((e) => `${e.itemId}:${e.qty}`);
    expect(shape(b)).toEqual(shape(a));
    expect(b.discovered).toEqual(a.discovered);
    const start = createNewGame('t').inventory.find((e) => e.itemId === 'p_small')?.qty ?? 0;
    expect(b.inventory.find((e) => e.itemId === 'p_small')!.qty).toBe(start + 6);
  });

  it('merge-all on hundreds of pets chains upward and shows one toast', () => {
    const s = produce(createNewGame('t'), (d) => {
      d.player.totalExp = expForLevel(20);
      addPet(d, null, 'licht', 'common'); // becomes the active pet
      for (let i = 0; i < 729; i++) addPet(d, null, 'undine', 'common'); // 3^6 → 3 Mythic (spirits stop at Mythic)
    });
    let r!: ReturnType<typeof run<ReturnType<typeof mergeAllPets>>>;
    expect(ms(() => (r = run(s, (d, c) => mergeAllPets(d, c, 'universal'))))).toBeLessThan(1000);
    expect(r.s.pets.filter((p) => p.kind === 'undine').map((p) => p.rarity)).toEqual(['mythic', 'mythic', 'mythic']);
    expect(r.s.stats.petMerges).toBe(s.stats.petMerges + 363); // 243+81+27+9+3
    expect(r.ctx.events.filter((e) => e.type === 'toast')).toHaveLength(1);
  });
});
