import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { accessoryPassive } from '../data/accessories';
import { ACC_KINDS, ACC_KIND_ORDER } from '../data/accessories';
import { ARMOR_MATERIAL_ORDER, armorSetBonuses } from '../data/armor';
import { DIVINE_BOOST, DIVINE_GEAR, DIVINE_SLOTS, divineItemOf, divineParts } from '../data/divine';
import { runeId } from '../data/gems';
import { getItem } from '../data/items';
import { getCharacter, HERO_DMG_MULT, HERO_HP_MULT } from '../data/characters';
import { CREATOR_RARITY, CREATOR_REVIVE_PCT, ELEMENTAL_MAX_RARITY, ELEMENTAL_PETS, GOD_DUST, GOD_RARITY, nextPetRarity, PET_ACT_MULT, PET_GRADE_MULT, PET_RARITIES, petPassive, PETS } from '../data/pets';
import { WEAPON_KIND_ORDER, WEAPON_KINDS, weaponPassive } from '../data/weapons';
import { ICON_DENSITY, ICONS } from '../render/sprites';
import { createBattle, resolveTurn, skillState, spawnMonster } from './battle';
import type { Ctx } from './core';
import { addItem, makeCtx } from './core';
import { checkDivine, fuseDivine } from './divine';
import { nextRarity, synthCandidates } from './inventory';
import { addPet, createWorldCreator, dismantleBlocker, dismantleGod, setActivePet } from './pets';
import { deriveStats } from './progression';
import { seeded } from './rng';
import { createNewGame, normalizeState } from './state';
import type { EquipSlot, GameState, StatBlock } from './types';
import { RARITIES, TOP_RARITY } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const sum = (b: StatBlock) => Object.values(b).reduce((a, v) => a + (v || 0), 0);

/** A save holding one of every Universal Secret piece of `slot` (minus `skip` of them). */
function withParts(slot: EquipSlot, skip = 0) {
  return produce(createNewGame('div'), (d) => {
    for (const p of divineParts(slot).slice(skip)) addItem(d as GameState, p.id, 1, undefined, false);
  });
}

describe('Divine gear data', () => {
  it('is a grade above Universal Secret, outside the 3 → 1 synthesis ladder', () => {
    expect(RARITIES[RARITIES.length - 1]).toBe('divine');
    expect(RARITIES.indexOf('divine')).toBe(RARITIES.indexOf(TOP_RARITY) + 1);
    expect(nextRarity(TOP_RARITY)).toBeNull();
    expect(nextRarity('divine')).toBeNull();
    // neither Divine pieces nor their Universal parts are 3 → 1 synthesis material
    const s = produce(withParts('weapon'), (d) => {
      for (const g of DIVINE_GEAR) addItem(d as GameState, g.id, 1, undefined, false);
    });
    expect(synthCandidates(s)).toHaveLength(0);
  });

  it('one piece per slot, fused from every Universal Secret piece of that slot', () => {
    expect(DIVINE_GEAR).toHaveLength(6);
    expect(DIVINE_SLOTS).toEqual(['weapon', 'helmet', 'armor', 'gloves', 'boots', 'accessory']);
    expect(divineParts('weapon')).toHaveLength(15);
    for (const sl of ['helmet', 'armor', 'gloves', 'boots'] as EquipSlot[]) expect(divineParts(sl)).toHaveLength(4);
    expect(divineParts('accessory')).toHaveLength(6);
    // one of each kind / material
    expect(new Set(divineParts('weapon').map((p) => p.kind)).size).toBe(15);
    expect(new Set(divineParts('armor').map((p) => p.material)).size).toBe(4);
    expect(new Set(divineParts('accessory').map((p) => p.accKind)).size).toBe(6);
    for (const d of DIVINE_GEAR) {
      expect(d.rarity).toBe('divine');
      expect(d.unique).toBe(true); // never from drops / summons / shops
      expect(getItem(d.id)).toBe(d);
      expect(ICONS[d.icon ?? d.id], d.id).toBeTruthy();
    }
    expect(ICONS.goddust).toBeTruthy();
  });

  it('stats = the sum of all its parts × DIVINE_BOOST (higher than every part together)', () => {
    for (const sl of DIVINE_SLOTS) {
      const parts = divineParts(sl);
      const def = divineItemOf(sl);
      const raw: StatBlock = {};
      for (const p of parts) for (const [k, v] of Object.entries(p.stats ?? {}) as [keyof StatBlock, number][]) raw[k] = (raw[k] ?? 0) + v;
      for (const [k, v] of Object.entries(raw) as [keyof StatBlock, number][]) {
        expect(def.stats![k], `${sl} ${k}`).toBe(Math.round(v * DIVINE_BOOST));
        expect(def.stats![k]!).toBeGreaterThan(v);
      }
    }
  });

  it('stacks every effect of its parts: all weapon / accessory passives, every armor set', () => {
    const w = divineItemOf('weapon');
    expect(w.kinds).toEqual(WEAPON_KIND_ORDER);
    const wp = weaponPassive(w);
    for (const k of WEAPON_KIND_ORDER) for (const key of Object.keys(WEAPON_KINDS[k].passive) as (keyof StatBlock)[]) expect(wp[key], `${k} ${key}`).toBeGreaterThanOrEqual(WEAPON_KINDS[k].passive[key]!);
    expect(sum(wp)).toBeCloseTo(WEAPON_KIND_ORDER.reduce((a, k) => a + sum(WEAPON_KINDS[k].passive), 0), 6);

    const a = divineItemOf('accessory');
    expect(a.accKinds).toEqual(ACC_KIND_ORDER);
    expect(sum(accessoryPassive(a))).toBeCloseTo(ACC_KIND_ORDER.reduce((acc, k) => acc + sum(ACC_KINDS[k].passive), 0), 6);

    // the 4 Divine armor pieces count as 4 pieces of every material → every material's full set
    const armor = (['helmet', 'armor', 'gloves', 'boots'] as EquipSlot[]).map(divineItemOf);
    for (const d of armor) expect(d.materials).toEqual(ARMOR_MATERIAL_ORDER);
    const sets = armorSetBonuses(armor);
    expect(sets.map((x) => x.material)).toEqual(ARMOR_MATERIAL_ORDER);
    for (const st of sets) {
      expect(st.count).toBe(4);
      expect(st.next).toBeUndefined(); // nothing left to unlock
    }
  });
});

describe('Divine fusion', () => {
  it('needs every part: one missing → refused', () => {
    const s = withParts('armor', 1);
    const chk = checkDivine(s, 'armor');
    expect(chk.ok).toBe(false);
    expect(chk.missing).toBe(1);
    expect(() => run(s, (d, c) => fuseDivine(d, c, 'armor'))).toThrow();
  });

  it('turns all 15 Universal weapons into the Divine weapon, free', () => {
    const s = withParts('weapon');
    expect(checkDivine(s, 'weapon').ok).toBe(true);
    const gold = s.player.gold;
    const { s: n, out } = run(s, (d, c) => fuseDivine(d, c, 'weapon'));
    expect(out.consumed).toBe(15);
    expect(n.player.gold).toBe(gold);
    expect(n.inventory.filter((e) => getItem(e.itemId).rarity === TOP_RARITY)).toHaveLength(0);
    const div = n.inventory.filter((e) => e.itemId === 'div_weapon');
    expect(div).toHaveLength(1);
    expect(div[0].locked).toBe(true);
    expect(n.discovered).toContain('div_weapon');
  });

  it('equipped / locked / invested parts: keeps the best + / ★ / sockets, returns runes, equips in place', () => {
    const base = withParts('weapon');
    const s = produce(base, (d) => {
      const parts = divineParts('weapon').map((p) => d.inventory.find((e) => e.itemId === p.id)!);
      d.player.equipment.weapon = parts[0].uid;
      parts[1].locked = true;
      parts[2].plus = 10;
      parts[2].star = 3;
      parts[2].runes = [runeId('ruin', 2), runeId('edge', 1)];
      parts[3].runeSlots = 2;
      parts[4].plus = 7;
    });
    const chk = checkDivine(s, 'weapon');
    expect(chk).toMatchObject({ ok: true, equippedCount: 1, lockedCount: 1, plus: 10, star: 3, runeSlots: 2, runesBack: 2 });
    const { s: n, out } = run(s, (d, c) => fuseDivine(d, c, 'weapon'));
    const e = n.inventory.find((x) => x.uid === out.uid)!;
    expect(e).toMatchObject({ itemId: 'div_weapon', plus: 10, star: 3, runeSlots: 2, locked: true });
    expect(out.equippedAt).toBe('weapon');
    expect(n.player.equipment.weapon).toBe(out.uid);
    expect(n.inventory.find((x) => x.itemId === runeId('ruin', 2))?.qty).toBe(1);
    expect(n.inventory.find((x) => x.itemId === runeId('edge', 1))?.qty).toBe(1);
    // the hero is stronger with the Divine weapon than with the Universal one it replaced
    expect(deriveStats(n).atk).toBeGreaterThan(deriveStats(s).atk);
  });

  it('two Divine accessories can be worn (both accessory slots)', () => {
    const s = produce(withParts('accessory'), (d) => {
      const parts = divineParts('accessory').map((p) => d.inventory.find((e) => e.itemId === p.id)!);
      d.player.equipment.acc1 = parts[0].uid;
      d.player.equipment.acc2 = parts[1].uid;
    });
    const { s: n, out } = run(s, (d, c) => fuseDivine(d, c, 'accessory'));
    expect(out.equippedAt).toBe('acc1');
    expect(n.player.equipment.acc1).toBe(out.uid);
    expect(n.player.equipment.acc2).toBeNull(); // its part was used up
  });
});

/** A save with GOD pets at the given awakening levels (+ a lead Undine). */
function gods(...awaken: number[]) {
  return produce(createNewGame('dust'), (d) => {
    addPet(d, null, 'undine', 'common');
    for (const a of awaken) addPet(d, null, 'god', GOD_RARITY, a);
  });
}

describe('GOD dismantle → god dust → World Creator', () => {
  it('only a GOD awakened to ★5 and unlocked can be dismantled', () => {
    const s = gods(4, 5);
    const [lead, g4, g5] = s.pets;
    expect(dismantleBlocker(lead)).toMatch('GOD');
    expect(dismantleBlocker(g4)).toMatch('5단계');
    expect(dismantleBlocker(g5)).toBeNull();
    expect(dismantleBlocker({ ...g5, locked: true })).toMatch('잠긴');
    expect(() => run(s, (d, c) => dismantleGod(d, c, g4.uid))).toThrow();
    expect(() => run(s, (d, c) => dismantleGod(d, c, lead.uid))).toThrow();
  });

  it('the GOD is gone and 1–3 god dust drop (every amount appears)', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const s = gods(5);
      const god = s.pets[1];
      const { s: n, out } = run(s, (d, c) => dismantleGod(d, c, god.uid), seed);
      expect(out.dust).toBeGreaterThanOrEqual(GOD_DUST.min);
      expect(out.dust).toBeLessThanOrEqual(GOD_DUST.max);
      expect(n.player.godDust).toBe(out.dust);
      expect(n.pets.some((p) => p.uid === god.uid)).toBe(false);
      expect(n.stats.godsDismantled).toBe(1);
      seen.add(out.dust);
    }
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it('a deployed GOD leaves the party when dismantled', () => {
    let s = gods(5);
    const god = s.pets[1];
    s = run(s, (d, c) => setActivePet(d, c, god.uid)).s;
    expect(s.player.activePet).toBe(god.uid);
    const { s: n } = run(s, (d, c) => dismantleGod(d, c, god.uid));
    expect(n.player.activePet).not.toBe(god.uid);
    expect(n.player.subPets).not.toContain(god.uid);
  });

  it('150 god dust → the World Creator (Divine grade, locked)', () => {
    const poor = produce(createNewGame('c'), (d) => {
      d.player.godDust = GOD_DUST.creatorCost - 1;
    });
    expect(() => run(poor, (d, c) => createWorldCreator(d, c))).toThrow();
    const rich = produce(poor, (d) => {
      d.player.godDust = GOD_DUST.creatorCost + 7;
    });
    const { s: n, out } = run(rich, (d, c) => createWorldCreator(d, c));
    expect(out).toMatchObject({ kind: 'creator', rarity: CREATOR_RARITY, locked: true });
    expect(n.player.godDust).toBe(7);
    expect(n.stats.creatorsMade).toBe(1);
  });
});

describe('World Creator', () => {
  it('is the top grade, cannot merge further, and outclasses the GOD', () => {
    expect(CREATOR_RARITY).toBe('divine');
    expect(PET_RARITIES[PET_RARITIES.length - 1]).toBe(CREATOR_RARITY);
    expect(PET_GRADE_MULT.divine).toBeGreaterThan(PET_GRADE_MULT.god);
    expect(nextPetRarity(CREATOR_RARITY, 'creator')).toBeNull();
    expect(PETS.creator.creator).toBe(true);
    const creator = petPassive('creator', CREATOR_RARITY);
    const god = petPassive('god', GOD_RARITY);
    for (const [stat, v] of Object.entries(god) as [keyof StatBlock, number][]) expect(creator[stat], stat).toBeGreaterThan(v);
    // a 24×24 logical icon, stored at ICON_DENSITY× detail
    expect(ICONS.pet_creator).toHaveLength(24 * ICON_DENSITY);
    expect(ICONS.pet_creator.every((r) => r.length === 24 * ICON_DENSITY)).toBe(true);
  });

  it('re-creates the fallen hero once per battle (HP / MP at CREATOR_REVIVE_PCT %)', () => {
    const s = createNewGame('rev');
    const d = deriveStats(s);
    const m = spawnMonster('golem', 1);
    m.hp = m.maxHp = 1e15;
    m.atk = 1e15;
    m.skillRate = 0;
    let b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, 1, 0, 0, 'swordsman', { kind: 'creator', rarity: CREATOR_RARITY, awaken: 0 });
    const rng = seeded(3);
    const r1 = resolveTurn(b, { type: 'defend' }, rng);
    expect(r1.events.some((e) => e.k === 'petSkill' && e.name === '창조의 가호')).toBe(true);
    expect(r1.state.player.hp).toBe(Math.round((r1.state.player.maxHp * CREATOR_REVIVE_PCT) / 100));
    expect(r1.state.player.mp).toBe(Math.round((r1.state.player.maxMp * CREATOR_REVIVE_PCT) / 100));
    expect(r1.events.some((e) => e.k === 'defeat')).toBe(false);
    b = r1.state;
    // the second fall is final
    let defeated = false;
    for (let i = 0; i < 5 && !defeated; i++) {
      const r = resolveTurn(b, { type: 'defend' }, rng);
      defeated = r.events.some((e) => e.k === 'defeat');
      expect(r.events.some((e) => e.k === 'petSkill' && e.name === '창조의 가호')).toBe(false);
      b = r.state;
    }
    expect(defeated).toBe(true);
  });
});

describe('Elemental pets cap at Mythic', () => {
  it('no elemental merge goes past Mythic; secret pets still climb to Universal', () => {
    expect(ELEMENTAL_MAX_RARITY).toBe('mythic');
    for (const k of ELEMENTAL_PETS) expect(nextPetRarity('mythic', k), k).toBeNull();
    expect(nextPetRarity('mythic', 'angel')).not.toBeNull();
    expect(nextPetRarity('supersecret', 'angel')).toBe(TOP_RARITY);
  });

  it('normalize deletes elemental pets above Mythic and fixes the party', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    old.pets = [
      { uid: 'a', kind: 'undine', rarity: 'ultra', obtainedAt: 0 },
      { uid: 'b', kind: 'salamander', rarity: 'mythic', obtainedAt: 0 },
      { uid: 'c', kind: 'bell', rarity: 's', obtainedAt: 0 },
      { uid: 'd', kind: 'angel', rarity: 'universal', obtainedAt: 0 },
      { uid: 'e', kind: 'creator', rarity: 'universal', obtainedAt: 0 },
      { uid: 'f', kind: 'devil', rarity: 'divine', obtainedAt: 0 },
    ];
    old.player.activePet = 'a';
    old.player.subPets = ['c', 'd'];
    old.player.godDust = -4;
    const n = normalizeState(old);
    expect(n.pets.map((p) => p.uid)).toEqual(['b', 'd', 'e', 'f']);
    expect(n.pets.find((p) => p.uid === 'e')!.rarity).toBe(CREATOR_RARITY); // the creator is always Divine
    expect(n.pets.find((p) => p.uid === 'f')!.rarity).toBe(TOP_RARITY); // only the creator may be Divine
    expect(n.player.activePet === null || n.pets.some((p) => p.uid === n.player.activePet)).toBe(true);
    expect(n.player.activePet).not.toBe('a');
    expect(n.player.subPets).not.toContain('c');
    expect(n.player.godDust).toBe(0);
  });
});

describe('Balance patch: pets support the hero', () => {
  /**
   * Damage split over 12 turns vs. a monster that never dies (hero hits vs. pet hits + DoTs),
   * for an endgame hero: Universal Secret gear +10, best ready skill each turn.
   */
  function split(pets: { kind: 'god' | 'creator' | 'angel' | 'devil'; rarity: string; awaken: number }[]) {
    const s = produce(createNewGame('bal'), (dr) => {
      dr.player.totalExp = 5e7;
      const ids = ['asc_universal_sword', 'asc_universal_helmet_plate', 'asc_universal_armor_plate', 'asc_universal_gloves_plate', 'asc_universal_boots_plate', 'asc_universal_ring', 'asc_universal_relic'];
      const pos = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'acc1', 'acc2'] as const;
      dr.inventory = ids.map((itemId, i) => ({ uid: 'g' + i, itemId, qty: 1, plus: 10, obtainedAt: 0 }));
      pos.forEach((p, i) => (dr.player.equipment[p] = 'g' + i));
      // the party is owned and deployed, so its passives count toward the hero's stats too
      dr.pets = pets.map((p, i) => ({ uid: 'p' + i, kind: p.kind, rarity: p.rarity as never, obtainedAt: 0, awaken: p.awaken }));
      dr.player.petSlots = pets.length - 1;
      dr.player.activePet = 'p0';
      dr.player.subPets = dr.pets.slice(1).map((p) => p.uid);
    });
    const d = deriveStats(s);
    const skills = getCharacter('swordsman').skills.filter((x) => x.power).sort((a, c) => (c.power || 0) * (c.hits || 1) - (a.power || 0) * (a.hits || 1));
    const m = spawnMonster('golem', d.level);
    m.hp = m.maxHp = 1e14;
    m.atk = 1;
    m.skillRate = 0;
    let b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 0, 'swordsman', pets.map((p) => ({ ...p, rarity: p.rarity as never })));
    const rng = seeded(1);
    let hero = 0;
    let pet = 0;
    for (let t = 0; t < 12; t++) {
      const sk = skills.find((x) => skillState(b, x).ready);
      const r = resolveTurn(b, sk ? { type: 'skill', skillId: sk.id } : { type: 'attack' }, rng);
      let hp = b.monster.hp;
      for (const e of r.events) {
        if (!('mHp' in e) || typeof e.mHp !== 'number') continue;
        const dmg = Math.max(0, hp - e.mHp);
        hp = e.mHp;
        if (e.k === 'petAct' || e.k === 'mDot') pet += dmg;
        else hero += dmg;
      }
      b = r.state;
    }
    return { hero, pet };
  }

  it('★5 GOD / World Creator parties deal a real share of the damage, but less than the hero', () => {
    for (const party of [
      [{ kind: 'god' as const, rarity: GOD_RARITY, awaken: 5 }],
      [{ kind: 'creator' as const, rarity: CREATOR_RARITY, awaken: 5 }],
      [
        { kind: 'god' as const, rarity: GOD_RARITY, awaken: 5 },
        { kind: 'angel' as const, rarity: TOP_RARITY, awaken: 5 },
        { kind: 'devil' as const, rarity: TOP_RARITY, awaken: 5 },
      ],
    ]) {
      const { hero, pet } = split(party);
      const name = party.map((p) => p.kind).join('+');
      expect(pet, name).toBeLessThan(hero);
      expect(pet / (hero + pet), name).toBeGreaterThan(0.15); // …but still a real share of the damage
    }
  });

  it('the hero gets +20% HP and damage; pet multipliers stay ordered by grade', () => {
    expect(HERO_HP_MULT).toBe(1.2);
    expect(HERO_DMG_MULT).toBe(1.2);
    const acts = PET_RARITIES.map((r) => PET_ACT_MULT[r]);
    const pass = PET_RARITIES.map((r) => PET_GRADE_MULT[r]);
    for (let i = 1; i < acts.length; i++) {
      expect(acts[i]).toBeGreaterThan(acts[i - 1]);
      expect(pass[i]).toBeGreaterThan(pass[i - 1]);
      expect(acts[i]).toBeLessThanOrEqual(pass[i]); // actions grow slower than passives
    }
    expect(PET_ACT_MULT.divine).toBeLessThanOrEqual(PET_GRADE_MULT.divine / 2);
  });
});
