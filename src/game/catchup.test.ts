import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { CATCHUP_MINE, CATCHUP_TOWER, GOLD_INCOME_MULT } from '../data/economy';
import { deepestMineDepth } from '../data/world';
import { catchUpGoldMult, catchUpStatus, mineCatchUp, towerCatchUp } from './catchup';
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
import { finishBattle, startMineBattle } from './encounters';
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

describe('beginner catch-up bonus (tower + golden mine)', () => {
  it('starts at ×5 and steps down with the tower floor and the deepest mine depth', () => {
    expect(towerCatchUp(0)).toBe(5);
    expect(towerCatchUp(9)).toBe(5);
    expect(towerCatchUp(10)).toBe(4);
    expect(towerCatchUp(25)).toBe(3);
    expect(towerCatchUp(40)).toBe(2);
    expect(towerCatchUp(60)).toBe(1.5);
    expect(towerCatchUp(80)).toBe(1);
    expect(towerCatchUp(5000)).toBe(1);
    expect(mineCatchUp(0)).toBe(5);
    expect(mineCatchUp(1)).toBe(5);
    expect(mineCatchUp(2)).toBe(4);
    expect(mineCatchUp(4)).toBe(2);
    expect(mineCatchUp(20)).toBe(1);
    // both ladders only go down
    for (const t of [CATCHUP_TOWER, CATCHUP_MINE]) for (let i = 1; i < t.length; i++) expect(t[i][1]).toBeLessThan(t[i - 1][1]);
  });

  it('the smaller of the two decides, so a veteran in either gets nothing', () => {
    expect(catchUpGoldMult(createNewGame('new'))).toBe(5);
    expect(catchUpGoldMult(at(30, 0))).toBe(3); // tower decides
    expect(catchUpGoldMult(at(0, 3))).toBe(3); // mine decides
    expect(catchUpGoldMult(at(100, 0))).toBe(1);
    expect(catchUpGoldMult(at(0, 50))).toBe(1);
    const st = catchUpStatus(at(12, 1));
    expect(st).toMatchObject({ mult: 4, towerMult: 4, mineMult: 5, by: 'tower', floor: 12, depth: 1 });
    expect(st.nextTower).toEqual({ at: 25, mult: 3 });
    expect(st.nextMine).toEqual({ at: 2, mult: 4 });
    expect(catchUpStatus(at(100, 30)).nextTower).toBeNull();
  });

  it('boosts earned gold, and every preview still equals what is paid', () => {
    const t0 = 9_000_000;
    const fresh = produce(createNewGame('a', t0), (d) => void (d.player.totalExp = expForLevel(20)));
    const vet = at(0, 99, fresh);
    // study
    const pf = previewStudyReward(fresh, 3600);
    const pv = previewStudyReward(vet, 3600);
    expect(pf.gold).toBeGreaterThanOrEqual(pv.gold * 5 - 100);
    const rs = run(fresh, (d, c) => recordStudy(d, c, '수학', 3600));
    expect(rs.s.player.gold - fresh.player.gold).toBe(pf.gold);
    // attendance
    const af = attendanceStatus(fresh).gold;
    expect(af).toBe(attendanceStatus(vet).gold * 5);
    expect(run(fresh, (d, c) => claimAttendance(d, c)).out.gold).toBe(af);
    // auto-hunt
    const { s: hunting } = run(fresh, (d, c) => startIdle(d, c), makeCtx(seeded(1), t0));
    const later = t0 + 2 * 3600 * 1000;
    const prev = idleStatus(hunting, later);
    const claim = run(hunting, (d, c) => claimIdle(d, c), makeCtx(seeded(2), later));
    expect(claim.out.gold).toBe(prev.gold);
    // plain gainGold only boosts when asked (earned gold)
    expect(run(fresh, (d) => gainGold(d, 10, false, false, true)).out).toBe(10 * 5 * GOLD_INCOME_MULT);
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
    expect(catchUpGoldMult(s2)).toBe(3);
    // the same run for a veteran pays a fifth (the bonus was ×5 when it was paid)
    const vet = at(0, 99, s1);
    const { out: vres } = run(vet, (dd, c) => finishBattle(dd, c, b));
    expect(res.gold).toBeGreaterThanOrEqual(vres.gold * 5 - 5);
    expect(res.gold).toBeLessThanOrEqual(vres.gold * 5 + 5);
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
    expect(catchUpGoldMult(normalizeState(ran))).toBe(1.5);
    const never = JSON.parse(JSON.stringify(base));
    delete never.stats.mineDeepest;
    expect(normalizeState(never).stats.mineDeepest).toBe(0);
    // a recorded value is kept as it is
    const kept = JSON.parse(JSON.stringify(at(0, 2, base)));
    kept.stats.mineRuns = 9;
    expect(normalizeState(kept).stats.mineDeepest).toBe(2);
  });
});
