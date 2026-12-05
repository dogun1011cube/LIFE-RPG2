import { ATK_INFO, CHARACTERS, FORM_IDS, getCharacter, WITCH } from '../data/characters';
import { STAGE_MAX } from '../data/evolution';
import { getItem, ITEMS } from '../data/items';
import { FLOOR_BOSSES, MONSTERS } from '../data/monsters';
import { AWAKEN_MAX, PET_SLOT_MAX, RUNE_EXTRA_MAX, RUNE_KINDS, RUNE_TIERS, runeId, STAR_MAX } from '../data/gems';
import { ELEMENTAL_MAX_RARITY, ELEMENTAL_PETS, GOD_FUSION } from '../data/pets';
import type { Ctx } from './core';
import { fullHeal, toast } from './core';
import { MAX_PLUS } from './inventory';
import { addPet } from './pets';
import { expForLevel } from './progression';
import { uid as makeUid } from './rng';
import { runeSockets } from './runes';
import type { EquipPosition, GameState, InventoryEntry } from './types';
import { RARITIES, TOP_RARITY } from './types';

// ─────────────────────────────────────────────────────────────
// Admin tools (UID 10000001 only — the check lives in the online layer).
// "Max out" raises everything to the top without deleting anything:
// study records, quests and history are left exactly as they were, and
// the caller stores a snapshot of the previous state first.
// ─────────────────────────────────────────────────────────────

export const ADMIN_MAX_LEVEL = 999;
export const ADMIN_MAX_GOLD = 999_999_999_999; // gold prices are ×1000 now
export const ADMIN_MAX_GEMS = 999_999; // emeralds
export const ADMIN_MAX_DIAMONDS = 9_999;

export function adminMaxOut(s: GameState, ctx: Ctx) {
  // level & gold
  s.player.totalExp = Math.max(s.player.totalExp, expForLevel(ADMIN_MAX_LEVEL));
  s.player.gold = Math.max(s.player.gold, ADMIN_MAX_GOLD);
  s.player.gems = Math.max(s.player.gems ?? 0, ADMIN_MAX_GEMS);
  s.player.diamonds = Math.max(s.player.diamonds ?? 0, ADMIN_MAX_DIAMONDS);
  s.player.adminMaxed = true;
  // tower & bosses → every unlock stage and seal is open
  s.tower.highestCleared = Math.max(s.tower.highestCleared, 100);
  s.tower.currentFloor = Math.max(s.tower.currentFloor, s.tower.highestCleared + 1);
  for (const id of Object.values(FLOOR_BOSSES)) if (!s.stats.bossesDefeated.includes(id)) s.stats.bossesDefeated.push(id);
  for (const m of MONSTERS) if (m.boss && !s.stats.bossesDefeated.includes(m.id)) s.stats.bossesDefeated.push(m.id);
  // characters, cosmetics, codex
  // every hero at Legendary (kept — nothing is deleted), plus the chaos witch with all five forms
  for (const c of CHARACTERS) if (!s.ownedCharacters.includes(c.id)) s.ownedCharacters.push(c.id);
  if (!s.charStage) s.charStage = {};
  for (const c of CHARACTERS) s.charStage[c.id] = STAGE_MAX;
  for (const id of [WITCH.id, ...FORM_IDS]) if (!s.ownedCharacters.includes(id)) s.ownedCharacters.push(id);
  s.player.activeCharacter = WITCH.id;
  for (const it of ITEMS) {
    if (it.category === 'cosmetic' && !s.ownedCosmetics.includes(it.id)) s.ownedCosmetics.push(it.id);
    if (!s.discovered.includes(it.id)) s.discovered.push(it.id);
  }
  // a full set of top-grade (Universal Secret) gear at +10 ★5 with every rune socket
  // (extra sockets too) holding a tier-V rune (added, never replacing what is owned)
  const topOf = (slot: string, pred: (i: (typeof ITEMS)[number]) => boolean = () => true) =>
    ITEMS.filter((i) => i.category === 'equipment' && i.slot === slot && !i.unique && pred(i)).sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || (b.level ?? 0) - (a.level ?? 0))[0];
  const phys = ATK_INFO[getCharacter(s.player.activeCharacter).type].stat === 'atk';
  const weapon = topOf('weapon', (i) => (phys ? (i.stats?.atk ?? 0) >= (i.stats?.matk ?? 0) : (i.stats?.matk ?? 0) > (i.stats?.atk ?? 0)));
  const set: [EquipPosition, string | undefined][] = [
    ['weapon', weapon?.id],
    ['helmet', topOf('helmet')?.id],
    ['armor', topOf('armor')?.id],
    ['gloves', topOf('gloves')?.id],
    ['boots', topOf('boots')?.id],
    ['acc1', topOf('accessory')?.id],
    ['acc2', ITEMS.filter((i) => i.slot === 'accessory' && i.rarity === TOP_RARITY && i.id !== topOf('accessory')?.id)[0]?.id ?? topOf('accessory')?.id],
  ];
  let r = 0;
  for (const [pos, itemId] of set) {
    if (!itemId) continue;
    const uid = makeUid('adm');
    const entry: InventoryEntry = { uid, itemId, qty: 1, plus: MAX_PLUS, star: STAR_MAX, runeSlots: RUNE_EXTRA_MAX, obtainedAt: ctx.now, locked: true };
    // every rune kind shows up across the set (sockets are filled in turn)
    entry.runes = Array.from({ length: runeSockets(getItem(itemId), entry) }, () => runeId(RUNE_KINDS[r++ % RUNE_KINDS.length].id, RUNE_TIERS));
    s.inventory.push(entry);
    s.player.equipment[pos] = uid;
  }
  // pets, all fully awakened: GOD leads with the Universal Secret Angel & Devil in
  // both bought party slots, plus an Ultra S of every spirit
  const god = addPet(s, ctx, GOD_FUSION.result, GOD_FUSION.rarity, AWAKEN_MAX);
  const angel = addPet(s, ctx, 'angel', TOP_RARITY, AWAKEN_MAX);
  const devil = addPet(s, ctx, 'devil', TOP_RARITY, AWAKEN_MAX);
  for (const k of ELEMENTAL_PETS) addPet(s, ctx, k, ELEMENTAL_MAX_RARITY, AWAKEN_MAX);
  for (const p of [god, angel, devil]) p.locked = true;
  s.player.petSlots = PET_SLOT_MAX;
  s.player.activePet = god.uid;
  s.player.subPets = [angel.uid, devil.uid].slice(0, PET_SLOT_MAX);
  s.player.godFusionOpen = true;
  // full vitals, everything announced already
  fullHeal(s);
  s.rankSeen = 'SSS';
  s.stageSeen = 'SSS';
  toast(ctx, 'rank', 'ADMIN', '모든 것이 최대치가 되었습니다!');
}
