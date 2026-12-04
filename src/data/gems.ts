import type { ItemDef, Rarity, StatBlock } from '../game/types';

/** Gold for one gem. Gems can only be bought with gold — never sold back. */
export const GEM_RATE = 6_000_000;

/** Most gems one exchange can buy (keeps the number input sane). */
export const GEM_EXCHANGE_MAX = 1_000_000;

/** Most of one gem-shop item bought at once. */
export const GEM_BUY_MAX = 999;

// ─────────────────────────────────────────────────────────────
// Gem-only products (never for gold, never from summons / drops):
//   • Runes — socketed into equipment for an extra stat (3 → 1 merges up)
//   • Gear selection tickets — pick exactly the piece you want
//   • Awakening stones — give a pet its awakening skill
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
  { id: 'ruin', stat: 'dmg', ko: '파괴의 룬', en: 'Rune of Ruin', label: '모든 피해', tint: '#ff6b6b', base: 2 },
  { id: 'edge', stat: 'crit', ko: '예리함의 룬', en: 'Rune of Edge', label: '치명타 확률', tint: '#ffd43b', base: 1 },
  { id: 'fury', stat: 'critDmg', ko: '격노의 룬', en: 'Rune of Fury', label: '치명타 피해', tint: '#ff922b', base: 5 },
  { id: 'thirst', stat: 'lifesteal', ko: '흡혈의 룬', en: 'Rune of Thirst', label: '흡혈', tint: '#e64980', base: 0.5 },
  { id: 'pierce', stat: 'pierce', ko: '관통의 룬', en: 'Rune of Piercing', label: '방어 관통', tint: '#94d82d', base: 1 },
  { id: 'life', stat: 'hpPct', ko: '생명의 룬', en: 'Rune of Life', label: '최대 HP', tint: '#51cf66', base: 2 },
  { id: 'guard', stat: 'dmgReduce', ko: '수호의 룬', en: 'Rune of Guard', label: '받는 피해 감소', tint: '#4dabf7', base: 0.5 },
  { id: 'gold', stat: 'goldBonus', ko: '황금의 룬', en: 'Rune of Gold', label: '골드 획득', tint: '#fab005', base: 3 },
  { id: 'wisdom', stat: 'expBonus', ko: '지혜의 룬', en: 'Rune of Wisdom', label: '공부 EXP', tint: '#b197fc', base: 1 },
];

export const RUNE_KIND_MAP: Record<string, RuneKind> = Object.fromEntries(RUNE_KINDS.map((k) => [k.id, k]));

/** Tiers I … V. Three runes of one kind and tier merge into one of the next tier. */
export const RUNE_TIERS = 5;
export const RUNE_TIER_MULT = [1, 2, 3.5, 5.5, 8];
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
/** The awakening skill fires every this many turns. */
export const AWAKEN_EVERY = 3;

const AWAKEN_ITEMS: ItemDef[] = [
  {
    id: AWAKEN_STONE,
    name: '각성석',
    nameEn: 'Awakening Stone',
    desc: '전설 등급 이상의 펫 하나를 각성시킨다. 각성한 펫은 3턴마다 각성 스킬을 쓴다. 합성·융합해도 각성은 이어진다. (펫 화면에서 사용)',
    category: 'special',
    rarity: 'mythic',
    price: 60_000,
    icon: 'awaken',
    tint: '#e599f7',
    gemPrice: 20,
  },
];

/** Every gem-only item, in gem-shop order. */
export const GEM_ITEMS: ItemDef[] = [...RUNE_ITEMS, ...PICK_ITEMS, ...AWAKEN_ITEMS];

export type GemSection = 'rune' | 'pick' | 'pet';
export const GEM_SECTIONS: { id: GemSection; title: string; sub: string }[] = [
  { id: 'rune', title: 'RUNES', sub: '룬 각인 — 장비 룬 칸에 끼우는 추가 능력' },
  { id: 'pick', title: 'SELECTORS', sub: '장비 선택권 — 원하는 장비를 직접 고르기' },
  { id: 'pet', title: 'AWAKENING', sub: '펫 각성 — 펫에게 두 번째 스킬' },
];

export function gemSection(def: ItemDef): GemSection {
  return def.rune ? 'rune' : def.use?.type === 'pickGear' ? 'pick' : 'pet';
}
