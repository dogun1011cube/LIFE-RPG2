// ─────────────────────────────────────────────────────────────
// Gems: a premium currency bought with gold (GEM_RATE gold each,
// one way) and spent in the gem shop on items gold cannot buy.
// ─────────────────────────────────────────────────────────────
import { getItem, ITEMS } from '../data/items';
import { GEM_BUY_MAX, GEM_EXCHANGE_MAX, GEM_RATE } from '../data/gems';
import type { Ctx } from './core';
import { addItem, GameError, sfx, spendGold, toast } from './core';
import type { GameState, ItemDef } from './types';

/** Most gems the player's gold can buy right now. */
export function maxGemExchange(s: GameState) {
  return Math.max(0, Math.min(GEM_EXCHANGE_MAX, Math.floor(s.player.gold / GEM_RATE)));
}

/** Buys `qty` gems for `qty × GEM_RATE` gold. Returns the gems bought. */
export function exchangeGems(s: GameState, ctx: Ctx, qty: number) {
  qty = Math.floor(qty);
  if (!(qty >= 1)) throw new GameError('바꿀 보석 개수를 1개 이상 입력해 주세요.');
  if (qty > GEM_EXCHANGE_MAX) throw new GameError(`한 번에 최대 ${GEM_EXCHANGE_MAX.toLocaleString()}개까지 바꿀 수 있어요.`);
  const cost = qty * GEM_RATE;
  if (s.player.gold < cost) throw new GameError(`골드가 부족합니다. (보석 ${qty.toLocaleString()}개 = ${cost.toLocaleString()} G)`);
  spendGold(s, cost);
  s.player.gems += qty;
  s.stats.gemsBought += qty;
  toast(ctx, 'gold', 'GEM EXCHANGE', `−${cost.toLocaleString()} G → 보석 +${qty.toLocaleString()}`);
  sfx(ctx, 'coin');
  return qty;
}

/** Everything the gem shop sells (items with a gem price), cheapest first. */
export function gemShopItems(): ItemDef[] {
  return ITEMS.filter((i) => i.gemPrice).sort((a, b) => a.gemPrice! - b.gemPrice!);
}

/** Cosmetics are one-time unlocks: owned ones can't be bought again. */
export function gemItemOwned(s: GameState, def: ItemDef) {
  return def.category === 'cosmetic' && s.ownedCosmetics.includes(def.id);
}

export function buyWithGems(s: GameState, ctx: Ctx, itemId: string, qty = 1) {
  const def = getItem(itemId);
  if (!def.gemPrice) throw new GameError('보석 상점 상품이 아닙니다.');
  if (gemItemOwned(s, def)) throw new GameError('이미 가지고 있는 외형입니다.');
  qty = def.category === 'cosmetic' ? 1 : Math.max(1, Math.min(GEM_BUY_MAX, Math.floor(qty) || 1));
  const cost = def.gemPrice * qty;
  if (s.player.gems < cost) throw new GameError(`보석이 부족합니다. (${cost.toLocaleString()}개 필요 · 보유 ${s.player.gems.toLocaleString()}개)`);
  s.player.gems -= cost;
  s.stats.gemsSpent += cost;
  addItem(s, itemId, qty, ctx, false);
  s.stats.itemsBought += qty;
  toast(ctx, 'item', 'GEM SHOP', `${def.name}${qty > 1 ? ' ×' + qty : ''} (보석 −${cost.toLocaleString()})`);
  sfx(ctx, 'coin');
}
