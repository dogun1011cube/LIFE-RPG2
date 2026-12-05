import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { PET_GACHA, PET_RARITIES } from '../data/pets';
import { BULK_PREMIUM, bulkPremiumPct, GACHA, withBulkPremium } from '../data/world';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { petBulkCount, petBulkMaxCost, petBulkUnitPrice, petGachaBulk, petGachaPull } from './pets';
import { seeded } from './rng';
import { autoGacha, autoGachaMaxCost, autoUnitPrice } from './shop';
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

const rich = (gold: number) =>
  produce(createNewGame('t', 1_000_000), (d) => {
    d.player.gold = gold;
  });

describe('equipment auto summon up to 10,000 pulls', () => {
  it('offers 10,000 and pulls that many with "never stop"', () => {
    expect(GACHA.autoMaxCap).toBe(10_000);
    expect(GACHA.autoMaxPulls).toContain(10_000);
    const s0 = rich(autoGachaMaxCost(10_000) + 5);
    const { s, out } = run(s0, (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 10_000 }));
    expect(out.results.length).toBe(10_000);
    expect(out.stopReason).toBe('max');
    expect(out.spent).toBe(autoUnitPrice(10_000) * 10_000);
    // duplicate cosmetics turn into gold
    expect(s.player.gold).toBe(5 + out.results.reduce((a, r) => a + (r.converted ?? 0), 0));
    expect(s.gacha.pulls).toBe(10_000);
    expect(s.gacha.history.length).toBe(200);
  });

  it('never goes past the cap, and still stops at a target when one is set', () => {
    const s0 = rich(1e12);
    expect(run(s0, (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 50_000 })).out.results.length).toBe(10_000);
    const t = run(s0, (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 10_000 })).out;
    expect(t.stopReason).toBe('target');
    expect(t.results.length).toBeLessThan(10_000);
  });
});

describe('pet bulk summon (연속 소환) up to 10,000 pulls', () => {
  it('runs whole 10-pulls at the 10-pull price', () => {
    expect(PET_GACHA.bulkMax).toBe(10_000);
    expect(PET_GACHA.bulkPulls).toContain(10_000);
    const s0 = rich(petBulkMaxCost(10_000) + 7);
    const { s, out } = run(s0, (d, c) => petGachaBulk(d, c, 10_000));
    expect(out.results.length).toBe(10_000);
    expect(out.stopReason).toBe('max');
    expect(out.spent).toBe(1000 * petBulkUnitPrice(10_000));
    expect(s.player.gold).toBe(7);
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
    const s0 = rich(petBulkUnitPrice(1000) * 3 + 100);
    const { s, out } = run(s0, (d, c) => petGachaBulk(d, c, 1000));
    expect(out.results.length).toBe(30);
    expect(out.stopReason).toBe('gold');
    expect(s.player.gold).toBe(100);
    expect(() => run(rich(petBulkUnitPrice(100) - 1), (d, c) => petGachaBulk(d, c, 100))).toThrow('골드가 부족');
  });

  it('rounds counts to whole 10-pulls within 10 … 10,000', () => {
    expect(petBulkCount(25)).toBe(20);
    expect(petBulkCount(3)).toBe(10);
    expect(petBulkCount(99_999)).toBe(10_000);
    expect(petBulkMaxCost(100)).toBe(10 * petBulkUnitPrice(100));
  });

  it('the plain 1 / 10 pulls still work (history newest first)', () => {
    const s0 = rich(100_000);
    const { s, out } = run(s0, (d, c) => petGachaPull(d, c, 10));
    expect(out.length).toBe(10);
    expect(s.player.gold).toBe(100_000 - PET_GACHA.multi);
    expect(s.gacha.history[0].itemId).toBe('pet:' + out[9].kind);
    expect(s.gacha.history[9].itemId).toBe('pet:' + out[0].kind);
  });
});

describe('bulk premium: the more pulls at once, the higher the price per pull', () => {
  it('climbs from +0% to +200% across the run sizes', () => {
    expect(BULK_PREMIUM[0]).toEqual([50, 0]);
    expect(BULK_PREMIUM[BULK_PREMIUM.length - 1]).toEqual([10_000, 200]);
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
    const { out } = run(rich(1e9), (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 5000 }));
    expect(out.unit).toBe(autoUnitPrice(5000));
    expect(out.spent).toBe(out.results.length * autoUnitPrice(5000));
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
