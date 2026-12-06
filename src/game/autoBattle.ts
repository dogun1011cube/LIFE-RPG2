/**
 * Auto battle: a reasonable "player" policy plus a fast simulator on top of the pure battle engine.
 * Used to size golden-mine monsters to the character you bring, and for the tower's auto-climb
 * (which only clears floors the simulation wins every single time).
 */
import { TRAIT } from '../data/characters';
import type { CSkill } from '../data/characters';
import type { BattleSetup, BattleState, MonsterInstance, PlayerAction } from './battle';
import { activeSkills, createBattle, resolveTurn, skillState } from './battle';
import { charBattleOpts } from './evolution';
import { deployedPets } from './pets';
import { deriveStats } from './progression';
import type { Rng } from './rng';
import { seeded } from './rng';
import type { GameState } from './types';

/** How much a skill is worth right now, in "plain attack" units (power × hits plus its extras). */
function skillValue(b: BattleState, x: CSkill): number {
  const p = b.player;
  const m = b.monster;
  const stat = Math.max(1, x.power !== undefined && p.atkType === 'phys' ? p.atk : Math.max(p.atk, p.matk));
  const dots = (m.burn ? m.burn.dmg * m.burn.turns : 0) + (m.poison ? m.poison.dmg * m.poison.turns : 0);
  let v = (x.power || 0) * (x.hits || 1);
  if (x.reactor) v *= 1 + (p.reactor ?? 0) / 100;
  if (x.burn) v += x.burn.coef * x.burn.turns;
  if (x.poison) v += x.poison.coef * x.poison.turns;
  if (x.burst) v += (dots / stat) * x.burst;
  if (x.defDown) v += 0.4;
  if (x.mark) v += (x.mark.pct / 100) * 3;
  if (x.terror) v += 0.5;
  if (x.drain) v += 0.5;
  if (x.lifesteal) v += 0.3;
  if (x.stun) v += m.boss ? 0.8 : 1.5;
  if (x.buff?.atkPct) v += (x.buff.atkPct / 100) * 3;
  if (x.bots) v += 0.6 * Math.max(0, Math.min(x.bots, TRAIT.botsMax - (p.bots ?? 0)));
  if (x.botBlast) v += x.botBlast * (p.bots ?? 0);
  if (x.council) v += x.council * TRAIT.variantShot * (p.variants ?? 0);
  if (x.stones) v += 0.5 * x.stones;
  const cut = x.snap ? ((p.stones ?? 0) >= 6 ? TRAIT.snapFull : (p.stones ?? 0) * TRAIT.snapPerStone) : (x.hpCut ?? 0);
  if (cut > 0) v += (cut * m.hp * (m.boss ? 0.35 : 1)) / stat;
  if (x.cdReset) v += Object.values(p.cooldowns).filter((c) => c > 0).length;
  return v;
}

/**
 * The auto player: guard against telegraphed big hits, patch up when low, otherwise use the
 * most valuable ready skill (or a plain attack). Potions are optional and off by default.
 */
export function autoAction(b: BattleState, potions?: { n: number; hp: number }): PlayerAction {
  const p = b.player;
  const m = b.monster;
  const skills = activeSkills(p.charId, p.stage);
  if (m.charging || m.deathCount === 1 || m.doom === 1) return { type: 'defend' };
  if (p.hp < p.maxHp * 0.4) {
    const heal = skills.find((x) => (x.healPct || x.shieldPct || x.rewind) && skillState(b, x).ready);
    if (heal) return { type: 'skill', skillId: heal.id };
    if (potions && potions.n > 0) {
      potions.n--;
      return { type: 'item', itemId: 'p_mid', name: '물약', effect: { type: 'heal', hp: potions.hp } };
    }
  }
  const dots = (m.burn ? m.burn.dmg : 0) + (m.poison ? m.poison.dmg : 0);
  const ready = skills
    .filter((x) => skillState(b, x).ready)
    .filter((x) => !((x.healPct || x.shieldPct || x.rewind) && !x.power))
    .filter((x) => !(x.burst && !x.power && dots <= 0))
    .filter((x) => !(x.snap && !x.power && (p.stones ?? 0) === 0))
    .map((x) => ({ x, v: skillValue(b, x) }))
    .filter((o) => o.v > 1)
    .sort((a, c) => c.v - a.v);
  if (ready.length) return { type: 'skill', skillId: ready[0].x.id };
  return { type: 'attack' };
}

/** A fresh battle with the player's current character, pets and evolution — at full HP / MP. */
export function battleFor(s: GameState, setup: BattleSetup): BattleState {
  const d = deriveStats(s);
  return createBattle(setup, d, d.maxHp, d.maxMp, s.player.gold, s.player.activeCharacter, deployedPets(s), charBattleOpts(s));
}

function cloneSetup(setup: BattleSetup): BattleSetup {
  return { ...setup, modifiers: { ...setup.modifiers }, waves: setup.waves.map((m) => ({ ...m })) };
}

export interface SimResult {
  outcome: 'victory' | 'defeat' | 'escape' | 'timeout';
  turns: number;
  /** Player HP left, 0..1 */
  hpLeft: number;
}

/** Plays one whole battle with the auto player. */
export function simulateBattle(s: GameState, setup: BattleSetup, rng: Rng, maxTurns = 250): SimResult {
  let b = battleFor(s, cloneSetup(setup));
  for (let t = 0; t < maxTurns && !b.over; t++) b = resolveTurn(b, autoAction(b), rng).state;
  return { outcome: b.over ?? 'timeout', turns: b.turn, hpLeft: b.player.hp / b.player.maxHp };
}

/**
 * Win rate of the auto player over `trials` seeded runs. Stops at the first loss when
 * `stopOnLoss` (all that matters for "is this a sure win?").
 */
export function winRate(s: GameState, setup: BattleSetup, trials: number, seed: number, stopOnLoss = false) {
  let wins = 0;
  let played = 0;
  for (let i = 0; i < trials; i++) {
    const r = simulateBattle(s, setup, seeded(seed + i * 7919));
    played++;
    if (r.outcome === 'victory') wins++;
    else if (stopOnLoss) break;
  }
  return { wins, played, rate: wins / Math.max(1, played) };
}

export interface FightProbe {
  /** Sustained damage per turn dealt to the monster (ultimates, DoTs, pets and trait follow-ups
   *  included; share-of-HP erases like hpCut / the snap are left out since they scale with the HP). */
  dealtPerTurn: number;
  /** Net HP the player loses per turn (damage taken minus healing), as a share of max HP. */
  lossPerTurn: number;
}

/**
 * Fights an unkillable copy of `m` for `turns` rounds with the auto player (fresh, full HP / MP) and
 * measures what both sides really manage per turn. If the player falls, the loss counts as all of
 * their HP over the turns they lasted.
 */
export function probeFight(s: GameState, m: MonsterInstance, opts: { turns?: number; mpRegen?: number; seed?: number; hpCurve?: boolean } = {}): FightProbe {
  const BIG = 1e15;
  const turns = opts.turns ?? 14;
  const probe: MonsterInstance = { ...m, hp: BIG, maxHp: BIG };
  const setup: BattleSetup = { kind: 'mine', locationId: 'mine', title: '', waves: [probe], canEscape: true, bg: 'mine', modifiers: { mpRegen: opts.mpRegen } };
  let b = battleFor(s, setup);
  const rng = seeded(opts.seed ?? 7);
  let dealt = 0;
  let played = 0;
  for (let t = 0; t < turns && !b.over; t++) {
    // hpCurve: the monster's HP runs down over the probe like in a real fight, so its HP-threshold moves
    // (a boss's rage, ultimates at ½ and ¼ HP) show up in what it costs you
    if (opts.hpCurve) b = { ...b, monster: { ...b.monster, hp: Math.round(BIG * (1 - (0.9 * t) / turns)) } };
    const before = b.monster.hp;
    const r = resolveTurn(b, autoAction(b), rng);
    const cut = r.events.reduce((a, e) => a + (e.k === 'pAttack' && e.cut ? e.dmg : 0), 0);
    dealt += Math.max(0, before - r.state.monster.hp - cut);
    b = r.state;
    played++;
  }
  const lost = b.over === 'defeat' ? 1 : Math.max(0, 1 - b.player.hp / b.player.maxHp);
  return { dealtPerTurn: dealt / Math.max(1, played), lossPerTurn: lost / Math.max(1, played) };
}
