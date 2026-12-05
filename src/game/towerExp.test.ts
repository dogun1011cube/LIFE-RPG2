import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import type { Ctx } from './core';
import { makeCtx } from './core';
import { seeded } from './rng';
import { createNewGame } from './state';
import { deriveStats, expForLevel, levelFromExp } from './progression';
import type { BattleState } from './battle';
import { createBattle } from './battle';
import { finishBattle, towerSetup } from './encounters';
import { firstClearExp, floorInfo, TOWER_EXP_CAP, towerExpCap } from './tower';
import { AUTO_CLIMB, autoClearFloor, autoClimb, payAutoClimbExp } from './autoClimb';
import { adminMaxOut } from './admin';
import { normalizeState } from './state';
import type { GameState } from './types';
import { MONSTERS } from '../data/monsters';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, makeCtx(seeded(3), 1_700_000_000_000));
  });
  return { s: next, out };
}

const at = (level: number, cleared: number) =>
  produce(createNewGame('t'), (d) => {
    d.player.totalExp = expForLevel(level);
    d.tower.highestCleared = cleared;
    d.tower.currentFloor = cleared + 1;
  });

function winFloor(s0: GameState, f: number) {
  const setup = towerSetup(s0, f);
  const d = deriveStats(s0);
  const b: BattleState = { ...createBattle(setup, d, d.maxHp, d.maxMp, s0.player.gold), over: 'victory', defeated: setup.waves };
  return run(s0, (dd, c) => finishBattle(dd, c, b));
}

describe('tower EXP per floor', () => {
  it('one floor (monsters + first clear) gives at most a quarter of a level, even far above your level', () => {
    const s0 = at(300, 999);
    expect(towerExpCap(s0)).toBe(Math.floor((expForLevel(301) - expForLevel(300)) * TOWER_EXP_CAP));
    // without the cap this floor alone was worth several levels
    expect(floorInfo(1000).firstClear.exp).toBeGreaterThan(expForLevel(301) - expForLevel(300));
    const { s } = winFloor(s0, 1000);
    const gained = s.player.totalExp - s0.player.totalExp;
    expect(gained).toBeGreaterThan(0);
    expect(gained).toBeLessThanOrEqual(towerExpCap(s0));
    expect(levelFromExp(s.player.totalExp)).toBe(300);
    expect(s.tower.highestCleared).toBe(1000);
    // the floor preview shows the capped first-clear EXP
    expect(firstClearExp(s0, 1000)).toBe(towerExpCap(s0));
  });

  it('repeat clears are capped the same way', () => {
    const s0 = at(300, 2000);
    const { s } = winFloor(s0, 1500);
    expect(s.player.totalExp - s0.player.totalExp).toBeLessThanOrEqual(towerExpCap(s0));
  });

  it('auto-climb gives a tenth of the cap, held until the climb ends', () => {
    // every boss down, so no seal is in the way
    const s0 = produce(at(300, 999), (d) => void d.stats.bossesDefeated.push(...MONSTERS.filter((m) => m.boss).map((m) => m.id)));
    const { s, out } = run(s0, (d, c) => autoClearFloor(d, c, 1000));
    expect(s.player.totalExp).toBe(s0.player.totalExp); // not paid yet
    expect(s.tower.autoExp).toBe(out.exp);
    expect(out.exp).toBeGreaterThan(0);
    expect(out.exp).toBeLessThanOrEqual(Math.ceil(towerExpCap(s0) * AUTO_CLIMB.rewardMult));
    const paid = run(s, (d) => payAutoClimbExp(d));
    expect(paid.out).toBe(out.exp);
    expect(paid.s.player.totalExp).toBe(s0.player.totalExp + out.exp);
    expect(paid.s.tower.autoExp).toBe(0);
  });

  it('auto-climb has no 1,000-floor limit, keeps the level while climbing, then pays everything at once', () => {
    const s0 = produce(createNewGame('a'), (d) => void adminMaxOut(d as GameState, makeCtx(seeded(1), 1_700_000_000_000)));
    const lv0 = levelFromExp(s0.player.totalExp);
    const { s, out } = run(s0, (d, c) => autoClimb(d, c, 1100));
    expect(out.floors).toBe(1100);
    expect(s.tower.highestCleared).toBe(s0.tower.highestCleared + 1100);
    expect(s.player.totalExp).toBe(s0.player.totalExp);
    expect(s.tower.autoExp).toBe(out.exp);
    // each floor was capped at the starting level's cap (×1/10)
    expect(out.exp).toBeLessThanOrEqual(1100 * Math.ceil(towerExpCap(s0) * AUTO_CLIMB.rewardMult));
    const paid = run(s, (d) => payAutoClimbExp(d));
    expect(paid.s.player.totalExp).toBe(s0.player.totalExp + out.exp);
    expect(levelFromExp(paid.s.player.totalExp)).toBeGreaterThan(lv0);
  });

  it('old saves start with nothing held', () => {
    const raw = JSON.parse(JSON.stringify(createNewGame('o')));
    delete raw.tower.autoExp;
    expect(normalizeState(raw).tower.autoExp).toBe(0);
  });

  it('low floors still pay their first-clear EXP in full', () => {
    const s0 = at(25, 0);
    expect(firstClearExp(s0, 1)).toBe(floorInfo(1).firstClear.exp);
  });
});
