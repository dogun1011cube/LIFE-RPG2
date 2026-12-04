import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { getItem, ITEMS } from '../data/items';
import { GEM_RATE } from '../data/gems';
import { ELEMENTAL_PETS } from '../data/pets';
import { createNewGame, normalizeState } from './state';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { seeded } from './rng';
import { buyWithGems, exchangeGems, gemShopItems, maxGemExchange } from './gems';
import { openMany, useItem } from './inventory';
import { lootPool, rollItemOfRarity } from './loot';
import { dailyDeal, shopItems } from './shop';
import type { GameState, Rarity } from './types';
import { RARITIES } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const game = (gold = 0, gems = 0) =>
  produce(createNewGame('gem'), (d) => {
    d.player.gold = gold;
    d.player.gems = gems;
  });

const withStack = (itemId: string, qty: number) =>
  produce(game(), (d) => {
    d.inventory.push({ uid: 'stack', itemId, qty, plus: 0, obtainedAt: 0 });
  });

const rank = (r: Rarity) => RARITIES.indexOf(r);

describe('gems', () => {
  it('100,000 gold buy one gem, one way', () => {
    const s = game(250_000);
    expect(maxGemExchange(s)).toBe(2);
    const { s: s1, out } = run(s, (d, c) => exchangeGems(d, c, 2));
    expect(out).toBe(2);
    expect(s1.player.gems).toBe(2);
    expect(s1.player.gold).toBe(250_000 - 2 * GEM_RATE);
    expect(s1.stats.gemsBought).toBe(2);
    expect(() => run(s, (d, c) => exchangeGems(d, c, 3))).toThrow('골드가 부족');
    expect(() => run(s, (d, c) => exchangeGems(d, c, 0))).toThrow();
  });

  it('the gem shop sells for gems only and keeps cosmetics one-time', () => {
    const s = game(0, 100);
    const { s: s1 } = run(s, (d, c) => buyWithGems(d, c, 'chest_gem', 3));
    expect(s1.player.gems).toBe(70);
    expect(s1.inventory.find((e) => e.itemId === 'chest_gem')!.qty).toBe(3);
    expect(s1.stats.gemsSpent).toBe(30);
    expect(() => run(s1, (d, c) => buyWithGems(d, c, 'cos_a_prism'))).toThrow('보석이 부족');
    const { s: s2 } = run(s1, (d, c) => buyWithGems(d, c, 'cos_t_gem', 5)); // cosmetics: always one
    expect(s2.ownedCosmetics).toContain('cos_t_gem');
    expect(s2.player.gems).toBe(65);
    expect(() => run(s2, (d, c) => buyWithGems(d, c, 'cos_t_gem'))).toThrow('이미');
    expect(() => run(s2, (d, c) => buyWithGems(d, c, 'chest_gold'))).toThrow('보석 상점 상품이 아닙니다');
  });

  it('gem items never show up for gold, in the gacha or in drops', () => {
    const gemIds = new Set(gemShopItems().map((i) => i.id));
    expect(gemIds.size).toBeGreaterThanOrEqual(8);
    for (const tab of ['weapons', 'armor', 'accessories', 'consumables', 'special'] as const) for (const it of shopItems(tab)) expect(gemIds.has(it.id)).toBe(false);
    for (const r of RARITIES) {
      for (const it of lootPool(r, { gacha: true })) expect(gemIds.has(it.id)).toBe(false);
      for (const it of lootPool(r)) expect(gemIds.has(it.id)).toBe(false);
    }
    const rng = seeded(3);
    for (let i = 0; i < 2000; i++) expect(gemIds.has(rollItemOfRarity(rng, RARITIES[i % RARITIES.length], { gacha: i % 2 === 0 }).id)).toBe(false);
    for (let day = 1; day < 50; day++) expect(gemIds.has(dailyDeal(produce(game(), (d) => void (d.day.number = day))).id)).toBe(false);
    // selling a gem item back is worth far less than the gold its gems cost
    for (const it of gemShopItems()) expect(it.price * 0.6).toBeLessThan(it.gemPrice! * GEM_RATE);
  });

  it('old saves start with 0 gems', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    delete old.player.gems;
    delete old.stats.gemsBought;
    const s = normalizeState(old);
    expect(s.player.gems).toBe(0);
    expect(s.stats.gemsBought).toBe(0);
    expect(s.stats.gemsSpent).toBe(0);
  });
});

describe('opening many chests / eggs at once', () => {
  it('rolls the same items as opening them one by one and keeps the stack right', () => {
    const s = withStack('chest_bronze', 60);
    const bulk = run(s, (d, c) => openMany(d, c, 'stack', 50), 9);
    const one = run(s, (d, c) => {
      const items: string[] = [];
      for (let i = 0; i < 50; i++) items.push(...useItem(d, c, 'stack').chest!.items);
      return items;
    }, 9);
    expect(bulk.out.items).toEqual(one.out);
    expect(bulk.out.opened).toBe(50);
    expect(bulk.out.gold).toBeGreaterThan(0);
    expect(bulk.s.stats.chestsOpened).toBe(s.stats.chestsOpened + 50);
    // a chest can roll more bronze chests: they stack onto the same entry
    const rolledChests = bulk.out.items.filter((id) => id === 'chest_bronze').length;
    expect(bulk.s.inventory.find((e) => e.uid === 'stack')?.qty ?? 0).toBe(10 + rolledChests);
    expect(bulk.ctx.events.filter((e) => e.type === 'toast')).toHaveLength(1);
  });

  it('caps at the stack size and removes an emptied stack', () => {
    const { s, out } = run(withStack('chest_silver', 5), (d, c) => openMany(d, c, 'stack', 999));
    expect(out.opened).toBe(5);
    expect(out.items).toHaveLength(10);
    const left = s.inventory.find((e) => e.uid === 'stack');
    expect(left ? left.qty : 0).toBe(out.items.filter((id) => id === 'chest_silver').length);
  });

  it('gem chests give 3 items with a Mythic+ first item each', () => {
    const { out } = run(withStack('chest_gem', 200), (d, c) => openMany(d, c, 'stack', 200), 5);
    expect(out.items).toHaveLength(600);
    for (let i = 0; i < 600; i += 3) expect(rank(getItem(out.items[i]).rarity)).toBeGreaterThanOrEqual(rank('mythic'));
    for (const id of out.items) expect(rank(getItem(id).rarity)).toBeGreaterThanOrEqual(rank('legendary'));
    expect(out.items.some((id) => rank(getItem(id).rarity) >= rank('s'))).toBe(true);
  });

  it('gem eggs hatch Legendary+ elemental pets', () => {
    const { s, out } = run(withStack('egg_gem', 40), (d, c) => openMany(d, c, 'stack', 40), 4);
    expect(out.pets).toHaveLength(40);
    expect(s.pets).toHaveLength(40);
    for (const p of out.pets) {
      expect(ELEMENTAL_PETS).toContain(p.kind);
      expect(rank(p.rarity)).toBeGreaterThanOrEqual(rank('legendary'));
    }
    expect(s.inventory.some((e) => e.itemId === 'egg_gem')).toBe(false);
    expect(s.player.activePet).toBe(out.pets[0].uid); // first pet joins when none was active
    // a single egg via "use" works too
    const single = run(withStack('egg_gem', 1), (d, c) => useItem(d, c, 'stack'));
    expect(single.s.pets).toHaveLength(1);
  });

  it('refuses items that are not chests or eggs', () => {
    expect(() => run(withStack('p_small', 5), (d, c) => openMany(d, c, 'stack', 2))).toThrow('한 번에 열 수 없는');
  });

  it('opening 2000 chests stays fast', () => {
    const t = performance.now();
    const { out } = run(withStack('chest_gold', 2000), (d, c) => openMany(d, c, 'stack', 2000));
    expect(performance.now() - t).toBeLessThan(2000);
    expect(out.items).toHaveLength(4000);
  });
});

it('every gem shop item has a valid definition', () => {
  for (const it of ITEMS.filter((i) => i.gemPrice)) {
    expect(it.gacha).toBeFalsy();
    expect(it.loot).toBeFalsy();
    expect(it.shop).toBeUndefined();
  }
});
