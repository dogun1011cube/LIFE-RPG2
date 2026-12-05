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
 * Beginner catch-up bonus (초보 성장 보너스) on earned gold, decided by tower and golden mine
 * progress: each ladder is [reached at least, multiplier]. The bonus is the SMALLER of the two,
 * so whichever of the two a player has pushed further decides — veterans get ×1 either way.
 */
export const CATCHUP_TOWER: [floor: number, mult: number][] = [
  [0, 5],
  [10, 4],
  [25, 3],
  [40, 2],
  [60, 1.5],
  [80, 1],
];
/** Deepest golden mine depth cleared (B1, B2, …). */
export const CATCHUP_MINE: [depth: number, mult: number][] = [
  [0, 5],
  [2, 4],
  [3, 3],
  [4, 2],
  [10, 1.5],
  [20, 1],
];
