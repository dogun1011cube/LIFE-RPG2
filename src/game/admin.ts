import { ATK_INFO, CHARACTERS, getCharacter } from '../data/characters';
import { ITEMS } from '../data/items';
import { FLOOR_BOSSES, MONSTERS } from '../data/monsters';
import { ELEMENTAL_MAX_RARITY, ELEMENTAL_PETS } from '../data/pets';
import type { Ctx } from './core';
import { fullHeal, staminaMax, toast } from './core';
import { addPet } from './pets';
import { expForLevel } from './progression';
import { uid as makeUid } from './rng';
import type { EquipPosition, GameState } from './types';
import { RARITIES, TOP_RARITY } from './types';

// ─────────────────────────────────────────────────────────────
// Admin tools (UID 10000001 only — the check lives in the online layer).
// "Max out" raises everything to the top without deleting anything:
// study records, quests and history are left exactly as they were, and
// the caller stores a snapshot of the previous state first.
// ─────────────────────────────────────────────────────────────

export const ADMIN_MAX_LEVEL = 999;
export const ADMIN_MAX_GOLD = 999_999_999;

export function adminMaxOut(s: GameState, ctx: Ctx) {
  // level & gold
  s.player.totalExp = Math.max(s.player.totalExp, expForLevel(ADMIN_MAX_LEVEL));
  s.player.gold = Math.max(s.player.gold, ADMIN_MAX_GOLD);
  s.player.adminMaxed = true;
  // tower & bosses → every unlock stage and seal is open
  s.tower.highestCleared = Math.max(s.tower.highestCleared, 100);
  s.tower.currentFloor = Math.max(s.tower.currentFloor, s.tower.highestCleared + 1);
  for (const id of Object.values(FLOOR_BOSSES)) if (!s.stats.bossesDefeated.includes(id)) s.stats.bossesDefeated.push(id);
  for (const m of MONSTERS) if (m.boss && !s.stats.bossesDefeated.includes(m.id)) s.stats.bossesDefeated.push(m.id);
  // characters, cosmetics, codex
  for (const c of CHARACTERS) if (!s.ownedCharacters.includes(c.id)) s.ownedCharacters.push(c.id);
  for (const it of ITEMS) {
    if (it.category === 'cosmetic' && !s.ownedCosmetics.includes(it.id)) s.ownedCosmetics.push(it.id);
    if (!s.discovered.includes(it.id)) s.discovered.push(it.id);
  }
  // a full set of top-grade (Universal Secret) gear at +10 (added, never replacing what is owned)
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
  for (const [pos, itemId] of set) {
    if (!itemId) continue;
    const uid = makeUid('adm');
    s.inventory.push({ uid, itemId, qty: 1, plus: 10, obtainedAt: ctx.now, locked: true });
    s.player.equipment[pos] = uid;
  }
  // pets: Universal Secret Angel & Devil + an Ultra S of every spirit; the Angel joins
  const angel = addPet(s, ctx, 'angel', TOP_RARITY);
  addPet(s, ctx, 'devil', TOP_RARITY);
  for (const k of ELEMENTAL_PETS) addPet(s, ctx, k, ELEMENTAL_MAX_RARITY);
  s.player.activePet = angel.uid;
  angel.locked = true;
  // full vitals & stamina, everything announced already
  fullHeal(s);
  s.player.stamina = Math.max(s.player.stamina, staminaMax(s));
  s.rankSeen = 'SSS';
  s.stageSeen = 'SSS';
  toast(ctx, 'rank', 'ADMIN', '모든 것이 최대치가 되었습니다!');
}
