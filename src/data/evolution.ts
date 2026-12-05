import type { AtkType, CharacterDef, CSkill } from './characters';
import { goldPrice } from './economy';

// ─────────────────────────────────────────────────────────────
// Character evolution (캐릭터 진화): 기본 → 각성 → 진화 → 초월 → Legendary.
// Every 50 shards of an owned character is one more copy of it (복제본);
// 5 copies + gold raise it one stage. Five different Legendary characters
// fuse into the chaos witch (see characters.ts).
// ─────────────────────────────────────────────────────────────

export interface StageBonus {
  crit?: number;
  mpSave?: number;
  /** % damage of the character's own attack type. */
  typeDmg?: number;
  dmg?: number;
  lifesteal?: number;
  dmgReduce?: number;
}

export interface StageInfo {
  stage: number;
  ko: string;
  en: string;
  color: string;
  color2: string;
  /** HP / DEF / ATK / MATK multiplier of the character. */
  statMult: number;
  /** Skill damage (and DoT) multiplier. */
  skillMult: number;
  /** What it costs to reach this stage from the one below. */
  cost?: { copies: number; gold: number };
  /** Bonus gained at this stage (bonuses add up stage by stage). */
  bonus: StageBonus;
  perks: string[];
}

export const STAGE_MAX = 4;
/** Shards per copy (the same 50 that unlock a character). */
export const COPY_SHARDS = 50;
/** Copies used per evolution. */
export const EVOLVE_COPIES = 5;

export const CHAR_STAGES: StageInfo[] = [
  { stage: 0, ko: '기본', en: 'BASE', color: '#adb5bd', color2: '#dee2e6', statMult: 1, skillMult: 1, bonus: {}, perks: [] },
  {
    stage: 1,
    ko: '각성',
    en: 'AWAKENED',
    color: '#4dabf7',
    color2: '#a5d8ff',
    statMult: 1.2,
    skillMult: 1.1,
    cost: { copies: EVOLVE_COPIES, gold: goldPrice(4_700_000) },
    bonus: { crit: 5, mpSave: 10 },
    perks: ['능력치 ×1.2 · 스킬 피해 ×1.1', '치명타 +5%', '스킬 MP −10%'],
  },
  {
    stage: 2,
    ko: '진화',
    en: 'EVOLVED',
    color: '#b197fc',
    color2: '#e5dbff',
    statMult: 1.45,
    skillMult: 1.2,
    cost: { copies: EVOLVE_COPIES, gold: goldPrice(23_600_000) },
    bonus: { typeDmg: 20 },
    perks: ['능력치 ×1.45 · 스킬 피해 ×1.2', '자기 속성 피해 +20%', 'R 스킬이 진화 궁극기로 바뀜'],
  },
  {
    stage: 3,
    ko: '초월',
    en: 'TRANSCENDED',
    color: '#ff6b6b',
    color2: '#ffc9c9',
    statMult: 1.75,
    skillMult: 1.35,
    cost: { copies: EVOLVE_COPIES, gold: goldPrice(94_300_000) },
    bonus: { lifesteal: 5, dmg: 15 },
    perks: ['능력치 ×1.75 · 스킬 피해 ×1.35', '흡혈 +5%', '모든 피해 +15%'],
  },
  {
    stage: 4,
    ko: 'Legendary',
    en: 'LEGENDARY',
    color: '#ffd43b',
    color2: '#fff3bf',
    statMult: 2.2,
    skillMult: 1.5,
    cost: { copies: EVOLVE_COPIES, gold: goldPrice(377_400_000) },
    bonus: { dmg: 30, dmgReduce: 15 },
    perks: ['능력치 ×2.2 · 스킬 피해 ×1.5', '모든 피해 +30% 추가', '받는 피해 −15%', '혼돈의 마녀 융합 재료'],
  },
];

/** The chaos witch and her forms count as fully evolved (Legendary bonuses) on top of their own power. */
export const WITCH_STAGE = STAGE_MAX;

export function stageInfo(stage: number): StageInfo {
  return CHAR_STAGES[Math.max(0, Math.min(STAGE_MAX, Math.floor(stage) || 0))];
}

/** Bonuses of every stage up to `stage`, added up. */
export function stageBonus(stage: number): Required<StageBonus> {
  const out: Required<StageBonus> = { crit: 0, mpSave: 0, typeDmg: 0, dmg: 0, lifesteal: 0, dmgReduce: 0 };
  for (let i = 1; i <= Math.min(STAGE_MAX, stage); i++) for (const [k, v] of Object.entries(CHAR_STAGES[i].bonus) as [keyof StageBonus, number][]) out[k] += v;
  return out;
}

/** Title of a character at an evolution stage (base title at stage 0). */
export function stageTitle(ch: CharacterDef, stage: number): string {
  return stage > 0 && ch.evoNames ? ch.evoNames[Math.min(STAGE_MAX, stage) - 1] : ch.title;
}

/** The skill list at a stage: from 진화 on, R becomes the evolved ultimate. */
export function stageSkills(ch: CharacterDef, stage: number): CSkill[] {
  if (stage >= 2 && ch.evoUlt) return ch.skills.map((sk) => (sk.key === 'R' ? ch.evoUlt! : sk));
  return ch.skills;
}

/** Stat multiplier of a character: base characters by stage, the witch and forms already include it in their mods. */
export function charStatMult(ch: CharacterDef, stage: number) {
  return (ch.tier ?? 'base') === 'base' ? stageInfo(stage).statMult : 1;
}

/** Skill damage multiplier in battle. */
export function charSkillMult(ch: CharacterDef, stage: number) {
  return (ch.tier ?? 'base') === 'base' ? stageInfo(stage).skillMult : stageInfo(WITCH_STAGE).skillMult;
}

/** Stage whose bonuses apply (the witch / forms get Legendary's). */
export function effectiveStage(ch: CharacterDef, stage: number) {
  return (ch.tier ?? 'base') === 'base' ? stage : WITCH_STAGE;
}

export type { AtkType };
