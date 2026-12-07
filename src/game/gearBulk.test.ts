// 최고 조합 장착 · 상점 최대 9999개 · 소모품 일괄 사용
import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { getItem, ITEMS } from '../data/items';
import { createNewGame } from './state';
import { deriveStats, expForLevel, levelFromExp } from './progression';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { seeded } from './rng';
import { buyItem, MAX_BUY } from './shop';
import { equipBest, loadoutPower, planBestGear } from './bestGear';
import { isBulkUsable, planUseAll, useAllConsumables, useMany } from './inventory';
import type { EquipPosition, EquipSlot, GameState, InventoryEntry } from './types';
import { EQUIP_POSITIONS } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const GEAR = ITEMS.filter((i) => i.category === 'equipment' && i.slot);
const bySlot = (slot: EquipSlot) => GEAR.filter((i) => i.slot === slot);

function withBag(entries: InventoryEntry[], level = 60, equipment: Partial<Record<EquipPosition, string>> = {}) {
  return produce(createNewGame('gear'), (d) => {
    d.player.totalExp = expForLevel(level);
    d.inventory = entries;
    for (const pos of EQUIP_POSITIONS) d.player.equipment[pos] = equipment[pos] ?? null;
  });
}

const entry = (uid: string, itemId: string, plus = 0): InventoryEntry => ({ uid, itemId, qty: 1, plus, obtainedAt: 0 });

/** Every combination of the bag (empty slots included) — the true best, for small bags. */
function bruteBest(s: GameState) {
  const opts = (slot: EquipSlot) => [null, ...s.inventory.filter((e) => getItem(e.itemId).slot === slot).map((e) => e.uid)];
  const acc = opts('accessory');
  const accPairs: [string | null, string | null][] = [];
  for (let i = 0; i < acc.length; i++) for (let j = i; j < acc.length; j++) if (i !== j || acc[i] === null) accPairs.push([acc[i], acc[j]]);
  let best = -1;
  const d = produce(s, () => {}) as GameState;
  const st = JSON.parse(JSON.stringify(d)) as GameState;
  for (const w of opts('weapon'))
    for (const h of opts('helmet'))
      for (const a of opts('armor'))
        for (const g of opts('gloves'))
          for (const b of opts('boots'))
            for (const [x, y] of accPairs) {
              st.player.equipment = { weapon: w, helmet: h, armor: a, gloves: g, boots: b, acc1: x, acc2: y };
              best = Math.max(best, loadoutPower(st));
            }
  return best;
}

describe('최고 조합 장착 (best gear)', () => {
  it('finds the true best combination of small bags (sets, kinds, accessories and all)', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rng = seeded(seed * 97);
      const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
      const items: InventoryEntry[] = [];
      let n = 0;
      // 2 weapons, 3 of each armor piece (two of them sharing a material, to make sets possible), 4 accessories
      for (let i = 0; i < 2; i++) items.push(entry('g' + n++, pick(bySlot('weapon')).id, Math.floor(rng() * 4)));
      const mats = [...new Set(bySlot('armor').map((x) => x.material).filter(Boolean))];
      const m = pick(mats);
      for (const slot of ['helmet', 'armor', 'gloves', 'boots'] as EquipSlot[]) {
        const same = bySlot(slot).filter((x) => x.material === m);
        if (same.length) items.push(entry('g' + n++, pick(same).id));
        while (items.filter((e) => getItem(e.itemId).slot === slot).length < 3) items.push(entry('g' + n++, pick(bySlot(slot)).id, Math.floor(rng() * 3)));
      }
      for (let i = 0; i < 4; i++) items.push(entry('g' + n++, pick(bySlot('accessory')).id));
      const s = withBag(items, 20 + seed * 15, { weapon: items[0].uid });
      const plan = planBestGear(s);
      const truth = bruteBest(s);
      expect(plan.after).toBeGreaterThanOrEqual(truth * 0.999);
      expect(plan.after).toBeGreaterThanOrEqual(plan.before);
      // what it reports is what you get once equipped
      const { s: s2 } = run(s, (d, c) => equipBest(d, c));
      expect(loadoutPower(s2)).toBeCloseTo(plan.after, 6);
      // never the same piece twice; every piece in its own slot kind
      const worn = EQUIP_POSITIONS.map((p) => s2.player.equipment[p]).filter(Boolean);
      expect(new Set(worn).size).toBe(worn.length);
      for (const pos of EQUIP_POSITIONS) {
        const u = s2.player.equipment[pos];
        if (u) expect(getItem(s2.inventory.find((e) => e.uid === u)!.itemId).slot).toBe(pos.startsWith('acc') ? 'accessory' : pos);
      }
    }
  });

  it('swaps a weak weapon for a much stronger one, and says so', () => {
    const weak = bySlot('weapon').find((x) => x.rarity === 'common')!;
    const strong = bySlot('weapon').find((x) => x.rarity === 'mythic' && x.stats && (x.stats.atk || x.stats.matk))!;
    const s = withBag([entry('w1', weak.id), entry('w2', strong.id)], 60, { weapon: 'w1' });
    const { s: s2, ctx } = run(s, (d, c) => equipBest(d, c));
    expect(s2.player.equipment.weapon).toBe('w2');
    expect(loadoutPower(s2)).toBeGreaterThan(loadoutPower(s));
    expect(ctx.events.some((e) => e.type === 'toast' && e.title.startsWith('최고 조합 장착 · 전투력 +'))).toBe(true);
    // a second press changes nothing
    const again = run(s2, (d, c) => equipBest(d, c));
    expect(again.out.changes).toEqual([]);
    expect(again.s.player.equipment).toEqual(s2.player.equipment);
    expect(again.ctx.events.some((e) => e.type === 'toast' && (e.text ?? '').includes('이미'))).toBe(true);
  });

  it('keeps HP / MP within the new maximum and handles an empty bag', () => {
    const s = withBag([], 30);
    const { s: s2, out } = run(s, (d, c) => equipBest(d, c));
    expect(out.changes).toEqual([]);
    expect(s2.player.hp).toBeLessThanOrEqual(deriveStats(s2).maxHp);
  });

  it('stays quick with thousands of pieces in the bag', () => {
    const rng = seeded(11);
    const items: InventoryEntry[] = [];
    for (let i = 0; i < 4000; i++) items.push(entry('b' + i, GEAR[Math.floor(rng() * GEAR.length)].id, Math.floor(rng() * 11)));
    const s = withBag(items, 200);
    const t0 = performance.now();
    const plan = planBestGear(s);
    const ms = performance.now() - t0;
    expect(plan.after).toBeGreaterThan(plan.before);
    expect(ms).toBeLessThan(4000);
  });
});

describe('상점: 한 번에 최대 9999개', () => {
  it('buys up to 9999 of one item at once', () => {
    expect(MAX_BUY).toBe(9999);
    const s0 = produce(createNewGame('shop'), (d) => void (d.player.gold = 1e15));
    const { s } = run(s0, (d, c) => buyItem(d, c, 'p_small', 9999));
    expect(s.inventory.find((e) => e.itemId === 'p_small')!.qty).toBe(9999 + (s0.inventory.find((e) => e.itemId === 'p_small')?.qty ?? 0));
    const paid = s0.player.gold - s.player.gold;
    const { s: s1 } = run(s0, (d, c) => buyItem(d, c, 'p_small', 1));
    expect(paid).toBe((s0.player.gold - s1.player.gold) * 9999);
    // more than that is capped
    const { s: s2 } = run(s0, (d, c) => buyItem(d, c, 'p_small', 50_000));
    expect(s0.player.gold - s2.player.gold).toBe(paid);
    // and not enough gold still fails
    const poor = produce(s0, (d) => void (d.player.gold = 10));
    expect(() => run(poor, (d, c) => buyItem(d, c, 'p_small', 9999))).toThrow();
  });
});

describe('소모품 일괄 사용', () => {
  const bag = (hpMissing: number, mpMissing: number, items: [string, number][], level = 40) =>
    produce(createNewGame('use'), (d) => {
      d.player.totalExp = expForLevel(level);
      d.inventory = items.map(([id, qty], i) => ({ uid: 'c' + i, itemId: id, qty, plus: 0, obtainedAt: 0 }));
      const st = deriveStats(d as GameState);
      d.player.hp = st.maxHp - hpMissing;
      d.player.mp = st.maxMp - mpMissing;
    });

  it('only potions, elixirs and EXP books can be used in bulk', () => {
    expect(isBulkUsable(getItem('p_small'))).toBe(true);
    expect(isBulkUsable(getItem('p_elixir'))).toBe(true);
    expect(isBulkUsable(getItem('d_tome'))).toBe(true);
    expect(isBulkUsable(getItem('s_focus'))).toBe(false); // the buff does not stack
    expect(isBulkUsable(getItem('rw_walk'))).toBe(false); // one timer at a time
  });

  it('reads every EXP book at once', () => {
    const s = bag(0, 0, [['d_tome', 50]], 5);
    const { s: s2, out } = run(s, (d, c) => useMany(d, c, 'c0', 50));
    expect(out.exp).toBe(150 * 50);
    expect(s2.player.totalExp - s.player.totalExp).toBe(150 * 50);
    expect(s2.inventory.find((e) => e.itemId === 'd_tome')).toBeUndefined();
    expect(s2.stats.itemsUsed - s.stats.itemsUsed).toBe(50);
    // ten at a time
    const { s: s3 } = run(s, (d, c) => useMany(d, c, 'c0', 10));
    expect(s3.inventory.find((e) => e.itemId === 'd_tome')!.qty).toBe(40);
  });

  it('drinks potions only until HP / MP are full — the rest stay', () => {
    const s = bag(500, 0, [['p_small', 20]]);
    const { s: s2, out } = run(s, (d, c) => useMany(d, c, 'c0', 20));
    expect(out.used).toEqual([['p_small', 9]]); // ⌈500 ÷ 60⌉
    expect(s2.player.hp).toBe(deriveStats(s2).maxHp);
    expect(s2.inventory.find((e) => e.itemId === 'p_small')!.qty).toBe(11);
    // full already → nothing is used
    expect(() => run(s2, (d, c) => useMany(d, c, 'c0', 5))).toThrow(/가득/);
    // an Elixir: one is enough
    const e = bag(300, 20, [['p_elixir', 30]]);
    const { s: e2, out: eo } = run(e, (d, c) => useMany(d, c, 'c0', 30));
    expect(eo.used).toEqual([['p_elixir', 1]]);
    expect(e2.inventory.find((x) => x.itemId === 'p_elixir')!.qty).toBe(29);
    // an HP potion is not wasted when only MP is missing
    expect(() => run(bag(0, 30, [['p_small', 5]]), (d, c) => useMany(d, c, 'c0', 5))).toThrow();
  });

  it('use-all: every book, then the smallest potions first, an Elixir only if needed', () => {
    // no books: small potions cover HP, mana potions cover MP, the Elixir stays
    const s = bag(100, 50, [['p_elixir', 3], ['p_large', 5], ['p_small', 10], ['p_mana', 10]], 40);
    const plan = planUseAll(s);
    expect(plan.map((x) => [x.itemId, x.n])).toEqual([
      ['p_small', 2],
      ['p_mana', 2],
    ]);
    const { s: s2 } = run(s, (d, c) => useAllConsumables(d, c));
    const st = deriveStats(s2);
    expect([s2.player.hp, s2.player.mp]).toEqual([st.maxHp, st.maxMp]);
    expect(s2.inventory.find((x) => x.itemId === 'p_elixir')!.qty).toBe(3);
    // not enough small potions → the Elixir finishes the job
    const big = bag(5000, 0, [['p_elixir', 3], ['p_small', 2]], 40);
    expect(planUseAll(big).map((x) => [x.itemId, x.n])).toEqual([
      ['p_small', 2],
      ['p_elixir', 1],
    ]);
    // books that bring a level-up: no potions (the level-up refills HP / MP)
    const lv = bag(400, 40, [['d_tome', 200], ['p_small', 50]], 10);
    expect(levelFromExp(lv.player.totalExp + 150 * 200)).toBeGreaterThan(10);
    expect(planUseAll(lv).map((x) => x.itemId)).toEqual(['d_tome']);
    // nothing useful → a clear error
    expect(() => run(bag(0, 0, [['p_small', 3]]), (d, c) => useAllConsumables(d, c))).toThrow(/쓸 만한/);
  });
});
