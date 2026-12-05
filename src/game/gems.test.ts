import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { getItem, ITEMS } from '../data/items';
import { AWAKEN_EVERY, AWAKEN_INTERVAL, AWAKEN_MAX, AWAKEN_STONE, GEM_ITEMS, GEM_RATE, PET_SLOT_GEMS, PET_SLOT_ITEM, PET_SLOT_MAX, pickTicketId, RUNE_EXTRA_MAX, RUNE_KINDS, RUNE_SOCKET_STONE, RUNE_SOCKETS, runeId, runeValue, STAR_MAX, STAR_STONE } from '../data/gems';
import { petAwakenSkill, petPassive } from '../data/pets';
import { createNewGame, normalizeState } from './state';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { seeded } from './rng';
import { buyWithGems, exchangeGems, gemShopItems, maxGemExchange, pickGear, pickPool } from './gems';
import { batchSynthesize, checkSynthesis, openMany, sellAll, sellItem, synthCandidates, useItem } from './inventory';
import { addRuneSocket, entryRuneStats, mergeRunes, runeMergePreview, runeSockets, socketRune, transcendBlocker, transcendItem, unsocketRune } from './runes';
import { MAX_PLUS } from './inventory';
import { addPet, addSubPet, awakenBlocker, awakenPet, deployedUids, fusePets, mergeAllPets, mergePets, petMaterials, removeDeployedPet, setActivePet } from './pets';
import { deriveStats, expForLevel, gearStats } from './progression';
import { createBattle, resolveTurn, spawnMonster } from './battle';
import { lootPool, rollItemOfRarity } from './loot';
import { dailyDeal, shopItems } from './shop';
import type { GameState, InventoryEntry, Rarity } from './types';
import { RARITIES } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, seed = 42) {
  let out!: T;
  const ctx = makeCtx(seeded(seed), 1_700_000_000_000);
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const game = (gold = 0, gems = 0) =>
  produce(createNewGame('gem'), (d) => {
    d.player.gold = gold;
    d.player.gems = gems;
  });

const withStack = (itemId: string, qty: number, base = game()) =>
  produce(base, (d) => {
    d.inventory.push({ uid: 'stack', itemId, qty, plus: 0, obtainedAt: 0 });
  });

const rank = (r: Rarity) => RARITIES.indexOf(r);
const gearOf = (r: Rarity, slot = 'weapon') => ITEMS.find((i) => i.category === 'equipment' && i.rarity === r && i.slot === slot && i.gacha && !i.unique)!;
const RUIN = RUNE_KINDS.find((k) => k.id === 'ruin')!;

/** A save with an S-grade weapon (2 sockets, equipped) and some runes in the bag. */
function runeGame(runes: [string, number][] = [[runeId('ruin', 1), 5]]) {
  return produce(game(1e9), (d) => {
    d.inventory.push({ uid: 'w', itemId: gearOf('s').id, qty: 1, plus: 0, obtainedAt: 0 });
    d.player.equipment.weapon = 'w';
    runes.forEach(([id, n], i) => d.inventory.push({ uid: 'r' + i, itemId: id, qty: n, plus: 0, obtainedAt: 0 }));
  });
}
const qtyOf = (s: GameState, id: string) => s.inventory.filter((e) => e.itemId === id).reduce((a, e) => a + e.qty, 0);
const entry = (s: GameState, uid: string) => s.inventory.find((e) => e.uid === uid) as InventoryEntry;

describe('gems', () => {
  it('6,000,000,000 gold buy one emerald, one way', () => {
    expect(GEM_RATE).toBe(6_000_000_000);
    const s = game(2.5 * GEM_RATE);
    expect(maxGemExchange(s)).toBe(2);
    const { s: s1, out } = run(s, (d, c) => exchangeGems(d, c, 2));
    expect(out).toBe(2);
    expect(s1.player.gems).toBe(2);
    expect(s1.player.gold).toBe(0.5 * GEM_RATE);
    expect(s1.stats.gemsBought).toBe(2);
    expect(() => run(s, (d, c) => exchangeGems(d, c, 3))).toThrow('골드가 부족');
    expect(() => run(s, (d, c) => exchangeGems(d, c, 0))).toThrow();
  });

  it('the gem shop sells runes, selection tickets and awakening stones for gems', () => {
    const ids = gemShopItems().map((i) => i.id);
    expect(ids).toContain(runeId('ruin', 1));
    expect(ids).toContain(pickTicketId('s'));
    expect(ids).toContain(AWAKEN_STONE);
    expect(ids).not.toContain(runeId('ruin', 2)); // higher tiers only come from merging
    // the old gem chest / egg / cosmetics are gone
    for (const old of ['chest_gem', 'egg_gem', 'cos_t_gem', 'cos_a_prism']) expect(ITEMS.some((i) => i.id === old)).toBe(false);
    const s = game(0, 100);
    const { s: s1 } = run(s, (d, c) => buyWithGems(d, c, runeId('ruin', 1), 10));
    expect(s1.player.gems).toBe(100 - 10 * getItem(runeId('ruin', 1)).gemPrice!);
    expect(qtyOf(s1, runeId('ruin', 1))).toBe(10);
    expect(s1.stats.gemsSpent).toBe(100 - s1.player.gems);
    expect(() => run(s1, (d, c) => buyWithGems(d, c, pickTicketId('sss')))).toThrow('에메랄드가 부족');
    expect(() => run(s1, (d, c) => buyWithGems(d, c, 'chest_gold'))).toThrow('에메랄드 상점 상품이 아닙니다');
  });

  it('gem items never show up for gold, in the gacha or in drops', () => {
    const gemIds = new Set(GEM_ITEMS.map((i) => i.id));
    expect(gemIds.size).toBe(RUNE_KINDS.length * 5 + 4 + 1 + 3);
    for (const tab of ['weapons', 'armor', 'accessories', 'consumables', 'special'] as const) for (const it of shopItems(tab)) expect(gemIds.has(it.id)).toBe(false);
    for (const r of RARITIES) {
      for (const it of lootPool(r, { gacha: true })) expect(gemIds.has(it.id)).toBe(false);
      for (const it of lootPool(r)) expect(gemIds.has(it.id)).toBe(false);
    }
    const rng = seeded(3);
    for (let i = 0; i < 2000; i++) expect(gemIds.has(rollItemOfRarity(rng, RARITIES[i % RARITIES.length], { gacha: i % 2 === 0 }).id)).toBe(false);
    for (let day = 1; day < 50; day++) expect(gemIds.has(dailyDeal(produce(game(), (d) => void (d.day.number = day))).id)).toBe(false);
    for (const it of GEM_ITEMS) {
      expect(it.gacha).toBeFalsy();
      expect(it.loot).toBeFalsy();
      expect(it.shop).toBeUndefined();
    }
    // selling a gem item back is worth far less than the gold its gems cost (runes: 3 per tier)
    for (const it of gemShopItems()) expect(it.price * 0.6).toBeLessThan(it.gemPrice! * GEM_RATE);
    for (const k of RUNE_KINDS) for (let t = 1; t <= 5; t++) expect(getItem(runeId(k.id, t)).price * 0.6).toBeLessThan(getItem(runeId(k.id, 1)).gemPrice! * 3 ** (t - 1) * GEM_RATE);
  });

  it('old saves start with 0 gems and keep only real runes in sockets', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    delete old.player.gems;
    delete old.stats.gemsBought;
    old.inventory.push({ uid: 'x', itemId: gearOf('s').id, qty: 1, plus: 0, obtainedAt: 0, runes: [runeId('ruin', 2), 'nope', 5] });
    old.inventory.push({ uid: 'y', itemId: gearOf('s').id, qty: 1, plus: 0, obtainedAt: 0, runes: 'bad' });
    const s = normalizeState(old);
    expect(s.player.gems).toBe(0);
    expect(s.stats.gemsBought).toBe(0);
    expect(s.stats.runeMerges).toBe(0);
    expect(s.stats.petsAwakened).toBe(0);
    expect(entry(s, 'x').runes).toEqual([runeId('ruin', 2)]);
    expect(entry(s, 'y').runes).toBeUndefined();
  });
});

describe('runes', () => {
  it('socketing adds the stat, locks the gear and respects the socket count', () => {
    const s = runeGame();
    const before = deriveStats(s).dmgPct;
    const { s: s1 } = run(s, (d, c) => socketRune(d, c, 'w', runeId('ruin', 1)));
    expect(entry(s1, 'w').runes).toEqual([runeId('ruin', 1)]);
    expect(entry(s1, 'w').locked).toBe(true);
    expect(qtyOf(s1, runeId('ruin', 1))).toBe(4);
    expect(deriveStats(s1).dmgPct).toBeCloseTo(before + runeValue(RUIN, 1));
    expect(entryRuneStats(entry(s1, 'w'))).toEqual({ dmg: runeValue(RUIN, 1) });
    const { s: s2 } = run(s1, (d, c) => socketRune(d, c, 'w', runeId('ruin', 1)));
    expect(RUNE_SOCKETS.s).toBe(2);
    expect(() => run(s2, (d, c) => socketRune(d, c, 'w', runeId('ruin', 1)))).toThrow('빈 룬 칸');
    // low grades have no sockets (until one is drilled)
    const low = produce(s, (d) => void d.inventory.push({ uid: 'low', itemId: gearOf('epic').id, qty: 1, plus: 0, obtainedAt: 0 }));
    expect(() => run(low, (d, c) => socketRune(d, c, 'low', runeId('ruin', 1)))).toThrow('룬 칸이 없어요');
    // the last rune of a stack can be socketed (the stack disappears)
    const one = runeGame([[runeId('edge', 3), 1]]);
    const { s: s3 } = run(one, (d, c) => socketRune(d, c, 'w', runeId('edge', 3)));
    expect(qtyOf(s3, runeId('edge', 3))).toBe(0);
    expect(entry(s3, 'w').runes).toEqual([runeId('edge', 3)]);
  });

  it('runes come out for free and come back when the gear leaves the bag', () => {
    const s = run(runeGame(), (d, c) => {
      socketRune(d, c, 'w', runeId('ruin', 1));
      socketRune(d, c, 'w', runeId('ruin', 1));
    }).s;
    const out = run(s, (d, c) => unsocketRune(d, c, 'w', 0)).s;
    expect(entry(out, 'w').runes).toEqual([runeId('ruin', 1)]);
    expect(qtyOf(out, runeId('ruin', 1))).toBe(4);
    const empty = run(out, (d, c) => unsocketRune(d, c, 'w', 0)).s;
    expect(entry(empty, 'w').runes).toBeUndefined();
    expect(qtyOf(empty, runeId('ruin', 1))).toBe(5);
    // selling the (unequipped, unlocked) gear returns its runes
    const sellable = produce(s, (d) => {
      d.player.equipment.weapon = null;
      entry(d, 'w').locked = false;
    });
    const sold = run(sellable, (d, c) => sellItem(d, c, 'w')).s;
    expect(sold.inventory.some((e) => e.uid === 'w')).toBe(false);
    expect(qtyOf(sold, runeId('ruin', 1))).toBe(5);
    // the bulk removal path too
    const bulk = run(sellable, (d, c) => sellAll(d, c, 'equipment')).s;
    expect(bulk.inventory.some((e) => e.uid === 'w')).toBe(false);
    expect(qtyOf(bulk, runeId('ruin', 1))).toBe(5);
  });

  it('gear with runes is never used as synthesis material', () => {
    const r = gearOf('s');
    const s = produce(run(runeGame(), (d, c) => socketRune(d, c, 'w', runeId('ruin', 1))).s, (d) => {
      d.player.equipment.weapon = null;
      entry(d, 'w').locked = false; // even when unlocked by hand
      for (const u of ['a', 'b']) d.inventory.push({ uid: u, itemId: r.id, qty: 1, plus: 0, obtainedAt: 0 });
    });
    expect(synthCandidates(s, 's').map((e) => e.uid)).not.toContain('w');
    expect(checkSynthesis(s, ['w', 'a', 'b']).reason).toContain('룬을 끼웠거나');
    const more = produce(s, (d) => void d.inventory.push({ uid: 'c', itemId: r.id, qty: 1, plus: 0, obtainedAt: 0 }));
    const b = run(more, (d, c) => batchSynthesize(d, c, 's')).s;
    expect(entry(b, 'w').runes).toEqual([runeId('ruin', 1)]);
    expect(b.inventory.some((e) => e.uid === 'a')).toBe(false);
  });

  it('3 runes merge into the next tier, and "merge all" chains up', () => {
    const s = runeGame([[runeId('ruin', 1), 10]]);
    const one = run(s, (d, c) => mergeRunes(d, c, runeId('ruin', 1)));
    expect(one.out).toEqual([[runeId('ruin', 2), 1]]);
    expect(qtyOf(one.s, runeId('ruin', 1))).toBe(7);
    expect(qtyOf(one.s, runeId('ruin', 2))).toBe(1);
    // 10 × I → 3 × II (+1 I left) → 1 × III: 4 merges
    expect(runeMergePreview(s, runeId('ruin', 1))).toBe(4);
    const all = run(s, (d, c) => mergeRunes(d, c, runeId('ruin', 1), true));
    expect(qtyOf(all.s, runeId('ruin', 1))).toBe(1);
    expect(qtyOf(all.s, runeId('ruin', 2))).toBe(0);
    expect(qtyOf(all.s, runeId('ruin', 3))).toBe(1);
    expect(all.s.stats.runeMerges).toBe(4);
    expect(all.out[0]).toEqual([runeId('ruin', 3), 1]);
    expect(() => run(runeGame([[runeId('ruin', 1), 2]]), (d, c) => mergeRunes(d, c, runeId('ruin', 1)))).toThrow('3개가 필요');
    expect(() => run(runeGame([[runeId('ruin', 5), 3]]), (d, c) => mergeRunes(d, c, runeId('ruin', 5)))).toThrow('최고 단계');
    // tier values grow (buffed: Ruin I = 3%, V = 39%)
    for (let t = 2; t <= 5; t++) expect(runeValue(RUIN, t)).toBeGreaterThan(runeValue(RUIN, t - 1));
    expect(runeValue(RUIN, 1)).toBe(3);
    expect(runeValue(RUIN, 5)).toBe(39);
  });
});

describe('gear selection tickets', () => {
  it('give exactly the chosen piece of the ticket grade', () => {
    expect(pickPool('s').length).toBe(37);
    expect(pickPool('mythic').length).toBeGreaterThan(10);
    for (const r of ['mythic', 's', 'ss', 'sss'] as Rarity[]) for (const it of pickPool(r)) expect(it.rarity).toBe(r);
    const want = pickPool('s').find((i) => i.slot === 'boots')!;
    const s = withStack(pickTicketId('s'), 2);
    const { s: s1, out } = run(s, (d, c) => pickGear(d, c, 'stack', want.id));
    expect(entry(s1, out).itemId).toBe(want.id);
    expect(entry(s1, out).plus).toBe(0);
    expect(entry(s1, 'stack').qty).toBe(1);
    expect(s1.discovered).toContain(want.id);
    expect(() => run(s, (d, c) => pickGear(d, c, 'stack', pickPool('ss')[0].id))).toThrow('고를 수 없는');
    expect(() => run(withStack('p_small', 1), (d, c) => pickGear(d, c, 'stack', want.id))).toThrow('선택권이 아닙니다');
    // "use" never spends a ticket without a choice
    expect(() => run(s, (d, c) => useItem(d, c, 'stack'))).toThrow('골라');
  });
});

describe('pet awakening', () => {
  const petGame = (rarity: Rarity = 'legendary', stones = 1) =>
    produce(game(), (d) => {
      d.player.totalExp = expForLevel(30);
      addPet(d, null, 'salamander', rarity);
      if (stones) d.inventory.push({ uid: 'st', itemId: AWAKEN_STONE, qty: stones, plus: 0, obtainedAt: 0 });
    });

  it('spends a stone on a Legendary+ pet', () => {
    const s = petGame();
    const p = s.pets[0];
    const { s: s1 } = run(s, (d, c) => awakenPet(d, c, p.uid));
    expect(s1.pets[0].awaken).toBe(1);
    expect(qtyOf(s1, AWAKEN_STONE)).toBe(0);
    expect(s1.stats.petsAwakened).toBe(1);
    // level 2 needs 2 stones
    expect(awakenBlocker(s1, s1.pets[0])).toContain('2개 필요');
    expect(() => run(petGame('epic'), (d, c) => awakenPet(d, c, d.pets[0].uid))).toThrow('전설 등급 이상');
    expect(() => run(petGame('mythic', 0), (d, c) => awakenPet(d, c, d.pets[0].uid))).toThrow('각성석이 부족');
  });

  it('merging and fusing keep the awakening; merge-all leaves awakened pets alone', () => {
    const s = produce(game(), (d) => {
      addPet(d, null, 'licht', 'common'); // active
      for (let i = 0; i < 3; i++) addPet(d, null, 'salamander', 'legendary', [3, 1, 0][i]);
    });
    const ids = s.pets.filter((p) => p.kind === 'salamander').map((p) => p.uid);
    const merged = run(s, (d, c) => mergePets(d, c, ids));
    expect(merged.out.rarity).toBe('mythic');
    expect(merged.out.awaken).toBe(3); // the highest level among the materials
    // merge-all skips the awakened one (2 left → no trio)
    expect(() => run(s, (d, c) => mergeAllPets(d, c))).toThrow();
    // fusion: an awakened mythic spirit passes it on to the Angel
    const f = produce(game(), (d) => {
      addPet(d, null, 'yami', 'common');
      addPet(d, null, 'undine', 'mythic', 2);
      addPet(d, null, 'bell', 'mythic');
      addPet(d, null, 'licht', 'mythic');
    });
    expect(run(f, (d, c) => fusePets(d, c, 'angel')).out.awaken).toBe(2);
  });

  it('an awakened pet uses its awakening skill every few turns in battle', () => {
    const s = createNewGame('t');
    const d = deriveStats(s);
    const fight = (awaken: number) => {
      const m = spawnMonster('golem', 1);
      m.hp = m.maxHp = 1e9;
      m.skillRate = 0;
      let b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, { ...d, maxHp: 1e9 }, 1e9, d.maxMp, 0, 'swordsman', { kind: 'salamander', rarity: 'mythic', awaken });
      const skillTurns: number[] = [];
      const rng = seeded(4);
      for (let i = 0; i < 9; i++) {
        const turn = b.turn;
        const r = resolveTurn(b, { type: 'defend' }, rng);
        if (r.events.some((e) => e.k === 'petSkill')) skillTurns.push(turn);
        b = r.state;
      }
      return { skillTurns, b };
    };
    const awake = fight(1);
    expect(awake.skillTurns).toEqual([AWAKEN_EVERY, AWAKEN_EVERY * 2, AWAKEN_EVERY * 3]);
    expect(awake.b.stats.dmgDealt).toBeGreaterThan(fight(0).b.stats.dmgDealt);
    expect(fight(0).skillTurns).toEqual([]);
    // level 3+: every 2 turns, and stronger
    expect(AWAKEN_INTERVAL[2]).toBe(2);
    expect(fight(3).skillTurns).toEqual([2, 4, 6, 8]);
    expect(fight(5).b.stats.dmgDealt).toBeGreaterThan(fight(3).b.stats.dmgDealt);
  });
});

describe('opening many chests at once', () => {
  it('rolls the same items as opening them one by one and keeps the stack right', () => {
    const s = withStack('chest_bronze', 60);
    const bulk = run(s, (d, c) => openMany(d, c, 'stack', 50), 9);
    const one = run(s, (d, c) => {
      const items: string[] = [];
      for (let i = 0; i < 50; i++) items.push(...useItem(d, c, 'stack').chest!.items);
      return items;
    }, 9);
    expect(bulk.out.items).toEqual(one.out);
    expect(bulk.out.opened).toBe(50);
    expect(bulk.out.gold).toBeGreaterThan(0);
    expect(bulk.s.stats.chestsOpened).toBe(s.stats.chestsOpened + 50);
    // a chest can roll more bronze chests: they stack onto the same entry
    const rolledChests = bulk.out.items.filter((id) => id === 'chest_bronze').length;
    expect(bulk.s.inventory.find((e) => e.uid === 'stack')?.qty ?? 0).toBe(10 + rolledChests);
    expect(bulk.ctx.events.filter((e) => e.type === 'toast')).toHaveLength(1);
  });

  it('caps at the stack size and removes an emptied stack', () => {
    const { s, out } = run(withStack('chest_silver', 5), (d, c) => openMany(d, c, 'stack', 999));
    expect(out.opened).toBe(5);
    expect(out.items).toHaveLength(10);
    const left = s.inventory.find((e) => e.uid === 'stack');
    expect(left ? left.qty : 0).toBe(out.items.filter((id) => id === 'chest_silver').length);
  });

  it('refuses items that are not chests', () => {
    expect(() => run(withStack('p_small', 5), (d, c) => openMany(d, c, 'stack', 2))).toThrow('한 번에 열 수 없는');
    expect(() => run(withStack(pickTicketId('s'), 5), (d, c) => openMany(d, c, 'stack', 2))).toThrow('한 번에 열 수 없는');
  });

  it('opening 2000 chests stays fast', () => {
    const t = performance.now();
    const { out } = run(withStack('chest_gold', 2000), (d, c) => openMany(d, c, 'stack', 2000));
    expect(performance.now() - t).toBeLessThan(2000);
    expect(out.items).toHaveLength(4000);
    for (const id of out.items) expect(rank(getItem(id).rarity)).toBeLessThanOrEqual(rank('mythic'));
  });
});

describe('stacked awakening', () => {
  it('levels up to AWAKEN_MAX, n stones for level n, stronger each level', () => {
    let s = produce(game(), (d) => {
      addPet(d, null, 'salamander', 'mythic');
      d.inventory.push({ uid: 'st', itemId: AWAKEN_STONE, qty: 15, plus: 0, obtainedAt: 0 });
    });
    const uid = s.pets[0].uid;
    for (let lv = 1; lv <= AWAKEN_MAX; lv++) s = run(s, (d, c) => awakenPet(d, c, uid)).s;
    expect(s.pets[0].awaken).toBe(AWAKEN_MAX);
    expect(qtyOf(s, AWAKEN_STONE)).toBe(0); // 1 + 2 + 3 + 4 + 5
    expect(s.stats.petsAwakened).toBe(AWAKEN_MAX);
    expect(awakenBlocker(s, s.pets[0])).toContain('최고 각성');
    for (let lv = 2; lv <= AWAKEN_MAX; lv++) expect(petAwakenSkill('salamander', 'mythic', lv).attack!).toBeGreaterThan(petAwakenSkill('salamander', 'mythic', lv - 1).attack!);
  });

  it('old saves: awakened: true becomes level 1; bad levels are repaired', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    old.pets = [
      { uid: 'a', kind: 'bell', rarity: 'mythic', obtainedAt: 0, awakened: true },
      { uid: 'b', kind: 'bell', rarity: 'mythic', obtainedAt: 0, awaken: 99 },
      { uid: 'c', kind: 'bell', rarity: 'mythic', obtainedAt: 0, awaken: 'x' },
    ];
    const s = normalizeState(old);
    expect(s.pets.map((p) => p.awaken)).toEqual([1, AWAKEN_MAX, undefined]);
    expect(s.pets.every((p) => p.awakened === undefined)).toBe(true);
  });
});

describe('rune socket stones', () => {
  it('open sockets on any gear, up to RUNE_EXTRA_MAX, and lock it', () => {
    const s = produce(runeGame(), (d) => {
      d.inventory.push({ uid: 'low', itemId: gearOf('epic', 'helmet').id, qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'ss', itemId: RUNE_SOCKET_STONE, qty: 10, plus: 0, obtainedAt: 0 });
    });
    const low = getItem(entry(s, 'low').itemId);
    expect(runeSockets(low, entry(s, 'low'))).toBe(0);
    const a = run(s, (d, c) => addRuneSocket(d, c, 'low')).s;
    expect(entry(a, 'low').runeSlots).toBe(1);
    expect(entry(a, 'low').locked).toBe(true);
    expect(runeSockets(low, entry(a, 'low'))).toBe(1);
    expect(qtyOf(a, RUNE_SOCKET_STONE)).toBe(9);
    expect(a.stats.socketsAdded).toBe(1);
    // the drilled socket takes a rune
    const r = run(a, (d, c) => socketRune(d, c, 'low', runeId('ruin', 1))).s;
    expect(entry(r, 'low').runes).toEqual([runeId('ruin', 1)]);
    // S weapon: 2 + 3 = 5 sockets, then no more
    let w = s;
    for (let i = 0; i < RUNE_EXTRA_MAX; i++) w = run(w, (d, c) => addRuneSocket(d, c, 'w')).s;
    expect(runeSockets(getItem(entry(w, 'w').itemId), entry(w, 'w'))).toBe(RUNE_SOCKETS.s! + RUNE_EXTRA_MAX);
    expect(() => run(w, (d, c) => addRuneSocket(d, c, 'w'))).toThrow('최대');
    expect(() => run(runeGame(), (d, c) => addRuneSocket(d, c, 'w'))).toThrow('확장석이 없어요');
    // drilled gear is kept out of synthesis even with no runes in it
    const free = produce(a, (d) => void (entry(d, 'low').locked = false));
    expect(synthCandidates(free, 'epic').map((e) => e.uid)).not.toContain('low');
  });
});

describe('transcendence', () => {
  const transGame = (plus: number, stones: number) =>
    produce(game(1e9), (d) => {
      d.inventory.push({ uid: 'w', itemId: gearOf('s').id, qty: 1, plus, obtainedAt: 0 });
      d.player.equipment.weapon = 'w';
      if (stones) d.inventory.push({ uid: 'ts', itemId: STAR_STONE, qty: stones, plus: 0, obtainedAt: 0 });
    });

  it('needs +10 gear and n stones for ★n; each ★ adds base stats', () => {
    expect(() => run(transGame(MAX_PLUS - 1, 5), (d, c) => transcendItem(d, c, 'w', MAX_PLUS))).toThrow(`+${MAX_PLUS}까지`);
    const s = transGame(MAX_PLUS, 15);
    const base = getItem(entry(s, 'w').itemId).stats!.atk!;
    const atk0 = gearStats(s).atk!;
    const one = run(s, (d, c) => transcendItem(d, c, 'w', MAX_PLUS));
    expect(one.out).toBe(1);
    expect(entry(one.s, 'w').star).toBe(1);
    expect(entry(one.s, 'w').locked).toBe(true);
    expect(qtyOf(one.s, STAR_STONE)).toBe(14);
    expect(gearStats(one.s).atk! - atk0).toBeCloseTo(base * 0.25, -1);
    let t = one.s;
    for (let i = 2; i <= STAR_MAX; i++) t = run(t, (d, c) => transcendItem(d, c, 'w', MAX_PLUS)).s;
    expect(entry(t, 'w').star).toBe(STAR_MAX);
    expect(qtyOf(t, STAR_STONE)).toBe(0); // 1 + 2 + 3 + 4 + 5
    expect(t.stats.transcends).toBe(STAR_MAX);
    expect(gearStats(t).atk!).toBeGreaterThan(gearStats(one.s).atk!);
    expect(transcendBlocker(t, entry(t, 'w'), MAX_PLUS)).toContain('최고 초월');
    // not enough stones for the next step
    const poor = produce(one.s, (d) => void (d.inventory.find((e) => e.itemId === STAR_STONE)!.qty = 1));
    expect(transcendBlocker(poor, entry(poor, 'w'), MAX_PLUS)).toContain('2개 필요');
  });

  it('old / bad values are repaired on load', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('old')));
    old.inventory.push({ uid: 'a', itemId: gearOf('s').id, qty: 1, plus: 10, obtainedAt: 0, star: 9, runeSlots: -2 });
    old.inventory.push({ uid: 'b', itemId: gearOf('s').id, qty: 1, plus: 10, obtainedAt: 0, star: '2', runeSlots: 2.7 });
    const s = normalizeState(old);
    expect(entry(s, 'a').star).toBe(STAR_MAX);
    expect(entry(s, 'a').runeSlots).toBeUndefined();
    expect(entry(s, 'b').star).toBe(2);
    expect(entry(s, 'b').runeSlots).toBe(2);
  });
});

describe('pet party slots', () => {
  const party = (gems = 1000) =>
    produce(game(0, gems), (d) => {
      addPet(d, null, 'salamander', 'mythic'); // lead
      addPet(d, null, 'undine', 'mythic');
      addPet(d, null, 'bell', 'legendary');
      addPet(d, null, 'licht', 'rare');
    });

  it('are bought with gems, applied at once, capped at PET_SLOT_MAX', () => {
    expect(getItem(PET_SLOT_ITEM).gemPrice).toBe(160);
    const s = party();
    const one = run(s, (d, c) => buyWithGems(d, c, PET_SLOT_ITEM, 1)).s;
    expect(one.player.petSlots).toBe(1);
    expect(one.player.gems).toBe(1000 - PET_SLOT_GEMS);
    expect(qtyOf(one, PET_SLOT_ITEM)).toBe(0); // never goes to the bag
    // asking for more than is left buys (and charges) only what is left
    const all = run(one, (d, c) => buyWithGems(d, c, PET_SLOT_ITEM, 50)).s;
    expect(all.player.petSlots).toBe(PET_SLOT_MAX);
    expect(all.player.gems).toBe(1000 - PET_SLOT_GEMS * PET_SLOT_MAX);
    expect(() => run(all, (d, c) => buyWithGems(d, c, PET_SLOT_ITEM))).toThrow('모두 열었어요');
  });

  it('deployed pets all give passives, fight together and are kept out of merges', () => {
    const s = produce(party(), (d) => void (d.player.petSlots = 2));
    const [lead, und, bell, licht] = s.pets;
    expect(() => run(produce(s, (d) => void (d.player.petSlots = 0)), (d, c) => addSubPet(d, c, und.uid))).toThrow('출전 칸이 없어요');
    const two = run(s, (d, c) => {
      addSubPet(d, c, und.uid);
      addSubPet(d, c, bell.uid);
    }).s;
    expect(deployedUids(two)).toEqual([lead.uid, und.uid, bell.uid]);
    expect(() => run(two, (d, c) => addSubPet(d, c, licht.uid))).toThrow('모두 찼어요');
    expect(petMaterials(two).map((p) => p.uid)).toEqual([licht.uid]);
    // passives of every deployed pet add up
    const solo = gearStats(s);
    const both = gearStats(two);
    for (const [k, v] of Object.entries(petPassive('undine', 'mythic'))) expect((both as Record<string, number>)[k] ?? 0).toBeGreaterThanOrEqual(((solo as Record<string, number>)[k] ?? 0) + v - 0.01);
    // battle: every pet acts, each with its own slot
    const d = deriveStats(two);
    const m = spawnMonster('golem', 1);
    m.hp = m.maxHp = 1e9;
    m.skillRate = 0;
    const b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, { ...d, maxHp: 1e9 }, 1e9, d.maxMp, 0, 'swordsman', two.pets.filter((p) => deployedUids(two).includes(p.uid)));
    expect(b.player.pets).toHaveLength(3);
    const r = resolveTurn(b, { type: 'defend' }, seeded(2));
    const slots = new Set(r.events.filter((e) => e.k === 'petAct').map((e) => (e as { slot?: number }).slot));
    expect(slots.has(0)).toBe(true); // salamander attacks
    expect(slots.has(2)).toBe(true); // bell attacks (undine only heals)
    // a pet from an extra slot becomes the lead: the old lead takes its slot
    const swap = run(two, (dd, c) => setActivePet(dd, c, bell.uid)).s;
    expect(deployedUids(swap)).toEqual([bell.uid, und.uid, lead.uid]);
    // taking the lead out promotes the first extra pet
    const out = run(two, (dd, c) => removeDeployedPet(dd, c, lead.uid)).s;
    expect(deployedUids(out)).toEqual([und.uid, bell.uid]);
  });

  it('a new lead keeps the old one in the party when a slot is free', () => {
    const s = produce(party(), (d) => void (d.player.petSlots = 1));
    const [lead, und] = s.pets;
    const r = run(s, (d, c) => setActivePet(d, c, und.uid)).s;
    expect(deployedUids(r)).toEqual([und.uid, lead.uid]);
  });

  it('old / broken party data is repaired on load', () => {
    const raw = JSON.parse(JSON.stringify(party()));
    delete raw.player.petSlots;
    delete raw.player.subPets;
    const s = normalizeState(raw);
    expect(s.player.petSlots).toBe(0);
    expect(s.player.subPets).toEqual([]);
    const lead = raw.pets[0].uid;
    const bad = { ...raw, player: { ...raw.player, petSlots: 9, subPets: [lead, 'ghost', raw.pets[1].uid, raw.pets[1].uid, raw.pets[2].uid, raw.pets[3].uid] } };
    const f = normalizeState(bad);
    expect(f.player.petSlots).toBe(PET_SLOT_MAX);
    expect(f.player.subPets).toEqual([raw.pets[1].uid, raw.pets[2].uid]);
  });
});
