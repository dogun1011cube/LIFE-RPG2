import type { AtkType } from './characters';
import type { Rarity, StatBlock } from '../game/types';
import { DIVINE_RARITY, isAscended, RARITIES, TOP_RARITY } from '../game/types';
import { RARITY_INFO } from './items';
import { AWAKEN_POWER } from './gems';
import { CHAR_SUMMON_RAISE, goldPrice } from './economy';

// ─────────────────────────────────────────────────────────────
// PETS — six elemental spirits + two Secret-grade fusions + GOD + World Creator.
//   • 3 pets of the same spirit and grade → 1 of the next grade (up to Mythic)
//   • Mythic Undine + Bell + Licht        → Angel   (Secret)
//   • Mythic Salamander + Yami + Zagred   → Devil   (Secret)
//   • 3 Angels / 3 Devils of a grade      → next grade (up to Universal Secret)
//   • 3 Universal Angels + 3 Universal Devils → GOD (its own GOD grade)
//   • a GOD awakened to ★5, dismantled    → 1–3 god dust (the GOD is gone)
//   • 150 god dust                        → World Creator (Divine grade, the top)
// Deployed pets give a passive stat bonus and act every battle turn.
// Passives scale with the grade (PET_GRADE_MULT), actions / awakenings with PET_ACT_MULT.
// ─────────────────────────────────────────────────────────────

export type PetKind = 'undine' | 'salamander' | 'bell' | 'yami' | 'licht' | 'zagred' | 'angel' | 'devil' | 'god' | 'creator';
/**
 * Pets share the item grades (Secret and above are mostly for Angel / Devil),
 * plus one pet-only grade above Universal Secret: GOD (the GOD pet only).
 * Divine (the top item grade) sits above GOD and belongs to the World Creator.
 */
export type PetRarity = Rarity | 'god';
export const GOD_RARITY = 'god' as const;
export const CREATOR_RARITY = DIVINE_RARITY as PetRarity;
export const PET_RARITIES: PetRarity[] = [...RARITIES.filter((r) => r !== DIVINE_RARITY), GOD_RARITY, CREATOR_RARITY];

export const PET_RARITY_INFO: Record<PetRarity, { ko: string; en: string; short: string; color: string }> = {
  ...RARITY_INFO,
  god: { ko: 'GOD', en: 'GOD', short: 'GOD', color: '#ffd84a' },
};

/** Grades above Mythic get the ascended card frames / shine (GOD included). */
export function isPetAscended(r: PetRarity): boolean {
  return r === GOD_RARITY || isAscended(r);
}

/** Item grade used for the shared holo / shine effects (GOD uses Universal Secret's, the Creator Divine's). */
export function petFxRarity(r: PetRarity): Rarity {
  return r === GOD_RARITY ? TOP_RARITY : r;
}

/** True for the pets that never merge and are made by special fusions (GOD, World Creator). */
export const isTopPet = (kind: PetKind) => !!(PETS[kind].god || PETS[kind].creator);

/**
 * Passive multiplier per grade (stat bonuses).
 * Balance patch: pets were stronger than the hero — the top grades are compressed
 * (Universal ×20 → ×14, GOD ×30 → ×20, Divine ×60 → ×32; a first pass went too far).
 */
export const PET_GRADE_MULT: Record<PetRarity, number> = {
  common: 1,
  uncommon: 1.45,
  rare: 2.05,
  epic: 2.85,
  legendary: 3.9,
  mythic: 5.2,
  s: 5.7,
  ss: 6.2,
  sss: 6.7,
  ultra: 7.2,
  secret: 7.7,
  supersecret: 10,
  universal: 14,
  god: 20,
  divine: 32,
};

/**
 * Action multiplier per grade: the pet's attack, heal and MP restore (turn action and
 * awakening skill). Flatter than the passive curve so pets support the hero instead
 * of out-damaging them (Universal ×9, GOD ×11, Divine ×14).
 */
export const PET_ACT_MULT: Record<PetRarity, number> = {
  common: 1,
  uncommon: 1.4,
  rare: 1.9,
  epic: 2.5,
  legendary: 3.2,
  mythic: 4,
  s: 4.3,
  ss: 4.6,
  sss: 4.9,
  ultra: 5.2,
  secret: 5.5,
  supersecret: 7,
  universal: 9,
  god: 11,
  divine: 14,
};

/** Highest grade an elemental spirit can be merged to (above Mythic belongs to Angel / Devil). */
export const ELEMENTAL_MAX_RARITY: PetRarity = 'mythic';
/** Angel / Devil are born Secret and merge up to Universal Secret. */
export const SECRET_PET_MIN_RARITY: PetRarity = 'secret';

/** What the pet does on each battle turn (values at common grade; × PET_ACT_MULT). */
export interface PetAction {
  /** Damage = coef × the player's main attack stat (ATK or MATK, whichever is higher). */
  attack?: number;
  hits?: number;
  /** Attack type used for monster affinities. */
  type?: AtkType;
  /** Several attack types, one per hit in turn (GOD: every element). Overrides `type`. */
  types?: AtkType[];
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
  /** The GOD pet (its own GOD grade; made only by the divine fusion). */
  god?: boolean;
  /** The World Creator (Divine grade, the top; made only from god dust). */
  creator?: boolean;
}

/**
 * Awakening skill of an awakened pet, used every AWAKEN_EVERY turns on top of
 * its normal action. Values at common grade (× PET_ACT_MULT, like PetAction).
 */
export interface PetAwakenSkill {
  name: string;
  /** Damage = coef × the player's main attack stat (ATK or MATK). */
  attack?: number;
  hits?: number;
  type?: AtkType;
  /** One attack type per hit in turn (GOD). Overrides `type`. */
  types?: AtkType[];
  /** Fraction of the monster's DEF ignored (default PET_PIERCE, like the pet's action). */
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

/** Every attack type, in the order the GOD pet strikes with them. */
export const GOD_TYPES: AtkType[] = ['phys', 'magic', 'fire', 'poison', 'holy'];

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
    awaken: { name: '홍련 폭풍', attack: 0.2, type: 'fire', burnPct: 25 },
  },
  bell: {
    kind: 'bell', name: 'Bell', title: '바람의 정령', en: 'Bell', element: '바람', color: '#63e6be',
    desc: '방울 소리와 함께 나타나는 바람의 정령. 날쌔게 몰아친다.',
    passive: { crit: 0.8, dodge: 0.5 }, action: { attack: 0.045, hits: 2, type: 'phys' }, actionText: '돌풍 연타',
    awaken: { name: '천공 난무', attack: 0.055, hits: 5, type: 'phys' },
  },
  yami: {
    kind: 'yami', name: 'Yami', title: '어둠의 정령', en: 'Yami', element: '어둠', color: '#7950f2',
    desc: '그림자에 숨어 사는 어둠의 정령. 생명력을 빨아들인다.',
    passive: { critDmg: 3, lifesteal: 0.3 }, action: { attack: 0.07, type: 'poison', drainPct: 50 }, actionText: '그림자 흡수',
    awaken: { name: '심연의 포식', attack: 0.18, type: 'poison', drainPct: 100 },
  },
  licht: {
    kind: 'licht', name: 'Licht', title: '빛의 정령', en: 'Licht', element: '빛', color: '#ffe066',
    desc: '새벽빛을 머금은 빛의 정령. 마력을 채워 준다.',
    passive: { holyDmg: 2, mpPct: 2 }, action: { attack: 0.03, type: 'holy', mpPct: 1.2 }, actionText: '빛의 축복',
    awaken: { name: '여명의 찬가', attack: 0.1, type: 'holy', mpPct: 3, healPct: 1 },
  },
  zagred: {
    kind: 'zagred', name: 'Zagred', title: '파괴의 정령', en: 'Zagred', element: '파괴', color: '#e03131',
    desc: '모든 것을 부수는 파괴의 정령. 한 방이 무겁다.',
    passive: { pierce: 1.2, dmg: 1 }, action: { attack: 0.11, type: 'phys' }, actionText: '파쇄의 일격',
    awaken: { name: '종말의 일격', attack: 0.32, type: 'phys', pierce: 0.5, defDown: 25 },
  },
  angel: {
    kind: 'angel', name: '천사', title: '시크릿 · 천상의 존재', en: 'Angel', element: '천상', color: '#fff3bf', secret: true,
    desc: '물·바람·빛의 신화 정령이 하나가 되어 내려온 천사. 지키고, 치유하고, 심판한다.',
    passive: { hpPct: 1.5, mpPct: 2, holyDmg: 2, crit: 0.8, dodge: 0.5 }, action: { attack: 0.08, type: 'holy', healPct: 1.2, mpPct: 0.8 }, actionText: '천상의 심판',
    awaken: { name: '대천사의 심판', attack: 0.25, type: 'holy', healPct: 2, cleanse: true },
  },
  devil: {
    kind: 'devil', name: '악마', title: '시크릿 · 마계의 존재', en: 'Devil', element: '마계', color: '#c92a2a', secret: true,
    desc: '불·어둠·파괴의 신화 정령이 하나가 되어 깨어난 악마. 모든 것을 불태우고 삼킨다.',
    passive: { fireDmg: 2, critDmg: 3, pierce: 1.2, dmg: 2, lifesteal: 0.3 }, action: { attack: 0.14, type: 'fire', drainPct: 30 }, actionText: '지옥의 업화',
    awaken: { name: '마왕의 업화', attack: 0.36, type: 'fire', drainPct: 50, burnPct: 25 },
  },
  // GOD: every pet's passives and actions in one, all stronger (× GOD grade 30).
  god: {
    kind: 'god', name: 'GOD', title: '창세의 신', en: 'GOD', element: '창세', color: '#ffcf3a', secret: true, god: true,
    desc: '유니버셜 시크릿 천사 셋과 악마 셋이 하나가 되어 강림한 창세의 신. 빛과 어둠, 모든 정령의 힘을 다스린다.',
    passive: {
      hpPct: 3, mpPct: 3, defPct: 2, dmg: 3,
      physDmg: 2, magicDmg: 2, fireDmg: 2, poisonDmg: 2, holyDmg: 2,
      crit: 1, critDmg: 4, pierce: 1, lifesteal: 0.4, dodge: 0.6, dmgReduce: 0.5,
      goldBonus: 2, expBonus: 1,
    },
    action: { attack: 0.055, hits: 5, types: GOD_TYPES, healPct: 1.2, mpPct: 1, drainPct: 60 },
    actionText: '창세의 권능',
    awaken: { name: '천지개벽 — 신의 심판', attack: 0.065, hits: 7, types: GOD_TYPES, pierce: 0.4, burnPct: 20, defDown: 30, drainPct: 100, healPct: 2, mpPct: 2, cleanse: true },
  },
  // WORLD CREATOR: above GOD in every way (× Divine grade 60) + one revival per battle.
  creator: {
    kind: 'creator', name: '세계의 창시자', title: '디바인 · 태초의 존재', en: 'World Creator', element: '태초', color: '#ff9cf2', secret: true, creator: true,
    desc: '신의 가루 150개로 빚어낸, 세계를 처음 만든 존재. 한쪽엔 천사의 날개, 한쪽엔 악마의 날개를 달고 빛과 어둠의 구슬을 쥐고 있다.',
    passive: {
      hpPct: 4, mpPct: 4, defPct: 3, dmg: 5,
      physDmg: 3, magicDmg: 3, fireDmg: 3, poisonDmg: 3, holyDmg: 3,
      crit: 1.2, critDmg: 6, pierce: 1.2, lifesteal: 0.5, dodge: 0.5, dmgReduce: 0.6, mpSave: 0.5,
      goldBonus: 3, expBonus: 2,
    },
    action: { attack: 0.045, hits: 7, types: GOD_TYPES, healPct: 1.2, mpPct: 1, drainPct: 100 },
    actionText: '빛과 어둠의 창조',
    awaken: { name: '태초의 빛과 어둠 — 세계 재창조', attack: 0.055, hits: 9, types: GOD_TYPES, pierce: 0.5, burnPct: 25, defDown: 40, drainPct: 150, healPct: 2, mpPct: 2, cleanse: true },
  },
};

/** World Creator: once per battle, brings the player back with this % of max HP. */
export const CREATOR_REVIVE_PCT = 50;
/** Share of the monster's DEF a pet's hits ignore (like the hero's base attack types; was 0.3). */
export const PET_PIERCE = 0.2;

/** God dust (신의 가루): from dismantling a fully awakened GOD; 150 make the World Creator. */
export const GOD_DUST = {
  /** Awakening level a GOD must reach before it can be dismantled. */
  awaken: 5,
  min: 1,
  max: 3,
  /** Dust needed for the World Creator. */
  creatorCost: 150,
};

/** Attack type of hit `i` of a pet action / awakening skill. */
export function petHitType(a: Pick<PetAction, 'type' | 'types'>, i: number): AtkType {
  return a.types?.length ? a.types[i % a.types.length] : a.type ?? 'magic';
}

export const ELEMENTAL_PETS: PetKind[] = ['undine', 'salamander', 'bell', 'yami', 'licht', 'zagred'];
export const PET_ORDER: PetKind[] = [...ELEMENTAL_PETS, 'angel', 'devil', 'god', 'creator'];

/** Secret fusions: three different Mythic spirits → one Secret pet. */
export const PET_FUSIONS: { result: PetKind; needs: PetKind[] }[] = [
  { result: 'angel', needs: ['undine', 'bell', 'licht'] },
  { result: 'devil', needs: ['salamander', 'yami', 'zagred'] },
];

export const PET_MERGE_COUNT = 3;

/** Divine fusion: 3 Universal Secret Angels + 3 Universal Secret Devils → GOD (GOD grade). */
export const GOD_FUSION = {
  result: 'god' as PetKind,
  rarity: GOD_RARITY as PetRarity,
  from: TOP_RARITY as PetRarity,
  needs: [
    ['angel', 3],
    ['devil', 3],
  ] as [PetKind, number][],
};

/** Pet summon (펫 소환): grades up to Legendary — Mythic and Secret only through merging. */
export const PET_GACHA = {
  single: goldPrice(400),
  multi: goldPrice(3600),
  rates: [
    ['common', 55],
    ['uncommon', 28],
    ['rare', 12.5],
    ['epic', 3.8],
    ['legendary', 0.7],
  ] as [Rarity, number][],
  /** Guaranteed Epic+ after this many pulls without one. */
  pity: 40,
  /** Bulk summon (연속 소환): pull counts offered (whole 10-pulls) and the cap for one run. */
  bulkPulls: [10, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000] as const,
  bulkMax: 10000,
};

/** Character summon (캐릭터 소환): every pull gives shards of a character you don't own yet. */
export const CHAR_GACHA = {
  // raised ×CHAR_SUMMON_RAISE, then ×1000 like every gold price
  single: goldPrice(600 * CHAR_SUMMON_RAISE),
  multi: goldPrice(5400 * CHAR_SUMMON_RAISE),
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
  const m = PET_ACT_MULT[rarity];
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
  const m = PET_ACT_MULT[rarity] * AWAKEN_POWER[lv - 1];
  return {
    ...a,
    attack: a.attack ? a.attack * m : undefined,
    healPct: a.healPct ? Math.round(a.healPct * m * 10) / 10 : undefined,
    mpPct: a.mpPct ? Math.round(a.mpPct * m * 10) / 10 : undefined,
  };
}

/**
 * Whether these pets hold the divine fusion's materials (3 Universal Angels +
 * 3 Universal Devils, deployed or locked ones included) — this reveals the GOD
 * fusion, which stays hidden until then.
 */
export function godFusionGathered(pets: readonly { kind: PetKind; rarity: PetRarity }[]): boolean {
  const need = new Map(GOD_FUSION.needs);
  const have = new Map<PetKind, number>();
  for (const p of pets) {
    if (p.rarity !== GOD_FUSION.from || !need.has(p.kind)) continue;
    have.set(p.kind, (have.get(p.kind) ?? 0) + 1);
  }
  return GOD_FUSION.needs.every(([k, n]) => (have.get(k) ?? 0) >= n);
}

/** Whether the GOD fusion should be shown: revealed before, or a GOD is already owned. */
export function godFusionVisible(s: { player: { godFusionOpen?: boolean }; pets: readonly { kind: PetKind }[] }): boolean {
  return !!s.player.godFusionOpen || s.pets.some((p) => p.kind === GOD_FUSION.result);
}

/**
 * Grade a trio of this pet merges into, or null at the cap:
 *   spirits: … → Legendary → Mythic (cap)
 *   Angel / Devil: Secret → Super Secret → Universal Secret (cap)
 *   GOD / World Creator: never merge.
 */
export function nextPetRarity(r: PetRarity, kind?: PetKind): PetRarity | null {
  if (r === GOD_RARITY || r === CREATOR_RARITY || (kind && isTopPet(kind))) return null;
  const i = PET_RARITIES.indexOf(r);
  const secretKind = kind ? !!PETS[kind].secret : i >= PET_RARITIES.indexOf(SECRET_PET_MIN_RARITY);
  const cap = secretKind ? TOP_RARITY : ELEMENTAL_MAX_RARITY;
  if (i < 0 || i >= PET_RARITIES.indexOf(cap)) return null;
  return PET_RARITIES[i + 1];
}
