import type { AccessoryKind, ArmorMaterial, ItemDef, Rarity, StatBlock, WeaponKind } from '../game/types';
import { ASCENDED_RARITIES, RARITIES } from '../game/types';
import { ACC_KIND_ORDER, ACC_KINDS, ACCESSORIES } from './accessories';
import type { ArmorSlot } from './armor';
import { ARMOR_MATERIAL_ORDER, ARMOR_SLOTS, ARMORS, DEFAULT_ICON } from './armor';
import { WEAPON_KIND_ORDER, WEAPON_KINDS, WEAPONS } from './weapons';

// ─────────────────────────────────────────────────────────────
// ASCENDED GEAR — the grades above Mythic:
//   S · SS · SSS · 울트라S · 시크릿 · 슈퍼 시크릿 · 유니버셜 시크릿
// Every grade has one piece per weapon kind (15), per armor slot × material
// (16, so set bonuses keep working) and per accessory kind (6) = 37 pieces.
// Stats grow from the strongest existing piece of the same family.
// Obtained by synthesis (3 of a grade → the next grade); S and SS can also
// appear (very rarely) from the equipment summon.
// ─────────────────────────────────────────────────────────────

interface TierDef {
  rarity: Rarity;
  /** Name prefix ("성좌의 검"). */
  ko: string;
  en: string;
  /** Description; {n} = the piece's noun. */
  desc: string;
  tint: string;
  /** Flat stats (ATK, HP …) vs. the Mythic baseline. */
  flat: number;
}

export const ASCENDED_TIERS: TierDef[] = [
  { rarity: 's', ko: '성좌', en: 'Constellation', desc: '별자리의 힘이 깃든 {n}. 신화를 넘어선 첫 번째 경지.', tint: '#ffc23d', flat: 1.5 },
  { rarity: 'ss', ko: '은하', en: 'Galactic', desc: '은하 하나를 통째로 벼려 넣은 {n}. 휘두를 때마다 별이 쏟아진다.', tint: '#ff5aa5', flat: 2.2 },
  { rarity: 'sss', ko: '초신성', en: 'Supernova', desc: '폭발하는 별의 마지막 빛으로 단련한 {n}. 눈을 뜨고 보기 힘들다.', tint: '#45e8ff', flat: 3.2 },
  { rarity: 'ultra', ko: '퀘이사', en: 'Quasar', desc: '우주에서 가장 밝은 빛을 내뿜는 {n}. 울트라S의 이름에 걸맞다.', tint: '#e6fff4', flat: 4.6 },
  { rarity: 'secret', ko: '무명', en: 'Nameless', desc: '이름조차 기록되지 않은 비밀의 {n}. 존재를 아는 자가 거의 없다.', tint: '#ffffff', flat: 6.5 },
  { rarity: 'supersecret', ko: '금기', en: 'Forbidden', desc: '세상이 봉인한 금기의 {n}. 손에 넣는 순간 운명이 바뀐다.', tint: '#f6e8ff', flat: 9.5 },
  { rarity: 'universal', ko: '만유', en: 'Universal', desc: '우주의 모든 법칙을 담은 {n}. 이것을 넘어서는 것은 없다.', tint: '#fff6d6', flat: 14 },
];

const WEAPON_NOUN: Record<WeaponKind, [string, string]> = {
  sword: ['검', 'Blade'],
  greatsword: ['대검', 'Greatsword'],
  katana: ['태도', 'Katana'],
  dagger: ['단검', 'Dagger'],
  axe: ['도끼', 'Axe'],
  spear: ['창', 'Spear'],
  hammer: ['망치', 'Hammer'],
  bow: ['활', 'Bow'],
  fist: ['너클', 'Knuckles'],
  scythe: ['낫', 'Scythe'],
  staff: ['지팡이', 'Staff'],
  wand: ['완드', 'Wand'],
  tome: ['마도서', 'Tome'],
  orb: ['오브', 'Orb'],
  pen: ['펜', 'Pen'],
};

const ARMOR_NOUN: Record<ArmorSlot, Record<ArmorMaterial, [string, string]>> = {
  helmet: { cloth: ['두건', 'Hood'], leather: ['가죽 모자', 'Cap'], mail: ['사슬 투구', 'Coif'], plate: ['투구', 'Helm'] },
  armor: { cloth: ['로브', 'Robe'], leather: ['가죽 갑옷', 'Jerkin'], mail: ['사슬 갑옷', 'Hauberk'], plate: ['판금 갑옷', 'Plate'] },
  gloves: { cloth: ['장갑', 'Gloves'], leather: ['가죽 장갑', 'Grips'], mail: ['사슬 장갑', 'Mitts'], plate: ['건틀릿', 'Gauntlets'] },
  boots: { cloth: ['신발', 'Slippers'], leather: ['가죽 부츠', 'Boots'], mail: ['사슬 장화', 'Chain Boots'], plate: ['각반', 'Greaves'] },
};

const ACC_NOUN: Record<AccessoryKind, [string, string]> = {
  ring: ['반지', 'Ring'],
  necklace: ['목걸이', 'Necklace'],
  charm: ['부적', 'Charm'],
  earring: ['귀걸이', 'Earring'],
  bracelet: ['팔찌', 'Bracelet'],
  relic: ['유물', 'Relic'],
};

const FLAT_KEYS = new Set<keyof StatBlock>(['hp', 'mp', 'atk', 'def', 'matk', 'str', 'int', 'dex', 'luk']);
/** Flat stats of a Legendary piece are about this much lower than a Mythic one. */
const GRADE_STEP = 1.65;
const MYTHIC = RARITIES.indexOf('mythic');

/** The strongest non-unique piece of a family (highest grade, then level). */
function topOf(items: ItemDef[]): ItemDef {
  return items.filter((i) => !i.unique).sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || (b.level ?? 0) - (a.level ?? 0))[0];
}

/** Scales a family's best stats to an ascended grade (k = 1 for S … 7 for Universal Secret). */
function scaleStats(base: ItemDef, tier: TierDef, k: number, bonus: StatBlock): StatBlock {
  const toMythic = GRADE_STEP ** Math.max(0, MYTHIC - RARITIES.indexOf(base.rarity));
  const out: StatBlock = {};
  for (const [key, v] of Object.entries(base.stats ?? {}) as [keyof StatBlock, number][]) {
    out[key] = FLAT_KEYS.has(key) ? Math.round(v * toMythic * tier.flat) : Math.round(v * (1 + 0.12 * k));
  }
  for (const [key, v] of Object.entries(bonus) as [keyof StatBlock, number][]) out[key] = (out[key] ?? 0) + v;
  return out;
}

const ASC_LEVEL = 100;
/** Mythic-level price ×3 per grade (a piece is worth three of the grade below). */
const ascPrice = (k: number, mult = 1) => Math.round((400 * ASC_LEVEL * 3 ** k * mult) / 10) * 10;

function build(): ItemDef[] {
  const out: ItemDef[] = [];
  ASCENDED_TIERS.forEach((tier, i) => {
    const k = i + 1;
    const common = { category: 'equipment' as const, rarity: tier.rarity, tint: tier.tint, level: ASC_LEVEL, gacha: true };
    const name = (noun: [string, string]) => ({ name: `${tier.ko}의 ${noun[0]}`, nameEn: `${tier.en} ${noun[1]}`, desc: tier.desc.replace('{n}', noun[0]) });
    for (const kind of WEAPON_KIND_ORDER) {
      const base = topOf(WEAPONS.filter((w) => w.kind === kind));
      out.push({ ...common, ...name(WEAPON_NOUN[kind]), id: `asc_${tier.rarity}_${kind}`, slot: 'weapon', kind, icon: WEAPON_KINDS[kind].icon, price: ascPrice(k), stats: scaleStats(base, tier, k, { dmg: 2 * k }) });
    }
    for (const slot of ARMOR_SLOTS) {
      for (const material of ARMOR_MATERIAL_ORDER) {
        const base = topOf(ARMORS.filter((a) => a.slot === slot && a.material === material));
        out.push({ ...common, ...name(ARMOR_NOUN[slot][material]), id: `asc_${tier.rarity}_${slot}_${material}`, slot, material, icon: DEFAULT_ICON[slot][material], price: ascPrice(k, slot === 'armor' ? 1 : 0.85), stats: scaleStats(base, tier, k, { hpPct: k }) });
      }
    }
    for (const accKind of ACC_KIND_ORDER) {
      const base = topOf(ACCESSORIES.filter((a) => a.accKind === accKind));
      out.push({ ...common, ...name(ACC_NOUN[accKind]), id: `asc_${tier.rarity}_${accKind}`, slot: 'accessory', accKind, icon: ACC_KINDS[accKind].icon, price: ascPrice(k, 1.1), stats: scaleStats(base, tier, k, { expBonus: k, goldBonus: k }) });
    }
  });
  return out;
}

export const ASCENDED_GEAR: ItemDef[] = build();
export const ASCENDED_PER_TIER = WEAPON_KIND_ORDER.length + ARMOR_SLOTS.length * ARMOR_MATERIAL_ORDER.length + ACC_KIND_ORDER.length;
/** Sanity: one tier entry per ascended grade. */
export const ASCENDED_TIER_RARITIES = ASCENDED_TIERS.map((t) => t.rarity);
if (ASCENDED_TIER_RARITIES.join() !== ASCENDED_RARITIES.join()) throw new Error('ASCENDED_TIERS out of sync with ASCENDED_RARITIES');
