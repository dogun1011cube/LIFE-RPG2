// ─────────────────────────────────────────────────────────────
// DIVINE FUSION (디바인 합성)
// One of EVERY Universal Secret piece of a slot → the Divine piece of that slot:
//   무기 15종 · 투구 4종 · 갑옷 4종 · 장갑 4종 · 신발 4종 · 장신구 6종.
// Free. Equipped / locked / invested parts are allowed (the UI asks first):
//   · the best-invested copy of each part is used (highest ★, then +, runes);
//   · the Divine piece keeps the highest + / ★ / extra sockets of its parts;
//   · runes in the parts go back into the bag;
//   · if a part was equipped, the Divine piece is equipped in its place.
// ─────────────────────────────────────────────────────────────
import { divineItemOf, divineParts } from '../data/divine';
import { getItem, RARITY_INFO } from '../data/items';
import type { Ctx } from './core';
import { clampVitals, GameError, plain, removeEntries, sfx, toast } from './core';
import { uid as makeUid } from './rng';
import { extraRuneSockets } from './runes';
import type { EquipPosition, EquipSlot, GameState, InventoryEntry } from './types';
import { EQUIP_POSITIONS } from './types';

export interface DivinePart {
  itemId: string;
  /** Copies owned. */
  owned: number;
  /** The copy the fusion would use. */
  pick?: InventoryEntry;
  /** Where the picked copy is equipped, if it is. */
  equippedAt?: EquipPosition;
}

export interface DivineCheck {
  slot: EquipSlot;
  /** Id of the Divine piece this slot makes. */
  itemId: string;
  parts: DivinePart[];
  /** How many different parts are still missing. */
  missing: number;
  ok: boolean;
  reason?: string;
  /** Picked copies that are equipped / locked / carry upgrades or runes (the UI warns). */
  equippedCount: number;
  lockedCount: number;
  investedCount: number;
  /** What the Divine piece will keep. */
  plus: number;
  star: number;
  runeSlots: number;
  runesBack: number;
}

/** How much a copy is worth keeping (the fusion uses the most invested copy). */
const investScore = (e: InventoryEntry, equipped: boolean) => (e.star ?? 0) * 1e9 + e.plus * 1e6 + (e.runes?.length ?? 0) * 1e4 + extraRuneSockets(e) * 1e2 + (equipped ? 10 : 0) + (e.locked ? 1 : 0);

export function checkDivine(s: GameState, slot: EquipSlot): DivineCheck {
  const target = divineItemOf(slot);
  const parts = divineParts(slot);
  const want = new Set(parts.map((p) => p.id));
  const posOf = new Map<string, EquipPosition>();
  for (const p of EQUIP_POSITIONS) {
    const u = s.player.equipment[p];
    if (u) posOf.set(u, p);
  }
  const byId = new Map<string, InventoryEntry[]>();
  for (const e of plain(s.inventory)) if (want.has(e.itemId)) (byId.get(e.itemId) ?? byId.set(e.itemId, []).get(e.itemId)!).push(e);
  const out: DivinePart[] = parts.map((d) => {
    const list = byId.get(d.id) ?? [];
    const pick = list.reduce<InventoryEntry | undefined>((b, e) => (!b || investScore(e, posOf.has(e.uid)) > investScore(b, posOf.has(b.uid)) ? e : b), undefined);
    return { itemId: d.id, owned: list.length, pick, equippedAt: pick ? posOf.get(pick.uid) : undefined };
  });
  const picks = out.map((p) => p.pick).filter((e): e is InventoryEntry => !!e);
  const missing = out.length - picks.length;
  const chk: DivineCheck = {
    slot,
    itemId: target.id,
    parts: out,
    missing,
    ok: missing === 0,
    equippedCount: out.filter((p) => p.equippedAt).length,
    lockedCount: picks.filter((e) => e.locked).length,
    investedCount: picks.filter((e) => e.plus > 0 || e.star || e.runes?.length || e.runeSlots).length,
    plus: picks.reduce((a, e) => Math.max(a, e.plus), 0),
    star: picks.reduce((a, e) => Math.max(a, e.star ?? 0), 0),
    runeSlots: picks.reduce((a, e) => Math.max(a, extraRuneSockets(e)), 0),
    runesBack: picks.reduce((a, e) => a + (e.runes?.length ?? 0), 0),
  };
  if (missing) chk.reason = `${RARITY_INFO.universal.ko} ${parts.length}종 중 ${missing}종이 부족해요.`;
  return chk;
}

export interface DivineResult {
  uid: string;
  itemId: string;
  plus: number;
  star: number;
  equippedAt?: EquipPosition;
  consumed: number;
}

/** Fuses every Universal Secret piece of a slot into its Divine piece. */
export function fuseDivine(s: GameState, ctx: Ctx, slot: EquipSlot): DivineResult {
  const chk = checkDivine(s, slot);
  if (!chk.ok) throw new GameError(chk.reason ?? '재료가 부족해요.');
  const picks = chk.parts.map((p) => p.pick!);
  // Free the equipment slots the parts were in (the first one gets the Divine piece).
  const freed = chk.parts.map((p) => p.equippedAt).filter((p): p is EquipPosition => !!p);
  for (const p of freed) s.player.equipment[p] = null;
  removeEntries(s, new Map(picks.map((e) => [e.uid, 1])));
  const uid = makeUid('i');
  const entry: InventoryEntry = { uid, itemId: chk.itemId, qty: 1, plus: chk.plus, obtainedAt: ctx.now, locked: true };
  if (chk.star) entry.star = chk.star;
  if (chk.runeSlots) entry.runeSlots = chk.runeSlots;
  s.inventory.push(entry);
  if (!s.discovered.includes(chk.itemId)) s.discovered.push(chk.itemId);
  const equippedAt = freed[0];
  if (equippedAt) s.player.equipment[equippedAt] = uid;
  clampVitals(s);
  s.stats.synthesized += 1;
  const item = getItem(chk.itemId);
  toast(ctx, 'item', 'DIVINE FUSION', `${item.name}${chk.plus ? ' +' + chk.plus : ''} (${RARITY_INFO.divine.ko})${equippedAt ? ' — 바로 장착했어요' : ''}`);
  sfx(ctx, 'godDescend');
  return { uid, itemId: chk.itemId, plus: chk.plus, star: chk.star, equippedAt, consumed: picks.length };
}

/** Whether any Divine fusion is ready (for a badge). */
export function divineReady(s: GameState, slots: EquipSlot[]): EquipSlot[] {
  return slots.filter((slot) => checkDivine(s, slot).ok);
}
