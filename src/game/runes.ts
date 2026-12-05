// ─────────────────────────────────────────────────────────────
// Runes (룬 각인): gem-shop items socketed into equipment.
//   • Legendary+ gear has 1–3 sockets (RUNE_SOCKETS); each rune adds a stat.
//   • Runes come out again for free, and come back to the bag whenever the
//     gear leaves it (sold, …) — gems are never lost.
//   • 3 runes of one kind and tier → 1 rune of the next tier (up to V).
//   • Socket stones open extra sockets on any gear (up to RUNE_EXTRA_MAX).
//   • Transcend stones raise +10 gear to ★1 … ★STAR_MAX (base stats up).
// ─────────────────────────────────────────────────────────────
import { getItem } from '../data/items';
import { RUNE_EXTRA_MAX, RUNE_MERGE_COUNT, RUNE_ROMAN, RUNE_SOCKET_STONE, RUNE_SOCKETS, RUNE_TIERS, runeId, runeStats, STAR_MAX, STAR_STONE, starCost } from '../data/gems';
import type { Ctx } from './core';
import { addItem, clampVitals, GameError, removeEntry, sfx, toast } from './core';
import type { GameState, InventoryEntry, ItemDef, StatBlock } from './types';

/** Rune sockets that come with the grade (0 for other items and low grades). */
export function baseRuneSockets(def: ItemDef): number {
  return def.category === 'equipment' ? RUNE_SOCKETS[def.rarity] ?? 0 : 0;
}

/** Extra sockets opened with socket stones (clamped). */
export function extraRuneSockets(e?: Pick<InventoryEntry, 'runeSlots'> | null): number {
  return Math.max(0, Math.min(RUNE_EXTRA_MAX, Math.floor(e?.runeSlots ?? 0) || 0));
}

/** Rune sockets of a piece of equipment: by grade + opened with socket stones. */
export function runeSockets(def: ItemDef, e?: Pick<InventoryEntry, 'runeSlots'> | null): number {
  return def.category === 'equipment' ? baseRuneSockets(def) + extraRuneSockets(e) : 0;
}

/** Gear with gem-shop work in it (runes, opened sockets, ★) — kept out of synthesis. */
export function isInvested(e: Pick<InventoryEntry, 'runes' | 'runeSlots' | 'star'>): boolean {
  return !!(e.runes?.length || e.runeSlots || e.star);
}

/** Transcendence ★ of an entry (clamped). */
export function starOf(e?: Pick<InventoryEntry, 'star'> | null): number {
  return Math.max(0, Math.min(STAR_MAX, Math.floor(e?.star ?? 0) || 0));
}

function countOf(s: GameState, itemId: string) {
  let n = 0;
  for (const e of s.inventory) if (e.itemId === itemId) n += e.qty;
  return n;
}

/** Spends `n` stacked items (they are stackable, so one stack). */
function spend(s: GameState, itemId: string, n: number) {
  const st = s.inventory.find((e) => e.itemId === itemId);
  if (!st || st.qty < n) throw new GameError('재료가 부족합니다.');
  removeEntry(s, st.uid, n);
}

/** Locks a piece of gear; returns true if it was unlocked before. */
function autoLock(g: InventoryEntry) {
  const was = !g.locked;
  g.locked = true;
  return was;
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
  if (def.category !== 'equipment') throw new GameError('장비에만 룬을 끼울 수 있어요.');
  const sockets = runeSockets(def, gear);
  if (!sockets) throw new GameError('룬 칸이 없어요. 전설 등급 이상 장비를 쓰거나 룬 칸 확장석으로 칸을 뚫어 주세요.');
  if ((gear.runes?.length ?? 0) >= sockets) throw new GameError('빈 룬 칸이 없어요. 먼저 끼운 룬을 빼 주세요.');
  const rune = getItem(runeItemId);
  if (!rune.rune) throw new GameError('룬이 아닙니다.');
  const stack = s.inventory.find((e) => e.itemId === runeItemId);
  if (!stack) throw new GameError('가방에 그 룬이 없어요.');
  removeEntry(s, stack.uid, 1);
  const g = gearEntry(s, gearUid);
  g.runes = [...(g.runes ?? []), runeItemId];
  const locked = autoLock(g);
  clampVitals(s);
  toast(ctx, 'item', 'RUNE', `${def.name}에 ${rune.name} 각인!${locked ? ' (장비 자동 잠금)' : ''}`);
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

// ── Rune socket stones (룬 칸 확장) ─────────────────────────
/** Why a socket can't be opened on this gear right now (null = it can). */
export function socketBlocker(s: GameState, e: InventoryEntry): string | null {
  if (getItem(e.itemId).category !== 'equipment') return '장비에만 룬 칸을 뚫을 수 있어요.';
  if (extraRuneSockets(e) >= RUNE_EXTRA_MAX) return `이미 룬 칸을 최대(+${RUNE_EXTRA_MAX}칸)까지 뚫었어요.`;
  if (!countOf(s, RUNE_SOCKET_STONE)) return '룬 칸 확장석이 없어요. 상점 → EMERALD에서 에메랄드로 살 수 있어요.';
  return null;
}

/** Spends one socket stone: the gear gets one more rune socket (and is locked). */
export function addRuneSocket(s: GameState, ctx: Ctx, gearUid: string) {
  const why = socketBlocker(s, gearEntry(s, gearUid));
  if (why) throw new GameError(why);
  spend(s, RUNE_SOCKET_STONE, 1);
  const g = gearEntry(s, gearUid);
  g.runeSlots = extraRuneSockets(g) + 1;
  const locked = autoLock(g);
  s.stats.socketsAdded += 1;
  s.stats.itemsUsed += 1;
  toast(ctx, 'item', 'SOCKET+', `${getItem(g.itemId).name} 룬 칸 ${runeSockets(getItem(g.itemId), g)}칸!${locked ? ' (장비 자동 잠금)' : ''}`);
  sfx(ctx, 'upgradeOk');
}

// ── Transcendence (초월 강화) ────────────────────────────────
/** Why this gear can't be transcended right now (null = it can). */
export function transcendBlocker(s: GameState, e: InventoryEntry, maxPlus: number): string | null {
  if (getItem(e.itemId).category !== 'equipment') return '장비만 초월 강화할 수 있어요.';
  const star = starOf(e);
  if (star >= STAR_MAX) return `이미 최고 초월 단계(★${STAR_MAX})예요.`;
  if (e.plus < maxPlus) return `+${maxPlus}까지 강화한 장비만 초월 강화할 수 있어요. (지금 +${e.plus})`;
  const need = starCost(star + 1);
  const have = countOf(s, STAR_STONE);
  if (have < need) return `초월석이 부족해요. (★${star + 1}: ${need}개 필요 · 보유 ${have}개) 상점 → EMERALD에서 에메랄드로 살 수 있어요.`;
  return null;
}

/** Spends transcend stones: the gear goes one ★ up (never fails) and is locked. Returns the new ★. */
export function transcendItem(s: GameState, ctx: Ctx, gearUid: string, maxPlus: number): number {
  const why = transcendBlocker(s, gearEntry(s, gearUid), maxPlus);
  if (why) throw new GameError(why);
  const next = starOf(gearEntry(s, gearUid)) + 1;
  spend(s, STAR_STONE, starCost(next));
  const g = gearEntry(s, gearUid);
  g.star = next;
  const locked = autoLock(g);
  s.stats.transcends += 1;
  s.stats.itemsUsed += starCost(next);
  clampVitals(s);
  toast(ctx, 'item', 'TRANSCEND!', `${getItem(g.itemId).name} +${g.plus} ★${next}${locked ? ' (장비 자동 잠금)' : ''}`);
  sfx(ctx, next >= STAR_MAX ? 'gachaLegend' : 'upgradeOk');
  return next;
}
