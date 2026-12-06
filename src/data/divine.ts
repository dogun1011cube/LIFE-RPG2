import type { EquipSlot, IconId, ItemDef, StatBlock } from '../game/types';
import { ACC_KIND_ORDER } from './accessories';
import { ARMOR_MATERIAL_ORDER } from './armor';
import { ASCENDED_GEAR } from './ascended';
import { WEAPON_KIND_ORDER } from './weapons';

// ─────────────────────────────────────────────────────────────
// DIVINE GEAR (디바인) — one piece per slot, above Universal Secret.
// Never from the 3 → 1 synthesis, summons, drops or shops: a Divine piece is
// made by fusing EVERY Universal Secret piece of its slot (src/game/divine.ts):
//   무기 15종 · 투구 4종 · 갑옷 4종 · 장갑 4종 · 신발 4종 · 장신구 6종.
// It keeps everything the parts had, stacked:
//   · stats = the sum of all its parts × DIVINE_BOOST
//   · weapon → the passives of all 15 weapon kinds
//   · armor  → counts as one piece of every material (all four set bonuses)
//   · accessory → the passives of all 6 accessory kinds
// ─────────────────────────────────────────────────────────────

/** Stats of a Divine piece vs. the plain sum of its Universal Secret parts. */
export const DIVINE_BOOST = 1.3;
export const DIVINE_TINT = '#ff9cf2';

interface DivineSlotDef {
  slot: EquipSlot;
  id: string;
  name: string;
  nameEn: string;
  icon: IconId;
  /** What the piece is fused from ("모든 종류의 유니버셜 시크릿 무기 15개"). */
  partsText: string;
  desc: string;
}

const DEFS: DivineSlotDef[] = [
  { slot: 'weapon', id: 'div_weapon', name: '창세의 신병기', nameEn: 'Genesis Armament', icon: 'div_weapon', partsText: '무기 15종', desc: '열다섯 가지 유니버셜 시크릿 무기를 하나로 벼려 낸 신의 병기. 모든 무기 계열의 효과를 한꺼번에 지닌다.' },
  { slot: 'helmet', id: 'div_helmet', name: '창세의 왕관', nameEn: 'Genesis Crown', icon: 'div_helmet', partsText: '투구 4종', desc: '네 소재의 유니버셜 시크릿 투구가 녹아든 후광의 왕관. 모든 소재로 취급되어 세트 효과를 전부 채운다.' },
  { slot: 'armor', id: 'div_armor', name: '창세의 성의', nameEn: 'Genesis Vestment', icon: 'div_armor', partsText: '갑옷 4종', desc: '천·가죽·사슬·판금의 유니버셜 시크릿 갑옷을 하나로 엮은 성스러운 옷. 모든 소재로 취급된다.' },
  { slot: 'gloves', id: 'div_gloves', name: '창세의 권능 장갑', nameEn: 'Genesis Gauntlets', icon: 'div_gloves', partsText: '장갑 4종', desc: '세계를 빚은 손을 본뜬 장갑. 네 소재의 유니버셜 시크릿 장갑이 깃들어 모든 소재로 취급된다.' },
  { slot: 'boots', id: 'div_boots', name: '창세의 천익 신발', nameEn: 'Genesis Wingtreads', icon: 'div_boots', partsText: '신발 4종', desc: '천사와 악마의 날개가 돋아난 신발. 네 소재의 유니버셜 시크릿 신발이 깃들어 모든 소재로 취급된다.' },
  { slot: 'accessory', id: 'div_accessory', name: '창세의 신물', nameEn: 'Genesis Relic', icon: 'div_relic', partsText: '장신구 6종', desc: '빛과 어둠의 두 구슬이 서로를 도는 신물. 여섯 가지 장신구의 효과를 한꺼번에 지닌다.' },
];

/** The Universal Secret pieces a Divine piece of this slot is fused from (one of each). */
export function divineParts(slot: EquipSlot): ItemDef[] {
  return ASCENDED_GEAR.filter((i) => i.rarity === 'universal' && i.slot === slot);
}

function sumStats(parts: ItemDef[]): StatBlock {
  const out: StatBlock = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.stats ?? {}) as [keyof StatBlock, number][]) out[k] = (out[k] ?? 0) + v;
  for (const k of Object.keys(out) as (keyof StatBlock)[]) out[k] = Math.round(out[k]! * DIVINE_BOOST);
  return out;
}

function build(): ItemDef[] {
  return DEFS.map((d) => {
    const parts = divineParts(d.slot);
    const fam: Partial<ItemDef> =
      d.slot === 'weapon' ? { kinds: [...WEAPON_KIND_ORDER] } : d.slot === 'accessory' ? { accKinds: [...ACC_KIND_ORDER] } : { materials: [...ARMOR_MATERIAL_ORDER] };
    return {
      id: d.id,
      name: d.name,
      nameEn: d.nameEn,
      desc: d.desc,
      category: 'equipment',
      slot: d.slot,
      rarity: 'divine',
      tint: DIVINE_TINT,
      icon: d.icon,
      level: 100,
      unique: true,
      // Worth all of its parts (and a bit more).
      price: Math.round(parts.reduce((a, p) => a + p.price, 0) * DIVINE_BOOST),
      stats: sumStats(parts),
      ...fam,
    };
  });
}

export const DIVINE_GEAR: ItemDef[] = build();
export const DIVINE_SLOTS: EquipSlot[] = DEFS.map((d) => d.slot);
export const divinePartsText = (slot: EquipSlot) => DEFS.find((d) => d.slot === slot)?.partsText ?? '';
export const divineItemOf = (slot: EquipSlot) => DIVINE_GEAR.find((d) => d.slot === slot)!;
