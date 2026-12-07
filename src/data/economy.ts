/**
 * Gold economy scale. Every gold price (shop, summons, enhancement, synthesis, evolution,
 * emerald exchange, inn, offerings…) is GOLD_PRICE_MULT × its base, and every gold income
 * (battles, study, quests, selling, refunds…) is GOLD_INCOME_MULT × its base — applied once,
 * in `gainGold`, so no source is left out.
 */
export const GOLD_PRICE_MULT = 1000;
export const GOLD_INCOME_MULT = 100;

/** A gold price from its base amount. */
export const goldPrice = (base: number) => Math.round(base * GOLD_PRICE_MULT);

/** What a base gold income really pays (for previews — `gainGold` applies it itself). */
export const goldIncome = (base: number) => Math.floor(base * GOLD_INCOME_MULT);

/** The character summon price was raised this much before the ×1000. */
export const CHAR_SUMMON_RAISE = 5;

/**
 * Beginner catch-up bonus (초보 성장 보너스) on earned gold. Progress is counted in "levels": a tower
 * floor is its monster level, a golden mine depth is the level it opens at (B1 = 0, B2 = 10, B3 = 25,
 * B4 = 40, B5 = 50, … B30 = 300, … B100 = 1000). The bonus follows whichever of the two is further
 * along, sliding smoothly (log-linear) between these points. Up to 100 it eases off about as fast as
 * income grows with progress; after that it tails off slowly (about ×1100 ÷ progress) while income
 * keeps growing much faster (mine gold ×25, tower first clears ×10 from 300 to 1000), so climbing or
 * digging deeper never leaves you earning less. Ends at 1000.
 */
export const CATCHUP_CURVE: [progress: number, mult: number][] = [
  [0, 500],
  [10, 250],
  [25, 115],
  [40, 33],
  [50, 27],
  [60, 23],
  [70, 19],
  [100, 11],
  [150, 7.2],
  [200, 5.3],
  [250, 4.2],
  [300, 3.5],
  [400, 2.6],
  [500, 2.1],
  [600, 1.7],
  [700, 1.45],
  [800, 1.26],
  [900, 1.12],
  [1000, 1],
];
