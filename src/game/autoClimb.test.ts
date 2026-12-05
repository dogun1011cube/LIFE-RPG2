import { describe, expect, it } from 'vitest';
import { GOLD_INCOME_MULT } from '../data/economy';
import { produce } from 'immer';
import { createNewGame } from './state';
import { makeCtx } from './core';
import type { Ctx } from './core';
import { expForLevel } from './progression';
import { seeded } from './rng';
import type { GameState } from './types';
import { AUTO_CLIMB, autoClearFloor, autoClimbNext, autoFloorWinRate } from './autoClimb';
import { clearFloor, floorInfo } from './tower';
import { startMineBattle, towerSetup } from './encounters';
import { spawnMonster } from './battle';
import { MINE, getMineDepth, mineMonsterLevel } from '../data/world';
import { catchUpGoldMult } from './catchup';
import { probeFight } from './autoBattle';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, ctx = makeCtx(seeded(42), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

function playerAt(level: number) {
  const s = createNewGame('t');
  s.player.totalExp = expForLevel(level);
  return s;
}

describe('tower auto-climb', () => {
  it('climbs only sure-win floors, then stops where real control is needed', () => {
    let s = playerAt(25);
    let climbed = 0;
    let stop: { floor: number; reason?: string; rate?: number } | null = null;
    for (let i = 0; i < 60 && !stop; i++) {
      const step = autoClimbNext(s);
      if (step.kind === 'stop') {
        stop = { floor: step.floor, reason: step.reason };
        break;
      }
      if (step.kind === 'battle') {
        const v = autoFloorWinRate(s, step.floor);
        if (v.rate < 1) {
          stop = { floor: step.floor, rate: autoFloorWinRate(s, step.floor, true).rate };
          break;
        }
        expect(v.played).toBe(AUTO_CLIMB.trials);
      }
      ({ s } = run(s, (d, c) => autoClearFloor(d, c, step.floor)));
      climbed++;
    }
    expect(climbed).toBeGreaterThan(3);
    expect(stop).not.toBeNull();
    expect(s.tower.highestCleared).toBe(stop!.floor - 1);
    if (stop!.rate !== undefined) expect(stop!.rate).toBeLessThan(1);
    // auto floors don't count for today's quests
    expect(s.day.floorsCleared).toBe(0);
  });

  it('pays a tenth of the usual rewards', () => {
    const s = playerAt(25);
    const f1 = floorInfo(1);
    const setup = towerSetup(s, 1);
    const monsterGold = setup.waves.reduce((a, m) => a + m.gold, 0);
    const { s: s1, out } = run(s, (d, c) => autoClearFloor(d, c, 1));
    expect(s1.tower.highestCleared).toBe(1);
    // (a new player also gets the beginner catch-up bonus on earned gold)
    const cu = catchUpGoldMult(s);
    expect(out.gold).toBeLessThanOrEqual(Math.ceil((f1.firstClear.gold + monsterGold * 1.5) * AUTO_CLIMB.rewardMult * cu * GOLD_INCOME_MULT) + 2);
    expect(out.gold).toBeGreaterThan(0);
    // the first-clear part alone is exactly a tenth
    const { s: s2 } = run(s, (d, c) => clearFloor(d, c, 1, { mult: 0.1 }));
    expect(s2.player.gold - s.player.gold).toBe(Math.floor(f1.firstClear.gold * 0.1 * cu * GOLD_INCOME_MULT)); // gold income ×100
    expect(s2.player.totalExp - s.player.totalExp).toBe(Math.floor(f1.firstClear.exp * 0.1));
  });

  it('opens treasure floors at a tenth (the chest is a 10% roll)', () => {
    let s = playerAt(25);
    s = produce(s, (d) => void (d.tower.highestCleared = 2));
    let chests = 0;
    for (let i = 0; i < 200; i++) {
      const { s: s1 } = run(s, (d, c) => autoClearFloor(d, c, 3), makeCtx(seeded(100 + i), 1_700_000_000_000));
      if (s1.inventory.length > s.inventory.length) chests++;
    }
    expect(chests).toBeGreaterThan(5);
    expect(chests).toBeLessThan(50);
  });

  it('stops at sealed floors and only climbs the next floor', () => {
    let s = playerAt(25);
    s = produce(s, (d) => void (d.tower.highestCleared = 20));
    const step = autoClimbNext(s);
    expect(step.kind).toBe('stop');
    if (step.kind === 'stop') expect(step.reason).toContain('봉인');
    expect(() => run(playerAt(25), (d, c) => autoClearFloor(d, c, 5))).toThrow();
  });
});

describe('golden mine back-and-forth', () => {
  it('mine monsters soak several turns of the character\'s real damage', () => {
    const s = playerAt(40);
    const { out } = run(s, (d, c) => startMineBattle(d, c, 1));
    const dp = getMineDepth(1);
    const lv = mineMonsterLevel(dp, 40);
    expect(out.modifiers.mpRegen).toBe(MINE.mpRegen);
    for (const m of out.waves) {
      const normal = spawnMonster(m.defId, lv, { elite: m.elite && m.name.startsWith('정예') });
      expect(m.maxHp).toBeGreaterThanOrEqual(normal.maxHp);
      const pr = probeFight(s, normal, { turns: out.waves.length * MINE.turnsToKill, mpRegen: MINE.mpRegen });
      // about turnsToKill turns, unless the monsters already hurt this character a lot
      expect(m.maxHp / pr.dealtPerTurn).toBeLessThanOrEqual(MINE.turnsToKill + 0.5);
      expect(m.maxHp / pr.dealtPerTurn).toBeGreaterThan(2);
    }
  });
});
