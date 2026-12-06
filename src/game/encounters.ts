import { getMonster, MONSTERS } from '../data/monsters';
import { getLocation, getMineDepth, MINE, mineMonsterLevel } from '../data/world';
import { rankAtLeast } from '../data/ranks';
import type { BattleSetup, BattleState, MonsterInstance } from './battle';
import { monsterBase, playerDef, spawnMonster, totalRewards } from './battle';
import type { Ctx } from './core';
import { addItem, GameError, gainExp, gainGold, recordMonsterSeen, sfx, toast } from './core';
import { rollDrop, rollItemOfRarity } from './loot';
import { deriveStats, unlockStage } from './progression';
import { pick, randInt } from './rng';
import type { FightProbe } from './autoBattle';
import { battleFor, probeFight } from './autoBattle';
import { clearFloor, floorAccess, floorInfo, isCleared, TOWER_DUEL, towerExpCap, towerNextStep } from './tower';
import type { GameState } from './types';
import { goldIncome } from '../data/economy';
import { catchUpGoldMult } from './catchup';

function ensureHp(s: GameState) {
  if (s.player.hp <= 0) s.player.hp = 1;
}

export function locationUnlocked(s: GameState, id: string): boolean {
  const loc = getLocation(id);
  if (!loc.unlock) return true;
  if (loc.unlock.rank && !rankAtLeast(unlockStage(s), loc.unlock.rank)) return false;
  if (loc.unlock.floor && s.tower.highestCleared < loc.unlock.floor) return false;
  return true;
}

/** The battle of tower floor `f` (no side effects; startTowerBattle and the auto-climb build on it). */
export function towerSetup(s: GameState, f: number, opts: { seals?: number; shape?: boolean } = {}): BattleSetup {
  const info = floorInfo(f);
  if (!info.waves.length) throw new GameError('이 층에는 전투가 없습니다.');
  const weaken = f === 13 ? Math.min(3, opts.seals || 0) * 0.12 : 0;
  const waves = info.waves.map((id, i) => {
    // floor 4: the first two spirits are one level lower than the Reaper
    const lv = info.level + (info.type === 'boss' && f >= 20 ? 1 : 0) - (f === 4 && i < info.waves.length - 1 ? 1 : 0);
    return spawnMonster(id, lv, { elite: info.elite, weaken });
  });
  // duels sized to the character (the hand-made special floors 4 · 7 · 13 keep their own rules)
  if (!info.special && opts.shape !== false) shapeTowerDuel(s, waves, TOWER_DUEL.turns[info.type === 'boss' ? 'boss' : info.type === 'elite' ? 'elite' : 'battle']);
  return {
    kind: 'tower',
    locationId: 'tower',
    title: `${info.name} — ${info.zone}`,
    floor: f,
    waves,
    canEscape: info.canEscape,
    bg: info.bg,
    firstClear: !isCleared(s, f),
    modifiers: { curse4: f === 4, doom13: f === 13, seals: opts.seals },
  };
}

export function startTowerBattle(s: GameState, ctx: Ctx, f: number, opts: { seals?: number } = {}): BattleSetup {
  const acc = floorAccess(s, f);
  if (!acc.ok) throw new GameError(acc.reason);
  const setup = towerSetup(s, f, opts);
  ensureHp(s);
  setup.waves.forEach((m) => recordMonsterSeen(s, m.defId, m.level, ctx.now));
  sfx(ctx, 'door');
  return setup;
}

/** Chance that a hunting-ground battle is a Treasure Goblin (×25 gold). */
export const GOLD_GOBLIN_CHANCE = 0.06;

export function startFieldBattle(s: GameState, ctx: Ctx, locationId: string): BattleSetup {
  const loc = getLocation(locationId);
  if (!locationUnlocked(s, locationId)) throw new GameError(loc.unlock?.text || '잠겨 있습니다.');
  const d = deriveStats(s);
  let waves: MonsterInstance[];
  let canEscape = true;
  if (loc.kind === 'training') {
    waves = [spawnMonster('dummy', d.level)];
  } else if (loc.kind === 'arena') {
    const pool = MONSTERS.filter((m) => !m.boss && m.family !== 'dummy' && !m.elite && m.id !== 'goblin_gold' && !MINE.pool.includes(m.id));
    const lv = d.level + 1;
    waves = [spawnMonster(pick(ctx.rng, pool).id, lv, { elite: true })];
  } else {
    const [lo, hi] = loc.levelRange!;
    const lv = Math.max(lo, Math.min(hi, d.level - 2 + randInt(ctx.rng, -1, 1)));
    let pool = loc.pool!;
    if (locationId === 'forest' && lv < 5) pool = pool.filter((id) => id !== 'slime_red');
    let id = pick(ctx.rng, pool);
    if (locationId === 'forest' && ctx.rng() < 0.03) id = 'slime_king';
    else if (ctx.rng() < GOLD_GOBLIN_CHANCE) id = 'goblin_gold';
    waves = [spawnMonster(id, lv)];
    if (getMonster(id).elite) canEscape = true;
  }
  ensureHp(s);
  if (loc.kind !== 'training') waves.forEach((m) => recordMonsterSeen(s, m.defId, m.level, ctx.now));
  return {
    kind: loc.kind === 'training' ? 'training' : loc.kind === 'arena' ? 'arena' : 'field',
    locationId,
    title: loc.name,
    waves,
    canEscape,
    bg: loc.bg,
    modifiers: {},
  };
}

// ── Golden Mine ──────────────────────────────────────────────
export function mineDepthStatus(s: GameState, depth: number): { ok: boolean; reason: string } {
  const dp = getMineDepth(depth);
  const level = deriveStats(s).level;
  if (level < dp.minLevel) return { ok: false, reason: `Lv ${dp.minLevel} 이상에서 열려요. (현재 Lv ${level})` };
  return { ok: true, reason: '' };
}

/** Rough gold for clearing a depth (no Treasure Goblin, before equipment bonuses). */
export function mineGoldEstimate(s: GameState, depth: number) {
  const dp = getMineDepth(depth);
  const lv = mineMonsterLevel(dp, deriveStats(s).level);
  const avg = MINE.pool.reduce((a, id) => a + (getMonster(id).gold ?? 1), 0) / MINE.pool.length;
  let gold = 0;
  for (let i = 0; i < dp.waves; i++) {
    if (dp.finale && i === dp.waves - 1) gold += spawnMonster(dp.finale, lv, { elite: true }).gold;
    else gold += monsterBase(lv).gold * avg;
  }
  return { level: lv, gold: Math.floor(goldIncome(Math.round(gold * dp.goldMult)) * catchUpGoldMult(s)) };
}

/**
 * Golden mine monsters soak hits so attacks go back and forth instead of one-shots: their HP is set so
 * the character you bring needs about MINE.turnsToKill turns of its real damage per monster
 * (MINE.finaleTurns for the finale). Fights are only stretched as far as the character can take the
 * monsters' hits (MINE.hpBudget of HP over the whole run), and never below the monster's normal HP.
 */
export function toughenForMine(s: GameState, waves: MonsterInstance[]): MonsterInstance[] {
  // hard hitters first, so the HP sizing below measures what the character can really take
  hardenForMine(s, waves);
  const probes = new Map<string, FightProbe>();
  // measure over a whole run's worth of turns, so MP running low later on is part of the estimate
  const runTurns = Math.round(waves.length * MINE.turnsToKill);
  for (const m of waves) {
    const key = m.defId + (m.elite ? '*' : '');
    if (!probes.has(key)) probes.set(key, probeFight(s, m, { turns: runTurns, mpRegen: MINE.mpRegen }));
    const pr = probes.get(key)!;
    const want = m.elite ? MINE.finaleTurns : MINE.turnsToKill;
    const canTake = pr.lossPerTurn > 0 ? MINE.hpBudget / (pr.lossPerTurn * waves.length) : want;
    const hp = Math.round(Math.max(m.maxHp, pr.dealtPerTurn * Math.min(want, canTake)));
    m.maxHp = hp;
    m.hp = hp;
  }
  return waves;
}

/** Turns until the player falls, from a probe (capped: a player who out-heals the hits lasts maxSurvive). */
function turnsToFall(pr: FightProbe) {
  return pr.lossPerTurn > 0 ? Math.min(TOWER_DUEL.maxSurvive, 1 / pr.lossPerTurn) : TOWER_DUEL.maxSurvive;
}

/** Both sides' rates against `m`, averaged over TOWER_DUEL.probeSeeds probe fights. */
function probeAvg(s: GameState, m: MonsterInstance, turns: number = TOWER_DUEL.probeTurns): FightProbe {
  const n = TOWER_DUEL.probeSeeds;
  let dealt = 0;
  let loss = 0;
  for (let i = 0; i < n; i++) {
    const pr = probeFight(s, m, { turns, seed: 7 + i * 101, hpCurve: true });
    dealt += pr.dealtPerTurn;
    loss += pr.lossPerTurn;
  }
  return { dealtPerTurn: dealt / n, lossPerTurn: loss / n };
}

/**
 * Tower duels (티키타카, see TOWER_DUEL). For each monster: a probe fight measures how long it would last
 * (its HP ÷ your real damage per turn) and how long you would, and so the floor's margin. Then the
 * monster gets the HP of a `duelTurns` duel and the ATK that lets you last margin × the duel (hits
 * capped, then a berserk clock). A close floor keeps its margin exactly (a floor you'd lose still lets
 * you fight for a few turns); a floor you'd win easily stays a sure win, but trades blows for the whole
 * duel instead of dying to one hit.
 */
export function shapeTowerDuel(s: GameState, waves: MonsterInstance[], duelTurns: number): MonsterInstance[] {
  const done = new Map<string, Pick<MonsterInstance, 'maxHp' | 'atk' | 'berserkAt'>>();
  const { easyEdge, sureEdge, maxEdge } = TOWER_DUEL;
  for (const m of waves) {
    const key = `${m.defId}${m.elite ? '*' : ''}${m.level}`;
    let r = done.get(key);
    if (!r) {
      r = { maxHp: m.maxHp, atk: m.atk, berserkAt: undefined };
      // one quick look first: a floor so far below you that its margin hits the cap needs no averaging
      const first = probeFight(s, m, { turns: TOWER_DUEL.probeTurns, hpCurve: true });
      const capped = first.dealtPerTurn > 0 && turnsToFall(first) / (m.maxHp / first.dealtPerTurn) >= maxEdge * 2;
      const raw = capped ? first : probeAvg(s, m);
      if (raw.dealtPerTurn > 0) {
        const edge = turnsToFall(raw) / (m.maxHp / raw.dealtPerTurn);
        const e = edge < easyEdge ? edge : Math.min(maxEdge, Math.max(sureEdge, edge));
        let k = duelTurns;
        let f = e * k;
        if (f < TOWER_DUEL.minFall) {
          f = TOWER_DUEL.minFall;
          k = f / Math.max(TOWER_DUEL.minEdge, e);
        }
        const { atk, short } = atkToLast(s, m, f, edge < easyEdge ? TOWER_DUEL.maxHitShare : TOWER_DUEL.easyHitShare);
        // hits capped and your healing still outlasts them: the berserk clock does the rest
        const berserkAt = short ? berserkToLast(s, { ...m, atk }, f) : Math.round(Math.max(f, k) * TOWER_DUEL.lateBerserk) + 2;
        const pr = probeAvg(s, { ...m, atk, berserkAt });
        r = { maxHp: Math.max(1, Math.round(pr.dealtPerTurn * k)), atk, berserkAt };
      }
      done.set(key, r);
    }
    m.maxHp = r.maxHp;
    m.hp = r.maxHp;
    m.atk = r.atk;
    m.berserkAt = r.berserkAt;
  }
  return waves;
}

/**
 * Monster ATK at which the character lasts about `turns` turns against `m` (bisection over the size of
 * a plain hit, at most `max` of max HP). `short`: even the biggest allowed hit is out-healed.
 */
function atkToLast(s: GameState, m: MonsterInstance, turns: number, max: number) {
  if (turnsToFall(probeAvg(s, { ...m, atk: hitShareAtk(s, m, max) })) > turns) return { atk: hitShareAtk(s, m, max), short: true };
  let lo = Math.log(0.005);
  let hi = Math.log(max);
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    if (turnsToFall(probeAvg(s, { ...m, atk: hitShareAtk(s, m, Math.exp(mid)) })) > turns) lo = mid;
    else hi = mid;
  }
  return { atk: hitShareAtk(s, m, Math.exp((lo + hi) / 2)), short: false };
}

/** The monster action on which it goes berserk so the character falls after about `turns` turns. */
function berserkToLast(s: GameState, m: MonsterInstance, turns: number) {
  const probeTurns = Math.ceil(turns) + 10;
  let at = Math.max(2, Math.round(turns) - 2);
  for (let i = 0; i < 3; i++) {
    const pr = probeAvg(s, { ...m, berserkAt: at }, probeTurns);
    const fall = pr.lossPerTurn > 0 ? 1 / pr.lossPerTurn : probeTurns * 2;
    const next = Math.max(2, Math.round(at - (fall - turns)));
    if (next === at) break;
    at = next;
  }
  return at;
}

/** Monster ATK at which a plain attack takes `share` of the character's max HP after DEF and damage reduction. */
function hitShareAtk(s: GameState, m: MonsterInstance, share: number) {
  const p = battleFor(s, { kind: 'mine', locationId: 'mine', title: '', waves: [m], canEscape: true, bg: 'mine', modifiers: {} }).player;
  const reduce = Math.min(60, Math.max(0, p.dmgReduce ?? 0)) / 100;
  const want = (p.maxHp * share) / (1 - reduce);
  const def = playerDef(p) * (m.magic ? 0.6 : 1);
  // calcDamage: atk² / (atk + def) = want
  return Math.round((want + Math.sqrt(want * want + 4 * want * def)) / 2);
}

/**
 * Golden mine monsters hit hard: ATK is set so a plain attack takes about MINE.hitShare of the
 * character's max HP after its DEF and damage reduction (pets and evolution included) — about three
 * hits and you're down. Guarding, dodging, shields, Doombots and healing still matter. Runs before the
 * HP sizing, so a character that can't keep up with these hits gets shorter fights. Never weaker than normal.
 */
export function hardenForMine(s: GameState, waves: MonsterInstance[]) {
  for (const m of waves) m.atk = Math.max(m.atk, hitShareAtk(s, m, MINE.hitShare));
  return waves;
}

/** Multi-wave gold run in the Golden Mine. HP/MP carry over between waves. */
export function startMineBattle(s: GameState, ctx: Ctx, depth: number): BattleSetup {
  const dp = getMineDepth(depth);
  const st = mineDepthStatus(s, dp.depth);
  if (!st.ok) throw new GameError(st.reason);
  ensureHp(s);
  const lv = mineMonsterLevel(dp, deriveStats(s).level);
  const goblin = dp.goblinChance ?? MINE.goblinChance;
  const waves: MonsterInstance[] = [];
  for (let i = 0; i < dp.waves; i++) {
    if (dp.finale && i === dp.waves - 1) {
      waves.push(spawnMonster(dp.finale, lv, { elite: true }));
      continue;
    }
    const id = ctx.rng() < goblin ? 'goblin_gold' : pick(ctx.rng, MINE.pool);
    waves.push(spawnMonster(id, lv));
  }
  toughenForMine(s, waves);
  waves.forEach((m) => recordMonsterSeen(s, m.defId, m.level, ctx.now));
  sfx(ctx, 'door');
  return {
    kind: 'mine',
    locationId: 'mine',
    title: `황금 광산 B${dp.depth} — ${dp.name}`,
    waves,
    canEscape: true,
    bg: 'mine',
    modifiers: { mineDepth: dp.depth, goldMult: dp.goldMult, expMult: MINE.expMult, mpRegen: MINE.mpRegen },
  };
}

export interface BattleResult {
  outcome: 'victory' | 'defeat' | 'escape';
  exp: number;
  gold: number;
  items: string[];
  lines: string[];
  floor?: number;
  firstClear: boolean;
  newBosses: string[];
}

export function finishBattle(s: GameState, ctx: Ctx, b: BattleState): BattleResult {
  const outcome = b.over ?? 'escape';
  const res: BattleResult = { outcome, exp: 0, gold: 0, items: [], lines: [], floor: b.setup.floor, firstClear: false, newBosses: [] };
  const kind = b.setup.kind;
  if (kind === 'training') {
    res.lines.push(`훈련 결과: 총 피해 ${b.stats.dmgDealt.toLocaleString()} · 최대 ${b.stats.maxHit.toLocaleString()} · 치명타 ${b.stats.crits}회`);
    return res;
  }
  const d = deriveStats(s);
  s.player.mp = Math.max(0, Math.min(d.maxMp, b.player.mp));
  s.stats.criticalHits += b.stats.crits;
  s.stats.highestDamage = Math.max(s.stats.highestDamage, b.stats.maxHit);

  if (outcome === 'victory') {
    s.player.hp = Math.max(1, Math.min(d.maxHp, b.player.hp));
    const r = totalRewards(b);
    // a tower floor gives at most a quarter of a level (its monsters and first-clear reward together)
    const towerBudget = kind === 'tower' ? towerExpCap(s) : Infinity;
    res.exp = gainExp(s, Math.min(r.exp, towerBudget), 'battle');
    res.gold = gainGold(s, r.gold, true, false, true);
    if (kind === 'mine') {
      const dp = getMineDepth(b.setup.modifiers.mineDepth ?? 1);
      res.lines.push(`⛏ ${dp.name} 채굴 완료! 골드 ×${dp.goldMult}${b.defeated.some((m) => m.defId === 'goblin_gold') ? ' · 황금 고블린 발견!' : ''}`);
      s.stats.mineRuns = (s.stats.mineRuns ?? 0) + 1;
      s.stats.mineDeepest = Math.max(s.stats.mineDeepest || 0, dp.depth);
    }
    if (b.stolenGold > 0) res.lines.push(`도둑맞은 ${b.stolenGold.toLocaleString()} G를 되찾았다!`);
    for (const m of b.defeated) {
      const def = getMonster(m.defId);
      const rec = (s.monsters[m.defId] ||= { seen: 1, defeated: 0 });
      rec.defeated += 1;
      s.stats.monstersDefeated += 1;
      s.day.monstersDefeated += 1;
      if (def.boss && !s.stats.bossesDefeated.includes(m.defId)) {
        s.stats.bossesDefeated.push(m.defId);
        res.newBosses.push(def.name);
      }
      const boost = def.boss ? 8 : m.elite ? 4 : kind === 'arena' ? 3 : 0;
      let drop = rollDrop(ctx.rng, m.level, d.luk, boost);
      if (!drop && def.boss) drop = rollItemOfRarity(ctx.rng, m.level >= 30 ? 'epic' : 'rare', { maxLevel: m.level + 12 });
      if (drop) {
        addItem(s, drop.id, 1, ctx, false);
        res.items.push(drop.id);
      }
    }
    s.stats.battlesWon += 1;
    s.day.battlesWon += 1;
    if (kind === 'tower' && b.setup.floor) {
      res.firstClear = b.setup.floor === s.tower.highestCleared + 1;
      res.lines.push(...clearFloor(s, ctx, b.setup.floor, undefined, towerBudget - res.exp));
    }
    sfx(ctx, 'victory');
  } else if (outcome === 'defeat') {
    s.player.hp = Math.max(1, Math.round(d.maxHp * 0.25));
    s.stats.battlesLost += 1;
    if (b.stolenGold > 0) {
      const lost = Math.min(s.player.gold, b.stolenGold);
      s.player.gold -= lost;
      res.lines.push(`고블린이 ${lost.toLocaleString()} G를 가지고 도망쳤다…`);
    }
    res.lines.push('마을로 돌아와 정신을 차렸다. (HP 25%로 회복)');
    sfx(ctx, 'defeat');
  } else {
    s.player.hp = Math.max(1, Math.min(d.maxHp, b.player.hp));
    s.stats.escapes += 1;
    if (b.stolenGold > 0) {
      const lost = Math.min(s.player.gold, b.stolenGold);
      s.player.gold -= lost;
      res.lines.push(`도둑맞은 ${lost.toLocaleString()} G는 되찾지 못했다.`);
    }
  }
  return res;
}

/** Treasure floors: open the chest & clear. */
export function claimTreasureFloor(s: GameState, ctx: Ctx, f: number) {
  const info = floorInfo(f);
  if (info.type !== 'treasure') throw new GameError('보물 층이 아닙니다.');
  const acc = floorAccess(s, f);
  if (!acc.ok) throw new GameError(acc.reason);
  if (isCleared(s, f)) throw new GameError('이미 열어본 보물상자입니다.');
  sfx(ctx, 'chest');
  return clearFloor(s, ctx, f);
}

/**
 * "Continue climbing" from the battle result: opens an unopened treasure floor on the
 * way (if any) and starts the next battle floor.
 */
export function continueTower(s: GameState, ctx: Ctx, from: number): BattleSetup {
  const step = towerNextStep(s, from);
  if (step.kind !== 'battle') throw new GameError(step.reason ?? `${step.floor}층은 탑 화면에서 진행해 주세요.`);
  if (step.treasure) {
    const lines = claimTreasureFloor(s, ctx, step.treasure);
    toast(ctx, 'tower', `${step.treasure}F 보물상자 개봉`, lines.join(' · '));
  }
  return startTowerBattle(s, ctx, step.floor);
}

/** Event / merchant floors: resolve and clear. */
export function passFloor(s: GameState, ctx: Ctx, f: number) {
  const info = floorInfo(f);
  if (info.type !== 'event' && info.type !== 'merchant') throw new GameError('통과할 수 없는 층입니다.');
  const acc = floorAccess(s, f);
  if (!acc.ok) throw new GameError(acc.reason);
  if (isCleared(s, f)) return [];
  return clearFloor(s, ctx, f);
}
