import type { ItemDef, Rarity, StatBlock } from '../game/types';
import { goldPrice } from './economy';

// Gems are shown to the player as 에메랄드 (emeralds); the save keeps the old
// field name (`player.gems`) so existing saves load unchanged.

/** Gold for one emerald. Emeralds can only be bought with gold — never sold back. */
export const GEM_RATE = goldPrice(6_000_000);

/** Emeralds for one diamond (다이아몬드). One way: diamonds never turn back into emeralds. */
export const DIAMOND_RATE = 160_000;

/** Most diamonds one exchange can make. */
export const DIAMOND_EXCHANGE_MAX = 1_000_000;

/**
 * A summon whose gold price (for runs: the most it can cost) reaches one emerald's worth is
 * paid in emeralds only, never gold — at exactly its gold value (see emeraldsFor).
 */
export const EMERALD_SUMMON_MIN = GEM_RATE;

/** Whether a summon with this gold price is paid in emeralds only. */
export function summonUsesEmeralds(goldPrice: number) {
  return goldPrice >= EMERALD_SUMMON_MIN;
}

/** Emeralds can be fractional (summons are paid at their exact gold value): kept to 6 decimals. */
export function roundGems(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** Emeralds worth exactly `gold` at the exchange rate (GEM_RATE), to 6 decimals. */
export function emeraldsFor(gold: number) {
  return gold > 0 ? roundGems(gold / GEM_RATE) : 0;
}

/** An emerald amount for display: whole numbers as before, fractions to up to 6 decimals. */
export function formatGems(n: number) {
  return roundGems(n).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

/** Most gems one exchange can buy (keeps the number input sane). */
export const GEM_EXCHANGE_MAX = 1_000_000;

/** Most of one gem-shop item bought at once. */
export const GEM_BUY_MAX = 999;

// ─────────────────────────────────────────────────────────────
// Gem-only products (never for gold, never from summons / drops):
//   • Runes — socketed into equipment for an extra stat (3 → 1 merges up)
//   • Gear selection tickets — pick exactly the piece you want
//   • Rune socket stones — one more rune socket on a piece of gear
//   • Transcend stones — ★ levels beyond +10 (초월 강화)
//   • Awakening stones — give a pet its awakening skill (stacks up to AWAKEN_MAX)
//   • Pet party slots — more pets fighting at once
// ─────────────────────────────────────────────────────────────

// ── Runes (룬 각인) ──────────────────────────────────────────
export interface RuneKind {
  id: string;
  /** Stat the rune adds (a % stat). */
  stat: keyof StatBlock;
  ko: string;
  en: string;
  /** What the stat does, for texts ("모든 피해"). */
  label: string;
  tint: string;
  /** Value at tier I (× RUNE_TIER_MULT). */
  base: number;
}

export const RUNE_KINDS: RuneKind[] = [
  { id: 'ruin', stat: 'dmg', ko: '파괴의 룬', en: 'Rune of Ruin', label: '모든 피해', tint: '#ff6b6b', base: 3 },
  { id: 'edge', stat: 'crit', ko: '예리함의 룬', en: 'Rune of Edge', label: '치명타 확률', tint: '#ffd43b', base: 1.5 },
  { id: 'fury', stat: 'critDmg', ko: '격노의 룬', en: 'Rune of Fury', label: '치명타 피해', tint: '#ff922b', base: 8 },
  { id: 'thirst', stat: 'lifesteal', ko: '흡혈의 룬', en: 'Rune of Thirst', label: '흡혈', tint: '#e64980', base: 0.8 },
  { id: 'pierce', stat: 'pierce', ko: '관통의 룬', en: 'Rune of Piercing', label: '방어 관통', tint: '#94d82d', base: 1.5 },
  { id: 'life', stat: 'hpPct', ko: '생명의 룬', en: 'Rune of Life', label: '최대 HP', tint: '#51cf66', base: 3 },
  { id: 'guard', stat: 'dmgReduce', ko: '수호의 룬', en: 'Rune of Guard', label: '받는 피해 감소', tint: '#4dabf7', base: 0.8 },
  { id: 'gold', stat: 'goldBonus', ko: '황금의 룬', en: 'Rune of Gold', label: '골드 획득', tint: '#fab005', base: 5 },
  { id: 'wisdom', stat: 'expBonus', ko: '지혜의 룬', en: 'Rune of Wisdom', label: '공부 EXP', tint: '#b197fc', base: 1.5 },
];

export const RUNE_KIND_MAP: Record<string, RuneKind> = Object.fromEntries(RUNE_KINDS.map((k) => [k.id, k]));

/** Tiers I … V. Three runes of one kind and tier merge into one of the next tier. */
export const RUNE_TIERS = 5;
export const RUNE_TIER_MULT = [1, 2.5, 5, 8.5, 13];
export const RUNE_TIER_RARITY: Rarity[] = ['epic', 'legendary', 'mythic', 's', 'ss'];
export const RUNE_ROMAN = ['I', 'II', 'III', 'IV', 'V'];
export const RUNE_MERGE_COUNT = 3;
/** Gems for one tier-I rune (higher tiers only come from merging). */
export const RUNE_GEM_PRICE = 3;

/** Rune sockets by equipment grade (lower grades have none). */
export const RUNE_SOCKETS: Partial<Record<Rarity, number>> = {
  legendary: 1,
  mythic: 1,
  s: 2,
  ss: 2,
  sss: 2,
  ultra: 3,
  secret: 3,
  supersecret: 3,
  universal: 3,
};

/** Socket stones: extra rune sockets per piece of gear (any grade). */
export const RUNE_SOCKET_STONE = 'rune_socket';
export const RUNE_EXTRA_MAX = 3;

export const runeId = (kind: string, tier: number) => `rune_${kind}_${tier}`;

/** Stat value of a rune of this kind and tier. */
export function runeValue(kind: RuneKind, tier: number) {
  return Math.round(kind.base * RUNE_TIER_MULT[tier - 1] * 10) / 10;
}

/** Stat block of one rune item (empty for non-runes). */
export function runeStats(def: Pick<ItemDef, 'rune'>): StatBlock {
  const k = def.rune && RUNE_KIND_MAP[def.rune.kind];
  return k ? { [k.stat]: runeValue(k, def.rune!.tier) } : {};
}

const RUNE_ITEMS: ItemDef[] = RUNE_KINDS.flatMap((k) =>
  RUNE_TIER_MULT.map((_, i): ItemDef => {
    const tier = i + 1;
    const next = tier < RUNE_TIERS ? ` 같은 룬 ${RUNE_MERGE_COUNT}개를 합치면 ${RUNE_ROMAN[tier]}단계가 된다.` : ' 최고 단계 룬.';
    return {
      id: runeId(k.id, tier),
      name: `${k.ko} ${RUNE_ROMAN[i]}`,
      nameEn: `${k.en} ${RUNE_ROMAN[i]}`,
      desc: `장비의 룬 칸에 끼우면 ${k.label} +${runeValue(k, tier)}%.${next}`,
      category: 'special',
      rarity: RUNE_TIER_RARITY[i],
      // sell value only — far below what the gems cost
      price: 30_000 * Math.pow(RUNE_MERGE_COUNT, i),
      icon: 'rune',
      tint: k.tint,
      rune: { kind: k.id, tier },
      gemPrice: tier === 1 ? RUNE_GEM_PRICE : undefined,
    };
  }),
);

const SOCKET_ITEMS: ItemDef[] = [
  {
    id: RUNE_SOCKET_STONE,
    name: '룬 칸 확장석',
    nameEn: 'Rune Socket Stone',
    desc: `장비 하나에 룬 칸을 1칸 더 뚫는다. 장비당 최대 +${RUNE_EXTRA_MAX}칸, 전설 미만 장비도 가능. (가방 → 장비 선택 → 룬 각인에서 사용)`,
    category: 'special',
    rarity: 'mythic',
    price: 60_000,
    icon: 'socket',
    tint: '#74c0fc',
    gemPrice: 30,
  },
];

// ── Transcendence (초월 강화) ────────────────────────────────
export const STAR_STONE = 'star_stone';
/** Highest ★ level. */
export const STAR_MAX = 5;
/** Base stats +this share per ★ (on top of +10's +100%). */
export const STAR_STAT = 0.25;
/** Transcend stones for the step to ★n (n stones). */
export const starCost = (next: number) => next;

const STAR_ITEMS: ItemDef[] = [
  {
    id: STAR_STONE,
    name: '초월석',
    nameEn: 'Transcend Stone',
    desc: `+10 장비를 초월 강화한다. ★ 1개마다 장비 기본 능력치 +${STAR_STAT * 100}% (최대 ★${STAR_MAX}). ★n으로 올릴 때 초월석 n개 필요, 실패 없음. (가방 → 장비 선택 → 초월 강화)`,
    category: 'special',
    rarity: 's',
    price: 80_000,
    icon: 'star',
    tint: '#ffe066',
    gemPrice: 15,
  },
];

// ── Gear selection tickets (장비 선택권) ─────────────────────
export const PICK_TICKETS: { rarity: Rarity; ko: string; en: string; tint: string; price: number; gemPrice: number }[] = [
  { rarity: 'mythic', ko: '신화', en: 'Mythic', tint: '#ff4d6d', price: 12_000, gemPrice: 5 },
  { rarity: 's', ko: 'S급', en: 'S', tint: '#ffb300', price: 36_000, gemPrice: 15 },
  { rarity: 'ss', ko: 'SS급', en: 'SS', tint: '#ff3d8b', price: 110_000, gemPrice: 40 },
  { rarity: 'sss', ko: 'SSS급', en: 'SSS', tint: '#29e3ff', price: 330_000, gemPrice: 100 },
];

export const pickTicketId = (r: Rarity) => `pick_${r}`;

const PICK_ITEMS: ItemDef[] = PICK_TICKETS.map((t) => ({
  id: pickTicketId(t.rarity),
  name: `${t.ko} 장비 선택권`,
  nameEn: `${t.en} Gear Selector`,
  desc: `${t.ko} 등급 장비 중 원하는 것 하나를 직접 골라 받는다. (가방 → 사용 → 목록에서 선택)`,
  category: 'special',
  rarity: t.rarity,
  price: t.price,
  icon: 'ticket',
  tint: t.tint,
  use: { type: 'pickGear', rarity: t.rarity },
  gemPrice: t.gemPrice,
}));

// ── Pet awakening (펫 각성) ──────────────────────────────────
export const AWAKEN_STONE = 'pet_awaken';
/** Pets below this grade can't be awakened. */
export const AWAKEN_MIN_RARITY: Rarity = 'legendary';
/** Highest awakening level (각성 중첩). */
export const AWAKEN_MAX = 5;
/** Awakening skill power by level (attack / heal / MP × this). */
export const AWAKEN_POWER = [1, 1.5, 2, 2.6, 3.3];
/** The awakening skill fires every this many turns, by level. */
export const AWAKEN_INTERVAL = [3, 3, 2, 2, 2];
/** Kept for texts / old code: the level-1 interval. */
export const AWAKEN_EVERY = AWAKEN_INTERVAL[0];
/** Awakening stones for the step to level n (n stones). */
export const awakenCost = (next: number) => next;
/** Clamped awakening level of a pet (0 = not awakened). */
export const awakenLevel = (p: { awaken?: number; awakened?: boolean }) => Math.max(0, Math.min(AWAKEN_MAX, Math.floor(p.awaken ?? (p.awakened ? 1 : 0)) || 0));

// ── Pet party slots (펫 동시 출전) ───────────────────────────
export const PET_SLOT_ITEM = 'pet_slot';
/** Extra pets that can fight along with the active pet (all slots bought). */
export const PET_SLOT_MAX = 2;
export const PET_SLOT_GEMS = 160;

const AWAKEN_ITEMS: ItemDef[] = [
  {
    id: AWAKEN_STONE,
    name: '각성석',
    nameEn: 'Awakening Stone',
    desc: `전설 등급 이상의 펫을 각성시킨다. 각성한 펫은 3턴마다 각성 스킬을 쓴다. 최대 ${AWAKEN_MAX}단계까지 중첩 — 단계마다 위력이 오르고 3단계부터 2턴마다 발동. n단계로 올릴 때 각성석 n개. 합성·융합해도 각성은 이어진다. (펫 화면에서 사용)`,
    category: 'special',
    rarity: 'mythic',
    price: 60_000,
    icon: 'awaken',
    tint: '#e599f7',
    gemPrice: 20,
  },
];

const PET_SLOT_ITEMS: ItemDef[] = [
  {
    id: PET_SLOT_ITEM,
    name: '펫 출전 칸',
    nameEn: 'Pet Party Slot',
    desc: `펫 한 마리를 더 동시에 출전시킬 수 있다. 출전한 펫은 모두 함께 싸우고 패시브도 모두 적용된다. 최대 +${PET_SLOT_MAX}칸 (총 ${PET_SLOT_MAX + 1}마리). 사면 바로 열린다.`,
    category: 'special',
    rarity: 'ss',
    price: 0,
    icon: 'petslot',
    tint: '#63e6be',
    gemPrice: PET_SLOT_GEMS,
    unlock: 'petSlot',
  },
];

/** Every gem-only item, in gem-shop order. */
export const GEM_ITEMS: ItemDef[] = [...RUNE_ITEMS, ...SOCKET_ITEMS, ...STAR_ITEMS, ...PICK_ITEMS, ...AWAKEN_ITEMS, ...PET_SLOT_ITEMS];

export type GemSection = 'rune' | 'forge' | 'pick' | 'pet';
export const GEM_SECTIONS: { id: GemSection; title: string; sub: string }[] = [
  { id: 'rune', title: 'RUNES', sub: '룬 각인 — 장비 룬 칸에 끼우는 추가 능력' },
  { id: 'forge', title: 'FORGE', sub: '룬 칸 확장 · 초월 강화 — 장비를 한 단계 더' },
  { id: 'pick', title: 'SELECTORS', sub: '장비 선택권 — 원하는 장비를 직접 고르기' },
  { id: 'pet', title: 'PETS', sub: '펫 각성 · 동시 출전 — 펫을 더 강하게, 더 많이' },
];

export function gemSection(def: ItemDef): GemSection {
  if (def.rune) return 'rune';
  if (def.id === RUNE_SOCKET_STONE || def.id === STAR_STONE) return 'forge';
  return def.use?.type === 'pickGear' ? 'pick' : 'pet';
}
