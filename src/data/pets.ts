import type { AtkType } from './characters';
import type { Rarity, StatBlock } from '../game/types';
import { RARITIES, TOP_RARITY } from '../game/types';
import { RARITY_INFO } from './items';
import { AWAKEN_POWER } from './gems';

// ─────────────────────────────────────────────────────────────
// PETS — six elemental spirits + two Secret-grade fusions.
//   • 3 pets of the same spirit and grade → 1 of the next grade (up to Ultra S)
//   • Mythic Undine + Bell + Licht        → Angel   (Secret)
//   • Mythic Salamander + Yami + Zagred   → Devil   (Secret)
//   • 3 Angels / 3 Devils of a grade      → next grade (up to Universal Secret)
// One pet joins the adventure at a time: it gives a passive stat bonus and
// acts every battle turn. Effects scale with the grade (PET_GRADE_MULT).
// ─────────────────────────────────────────────────────────────

export type PetKind = 'undine' | 'salamander' | 'bell' | 'yami' | 'licht' | 'zagred' | 'angel' | 'devil';
/** Pets share the item grades (Secret and above are mostly for Angel / Devil). */
export type PetRarity = Rarity;
export const PET_RARITIES: PetRarity[] = RARITIES;

export const PET_RARITY_INFO: Record<PetRarity, { ko: string; en: string; short: string; color: string }> = RARITY_INFO;

/** Effect multiplier per grade. */
export const PET_GRADE_MULT: Record<PetRarity, number> = {
  common: 1,
  uncommon: 1.5,
  rare: 2.2,
  epic: 3.2,
  legendary: 4.6,
  mythic: 6.5,
  s: 7.2,
  ss: 7.9,
  sss: 8.6,
  ultra: 9.3,
  secret: 10,
  supersecret: 14,
  universal: 20,
};

/** Highest grade an elemental spirit can be merged to (Secret+ belongs to Angel / Devil). */
export const ELEMENTAL_MAX_RARITY: PetRarity = 'ultra';
/** Angel / Devil are born Secret and merge up to Universal Secret. */
export const SECRET_PET_MIN_RARITY: PetRarity = 'secret';

/** What the pet does on each battle turn (values at common grade; × grade multiplier). */
export interface PetAction {
  /** Damage = coef × the player's main attack stat (ATK or MATK, whichever is higher). */
  attack?: number;
  hits?: number;
  /** Attack type used for monster affinities. */
  type?: AtkType;
  /** % of max HP healed. */
  healPct?: number;
  /** % of max MP restored. */
  mpPct?: number;
  /** % of the pet's damage healed to the player. */
  drainPct?: number;
}

export interface PetDef {
  kind: PetKind;
  /** Display name (the English names: Undine, Salamander, Bell, Yami, Licht, Zagred). */
  name: string;
  /** "물의 정령" … */
  title: string;
  en: string;
  element: string;
  color: string;
  desc: string;
  /** Passive bonus at common grade (× grade multiplier, rounded to 0.1). */
  passive: StatBlock;
  action: PetAction;
  /** Short text for the battle action. */
  actionText: string;
  /** Awakening skill (awakened pets only — see AWAKEN_EVERY). */
  awaken: PetAwakenSkill;
  /** Secret fusions only. */
  secret?: boolean;
}

/**
 * Awakening skill of an awakened pet, used every AWAKEN_EVERY turns on top of
 * its normal action. Values at common grade (× PET_GRADE_MULT, like PetAction).
 */
export interface PetAwakenSkill {
  name: string;
  /** Damage = coef × the player's main attack stat (ATK or MATK). */
  attack?: number;
  hits?: number;
  type?: AtkType;
  /** Fraction of the monster's DEF ignored (default 0.3, like the pet's action). */
  pierce?: number;
  /** % of max HP healed. */
  healPct?: number;
  /** % of max MP restored. */
  mpPct?: number;
  /** % of the damage dealt healed to the player (not scaled by grade). */
  drainPct?: number;
  /** Burns the monster for 3 turns: this % of the damage dealt, per turn (not scaled). */
  burnPct?: number;
  /** Lowers the monster's DEF by this % for 2 turns (not scaled). */
  defDown?: number;
  /** Cures the player's poison and curse. */
  cleanse?: boolean;
}

export const PETS: Record<PetKind, PetDef> = {
  undine: {
    kind: 'undine', name: 'Undine', title: '물의 정령', en: 'Undine', element: '물', color: '#4dabf7',
    desc: '맑은 샘에서 태어난 물의 정령. 상처를 씻어 낸다.',
    passive: { hpPct: 1.5 }, action: { healPct: 1.2 }, actionText: '치유의 물방울',
    awaken: { name: '해일의 축복', healPct: 2.5, mpPct: 1, cleanse: true },
  },
  salamander: {
    kind: 'salamander', name: 'Salamander', title: '불의 정령', en: 'Salamander', element: '불', color: '#ff6b35',
    desc: '불꽃 속을 헤엄치는 불의 정령. 적을 태운다.',
    passive: { fireDmg: 2, dmg: 1 }, action: { attack: 0.08, type: 'fire' }, actionText: '불꽃 숨결',
    awaken: { name: '홍련 폭풍', attack: 0.25, type: 'fire', burnPct: 30 },
  },
  bell: {
    kind: 'bell', name: 'Bell', title: '바람의 정령', en: 'Bell', element: '바람', color: '#63e6be',
    desc: '방울 소리와 함께 나타나는 바람의 정령. 날쌔게 몰아친다.',
    passive: { crit: 0.8, dodge: 0.5 }, action: { attack: 0.045, hits: 2, type: 'phys' }, actionText: '돌풍 연타',
    awaken: { name: '천공 난무', attack: 0.07, hits: 5, type: 'phys' },
  },
  yami: {
    kind: 'yami', name: 'Yami', title: '어둠의 정령', en: 'Yami', element: '어둠', color: '#7950f2',
    desc: '그림자에 숨어 사는 어둠의 정령. 생명력을 빨아들인다.',
    passive: { critDmg: 3, lifesteal: 0.3 }, action: { attack: 0.07, type: 'poison', drainPct: 50 }, actionText: '그림자 흡수',
    awaken: { name: '심연의 포식', attack: 0.22, type: 'poison', drainPct: 100 },
  },
  licht: {
    kind: 'licht', name: 'Licht', title: '빛의 정령', en: 'Licht', element: '빛', color: '#ffe066',
    desc: '새벽빛을 머금은 빛의 정령. 마력을 채워 준다.',
    passive: { holyDmg: 2, mpPct: 2 }, action: { attack: 0.03, type: 'holy', mpPct: 1.2 }, actionText: '빛의 축복',
    awaken: { name: '여명의 찬가', attack: 0.12, type: 'holy', mpPct: 3, healPct: 1 },
  },
  zagred: {
    kind: 'zagred', name: 'Zagred', title: '파괴의 정령', en: 'Zagred', element: '파괴', color: '#e03131',
    desc: '모든 것을 부수는 파괴의 정령. 한 방이 무겁다.',
    passive: { pierce: 1.2, dmg: 1 }, action: { attack: 0.11, type: 'phys' }, actionText: '파쇄의 일격',
    awaken: { name: '종말의 일격', attack: 0.4, type: 'phys', pierce: 0.8, defDown: 25 },
  },
  angel: {
    kind: 'angel', name: '천사', title: '시크릿 · 천상의 존재', en: 'Angel', element: '천상', color: '#fff3bf', secret: true,
    desc: '물·바람·빛의 신화 정령이 하나가 되어 내려온 천사. 지키고, 치유하고, 심판한다.',
    passive: { hpPct: 1.5, mpPct: 2, holyDmg: 2, crit: 0.8, dodge: 0.5 }, action: { attack: 0.08, type: 'holy', healPct: 1.2, mpPct: 0.8 }, actionText: '천상의 심판',
    awaken: { name: '대천사의 심판', attack: 0.3, type: 'holy', healPct: 2.5, cleanse: true },
  },
  devil: {
    kind: 'devil', name: '악마', title: '시크릿 · 마계의 존재', en: 'Devil', element: '마계', color: '#c92a2a', secret: true,
    desc: '불·어둠·파괴의 신화 정령이 하나가 되어 깨어난 악마. 모든 것을 불태우고 삼킨다.',
    passive: { fireDmg: 2, critDmg: 3, pierce: 1.2, dmg: 2, lifesteal: 0.3 }, action: { attack: 0.14, type: 'fire', drainPct: 30 }, actionText: '지옥의 업화',
    awaken: { name: '마왕의 업화', attack: 0.45, type: 'fire', drainPct: 50, burnPct: 30 },
  },
};

export const ELEMENTAL_PETS: PetKind[] = ['undine', 'salamander', 'bell', 'yami', 'licht', 'zagred'];
export const PET_ORDER: PetKind[] = [...ELEMENTAL_PETS, 'angel', 'devil'];

/** Secret fusions: three different Mythic spirits → one Secret pet. */
export const PET_FUSIONS: { result: PetKind; needs: PetKind[] }[] = [
  { result: 'angel', needs: ['undine', 'bell', 'licht'] },
  { result: 'devil', needs: ['salamander', 'yami', 'zagred'] },
];

export const PET_MERGE_COUNT = 3;

/** Pet summon (펫 소환): grades up to Legendary — Mythic and Secret only through merging. */
export const PET_GACHA = {
  single: 200,
  multi: 1800,
  rates: [
    ['common', 55],
    ['uncommon', 28],
    ['rare', 12.5],
    ['epic', 3.8],
    ['legendary', 0.7],
  ] as [Rarity, number][],
  /** Guaranteed Epic+ after this many pulls without one. */
  pity: 40,
};

/** Character summon (캐릭터 소환): every pull gives shards of a character you don't own yet. */
export const CHAR_GACHA = {
  single: 300,
  multi: 2700,
  /** Shards needed to unlock a character. */
  shardsToUnlock: 50,
  /** Shards per pull: [amount, weight] — about 4.7 on average (≈ 10 pulls per character). */
  shardRolls: [
    [3, 40],
    [4, 25],
    [5, 17],
    [7, 10],
    [10, 6],
    [20, 2],
  ] as [number, number][],
  /** A 10-pull always contains at least one roll of this many shards or more. */
  multiGuarantee: 10,
  /** Gold per leftover shard (above 50) when a character is unlocked. */
  leftoverGold: 30,
};

/** Passive bonus of a pet at its grade. */
export function petPassive(kind: PetKind, rarity: PetRarity): StatBlock {
  const m = PET_GRADE_MULT[rarity];
  const out: StatBlock = {};
  for (const [k, v] of Object.entries(PETS[kind].passive) as [keyof StatBlock, number][]) out[k] = Math.round(v * m * 10) / 10;
  return out;
}

/** Battle action of a pet at its grade. */
export function petAction(kind: PetKind, rarity: PetRarity): PetAction {
  const a = PETS[kind].action;
  const m = PET_GRADE_MULT[rarity];
  return {
    ...a,
    attack: a.attack ? a.attack * m : undefined,
    healPct: a.healPct ? Math.round(a.healPct * m * 10) / 10 : undefined,
    mpPct: a.mpPct ? Math.round(a.mpPct * m * 10) / 10 : undefined,
  };
}

/** Awakening skill of a pet at its grade. */
/** Awakening skill at this grade and awakening level (attack / heal / MP × AWAKEN_POWER). */
export function petAwakenSkill(kind: PetKind, rarity: PetRarity, level = 1): PetAwakenSkill {
  const a = PETS[kind].awaken;
  const lv = Math.max(1, Math.min(AWAKEN_POWER.length, Math.floor(level) || 1));
  const m = PET_GRADE_MULT[rarity] * AWAKEN_POWER[lv - 1];
  return {
    ...a,
    attack: a.attack ? a.attack * m : undefined,
    healPct: a.healPct ? Math.round(a.healPct * m * 10) / 10 : undefined,
    mpPct: a.mpPct ? Math.round(a.mpPct * m * 10) / 10 : undefined,
  };
}

/**
 * Grade a trio of this pet merges into, or null at the cap:
 *   spirits: … → Mythic → S → SS → SSS → Ultra S (cap)
 *   Angel / Devil: Secret → Super Secret → Universal Secret (cap)
 */
export function nextPetRarity(r: PetRarity, kind?: PetKind): PetRarity | null {
  const i = PET_RARITIES.indexOf(r);
  const secretKind = kind ? !!PETS[kind].secret : i >= PET_RARITIES.indexOf(SECRET_PET_MIN_RARITY);
  const cap = secretKind ? TOP_RARITY : ELEMENTAL_MAX_RARITY;
  if (i < 0 || i >= PET_RARITIES.indexOf(cap)) return null;
  return PET_RARITIES[i + 1];
}
