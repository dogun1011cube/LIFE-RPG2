// ─────────────────────────────────────────────────────────────
// Emeralds (에메랄드 — the old "gems"; code and saves keep the gem
// names): a premium currency bought with gold (GEM_RATE gold each,
// one way) and spent in the emerald shop on items gold cannot buy:
// runes, socket / transcend stones, selection tickets, awakening
// stones and pet party slots.
// Diamonds (다이아몬드): made from DIAMOND_RATE emeralds each, one
// way. What diamonds buy comes in a later update.
// ─────────────────────────────────────────────────────────────
import { getItem, ITEMS } from '../data/items';
import { DIAMOND_EXCHANGE_MAX, DIAMOND_RATE, formatGems, GEM_BUY_MAX, GEM_EXCHANGE_MAX, GEM_ITEMS, GEM_RATE, PET_SLOT_MAX, roundGems } from '../data/gems';
import type { Ctx } from './core';
import { addItem, GameError, removeEntry, sfx, spendGold, toast } from './core';
import type { GameState, ItemDef, Rarity } from './types';

/** Most emeralds the player's gold can buy right now. */
export function maxGemExchange(s: GameState) {
  return Math.max(0, Math.min(GEM_EXCHANGE_MAX, Math.floor(s.player.gold / GEM_RATE)));
}

/** Buys `qty` emeralds for `qty × GEM_RATE` gold. Returns the emeralds bought. */
export function exchangeGems(s: GameState, ctx: Ctx, qty: number) {
  qty = Math.floor(qty);
  if (!(qty >= 1)) throw new GameError('바꿀 에메랄드 개수를 1개 이상 입력해 주세요.');
  if (qty > GEM_EXCHANGE_MAX) throw new GameError(`한 번에 최대 ${GEM_EXCHANGE_MAX.toLocaleString()}개까지 바꿀 수 있어요.`);
  const cost = qty * GEM_RATE;
  if (s.player.gold < cost) throw new GameError(`골드가 부족합니다. (에메랄드 ${qty.toLocaleString()}개 = ${cost.toLocaleString()} G)`);
  spendGold(s, cost);
  s.player.gems = roundGems((s.player.gems || 0) + qty);
  s.stats.gemsBought += qty;
  toast(ctx, 'gold', 'EMERALD EXCHANGE', `−${cost.toLocaleString()} G → 에메랄드 +${qty.toLocaleString()}`);
  sfx(ctx, 'coin');
  return qty;
}

/** Most diamonds the player's emeralds can make right now. */
export function maxDiamondExchange(s: GameState) {
  return Math.max(0, Math.min(DIAMOND_EXCHANGE_MAX, Math.floor((s.player.gems || 0) / DIAMOND_RATE)));
}

/** Makes `qty` diamonds from `qty × DIAMOND_RATE` emeralds (one way). Returns the diamonds made. */
export function exchangeDiamonds(s: GameState, ctx: Ctx, qty: number) {
  qty = Math.floor(qty);
  if (!(qty >= 1)) throw new GameError('만들 다이아몬드 개수를 1개 이상 입력해 주세요.');
  if (qty > DIAMOND_EXCHANGE_MAX) throw new GameError(`한 번에 최대 ${DIAMOND_EXCHANGE_MAX.toLocaleString()}개까지 만들 수 있어요.`);
  const cost = qty * DIAMOND_RATE;
  const have = s.player.gems || 0;
  if (have < cost) throw new GameError(`에메랄드가 부족합니다. (다이아몬드 ${qty.toLocaleString()}개 = 에메랄드 ${cost.toLocaleString()}개 · 보유 ${formatGems(have)}개)`);
  s.player.gems = roundGems(have - cost);
  s.player.diamonds = (s.player.diamonds || 0) + qty;
  s.stats.diamondsMade = (s.stats.diamondsMade || 0) + qty;
  toast(ctx, 'item', 'DIAMOND!', `에메랄드 −${cost.toLocaleString()} → 다이아몬드 +${qty.toLocaleString()}`);
  sfx(ctx, 'gachaLegend');
  return qty;
}

/** Everything the emerald shop sells (items with an emerald price), in shop order. */
export function gemShopItems(): ItemDef[] {
  return GEM_ITEMS.filter((i) => i.gemPrice);
}

export function buyWithGems(s: GameState, ctx: Ctx, itemId: string, qty = 1) {
  const def = getItem(itemId);
  if (!def.gemPrice) throw new GameError('에메랄드 상점 상품이 아닙니다.');
  qty = Math.max(1, Math.min(GEM_BUY_MAX, Math.floor(qty) || 1));
  if (def.unlock === 'petSlot') {
    const left = PET_SLOT_MAX - (s.player.petSlots || 0);
    if (left <= 0) throw new GameError(`펫 출전 칸을 모두 열었어요. (최대 ${PET_SLOT_MAX + 1}마리 동시 출전)`);
    qty = Math.min(qty, left);
  }
  const cost = def.gemPrice * qty;
  if (s.player.gems < cost) throw new GameError(`에메랄드가 부족합니다. (${cost.toLocaleString()}개 필요 · 보유 ${formatGems(s.player.gems)}개)`);
  s.player.gems = roundGems(s.player.gems - cost);
  s.stats.gemsSpent = roundGems(s.stats.gemsSpent + cost);
  s.stats.itemsBought += qty;
  if (def.unlock === 'petSlot') {
    // applied right away — never goes to the bag
    s.player.petSlots = (s.player.petSlots || 0) + qty;
    toast(ctx, 'item', 'PET SLOT!', `펫 출전 칸 +${qty} → 최대 ${s.player.petSlots + 1}마리 동시 출전 (에메랄드 −${cost.toLocaleString()})`);
    sfx(ctx, 'gachaLegend');
    return qty;
  }
  addItem(s, itemId, qty, ctx, false);
  toast(ctx, 'item', 'EMERALD SHOP', `${def.name}${qty > 1 ? ' ×' + qty : ''} (에메랄드 −${cost.toLocaleString()})`);
  sfx(ctx, 'coin');
  return qty;
}

// ── Gear selection tickets (장비 선택권) ─────────────────────
const PICK_POOLS = new Map<Rarity, ItemDef[]>();

/** Equipment a selection ticket of this grade can give (every obtainable piece of the grade). */
export function pickPool(rarity: Rarity): ItemDef[] {
  let pool = PICK_POOLS.get(rarity);
  if (!pool) {
    pool = ITEMS.filter((i) => i.category === 'equipment' && i.rarity === rarity && i.gacha && !i.unique && !i.gemPrice);
    PICK_POOLS.set(rarity, pool);
  }
  return pool;
}

/** Uses a selection ticket: spends it and adds the chosen piece. Returns the new entry's uid. */
export function pickGear(s: GameState, ctx: Ctx, ticketUid: string, itemId: string): string {
  const entry = s.inventory.find((e) => e.uid === ticketUid);
  if (!entry) throw new GameError('선택권을 찾을 수 없습니다.');
  const ticket = getItem(entry.itemId);
  if (ticket.use?.type !== 'pickGear') throw new GameError('장비 선택권이 아닙니다.');
  const item = getItem(itemId);
  if (!pickPool(ticket.use.rarity).includes(item)) throw new GameError('이 선택권으로는 고를 수 없는 장비예요.');
  removeEntry(s, ticketUid, 1);
  addItem(s, itemId, 1, ctx, false);
  const made = s.inventory[s.inventory.length - 1];
  s.stats.itemsUsed += 1;
  toast(ctx, 'item', 'GEAR SELECTED!', `${ticket.name} → ${item.name}`);
  sfx(ctx, 'gachaLegend');
  return made.uid;
}
