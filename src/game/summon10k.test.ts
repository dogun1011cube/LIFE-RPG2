import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { PET_GACHA, PET_RARITIES } from '../data/pets';
import { BULK_PREMIUM, bulkPremiumPct, GACHA, withBulkPremium } from '../data/world';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { petBulkCount, petBulkMaxCost, petBulkMaxGems, petBulkUnitPrice, petBulkUsesEmeralds, petGachaBulk, petGachaPull } from './pets';
import { seeded } from './rng';
import { autoGacha, autoGachaMaxCost, autoGachaMaxGems, autoPulls, autoUnitPrice, autoUsesEmeralds } from './shop';
import { EMERALD_SUMMON_MIN, emeraldsFor, GEM_RATE, roundGems } from '../data/gems';
import { createNewGame } from './state';
import type { GameState } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 7) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out };
}

const rich = (gold: number, gems = 0) =>
  produce(createNewGame('t', 1_000_000), (d) => {
    d.player.gold = gold;
    d.player.gems = gems;
  });

describe('equipment auto summon up to 10,000 pulls', () => {
  it('offers 10,000 and pulls that many with "never stop"', () => {
    expect(GACHA.autoMaxPulls).toContain(10_000);
    // 10,000+ runs are paid in emeralds only (the gold value at the exchange rate, rounded up)
    expect(autoUsesEmeralds(10_000)).toBe(true);
    expect(autoGachaMaxGems(10_000)).toBe(emeraldsFor(autoGachaMaxCost(10_000)));
    const s0 = rich(5, autoGachaMaxGems(10_000) + 2);
    const { s, out } = run(s0, (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 10_000 }));
    expect(out.results.length).toBe(10_000);
    expect(out.stopReason).toBe('max');
    expect(out.currency).toBe('emerald');
    expect(out.spent).toBe(0);
    expect(out.spentGems).toBe(autoGachaMaxGems(10_000));
    expect(s.player.gems).toBe(2);
    // gold is not spent; duplicate cosmetics still turn into gold
    expect(s.player.gold).toBe(5 + out.results.reduce((a, r) => a + (r.converted ?? 0), 0));
    expect(s.gacha.pulls).toBe(10_000);
    expect(s.gacha.history.length).toBe(200);
  });

  it('never goes past the cap, and still stops at a target when one is set', () => {
    const s0 = rich(1e12, 1e6);
    expect(autoPulls(5_000_000)).toBe(GACHA.autoMaxCap);
    const t = run(s0, (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 10_000 })).out;
    expect(t.stopReason).toBe('target');
    expect(t.results.length).toBeLessThan(10_000);
  });

  it('runs that can cost one emerald\'s worth of gold take emeralds only, at the exact gold value', () => {
    expect(EMERALD_SUMMON_MIN).toBe(GEM_RATE);
    // the rule follows the gold price (the most a run can cost), not the pull count
    for (const n of GACHA.autoMaxPulls) expect(autoUsesEmeralds(n)).toBe(autoGachaMaxCost(n) >= GEM_RATE);
    expect(autoUsesEmeralds(3000)).toBe(false); // 3,300,000,000 G
    expect(autoUsesEmeralds(5000)).toBe(true); // 6,500,000,000 G
    expect(autoGachaMaxGems(5000)).toBeCloseTo(6_500_000_000 / GEM_RATE, 5);
    expect(autoGachaMaxGems(10_000)).toBe(2.5); // 15,000,000,000 G — no rounding up
    // lots of gold does not help
    expect(() => run(rich(1e15), (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 10_000 }))).toThrow('에메랄드가 부족');
    // one emerald buys exactly the pulls whose gold value fits in it
    const unit = autoUnitPrice(10_000);
    const { s, out } = run(rich(0, 1), (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 10_000 }));
    expect(out.stopReason).toBe('emerald');
    expect(out.pulled).toBe(Math.floor(GEM_RATE / unit));
    expect(out.spentGems).toBe(1);
    expect(out.spent).toBe(0);
    expect(s.player.gems).toBe(0);
    // stopping early pays only the gold value of the pulls made — a fraction of an emerald
    const t = run(rich(0, 3), (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 10_000 }));
    expect(t.out.stopReason).toBe('target');
    expect(t.out.spentGems).toBe(emeraldsFor(t.out.pulled * unit));
    expect(t.out.spentGems).toBeLessThan(1);
    expect(t.s.player.gems).toBe(roundGems(3 - t.out.spentGems));
    // a 3,000 run is still gold
    const g = run(rich(1e12, 7), (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 3000 })).out;
    expect(g.currency).toBe('gold');
    expect(g.spentGems).toBe(0);
    expect(g.spent).toBe(3000 * autoUnitPrice(3000));
  });
});

describe('pet bulk summon (연속 소환) up to 10,000 pulls', () => {
  it('runs whole 10-pulls at the 10-pull price', () => {
    expect(PET_GACHA.bulkMax).toBe(10_000);
    expect(PET_GACHA.bulkPulls).toContain(10_000);
    // 1,000+ pulls are paid in emeralds only
    expect(petBulkUsesEmeralds(10_000)).toBe(true);
    const s0 = rich(7, petBulkMaxGems(10_000));
    const { s, out } = run(s0, (d, c) => petGachaBulk(d, c, 10_000));
    expect(out.results.length).toBe(10_000);
    expect(out.stopReason).toBe('max');
    expect(out.currency).toBe('emerald');
    expect(out.spent).toBe(0);
    expect(out.spentGems).toBe(emeraldsFor(1000 * petBulkUnitPrice(10_000)));
    expect(s.player.gold).toBe(7);
    expect(s.player.gems).toBe(0);
    expect(s.pets.length).toBe(10_000);
    expect(new Set(s.pets.map((p) => p.uid)).size).toBe(10_000);
    expect(s.gacha.petPulls).toBe(10_000);
    expect(s.gacha.history.length).toBe(200);
    expect(s.gacha.history.every((h) => h.banner === 'pet')).toBe(true);
    // every 10-pull keeps its Rare+ guarantee; nothing above Legendary comes from summons
    for (let i = 0; i < out.results.length; i += 10) expect(out.results.slice(i, i + 10).some((r) => PET_RARITIES.indexOf(r.rarity) >= 2)).toBe(true);
    expect(out.results.every((r) => PET_RARITIES.indexOf(r.rarity) <= PET_RARITIES.indexOf('legendary'))).toBe(true);
    expect(out.results[out.bestIndex].rarity).toBe('legendary');
  });

  it('stops when gold runs out (only whole 10-pulls are bought)', () => {
    expect(petBulkUsesEmeralds(500)).toBe(false);
    const s0 = rich(petBulkUnitPrice(500) * 3 + 100);
    const { s, out } = run(s0, (d, c) => petGachaBulk(d, c, 500));
    expect(out.results.length).toBe(30);
    expect(out.stopReason).toBe('gold');
    expect(out.currency).toBe('gold');
    expect(out.spentGems).toBe(0);
    expect(s.player.gold).toBe(100);
    expect(() => run(rich(petBulkUnitPrice(100) - 1), (d, c) => petGachaBulk(d, c, 100))).toThrow('골드가 부족');
  });

  it('bulk runs that can cost one emerald\'s worth of gold take emeralds only, at the exact gold value', () => {
    for (const n of PET_GACHA.bulkPulls) expect(petBulkUsesEmeralds(n)).toBe(petBulkMaxCost(n) >= GEM_RATE);
    expect(petBulkUsesEmeralds(5000)).toBe(false); // 4,680,000,000 G
    expect(petBulkUsesEmeralds(10_000)).toBe(true); // 10,800,000,000 G
    expect(petBulkMaxGems(10_000)).toBe(1.8);
    // lots of gold does not help
    expect(() => run(rich(1e15), (d, c) => petGachaBulk(d, c, 10_000))).toThrow('에메랄드가 부족');
    // a 5,000 run is paid in gold
    const g = run(rich(petBulkMaxCost(5000), 9), (d, c) => petGachaBulk(d, c, 5000));
    expect(g.out.currency).toBe('gold');
    expect(g.out.results.length).toBe(5000);
    expect(g.out.spentGems).toBe(0);
    expect(g.s.player.gems).toBe(9);
    // one emerald buys exactly the 10-pulls whose gold value fits in it
    const unit = petBulkUnitPrice(10_000);
    const { s, out } = run(rich(50, 1), (d, c) => petGachaBulk(d, c, 10_000));
    expect(out.stopReason).toBe('emerald');
    expect(out.results.length).toBe(10 * Math.floor(GEM_RATE / unit));
    expect(out.spentGems).toBe(emeraldsFor((out.results.length / 10) * unit));
    expect(s.player.gems).toBe(roundGems(1 - out.spentGems));
    expect(s.player.gold).toBe(50);
    expect(s.pets.length).toBe(out.results.length);
  });

  it('rounds counts to whole 10-pulls within 10 … 10,000', () => {
    expect(petBulkCount(25)).toBe(20);
    expect(petBulkCount(3)).toBe(10);
    expect(petBulkCount(99_999)).toBe(10_000);
    expect(petBulkMaxCost(100)).toBe(10 * petBulkUnitPrice(100));
  });

  it('the plain 1 / 10 pulls still work (history newest first)', () => {
    const s0 = rich(100_000_000);
    const { s, out } = run(s0, (d, c) => petGachaPull(d, c, 10));
    expect(out.length).toBe(10);
    expect(s.player.gold).toBe(100_000_000 - PET_GACHA.multi);
    expect(s.gacha.history[0].itemId).toBe('pet:' + out[9].kind);
    expect(s.gacha.history[9].itemId).toBe('pet:' + out[0].kind);
  });
});

describe('bulk premium: the more pulls at once, the higher the price per pull', () => {
  it('climbs from +0% to +200% up to 10,000 pulls (and much more past it)', () => {
    expect(BULK_PREMIUM[0]).toEqual([50, 0]);
    expect(BULK_PREMIUM.find(([n]) => n === 10_000)).toEqual([10_000, 200]);
    for (let i = 1; i < BULK_PREMIUM.length; i++) {
      expect(BULK_PREMIUM[i][0]).toBeGreaterThan(BULK_PREMIUM[i - 1][0]);
      expect(BULK_PREMIUM[i][1]).toBeGreaterThan(BULK_PREMIUM[i - 1][1]);
    }
    expect([10, 50, 100, 300, 500, 1000, 2000, 3000, 5000, 10_000].map(bulkPremiumPct)).toEqual([0, 0, 20, 40, 60, 80, 120, 120, 160, 200]);
    expect(withBulkPremium(3600, 10_000)).toBe(10_800);
  });

  it('equipment auto summon: bigger max count → pricier pulls (never below the auto price)', () => {
    expect(autoUnitPrice(30)).toBe(GACHA.auto);
    expect(autoUnitPrice(10_000)).toBe(GACHA.auto * 3);
    let prev = 0;
    for (const n of GACHA.autoMaxPulls) {
      expect(autoUnitPrice(n)).toBeGreaterThanOrEqual(prev);
      expect(autoUnitPrice(n)).toBeGreaterThanOrEqual(GACHA.auto);
      prev = autoUnitPrice(n);
    }
    // the per-pull price comes from the run's max count, even when it stops early
    const { out } = run(rich(1e10), (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 3000 }));
    expect(out.unit).toBe(autoUnitPrice(3000));
    expect(out.spent).toBe(out.results.length * autoUnitPrice(3000));
  });

  it('pet bulk summon: small runs cost the plain 10-pull price, big runs a premium', () => {
    expect(petBulkUnitPrice(10)).toBe(PET_GACHA.multi);
    expect(petBulkUnitPrice(50)).toBe(PET_GACHA.multi);
    expect(petBulkUnitPrice(10_000)).toBe(PET_GACHA.multi * 3);
    let prev = 0;
    for (const n of PET_GACHA.bulkPulls) {
      expect(petBulkUnitPrice(n)).toBeGreaterThanOrEqual(prev);
      prev = petBulkUnitPrice(n);
    }
  });
});
