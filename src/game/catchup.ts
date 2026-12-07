import { CATCHUP_CURVE } from '../data/economy';
import { MINE_MAX_DEPTH, mineMinLevel } from '../data/world';
import type { GameState } from './types';

/** Progress where the bonus is gone (tower floor 1000 / the mine depth that opens at Lv 1000). */
export const CATCHUP_END = CATCHUP_CURVE[CATCHUP_CURVE.length - 1][0];

/** Round like the HUD shows it: whole numbers from ×10 up, one decimal from ×2, two below (so the
 *  last few percent still show and count right up to the end). */
const tidy = (m: number) => Math.max(1, m >= 10 ? Math.round(m) : m >= 2 ? Math.round(m * 10) / 10 : Math.round(m * 100) / 100);

/** The multiplier at a progress value (log-linear between the curve's points). */
export function catchUpAt(progress: number): number {
  const p = Math.max(0, progress || 0);
  const c = CATCHUP_CURVE;
  if (p <= c[0][0]) return tidy(c[0][1]);
  for (let i = 1; i < c.length; i++) {
    const [p1, m1] = c[i];
    if (p <= p1) {
      const [p0, m0] = c[i - 1];
      return tidy(m0 * Math.pow(m1 / m0, (p - p0) / (p1 - p0)));
    }
  }
  return 1;
}

/** A mine depth as progress: the level it opens at (B1, open from the start, counts as 0). */
export const mineProgress = (depth: number) => (depth <= 1 ? 0 : mineMinLevel(Math.floor(depth)));

/** First mine depth with no bonus left (B100). */
export const CATCHUP_END_DEPTH = (() => {
  for (let d = 1; d <= MINE_MAX_DEPTH; d++) if (mineProgress(d) >= CATCHUP_END) return d;
  return MINE_MAX_DEPTH;
})();

export const towerCatchUp = (floor: number) => catchUpAt(floor);
export const mineCatchUp = (depth: number) => catchUpAt(mineProgress(Math.max(0, depth || 0)));

export interface CatchUpStatus {
  mult: number;
  towerMult: number;
  mineMult: number;
  floor: number;
  depth: number;
  by: 'tower' | 'mine';
  nextTower: { at: number; mult: number } | null;
  nextMine: { at: number; mult: number } | null;
}

export function catchUpStatus(s: GameState): CatchUpStatus {
  const floor = Math.max(0, s.tower?.highestCleared || 0);
  const depth = Math.max(0, s.stats?.mineDeepest || 0);
  const towerMult = towerCatchUp(floor);
  const mineMult = mineCatchUp(depth);
  const nextFloor = (Math.floor(floor / 10) + 1) * 10;
  return {
    mult: Math.min(towerMult, mineMult),
    towerMult,
    mineMult,
    floor,
    depth,
    by: towerMult <= mineMult ? 'tower' : 'mine',
    nextTower: floor < CATCHUP_END ? { at: nextFloor, mult: towerCatchUp(nextFloor) } : null,
    nextMine: depth < CATCHUP_END_DEPTH ? { at: Math.max(2, depth + 1), mult: mineCatchUp(Math.max(2, depth + 1)) } : null,
  };
}

export function catchUpGoldMult(s: GameState) {
  return catchUpStatus(s).mult;
}
