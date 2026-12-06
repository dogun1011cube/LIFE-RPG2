import { getItem } from '../data/items';
import { getCharacter, HERO_HP_MULT } from '../data/characters';
import { charStatMult, effectiveStage, stageBonus } from '../data/evolution';
import { computeRank, computeUnlockStage } from '../data/ranks';
import { STUDY_SECONDS_PER_TRAINING_POINT } from '../data/subjects';
import { weaponPassive } from '../data/weapons';
import { armorSetBonuses } from '../data/armor';
import { accessoryPassive } from '../data/accessories';
import { petPassive } from '../data/pets';
import { runeStats, STAR_MAX, STAR_STAT } from '../data/gems';
import type { ItemDef } from './types';
import type { DerivedStats, GameState, RankId, StatBlock, StatKey } from './types';
import { EQUIP_POSITIONS, STAT_KEYS } from './types';

// ─────────────────────────────────────────────────────────────
// EXP curve
// Cumulative EXP needed to reach level L:  25 × (L−1)^1.85
//   Lv 2  ≈ 25 EXP   (25 min of study)
//   Lv 5  ≈ 330 EXP  (~5.5 h)
//   Lv 10 ≈ 1,460    (~24 h)
//   Lv 20 ≈ 5,800    (~95 h)
//   Lv 30 ≈ 12,800
//   Lv 50 ≈ 33,500
// ─────────────────────────────────────────────────────────────
// No level cap.
export const ATK_PER_LEVEL = 10;

export function expForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(25 * Math.pow(level - 1, 1.85));
}

/** Inverse of expForLevel (closed form + correction for rounding) — works for any level. */
export function levelFromExp(totalExp: number): number {
  if (!(totalExp > 0)) return 1;
  let lv = Math.max(1, Math.floor(1 + Math.pow(totalExp / 25, 1 / 1.85)));
  while (lv > 1 && expForLevel(lv) > totalExp) lv--;
  while (expForLevel(lv + 1) <= totalExp) lv++;
  return lv;
}

export function levelProgress(totalExp: number) {
  const level = levelFromExp(totalExp);
  const cur = expForLevel(level);
  const next = expForLevel(level + 1);
  const into = totalExp - cur;
  const need = Math.max(1, next - cur);
  return { level, into, need, pct: Math.min(1, into / need), next };
}

// ─────────────────────────────────────────────────────────────
// Stats
// ─────────────────────────────────────────────────────────────
export function baseStatsForLevel(level: number): Record<StatKey, number> {
  const v = 4 + level;
  return { str: v, int: v, dex: v, luk: v };
}

/** Training stats: every 2h studied in a subject → +1 to its stat. */
export function trainingStats(state: GameState): Record<StatKey, number> {
  const out: Record<StatKey, number> = { str: 0, int: 0, dex: 0, luk: 0 };
  const totals = subjectTotals(state);
  for (const [name, sec] of Object.entries(totals)) {
    const def = state.subjects.find((s) => s.name === name);
    const stat = def?.stat ?? 'int';
    out[stat] += Math.floor(sec / STUDY_SECONDS_PER_TRAINING_POINT);
  }
  return out;
}

export function subjectTotals(state: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of state.study) out[r.subject] = (out[r.subject] || 0) + r.seconds;
  return out;
}

/** Equipment stats at +plus and ★star (each + is +10%, each ★ is +STAR_STAT of the base). */
export function scaledStats(stats: StatBlock | undefined, plus: number, star = 0): StatBlock {
  if (!stats) return {};
  const mult = 1 + plus * 0.1 + Math.max(0, Math.min(STAR_MAX, star || 0)) * STAR_STAT;
  const out: StatBlock = {};
  for (const [k, v] of Object.entries(stats) as [keyof StatBlock, number][]) {
    out[k] = v > 0 ? Math.round(v * mult) : v;
  }
  return out;
}

/** Item definitions of every equipped piece. */
export function equippedDefs(state: GameState): ItemDef[] {
  const out: ItemDef[] = [];
  for (const pos of EQUIP_POSITIONS) {
    const uid = state.player.equipment[pos];
    if (!uid) continue;
    const entry = state.inventory.find((e) => e.uid === uid);
    if (entry) out.push(getItem(entry.itemId));
  }
  return out;
}

function addBlock(total: StatBlock, b: StatBlock) {
  for (const [k, v] of Object.entries(b) as [keyof StatBlock, number][]) total[k] = (total[k] || 0) + v;
}

export function gearStats(state: GameState): StatBlock {
  const total: StatBlock = {};
  const defs: ItemDef[] = [];
  for (const pos of EQUIP_POSITIONS) {
    const uid = state.player.equipment[pos];
    if (!uid) continue;
    const entry = state.inventory.find((e) => e.uid === uid);
    if (!entry) continue;
    const def = getItem(entry.itemId);
    defs.push(def);
    addBlock(total, scaledStats(def.stats, entry.plus, entry.star));
    // weapon kind / accessory kind passives (fixed, not scaled by upgrades)
    addBlock(total, weaponPassive(def));
    addBlock(total, accessoryPassive(def));
    // socketed runes (gem shop) — fixed, not scaled by upgrades
    if (entry.runes) for (const r of entry.runes) addBlock(total, runeStats(getItem(r)));
  }
  // armor material set bonuses (2 / 4 pieces)
  for (const set of armorSetBonuses(defs)) for (const b of set.active) addBlock(total, b);
  // every deployed pet's passive (the lead pet + the extra party slots)
  const seen = new Set<string>();
  for (const u of [state.player.activePet, ...(state.player.subPets ?? [])]) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    const pet = state.pets?.find((p) => p.uid === u);
    if (pet) addBlock(total, petPassive(pet.kind, pet.rarity));
  }
  return total;
}

/** Caps for the combat modifiers coming from equipment. */
export const COMBAT_CAPS = { pierce: 60, lifesteal: 30, mpSave: 50, critDmg: 300, dodge: 30, dmgReduce: 40 } as const;

export function streakExpBonus(streak: number) {
  return Math.min(20, streak * 2);
}

export function deriveStats(state: GameState): DerivedStats {
  const level = levelFromExp(state.player.totalExp);
  const base = baseStatsForLevel(level);
  const training = trainingStats(state);
  const gear = gearStats(state);
  const stat = (k: StatKey) => base[k] + training[k] + (gear[k] || 0);
  const str = stat('str');
  const int = stat('int');
  const dex = stat('dex');
  const luk = stat('luk');
  const cdef = getCharacter(state.player.activeCharacter);
  const stage = charStageOf(state, cdef.id);
  const sm = charStatMult(cdef, stage);
  const sb = stageBonus(effectiveStage(cdef, stage));
  const ch = { hp: cdef.mods.hp * sm, def: cdef.mods.def * sm, atk: cdef.mods.atk * sm, matk: cdef.mods.matk * sm, crit: cdef.mods.crit + sb.crit };
  const maxHp = Math.round((90 + level * 10 + str * 3 + (gear.hp || 0)) * ch.hp * HERO_HP_MULT * (1 + (gear.hpPct || 0) / 100));
  const maxMp = Math.round((15 + level * 2 + int * 1.2 + (gear.mp || 0)) * (1 + (gear.mpPct || 0) / 100));
  // Attack grows in proportion to level: every level adds +10 ATK / +10 MATK,
  // on top of STR/INT and equipment.
  const atk = Math.round((ATK_PER_LEVEL * level + str * 2 + (gear.atk || 0)) * ch.atk);
  const matk = Math.round((ATK_PER_LEVEL * level + int * 2.2 + (gear.matk || 0)) * ch.matk);
  const def = Math.round((2 + dex + str * 0.5 + (gear.def || 0)) * ch.def * (1 + (gear.defPct || 0) / 100));
  const crit = Math.min(75, Math.round((3 + dex * 0.15 + luk * 0.2 + (gear.crit || 0) + ch.crit) * 10) / 10);
  const critDmg = Math.round((1.75 + Math.min(COMBAT_CAPS.critDmg, Math.max(0, gear.critDmg || 0)) / 100) * 100) / 100;
  const expBonus = (gear.expBonus || 0) + streakExpBonus(state.streak.current);
  const goldBonus = Math.round((luk * 0.3 + (gear.goldBonus || 0)) * 10) / 10;
  const pierce = Math.min(COMBAT_CAPS.pierce, Math.max(0, gear.pierce || 0)) / 100;
  // evolution bonuses come on top of the equipment caps
  const lifesteal = Math.min(COMBAT_CAPS.lifesteal, Math.max(0, gear.lifesteal || 0)) + sb.lifesteal;
  const mpSave = Math.min(COMBAT_CAPS.mpSave, Math.max(0, gear.mpSave || 0) + sb.mpSave);
  const dodge = Math.min(COMBAT_CAPS.dodge, Math.max(0, gear.dodge || 0));
  const dmgReduce = Math.min(COMBAT_CAPS.dmgReduce, Math.max(0, gear.dmgReduce || 0)) + sb.dmgReduce;
  const dmgPct = (gear.dmg || 0) + sb.dmg;
  const typeDmg = { phys: gear.physDmg || 0, magic: gear.magicDmg || 0, fire: gear.fireDmg || 0, poison: gear.poisonDmg || 0, holy: gear.holyDmg || 0 };
  typeDmg[cdef.type] += sb.typeDmg;
  return { level, str, int, dex, luk, maxHp, maxMp, atk, matk, def, crit, critDmg, expBonus, goldBonus, pierce, lifesteal, dmgPct, typeDmg, mpSave, dodge, dmgReduce, base, training, gear };
}

/** Evolution stage of a character (0 for characters that never evolved). */
export function charStageOf(state: GameState, id: string) {
  return Math.max(0, Math.min(4, state.charStage?.[id] ?? 0));
}

export function bossCount(state: GameState) {
  return state.stats.bossesDefeated.length;
}

/** Character rank (prestige, 1,000,000× harder). */
export function currentRank(state: GameState): RankId {
  if (state.player.adminMaxed) return 'SSS';
  return computeRank(levelFromExp(state.player.totalExp), state.tower.highestCleared, bossCount(state));
}

/** Content unlock stage (base thresholds): gates shop items, areas, tower seals. */
export function unlockStage(state: GameState): RankId {
  return computeUnlockStage(levelFromExp(state.player.totalExp), state.tower.highestCleared, bossCount(state));
}

export { STAT_KEYS };
