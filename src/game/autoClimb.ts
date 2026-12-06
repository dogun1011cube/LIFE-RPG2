/**
 * Tower auto-climb (자동 등반): clears, one after another, every floor the auto player wins in each of
 * AUTO_CLIMB.trials simulated fights, and stops at the first floor that would need real skill (or a seal).
 * Floors climbed this way pay only AUTO_CLIMB.rewardMult (1/10) of the usual rewards. There's no floor
 * limit — it goes as far as it can. The EXP is held while climbing (the level, and so the simulations,
 * stay where they started) and paid all at once when the climb ends, for a single level-up.
 */
import { getMonster } from '../data/monsters';
import { winRate } from './autoBattle';
import type { Ctx } from './core';
import { addItem, GameError, gainExp, gainGold, recordMonsterSeen } from './core';
import { towerSetup } from './encounters';
import { rollDrop } from './loot';
import { deriveStats } from './progression';
import { hashStr } from './rng';
import { clearFloor, floorAccess, floorInfo, holdAutoExp, towerExpCap } from './tower';
import type { GameState } from './types';

export const AUTO_CLIMB = {
  /** Share of the usual rewards (EXP, gold, first-clear items, drop chance). */
  rewardMult: 0.1,
  /** Simulated fights per floor — every one has to be a win. */
  trials: 30,
  /** Floors per store update, so the screen can show progress. */
  chunk: 40,
};

export type AutoStep =
  | { kind: 'battle'; floor: number }
  | { kind: 'pass'; floor: number }
  | { kind: 'stop'; floor: number; reason: string };

/** What the auto-climb does with the next unclimbed floor. */
export function autoClimbNext(s: GameState): AutoStep {
  const f = s.tower.highestCleared + 1;
  const acc = floorAccess(s, f);
  if (!acc.ok) return { kind: 'stop', floor: f, reason: `${f}F ${acc.reason}` };
  return floorInfo(f).waves.length ? { kind: 'battle', floor: f } : { kind: 'pass', floor: f };
}

/** Simulated win rate on floor `f` with the current character, gear and pets (full HP, no potions). */
export function autoFloorWinRate(s: GameState, f: number, full = false) {
  const setup = towerSetup(s, f);
  return winRate(s, setup, AUTO_CLIMB.trials, hashStr('climb' + f), !full);
}

export interface AutoFloorResult {
  floor: number;
  exp: number;
  gold: number;
  items: string[];
  lines: string[];
}

/** Clears floor `f` for the auto-climb at 1/10 rewards (battle floors must be sure wins — checked by the caller). */
export function autoClearFloor(s: GameState, ctx: Ctx, f: number): AutoFloorResult {
  if (f !== s.tower.highestCleared + 1) throw new GameError('자동 등반은 다음 층부터 차례로 올라갑니다.');
  const acc = floorAccess(s, f);
  if (!acc.ok) throw new GameError(acc.reason);
  const mult = AUTO_CLIMB.rewardMult;
  const res: AutoFloorResult = { floor: f, exp: 0, gold: 0, items: [], lines: [] };
  const info = floorInfo(f);
  // the floor's EXP cap (a quarter of a level), at the auto-climb's 1/10
  const budget = towerExpCap(s) * mult;
  let expGiven = 0;
  if (info.waves.length) {
    // only the monsters' rewards matter here (the fight was simulated already)
    const setup = towerSetup(s, f, { shape: false });
    const d = deriveStats(s);
    let exp = 0;
    let gold = 0;
    for (const m of setup.waves) {
      recordMonsterSeen(s, m.defId, m.level, ctx.now);
      const rec = (s.monsters[m.defId] ||= { seen: 1, defeated: 0 });
      rec.defeated += 1;
      s.stats.monstersDefeated += 1;
      const def = getMonster(m.defId);
      if (def.boss && !s.stats.bossesDefeated.includes(m.defId)) s.stats.bossesDefeated.push(m.defId);
      exp += m.exp;
      gold += m.gold;
      // drops: the usual roll, but only a tenth of the time
      if (ctx.rng() < mult) {
        const drop = rollDrop(ctx.rng, m.level, d.luk, def.boss ? 8 : m.elite ? 4 : 0);
        if (drop) {
          addItem(s, drop.id, 1, ctx, false);
          res.items.push(drop.id);
        }
      }
    }
    expGiven = holdAutoExp(s, Math.min(exp * mult, budget));
    res.exp += expGiven;
    res.gold += gainGold(s, gold * mult, true, false, true);
  }
  const before = { exp: s.tower.autoExp, gold: s.player.gold };
  res.lines = clearFloor(s, ctx, f, { mult, items: res.items, holdExp: true }, budget - expGiven);
  res.exp += s.tower.autoExp - before.exp;
  res.gold += s.player.gold - before.gold;
  return res;
}

/** Pays the EXP the auto-climb held, all at once (one level-up for the whole climb). */
export function payAutoClimbExp(s: GameState) {
  const n = s.tower.autoExp || 0;
  s.tower.autoExp = 0;
  return n > 0 ? gainExp(s, n, 'battle') : 0;
}

export interface AutoClimbChunk {
  /** Floors cleared in this call. */
  floors: number;
  exp: number;
  gold: number;
  /** Item ids gained (drops and first-clear items), one entry per piece. */
  items: string[];
  /** Why the climb stopped (absent: the chunk limit was reached and it can go on). */
  stop?: { floor: number; reason: string; rate?: number };
}

/**
 * Climbs up to `maxFloors` floors (one screen update's worth — the screen keeps calling until it stops,
 * then pays the held EXP with payAutoClimbExp): sure-win battle floors (every simulated fight won) and the
 * treasure / event / merchant floors between them, all at 1/10 rewards. Stops at a sealed floor or
 * at the first battle the auto player could lose.
 */
export function autoClimb(s: GameState, ctx: Ctx, maxFloors: number = AUTO_CLIMB.chunk): AutoClimbChunk {
  const out: AutoClimbChunk = { floors: 0, exp: 0, gold: 0, items: [] };
  for (let i = 0; i < maxFloors; i++) {
    const step = autoClimbNext(s);
    if (step.kind === 'stop') {
      out.stop = { floor: step.floor, reason: step.reason };
      break;
    }
    if (step.kind === 'battle') {
      const v = autoFloorWinRate(s, step.floor);
      if (v.rate < 1) {
        const rate = autoFloorWinRate(s, step.floor, true).rate;
        out.stop = { floor: step.floor, rate, reason: `${step.floor}F 예상 승률 ${Math.floor(rate * 100)}% — 여기부터는 직접 조작해서 깨 보세요!` };
        break;
      }
    }
    const r = autoClearFloor(s, ctx, step.floor);
    out.floors++;
    out.exp += r.exp;
    out.gold += r.gold;
    out.items.push(...r.items);
  }
  return out;
}
