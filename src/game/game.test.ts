import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { canonicalSubject } from '../data/subjects';
import { createNewGame, normalizeState } from './state';
import { makeCtx } from './core';
import type { Ctx } from './core';
import { recordStudy, todaySeconds, totalSeconds, deleteStudyRecord, previewStudyReward, deleteSubject, addDefaultSubjects } from './study';
import { advanceDay, DAY_MIN_HOURS, msUntilNextDay, nextDayAvailableAt } from './day';
import { expForLevel, levelFromExp, deriveStats, currentRank, unlockStage } from './progression';
import { createBattle, resolveTurn, spawnMonster, activeSkills, skillState } from './battle';
import { ATK_TYPES, CHARACTERS, affinityMult } from '../data/characters';
import type { BattleState } from './battle';
import { startTowerBattle, finishBattle, startFieldBattle, continueTower } from './encounters';
import { floorInfo, floorAccess, spinSlots, towerNextStep } from './tower';
import { gachaPull, buyItem, autoGacha, autoUnitPrice } from './shop';
import { GACHA } from '../data/world';
import { equip, upgradeItem, useItem, synthesize, checkSynthesis, nextRarity, batchSynthesize, batchSynthPreview, SYNTH_COST, sellItem, sellAll, sellAllPreview, toggleLock, setActiveCharacter } from './inventory';
import { MONSTERS } from '../data/monsters';
import { MONSTER_SKILLS } from '../data/monsterSkills';
import { getItem, ITEMS, RARITY_INFO } from '../data/items';
import { ASCENDED_PER_TIER } from '../data/ascended';
import { stageForLevel, WEAPON_KIND_ORDER } from '../data/weapons';
import { ARMOR_MATERIAL_ORDER } from '../data/armor';
import { ACC_KIND_ORDER } from '../data/accessories';
import { ICON_ALIAS, ICONS } from '../render/sprites';
import { rankAtLeast } from '../data/ranks';
import { dropRarityWeights, rollItemOfRarity } from './loot';
import { addPet, charGachaPull, charShards, checkPetMerge, fusePets, lockedCharacters, mergeAllPets, mergeAllTrios, mergePets, petGachaPull, setActivePet, unlockCharacter } from './pets';
import { CHAR_GACHA, nextPetRarity, PET_GACHA, PET_GRADE_MULT, PET_RARITIES, petPassive } from '../data/pets';
import { ADMIN_MAX_GEMS, ADMIN_MAX_GOLD, ADMIN_MAX_LEVEL, adminMaxOut } from './admin';
import { AWAKEN_MAX, GEM_RATE, PET_SLOT_MAX, RUNE_EXTRA_MAX, RUNE_KINDS, RUNE_TIERS, STAR_MAX, awakenLevel, runeId } from '../data/gems';
import { deployedPets } from './pets';
import { runeSockets, starOf } from './runes';
import { claimIdle, idleRates, idleStatus, startIdle } from './idle';
import { attendanceGold, attendanceStatus, claimAttendance } from './attendance';
import { goldScale, levelUpGold } from './core';
import { GOLD_INCOME_MULT, goldIncome, goldPrice } from '../data/economy';
import { questGold, QUEST_GOLD_MULT } from './quests';
import { monsterBase } from './battle';
import { sellPrice, SELL_RATE } from './inventory';
import { itemValue } from '../data/items';
import { GOLD_GOBLIN_CHANCE, mineDepthStatus, mineGoldEstimate, startMineBattle } from './encounters';
import { deepestMineDepth, getMineDepth, MINE, MINE_STEP, mineMinLevel, mineMonsterLevel } from '../data/world';
import { totalRewards } from './battle';
import { QUESTS } from '../data/quests';
import { metricValue, claimQuest } from './quests';
import { migrateLegacy } from '../store/persistence';
import { seeded } from './rng';
import type { GameState, Rarity } from './types';
import { ASCENDED_RARITIES, RARITIES } from './types';

/** Changes the date 18 hours (+1 ms) after the current RPG day started (always allowed then). */
function wake(s: GameState) {
  return run(s, (d, c) => advanceDay(d, c), makeCtx(seeded(42), s.day.startedAt + DAY_MIN_HOURS * 3600 * 1000 + 1));
}

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, ctx = makeCtx(seeded(42), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

/** A player past the beginner catch-up bonus (deep in the golden mine), for tests of base gold rates. */
const vet = (s: GameState) => produce(s, (d) => void (d.stats.mineDeepest = 100));

describe('subjects', () => {
  const legacyList = ['화학1', '화학2', '물리1', '물리2', '수학', '기하', 'KJSO'].map((name) => ({ name, en: name, stat: 'int' as const, color: '#fff' }));

  it('new games start with 수능 subjects', () => {
    const s = createNewGame('t');
    const names = s.subjects.map((x) => x.name);
    for (const n of ['국어', '수학', '영어', '한국사', '물리학Ⅰ', '화학Ⅱ', '생명과학Ⅰ', '지구과학Ⅱ', '사회탐구']) expect(names).toContain(n);
  });

  it('treats 화2 / 화학2 / 화학Ⅱ / Chemistry II as the same subject (new list)', () => {
    for (const raw of ['화2', '화학2', '화학 2', '화학II', '화학Ⅱ', 'Chemistry II', 'chem2']) expect(canonicalSubject(raw)).toBe('화학Ⅱ');
    expect(canonicalSubject('물1')).toBe('물리학Ⅰ');
    expect(canonicalSubject('물리1')).toBe('물리학Ⅰ');
    expect(canonicalSubject('생2')).toBe('생명과학Ⅱ');
    expect(canonicalSubject('지1')).toBe('지구과학Ⅰ');
    expect(canonicalSubject('사탐')).toBe('사회탐구');
    expect(canonicalSubject('kjso')).toBe('KJSO');
    expect(canonicalSubject('국어')).toBe('국어');
  });

  it('keeps merging into the old names in an existing save', () => {
    for (const raw of ['화2', '화학Ⅱ', 'Chemistry II', 'chem2']) expect(canonicalSubject(raw, legacyList)).toBe('화학2');
    expect(canonicalSubject('물리학Ⅰ', legacyList)).toBe('물리1');
    expect(canonicalSubject('geometry', legacyList)).toBe('기하');
  });

  it('deletes subjects without ever deleting study records', () => {
    let s = createNewGame('t');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '화2', 3600)));
    const { s: s1, out } = run(s, (d) => deleteSubject(d, '화학Ⅱ'));
    expect(out.kept).toBe(true);
    expect(s1.subjects.find((x) => x.name === '화학Ⅱ')!.hidden).toBe(true);
    expect(totalSeconds(s1)).toBe(3600);
    // typing the name again restores it
    const { s: s2 } = run(s1, (d, c) => recordStudy(d, c, '화학Ⅱ', 600));
    expect(s2.subjects.find((x) => x.name === '화학Ⅱ')!.hidden).toBe(false);
    // a subject without records is removed outright and stays removed after a reload
    const { s: s3, out: o3 } = run(s2, (d) => deleteSubject(d, '한국사'));
    expect(o3.kept).toBe(false);
    expect(normalizeState(JSON.parse(JSON.stringify(s3))).subjects.some((x) => x.name === '한국사')).toBe(false);
    const { s: s4, out: n } = run(s3, (d) => addDefaultSubjects(d));
    expect(n).toBe(1);
    expect(s4.subjects.some((x) => x.name === '한국사')).toBe(true);
  });
});

describe('study records', () => {
  it('adds study time additively and never overwrites', () => {
    let s = createNewGame('테스터');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '화2', 3 * 3600 + 20 * 60)));
    ({ s } = run(s, (d, c) => recordStudy(d, c, '물리1', 2 * 3600)));
    ({ s } = run(s, (d, c) => recordStudy(d, c, 'KJSO', 3600 + 40 * 60)));
    expect(s.study.length).toBe(3);
    expect(todaySeconds(s)).toBe((3 * 60 + 20 + 120 + 100) * 60);
    expect(s.study[0].subject).toBe('화학Ⅱ');
  });

  it('calculates rewards: 1 min = 1 EXP, (30 + 1.5×Lv) G', () => {
    const s0 = vet(createNewGame('t'));
    const p = previewStudyReward(s0, 60 * 60);
    expect(p.exp).toBe(60);
    expect('stamina' in p).toBe(false);
    const { s } = run(s0, (d, c) => recordStudy(d, c, '수학', 3600));
    expect(s.player.totalExp).toBe(60);
    // Lv 1: 60 min × 31.5 G = 1890 G, × (1 + LUK 5 × 0.3%) = 1918.35 → 1918, then gold income ×100
    expect(s.player.gold - s0.player.gold).toBe(191800);
    expect(s.player.gold - s0.player.gold).toBe(p.gold); // the preview is what gets paid
    expect(s.study[0].stamina).toBeUndefined();
  });

  it('rolls back rewards when deleting a record of the current day', () => {
    const s0 = createNewGame('t');
    const { s: s1, out } = run(s0, (d, c) => recordStudy(d, c, '수학', 30 * 60));
    const { s: s2 } = run(s1, (d) => deleteStudyRecord(d, out.id));
    expect(s2.study.length).toBe(0);
    expect(s2.player.totalExp).toBe(0);
    expect(s2.player.gold).toBe(s0.player.gold);
  });

  it('caps one RPG day at 24 hours in total', () => {
    let s = createNewGame('t');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 20 * 3600)));
    expect(() => run(s, (d, c) => recordStudy(d, c, '국어', 5 * 3600))).toThrow(/24시간/);
    ({ s } = run(s, (d, c) => recordStudy(d, c, '국어', 4 * 3600)));
    expect(todaySeconds(s)).toBe(24 * 3600);
    expect(() => run(s, (d, c) => recordStudy(d, c, '국어', 60))).toThrow();
    // a new RPG day resets the allowance
    ({ s } = wake(s));
    ({ s } = run(s, (d, c) => recordStudy(d, c, '국어', 3600)));
    expect(todaySeconds(s)).toBe(3600);
  });

  it('an old save left asleep is woken up on load and can study right away', () => {
    const raw = JSON.parse(JSON.stringify(createNewGame('t')));
    raw.day.status = 'sleeping';
    raw.day.sleptAt = 123;
    let s = normalizeState(raw);
    expect(s.day.status).toBe('active');
    expect(s.day.sleptAt).toBeNull();
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 600)));
    expect(todaySeconds(s)).toBe(600);
  });
});

describe('RPG day system', () => {
  it('changes the date right away on 날짜 넘기기, keeps records, updates streak', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.settings.dailyGoalMinutes = 60;
    });
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 90 * 60)));
    expect(s.day.number).toBe(1);
    // the very first change needs no waiting
    const t0 = s.day.startedAt + 60_000;
    const r1 = run(s, (d, c) => advanceDay(d, c), makeCtx(seeded(1), t0));
    s = r1.s;
    expect(s.day.number).toBe(2);
    expect(s.day.status).toBe('active');
    expect(s.day.startedAt).toBe(t0);
    expect(r1.out.studySeconds).toBe(90 * 60);
    expect(s.streak.current).toBe(1);
    expect(s.dayHistory.length).toBe(1);
    expect(s.dayHistory[0].studySeconds).toBe(90 * 60);
    expect(todaySeconds(s)).toBe(0);
    expect(totalSeconds(s)).toBe(90 * 60);
    // a day without meeting the goal breaks the streak
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 10 * 60)));
    ({ s } = wake(s));
    expect(s.streak.current).toBe(0);
    expect(s.streak.longest).toBe(1);
  });

  it('auto-claims unclaimed daily quests when the date changes', () => {
    let s = createNewGame('t');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 35 * 60)));
    expect(metricValue(s, 'dayStudyMin')).toBe(35);
    const gold = s.player.gold;
    ({ s } = wake(s));
    expect(s.player.gold).toBeGreaterThan(gold);
  });
});

describe('progression', () => {
  it('has a monotonic EXP curve', () => {
    expect(expForLevel(1)).toBe(0);
    expect(expForLevel(2)).toBe(25);
    expect(levelFromExp(24)).toBe(1);
    expect(levelFromExp(25)).toBe(2);
    for (let i = 2; i < 99; i++) expect(expForLevel(i + 1)).toBeGreaterThan(expForLevel(i));
  });

  it('training stats from subjects', () => {
    let s = createNewGame('t');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '화학2', 4 * 3600)));
    const st = deriveStats(s);
    expect(st.training.int).toBe(2);
  });
});

describe('battle', () => {
  it('a level-1 player can beat a green slime', () => {
    const s = createNewGame('t');
    const d = deriveStats(s);
    const m = spawnMonster('slime_green', 1);
    let b: BattleState = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 100);
    const rng = seeded(7);
    for (let i = 0; i < 30 && !b.over; i++) b = resolveTurn(b, { type: 'attack' }, rng).state;
    expect(b.over).toBe('victory');
  });

  it('tower floor 1 battle grants first clear and persists progress', () => {
    const s = createNewGame('t');
    const { s: s1, out: setup } = run(s, (d, c) => startTowerBattle(d, c, 1));
    const d = deriveStats(s1);
    let b = createBattle(setup, d, s1.player.hp, s1.player.mp, s1.player.gold);
    const rng = seeded(3);
    for (let i = 0; i < 40 && !b.over; i++) b = resolveTurn(b, { type: 'attack' }, rng).state;
    expect(b.over).toBe('victory');
    const { s: s2, out: res } = run(s1, (dd, c) => finishBattle(dd, c, b));
    expect(res.firstClear).toBe(true);
    expect(s2.tower.highestCleared).toBe(1);
    expect(s2.stats.monstersDefeated).toBe(1);
    expect(s2.player.totalExp).toBeGreaterThan(0);
  });

  it('fights need no stamina: a brand-new player can battle again and again', () => {
    let s = createNewGame('t');
    for (let i = 0; i < 30; i++) ({ s } = run(s, (d, c) => startFieldBattle(d, c, 'forest')));
    for (let i = 0; i < 10; i++) ({ s } = run(s, (d, c) => startTowerBattle(d, c, 1)));
    for (let i = 0; i < 10; i++) ({ s } = run(s, (d, c) => startMineBattle(d, c, 1)));
    expect(s.player.gold).toBe(createNewGame('t').player.gold);
  });

  it('special floors 4, 7, 13 are configured', () => {
    expect(floorInfo(4).special).toBe(4);
    expect(floorInfo(4).waves).toEqual(['wisp', 'wraith', 'reaper']);
    expect(floorInfo(7).waves).toEqual(['slime_king_gold']);
    expect(floorInfo(13).waves).toEqual(['guest13']);
    expect(floorInfo(10).type).toBe('boss');
  });

  it('locks floors above highest+1 and sealed floors by rank', () => {
    const s = createNewGame('t');
    expect(floorAccess(s, 1).ok).toBe(true);
    expect(floorAccess(s, 2).ok).toBe(false);
    const s2 = produce(s, (d) => {
      d.tower.highestCleared = 20;
    });
    expect(floorAccess(s2, 21).ok).toBe(false);
  });

  it('floor 7 slot machine gives 3 free spins before clearing', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.tower.highestCleared = 6;
    });
    for (let i = 0; i < 3; i++) ({ s } = run(s, (d, c) => spinSlots(d, c)));
    expect(() => run(s, (d, c) => spinSlots(d, c))).toThrow();
  });
});

describe('economy', () => {
  it('shop purchase spends gold and adds the item', () => {
    let s = produce(createNewGame('t'), (d) => void (d.player.gold = goldPrice(100)));
    ({ s } = run(s, (d, c) => buyItem(d, c, 'p_small', 2)));
    expect(s.player.gold).toBe(goldPrice(100) - 2 * goldPrice(15)); // 15 G → 15,000 G each
    expect(s.inventory.find((e) => e.itemId === 'p_small')!.qty).toBe(5);
  });

  it('cannot buy without enough gold or rank', () => {
    const s = createNewGame('t');
    expect(() => run(s, (d, c) => buyItem(d, c, 'w_aurora'))).toThrow();
  });

  it('gacha always returns rewards and spends gold', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 5_000_000;
    });
    const { s: s1, out } = run(s, (d, c) => gachaPull(d, c, 10));
    expect(out.length).toBe(10);
    expect(s1.player.gold).toBe(5_000_000 - GACHA.multi + out.reduce((a, r) => a + (r.converted || 0), 0));
    expect(out.some((r) => ['rare', 'epic', 'legendary', 'mythic'].includes(r.rarity))).toBe(true);
    expect(s1.gacha.history.length).toBe(10);
  });

  it('equipment changes stats; upgrades cost gold', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 1_000_000;
    });
    ({ s } = run(s, (d, c) => buyItem(d, c, 'w_iron')));
    const atk0 = deriveStats(s).atk;
    const entry = s.inventory.find((e) => e.itemId === 'w_iron')!;
    ({ s } = run(s, (d, c) => equip(d, c, entry.uid)));
    expect(deriveStats(s).atk).toBeGreaterThan(atk0); // iron sword (+8) beats the wooden sword (+4)
    const g = s.player.gold;
    ({ s } = run(s, (d, c) => upgradeItem(d, c, entry.uid)));
    expect(s.player.gold).toBeLessThan(g);
  });

  it('chest opening gives gold and items', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.inventory.push({ uid: 'cx', itemId: 'chest_bronze', qty: 1, plus: 0, obtainedAt: 0 });
    });
    const n = s.inventory.length;
    const { s: s1 } = run(s, (d, c) => useItem(d, c, 'cx'));
    expect(s1.stats.chestsOpened).toBe(1);
    expect(s1.inventory.length).toBeGreaterThanOrEqual(n - 1);
  });
});

describe('quests', () => {
  it('claims a completed quest once', () => {
    let s = createNewGame('t');
    ({ s } = run(s, (d, c) => recordStudy(d, c, '수학', 31 * 60)));
    ({ s } = run(s, (d, c) => claimQuest(d, c, 'd_study30')));
    expect(() => run(s, (d, c) => claimQuest(d, c, 'd_study30'))).toThrow();
  });
});

describe('save migration', () => {
  it('migrates the v2 save without losing study time', () => {
    const legacy = {
      profile: 'default',
      day: 3,
      dayOpen: true,
      totalSeconds: 3 * 3600 + 1800,
      xp: 210,
      gold: 15,
      floor: 21,
      subjectsList: ['화학2', '물리1', '수학', '국어', '영어'],
      subjectsSeconds: { 화학2: 7200, 물리1: 3600, 수학: 1800 },
      sessions: [
        { id: 'a', kind: 'study', day: 1, time: '2025-03-01 10:00:00', subject: '화학2', seconds: 7200, xp: 120, gold: 12, floors: 12 },
        { id: 'b', kind: 'study', day: 3, time: '2025-03-03 10:00:00', subject: '물리1', seconds: 3600, xp: 60, gold: 6, floors: 6 },
        { id: 'c', kind: 'shop', day: 3, time: '2025-03-03 11:00:00', meta: { name: '유튜브', cost: 100 } },
      ],
      logs: [],
    };
    const s = migrateLegacy(legacy, 1_700_000_000_000);
    expect(s.day.number).toBe(3);
    expect(totalSeconds(s)).toBe(7200 + 3600 + 1800);
    expect(todaySeconds(s)).toBe(3600);
    expect(s.player.totalExp).toBeGreaterThanOrEqual(210);
    expect(s.subjects.some((x) => x.name === '국어')).toBe(true);
    expect(s.dayHistory.length).toBe(1);
    expect(s.legacy?.floor).toBe(21);
  });

  it('normalizeState fills missing fields without deleting data', () => {
    const s = createNewGame('t');
    const partial = JSON.parse(JSON.stringify(s));
    delete partial.settings;
    delete partial.gacha;
    partial.study = [{ id: 'x', subject: '신과목', seconds: 600, day: 1, at: 0, exp: 10, gold: 5, stamina: 1, bonusPct: 0 }];
    const n = normalizeState(partial);
    expect(n.settings.dailyGoalMinutes).toBe(60);
    expect(n.gacha.pulls).toBe(0);
    expect(n.study.length).toBe(1);
    expect(n.subjects.some((x) => x.name === '신과목')).toBe(true);
  });
});

describe('synthesis', () => {
  it('combines 3 same-rarity pieces into 1 of the next rarity and charges gold', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 1_000_000;
      d.inventory.push({ uid: 'a', itemId: 'h_leather', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'b', itemId: 'h_iron', qty: 1, plus: 2, obtainedAt: 0 });
      d.inventory.push({ uid: 'c', itemId: 'h_leather', qty: 1, plus: 0, obtainedAt: 0 });
    });
    expect(checkSynthesis(s, ['a', 'b', 'c']).slot).toBe('helmet');
    const n = s.inventory.length;
    const { s: s1, out } = run(s, (d, c) => synthesize(d, c, ['a', 'b', 'c']));
    expect(getItem(out.itemId).rarity).toBe('uncommon');
    expect(getItem(out.itemId).slot).toBe('helmet'); // same-slot materials → same slot
    expect(s1.inventory.length).toBe(n - 2);
    expect(s1.player.gold).toBe(1_000_000 - SYNTH_COST.common);
    expect(s1.stats.synthesized).toBe(1);
  });

  it('rejects mixed rarities, equipped items and top-grade materials', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 99999;
      d.inventory.push({ uid: 'x', itemId: 'h_leather', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'y', itemId: 'h_scholar', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'm1', itemId: 'asc_universal_pen', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'm2', itemId: 'asc_universal_pen', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'm3', itemId: 'asc_universal_pen', qty: 1, plus: 0, obtainedAt: 0 });
    });
    expect(checkSynthesis(s, ['x', 'y', 'start_w']).ok).toBe(false); // start_w is equipped
    expect(checkSynthesis(s, ['m1', 'm2', 'm3']).ok).toBe(false);
    expect(() => run(s, (d, c) => synthesize(d, c, ['x', 'y', 'm1']))).toThrow();
  });
});

describe('batch synthesis', () => {
  const push = (d: GameState, uid: string, itemId: string, plus = 0, locked = false) => d.inventory.push({ uid, itemId, qty: 1, plus, obtainedAt: 0, ...(locked ? { locked } : {}) });

  it('merges every trio of a rarity, skipping locked, upgraded and unique pieces', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 100_000_000;
      for (let i = 0; i < 7; i++) push(d, 'h' + i, 'h_leather');
      push(d, 'up', 'h_leather', 2);
      push(d, 'lk', 'h_leather', 0, true);
    });
    const pv = batchSynthPreview(s, 'common');
    expect(pv.trios).toBe(2);
    expect(pv.cost).toBe(2 * SYNTH_COST.common);
    expect(pv.materials).toBe(6);
    expect(pv.skippedUpgraded).toBe(1);
    const n = s.inventory.length;
    const { s: s1, out } = run(s, (d, c) => batchSynthesize(d, c, 'common'));
    expect(out.results.length).toBe(2);
    expect(out.final.length).toBe(2);
    expect(out.results.every((r) => getItem(r.itemId).rarity === 'uncommon' && getItem(r.itemId).slot === 'helmet')).toBe(true);
    expect(s1.inventory.length).toBe(n - 4);
    expect(s1.player.gold).toBe(100_000_000 - 2 * SYNTH_COST.common);
    expect(s1.stats.synthesized).toBe(2);
    // the upgraded, locked and one leftover piece are still there
    expect(['up', 'lk'].every((u) => s1.inventory.some((e) => e.uid === u))).toBe(true);
    expect(s1.inventory.filter((e) => /^h\d$/.test(e.uid)).length).toBe(1);
    // includeUpgraded uses the +2 piece too
    expect(batchSynthPreview(s, 'common', { includeUpgraded: true }).trios).toBe(2);
    expect(batchSynthPreview(s, 'common', { includeUpgraded: true }).materials).toBe(6);
  });

  it('never uses equipped or unique items and keeps same-slot trios together', () => {
    let s = createNewGame('t');
    const uniq = ITEMS.find((i) => i.category === 'equipment' && i.unique && i.rarity !== 'mythic');
    s = produce(s, (d) => {
      d.player.gold = 100_000_000;
      for (let i = 0; i < 3; i++) push(d, 'h' + i, 'h_leather');
      for (let i = 0; i < 2; i++) push(d, 'b' + i, 'a_tunic');
      push(d, 'x', 'h_leather');
      if (uniq) {
        push(d, 'u1', uniq.id);
      }
    });
    const pvAll = batchSynthPreview(s, 'common');
    const pvSlot = batchSynthPreview(s, 'common', { sameSlotOnly: true });
    expect(pvSlot.trios).toBe(1);
    expect(pvAll.trios).toBe(2);
    const { s: s1 } = run(s, (d, c) => batchSynthesize(d, c, 'common', { sameSlotOnly: true }));
    expect(s1.inventory.some((e) => e.uid === 'start_w')).toBe(true);
    expect(s1.inventory.filter((e) => e.uid.startsWith('b')).length).toBe(2);
    if (uniq) expect(s1.inventory.some((e) => e.uid === 'u1')).toBe(true);
  });

  it('chains up to the target rarity and matches the preview', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 1_000_000;
      for (let i = 0; i < 9; i++) push(d, 'h' + i, 'h_leather');
    });
    const pv = batchSynthPreview(s, 'common', { target: 'rare' });
    expect(pv.steps.map((x) => x.trios)).toEqual([3, 1]);
    for (const seed of [1, 2, 3]) {
      const { s: s1, out } = run(s, (d, c) => batchSynthesize(d, c, 'common', { target: 'rare' }), makeCtx(seeded(seed), 1));
      expect(out.results.length).toBe(4);
      expect(out.final.length).toBe(1);
      expect(getItem(out.final[0].itemId).rarity).toBe('rare');
      expect(getItem(out.final[0].itemId).slot).toBe('helmet');
      expect(s1.player.gold).toBe(1_000_000 - 3 * SYNTH_COST.common - SYNTH_COST.uncommon);
    }
  });

  it('stops when gold runs out and refuses when nothing can be merged', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = SYNTH_COST.common * 2 + 10;
      for (let i = 0; i < 12; i++) push(d, 'h' + i, 'h_leather');
    });
    const pv = batchSynthPreview(s, 'common');
    expect(pv.trios).toBe(2);
    expect(pv.shortOfGold).toBe(true);
    const { s: s1, out } = run(s, (d, c) => batchSynthesize(d, c, 'common'));
    expect(out.results.length).toBe(2);
    expect(out.stoppedForGold).toBe(true);
    expect(s1.player.gold).toBe(10);
    expect(() => run(s1, (d, c) => batchSynthesize(d, c, 'common'))).toThrow();
    expect(() => run(createNewGame('t'), (d, c) => batchSynthesize(d, c, 'rare'))).toThrow();
  });
});

describe('grades above Mythic (S … Universal Secret)', () => {
  it('has 14 grades (Divine on top) and 37 ascended pieces per synthesis grade, with rising stats and prices', () => {
    expect(RARITIES).toEqual(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 's', 'ss', 'sss', 'ultra', 'secret', 'supersecret', 'universal', 'divine']);
    expect(RARITY_INFO.ultra.ko).toBe('울트라S');
    expect(RARITY_INFO.supersecret.ko).toBe('슈퍼 시크릿');
    expect(RARITY_INFO.universal.ko).toBe('유니버셜 시크릿');
    for (const r of ASCENDED_RARITIES) {
      const items = ITEMS.filter((i) => i.rarity === r && i.category === 'equipment');
      expect(items.length).toBe(ASCENDED_PER_TIER);
      expect(new Set(items.map((i) => i.slot)).size).toBe(6);
      for (const k of WEAPON_KIND_ORDER) expect(items.some((i) => i.kind === k)).toBe(true);
      for (const m of ARMOR_MATERIAL_ORDER) for (const slot of ['helmet', 'armor', 'gloves', 'boots']) expect(items.some((i) => i.slot === slot && i.material === m)).toBe(true);
      for (const a of ACC_KIND_ORDER) expect(items.some((i) => i.accKind === a)).toBe(true);
    }
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    const swords = ['w_genesis', ...ASCENDED_RARITIES.map((r) => `asc_${r}_sword`)].map(getItem);
    for (let i = 1; i < swords.length; i++) {
      expect(swords[i].stats!.atk!).toBeGreaterThan(swords[i - 1].stats!.atk!);
      if (i > 1) expect(swords[i].price).toBeGreaterThan(swords[i - 1].price);
    }
  });

  it('synthesizes Mythic → S → … → Universal Secret, keeping the slot and family', () => {
    let r: Rarity = 'mythic';
    let id = 'w_genesis';
    let s = createNewGame('t');
    for (const next of ASCENDED_RARITIES) {
      s = produce(s, (d) => {
        d.player.gold = 1e12;
        for (const u of ['a', 'b', 'c']) d.inventory.push({ uid: u + next, itemId: id, qty: 1, plus: 0, obtainedAt: 0 });
      });
      const chk = checkSynthesis(s, ['a', 'b', 'c'].map((u) => u + next));
      expect(chk).toMatchObject({ ok: true, rarity: r, target: next, kind: 'sword' });
      const res = run(s, (d, c) => synthesize(d, c, ['a', 'b', 'c'].map((u) => u + next)));
      s = res.s;
      expect(getItem(res.out.itemId)).toMatchObject({ rarity: next, slot: 'weapon', kind: 'sword' });
      r = next;
      id = res.out.itemId;
    }
    expect(SYNTH_COST.universal).toBe(0);
    expect(nextRarity('universal')).toBeNull();
  });

  it('the equipment summon can give S and SS (rarely), never SSS or higher', () => {
    const rates = new Map(GACHA.rates);
    expect(rates.get('s')).toBeGreaterThan(0);
    expect(rates.get('ss')).toBeGreaterThan(0);
    expect(rates.get('ss')!).toBeLessThan(rates.get('s')!);
    for (const r of ['sss', 'ultra', 'secret', 'supersecret', 'universal'] as Rarity[]) expect(rates.has(r)).toBe(false);
    const rng = seeded(7);
    expect(rollItemOfRarity(rng, 's', { gacha: true }).rarity).toBe('s');
    expect(rollItemOfRarity(rng, 'ss', { gacha: true }).rarity).toBe('ss');
    // never from monster drops
    for (const lv of [1, 100, 10000]) expect(dropRarityWeights(lv).some(([r]) => ASCENDED_RARITIES.includes(r))).toBe(false);
  });
});

describe('auto gacha', () => {
  it('stops at the target rarity, costs the premium price, and gives every result', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 100_000_000;
    });
    const { s: s1, out } = run(s, (d, c) => autoGacha(d, c, { stopAt: 'epic', maxPulls: 100 }));
    const last = out.results[out.results.length - 1];
    if (out.stopReason === 'target') expect(['epic', 'legendary', 'mythic']).toContain(last.rarity);
    expect(out.spent).toBe(out.results.length * autoUnitPrice(100));
    expect(out.unit).toBe(autoUnitPrice(100));
    expect(GACHA.auto).toBeGreaterThan(GACHA.single);
    expect(s1.gacha.pulls).toBe(out.results.length);
    expect(s1.gacha.history.length).toBe(Math.min(200, out.results.length));
  });

  it('stops when gold runs out', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = autoUnitPrice(100) * 3 + 10;
    });
    const { out } = run(s, (d, c) => autoGacha(d, c, { stopAt: 'mythic', maxPulls: 100 }));
    expect(out.results.length).toBeGreaterThanOrEqual(3);
    expect(['gold', 'target']).toContain(out.stopReason);
  });
});

describe('round 3: lock/sell-all, level, rank, monsters', () => {
  it('locked items cannot be sold; sell-all skips equipped and locked items', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.inventory.push({ uid: 'k1', itemId: 'w_iron', qty: 1, plus: 0, obtainedAt: 0, locked: true });
      d.inventory.push({ uid: 'k2', itemId: 'h_iron', qty: 1, plus: 0, obtainedAt: 0 });
      d.inventory.push({ uid: 'k3', itemId: 'p_mid', qty: 4, plus: 0, obtainedAt: 0 });
    });
    expect(() => run(s, (d, c) => sellItem(d, c, 'k1', 1))).toThrow(/잠긴/);
    const { s: s1, out } = run(s, (d, c) => sellAll(d, c, 'equipment'));
    expect(out.count).toBe(1); // only the unlocked, unequipped helmet
    expect(s1.inventory.some((e) => e.uid === 'k1')).toBe(true); // locked kept
    expect(s1.inventory.some((e) => e.uid === 'start_w')).toBe(true); // equipped kept
    expect(s1.inventory.some((e) => e.uid === 'k3')).toBe(true); // consumables kept in equipment scope
    const { s: s2 } = run(s1, (d, c) => sellAll(d, c, 'all'));
    expect(s2.inventory.map((e) => e.uid).sort()).toEqual(['k1', 'start_a', 'start_w']);
    const { s: s3 } = run(s2, (d, c) => toggleLock(d, c, 'k1'));
    expect(s3.inventory.find((e) => e.uid === 'k1')!.locked).toBe(false);
  });

  it('has no level cap and ATK grows in proportion to level', () => {
    for (const lv of [99, 100, 150, 500]) expect(levelFromExp(expForLevel(lv))).toBe(lv);
    expect(levelFromExp(expForLevel(250) - 1)).toBe(249);
    const at = (lv: number) => deriveStats(produce(createNewGame('t'), (d) => void (d.player.totalExp = expForLevel(lv))));
    expect(at(20).atk - at(10).atk).toBeGreaterThanOrEqual(100); // +10 per level (+STR)
    expect(at(200).level).toBe(200);
  });

  it('character rank is 1,000,000x harder while content unlocks use the base thresholds', () => {
    const s = produce(createNewGame('t'), (d) => {
      d.player.totalExp = expForLevel(40);
      d.tower.highestCleared = 30;
      d.stats.bossesDefeated = ['reaper', 'slime_king_gold', 'goblin_king', 'guest13', 'lich', 'dk_commander'];
    });
    expect(currentRank(s)).toBe('F');
    expect(unlockStage(s)).toBe('B');
    expect(floorAccess(s, 41).ok).toBe(false);
    expect(floorAccess(produce(s, (d) => void (d.tower.highestCleared = 40)), 41).ok).toBe(true); // stage B opens 41~60
    expect(floorAccess(produce(s, (d) => void (d.tower.highestCleared = 60)), 61).ok).toBe(false); // stage A needs 7 bosses
  });

  it('every monster has a signature skill and an ultimate', () => {
    for (const m of MONSTERS) if (m.family !== 'dummy') expect(MONSTER_SKILLS[m.id], m.id).toBeTruthy();
  });

  it('monsters telegraph their ultimate at 50% HP and use it the next turn', () => {
    const s = createNewGame('t');
    const d = deriveStats(s);
    const m = spawnMonster('dark_knight', 1);
    m.hp = Math.floor(m.maxHp * 0.5);
    m.skillRate = 0;
    let b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, { ...d, maxHp: 99999 }, 99999, d.maxMp, 0);
    const rng = seeded(11);
    const r1 = resolveTurn(b, { type: 'defend' }, rng);
    expect(r1.state.monster.charging).toBe('ult');
    expect(r1.events.some((e) => e.k === 'mCharge')).toBe(true);
    const r2 = resolveTurn(r1.state, { type: 'defend' }, rng);
    expect(r2.events.some((e) => e.k === 'text' && e.text.includes('칠흑의 참격'))).toBe(true);
    expect(r2.state.monster.ultUses).toBe(1);
    b = r2.state;
  });

  it('poison deals damage every turn', () => {
    const s = createNewGame('t');
    const d = deriveStats(s);
    const m = spawnMonster('dummy', 1);
    let b = createBattle({ kind: 'training', locationId: 'training', title: '', waves: [m], canEscape: true, bg: 'training', modifiers: {} }, d, d.maxHp, d.maxMp, 0);
    b = { ...b, player: { ...b.player, poison: { pct: 10, turns: 2 } } };
    const r = resolveTurn(b, { type: 'defend' }, seeded(1));
    const dot = r.events.find((e) => e.k === 'pDot');
    expect(dot && dot.k === 'pDot' && dot.dmg).toBe(Math.round(d.maxHp * 0.1));
    expect(r.state.player.poison!.turns).toBe(1);
  });
});

describe('round 4: attack types, characters, Q/W/E/R skills', () => {
  const mkBattle = (charId: string, monsterId = 'dummy', lvl = 10, mods?: (m: ReturnType<typeof spawnMonster>) => void) => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.activeCharacter = charId;
      d.player.totalExp = expForLevel(lvl);
      d.ownedCharacters = ['swordsman', 'mage', 'pyro', 'toxin', 'cleric'];
    });
    const d = deriveStats(s);
    const m = spawnMonster(monsterId, lvl);
    mods?.(m);
    const b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 0, charId);
    return { s, d, b };
  };

  it('has 5 attack types with 5 characters, each with exactly Q/W/E/R skills', () => {
    expect(ATK_TYPES.length).toBe(5);
    expect(new Set(CHARACTERS.map((c) => c.type)).size).toBe(5);
    for (const c of CHARACTERS) expect(c.skills.map((x) => x.key)).toEqual(['Q', 'W', 'E', 'R']);
    expect(CHARACTERS.filter((c) => c.starter).length).toBe(1);
  });

  it('new games own only the starter; the others come from the gacha', () => {
    const s = createNewGame('t');
    expect(s.ownedCharacters).toEqual(['swordsman']);
    expect(s.player.activeCharacter).toBe('swordsman');
    expect(() => run(s, (d, c) => setActiveCharacter(d, c, 'mage'))).toThrow();
  });

  it('the character banner gives shards; 50 shards unlock a character, then copies for evolution', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => void (d.player.gold = 1e13));
    // one pull: shards of a locked character, nothing unlocked yet
    let r = run(s, (d, c) => charGachaPull(d, c, 1));
    s = r.s;
    expect(r.out[0].shards).toBeGreaterThanOrEqual(3);
    expect(s.ownedCharacters).toEqual(['swordsman']);
    expect(lockedCharacters(s)).not.toContain(r.out[0].charId === 'swordsman' ? 'x' : 'swordsman');
    // 10-pull guarantee
    r = run(s, (d, c) => charGachaPull(d, c, 10));
    s = r.s;
    expect(r.out.some((x) => x.shards >= CHAR_GACHA.multiGuarantee)).toBe(true);
    // unlocking needs 50
    const someone = r.out[0].charId;
    if (charShards(s, someone) < CHAR_GACHA.shardsToUnlock) expect(() => run(s, (d, c) => unlockCharacter(d, c, someone))).toThrow('조각이 부족');
    // keep pulling and unlock everyone
    for (let i = 0; i < 40 && lockedCharacters(s).length; i++) {
      s = run(s, (d, c) => charGachaPull(d, c, 10), makeCtx(seeded(70 + i), 1)).s;
      for (const id of lockedCharacters(s)) if (charShards(s, id) >= CHAR_GACHA.shardsToUnlock) s = run(s, (d, c) => unlockCharacter(d, c, id)).s;
    }
    expect([...s.ownedCharacters].sort()).toEqual(['cleric', 'mage', 'pyro', 'swordsman', 'toxin']);
    // with everyone owned the banner keeps going: owned characters' shards become copies (50 = 1)
    const before = Object.values(s.charShards).reduce((a, b) => a + b, 0);
    const r3 = run(s, (d, c) => charGachaPull(d, c, 10));
    expect(r3.out.every((x) => x.owned)).toBe(true);
    expect(Object.values(r3.s.charShards).reduce((a, b) => a + b, 0)).toBe(before + r3.out.reduce((a, x) => a + x.shards, 0));
    expect(r3.s.ownedCharacters.length).toBe(5);
    // the equipment banner never gives characters
    const r2 = run(s, (d, c) => gachaPull(d, c, 10));
    expect(r2.out.some((x) => getItem(x.itemId).category === 'character')).toBe(false);
    const { s: s2 } = run(s, (d, c) => setActiveCharacter(d, c, 'cleric'));
    expect(s2.player.activeCharacter).toBe('cleric');
  });

  it('shards above 50 stay as copies on unlock (no gold conversion for heroes)', () => {
    const s = produce(createNewGame('t'), (d) => void (d.charShards = { mage: 157 }));
    const gold0 = s.player.gold;
    const { s: s1, out } = run(s, (d, c) => unlockCharacter(d, c, 'mage'));
    expect(s1.ownedCharacters).toContain('mage');
    expect(out.leftover).toBe(107);
    expect(out.refund).toBe(0);
    expect(s1.player.gold).toBe(gold0);
    expect(s1.charShards.mage).toBe(107); // 2 copies + 7
  });

  it('skills cost MP, go on cooldown, and are blocked until ready', () => {
    const { b } = mkBattle('swordsman');
    const rng = seeded(3);
    const q = activeSkills('swordsman')[0];
    const w = activeSkills('swordsman')[1];
    const r1 = resolveTurn(b, { type: 'skill', skillId: w.id }, rng);
    expect(r1.state.player.mp).toBeLessThan(b.player.mp);
    expect(r1.state.player.cooldowns[w.id]).toBe(w.cd - 1); // ticked once at round end
    const r2 = resolveTurn(r1.state, { type: 'skill', skillId: w.id }, rng);
    expect(r2.state).toBe(r1.state); // refused: still on cooldown
    expect(skillState(r1.state, w).ready).toBe(false);
    expect(skillState(r1.state, q).ready).toBe(true);
  });

  it('every skill announces itself (pSkill) before its hits, R flagged as ultimate', () => {
    for (const c of CHARACTERS) {
      for (const sk of activeSkills(c.id)) {
        const { b } = mkBattle(c.id);
        const r = resolveTurn({ ...b, player: { ...b.player, mp: 1e6, maxMp: 1e6 } }, { type: 'skill', skillId: sk.id }, seeded(5));
        const i = r.events.findIndex((e) => e.k === 'pSkill');
        expect(i, `${c.id} ${sk.key}`).toBeGreaterThanOrEqual(0);
        const ev = r.events[i];
        expect(ev.k === 'pSkill' && ev.ult).toBe(sk.key === 'R');
        expect(ev.k === 'pSkill' && ev.fx).toBe(sk.fx);
        const firstEffect = r.events.findIndex((e) => e.k === 'pAttack' || e.k === 'pHeal' || e.k === 'pBuff');
        if (firstEffect >= 0) expect(firstEffect).toBeGreaterThan(i);
      }
    }
  });

  it('weaknesses / resistances change damage', () => {
    // slime: weak to fire, immune to poison
    const dmgOf = (charId: string, skillIdx: number) => {
      const { b } = mkBattle(charId, 'slime_green', 10, (m) => void (m.maxHp = m.hp = 1e7));
      const sk = activeSkills(charId)[skillIdx];
      const r = resolveTurn({ ...b, monster: { ...b.monster, def: 0 } }, { type: 'skill', skillId: sk.id }, seeded(9));
      const hit = r.events.find((e) => e.k === 'pAttack');
      return hit && hit.k === 'pAttack' ? hit : null;
    };
    expect(affinityMult('slime_green', 'fire')).toBeGreaterThan(1);
    expect(affinityMult('slime_green', 'poison')).toBeLessThan(1);
    expect(affinityMult('skeleton', 'holy')).toBeGreaterThan(1);
    expect(dmgOf('pyro', 0)!.aff).toBe('weak');
    expect(dmgOf('toxin', 0)!.aff).toBe('immune');
  });

  it('fire burns and poison stacks over time, and burst detonates them', () => {
    const rng = seeded(21);
    const { b } = mkBattle('pyro', 'skeleton_warrior', 10, (m) => void (m.maxHp = m.hp = 1e7));
    const q = activeSkills('pyro')[0];
    const e = activeSkills('pyro')[2];
    let st = resolveTurn(b, { type: 'skill', skillId: q.id }, rng).state;
    expect(st.monster.burn).not.toBeNull();
    const hpAfterQ = st.monster.hp;
    expect(hpAfterQ).toBeLessThan(1e7);
    // burn ticked at the end of that round
    const t2 = resolveTurn(b, { type: 'skill', skillId: q.id }, seeded(21));
    expect(t2.events.some((x) => x.k === 'mDot' && x.kind === 'burn')).toBe(true);
    // burst consumes the burn
    st = { ...st, player: { ...st.player, mp: st.player.maxMp, cooldowns: {} } };
    const r = resolveTurn(st, { type: 'skill', skillId: e.id }, rng);
    expect(r.state.monster.burn).toBeNull();

    const tx = mkBattle('toxin', 'goblin', 10, (m) => void (m.maxHp = m.hp = 1e7)).b;
    const px = activeSkills('toxin')[0];
    const a1 = resolveTurn(tx, { type: 'skill', skillId: px.id }, seeded(5)).state;
    const a2 = resolveTurn({ ...a1, player: { ...a1.player, cooldowns: {}, mp: a1.player.maxMp } }, { type: 'skill', skillId: px.id }, seeded(6)).state;
    expect(a2.monster.poison!.dmg).toBeGreaterThan(a1.monster.poison!.dmg); // stacks
  });

  it('holy heals on hit and the cleric blessing heals + buffs defence', () => {
    const { b } = mkBattle('cleric', 'skeleton', 10, (m) => void (m.maxHp = m.hp = 1e7));
    const hurt = { ...b, player: { ...b.player, hp: Math.floor(b.player.maxHp * 0.5) } };
    const q = activeSkills('cleric')[0];
    const r = resolveTurn(hurt, { type: 'skill', skillId: q.id }, seeded(2));
    expect(r.events.some((e) => e.k === 'pHeal')).toBe(true);
    const bless = activeSkills('cleric')[2];
    const r2 = resolveTurn(hurt, { type: 'skill', skillId: bless.id }, seeded(2));
    expect(r2.state.player.hp).toBeGreaterThan(hurt.player.hp);
    expect(r2.state.player.buffs.some((x) => x.kind === 'def')).toBe(true);
  });

  it('character stat modifiers apply (mage trades HP/DEF for MATK)', () => {
    const at = (ch: string) => deriveStats(produce(createNewGame('t'), (d) => void ((d.player.activeCharacter = ch), (d.player.totalExp = expForLevel(30)))));
    expect(at('mage').matk).toBeGreaterThan(at('swordsman').matk);
    expect(at('swordsman').atk).toBeGreaterThan(at('mage').atk);
    expect(at('swordsman').maxHp).toBeGreaterThan(at('mage').maxHp);
  });

  it('migrates old saves: starter owned and active', () => {
    const s = createNewGame('t');
    const old = JSON.parse(JSON.stringify(s));
    delete old.ownedCharacters;
    delete old.player.activeCharacter;
    delete old.gacha.charPity;
    const n = normalizeState(old);
    expect(n.ownedCharacters).toEqual(['swordsman']);
    expect(n.player.activeCharacter).toBe('swordsman');
    expect(n.gacha.charPity).toBe(0);
  });
});

describe('round 5: weapon kinds & many more weapons', () => {
  const weapons = ITEMS.filter((i) => i.slot === 'weapon');
  const withWeapon = (itemId: string, plus = 0, charId = 'swordsman', lvl = 20) =>
    produce(createNewGame('t'), (d) => {
      d.player.activeCharacter = charId;
      d.ownedCharacters = ['swordsman', 'mage', 'pyro', 'toxin', 'cleric'];
      d.player.totalExp = expForLevel(lvl);
      d.inventory.push({ uid: 'w', itemId, qty: 1, plus, obtainedAt: 0 });
      d.player.equipment.weapon = 'w';
    });
  const battleOf = (s: GameState, monsterId = 'dummy') => {
    const d = deriveStats(s);
    const m = spawnMonster(monsterId, 20);
    m.maxHp = m.hp = 1e8;
    return createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 0, s.player.activeCharacter);
  };

  it('has 100+ weapons across 15 kinds, every kind with 5+ weapons and a shop entry', () => {
    expect(weapons.length).toBeGreaterThanOrEqual(100);
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length); // ids unique
    expect(WEAPON_KIND_ORDER.length).toBe(15);
    for (const k of WEAPON_KIND_ORDER) {
      const list = weapons.filter((w) => w.kind === k);
      expect(list.length, k).toBeGreaterThanOrEqual(5);
      expect(list.some((w) => w.shop === 'weapons'), k).toBe(true);
    }
    for (const w of weapons) {
      expect(w.kind ?? w.kinds, w.id).toBeTruthy();
      expect(ICONS[w.icon] || ICON_ALIAS[w.icon], `${w.id} icon ${w.icon}`).toBeTruthy();
      expect(w.price, w.id).toBeGreaterThan(0);
      expect(w.level, w.id).toBeGreaterThan(0);
      if (w.shop) expect(rankAtLeast(stageForLevel(w.level!) ?? 'F', w.minRank), w.id).toBe(true);
    }
  });

  it('kind passives apply while equipped and are not scaled by upgrades', () => {
    const base = deriveStats(withWeapon('w_hatchet'));
    expect(base.pierce).toBeCloseTo(0.12); // axe: 방어 관통 +12%
    expect(deriveStats(withWeapon('w_hatchet', 10)).pierce).toBeCloseTo(0.12);
    expect(deriveStats(withWeapon('w_dirk')).crit - deriveStats(withWeapon('w_hatchet')).crit).toBeGreaterThanOrEqual(6);
    expect(deriveStats(withWeapon('w_bokken')).critDmg).toBeCloseTo(1.75 + 0.18); // katana
    expect(deriveStats(withWeapon('w_sickle')).lifesteal).toBe(5); // scythe
    expect(deriveStats(withWeapon('w_notebook')).mpSave).toBe(15); // tome
    expect(deriveStats(withWeapon('w_pencil')).expBonus).toBe(3); // pen
  });

  it('tomes make skills cheaper; lifesteal heals; type damage only boosts its own type', () => {
    // mpSave
    const mage = (id: string) => battleOf(withWeapon(id, 0, 'mage'));
    const r = activeSkills('mage')[3];
    expect(skillState(mage('w_notebook'), r).mp).toBeLessThan(skillState(mage('w_practicewand'), r).mp);
    // lifesteal: hurt swordsman with a scythe heals by hitting
    const b = battleOf(withWeapon('w_sickle'));
    const hurt = { ...b, player: { ...b.player, hp: Math.floor(b.player.maxHp / 2) } };
    const res = resolveTurn(hurt, { type: 'attack' }, seeded(3));
    expect(res.events.some((e) => e.k === 'pHeal')).toBe(true);
    // type damage: the same weapon with fireDmg boosts the pyro but not the mage
    const dmgWith = (charId: string, fire: number) => {
      const bb = battleOf(withWeapon('w_ember', 0, charId));
      bb.player.typeDmg = { fire };
      const out = resolveTurn(bb, { type: 'skill', skillId: activeSkills(charId)[0].id }, seeded(9));
      return out.events.filter((e) => e.k === 'pAttack').reduce((a, e) => a + (e.k === 'pAttack' ? e.dmg : 0), 0);
    };
    expect(dmgWith('pyro', 50)).toBeGreaterThan(dmgWith('pyro', 0));
    expect(dmgWith('mage', 50)).toBe(dmgWith('mage', 0));
  });

  it('drops / summons are not flooded by weapons', () => {
    const rng = seeded(77);
    let w = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) if (rollItemOfRarity(rng, 'rare', { gacha: true }).slot === 'weapon') w++;
    expect(w / N).toBeLessThan(0.5);
    expect(w / N).toBeGreaterThan(0.15);
  });

  it('three same-kind weapons synthesize into a weapon of that kind', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.player.gold = 5_000_000;
      for (const u of ['a', 'b', 'c']) d.inventory.push({ uid: u, itemId: 'w_bokken', qty: 1, plus: 0, obtainedAt: 0 });
    });
    expect(checkSynthesis(s, ['a', 'b', 'c']).kind).toBe('katana');
    for (let seed = 1; seed < 6; seed++) {
      const { s: s1, out } = run(s, (d, c) => synthesize(d, c, ['a', 'b', 'c']), makeCtx(seeded(seed), 1));
      expect(getItem(out.itemId).kind).toBe('katana');
      expect(getItem(out.itemId).rarity).toBe('uncommon');
      expect(s1.discovered).toContain(out.itemId);
    }
  });

  it('codex: obtained items are recorded; old saves start from what they hold', () => {
    const s = produce(createNewGame('t'), (d) => void (d.player.gold = 1_000_000));
    expect(s.discovered).toEqual(expect.arrayContaining(['w_wood', 'a_tunic', 'p_small']));
    const { s: s1 } = run(s, (d, c) => buyItem(d, c, 'w_knife'));
    expect(s1.discovered).toContain('w_knife');
    const old = JSON.parse(JSON.stringify(produce(s, (d) => void d.inventory.push({ uid: 'z', itemId: 'w_claymore', qty: 1, plus: 0, obtainedAt: 0 }))));
    delete old.discovered;
    const n = normalizeState(old);
    expect(n.discovered).toEqual(expect.arrayContaining(['w_wood', 'w_claymore']));
    expect(normalizeState(JSON.parse(JSON.stringify(s1))).discovered).toEqual(s1.discovered); // kept as is
  });
});

describe('round 6: armor materials, set bonuses, accessory kinds', () => {
  const gearOf = (slot: string) => ITEMS.filter((i) => i.category === 'equipment' && i.slot === slot);
  const wearing = (ids: Record<string, string>, lvl = 30) =>
    produce(createNewGame('t'), (d) => {
      d.player.totalExp = expForLevel(lvl);
      d.player.equipment.armor = null;
      d.player.equipment.weapon = null;
      for (const [pos, id] of Object.entries(ids)) {
        d.inventory.push({ uid: 'u_' + pos, itemId: id, qty: 1, plus: 0, obtainedAt: 0 });
        (d.player.equipment as Record<string, string | null>)[pos] = 'u_' + pos;
      }
    });

  it('every armor slot and accessories have many items; every piece has a material / kind', () => {
    expect(gearOf('helmet').length).toBeGreaterThanOrEqual(25);
    expect(gearOf('armor').length).toBeGreaterThanOrEqual(25);
    expect(gearOf('gloves').length).toBeGreaterThanOrEqual(20);
    expect(gearOf('boots').length).toBeGreaterThanOrEqual(15);
    expect(gearOf('accessory').length).toBeGreaterThanOrEqual(45);
    for (const slot of ['helmet', 'armor', 'gloves', 'boots']) {
      for (const it of gearOf(slot)) expect(it.material ?? it.materials, it.id).toBeTruthy();
      for (const m of ARMOR_MATERIAL_ORDER) expect(gearOf(slot).some((i) => i.material === m), `${slot}/${m}`).toBe(true);
    }
    for (const it of gearOf('accessory')) expect(it.accKind ?? it.accKinds, it.id).toBeTruthy();
    for (const k of ACC_KIND_ORDER) expect(gearOf('accessory').filter((i) => i.accKind === k).length, k).toBeGreaterThanOrEqual(5);
    for (const it of ITEMS.filter((i) => i.category === 'equipment')) {
      expect(ICONS[it.icon] || ICON_ALIAS[it.icon], `${it.id} icon ${it.icon}`).toBeTruthy();
      if (it.shop) expect(rankAtLeast(stageForLevel(it.level!) ?? 'F', it.minRank), it.id).toBe(true);
    }
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
  });

  it('2-piece and 4-piece material sets apply', () => {
    const none = deriveStats(wearing({ helmet: 'h_pot', armor: 'a_tunic' })); // plate + cloth: no set
    const plate2 = deriveStats(wearing({ helmet: 'h_pot', armor: 'a_breastplate' }));
    const plate4 = deriveStats(wearing({ helmet: 'h_pot', armor: 'a_breastplate', gloves: 'g_iron', boots: 'b_iron' }));
    expect(none.dmgReduce).toBe(0);
    expect(plate2.def).toBeGreaterThan(deriveStats(wearing({ helmet: 'h_pot' })).def + 17); // +17 flat and DEF +10%
    expect(plate2.dmgReduce).toBe(0);
    expect(plate4.dmgReduce).toBe(10);
    const leather4 = deriveStats(wearing({ helmet: 'h_leather', armor: 'a_leather', gloves: 'g_leather', boots: 'b_leather' }));
    expect(leather4.dodge).toBe(7);
    expect(leather4.critDmg).toBeCloseTo(1.75 + 0.15);
    const cloth4 = deriveStats(wearing({ helmet: 'h_bandana', armor: 'a_tunic', gloves: 'g_cotton', boots: 'b_sandal' }));
    expect(cloth4.mpSave).toBe(10);
    expect(cloth4.dmgPct).toBe(6);
  });

  it('accessory kinds give passives, stacking for two of the same kind', () => {
    const one = deriveStats(wearing({ acc1: 'e_stud' }));
    const two = deriveStats(wearing({ acc1: 'e_stud', acc2: 'e_hawk' }));
    const base = deriveStats(wearing({}));
    const gain = one.crit - base.crit; // passive +2, crit +1, dex +1 → +0.15 (crit is rounded to 0.1)
    expect(gain).toBeGreaterThanOrEqual(3);
    expect(gain).toBeLessThanOrEqual(3.3);
    expect(two.crit).toBeGreaterThan(one.crit + 2);
    expect(deriveStats(wearing({ acc1: 'n_shell' })).maxHp).toBeGreaterThan(base.maxHp + 15); // +15 flat and HP +3%
  });

  it('damage reduction lowers monster damage, but not true damage; dodge adds evasion', () => {
    const run1 = (ids: Record<string, string>) => {
      const s = wearing(ids, 20);
      const d = deriveStats(s);
      const m = spawnMonster('slime_green', 20);
      m.maxHp = m.hp = 1e8;
      let total = 0;
      for (let i = 0; i < 200; i++) {
        const b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [{ ...m }], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 0, 'swordsman');
        b.player.dodge = 0; // isolate damage reduction
        const r = resolveTurn(b, { type: 'defend' }, seeded(500 + i));
        total += r.events.filter((e) => e.k === 'mAttack').reduce((a, e) => a + (e.k === 'mAttack' ? e.dmg : 0), 0);
      }
      return { total, d };
    };
    const plain = run1({});
    const reduced = run1({ armor: 'a_eternal' }); // dmgReduce 5 (+ big DEF)
    expect(reduced.d.dmgReduce).toBe(5);
    expect(reduced.total).toBeLessThan(plain.total);
    const dodgy = deriveStats(wearing({ boots: 'b_winged', helmet: 'h_galeband' }));
    expect(dodgy.dodge).toBe(4 + 3 + 3); // items + leather 2-piece set
  });

  it('drops stay varied: no single equipment slot floods common drops, consumables still drop', () => {
    const rng = seeded(11);
    const tally: Record<string, number> = {};
    const N = 6000;
    for (let i = 0; i < N; i++) {
      const it = rollItemOfRarity(rng, 'common', { maxLevel: 30 });
      const g = it.category === 'equipment' ? it.slot! : it.category;
      tally[g] = (tally[g] || 0) + 1;
    }
    for (const v of Object.values(tally)) expect(v / N).toBeLessThan(0.3);
    expect((tally.consumable || 0) / N).toBeGreaterThan(0.08);
  });

  it('synthesis keeps armor material and accessory kind', () => {
    const s0 = produce(createNewGame('t'), (d) => {
      d.player.gold = 99999;
      for (const u of ['a', 'b', 'c']) d.inventory.push({ uid: u, itemId: 'h_pot', qty: 1, plus: 0, obtainedAt: 0 });
      for (const u of ['x', 'y', 'z']) d.inventory.push({ uid: u, itemId: 'c_clover', qty: 1, plus: 0, obtainedAt: 0 });
    });
    expect(checkSynthesis(s0, ['a', 'b', 'c']).material).toBe('plate');
    expect(checkSynthesis(s0, ['x', 'y', 'z']).accKind).toBe('charm');
    for (let seed = 1; seed < 6; seed++) {
      const r1 = run(s0, (d, c) => synthesize(d, c, ['a', 'b', 'c']), makeCtx(seeded(seed), 1)).out;
      expect(getItem(r1.itemId).slot).toBe('helmet');
      expect(getItem(r1.itemId).material).toBe('plate');
      const r2 = run(s0, (d, c) => synthesize(d, c, ['x', 'y', 'z']), makeCtx(seeded(seed), 1)).out;
      expect(getItem(r2.itemId).accKind).toBe('charm');
    }
  });
});

describe('tower: continue climbing from the result screen', () => {
  const at = (highest: number) =>
    produce(createNewGame('t'), (d) => {
      d.tower.highestCleared = highest;
      d.player.totalExp = expForLevel(40);
    });

  it('goes straight to the next battle floor', () => {
    const s = at(1);
    expect(towerNextStep(s, 1)).toMatchObject({ kind: 'battle', floor: 2 });
    const { out } = run(s, (d, c) => continueTower(d, c, 1));
    expect(out.floor).toBe(2);
  });

  it('opens an unopened treasure floor on the way, then starts the next battle', () => {
    const s = at(2);
    const step = towerNextStep(s, 2);
    expect(step).toMatchObject({ kind: 'battle', floor: 4, treasure: 3 });
    const { s: s1, out } = run(s, (d, c) => continueTower(d, c, 2));
    expect(out.floor).toBe(4);
    expect(s1.tower.highestCleared).toBe(3);
  });

  it('skips cleared treasure / event / merchant floors and sends choice floors to the tower screen', () => {
    // replaying 7F when 8F (event) and 9F (merchant) are already cleared → 10F boss
    expect(towerNextStep(at(12), 7)).toMatchObject({ kind: 'battle', floor: 10 });
    // 8F event not cleared yet → needs the tower screen
    expect(towerNextStep(at(7), 7)).toMatchObject({ kind: 'visit', floor: 8 });
    // 13F needs the seal quiz → tower screen
    expect(towerNextStep(at(12), 12)).toMatchObject({ kind: 'visit', floor: 13 });
  });

  it('can keep climbing floor after floor without any cost', () => {
    let s = at(1);
    for (let f = 1; f < 3; f++) {
      const { s: s1, out } = run(s, (d, c) => continueTower(d, c, f));
      expect(out.floor).toBeGreaterThan(f);
      s = produce(s1, (d) => void (d.tower.highestCleared = Math.max(d.tower.highestCleared, out.floor!)));
    }
    expect(s.tower.highestCleared).toBeGreaterThanOrEqual(3);
  });

  it('respects sealed floors', () => {
    const s = produce(at(20), (d) => void (d.player.totalExp = 0));
    expect(towerNextStep(s, 20).kind).toBe('locked');
  });
});

describe('pets', () => {
  const withPets = (list: [string, string][], gold = 0) =>
    produce(createNewGame('t'), (d) => {
      d.player.gold = gold;
      d.player.totalExp = expForLevel(20);
      for (const [k, r] of list) addPet(d, null, k as never, r as never);
    });

  it('3 same pets merge into the next grade; mixed or active pets are refused', () => {
    let s = withPets([['undine', 'common'], ['undine', 'common'], ['undine', 'common'], ['undine', 'common'], ['bell', 'common']]);
    const active = s.player.activePet!; // the first pet joined automatically
    const ids = s.pets.filter((p) => p.uid !== active && p.kind === 'undine').map((p) => p.uid);
    expect(ids).toHaveLength(3);
    expect(() => run(s, (d, c) => mergePets(d, c, [active, ids[0], ids[1]]))).toThrow('출전 중인 펫');
    const bell = s.pets.find((p) => p.kind === 'bell')!.uid;
    expect(() => run(s, (d, c) => mergePets(d, c, [ids[0], ids[1], bell]))).toThrow('같은 정령');
    const r = run(s, (d, c) => mergePets(d, c, ids));
    s = r.s;
    expect(r.out.rarity).toBe('uncommon');
    expect(s.pets.length).toBe(3);
  });

  it('merge-all chains upward all the way to Mythic (and stops there by default)', () => {
    // 243 commons = 1 mythic (3^5)
    const s = withPets(Array.from({ length: 244 }, () => ['zagred', 'common'] as [string, string]));
    const { s: s1 } = run(s, (d, c) => mergeAllPets(d, c));
    const grades = s1.pets.map((p) => p.rarity).sort();
    expect(grades).toEqual(['common', 'mythic']); // the active common stays out of merging
    // three mythics stay mythic: Mythic is the spirits' top grade (kept for the Secret fusion) …
    const s2 = withPets([['licht', 'common'], ['bell', 'mythic'], ['bell', 'mythic'], ['bell', 'mythic']]);
    expect(mergeAllTrios(s2)).toBe(0);
    expect(mergeAllTrios(s2, 'universal')).toBe(0);
    expect(() => run(s2, (d, c) => mergeAllPets(d, c))).toThrow();
    // … while Angels merge on when the cap is raised
    const s3 = withPets([['licht', 'common'], ['angel', 'secret'], ['angel', 'secret'], ['angel', 'secret']]);
    expect(mergeAllTrios(s3)).toBe(0);
    expect(mergeAllTrios(s3, 'supersecret')).toBe(1);
    const { s: s4 } = run(s3, (d, c) => mergeAllPets(d, c, 'supersecret'));
    expect(s4.pets.filter((p) => p.kind === 'angel').map((p) => p.rarity)).toEqual(['supersecret']);
  });

  it('spirits merge up to Mythic; Angel / Devil merge Secret → Super Secret → Universal Secret', () => {
    const chain = (kind: string, from: Rarity) => {
      const s = withPets([['licht', 'common'], [kind, from], [kind, from], [kind, from]]);
      const ids = s.pets.filter((p) => p.kind === kind).map((p) => p.uid);
      return checkPetMerge(s, ids);
    };
    expect(chain('undine', 'epic')).toMatchObject({ ok: true, to: 'legendary' });
    expect(chain('undine', 'legendary')).toMatchObject({ ok: true, to: 'mythic' });
    expect(chain('undine', 'mythic').ok).toBe(false); // spirits cap at Mythic
    expect(nextPetRarity('mythic', 'zagred')).toBeNull();
    expect(chain('angel', 'secret')).toMatchObject({ ok: true, to: 'supersecret' });
    expect(chain('devil', 'supersecret')).toMatchObject({ ok: true, to: 'universal' });
    expect(chain('devil', 'universal').ok).toBe(false);
    // grade multipliers keep rising
    const mults = PET_RARITIES.map((r) => PET_GRADE_MULT[r]);
    for (let i = 1; i < mults.length; i++) expect(mults[i]).toBeGreaterThan(mults[i - 1]);
    expect(petPassive('angel', 'universal').hpPct!).toBeGreaterThan(petPassive('angel', 'secret').hpPct!);
  });

  it('Mythic water + wind + light → Angel, fire + dark + destruction → Devil (Secret)', () => {
    const s = withPets([['licht', 'common'], ['undine', 'mythic'], ['bell', 'mythic'], ['licht', 'mythic'], ['salamander', 'mythic'], ['yami', 'mythic'], ['zagred', 'mythic']]);
    const r1 = run(s, (d, c) => fusePets(d, c, 'angel'));
    expect(r1.out).toMatchObject({ kind: 'angel', rarity: 'secret' });
    const r2 = run(r1.s, (d, c) => fusePets(d, c, 'devil'));
    expect(r2.out).toMatchObject({ kind: 'devil', rarity: 'secret' });
    expect(r2.s.pets.map((p) => p.kind).sort()).toEqual(['angel', 'devil', 'licht']);
    // missing mythic → refused
    expect(() => run(withPets([['undine', 'mythic'], ['bell', 'mythic'], ['licht', 'legendary']]), (d, c) => fusePets(d, c, 'angel'))).toThrow('신화');
  });

  it('pet summon: grades up to Legendary only, Epic pity, 10-pull guarantee', () => {
    let s = withPets([], 1e11);
    const grades = new Set<string>();
    let sinceEpic = 0;
    let maxGap = 0;
    for (let i = 0; i < 40; i++) {
      const r = run(s, (d, c) => petGachaPull(d, c, 10), makeCtx(seeded(900 + i), 1));
      s = r.s;
      expect(r.out.some((x) => ['rare', 'epic', 'legendary'].includes(x.rarity))).toBe(true);
      for (const x of r.out) {
        grades.add(x.rarity);
        if (x.rarity === 'epic' || x.rarity === 'legendary') sinceEpic = 0;
        else maxGap = Math.max(maxGap, ++sinceEpic);
      }
    }
    expect(grades.has('mythic')).toBe(false);
    expect(grades.has('secret')).toBe(false);
    expect(maxGap).toBeLessThan(PET_GACHA.pity);
    expect(s.pets.length).toBe(400);
    expect(s.gacha.petPulls).toBe(400);
  });

  it('the active pet gives its passive and acts in battle', () => {
    const s0 = withPets([['zagred', 'legendary']]);
    const base = deriveStats(produce(s0, (d) => void (d.player.activePet = null)));
    const withPet = deriveStats(s0);
    expect(withPet.pierce).toBeGreaterThan(base.pierce);
    expect(petPassive('zagred', 'legendary').pierce).toBeCloseTo(1.2 * PET_GRADE_MULT.legendary, 1);
    const pet = s0.pets[0];
    const m = spawnMonster('slime_green', 20);
    m.maxHp = m.hp = 1e8;
    const b = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, withPet, withPet.maxHp, withPet.maxMp, 0, 'swordsman', pet);
    const r = resolveTurn(b, { type: 'defend' }, seeded(4));
    const hit = r.events.find((e) => e.k === 'petAct');
    expect(hit && hit.k === 'petAct' && hit.dmg).toBeGreaterThan(0);
    expect(r.state.monster.hp).toBeLessThan(1e8);
    // undine heals
    const s1 = withPets([['undine', 'mythic']]);
    const d1 = deriveStats(s1);
    const b1 = createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [spawnMonster('slime_green', 1)], canEscape: true, bg: 'forest', modifiers: {} }, d1, 10, d1.maxMp, 0, 'swordsman', s1.pets[0]);
    const r1 = resolveTurn(b1, { type: 'defend' }, seeded(4));
    expect(r1.events.some((e) => e.k === 'pHeal')).toBe(true);
    // switching the partner
    const { s: s2 } = run(s1, (d, c) => setActivePet(d, c, null));
    expect(s2.player.activePet).toBeNull();
  });

  it('old saves get an empty pet box', () => {
    const old = JSON.parse(JSON.stringify(createNewGame('t')));
    delete old.pets;
    delete old.player.activePet;
    delete old.gacha.petPity;
    const n = normalizeState(old);
    expect(n.pets).toEqual([]);
    expect(n.player.activePet).toBeNull();
    expect(n.gacha.petPity).toBe(0);
  });
});

describe('admin: max out', () => {
  it('maxes everything without deleting progress', () => {
    const s0 = produce(createNewGame('관리자'), (d) => {
      d.study.push({ id: 'keep', subject: '수학', seconds: 3600, day: 1, at: 1, exp: 60, gold: 30, bonusPct: 0 });
    });
    const invBefore = s0.inventory.map((e) => e.uid);
    const { s } = run(s0, (d, c) => adminMaxOut(d, c));
    expect(levelFromExp(s.player.totalExp)).toBeGreaterThanOrEqual(ADMIN_MAX_LEVEL);
    expect(s.player.gold).toBe(ADMIN_MAX_GOLD);
    expect(s.player.gems).toBe(ADMIN_MAX_GEMS);
    expect(currentRank(s)).toBe('SSS');
    expect(unlockStage(s)).toBe('SSS');
    expect(s.tower.highestCleared).toBe(100);
    // every hero at Legendary is kept, plus the chaos witch and all five forms (she leads)
    expect(s.ownedCharacters.length).toBe(CHARACTERS.length + 6);
    expect(s.player.activeCharacter).toBe('witch');
    for (const c of CHARACTERS) expect(s.charStage[c.id]).toBe(4);
    // pets: the World Creator leads, GOD and the Universal Angel fill both party slots, all fully awakened
    expect(s.player.petSlots).toBe(PET_SLOT_MAX);
    expect(deployedPets(s).map((p) => [p.kind, p.rarity])).toEqual([
      ['creator', 'divine'],
      ['god', 'god'],
      ['angel', 'universal'],
    ]);
    expect(s.player.godFusionOpen).toBe(true);
    expect(s.pets.some((p) => p.kind === 'devil' && p.rarity === 'universal')).toBe(true);
    expect(s.pets.some((p) => p.kind === 'undine' && p.rarity === 'mythic')).toBe(true);
    for (const p of s.pets) expect(awakenLevel(p)).toBe(AWAKEN_MAX);
    // gear: Divine, +10 ★5, every socket (extra ones too) holding a tier-V rune
    const weapon = s.inventory.find((e) => e.uid === s.player.equipment.weapon)!;
    expect(weapon.plus).toBe(10);
    expect(getItem(weapon.itemId).rarity).toBe('divine');
    const runesUsed = new Set<string>();
    for (const pos of ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'acc1', 'acc2'] as const) {
      const e = s.inventory.find((x) => x.uid === s.player.equipment[pos])!;
      expect(getItem(e.itemId).rarity).toBe('divine');
      expect(starOf(e)).toBe(STAR_MAX);
      expect(e.runeSlots).toBe(RUNE_EXTRA_MAX);
      expect(e.runes!.length).toBe(runeSockets(getItem(e.itemId), e));
      for (const r of e.runes!) runesUsed.add(r);
    }
    expect([...runesUsed].sort()).toEqual(RUNE_KINDS.map((k) => runeId(k.id, RUNE_TIERS)).sort());
    // nothing removed
    expect(s.study.map((r) => r.id)).toContain('keep');
    for (const u of invBefore) expect(s.inventory.some((e) => e.uid === u)).toBe(true);
  });
});

describe('day change cooldown (18h) and training ground auto-hunt', () => {
  it('the date changes right away, then the next change waits 18 hours', () => {
    const H = 3600 * 1000;
    let s = createNewGame('t', 1_000_000);
    const at = (h: number) => makeCtx(seeded(1), 1_000_000 + h * H);
    // first change: immediately (no finished day yet)
    expect(msUntilNextDay(s, 1_000_000)).toBe(0);
    ({ s } = run(s, (d, c) => advanceDay(d, c), at(0.5)));
    expect(s.day.number).toBe(2);
    expect(s.day.startedAt).toBe(1_000_000 + 0.5 * H);
    expect(nextDayAvailableAt(s)).toBe(1_000_000 + 18.5 * H);
    // too early → nothing changes, the error says how long is left
    expect(() => run(s, (d, c) => advanceDay(d, c), at(10))).toThrow('18시간');
    expect(() => run(s, (d, c) => advanceDay(d, c), at(18.4))).toThrow('6분 남음');
    expect(msUntilNextDay(s, 1_000_000 + 17.5 * H)).toBe(H);
    // 18 hours after the change → changes again right away
    ({ s } = run(s, (d, c) => advanceDay(d, c), at(18.5)));
    expect(s.day.number).toBe(3);
    expect(s.day.status).toBe('active');
    expect(() => run(s, (d, c) => advanceDay(d, c), at(30))).toThrow('18시간');
    expect(run(s, (d, c) => advanceDay(d, c), at(36.5)).s.day.number).toBe(4);
  });

  it('stamina is gone: old saves load fine, quests give no stamina, the old drink now heals', () => {
    const raw = JSON.parse(JSON.stringify(createNewGame('old')));
    raw.player.stamina = 57;
    raw.inventory.push({ uid: 'dr', itemId: 'd_stamina', qty: 2, plus: 0, obtainedAt: 0 });
    let s = normalizeState(raw);
    s = produce(s, (d) => {
      d.player.hp = 1;
      d.player.mp = 0;
    });
    const r = run(s, (d, c) => useItem(d, c, 'dr'));
    expect(r.s.player.hp).toBeGreaterThan(1);
    expect(r.s.player.mp).toBeGreaterThan(0);
    expect(r.s.inventory.find((e) => e.uid === 'dr')!.qty).toBe(1);
    expect(getItem('d_stamina').use).toMatchObject({ type: 'heal' });
    for (const q of QUESTS) expect(Object.keys(q.reward)).not.toContain('stamina');
  });

  it('auto-hunt builds up gold over real time, capped at 12 hours, and keeps hunting after a claim', () => {
    const t0 = 5_000_000;
    let s = produce(vet(createNewGame('t', t0)), (d) => void (d.player.totalExp = expForLevel(20)));
    ({ s } = run(s, (d, c) => startIdle(d, c), makeCtx(seeded(1), t0)));
    expect(() => run(s, (d, c) => startIdle(d, c), makeCtx(seeded(1), t0))).toThrow('이미');
    const two = idleStatus(s, t0 + 2 * 3600 * 1000);
    expect(two.gold).toBeGreaterThan(0);
    expect(two.dropRolls).toBe(8);
    const capped = idleStatus(s, t0 + 30 * 3600 * 1000);
    expect(capped.capped).toBe(true);
    expect(capped.minutes).toBe(12 * 60);
    const gold0 = s.player.gold;
    const r = run(s, (d, c) => claimIdle(d, c), makeCtx(seeded(2), t0 + 3 * 3600 * 1000));
    expect(r.s.player.gold - gold0).toBe(r.out.gold);
    expect(r.out.gold).toBeGreaterThan(700_000); // Lv 20, 3 h: (20 + 20) G/min × 100 × 180 min
    expect(r.s.idle.startedAt).toBe(t0 + 3 * 3600 * 1000); // still hunting
    const stop = run(r.s, (d, c) => claimIdle(d, c, true), makeCtx(seeded(3), t0 + 4 * 3600 * 1000));
    expect(stop.s.idle.startedAt).toBeNull();
    expect(() => run(stop.s, (d, c) => claimIdle(d, c), makeCtx(seeded(3), t0 + 5 * 3600 * 1000))).toThrow('자동사냥 중이 아니');
    // 12 hours at Lv 20 = 28,800 G × 100
    expect(Math.round(idleRates(s).goldPerMin * 12 * 60)).toBe(2_880_000);
  });
});

describe('sell all: grade limit', () => {
  it('sells only items at or below the chosen grade (never equipped / locked)', () => {
    let s = createNewGame('t');
    s = produce(s, (d) => {
      d.inventory.push({ uid: 'c1', itemId: 'w_bronze', qty: 1, plus: 0, obtainedAt: 0 }); // common
      d.inventory.push({ uid: 'u1', itemId: 'w_steel', qty: 1, plus: 0, obtainedAt: 0 }); // uncommon
      d.inventory.push({ uid: 'r1', itemId: 'w_flame', qty: 1, plus: 0, obtainedAt: 0 }); // rare
      d.inventory.push({ uid: 'e1', itemId: 'w_thunder', qty: 1, plus: 0, obtainedAt: 0 }); // epic
      d.inventory.push({ uid: 'u2', itemId: 'w_claymore', qty: 1, plus: 0, obtainedAt: 0, locked: true }); // uncommon, locked
    });
    const p = sellAllPreview(s, 'equipment', 'uncommon');
    expect(p.entries.map((e) => e.uid).sort()).toEqual(['c1', 'u1']); // start_w (equipped) and locked u2 skipped
    expect(p.skippedHigher).toBe(2);
    const { s: s1 } = run(s, (d, c) => sellAll(d, c, 'equipment', 'uncommon'));
    expect(s1.inventory.map((e) => e.uid)).toEqual(expect.arrayContaining(['r1', 'e1', 'u2', 'start_w']));
    expect(s1.inventory.some((e) => e.uid === 'c1' || e.uid === 'u1')).toBe(false);
    // default = every grade
    expect(sellAllPreview(s1, 'equipment').entries.map((e) => e.uid).sort()).toEqual(['e1', 'r1']);
  });
});

describe('gold income round', () => {
  const atDay = (s: GameState, n: number) => produce(s, (d) => void (d.day.number = n));

  it('attendance: one claim per RPG day, 7-day cycle with growing gold and chests, resets after a missed day', () => {
    let s = vet(createNewGame('t'));
    expect(attendanceStatus(s)).toMatchObject({ canClaim: true, next: 1 });
    const g0 = s.player.gold;
    let r = run(s, (d, c) => claimAttendance(d, c));
    expect(r.out.day).toBe(1);
    expect(r.s.player.gold - g0).toBe(attendanceGold(1, 1));
    expect(() => run(r.s, (d, c) => claimAttendance(d, c))).toThrow('이미');
    s = r.s;
    for (let day = 2; day <= 7; day++) {
      s = atDay(s, day);
      r = run(s, (d, c) => claimAttendance(d, c));
      expect(r.out.day).toBe(day);
      s = r.s;
    }
    expect(s.inventory.some((e) => e.itemId === 'chest_gold')).toBe(true);
    expect(s.inventory.some((e) => e.itemId === 'chest_silver')).toBe(true);
    expect(attendanceGold(1, 7)).toBe(attendanceGold(1, 1) * 6);
    // after day 7 the cycle starts over
    s = atDay(s, 8);
    expect(attendanceStatus(s).next).toBe(1);
    s = run(s, (d, c) => claimAttendance(d, c)).s;
    // skipping a day resets the streak
    s = atDay(s, 10);
    expect(attendanceStatus(s).next).toBe(1);
    expect(s.attendance.total).toBe(8);
  });

  it('old saves get the attendance record', () => {
    const raw = JSON.parse(JSON.stringify(createNewGame('old'))) as Record<string, unknown>;
    delete raw.attendance;
    const s = normalizeState(raw);
    expect(s.attendance).toEqual({ lastDay: 0, streak: 0, total: 0 });
  });

  it('gold sources pay far more and grow with level', () => {
    expect(monsterBase(50).gold).toBeGreaterThan(6 * (4 + 1.8 * 50));
    expect(levelUpGold(50)).toBe(22500);
    expect(SELL_RATE).toBe(0.6);
    expect(sellPrice({ uid: 'x', itemId: 'w_wood', qty: 1, plus: 0, obtainedAt: 0 })).toBe(goldIncome(Math.floor(itemValue(getItem('w_wood'), 0) * 0.6)));
    const lv1 = vet(createNewGame('t'));
    const lv40 = produce(lv1, (d) => void (d.player.totalExp = expForLevel(40)));
    expect(goldScale(lv40)).toBe(3);
    const q = QUESTS.find((x) => x.id === 'd_study30')!;
    expect(questGold(lv1, q.reward)).toBe(goldIncome(Math.floor(q.reward.gold! * QUEST_GOLD_MULT * goldScale(lv1))));
    expect(questGold(lv40, q.reward)).toBe(q.reward.gold! * QUEST_GOLD_MULT * 3 * GOLD_INCOME_MULT);
    const g0 = lv40.player.gold;
    const done = produce(lv40, (d) => void (d.study = [{ id: 'r', subject: '수학', seconds: 1800, day: d.day.number, at: 0, exp: 0, gold: 0, bonusPct: 0 }]));
    const r = run(done, (d, c) => claimQuest(d, c, 'd_study30'));
    expect(r.s.player.gold - g0).toBe(q.reward.gold! * QUEST_GOLD_MULT * 3 * GOLD_INCOME_MULT);
    expect(r.s.player.gold - g0).toBe(questGold(lv40, q.reward)); // shown = paid
  });

  it('Treasure Goblins show up in hunting grounds and drop ×25 gold', () => {
    const s = createNewGame('t');
    let goblins = 0;
    const N = 600;
    for (let i = 0; i < N; i++) {
      const setup = run(s, (d, c) => startFieldBattle(d, c, 'forest'), makeCtx(seeded(1000 + i), 1_700_000_000_000)).out;
      if (setup.waves[0].defId === 'goblin_gold') goblins++;
    }
    expect(goblins).toBeGreaterThan(N * GOLD_GOBLIN_CHANCE * 0.5);
    expect(goblins).toBeLessThan(N * GOLD_GOBLIN_CHANCE * 1.6);
    expect(spawnMonster('goblin_gold', 10).gold).toBeGreaterThanOrEqual(spawnMonster('goblin', 10).gold * 20);
  });
});

describe('golden mine, hotkeys round', () => {
  const lvState = (lv: number) =>
    produce(createNewGame('t'), (d) => {
      d.player.totalExp = expForLevel(lv);
    });

  it('mine depths unlock by level and cost nothing to enter', () => {
    const s = lvState(1);
    expect(mineDepthStatus(s, 1).ok).toBe(true);
    expect(mineDepthStatus(s, 2).ok).toBe(false);
    expect(() => run(s, (d, c) => startMineBattle(d, c, 2))).toThrow();
    const { s: s1, out } = run(s, (d, c) => startMineBattle(d, c, 1));
    expect(s1.player.gold).toBe(s.player.gold);
    expect(out.kind).toBe('mine');
    expect(out.waves.length).toBe(getMineDepth(1).waves);
    for (const m of out.waves) expect([...MINE.pool, 'goblin_gold']).toContain(m.defId);
    expect(out.modifiers.goldMult).toBe(1);
  });

  it('the deepest level ends with an elite Golden Dragon', () => {
    const s = lvState(45);
    const { out } = run(s, (d, c) => startMineBattle(d, c, 4));
    const last = out.waves[out.waves.length - 1];
    expect(out.waves.length).toBe(4);
    expect(last.defId).toBe('gold_dragon');
    expect(last.elite).toBe(true);
    expect(last.boss).toBe(false); // no free boss credit for ranks
  });

  it('a won mine run pays every wave × the depth multiplier, with reduced EXP', () => {
    const s = lvState(30);
    const { s: s1, out: setup } = run(s, (d, c) => startMineBattle(d, c, 3));
    const d = deriveStats(s1);
    const b0 = createBattle(setup, d, d.maxHp, d.maxMp, s1.player.gold);
    const b: BattleState = { ...b0, over: 'victory', defeated: setup.waves };
    const sumGold = setup.waves.reduce((a, m) => a + m.gold, 0);
    const sumExp = setup.waves.reduce((a, m) => a + m.exp, 0);
    const g0 = s1.player.gold;
    const { s: s2, out: res } = run(s1, (dd, c) => finishBattle(dd, c, b));
    expect(res.gold).toBeGreaterThanOrEqual(Math.floor(sumGold * getMineDepth(3).goldMult));
    expect(s2.player.gold - g0).toBe(res.gold);
    expect(res.lines.some((l) => l.includes('채굴 완료'))).toBe(true);
    expect(s2.stats.mineRuns).toBe(1);
    // EXP is halved before level bonuses
    expect(totalRewards(b).exp).toBe(Math.round(sumExp * MINE.expMult));
  });

  it('the deepest open depth is by far the best gold per run (but not absurdly), and deeper always pays more', () => {
    for (const lv of [5, 20, 60, 150, 400, 999]) {
      const s = vet(lvState(lv));
      const forestPerRun = goldIncome(monsterBase(Math.max(1, lv - 2)).gold); // a forest fight's gold, ×100 when paid
      const deepest = deepestMineDepth(lv);
      expect(mineGoldEstimate(s, deepest).gold).toBeGreaterThan(forestPerRun * 8);
      // the depth multiplier climbs gently, so deep runs don't explode (was ~8,000× a forest fight at Lv 999)
      expect(mineGoldEstimate(s, deepest).gold, `Lv${lv}`).toBeLessThan(forestPerRun * 500);
      for (let k = 2; k <= deepest; k++) expect(mineGoldEstimate(s, k).gold, `Lv${lv} B${k}`).toBeGreaterThan(mineGoldEstimate(s, k - 1).gold);
    }
  });

  it('a new depth opens every MINE_STEP levels after B4, forever', () => {
    expect([1, 2, 3, 4].map(mineMinLevel)).toEqual(MINE.depths.map((d) => d.minLevel));
    expect(mineMinLevel(5)).toBe(MINE.depths[3].minLevel + MINE_STEP);
    expect(mineMinLevel(30)).toBe(MINE.depths[3].minLevel + 26 * MINE_STEP);
    expect([1, 9, 10, 24, 25, 39, 40, 49, 50, 59, 60, 999].map(deepestMineDepth)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 99]);
    for (let n = 1; n <= 120; n++) expect(getMineDepth(n).minLevel).toBe(mineMinLevel(n));
    // B5+ are generated: rewards climb, same difficulty shape as B4 (4 waves ending with the Golden Dragon)
    let prev = getMineDepth(4);
    for (let n = 5; n <= 200; n++) {
      const dp = getMineDepth(n);
      expect(dp.depth).toBe(n);
      expect(dp.goldMult).toBeGreaterThan(prev.goldMult);
      expect(dp.goldMult).toBeLessThanOrEqual(2 + 0.1 * (n - 4) + 1e-9);
      expect(dp.waves).toBe(4);
      expect(dp.finale).toBe('gold_dragon');
      expect(dp.goblinChance!).toBeGreaterThanOrEqual(prev.goblinChance ?? MINE.goblinChance);
      expect(dp.goblinChance!).toBeLessThanOrEqual(0.25);
      expect(dp.name.length).toBeGreaterThan(0);
      prev = dp;
    }
    expect(new Set(Array.from({ length: 10 }, (_, i) => getMineDepth(5 + i).name)).size).toBe(10);
    expect(getMineDepth(15).name).toContain('2구역');
  });

  it('each depth follows the player inside its level band and stays put above it', () => {
    const b6 = getMineDepth(6); // Lv 60 ~ 69
    expect(mineMonsterLevel(b6, 60)).toBe(63);
    expect(mineMonsterLevel(b6, 65)).toBe(68);
    expect(mineMonsterLevel(b6, 300)).toBe(72); // capped at the band's top (69) + 3
    // the deepest open depth always matches the player (like B4 before)
    for (const lv of [40, 77, 250, 999]) expect(mineMonsterLevel(getMineDepth(deepestMineDepth(lv)), lv)).toBe(lv + 3);
    expect(mineMonsterLevel(getMineDepth(1), 1)).toBe(1);
  });

  it('generated depths start like any mine run and stay locked until their level', () => {
    const s = lvState(75);
    expect(deepestMineDepth(75)).toBe(7);
    expect(mineDepthStatus(s, 7).ok).toBe(true);
    expect(mineDepthStatus(s, 8).ok).toBe(false);
    expect(mineDepthStatus(s, 8).reason).toContain('Lv 80');
    expect(() => run(s, (d, c) => startMineBattle(d, c, 8))).toThrow();
    const { out } = run(s, (d, c) => startMineBattle(d, c, 7));
    expect(out.title).toContain('B7');
    expect(out.waves.length).toBe(4);
    expect(out.waves[3].defId).toBe('gold_dragon');
    for (const m of out.waves) expect(m.level).toBe(78);
    expect(out.modifiers).toMatchObject({ mineDepth: 7, goldMult: getMineDepth(7).goldMult });
  });

  it('mine monsters all have a signature skill and an ultimate', () => {
    for (const id of [...MINE.pool, 'gold_dragon']) {
      expect(MONSTER_SKILLS[id], id).toBeTruthy();
      expect(MONSTERS.find((m) => m.id === id), id).toBeTruthy();
    }
  });

  it('auto summon goes up to 1,000,000 pulls (and no further)', () => {
    expect(GACHA.autoMaxPulls).toContain(1000);
    expect(GACHA.autoMaxPulls).toContain(10000);
    expect(GACHA.autoMaxPulls).toContain(1_000_000);
    // 10,000+ runs are paid in emeralds only
    const s = produce(createNewGame('t'), (d) => {
      d.player.gold = 1e9;
      d.player.gems = 1e6;
    });
    const { s: s1, out } = run(s, (d, c) => autoGacha(d, c, { stopAt: 'ss', maxPulls: 50000 }), makeCtx(seeded(77), 1_700_000_000_000));
    expect(out.pulled).toBeLessThanOrEqual(50000);
    if (out.stopReason === 'max') expect(out.pulled).toBe(50000);
    expect(out.unit).toBe(autoUnitPrice(50000));
    expect(out.currency).toBe('emerald');
    expect(out.spent).toBe(0);
    expect(out.spentGems).toBe(Math.max(1, Math.ceil((out.pulled * out.unit) / GEM_RATE)));
    expect(s1.player.gems).toBe(1e6 - out.spentGems);
    expect(s1.gacha.history.length).toBeLessThanOrEqual(200);
  });
});
