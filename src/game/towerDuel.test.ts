import { describe, expect, it } from 'vitest';
import { createNewGame } from './state';
import { expForLevel } from './progression';
import { seeded } from './rng';
import type { BattleSetup, MonsterInstance } from './battle';
import { towerSetup } from './encounters';
import { BERSERK_STEP, monsterAtk, playerDef, resolveTurn, spawnMonster } from './battle';
import { autoAction, battleFor, simulateBattle } from './autoBattle';
import { floorInfo, TOWER_DUEL } from './tower';

function playerAt(level: number) {
  const s = createNewGame('t');
  s.player.totalExp = expForLevel(level);
  return s;
}

/** First plain battle floor at or above `f` (the hand-made special floors keep their own rules). */
function battleFloor(f: number) {
  while (floorInfo(f).type !== 'battle' || floorInfo(f).special) f++;
  return f;
}

describe('tower duels (티키타카)', () => {
  it('a floor far below you is no longer a one-shot, yet stays a sure win that hits back', () => {
    const s = playerAt(120);
    const f = battleFloor(20);
    const setup = towerSetup(s, f);
    let turns = 0;
    let minHp = 1;
    const n = 12;
    for (let i = 0; i < n; i++) {
      let b = battleFor(s, structuredClone(setup));
      const rng = seeded(100 + i * 17);
      for (let t = 0; t < 250 && !b.over; t++) {
        b = resolveTurn(b, autoAction(b), rng).state;
        minHp = Math.min(minHp, b.player.hp / b.player.maxHp);
      }
      expect(b.over).toBe('victory');
      turns += b.turn;
    }
    // a real exchange: several turns, and the monster gets some hits in
    expect(turns / n).toBeGreaterThanOrEqual(4);
    expect(minHp).toBeLessThan(0.97);
    // …but never anything like a one-shot
    expect(minHp).toBeGreaterThan(0.25);
  });

  it('a plain monster hit stays under the cap (no one-shot walls)', () => {
    for (const lv of [30, 90]) {
      const s = playerAt(lv);
      for (const f of [battleFloor(Math.round(lv * 0.5)), battleFloor(lv), battleFloor(lv * 2)]) {
        for (const m of towerSetup(s, f).waves) {
          const p = battleFor(s, { ...towerSetup(s, f), waves: [m] }).player;
          const atk = m.atk;
          const def = playerDef(p) * (m.magic ? 0.6 : 1);
          const raw = (atk * atk) / (atk + def);
          const hit = (raw * (1 - Math.min(60, Math.max(0, p.dmgReduce ?? 0)) / 100)) / p.maxHp;
          expect(hit).toBeLessThanOrEqual(TOWER_DUEL.maxHitShare + 0.02);
        }
      }
    }
  });

  it('fights near your limit last about a duel — no instant kills, no endless slogs', () => {
    const s = playerAt(60);
    for (const f of [battleFloor(50), battleFloor(60), battleFloor(70)]) {
      const setup = towerSetup(s, f);
      let turns = 0;
      const n = 8;
      for (let i = 0; i < n; i++) turns += simulateBattle(s, setup, seeded(7 + i * 31)).turns / setup.waves.length;
      expect(turns / n).toBeGreaterThanOrEqual(TOWER_DUEL.minFall);
      expect(turns / n).toBeLessThanOrEqual(TOWER_DUEL.turns.battle * 2.5);
    }
  });

  it('the berserk clock (광폭화) counts down, then raises the monster ATK every turn', () => {
    const s = playerAt(40);
    const m: MonsterInstance = { ...spawnMonster('golem', 40), berserkAt: 3 };
    m.maxHp = m.hp = 1e12;
    const setup: BattleSetup = { kind: 'tower', locationId: 'tower', title: '', floor: 40, waves: [m], canEscape: true, bg: 'tower', firstClear: false, modifiers: {} };
    let b = battleFor(s, setup);
    const rng = seeded(3);
    const counters: string[] = [];
    for (let t = 0; t < 5 && !b.over; t++) {
      const r = resolveTurn(b, { type: 'defend' }, rng);
      for (const e of r.events) if (e.k === 'counter' && (e.kind === 'fury' || e.kind === 'furyOn')) counters.push(`${e.kind}:${e.value}`);
      b = r.state;
    }
    expect(counters.slice(0, 4)).toEqual(['fury:2', 'fury:1', 'furyOn:1', 'furyOn:2']);
    expect(monsterAtk(b.monster)).toBeCloseTo(m.atk * (1 + BERSERK_STEP * (b.monster.berserk ?? 0)), 5);
    // a monster without the clock (old saves, the mine, the fields) never goes berserk
    const plain = spawnMonster('golem', 40);
    expect(monsterAtk(plain)).toBe(plain.atk);
  });
});
