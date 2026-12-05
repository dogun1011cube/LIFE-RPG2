import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { CHAR_GACHA } from '../data/pets';
import { bulkPremiumPct, GACHA } from '../data/world';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { charGachaPull, charPullGems, charPullPrice, charPullUsesEmeralds } from './pets';
import { seeded } from './rng';
import type { AutoGachaResult } from './shop';
import { autoGacha, autoGachaMaxCost, autoGachaMaxGems, autoGachaStep, autoKeep, autoUnitPrice, keepShare, minAutoKeep, newAutoRun } from './shop';
import { emeraldsFor } from '../data/gems';
import { createNewGame } from './state';
import type { GameState } from './types';
import { RARITIES } from './types';
import { getItem } from '../data/items';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 7, ctx = makeCtx(seeded(seed), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const rich = (gold: number, gems = 0) =>
  produce(createNewGame('t', 1_000_000), (d) => {
    d.player.gold = gold;
    d.player.gems = gems;
  });

/** Runs an auto summon the way the screen does: one step of `chunk` pulls per state update. */
function chunked(s: GameState, r: AutoGachaResult, chunk: number, seed = 7) {
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  let steps = 0;
  while (!r.done) {
    ({ s } = run(s, (d, c) => autoGachaStep(d, c, r, chunk), seed, ctx));
    steps++;
  }
  return { s, steps };
}

describe('equipment auto summon up to 1,000,000 pulls', () => {
  it('offers up to 1,000,000 pulls, with a steep premium past 10,000', () => {
    expect(GACHA.autoMaxCap).toBe(1_000_000);
    expect(GACHA.autoMaxPulls[GACHA.autoMaxPulls.length - 1]).toBe(1_000_000);
    expect(GACHA.autoMaxPulls).toContain(100_000);
    expect(bulkPremiumPct(10_000)).toBe(200);
    // past 10,000 the premium at least doubles, then keeps climbing hard
    expect(bulkPremiumPct(20_000)).toBeGreaterThanOrEqual(400);
    expect(bulkPremiumPct(1_000_000)).toBeGreaterThanOrEqual(4000);
    const big = GACHA.autoMaxPulls.filter((n) => n > 10_000);
    for (let i = 1; i < big.length; i++) expect(autoUnitPrice(big[i])).toBeGreaterThan(autoUnitPrice(big[i - 1]));
    expect(autoUnitPrice(20_000)).toBeGreaterThan(autoUnitPrice(10_000) * 1.5);
    expect(autoUnitPrice(1_000_000)).toBe(GACHA.auto * 50);
    expect(autoGachaMaxCost(1_000_000)).toBe(25_000_000_000_000); // gold prices ×1000
  });

  it('big runs only keep the higher grades, so a run adds about 10,000 items to the bag at most', () => {
    expect(minAutoKeep(10_000)).toBe('common');
    expect(minAutoKeep(20_000)).toBe('rare');
    expect(minAutoKeep(50_000)).toBe('epic');
    expect(minAutoKeep(100_000)).toBe('legendary');
    expect(minAutoKeep(500_000)).toBe('mythic');
    expect(minAutoKeep(1_000_000)).toBe('mythic');
    for (const n of GACHA.autoMaxPulls) expect(keepShare(minAutoKeep(n)) * n).toBeLessThanOrEqual(GACHA.autoBagLimit);
    // the chosen keep grade is raised to the minimum, never lowered
    expect(autoKeep(100_000, 'rare')).toBe('legendary');
    expect(autoKeep(100_000, 's')).toBe('s');
    expect(autoKeep(30, 'epic')).toBe('epic');
    expect(newAutoRun({ stopAt: null, maxPulls: 1_000_000 }).keep).toBe('mythic');
  });

  it('a 100,000-pull run in steps: gear below the keep grade is sold, the bag stays small', () => {
    const s0 = rich(3, autoGachaMaxGems(100_000));
    const r = newAutoRun({ stopAt: null, maxPulls: 100_000, keep: 'rare' });
    expect(r.keep).toBe('legendary');
    const t0 = performance.now();
    const { s, steps } = chunked(s0, r, GACHA.autoChunk);
    const ms = performance.now() - t0;
    expect(steps).toBe(Math.ceil(100_000 / GACHA.autoChunk));
    expect(r.done).toBe(true);
    expect(r.stopReason).toBe('max');
    expect(r.pulled).toBe(100_000);
    expect(Object.values(r.counts).reduce((a, n) => a + (n ?? 0), 0)).toBe(100_000);
    expect(r.currency).toBe('emerald');
    expect(r.spent).toBe(0);
    expect(r.spentGems).toBe(emeraldsFor(autoUnitPrice(100_000) * 100_000));
    expect(s.player.gems).toBe(0);
    expect(s.gacha.pulls).toBe(100_000);
    expect(s.gacha.history.length).toBe(200);
    // most pulls were low gear, sold on the spot for gold
    expect(r.sold).toBeGreaterThan(50_000);
    expect(r.soldGold).toBeGreaterThan(r.sold);
    expect(s.player.gold).toBeGreaterThanOrEqual(3 + r.soldGold);
    // only Legendary+ shows in the results, and the bag grew by a few thousand at most
    expect(r.results.every((x) => RARITIES.indexOf(x.rarity) >= RARITIES.indexOf('legendary'))).toBe(true);
    expect(r.results.length).toBeGreaterThan(1000);
    const grew = s.inventory.length - s0.inventory.length;
    expect(grew).toBeLessThanOrEqual(r.results.length + 200);
    expect(grew).toBeLessThan(GACHA.autoBagLimit);
    expect(s.inventory.every((e) => getItem(e.itemId).category !== 'equipment' || RARITIES.indexOf(getItem(e.itemId).rarity) >= RARITIES.indexOf('legendary') || s0.inventory.some((x) => x.uid === e.uid))).toBe(true);
    // sold gear still fills the codex
    expect(s.discovered.length).toBeGreaterThan(s0.discovered.length + 50);
    expect(ms).toBeLessThan(15_000);
  });

  it('a run in steps ends up exactly like the same run in one go', () => {
    const s0 = rich(1e12, 1e6);
    const a = newAutoRun({ stopAt: null, maxPulls: 30_000 });
    const { s: sa } = chunked(s0, a, 7_000, 11);
    const { s: sb, out: b } = run(s0, (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 30_000 }), 11);
    expect(a.counts).toEqual(b.counts);
    expect([a.sold, a.soldGold, a.spent, a.spentGems, a.results.length]).toEqual([b.sold, b.soldGold, b.spent, b.spentGems, b.results.length]);
    expect(a.spentGems).toBe(emeraldsFor(30_000 * autoUnitPrice(30_000)));
    expect(sa.player.gold).toBe(sb.player.gold);
    expect(sa.player.gems).toBe(sb.player.gems);
    expect(sa.inventory.length).toBe(sb.inventory.length);
  });

  it('stops at the target in a 1,000,000 run and keeps the target item even below the keep grade', () => {
    const { s, out } = run(rich(1e12, 1e6), (d, c) => autoGacha(d, c, { stopAt: 'ss', maxPulls: 1_000_000 }), 3);
    expect(out.stopReason).toBe('target');
    expect(out.unit).toBe(autoUnitPrice(1_000_000));
    expect(out.keep).toBe('mythic');
    expect(out.results[out.bestIndex].rarity).toBe('ss');
    expect(out.pulled).toBeLessThan(1_000_000);
    // a 50,000 run keeps Epic+, yet a Rare target is kept (not sold)
    const t = run(rich(1e12, 1e6), (d, c) => autoGacha(d, c, { stopAt: 'rare', maxPulls: 50_000 }), 5).out;
    const last = t.results[t.results.length - 1];
    expect(t.stopReason).toBe('target');
    expect(RARITIES.indexOf(last.rarity)).toBeGreaterThanOrEqual(RARITIES.indexOf('rare'));
    expect(last.sold).toBeUndefined();
    // emeralds are paid only for the pulls made (whole emeralds, rounded up)
    expect(out.spentGems).toBe(emeraldsFor(out.pulled * out.unit));
    expect(s.player.gems).toBe(1e6 - out.spentGems);
  });

  it('small runs keep everything as before (and can sell low gear when asked)', () => {
    const { s, out } = run(rich(1e9), (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 1000 }));
    expect(out.keep).toBe('common');
    expect(out.sold).toBe(0);
    expect(out.results.length).toBe(1000);
    const k = run(rich(1e9), (d, c) => autoGacha(d, c, { stopAt: null, maxPulls: 1000, keep: 'epic' }));
    expect(k.out.sold).toBeGreaterThan(500);
    expect(k.out.results.length).toBe(1000);
    expect(k.out.results.filter((x) => x.sold).every((x) => RARITIES.indexOf(x.rarity) < RARITIES.indexOf('epic'))).toBe(true);
    expect(k.s.inventory.length).toBeLessThan(s.inventory.length - 400);
  });

  it('the screen can stop a long run between steps', () => {
    const s0 = rich(1e12, 1e6);
    const r = newAutoRun({ stopAt: null, maxPulls: 300_000 });
    const { s } = run(s0, (d, c) => autoGachaStep(d, c, r, GACHA.autoChunk));
    expect(r.done).toBe(false);
    expect(r.pulled).toBe(GACHA.autoChunk);
    expect(s.player.gems).toBeLessThan(s0.player.gems);
    expect(s.stats.autoGachaRuns).toBe(s0.stats.autoGachaRuns + 1);
  });
});

describe('character summon up to 100 pulls', () => {
  it('a 100-pull costs ten 10-pulls and keeps the shard guarantee in every 10', () => {
    expect(charPullPrice(1)).toBe(CHAR_GACHA.single);
    expect(charPullPrice(10)).toBe(CHAR_GACHA.multi);
    expect(charPullPrice(100)).toBe(CHAR_GACHA.multi * 10);
    // the 100-pull is paid in emeralds only (its gold value at the exchange rate, rounded up)
    expect(charPullUsesEmeralds(10)).toBe(false);
    expect(charPullUsesEmeralds(100)).toBe(true);
    expect(charPullGems(10)).toBe(0);
    expect(charPullGems(100)).toBe(emeraldsFor(charPullPrice(100)));
    const s0 = rich(9, charPullGems(100) + 4);
    const { s, out, ctx } = run(s0, (d, c) => charGachaPull(d, c, 100));
    expect(out.length).toBe(100);
    expect(s.player.gold).toBe(9);
    expect(s.player.gems).toBe(4);
    expect(s.stats.gemsSpent).toBe(s0.stats.gemsSpent + charPullGems(100));
    expect(s.gacha.charPulls).toBe(s0.gacha.charPulls + 100);
    for (let i = 0; i < 100; i += 10) expect(out.slice(i, i + 10).some((r) => r.shards >= CHAR_GACHA.multiGuarantee)).toBe(true);
    const gained = out.reduce((a, r) => a + r.shards, 0);
    const before = Object.values(s0.charShards ?? {}).reduce((a, n) => a + n, 0);
    expect(Object.values(s.charShards).reduce((a, n) => a + n, 0)).toBe(before + gained);
    // one summary toast at most per kind instead of a flood
    expect(ctx.events.filter((e) => e.type === 'toast').length).toBeLessThanOrEqual(2);
    // gold does not buy a 100-pull
    expect(() => run(rich(charPullPrice(100) * 10, charPullGems(100) - 1), (d, c) => charGachaPull(d, c, 100))).toThrow('에메랄드가 부족');
  });

  it('the 1- and 10-pulls are still paid in gold', () => {
    const s0 = rich(charPullPrice(10) + 3, 5);
    const { s, out } = run(s0, (d, c) => charGachaPull(d, c, 10));
    expect(out.length).toBe(10);
    expect(s.player.gold).toBe(3);
    expect(s.player.gems).toBe(5);
    expect(() => run(rich(charPullPrice(10) - 1, 1e6), (d, c) => charGachaPull(d, c, 10))).toThrow('골드가 부족');
  });
});
