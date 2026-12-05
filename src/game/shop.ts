import { getItem, ITEMS } from '../data/items';
import { rankAtLeast, stageReqText } from '../data/ranks';
import { GACHA, withBulkPremium } from '../data/world';
import type { Ctx, GrantCache } from './core';
import { addItem, GameError, grantCache, plain, sfx, spendGold, toast } from './core';
import { pickBalanced, rollItemOfRarity } from './loot';
import { unlockStage } from './progression';
import { hashStr, pick, seeded, weighted } from './rng';
import type { GameState, GachaRecord, ItemDef, Rarity, ShopTab } from './types';
import { RARITIES } from './types';

export function shopItems(tab: ShopTab): ItemDef[] {
  return ITEMS.filter((i) => i.shop === tab);
}

export function canBuy(s: GameState, def: ItemDef) {
  return rankAtLeast(unlockStage(s), def.minRank);
}

export const DEAL_DISCOUNT = 0.3;

/** A rotating "daily deal" (one per RPG day), seeded by the day number. */
export function dailyDeal(s: GameState): ItemDef {
  const rank = unlockStage(s);
  const pool = ITEMS.filter((i) => i.shop && i.shop !== 'special' && i.category === 'equipment' && rankAtLeast(rank, i.minRank));
  const rng = seeded(hashStr('deal' + s.day.number));
  return pool.length ? pickBalanced(rng, pool) : pick(rng, ITEMS.filter((i) => i.shop === 'consumables'));
}

export function dealPrice(def: ItemDef) {
  return Math.floor(def.price * (1 - DEAL_DISCOUNT));
}

export function dealBought(s: GameState) {
  return s.tower.flags['deal_day'] === s.day.number;
}

export function buyItem(s: GameState, ctx: Ctx, itemId: string, qty = 1, opts: { price?: number; deal?: boolean } = {}) {
  const def = getItem(itemId);
  if (!def.shop && opts.price === undefined) throw new GameError('판매하지 않는 아이템입니다.');
  if (!canBuy(s, def) && !opts.deal && opts.price === undefined) throw new GameError(`아직 해금되지 않은 아이템입니다. (${stageReqText(def.minRank!)} 달성 시 해금)`);
  if (opts.deal && dealBought(s)) throw new GameError('오늘의 특가는 이미 구매했습니다.');
  qty = Math.max(1, Math.min(99, Math.floor(qty)));
  const unit = opts.price ?? def.price;
  spendGold(s, unit * qty);
  addItem(s, itemId, qty, ctx, false);
  s.stats.itemsBought += qty;
  if (opts.deal) s.tower.flags['deal_day'] = s.day.number;
  toast(ctx, 'item', 'ITEM ACQUIRED', `${def.name}${qty > 1 ? ' ×' + qty : ''} (−${unit * qty} G)`);
  sfx(ctx, 'coin');
}

// ── Gacha ────────────────────────────────────────────────────
export interface GachaResult {
  itemId: string;
  rarity: Rarity;
  converted?: number;
  pity?: boolean;
}

function rollRarity(ctx: Ctx): Rarity {
  return weighted(ctx.rng, GACHA.rates);
}

/** Gacha characters (item ids) the player does not own yet. */
export function unownedCharacterItems(s: GameState): ItemDef[] {
  return ITEMS.filter((i) => i.category === 'character' && i.character && !s.ownedCharacters.includes(i.character));
}

/** Puts new summon records (oldest first) in front of the history, keeping the latest 200. */
export function pushHistory(s: GameState, recs: GachaRecord[]) {
  if (!recs.length) return;
  const keep = Math.max(0, 200 - recs.length);
  s.gacha.history = [...recs.slice(-200).reverse(), ...plain(s.gacha.history).slice(0, keep)];
}

/** One gacha roll (pity, item grant). Does not charge gold; the record goes to `recs`. */
function rollOnce(s: GameState, ctx: Ctx, forceRare: boolean, recs: GachaRecord[], cache: GrantCache): GachaResult {
  // (characters have their own banner now — see game/pets.ts charGachaPull)
  let pity = false;
  let rarity = rollRarity(ctx);
  if (s.gacha.pity + 1 >= GACHA.pity && RARITIES.indexOf(rarity) < RARITIES.indexOf('legendary')) {
    rarity = 'legendary';
    pity = true;
  }
  if (forceRare && RARITIES.indexOf(rarity) < 2) rarity = 'rare';
  const item: ItemDef = rollItemOfRarity(ctx.rng, rarity, { gacha: true });
  if (RARITIES.indexOf(item.rarity) >= RARITIES.indexOf('legendary')) s.gacha.pity = 0;
  else s.gacha.pity += 1;
  const res = addItem(s, item.id, 1, ctx, false, cache);
  recs.push({ at: ctx.now, itemId: item.id, rarity: item.rarity, converted: res.converted, banner: 'equip' });
  return { itemId: item.id, rarity: item.rarity, converted: res.converted, pity };
}

export function gachaPull(s: GameState, ctx: Ctx, count: 1 | 10): GachaResult[] {
  const cost = count === 10 ? GACHA.multi : GACHA.single;
  spendGold(s, cost);
  const results: GachaResult[] = [];
  const recs: GachaRecord[] = [];
  const cache = grantCache(s);
  for (let i = 0; i < count; i++) {
    // 10-pull guarantee: at least one Rare or better
    const forceRare = count === 10 && i === 9 && !results.some((r) => RARITIES.indexOf(r.rarity) >= 2);
    results.push(rollOnce(s, ctx, forceRare, recs, cache));
  }
  pushHistory(s, recs);
  s.gacha.pulls += count;
  s.day.gachaPulls += count;
  return results;
}

// ── Auto summon (자동 소환) ──────────────────────────────────
export interface AutoGachaOptions {
  /** Stop as soon as an item of this rarity or better appears (null = never: pull `maxPulls` times). */
  stopAt: Rarity | null;
  maxPulls: number;
}

export interface AutoGachaResult {
  results: GachaResult[];
  stopReason: 'target' | 'max' | 'gold';
  spent: number;
  bestIndex: number;
  /** Price of each pull in this run (auto price + bulk premium for its max count). */
  unit: number;
}

/** Pull count of an auto run (1 … autoMaxCap). */
export function autoPulls(maxPulls: number) {
  return Math.max(1, Math.min(GACHA.autoMaxCap, Math.floor(maxPulls) || 1));
}

/** Price per pull of an auto run set to `maxPulls`: the bigger the run, the bigger the premium. */
export function autoUnitPrice(maxPulls: number) {
  return withBulkPremium(GACHA.auto, autoPulls(maxPulls));
}

export function autoGachaMaxCost(maxPulls: number) {
  return autoUnitPrice(maxPulls) * autoPulls(maxPulls);
}

/**
 * Pulls one at a time at the premium auto price until an item of `stopAt`
 * rarity (or better) appears, `maxPulls` is reached, or gold runs out.
 * With `stopAt: null` it only stops at `maxPulls` or when gold runs out.
 */
export function autoGacha(s: GameState, ctx: Ctx, opts: AutoGachaOptions): AutoGachaResult {
  const maxPulls = autoPulls(opts.maxPulls);
  const unit = autoUnitPrice(maxPulls);
  if (s.player.gold < unit) throw new GameError(`골드가 부족합니다. (자동 소환 1회 ${unit.toLocaleString()} G)`);
  const target = opts.stopAt ? RARITIES.indexOf(opts.stopAt) : Infinity;
  const results: GachaResult[] = [];
  const recs: GachaRecord[] = [];
  const cache = grantCache(s);
  let spent = 0;
  let stopReason: AutoGachaResult['stopReason'] = 'max';
  while (results.length < maxPulls) {
    if (s.player.gold < unit) {
      stopReason = 'gold';
      break;
    }
    spendGold(s, unit);
    spent += unit;
    const r = rollOnce(s, ctx, false, recs, cache);
    results.push(r);
    if (RARITIES.indexOf(r.rarity) >= target) {
      stopReason = 'target';
      break;
    }
  }
  pushHistory(s, recs);
  s.gacha.pulls += results.length;
  s.day.gachaPulls += results.length;
  s.stats.autoGachaRuns += 1;
  let bestIndex = 0;
  results.forEach((r, i) => {
    if (RARITIES.indexOf(r.rarity) > RARITIES.indexOf(results[bestIndex].rarity)) bestIndex = i;
  });
  return { results, stopReason, spent, bestIndex, unit };
}
