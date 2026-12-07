import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { AWAKEN_MAX } from '../data/gems';
import { GOD_FUSION, GOD_RARITY, GOD_TYPES, godFusionGathered, godFusionVisible, nextPetRarity, PET_GRADE_MULT, PET_ORDER, PET_RARITIES, PET_RARITY_INFO, petAction, petAwakenSkill, petHitType, petPassive, PETS } from '../data/pets';
import type { PetKind } from '../data/pets';
import { ICON_DENSITY, ICONS } from '../render/sprites';
import { createBattle, resolveTurn, spawnMonster } from './battle';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { addPet, checkPetMerge, fuseGod, godFusionCounts, godFusionMaterials, mergeAllPets, revealGodFusion, setActivePet } from './pets';
import { deriveStats, gearStats } from './progression';
import { seeded } from './rng';
import { createNewGame, normalizeState } from './state';
import type { GameState, StatBlock } from './types';
import { TOP_RARITY } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

/** A save with `angels` Universal Secret Angels and `devils` Universal Secret Devils (+ a lead Undine). */
function godGame(angels = 3, devils = 3, awaken: number[] = []) {
  return produce(createNewGame('god'), (d) => {
    addPet(d, null, 'undine', 'common'); // the lead (not material)
    for (let i = 0; i < angels; i++) addPet(d, null, 'angel', TOP_RARITY, awaken[i] ?? 0);
    for (let i = 0; i < devils; i++) addPet(d, null, 'devil', TOP_RARITY, awaken[angels + i] ?? 0);
  });
}

const sum = (b: StatBlock) => Object.values(b).reduce((a, v) => a + (v || 0), 0);

describe('GOD pet data', () => {
  it('GOD is its own grade above Universal Secret, stronger than every other grade', () => {
    // GOD sits right above Universal Secret; only the World Creator's Divine grade is higher
    expect(PET_RARITIES.slice(-2)).toEqual([GOD_RARITY, 'divine']);
    expect(PET_RARITIES.indexOf(GOD_RARITY)).toBe(PET_RARITIES.indexOf(TOP_RARITY) + 1);
    expect(PET_RARITY_INFO.god.ko).toBe('GOD');
    expect(PET_GRADE_MULT.god).toBeGreaterThan(PET_GRADE_MULT.universal);
    expect(PET_ORDER).toContain('god');
    expect(PETS.god.god).toBe(true);
    // a 16×16 logical icon, stored at ICON_DENSITY× detail
    expect(ICONS.pet_god).toHaveLength(16 * ICON_DENSITY);
    expect(ICONS.pet_god.every((r) => r.length === 16 * ICON_DENSITY)).toBe(true);
  });

  it("has every pet's passive stats, each higher than the best pet of any kind has", () => {
    const god = petPassive('god', GOD_RARITY);
    const others = PET_ORDER.filter((k) => k !== 'god' && k !== 'creator');
    for (const k of others) {
      const best = petPassive(k, PETS[k].secret ? TOP_RARITY : 'mythic');
      for (const [stat, v] of Object.entries(best) as [keyof StatBlock, number][]) expect(god[stat], `${k} ${stat}`).toBeGreaterThan(v);
    }
    // more than the Universal Angel and Devil together, overall
    expect(sum(god)).toBeGreaterThan(sum(petPassive('angel', TOP_RARITY)) + sum(petPassive('devil', TOP_RARITY)));
  });

  it("has every pet's battle action (all 5 attack types, heal, MP, drain), stronger", () => {
    const a = petAction('god', GOD_RARITY);
    expect(a.types).toEqual(GOD_TYPES);
    expect(new Set(Array.from({ length: a.hits! }, (_, i) => petHitType(a, i)))).toEqual(new Set(['phys', 'magic', 'fire', 'poison', 'holy']));
    const total = (k: PetKind) => {
      const x = petAction(k, k === 'god' ? GOD_RARITY : PETS[k].secret ? TOP_RARITY : 'mythic');
      return (x.attack ?? 0) * (x.hits ?? 1);
    };
    for (const k of PET_ORDER.filter((x) => x !== 'god' && x !== 'creator')) {
      const x = petAction(k, PETS[k].secret ? TOP_RARITY : 'mythic');
      expect(total('god'), k).toBeGreaterThan(total(k));
      if (x.healPct) expect(a.healPct!).toBeGreaterThan(x.healPct);
      if (x.mpPct) expect(a.mpPct!).toBeGreaterThan(x.mpPct);
      if (x.drainPct) expect(a.drainPct!).toBeGreaterThan(x.drainPct);
    }
    // the awakening skill has every awakening effect
    const w = petAwakenSkill('god', GOD_RARITY, 1);
    expect(w.types).toEqual(GOD_TYPES);
    expect(w.burnPct && w.defDown && w.drainPct && w.healPct && w.mpPct && w.cleanse && w.pierce).toBeTruthy();
    expect(w.attack! * w.hits!).toBeGreaterThan(petAwakenSkill('devil', TOP_RARITY, 1).attack!);
  });

  it('never merges further', () => {
    expect(nextPetRarity(GOD_RARITY, 'god')).toBeNull();
    expect(nextPetRarity(GOD_RARITY)).toBeNull();
    const s = produce(createNewGame('g'), (d) => {
      addPet(d, null, 'undine', 'common');
      for (let i = 0; i < 3; i++) addPet(d, null, 'god', GOD_RARITY);
    });
    expect(checkPetMerge(s, s.pets.slice(1).map((p) => p.uid)).ok).toBe(false);
    expect(() => run(s, (d, c) => mergeAllPets(d, c, TOP_RARITY))).toThrow();
  });
});

describe('divine fusion', () => {
  it('3 Universal Angels + 3 Universal Devils → one GOD', () => {
    const s = godGame();
    expect(godFusionCounts(s)).toEqual({ angel: 3, devil: 3 });
    expect(godFusionMaterials(s)).toHaveLength(6);
    const { s: after, out, ctx } = run(s, (d, c) => fuseGod(d, c));
    expect(out.kind).toBe('god');
    expect(out.rarity).toBe(GOD_RARITY);
    expect(after.pets.filter((p) => p.kind === 'angel' || p.kind === 'devil')).toHaveLength(0);
    expect(after.pets.filter((p) => p.kind === 'god')).toHaveLength(1);
    expect(after.pets.some((p) => p.kind === 'undine')).toBe(true); // the lead is untouched
    expect(after.stats.godFusions).toBe(1);
    expect(ctx.events.some((e) => e.type === 'sfx' && e.name === 'godDescend')).toBe(true);
  });

  it('needs all six, Universal grade, not deployed or locked', () => {
    expect(godFusionMaterials(godGame(3, 2))).toBeNull();
    expect(() => run(godGame(2, 3), (d, c) => fuseGod(d, c))).toThrow(/천사 3마리/);
    // a Super Secret angel does not count
    const low = produce(godGame(2, 3), (d) => {
      addPet(d, null, 'angel', 'supersecret');
    });
    expect(godFusionMaterials(low)).toBeNull();
    // locked / deployed angels are skipped
    const locked = produce(godGame(), (d) => {
      d.pets.find((p) => p.kind === 'angel')!.locked = true;
    });
    expect(godFusionMaterials(locked)).toBeNull();
    const g = godGame();
    const deployed = run(g, (d, c) => setActivePet(d, c, g.pets.find((p) => p.kind === 'devil')!.uid)).s;
    expect(godFusionCounts(deployed).devil).toBe(2);
    expect(godFusionMaterials(deployed)).toBeNull();
  });

  it('the GOD inherits the highest awakening level; the extra pets are the least awakened', () => {
    // 4 angels (levels 0, 2, 0, 1) + 3 devils (levels 0, 0, 4)
    const s = godGame(4, 3, [0, 2, 0, 1, 0, 0, 4]);
    const mats = godFusionMaterials(s)!;
    const angelLv = mats.filter((p) => p.kind === 'angel').map((p) => p.awaken ?? 0);
    expect(angelLv).toEqual([2, 0, 0]); // the level-1 angel stays
    const after = run(s, (d, c) => fuseGod(d, c)).s;
    expect(after.pets.find((p) => p.kind === 'god')!.awaken).toBe(4);
    expect(after.pets.filter((p) => p.kind === 'angel').map((p) => p.awaken)).toEqual([1]);
    expect(4).toBeLessThanOrEqual(AWAKEN_MAX);
  });

  it('the GOD becomes the lead when no pet is deployed', () => {
    const s = produce(createNewGame('g'), (d) => {
      for (let i = 0; i < 3; i++) addPet(d, null, 'angel', TOP_RARITY);
      for (let i = 0; i < 3; i++) addPet(d, null, 'devil', TOP_RARITY);
      d.player.activePet = null;
    });
    const after = run(s, (d, c) => fuseGod(d, c)).s;
    expect(after.pets.find((p) => p.uid === after.player.activePet)!.kind).toBe('god');
  });
});

describe('GOD in play', () => {
  it('its passive goes into the gear stats when deployed', () => {
    const s = produce(createNewGame('g'), (d) => {
      addPet(d, null, 'god', GOD_RARITY);
    });
    const g = gearStats(s);
    const pas = petPassive('god', GOD_RARITY);
    expect(g.holyDmg).toBeGreaterThanOrEqual(pas.holyDmg!);
    expect(g.goldBonus).toBeGreaterThanOrEqual(pas.goldBonus!);
    expect(deriveStats(s).maxHp).toBeGreaterThan(deriveStats(createNewGame('x')).maxHp);
  });

  it('strikes with every attack type each turn, heals and casts its awakening', () => {
    const s = createNewGame('g');
    const d = deriveStats(s);
    const m = spawnMonster('golem', 1);
    m.hp = m.maxHp = 1e12;
    m.skillRate = 0;
    let b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, Math.floor(d.maxHp / 2), d.maxMp, 0, 'swordsman', { kind: 'god', rarity: GOD_RARITY, awaken: 3 });
    const rng = seeded(7);
    const r1 = resolveTurn(b, { type: 'defend' }, rng);
    const hits = r1.events.filter((e) => e.k === 'petAct') as { type?: string }[];
    expect(hits.map((h) => h.type)).toEqual(GOD_TYPES);
    expect(r1.state.player.hp).toBeGreaterThan(Math.floor(d.maxHp / 2)); // healed
    b = r1.state;
    const r2 = resolveTurn(b, { type: 'defend' }, rng); // turn 2: awakening (level 3 = every 2 turns)
    expect(r2.events.some((e) => e.k === 'petSkill')).toBe(true);
    expect(r2.state.monster.burn).toBeTruthy();
    expect(r2.state.monster.defDown).toBeTruthy();
  });

  it('normalize: the GOD grade belongs to the GOD only', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    old.pets = [
      { uid: 'a', kind: 'god', rarity: 'universal', obtainedAt: 0 },
      { uid: 'b', kind: 'angel', rarity: 'god', obtainedAt: 0 },
      { uid: 'c', kind: 'god', rarity: 'god', obtainedAt: 0, awaken: 2 },
    ];
    const s = normalizeState(old);
    expect(s.pets.map((p) => p.rarity)).toEqual([GOD_RARITY, TOP_RARITY, GOD_RARITY]);
    expect(s.pets[2].awaken).toBe(2);
    expect(s.stats.godFusions).toBe(0);
  });
});

it('GOD_FUSION recipe', () => {
  expect(GOD_FUSION.needs).toEqual([
    ['angel', 3],
    ['devil', 3],
  ]);
  expect(GOD_FUSION.from).toBe(TOP_RARITY);
});

describe('GOD fusion stays hidden until its materials are first owned', () => {
  it('a new game hides it; owning 3 + 3 Universal pets reveals it once, for good', () => {
    const fresh = createNewGame('g');
    expect(fresh.player.godFusionOpen).toBe(false);
    expect(godFusionVisible(fresh)).toBe(false);
    // 3 angels + 2 devils: still hidden
    const almost = godGame(3, 2);
    const a = run(almost, (d, c) => revealGodFusion(d, c));
    expect(a.out).toBe(false);
    expect(a.s.player.godFusionOpen).toBe(false);
    // the 6th (a deployed or locked one counts too) → revealed, with a toast
    const full = produce(godGame(3, 2), (d) => {
      const devil = addPet(d, null, 'devil', TOP_RARITY);
      devil.locked = true;
    });
    const b = run(full, (d, c) => revealGodFusion(d, c));
    expect(b.out).toBe(true);
    expect(b.s.player.godFusionOpen).toBe(true);
    expect(b.ctx.events.some((e) => e.type === 'toast' && e.title.includes('신의 융합'))).toBe(true);
    // only once
    expect(run(b.s, (d, c) => revealGodFusion(d, c)).out).toBe(false);
    // and it stays open after the materials are gone
    const used = produce(b.s, (d) => {
      d.pets = d.pets.filter((p) => p.kind !== 'devil');
    });
    expect(godFusionVisible(used)).toBe(true);
    expect(normalizeState(JSON.parse(JSON.stringify(used))).player.godFusionOpen).toBe(true);
  });

  it('fusing opens it; older saves decide from what they hold', () => {
    expect(run(godGame(), (d, c) => fuseGod(d, c)).s.player.godFusionOpen).toBe(true);
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    delete old.player.godFusionOpen;
    expect(normalizeState(JSON.parse(JSON.stringify(old))).player.godFusionOpen).toBe(false);
    old.pets = [{ uid: 'g', kind: 'god', rarity: 'god', obtainedAt: 0 }];
    expect(normalizeState(JSON.parse(JSON.stringify(old))).player.godFusionOpen).toBe(true);
    old.pets = [...Array(3)].map((_, i) => ({ uid: 'a' + i, kind: 'angel', rarity: 'universal', obtainedAt: 0 })).concat([...Array(3)].map((_, i) => ({ uid: 'd' + i, kind: 'devil', rarity: 'universal', obtainedAt: 0 })));
    expect(normalizeState(old).player.godFusionOpen).toBe(true);
    expect(godFusionGathered([{ kind: 'angel', rarity: 'supersecret' }])).toBe(false);
  });
});
