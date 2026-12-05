import { CATCHUP_MINE, CATCHUP_TOWER } from '../data/economy';
import type { GameState } from './types';

// ─────────────────────────────────────────────────────────────
// Beginner catch-up bonus (초보 성장 보너스): earned gold (battles, tower,
// golden mine, study, quests, attendance, auto-hunt, events) is multiplied
// for players low in BOTH the tower and the golden mine. Selling, refunds,
// chests and bets are not boosted, so nothing can be farmed with it.
// ─────────────────────────────────────────────────────────────

function ladder(table: [number, number][], v: number) {
  let m = table[0][1];
  for (const [at, x] of table) if (v >= at) m = x;
  return m;
}

/** Next step of a ladder above `v`: what to reach and the multiplier it leaves. */
function nextStep(table: [number, number][], v: number) {
  const n = table.find(([at]) => at > v);
  return n ? { at: n[0], mult: n[1] } : null;
}

export const towerCatchUp = (floor: number) => ladder(CATCHUP_TOWER, Math.max(0, floor || 0));
export const mineCatchUp = (depth: number) => ladder(CATCHUP_MINE, Math.max(0, depth || 0));

export interface CatchUpStatus {
  /** The bonus (×1 = none): the smaller of the two below. */
  mult: number;
  towerMult: number;
  mineMult: number;
  floor: number;
  depth: number;
  /** Which progress decides the bonus right now. */
  by: 'tower' | 'mine';
  nextTower: { at: number; mult: number } | null;
  nextMine: { at: number; mult: number } | null;
}

export function catchUpStatus(s: GameState): CatchUpStatus {
  const floor = s.tower?.highestCleared || 0;
  const depth = s.stats?.mineDeepest || 0;
  const towerMult = towerCatchUp(floor);
  const mineMult = mineCatchUp(depth);
  return {
    mult: Math.min(towerMult, mineMult),
    towerMult,
    mineMult,
    floor,
    depth,
    by: towerMult <= mineMult ? 'tower' : 'mine',
    nextTower: nextStep(CATCHUP_TOWER, floor),
    nextMine: nextStep(CATCHUP_MINE, depth),
  };
}

/** Multiplier on earned gold for this player (1 = no bonus). */
export function catchUpGoldMult(s: GameState) {
  return catchUpStatus(s).mult;
}
