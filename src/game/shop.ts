import { buyPrice, getItem, itemValue, ITEMS } from '../data/items';
import { rankAtLeast, stageReqText } from '../data/ranks';
import { GACHA, withBulkPremium } from '../data/world';
import type { Ctx, GrantCache } from './core';
import { addItem, GameError, gainGold, grantCache, plain, sfx, spendGems, spendGold, toast } from './core';
import { emeraldsFor, formatGems, GEM_RATE, roundGems, summonUsesEmeralds } from '../data/gems';
import { SELL_RATE } from './inventory';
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
  return Math.floor(buyPrice(def) * (1 - DEAL_DISCOUNT));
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
  const unit = opts.price ?? buyPrice(def);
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
  /** Auto summon: gear below the keep grade, sold on the spot for this much gold. */
  sold?: number;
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

/**
 * One gacha roll (pity, item grant). Does not charge gold; the record goes to `recs`.
 * Gear below grade index `sellBelow` is sold on the spot instead of going into the bag — unless it
 * reaches grade index `target` (the auto summon's stop grade).
 */
function rollOnce(s: GameState, ctx: Ctx, forceRare: boolean, recs: GachaRecord[], cache: GrantCache, sellBelow = 0, target = Infinity): GachaResult {
  // (characters have their own banner now — see game/pets.ts charGachaPull)
  let pity = false;
  let rarity = rollRarity(ctx);
  if (s.gacha.pity + 1 >= GACHA.pity && RARITIES.indexOf(rarity) < RARITIES.indexOf('legendary')) {
    rarity = 'legendary';
    pity = true;
  }
  if (forceRare && RARITIES.indexOf(rarity) < 2) rarity = 'rare';
  const item: ItemDef = rollItemOfRarity(ctx.rng, rarity, { gacha: true });
  const ri = RARITIES.indexOf(item.rarity);
  if (ri >= RARITIES.indexOf('legendary')) s.gacha.pity = 0;
  else s.gacha.pity += 1;
  if (ri < sellBelow && ri < target && item.category === 'equipment') {
    // auto summon keep grade: sold on the spot (still counts as discovered for the codex)
    if (!cache.discovered.has(item.id)) {
      cache.discovered.add(item.id);
      s.discovered.push(item.id);
    }
    const sold = gainGold(s, Math.max(1, Math.floor(itemValue(item, 0) * SELL_RATE)));  // ×100 in gainGold, same as selling from the bag
    recs.push({ at: ctx.now, itemId: item.id, rarity: item.rarity, converted: sold, banner: 'equip' });
    return { itemId: item.id, rarity: item.rarity, sold, pity };
  }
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
  /**
   * Keep grade (보관 등급): gear below it is sold on the spot instead of going into the bag
   * (consumables and cosmetics are always kept). Raised to `minAutoKeep(maxPulls)` when needed.
   */
  keep?: Rarity;
}

export interface AutoGachaResult {
  /**
   * The pulls the result grid shows: every pull for runs up to `GACHA.autoBagLimit`, otherwise only
   * the ones at or above the keep grade.
   */
  results: GachaResult[];
  /** Pulls made so far. */
  pulled: number;
  /** Pulls made, by grade. */
  counts: Partial<Record<Rarity, number>>;
  /** Gear below the keep grade sold on the spot, and the gold it brought. */
  sold: number;
  soldGold: number;
  /** 'gold' / 'emerald' = stopped when that currency ran out. */
  stopReason: 'target' | 'max' | 'gold' | 'emerald' | 'user';
  /** Gold spent (gold runs) and emeralds spent (emerald runs: exactly the gold value of the pulls made). */
  spent: number;
  spentGems: number;
  /** What the run is paid with: runs that can cost one emerald's worth of gold or more take emeralds only. */
  currency: 'gold' | 'emerald';
  bestIndex: number;
  /** Price of each pull in this run (auto price + bulk premium for its max count). */
  unit: number;
  maxPulls: number;
  stopAt: Rarity | null;
  keep: Rarity;
  /** The run has ended (a chunked run goes on until this is set). */
  done: boolean;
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

/** Auto runs whose gold price (the most they can cost) reaches one emerald's worth are paid in emeralds only. */
export function autoUsesEmeralds(maxPulls: number) {
  return summonUsesEmeralds(autoGachaMaxCost(maxPulls));
}

/** Most emeralds an emerald auto run can cost (exactly its gold value at the exchange rate). */
export function autoGachaMaxGems(maxPulls: number) {
  return emeraldsFor(autoGachaMaxCost(maxPulls));
}

/** Share (0..1) of summons of grade `keep` or better. */
export function keepShare(keep: Rarity) {
  const k = RARITIES.indexOf(keep);
  const total = GACHA.rates.reduce((a, [, w]) => a + w, 0);
  return GACHA.rates.reduce((a, [r, w]) => a + (RARITIES.indexOf(r) >= k ? w : 0), 0) / total;
}

/** Grades an auto run can keep: everything, up to the best grade the summon gives. */
export const AUTO_KEEP_GRADES: Rarity[] = GACHA.rates.map(([r]) => r);

/**
 * The lowest keep grade a run of `maxPulls` may use: the one that keeps about `autoBagLimit`
 * items at most (10,000 pulls or fewer keep everything).
 */
export function minAutoKeep(maxPulls: number): Rarity {
  const n = autoPulls(maxPulls);
  for (const r of AUTO_KEEP_GRADES) if (keepShare(r) * n <= GACHA.autoBagLimit) return r;
  return AUTO_KEEP_GRADES[AUTO_KEEP_GRADES.length - 1];
}

/** The keep grade a run really uses: the chosen one, raised to the run's minimum. */
export function autoKeep(maxPulls: number, keep: Rarity = 'common'): Rarity {
  const min = minAutoKeep(maxPulls);
  return RARITIES.indexOf(keep) >= RARITIES.indexOf(min) ? keep : min;
}

/** A new auto run (no pulls yet): pass it to `autoGachaStep` until `done`. */
export function newAutoRun(opts: AutoGachaOptions): AutoGachaResult {
  const maxPulls = autoPulls(opts.maxPulls);
  return {
    results: [],
    pulled: 0,
    counts: {},
    sold: 0,
    soldGold: 0,
    stopReason: 'max',
    spent: 0,
    spentGems: 0,
    currency: autoUsesEmeralds(maxPulls) ? 'emerald' : 'gold',
    bestIndex: 0,
    unit: autoUnitPrice(maxPulls),
    maxPulls,
    stopAt: opts.stopAt,
    keep: autoKeep(maxPulls, opts.keep),
    done: false,
  };
}

/**
 * Makes up to `limit` more pulls of an auto run at the premium auto price, until an item of
 * `stopAt` rarity (or better) appears, `maxPulls` is reached, or gold runs out. Gear below the
 * keep grade is sold on the spot. Updates `run` in place (it lives outside the game state).
 */
export function autoGachaStep(s: GameState, ctx: Ctx, run: AutoGachaResult, limit = Infinity): AutoGachaResult {
  if (run.done) return run;
  const unit = run.unit;
  const gemRun = run.currency === 'emerald';
  if (run.pulled === 0) {
    if (gemRun) {
      if ((s.player.gems || 0) < emeraldsFor(unit))
        throw new GameError(`에메랄드가 부족합니다. (골드 가격이 ${GEM_RATE.toLocaleString()} G 이상인 소환은 에메랄드 전용 · 최대 에메랄드 ${formatGems(autoGachaMaxGems(run.maxPulls))}개)`);
    } else if (s.player.gold < unit) throw new GameError(`골드가 부족합니다. (자동 소환 1회 ${unit.toLocaleString()} G)`);
    s.stats.autoGachaRuns += 1;
  }
  const target = run.stopAt ? RARITIES.indexOf(run.stopAt) : Infinity;
  const keepIdx = RARITIES.indexOf(run.keep);
  const showAll = run.maxPulls <= GACHA.autoBagLimit;
  const recs: GachaRecord[] = [];
  const cache = grantCache(s);
  const before = run.pulled;
  const end = Math.min(run.maxPulls, run.pulled + limit);
  let bestIdx = run.results.length ? RARITIES.indexOf(run.results[run.bestIndex].rarity) : -1;
  while (run.pulled < end) {
    if (gemRun) {
      // each pull costs exactly its gold value in emeralds (the run's total is rounded once, so nothing drifts)
      const owed = emeraldsFor((run.pulled + 1) * unit);
      const due = roundGems(owed - run.spentGems);
      if (due > 0) {
        if ((s.player.gems || 0) < due) {
          run.stopReason = 'emerald';
          run.done = true;
          break;
        }
        spendGems(s, due);
        run.spentGems = owed;
      }
    } else {
      if (s.player.gold < unit) {
        run.stopReason = 'gold';
        run.done = true;
        break;
      }
      spendGold(s, unit);
      run.spent += unit;
    }
    run.pulled++;
    const r = rollOnce(s, ctx, false, recs, cache, keepIdx, target);
    const ri = RARITIES.indexOf(r.rarity);
    run.counts[r.rarity] = (run.counts[r.rarity] || 0) + 1;
    if (r.sold) {
      run.sold++;
      run.soldGold += r.sold;
    }
    if (showAll || ri >= keepIdx || ri >= target) {
      run.results.push(r);
      if (ri > bestIdx) {
        bestIdx = ri;
        run.bestIndex = run.results.length - 1;
      }
    }
    if (recs.length > 400) recs.splice(0, recs.length - 200);
    if (ri >= target) {
      run.stopReason = 'target';
      run.done = true;
      break;
    }
  }
  if (run.pulled >= run.maxPulls) run.done = true;
  pushHistory(s, recs);
  s.gacha.pulls += run.pulled - before;
  s.day.gachaPulls += run.pulled - before;
  return run;
}

/**
 * Pulls one at a time at the premium auto price until an item of `stopAt`
 * rarity (or better) appears, `maxPulls` is reached, or gold runs out.
 * With `stopAt: null` it only stops at `maxPulls` or when gold runs out.
 */
export function autoGacha(s: GameState, ctx: Ctx, opts: AutoGachaOptions): AutoGachaResult {
  return autoGachaStep(s, ctx, newAutoRun(opts));
}
