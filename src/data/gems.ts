import type { Rarity } from '../game/types';

/** Gold for one gem. Gems can only be bought with gold — never sold back. */
export const GEM_RATE = 100_000;

/** Most gems one exchange can buy (keeps the number input sane). */
export const GEM_EXCHANGE_MAX = 1_000_000;

/** Most of one gem-shop item bought at once. */
export const GEM_BUY_MAX = 999;

/** Gem pet egg: a random elemental spirit of these grades. */
export const GEM_EGG_WEIGHTS: [Rarity, number][] = [
  ['legendary', 70],
  ['mythic', 27],
  ['s', 3],
];
