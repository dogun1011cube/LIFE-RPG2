import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { CATCHUP_CURVE, GOLD_INCOME_MULT } from '../data/economy';
import { deepestMineDepth } from '../data/world';
import { floorInfo } from './tower';
import { CATCHUP_END, CATCHUP_END_DEPTH, catchUpAt, catchUpGoldMult, catchUpStatus, mineCatchUp, towerCatchUp } from './catchup';
import type { Ctx } from './core';
import { gainGold, makeCtx } from './core';
import { seeded } from './rng';
import { createNewGame, normalizeState } from './state';
import { expForLevel } from './progression';
import { attendanceStatus, claimAttendance } from './attendance';
import { previewStudyReward, recordStudy } from './study';
import { claimIdle, idleStatus, startIdle } from './idle';
import { sellItem, sellPrice } from './inventory';
import { buyItem } from './shop';
import type { BattleState } from './battle';
import { createBattle } from './battle';
import { deriveStats } from './progression';
import { finishBattle, mineGoldEstimate, startMineBattle } from './encounters';
import type { GameState } from './types';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, ctx = makeCtx(seeded(42), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d as GameState, ctx);
  });
  return { s: next, out, ctx };
}

const at = (floor: number, depth: number, s = createNewGame('cu')) =>
  produce(s, (d) => {
    d.tower.highestCleared = floor;
    d.stats.mineDeepest = depth;
  });

describe('beginner catch-up bonus (tower + golden mine, up to floor 1000 / B100)', () => {
  it('starts at ×500 and eases off smoothly until tower floor 1000 / mine B100', () => {
    expect(CATCHUP_END).toBe(1000);
    expect(CATCHUP_END_DEPTH).toBe(100);
    expect(towerCatchUp(0)).toBe(500);
    expect(towerCatchUp(10)).toBe(250);
    expect(towerCatchUp(25)).toBe(115);
    expect(towerCatchUp(100)).toBe(11);
    // past 300 it still pays, tailing off slowly to nothing at 1000
    expect(towerCatchUp(300)).toBe(3.5);
    expect(towerCatchUp(500)).toBe(2.1);
    expect(towerCatchUp(900)).toBe(1.12);
    expect(towerCatchUp(990)).toBeGreaterThan(1);
    expect(towerCatchUp(1000)).toBe(1);
    expect(towerCatchUp(5000)).toBe(1);
    // between the points it slides (no cliffs), and it only ever goes down
    expect(towerCatchUp(5)).toBeLessThan(500);
    expect(towerCatchUp(5)).toBeGreaterThan(250);
    for (let p = 1; p <= 1020; p++) expect(catchUpAt(p)).toBeLessThanOrEqual(catchUpAt(p - 1));
    for (let i = 1; i < CATCHUP_CURVE.length; i++) expect(CATCHUP_CURVE[i][1]).toBeLessThan(CATCHUP_CURVE[i - 1][1]);
    // a mine depth counts as the level it opens at: B1 0, B2 10, B3 25, B10 100, B30 300, B100 1000
    expect(mineCatchUp(0)).toBe(500);
    expect(mineCatchUp(1)).toBe(500);
    expect(mineCatchUp(2)).toBe(250);
    expect(mineCatchUp(3)).toBe(115);
    expect(mineCatchUp(10)).toBe(11);
    expect(mineCatchUp(30)).toBe(3.5);
    expect(mineCatchUp(99)).toBeGreaterThan(1);
    expect(mineCatchUp(100)).toBe(1);
    expect(mineCatchUp(500)).toBe(1);
  });

  it('digging deeper never leaves you earning much less (the bonus shrinks about as fast as mine gold grows)', () => {
    let worst = 0;
    for (let L = 1; L <= 1050; L++) {
      const s = produce(createNewGame('d'), (d) => {
        d.player.totalExp = expForLevel(L);
        d.stats.mineDeepest = 999; // measure base gold; the bonus is applied per depth below
        d.tower.highestCleared = 999;
      });
      const D = deepestMineDepth(L);
      const pay = (dep: number) => mineGoldEstimate(s, dep).gold * mineCatchUp(dep);
      for (let dep = 1; dep < D; dep++) worst = Math.max(worst, pay(dep) / pay(D));
    }
    // at most a little less for a few levels right after a new depth opens
    expect(worst).toBeLessThan(1.25);
  });

  it('climbing the tower from floor 100 to 1000 never leaves a plain floor paying less', () => {
    const pay = (f: number) => floorInfo(f).firstClear.gold * towerCatchUp(f);
    let best = 0;
    for (let f = 100; f <= 1000; f++) {
      if (floorInfo(f).type !== 'battle') continue;
      // a hundred floors up (same kind of floor) always pays clearly more…
      if (f >= 200) expect(pay(f)).toBeGreaterThan(pay(f - 100) * 1.05);
      // …and on the way only the HUD rounding (×11 → ×10, ×2.2 → ×2.1) can dip a floor a little
      expect(pay(f)).toBeGreaterThan(best * 0.92);
      best = Math.max(best, pay(f));
    }
  });

  it('the smaller of the two decides, so a veteran in either gets nothing', () => {
    expect(catchUpGoldMult(createNewGame('new'))).toBe(500);
    expect(catchUpGoldMult(at(30, 0))).toBe(towerCatchUp(30)); // tower decides
    expect(catchUpGoldMult(at(0, 3))).toBe(115); // mine decides
    expect(catchUpGoldMult(at(300, 0))).toBe(3.5); // floor 300 still has a bonus now
    expect(catchUpGoldMult(at(0, 30))).toBe(3.5);
    expect(catchUpGoldMult(at(1000, 0))).toBe(1);
    expect(catchUpGoldMult(at(0, 100))).toBe(1);
    const st = catchUpStatus(at(12, 1));
    expect(st).toMatchObject({ mult: towerCatchUp(12), towerMult: towerCatchUp(12), mineMult: 500, by: 'tower', floor: 12, depth: 1 });
    expect(st.nextTower).toEqual({ at: 20, mult: towerCatchUp(20) });
    expect(st.nextMine).toEqual({ at: 2, mult: 250 });
    expect(catchUpStatus(at(299, 29)).nextTower).toEqual({ at: 300, mult: 3.5 });
    expect(catchUpStatus(at(299, 29)).nextMine).toEqual({ at: 30, mult: 3.5 });
    expect(catchUpStatus(at(995, 99)).nextTower).toEqual({ at: 1000, mult: 1 });
    expect(catchUpStatus(at(995, 99)).nextMine).toEqual({ at: 100, mult: 1 });
    expect(catchUpStatus(at(1000, 100)).nextTower).toBeNull();
    expect(catchUpStatus(at(1000, 100)).nextMine).toBeNull();
  });

  it('boosts earned gold, and every preview still equals what is paid', () => {
    const t0 = 9_000_000;
    const fresh = produce(createNewGame('a', t0), (d) => void (d.player.totalExp = expForLevel(20)));
    const vet = at(0, 100, fresh);
    // study
    const m = catchUpGoldMult(fresh);
    expect(m).toBe(500);
    const pf = previewStudyReward(fresh, 3600);
    const pv = previewStudyReward(vet, 3600);
    expect(Math.abs(pf.gold / pv.gold - m)).toBeLessThan(0.5);
    const rs = run(fresh, (d, c) => recordStudy(d, c, '수학', 3600));
    expect(rs.s.player.gold - fresh.player.gold).toBe(pf.gold);
    // attendance
    const af = attendanceStatus(fresh).gold;
    expect(af).toBe(attendanceStatus(vet).gold * m);
    expect(run(fresh, (d, c) => claimAttendance(d, c)).out.gold).toBe(af);
    // auto-hunt
    const { s: hunting } = run(fresh, (d, c) => startIdle(d, c), makeCtx(seeded(1), t0));
    const later = t0 + 2 * 3600 * 1000;
    const prev = idleStatus(hunting, later);
    const claim = run(hunting, (d, c) => claimIdle(d, c), makeCtx(seeded(2), later));
    expect(claim.out.gold).toBe(prev.gold);
    // plain gainGold only boosts when asked (earned gold)
    expect(run(fresh, (d) => gainGold(d, 10, false, false, true)).out).toBe(10 * 500 * GOLD_INCOME_MULT);
    expect(run(fresh, (d) => gainGold(d, 10)).out).toBe(10 * GOLD_INCOME_MULT);
  });

  it('selling is not boosted (nothing to farm by buying and selling)', () => {
    const s0 = produce(createNewGame('b'), (d) => void (d.player.gold = 1e9));
    const { s } = run(s0, (d, c) => buyItem(d, c, 'w_iron'));
    const e = s.inventory.find((x) => x.itemId === 'w_iron')!;
    const sold = run(s, (d, c) => sellItem(d, c, e.uid));
    expect(sold.out).toBe(sellPrice(e));
  });

  it('clearing a mine depth records it, pays the bonus, and the bonus shrinks as you go deeper', () => {
    const s = produce(createNewGame('m'), (d) => void (d.player.totalExp = expForLevel(30)));
    expect(s.stats.mineDeepest).toBe(0);
    const { s: s1, out: setup } = run(s, (d, c) => startMineBattle(d, c, 3));
    const d = deriveStats(s1);
    const b0 = createBattle(setup, d, d.maxHp, d.maxMp, s1.player.gold);
    const b: BattleState = { ...b0, over: 'victory', defeated: setup.waves };
    const { s: s2, out: res } = run(s1, (dd, c) => finishBattle(dd, c, b));
    expect(s2.stats.mineDeepest).toBe(3);
    expect(catchUpGoldMult(s2)).toBe(115);
    // the same run for a veteran pays 1/500 (the bonus was ×500 when it was paid)
    const vet = at(0, 100, s1);
    const { out: vres } = run(vet, (dd, c) => finishBattle(dd, c, b));
    expect(res.gold).toBeGreaterThanOrEqual(vres.gold * 500 - 500);
    expect(res.gold).toBeLessThanOrEqual(vres.gold * 500 + 500);
    // a shallower run later never lowers the record
    const { out: setup1 } = run(s2, (dd, c) => startMineBattle(dd, c, 1));
    const b1: BattleState = { ...createBattle(setup1, d, d.maxHp, d.maxMp, s2.player.gold), over: 'victory', defeated: setup1.waves };
    expect(run(s2, (dd, c) => finishBattle(dd, c, b1)).s.stats.mineDeepest).toBe(3);
  });

  it('old saves: no record + mine runs → the deepest depth open at their level; no runs → 0', () => {
    const base = produce(createNewGame('o'), (d) => void (d.player.totalExp = expForLevel(120)));
    const ran = JSON.parse(JSON.stringify(base));
    delete ran.stats.mineDeepest;
    ran.stats.mineRuns = 7;
    expect(normalizeState(ran).stats.mineDeepest).toBe(deepestMineDepth(120));
    expect(catchUpGoldMult(normalizeState(ran))).toBe(mineCatchUp(deepestMineDepth(120)));
    expect(catchUpGoldMult(normalizeState(ran))).toBeLessThan(10);
    const never = JSON.parse(JSON.stringify(base));
    delete never.stats.mineDeepest;
    expect(normalizeState(never).stats.mineDeepest).toBe(0);
    // a recorded value is kept as it is
    const kept = JSON.parse(JSON.stringify(at(0, 2, base)));
    kept.stats.mineRuns = 9;
    expect(normalizeState(kept).stats.mineDeepest).toBe(2);
  });
});
