import { current, isDraft } from 'immer';
import { getItem, RARITY_INFO } from '../data/items';
import { deriveStats, levelFromExp } from './progression';
import type { Rng } from './rng';
import { uid } from './rng';
import type { GameEvent, GameState, InventoryEntry, SfxName, ToastKind } from './types';
import { GOLD_INCOME_MULT } from '../data/economy';
import { catchUpGoldMult } from './catchup';

/** Context passed to every state-changing action. */
export interface Ctx {
  now: number;
  rng: Rng;
  events: GameEvent[];
}

export function makeCtx(rng: Rng = Math.random, now = Date.now()): Ctx {
  return { now, rng, events: [] };
}

export function toast(ctx: Ctx, kind: ToastKind, title: string, text?: string) {
  ctx.events.push({ type: 'toast', kind, title, text });
}

export function sfx(ctx: Ctx, name: SfxName) {
  ctx.events.push({ type: 'sfx', name });
}

export class GameError extends Error {}

export type ExpSource = 'study' | 'battle' | 'quest' | 'other';

export function gainExp(s: GameState, amount: number, source: ExpSource) {
  amount = Math.max(0, Math.floor(amount));
  if (!amount) return 0;
  s.player.totalExp += amount;
  s.day.expEarned += amount;
  if (source === 'study') s.stats.expFromStudy += amount;
  else if (source === 'battle') s.stats.expFromBattle += amount;
  else if (source === 'quest') s.stats.expFromQuests += amount;
  else s.stats.expFromOther += amount;
  return amount;
}

/**
 * Level scaling for fixed gold rewards (chests, quests, the slot machine,
 * attendance): rewards grow with the player so they stay worth collecting.
 */
export function goldScale(s: GameState) {
  return 1 + levelFromExp(s.player.totalExp) / 20;
}

/** Gold for reaching level `L` (paid for every level gained). */
export function levelUpGold(L: number) {
  return 200 * L + 5 * L * L;
}

/** Adds gold. `applyBonus` applies the LUK/equipment gold bonus. Returns gold actually gained. */
/**
 * Every gold income goes through here: `amount` is the base, paid ×GOLD_INCOME_MULT (100) —
 * `raw` pays it as is (amounts already scaled, like sell prices, or a returned bet).
 */
export function gainGold(s: GameState, amount: number, applyBonus = false, raw = false, catchUp = false) {
  let g = Math.max(0, amount);
  if (applyBonus) g = g * (1 + deriveStats(s).goldBonus / 100);
  // beginner catch-up bonus on earned gold (raw amounts are previews that already include it)
  if (catchUp && !raw) g = g * catchUpGoldMult(s);
  if (!raw) g = g * GOLD_INCOME_MULT;
  g = Math.floor(g);
  if (!g) return 0;
  s.player.gold += g;
  s.stats.goldEarned += g;
  s.day.goldEarned += g;
  return g;
}

/** Spends emeralds (the old gems) — used by the emerald-only summons. */
export function spendGems(s: GameState, amount: number) {
  amount = Math.floor(amount);
  if (amount < 0) throw new GameError('잘못된 개수');
  const have = s.player.gems || 0;
  if (have < amount) throw new GameError(`에메랄드가 부족합니다. (${amount.toLocaleString()}개 필요 · 보유 ${have.toLocaleString()}개)`);
  s.player.gems = have - amount;
  s.stats.gemsSpent = (s.stats.gemsSpent || 0) + amount;
}

export function spendGold(s: GameState, amount: number) {
  amount = Math.floor(amount);
  if (amount < 0) throw new GameError('잘못된 금액');
  if (s.player.gold < amount) throw new GameError('골드가 부족합니다.');
  s.player.gold -= amount;
  s.stats.goldSpent += amount;
  s.day.goldSpent += amount;
}

export function clampVitals(s: GameState) {
  const d = deriveStats(s);
  s.player.hp = Math.max(0, Math.min(d.maxHp, Math.round(s.player.hp)));
  s.player.mp = Math.max(0, Math.min(d.maxMp, Math.round(s.player.mp)));
}

export function healPct(s: GameState, pct: number) {
  const d = deriveStats(s);
  const before = s.player.hp;
  s.player.hp = Math.min(d.maxHp, s.player.hp + Math.round((d.maxHp * pct) / 100));
  s.player.mp = Math.min(d.maxMp, s.player.mp + Math.round((d.maxMp * pct) / 100));
  return s.player.hp - before;
}

export function fullHeal(s: GameState) {
  const d = deriveStats(s);
  s.player.hp = d.maxHp;
  s.player.mp = d.maxMp;
}

// ── Inventory ────────────────────────────────────────────────
/**
 * Plain (non-proxy) view of a possibly drafted value. Scanning a big immer draft
 * array creates a proxy per element, so bulk actions read this snapshot instead
 * and write the result back once.
 */
export function plain<T>(v: T): T {
  return isDraft(v) ? current(v) : v;
}

/**
 * Lookups shared by many `addItem` calls in one action (auto summon, chests…):
 * the codex as a Set and the index of each stackable item, so every grant is O(1)
 * instead of a scan over the whole inventory.
 */
export interface GrantCache {
  discovered: Set<string>;
  stackIdx: Map<string, number> | null;
}

export function grantCache(s: GameState): GrantCache {
  return { discovered: new Set(plain(s.discovered || [])), stackIdx: null };
}

function stackIndex(s: GameState, cache: GrantCache) {
  if (!cache.stackIdx) {
    cache.stackIdx = new Map();
    plain(s.inventory).forEach((e, i) => {
      if (!cache.stackIdx!.has(e.itemId) && isStackable(e.itemId)) cache.stackIdx!.set(e.itemId, i);
    });
  }
  return cache.stackIdx;
}

export function isStackable(itemId: string) {
  const def = getItem(itemId);
  return def.category === 'consumable' || def.category === 'special';
}

/**
 * Adds an item. Cosmetics are unlocked into `ownedCosmetics` (duplicates
 * are converted to gold). Returns a short label for notifications.
 */
export function addItem(s: GameState, itemId: string, qty = 1, ctx?: Ctx, notify = true, cache?: GrantCache): { label: string; converted?: number } {
  const def = getItem(itemId);
  if (!Array.isArray(s.discovered)) s.discovered = [];
  if (cache) {
    if (!cache.discovered.has(itemId)) {
      cache.discovered.add(itemId);
      s.discovered.push(itemId);
    }
  } else if (!s.discovered.includes(itemId)) s.discovered.push(itemId);
  if (def.category === 'character' && def.character) {
    if (s.ownedCharacters.includes(def.character)) {
      const refund = gainGold(s, Math.round(RARITY_INFO[def.rarity].value * 0.5));
      if (ctx && notify) toast(ctx, 'item', '중복 캐릭터 → 골드 변환', `${def.name} → ${refund.toLocaleString()} G`);
      return { label: def.name, converted: refund };
    }
    s.ownedCharacters.push(def.character);
    if (ctx && notify) toast(ctx, 'item', 'NEW CHARACTER!', def.name.replace('캐릭터: ', ''));
    return { label: def.name };
  }
  if (def.category === 'cosmetic') {
    if (s.ownedCosmetics.includes(itemId)) {
      const refund = gainGold(s, Math.round(RARITY_INFO[def.rarity].value * 0.5));
      if (ctx && notify) toast(ctx, 'item', '중복 외형 → 골드 변환', `${def.name} → ${refund.toLocaleString()} G`);
      return { label: def.name, converted: refund };
    }
    s.ownedCosmetics.push(itemId);
    if (ctx && notify) toast(ctx, 'item', 'ITEM ACQUIRED', `${def.name} (외형 해금)`);
    return { label: def.name };
  }
  if (isStackable(itemId)) {
    if (cache) {
      const idx = stackIndex(s, cache);
      const i = idx.get(itemId);
      if (i !== undefined) s.inventory[i].qty += qty;
      else {
        s.inventory.push({ uid: uid('i'), itemId, qty, plus: 0, obtainedAt: ctx?.now ?? Date.now() });
        idx.set(itemId, s.inventory.length - 1);
      }
    } else {
      const ex = s.inventory.find((e) => e.itemId === itemId);
      if (ex) ex.qty += qty;
      else s.inventory.push({ uid: uid('i'), itemId, qty, plus: 0, obtainedAt: ctx?.now ?? Date.now() });
    }
  } else {
    for (let i = 0; i < qty; i++) {
      s.inventory.push({ uid: uid('i'), itemId, qty: 1, plus: 0, obtainedAt: ctx?.now ?? Date.now() });
    }
  }
  const label = qty > 1 ? `${def.name} ×${qty}` : def.name;
  if (ctx && notify) toast(ctx, 'item', 'ITEM ACQUIRED', label);
  return { label };
}

export function findEntry(s: GameState, uidOrItem: string): InventoryEntry | undefined {
  return s.inventory.find((e) => e.uid === uidOrItem) ?? s.inventory.find((e) => e.itemId === uidOrItem);
}

export function countItem(s: GameState, itemId: string) {
  return s.inventory.filter((e) => e.itemId === itemId).reduce((a, e) => a + e.qty, 0);
}

export function isEquipped(s: GameState, entryUid: string) {
  return Object.values(s.player.equipment).includes(entryUid);
}

/** Removes qty of an inventory entry (by uid). */
export function removeEntry(s: GameState, entryUid: string, qty = 1) {
  const idx = s.inventory.findIndex((e) => e.uid === entryUid);
  if (idx < 0) throw new GameError('아이템을 찾을 수 없습니다.');
  const e = s.inventory[idx];
  if (e.qty < qty) throw new GameError('수량이 부족합니다.');
  e.qty -= qty;
  if (e.qty <= 0) {
    const runes = e.runes?.length ? [...e.runes] : null;
    s.inventory.splice(idx, 1);
    for (const k of Object.keys(s.player.equipment) as (keyof typeof s.player.equipment)[]) {
      if (s.player.equipment[k] === entryUid) s.player.equipment[k] = null;
    }
    if (runes) returnRunes(s, runes);
  }
}

/** Runes socketed into gear that leaves the bag go back into the bag (gems are never lost). */
function returnRunes(s: GameState, runes: string[]) {
  for (const id of runes) addItem(s, id, 1, undefined, false);
}

/**
 * Removes many entries in one pass (uid → quantity). Much faster than calling
 * `removeEntry` in a loop on a big inventory (each call scans and splices).
 */
export function removeEntries(s: GameState, take: Map<string, number>) {
  if (!take.size) return;
  const out: InventoryEntry[] = [];
  const gone = new Set<string>();
  const runes: string[] = [];
  let found = 0;
  for (const e of plain(s.inventory)) {
    const q = take.get(e.uid);
    if (q === undefined) {
      out.push(e);
      continue;
    }
    found++;
    if (e.qty < q) throw new GameError('수량이 부족합니다.');
    if (e.qty > q) out.push({ ...e, qty: e.qty - q });
    else {
      gone.add(e.uid);
      if (e.runes?.length) runes.push(...e.runes);
    }
  }
  if (found !== take.size) throw new GameError('아이템을 찾을 수 없습니다.');
  // runes of removed gear go back into the bag (built into the new list: its entries are plain / frozen)
  if (runes.length) {
    const idx = new Map<string, number>();
    out.forEach((e, i) => {
      if (!idx.has(e.itemId) && isStackable(e.itemId)) idx.set(e.itemId, i);
    });
    for (const id of runes) {
      const i = idx.get(id);
      if (i !== undefined) out[i] = { ...out[i], qty: out[i].qty + 1 };
      else {
        out.push({ uid: uid('i'), itemId: id, qty: 1, plus: 0, obtainedAt: Date.now() });
        idx.set(id, out.length - 1);
      }
      if (!s.discovered.includes(id)) s.discovered.push(id);
    }
  }
  s.inventory = out;
  if (gone.size) {
    for (const k of Object.keys(s.player.equipment) as (keyof typeof s.player.equipment)[]) {
      const u = s.player.equipment[k];
      if (u && gone.has(u)) s.player.equipment[k] = null;
    }
  }
}

export function recordMonsterSeen(s: GameState, id: string, level: number, now: number) {
  const r = (s.monsters[id] ||= { seen: 0, defeated: 0 });
  r.seen++;
  r.maxLevel = Math.max(r.maxLevel || 0, level);
  if (!r.firstAt) r.firstAt = now;
}
