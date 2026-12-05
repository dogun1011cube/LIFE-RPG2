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
