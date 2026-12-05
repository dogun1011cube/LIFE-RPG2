import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { CHAR_SUMMON_RAISE, GOLD_INCOME_MULT, GOLD_PRICE_MULT, goldIncome, goldPrice } from '../data/economy';
import { CHAR_GACHA, PET_GACHA } from '../data/pets';
import { GACHA } from '../data/world';
import { CHAR_STAGES } from '../data/evolution';
import { DIAMOND_EXCHANGE_MAX, DIAMOND_RATE, emeraldsFor, formatGems, GEM_RATE, roundGems } from '../data/gems';
import { buyPrice, getItem, itemValue } from '../data/items';
import { createNewGame, normalizeState } from './state';
import type { Ctx } from './core';
import { gainGold, makeCtx, spendGems } from './core';
import { seeded } from './rng';
import { buyItem } from './shop';
import { SELL_RATE, sellItem, sellPrice, SYNTH_COST, upgradeCost } from './inventory';
import { attendanceStatus, claimAttendance } from './attendance';
import { claimIdle, idleStatus, startIdle } from './idle';
import { exchangeDiamonds, exchangeGems, maxDiamondExchange } from './gems';
import { ADMIN_MAX_DIAMONDS, ADMIN_MAX_GOLD, adminMaxOut } from './admin';
import type { GameState } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, ctx = makeCtx(seeded(42), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const game = (gold = 0, gems = 0) =>
  produce(createNewGame('eco'), (d) => {
    d.player.gold = gold;
    d.player.gems = gems;
  });

describe('economy round: gold prices ×1000, gold income ×100', () => {
  it('has one place for both multipliers', () => {
    expect(GOLD_PRICE_MULT).toBe(1000);
    expect(GOLD_INCOME_MULT).toBe(100);
    expect(goldPrice(15)).toBe(15_000);
    expect(goldIncome(31.5)).toBe(3150);
  });

  it('raises the character summon first, then ×1000 like every gold price', () => {
    expect(CHAR_SUMMON_RAISE).toBeGreaterThan(1);
    expect(CHAR_GACHA.single).toBe(600 * CHAR_SUMMON_RAISE * 1000); // 3,000,000 G
    expect(CHAR_GACHA.multi).toBe(5400 * CHAR_SUMMON_RAISE * 1000); // 27,000,000 G
    expect(GACHA.single).toBe(300_000);
    expect(GACHA.multi).toBe(2_700_000);
    expect(GACHA.auto).toBe(500_000);
    expect(PET_GACHA.single).toBe(400_000);
    expect(PET_GACHA.multi).toBe(3_600_000);
    expect(GEM_RATE).toBe(6_000_000_000);
    expect(CHAR_STAGES[1].cost!.gold).toBe(4_700_000_000);
    expect(SYNTH_COST.common).toBeGreaterThanOrEqual(1000);
  });

  it('shop items cost ×1000 their base price and sell for ×100 their base value', () => {
    const def = getItem('w_iron');
    expect(buyPrice(def)).toBe(def.price * 1000);
    const s0 = game(buyPrice(def) * 2);
    const { s } = run(s0, (d, c) => buyItem(d, c, 'w_iron'));
    expect(s.player.gold).toBe(buyPrice(def));
    const entry = s.inventory.find((e) => e.itemId === 'w_iron')!;
    const price = sellPrice(entry);
    expect(price).toBe(Math.floor(itemValue(def, 0) * SELL_RATE) * 100);
    const sold = run(s, (d, c) => sellItem(d, c, entry.uid));
    expect(sold.out).toBe(price);
    expect(sold.s.player.gold - s.player.gold).toBe(price); // what the bag shows is what you get
    // buying is far dearer than selling back
    expect(buyPrice(def)).toBeGreaterThan(price * 5);
  });

  it('upgrades are ×1000 too', () => {
    const e = { uid: 'x', itemId: 'w_iron', qty: 1, plus: 0, obtainedAt: 0 };
    expect(upgradeCost(e) % 1000).toBe(0);
    expect(upgradeCost(e)).toBeGreaterThanOrEqual(20_000);
  });

  it('gainGold pays ×100; raw amounts (already scaled previews) are paid as they are', () => {
    const s0 = game(0);
    const a = run(s0, (d) => gainGold(d, 50));
    expect(a.out).toBe(5000);
    expect(a.s.player.gold).toBe(5000);
    const b = run(s0, (d) => gainGold(d, 5000, false, true));
    expect(b.out).toBe(5000);
    expect(b.s.stats.goldEarned).toBe(5000);
  });

  it('attendance and auto-hunt previews equal what gets paid', () => {
    const s0 = game(0);
    const st = attendanceStatus(s0);
    const r = run(s0, (d, c) => claimAttendance(d, c));
    expect(r.out.gold).toBe(st.gold);
    expect(r.s.player.gold).toBe(st.gold);
    expect(st.gold % 100).toBe(0);

    const t0 = 9_000_000;
    let s = produce(createNewGame('eco', t0), (d) => void (d.player.gold = 0));
    ({ s } = run(s, (d, c) => startIdle(d, c), makeCtx(seeded(1), t0)));
    const at = t0 + 2 * 3600 * 1000;
    const pv = idleStatus(s, at);
    const claim = run(s, (d, c) => claimIdle(d, c), makeCtx(seeded(2), at));
    expect(claim.out.gold).toBe(pv.gold);
    expect(claim.s.player.gold).toBe(pv.gold);
  });

  it('new adventurers start with 10,000 G; old saves keep their gold exactly', () => {
    expect(createNewGame('new').player.gold).toBe(10_000);
    const old = JSON.parse(JSON.stringify(game(123_456, 7)));
    delete old.player.diamonds;
    delete old.stats.diamondsMade;
    const n = normalizeState(old);
    expect(n.player.gold).toBe(123_456);
    expect(n.player.gems).toBe(7);
    expect(n.player.diamonds).toBe(0);
    expect(n.stats.diamondsMade).toBe(0);
    // junk values are cleaned up, never crash the load
    const junk = JSON.parse(JSON.stringify(game(5)));
    junk.player.diamonds = 'lots';
    expect(normalizeState(junk).player.diamonds).toBe(0);
    junk.player.diamonds = 3.7;
    expect(normalizeState(junk).player.diamonds).toBe(3);
  });
});

describe('emeralds (the old gems) → diamonds', () => {
  it('160,000 emeralds make one diamond, one way', () => {
    expect(DIAMOND_RATE).toBe(160_000);
    const s = game(0, 2.5 * DIAMOND_RATE);
    expect(maxDiamondExchange(s)).toBe(2);
    expect(maxDiamondExchange(game(0, DIAMOND_RATE - 1))).toBe(0);
    expect(() => run(game(0, DIAMOND_RATE - 1), (d, c) => exchangeDiamonds(d, c, 1))).toThrow('에메랄드가 부족');
    const { s: s1, out } = run(s, (d, c) => exchangeDiamonds(d, c, 2));
    expect(out).toBe(2);
    expect(s1.player.gems).toBe(0.5 * DIAMOND_RATE);
    expect(s1.player.diamonds).toBe(2);
    expect(s1.stats.diamondsMade).toBe(2);
    expect(s1.player.gold).toBe(0); // gold is not touched
    expect(maxDiamondExchange(s1)).toBe(0);
    expect(() => run(s, (d, c) => exchangeDiamonds(d, c, 3))).toThrow('에메랄드가 부족');
    expect(() => run(s, (d, c) => exchangeDiamonds(d, c, 0))).toThrow();
    expect(() => run(s, (d, c) => exchangeDiamonds(d, c, DIAMOND_EXCHANGE_MAX + 1))).toThrow();
  });

  it('gold → emeralds → diamonds all the way', () => {
    const s0 = game(GEM_RATE * DIAMOND_RATE, 0);
    const a = run(s0, (d, c) => exchangeGems(d, c, DIAMOND_RATE));
    expect(a.s.player.gems).toBe(DIAMOND_RATE);
    expect(a.s.player.gold).toBe(0);
    const b = run(a.s, (d, c) => exchangeDiamonds(d, c, 1));
    expect(b.s.player.gems).toBe(0);
    expect(b.s.player.diamonds).toBe(1);
    expect(b.ctx.events.some((e) => e.type === 'toast' && String(e.text).includes('다이아몬드'))).toBe(true);
  });

  it('emeralds can be fractional (summons are paid at their exact gold value) and saves keep the fraction', () => {
    expect(emeraldsFor(GEM_RATE / 4)).toBe(0.25);
    expect(emeraldsFor(270_000_000)).toBe(0.045);
    expect(roundGems(0.1 + 0.2)).toBe(0.3);
    expect(formatGems(2.5)).toBe('2.5');
    expect(formatGems(1_234_567)).toBe('1,234,567');
    const sp = run(game(0, 1), (d) => spendGems(d, 0.3));
    expect(sp.s.player.gems).toBe(0.7);
    expect(sp.s.stats.gemsSpent).toBe(0.3);
    expect(() => run(game(0, 0.2), (d) => spendGems(d, 0.3))).toThrow('에메랄드가 부족');
    // a save with a fraction of an emerald keeps it
    const old = JSON.parse(JSON.stringify(game(0, 12.345678)));
    expect(normalizeState(old).player.gems).toBe(12.345678);
    // diamonds take whole emeralds and leave the fraction
    const d = run(game(0, DIAMOND_RATE + 0.75), (x, c) => exchangeDiamonds(x, c, 1));
    expect(d.s.player.gems).toBe(0.75);
    expect(maxDiamondExchange(game(0, DIAMOND_RATE - 0.5))).toBe(0);
  });

  it('the admin max-out also fills gold (×1000 scale) and diamonds', () => {
    expect(ADMIN_MAX_GOLD).toBe(999_999_999_999);
    const { s } = run(game(0), (d, c) => adminMaxOut(d, c));
    expect(s.player.gold).toBe(ADMIN_MAX_GOLD);
    expect(s.player.diamonds).toBe(ADMIN_MAX_DIAMONDS);
  });
});
