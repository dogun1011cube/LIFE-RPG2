// ─────────────────────────────────────────────────────────────
// Runes (룬 각인): gem-shop items socketed into equipment.
//   • Legendary+ gear has 1–3 sockets (RUNE_SOCKETS); each rune adds a stat.
//   • Runes come out again for free, and come back to the bag whenever the
//     gear leaves it (sold, …) — gems are never lost.
//   • 3 runes of one kind and tier → 1 rune of the next tier (up to V).
// ─────────────────────────────────────────────────────────────
import { getItem } from '../data/items';
import { RUNE_MERGE_COUNT, RUNE_ROMAN, RUNE_SOCKETS, RUNE_TIERS, runeId, runeStats } from '../data/gems';
import type { Ctx } from './core';
import { addItem, clampVitals, GameError, removeEntry, sfx, toast } from './core';
import type { GameState, InventoryEntry, ItemDef, StatBlock } from './types';

/** Rune sockets of a piece of equipment (0 for other items and low grades). */
export function runeSockets(def: ItemDef): number {
  return def.category === 'equipment' ? RUNE_SOCKETS[def.rarity] ?? 0 : 0;
}

/** Summed stats of the runes socketed into one entry. */
export function entryRuneStats(e: Pick<InventoryEntry, 'runes'>): StatBlock {
  const out: StatBlock = {};
  for (const id of e.runes ?? []) for (const [k, v] of Object.entries(runeStats(getItem(id))) as [keyof StatBlock, number][]) out[k] = Math.round(((out[k] || 0) + v) * 10) / 10;
  return out;
}

/** Rune stacks in the bag (one entry per rune kind and tier), best tier first. */
export function ownedRunes(s: GameState): InventoryEntry[] {
  return s.inventory.filter((e) => getItem(e.itemId).rune).sort((a, b) => getItem(b.itemId).rune!.tier - getItem(a.itemId).rune!.tier || (a.itemId < b.itemId ? -1 : 1));
}

function gearEntry(s: GameState, uid: string) {
  const e = s.inventory.find((x) => x.uid === uid);
  if (!e) throw new GameError('장비를 찾을 수 없습니다.');
  return e;
}

/**
 * Socket a rune from the bag into a piece of equipment. The gear gets locked
 * (so it isn't sold or used in synthesis by accident).
 */
export function socketRune(s: GameState, ctx: Ctx, gearUid: string, runeItemId: string) {
  const gear = gearEntry(s, gearUid);
  const def = getItem(gear.itemId);
  const sockets = runeSockets(def);
  if (!sockets) throw new GameError('전설 등급 이상 장비에만 룬을 끼울 수 있어요.');
  if ((gear.runes?.length ?? 0) >= sockets) throw new GameError('빈 룬 칸이 없어요. 먼저 끼운 룬을 빼 주세요.');
  const rune = getItem(runeItemId);
  if (!rune.rune) throw new GameError('룬이 아닙니다.');
  const stack = s.inventory.find((e) => e.itemId === runeItemId);
  if (!stack) throw new GameError('가방에 그 룬이 없어요.');
  removeEntry(s, stack.uid, 1);
  const g = gearEntry(s, gearUid);
  g.runes = [...(g.runes ?? []), runeItemId];
  const autoLock = !g.locked;
  g.locked = true;
  clampVitals(s);
  toast(ctx, 'item', 'RUNE', `${def.name}에 ${rune.name} 각인!${autoLock ? ' (장비 자동 잠금)' : ''}`);
  sfx(ctx, 'upgradeOk');
}

/** Takes the rune in socket `index` out of a piece of equipment (free) and puts it back in the bag. */
export function unsocketRune(s: GameState, ctx: Ctx, gearUid: string, index: number) {
  const gear = gearEntry(s, gearUid);
  const id = gear.runes?.[index];
  if (!id) throw new GameError('그 칸에는 룬이 없어요.');
  const rest = gear.runes!.filter((_, i) => i !== index);
  if (rest.length) gear.runes = rest;
  else delete gear.runes;
  addItem(s, id, 1, ctx, false);
  clampVitals(s);
  toast(ctx, 'item', 'RUNE', `${getItem(id).name}을(를) 뺐어요. (가방으로)`);
  sfx(ctx, 'cancel');
}

/** How many merges "merge all" would do for this rune kind, starting at its tier (chained upward). */
export function runeMergePreview(s: GameState, runeItemId: string): number {
  const r = getItem(runeItemId).rune;
  if (!r) return 0;
  let carry = 0;
  let total = 0;
  for (let t = r.tier; t < RUNE_TIERS; t++) {
    const have = s.inventory.find((e) => e.itemId === runeId(r.kind, t))?.qty ?? 0;
    const n = Math.floor((have + carry) / RUNE_MERGE_COUNT);
    total += n;
    carry = n;
  }
  return total;
}

/**
 * 3 runes of one kind and tier → 1 of the next tier. With `all`, merges every
 * trio of this kind from its tier up, chaining (I → II → … → V).
 * Returns the runes made, highest tier first: [itemId, count][].
 */
export function mergeRunes(s: GameState, ctx: Ctx, runeItemId: string, all = false): [string, number][] {
  const def = getItem(runeItemId);
  const r = def.rune;
  if (!r) throw new GameError('룬이 아닙니다.');
  if (r.tier >= RUNE_TIERS) throw new GameError('이미 최고 단계(V) 룬이에요.');
  const made: [string, number][] = [];
  let merges = 0;
  for (let t = r.tier; t < RUNE_TIERS; t++) {
    const stack = s.inventory.find((e) => e.itemId === runeId(r.kind, t));
    const n = stack ? Math.floor(stack.qty / RUNE_MERGE_COUNT) : 0;
    const take = all ? n : Math.min(n, 1);
    if (!take) break;
    removeEntry(s, stack!.uid, take * RUNE_MERGE_COUNT);
    addItem(s, runeId(r.kind, t + 1), take, ctx, false);
    made.unshift([runeId(r.kind, t + 1), take]);
    merges += take;
    if (!all) break;
  }
  if (!merges) throw new GameError(`같은 룬 ${RUNE_MERGE_COUNT}개가 필요해요.`);
  s.stats.runeMerges += merges;
  const [bestId] = made[0];
  const best = getItem(bestId);
  toast(ctx, 'item', merges > 1 ? `RUNE MERGE ×${merges}` : 'RUNE MERGE', `${def.name.replace(/ [IV]+$/, '')} → 최고 ${RUNE_ROMAN[best.rune!.tier - 1]}단계`);
  sfx(ctx, best.rune!.tier >= 4 ? 'gachaLegend' : 'gachaRare');
  return made;
}
