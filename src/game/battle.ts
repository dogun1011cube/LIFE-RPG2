import { getMonster } from '../data/monsters';
import type { MSkill } from '../data/monsterSkills';
import { monsterSkills } from '../data/monsterSkills';
import type { AtkType, CSkill, CSkillFx, SkillKey } from '../data/characters';
import { affinityMult, affinityOf, ATK_INFO, fullName, getCharacter, HERO_DMG_MULT, INFINITY_STONES, skillMp, TRAIT, TRANSFORM } from '../data/characters';
import { charSkillMult, stageSkills } from '../data/evolution';
import type { BgId } from '../data/world';
import type { PetAction, PetKind, PetRarity } from '../data/pets';
import { CREATOR_REVIVE_PCT, PET_PIERCE, petAction, petAwakenSkill, petHitType, PETS } from '../data/pets';
import { AWAKEN_INTERVAL, awakenLevel } from '../data/gems';
import type { Rng } from './rng';
import { pick } from './rng';
import type { ConsumableEffect, DerivedStats } from './types';
import { goldIncome } from '../data/economy';

// ─────────────────────────────────────────────────────────────
// Monster scaling — tuned against the expected player curve so that a
// player ~2-3 levels above a monster wins comfortably, an equal-level
// player wins with some HP loss, and an under-levelled player loses.
// ─────────────────────────────────────────────────────────────
// Monster stats are tuned against the player's level-proportional ATK
// (10 per level): monsters have a lot of HP and DEF, and hit for roughly
// 1/7 of the HP of a player 3 levels above them.
export const MONSTER_TUNING = { hpBase: 30, hpPerLv: 60, atkBase: 24, atkPerLv: 4.8, defBase: 6, defPerLv: 7.2, growthFrom: 20, growth: 0.006 };

export function monsterBase(level: number) {
  const t = MONSTER_TUNING;
  const g = 1 + Math.max(0, level - t.growthFrom) * t.growth;
  // extra toughness in the early/mid game (Lv 4~60), fading out toward the late game
  const mid = 1 + 0.7 * Math.min(1, Math.max(0, (level - 3) / 7)) * Math.exp(-Math.max(0, level - 10) / 35);
  return {
    hp: (t.hpBase + t.hpPerLv * level) * g * mid,
    atk: (t.atkBase + t.atkPerLv * level) * g,
    def: (t.defBase + t.defPerLv * level) * g,
    exp: 6 + 2.2 * level,
    gold: (12 + 6 * level) * (1 + level / 50),
  };
}

export interface MonsterInstance {
  uid: string;
  defId: string;
  name: string;
  level: number;
  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  magic: boolean;
  boss: boolean;
  elite: boolean;
  skills: string[];
  skillRate: number;
  exp: number;
  gold: number;
  // status
  charging: string | null;
  enraged: boolean;
  defUp: { pct: number; turns: number } | null;
  defDown: { pct: number; turns: number } | null;
  reassembled: boolean;
  deathCount: number | null;
  doom: number | null;
  atkBuff: number; // % from skills (rest of battle)
  ultUses: number;
  /** Damage over time applied by the player's fire / poison skills. */
  burn: { dmg: number; turns: number } | null;
  poison: { dmg: number; turns: number } | null;
  /** Actions the monster still has to skip (stun / time stop). */
  stun?: number;
  /** Void's terror: deals pct% less damage and may freeze in fear. */
  terror?: { pct: number; turns: number } | null;
  /** JARVIS analysis: takes pct% more damage from every hit. */
  mark?: { pct: number; turns: number } | null;
  /** Doctor Doom's power absorption: ATK −pct%. */
  drain?: { pct: number; turns: number } | null;
  /** Tower duels: on its berserkAt-th action the monster goes berserk (광폭화)… */
  berserkAt?: number;
  /** …counting its own actions (stunned ones too)… */
  acted?: number;
  /** …and its ATK grows by BERSERK_STEP per action from then on (stacks). */
  berserk?: number;
}

/** A berserk monster's ATK grows by this share per action (×1.5, ×2, ×2.5 …). */
export const BERSERK_STEP = 0.5;

let mCounter = 0;

export function spawnMonster(defId: string, level: number, opts: { elite?: boolean; weaken?: number } = {}): MonsterInstance {
  const d = getMonster(defId);
  const b = monsterBase(level);
  const elite = !!opts.elite || !!d.elite;
  const em = opts.elite ? { hp: 1.5, atk: 1.12, def: 1.1, r: 1.8 } : { hp: 1, atk: 1, def: 1, r: 1 };
  const weaken = 1 - (opts.weaken || 0);
  const isDummy = d.family === 'dummy';
  const maxHp = isDummy ? 99999 : Math.round(b.hp * d.hp * em.hp * weaken);
  return {
    uid: 'm' + ++mCounter,
    defId,
    name: (opts.elite ? '정예 ' : '') + d.name,
    level,
    maxHp,
    hp: maxHp,
    atk: isDummy ? 0 : Math.round(b.atk * d.atk * em.atk * weaken),
    def: Math.round(b.def * d.def * em.def),
    magic: !!d.magic,
    boss: !!d.boss,
    elite,
    skills: d.skills,
    skillRate: d.skillRate ?? 0.3,
    exp: isDummy ? 0 : Math.round(b.exp * (d.exp ?? 1) * em.r),
    gold: isDummy ? 0 : Math.round(b.gold * (d.gold ?? 1) * em.r),
    charging: null,
    enraged: false,
    defUp: null,
    defDown: null,
    reassembled: false,
    deathCount: null,
    doom: null,
    atkBuff: 0,
    ultUses: 0,
    burn: null,
    poison: null,
  };
}

// ─────────────────────────────────────────────────────────────
// Battle state
// ─────────────────────────────────────────────────────────────
export type BattleKind = 'field' | 'tower' | 'arena' | 'training' | 'mine';

export interface BattleSetup {
  kind: BattleKind;
  locationId: string;
  title: string;
  floor?: number;
  waves: MonsterInstance[];
  canEscape: boolean;
  bg: BgId;
  firstClear?: boolean;
  modifiers: { curse4?: boolean; doom13?: boolean; seals?: number; mineDepth?: number; goldMult?: number; expMult?: number; /** % of max MP regained every round (golden mine) */ mpRegen?: number };
}

export interface Buff {
  kind: 'atk' | 'def';
  pct: number;
  turns: number;
  /** Where it came from — the transform buff is refreshed instead of stacked. */
  src?: 'transform';
}

export interface BattlePlayer {
  charId: string;
  atkType: AtkType;
  /** Remaining cooldown (turns) per skill id. */
  cooldowns: Record<string, number>;
  hp: number;
  mp: number;
  maxHp: number;
  maxMp: number;
  atk: number;
  matk: number;
  def: number;
  crit: number;
  critDmg: number;
  dex: number;
  luk: number;
  level: number;
  gold: number;
  defending: boolean;
  buffs: Buff[];
  curse: { pct: number; turns: number } | null;
  poison: { pct: number; turns: number } | null;
  armorBreak: { pct: number; turns: number } | null;
  /** Equipment combat modifiers (optional for battles created before they existed). */
  pierce?: number; // fraction of DEF ignored
  lifesteal?: number; // % of direct damage healed
  dmgPct?: number; // % all damage
  typeDmg?: Partial<Record<AtkType, number>>; // % per attack type
  mpSave?: number; // % skill MP reduction
  dodge?: number; // % extra evasion
  dmgReduce?: number; // % less damage taken
  /**
   * Pets fighting along, lead pet first (each acts after the player's action;
   * awakened pets add their awakening skill every AWAKEN_INTERVAL[level] turns).
   */
  pets?: BattlePet[];
  /** Evolution stage of the character (base characters; decides the R skill). */
  stage?: number;
  /** Skill damage multiplier from evolution. */
  skillMult?: number;
  /** Forms the chaos witch can turn into during this battle ('witch' + unlocked forms). Empty = no transformation. */
  forms?: string[];
  // ── Marvel form traits (kept for the whole battle, active in their form) ──
  /** Iron Man's nano shield (absorbs damage first) and the rounds it lasts. */
  shield?: number;
  shieldTurns?: number;
  /** Iron Man's arc reactor energy (0 … TRAIT.reactorMax). */
  reactor?: number;
  /** Doctor Doom's Doombots. */
  bots?: number;
  /** Thanos's Infinity Stones (0 … 6, gathered in INFINITY_STONES order). */
  stones?: number;
  /** Kang variants of the council. */
  variants?: number;
  /** Void already came back once this battle. */
  revived?: boolean;
  /** The World Creator already re-created the player this battle. */
  genesis?: boolean;
  /** HP at the end of the last rounds, newest last (Kang's timeline rewind). */
  hpLog?: number[];
}

export interface BattlePet {
  kind: PetKind;
  rarity: PetRarity;
  /** Awakening level (0 = not awakened). */
  awaken?: number;
}

export interface BattleState {
  setup: BattleSetup;
  wave: number;
  monster: MonsterInstance;
  defeated: MonsterInstance[];
  player: BattlePlayer;
  turn: number;
  over: null | 'victory' | 'defeat' | 'escape';
  stolenGold: number;
  stats: { dmgDealt: number; crits: number; maxHit: number; itemsUsed: number };
}

export type HitFx = CSkillFx | 'melee';
export type TraitKind = 'shield' | 'reactor' | 'bots' | 'stones' | 'variants' | 'revive' | 'terror' | 'mark' | 'drain' | 'freeze' | 'snap' | 'rewind';
export type Aff = 'weak' | 'resist' | 'immune' | null;

export const BASIC_FX: Record<AtkType, HitFx> = { phys: 'slash', magic: 'orb', fire: 'fire', poison: 'poison', holy: 'holy' };

export type BattleEvent =
  | { k: 'text'; text: string; tone?: 'info' | 'good' | 'bad' | 'warn' }
  | { k: 'pAttack'; dmg: number; crit: boolean; miss: boolean; fx: HitFx; mHp: number; hitIndex: number; aff?: Aff; type?: AtkType; /** share-of-HP erase (hpCut / snap) */ cut?: boolean }
  | { k: 'mDot'; kind: 'burn' | 'poison'; dmg: number; mHp: number }
  | { k: 'pHeal'; hp: number; mp: number; pHp: number; pMp: number }
  | { k: 'pBuff'; text: string }
  /** A skill is cast (before its hits) — drives the cast / ultimate cut-in animation. */
  | { k: 'pSkill'; id: string; name: string; key: SkillKey; fx: CSkillFx; ult: boolean; hits?: number; line?: string }
  | { k: 'pDefend'; pMp: number }
  | { k: 'pMp'; pMp: number }
  | { k: 'mCharge'; text: string; charge?: boolean }
  /** `absorbed`: damage the nano shield took; `blocked`: a Doombot took the hit; `foresight`: Kang saw it coming. */
  | { k: 'mAttack'; dmg: number; crit: boolean; miss: boolean; fx: 'melee' | 'magic' | 'dark' | 'breath' | 'doom' | 'glitch' | 'death' | 'gold'; pHp: number; guarded: boolean; absorbed?: number; blocked?: boolean; foresight?: boolean }
  | { k: 'mHeal'; hp: number; mHp: number }
  | { k: 'mBuff'; text: string }
  | { k: 'mRevive'; mHp: number; text: string }
  | { k: 'mDefeated'; name: string }
  | { k: 'wave'; index: number; monster: MonsterInstance }
  | { k: 'counter'; kind: 'doom' | 'death' | 'fury' | 'furyOn'; value: number | null }
  | { k: 'escape'; ok: boolean }
  | { k: 'victory' }
  | { k: 'pDot'; dmg: number; pHp: number; text: string }
  /** `slot`: which deployed pet (0 = lead). */
  | { k: 'petAct'; kind: PetKind; dmg: number; mHp: number; hitIndex: number; aff?: Aff; slot?: number; type?: AtkType }
  /** An awakened pet casts its awakening skill (before its hits). */
  | { k: 'petSkill'; kind: PetKind; name: string; slot?: number; level?: number }
  /** The chaos witch turns into another form. */
  | { k: 'pTransform'; form: string; from: string }
  /** The monster is stunned for `turns` actions (or skips one: `skip`). */
  | { k: 'mStun'; turns: number; skip?: boolean }
  /** A Marvel-form trait changed or fired (gauges, looks, big moments). `value`: the new amount. */
  | { k: 'trait'; kind: TraitKind; value?: number; pHp?: number }
  /** Follow-up hits: Doombot lasers, Kang variants' shots, the Doombots' self-destruct. */
  | { k: 'followUp'; kind: 'bot' | 'variant' | 'botBlast'; dmg: number; crit: boolean; mHp: number; hitIndex: number; type: AtkType; aff?: Aff }
  | { k: 'defeat' };

export type PlayerAction =
  | { type: 'attack' }
  | { type: 'skill'; skillId: string }
  | { type: 'item'; itemId: string; name: string; effect: ConsumableEffect }
  | { type: 'defend' }
  | { type: 'escape' }
  | { type: 'transform'; form: string };

export interface CharBattleOpts {
  stage?: number;
  forms?: string[];
}

export function createBattle(setup: BattleSetup, d: DerivedStats, hp: number, mp: number, gold: number, charId = 'swordsman', pet: BattlePet | BattlePet[] | null = null, charOpts: CharBattleOpts = {}): BattleState {
  const pets = (Array.isArray(pet) ? pet : pet ? [pet] : []).map((x) => ({ kind: x.kind, rarity: x.rarity, awaken: awakenLevel(x) }));
  const ch = getCharacter(charId);
  const stage = charOpts.stage ?? 0;
  const first = setup.waves[0];
  if (setup.modifiers.doom13) first.doom = 13;
  return {
    setup,
    wave: 0,
    monster: first,
    defeated: [],
    player: {
      charId: ch.id,
      atkType: ch.type,
      cooldowns: {},
      hp: Math.max(1, Math.min(d.maxHp, hp)),
      mp: Math.max(0, Math.min(d.maxMp, mp)),
      maxHp: d.maxHp,
      maxMp: d.maxMp,
      atk: d.atk,
      matk: d.matk,
      def: d.def,
      crit: d.crit,
      critDmg: d.critDmg,
      dex: d.dex,
      luk: d.luk,
      level: d.level,
      gold,
      defending: false,
      buffs: [],
      curse: null,
      poison: null,
      armorBreak: null,
      pierce: d.pierce ?? 0,
      lifesteal: d.lifesteal ?? 0,
      dmgPct: d.dmgPct ?? 0,
      typeDmg: { ...(d.typeDmg ?? {}) },
      mpSave: d.mpSave ?? 0,
      dodge: d.dodge ?? 0,
      dmgReduce: d.dmgReduce ?? 0,
      pets,
      stage,
      skillMult: charSkillMult(ch, stage),
      forms: charOpts.forms ?? [],
      // starting the battle as Doom / Kang brings the first Doombot / variant, as transforming does
      ...(ch.id === 'doom' ? { bots: 1 } : ch.id === 'time' ? { variants: 1 } : {}),
    },
    turn: 1,
    over: null,
    stolenGold: 0,
    stats: { dmgDealt: 0, crits: 0, maxHit: 0, itemsUsed: 0 },
  };
}

// ── helpers ──────────────────────────────────────────────────
export function calcDamage(atk: number, def: number, rng: Rng, mult = 1, pierce = 0) {
  const effDef = Math.max(0, def * (1 - pierce));
  const base = (atk * atk) / Math.max(1, atk + effDef);
  const variance = 0.9 + rng() * 0.2;
  return Math.max(1, Math.round(base * mult * variance));
}

function buffPct(p: BattlePlayer, kind: 'atk' | 'def') {
  let pct = p.buffs.filter((b) => b.kind === kind).reduce((a, b) => a + b.pct, 0);
  if (kind === 'atk' && p.curse) pct -= p.curse.pct;
  return pct;
}

export function playerAtk(p: BattlePlayer) {
  return p.atk * (1 + buffPct(p, 'atk') / 100);
}
export function playerMatk(p: BattlePlayer) {
  return p.matk * (1 + buffPct(p, 'atk') / 100);
}
export function playerDef(p: BattlePlayer) {
  return p.def * Math.max(0.2, 1 + (buffPct(p, 'def') - (p.armorBreak?.pct ?? 0)) / 100);
}
export function monsterDef(m: MonsterInstance) {
  let pct = 0;
  if (m.defUp) pct += m.defUp.pct;
  if (m.defDown) pct -= m.defDown.pct;
  return m.def * Math.max(0.2, 1 + pct / 100);
}
export function monsterAtk(m: MonsterInstance) {
  return m.atk * (1 + (m.enraged ? 0.25 : 0) + (m.atkBuff || 0) / 100) * (1 - (m.drain?.pct ?? 0) / 100) * (1 + BERSERK_STEP * (m.berserk ?? 0));
}

/** Bonuses from the Infinity Stones Thanos holds (only while in his form). */
export function stoneBonus(p: BattlePlayer) {
  const n = p.charId === 'titan' ? Math.min(6, p.stones ?? 0) : 0;
  return { n, dmg: n >= 1 ? 15 : 0, dodge: n >= 2 ? 15 : 0, pierce: n >= 3 ? 0.15 : 0, lifesteal: n >= 4 ? 8 : 0, crit: n >= 5 ? 15 : 0, regen: n >= 6 ? 4 : 0 };
}

function clone(b: BattleState): BattleState {
  return {
    ...b,
    monster: {
      ...b.monster,
      burn: b.monster.burn ? { ...b.monster.burn } : null,
      poison: b.monster.poison ? { ...b.monster.poison } : null,
      defUp: b.monster.defUp ? { ...b.monster.defUp } : null,
      defDown: b.monster.defDown ? { ...b.monster.defDown } : null,
      terror: b.monster.terror ? { ...b.monster.terror } : null,
      mark: b.monster.mark ? { ...b.monster.mark } : null,
      drain: b.monster.drain ? { ...b.monster.drain } : null,
    },
    defeated: [...b.defeated],
    player: {
      ...b.player,
      cooldowns: { ...b.player.cooldowns },
      buffs: b.player.buffs.map((x) => ({ ...x })),
      curse: b.player.curse ? { ...b.player.curse } : null,
      poison: b.player.poison ? { ...b.player.poison } : null,
      armorBreak: b.player.armorBreak ? { ...b.player.armorBreak } : null,
      hpLog: b.player.hpLog ? [...b.player.hpLog] : undefined,
    },
    stats: { ...b.stats },
    setup: b.setup,
  };
}

function healMult(b: BattleState) {
  return b.setup.modifiers.curse4 ? 0.5 : 1;
}

function isDummy(m: MonsterInstance) {
  return m.defId === 'dummy';
}

// ── player turn ──────────────────────────────────────────────
export function activeSkills(charId: string, stage = 0): CSkill[] {
  return stageSkills(getCharacter(charId), stage);
}

/** Whether the witch can transform into `form` right now. */
export function canTransform(b: BattleState, form: string) {
  const p = b.player;
  return !b.over && (p.forms ?? []).includes(form) && form !== p.charId && (TRANSFORM.cd <= 0 || (p.cooldowns.transform || 0) <= 0);
}

export function skillState(b: BattleState, sk: CSkill) {
  const cd = b.player.cooldowns[sk.id] || 0;
  const mp = skillMp(b.player.maxMp, sk, b.player.mpSave ?? 0);
  return { cd, mp, ready: cd <= 0 && b.player.mp >= mp, lackMp: b.player.mp < mp };
}

function affOf(defId: string, type: AtkType): Aff {
  const a = affinityOf(defId);
  if (a.immune.includes(type)) return 'immune';
  if (a.resist.includes(type)) return 'resist';
  if (a.weak.includes(type)) return 'weak';
  return null;
}

/** Damage bonus of the hero's own hits / DoTs: equipment all-damage % + type %, × HERO_DMG_MULT. */
export function gearDmgMult(p: BattlePlayer, type: AtkType) {
  return Math.max(0.1, 1 + ((p.dmgPct ?? 0) + (p.typeDmg?.[type] ?? 0)) / 100) * HERO_DMG_MULT;
}

/** Stat the attack type scales with (buffs included). */
function typeStat(p: BattlePlayer, type: AtkType) {
  return ATK_INFO[type].stat === 'atk' ? playerAtk(p) : playerMatk(p);
}

interface HitOpts {
  type: AtkType;
  mult: number;
  pierce?: number;
  critBonus?: number;
  guaranteedCrit?: boolean;
  undeadBonus?: number;
  fx: HitFx;
  hitIndex: number;
  canMiss?: boolean;
  /** A follow-up hit (Doombots / Kang variants): sent as a followUp event. */
  follow?: 'bot' | 'variant' | 'botBlast';
}

/** Deals one hit of the given attack type. Returns the damage dealt. */
function dealHit(b: BattleState, ev: BattleEvent[], rng: Rng, o: HitOpts): number {
  const p = b.player;
  const m = b.monster;
  if (o.canMiss && rng() < 0.04) {
    ev.push({ k: 'pAttack', dmg: 0, crit: false, miss: true, fx: o.fx, mHp: m.hp, hitIndex: o.hitIndex, type: o.type });
    return 0;
  }
  const info = ATK_INFO[o.type];
  const sb = stoneBonus(p);
  const pierce = Math.min(0.9, 1 - (1 - info.pierce) * (1 - (o.pierce || 0)) * (1 - (p.pierce ?? 0)) * (1 - sb.pierce));
  let dmg = calcDamage(typeStat(p, o.type), monsterDef(m), rng, o.mult, pierce);
  dmg *= affinityMult(m.defId, o.type) * gearDmgMult(p, o.type) * (1 + sb.dmg / 100) * (1 + (m.mark?.pct ?? 0) / 100);
  if (o.undeadBonus && affinityOf(m.defId).undead) dmg *= o.undeadBonus;
  const crit = !!o.guaranteedCrit || rng() * 100 < p.crit + (o.critBonus || 0) + sb.crit;
  if (crit) {
    dmg *= p.critDmg + (o.type === 'phys' ? 0.5 : 0);
    b.stats.crits++;
  }
  dmg = Math.max(1, Math.round(dmg));
  m.hp = Math.max(0, m.hp - dmg);
  b.stats.dmgDealt += dmg;
  b.stats.maxHit = Math.max(b.stats.maxHit, dmg);
  if (o.follow) ev.push({ k: 'followUp', kind: o.follow, dmg, crit, mHp: m.hp, hitIndex: o.hitIndex, type: o.type, aff: affOf(m.defId, o.type) });
  else ev.push({ k: 'pAttack', dmg, crit, miss: false, fx: o.fx, mHp: m.hp, hitIndex: o.hitIndex, aff: affOf(m.defId, o.type), type: o.type });
  const ls = (p.lifesteal ?? 0) + sb.lifesteal;
  if (ls > 0 && p.hp > 0) healPlayer(b, ev, (dmg * ls) / 100);
  return dmg;
}

function healPlayer(b: BattleState, ev: BattleEvent[], amount: number) {
  const p = b.player;
  const real = Math.max(0, Math.round(amount * healMult(b)));
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + real);
  if (p.hp > before) ev.push({ k: 'pHeal', hp: p.hp - before, mp: 0, pHp: p.hp, pMp: p.mp });
}

/** Applies / stacks a damage-over-time effect on the monster. */
function applyDot(b: BattleState, ev: BattleEvent[], kind: 'burn' | 'poison', coef: number, turns: number, type: AtkType) {
  const m = b.monster;
  if (m.hp <= 0) return;
  const mult = affinityMult(m.defId, type);
  const d = Math.max(1, Math.round(coef * typeStat(b.player, type) * mult * gearDmgMult(b.player, type)));
  const cur = m[kind];
  if (kind === 'burn') {
    m.burn = { dmg: Math.max(cur?.dmg ?? 0, d), turns: Math.max(cur?.turns ?? 0, turns) };
    ev.push({ k: 'text', text: `${m.name}이(가) 불타오른다! (매 턴 ${m.burn.dmg} 피해, ${m.burn.turns}턴)`, tone: 'good' });
  } else {
    // poison stacks (up to 3× a single application)
    const dmg = cur ? Math.min(cur.dmg + d * 0.6, d * 3) : d;
    m.poison = { dmg: Math.round(dmg), turns: Math.max(cur?.turns ?? 0, turns) };
    ev.push({ k: 'text', text: `${m.name}에게 독이 퍼진다! (매 턴 ${m.poison.dmg} 피해, ${m.poison.turns}턴${cur ? ', 중첩' : ''})`, tone: 'good' });
  }
  if (mult < 1) ev.push({ k: 'text', text: mult <= 0.4 ? '거의 효과가 없다…' : '효과가 약하다…', tone: 'info' });
}

function useSkill(b: BattleState, ev: BattleEvent[], rng: Rng, skill: CSkill) {
  const p = b.player;
  const m = b.monster;
  p.mp -= skillMp(p.maxMp, skill, p.mpSave ?? 0);
  p.cooldowns[skill.id] = skill.cd;
  ev.push({ k: 'pMp', pMp: p.mp });
  const hits = (skill.hits || 1) + (skill.council ? (p.variants ?? 0) * skill.council : 0);
  ev.push({ k: 'pSkill', id: skill.id, name: skill.name, key: skill.key, fx: skill.fx, ult: skill.key === 'R', hits, line: skill.line });
  ev.push({ k: 'text', text: `[${skill.key}] ${skill.name}!`, tone: 'info' });
  let total = 0;
  const sm = p.skillMult ?? 1;
  // Marvel traits that change this skill's damage
  let traitMult = 1;
  if (skill.reactor) {
    const e = p.reactor ?? 0;
    traitMult *= 1 + e / 100;
    if (e > 0) ev.push({ k: 'text', text: `Arc Reactor 출력 ${e}%! (피해 ×${(1 + e / 100).toFixed(1)})`, tone: 'good' });
    p.reactor = 0;
    ev.push({ k: 'trait', kind: 'reactor', value: 0 });
  }
  if (skill.vsTerror && m.terror && m.hp > 0) {
    traitMult *= skill.vsTerror;
    ev.push({ k: 'text', text: '공포에 질린 적을 통째로 삼킨다!', tone: 'good' });
  }
  const stonesHeld = skill.snap ? Math.min(6, p.stones ?? 0) : 0;
  if (skill.snap) {
    ev.push({ k: 'trait', kind: 'snap', value: stonesHeld });
    if (stonesHeld >= 6) traitMult *= 2;
  }
  if (skill.council && (p.variants ?? 0) > 0) {
    ev.push({ k: 'text', text: `Council of Kangs 소집! 다른 시간대의 Kang ${p.variants}명이 함께 공격한다!`, tone: 'good' });
  }
  if (skill.power) {
    for (let i = 0; i < hits; i++) {
      if (m.hp <= 0) break;
      total += dealHit(b, ev, rng, {
        type: skill.cycleTypes ? skill.cycleTypes[i % skill.cycleTypes.length] : p.atkType,
        mult: skill.power * sm * traitMult,
        pierce: skill.pierce,
        critBonus: skill.critBonus,
        guaranteedCrit: skill.guaranteedCrit,
        undeadBonus: skill.undeadBonus,
        fx: skill.fx,
        hitIndex: i,
      });
    }
    if (skill.cycleTypes) {
      if (total > 0) ev.push({ k: 'text', text: 'Infinity Stone의 힘이 차례로 몰아친다!', tone: 'good' });
    } else if (total > 0 && affinityOf(m.defId).weak.includes(p.atkType)) ev.push({ k: 'text', text: '약점을 찔렀다!', tone: 'good' });
    else if (total > 0 && affinityOf(m.defId).resist.includes(p.atkType)) ev.push({ k: 'text', text: '내성 때문에 피해가 줄었다…', tone: 'info' });
    else if (total > 0 && affinityOf(m.defId).immune.includes(p.atkType)) ev.push({ k: 'text', text: '거의 통하지 않는다…', tone: 'info' });
  }
  // burst: detonate the DoTs that were already on the monster
  if (skill.burst && m.hp > 0) {
    const remain = (m.burn ? m.burn.dmg * m.burn.turns : 0) + (m.poison ? m.poison.dmg * m.poison.turns : 0);
    if (remain > 0) {
      const dmg = Math.max(1, Math.round(remain * skill.burst));
      m.burn = null;
      m.poison = null;
      m.hp = Math.max(0, m.hp - dmg);
      total += dmg;
      b.stats.dmgDealt += dmg;
      b.stats.maxHit = Math.max(b.stats.maxHit, dmg);
      ev.push({ k: 'text', text: '쌓인 지속 피해가 한꺼번에 폭발한다!', tone: 'good' });
      ev.push({ k: 'pAttack', dmg, crit: false, miss: false, fx: skill.fx, mHp: m.hp, hitIndex: 0, aff: null, type: p.atkType });
    } else {
      ev.push({ k: 'text', text: '터뜨릴 화상/중독이 없다…', tone: 'info' });
    }
  }
  // erase a share of the monster's current HP (bosses resist most of it); the snap scales with the stones
  const cut = skill.snap ? (stonesHeld >= 6 ? TRAIT.snapFull : stonesHeld * TRAIT.snapPerStone) : (skill.hpCut ?? 0);
  if (cut > 0 && m.hp > 0 && !isDummy(m)) {
    const dmg = Math.max(1, Math.round(m.hp * cut * (m.boss ? 0.35 : 1)));
    m.hp = Math.max(0, m.hp - dmg);
    total += dmg;
    b.stats.dmgDealt += dmg;
    b.stats.maxHit = Math.max(b.stats.maxHit, dmg);
    const pct = `현재 HP ${Math.round(cut * (m.boss ? 35 : 100))}%${m.boss ? ' · 보스 저항' : ''}`;
    ev.push({ k: 'text', text: skill.snap ? `딱. Infinity Stone ${stonesHeld}개의 힘으로 존재가 먼지가 되어 흩어진다! (${pct})` : `존재가 지워진다! (${pct})`, tone: 'good' });
    ev.push({ k: 'pAttack', dmg, crit: false, miss: false, fx: skill.fx, mHp: m.hp, hitIndex: hits, aff: null, type: p.atkType, cut: true });
  }
  if (skill.snap) {
    if (stonesHeld === 0) ev.push({ k: 'text', text: 'Infinity Stone이 하나도 없다… 그냥 손가락을 튕겼을 뿐이다.', tone: 'info' });
    else ev.push({ k: 'text', text: stonesHeld >= 6 ? '완전한 핑거 스냅! 건틀릿이 타 버렸다… Stone을 다시 모아야 한다.' : `Stone ${stonesHeld}개를 모두 썼다.`, tone: stonesHeld >= 6 ? 'good' : 'info' });
    p.stones = 0;
    ev.push({ k: 'trait', kind: 'stones', value: 0 });
  }
  // Doombots dive in and explode
  if (skill.botBlast && (p.bots ?? 0) > 0 && m.hp > 0) {
    const n = p.bots ?? 0;
    ev.push({ k: 'text', text: `Doombot ${n}기가 돌진해 자폭한다!`, tone: 'good' });
    for (let i = 0; i < n; i++) {
      if (m.hp <= 0) break;
      total += dealHit(b, ev, rng, { type: p.atkType, mult: skill.botBlast * sm, pierce: skill.pierce, fx: skill.fx, hitIndex: i, follow: 'botBlast' });
    }
    p.bots = 0;
    ev.push({ k: 'trait', kind: 'bots', value: 0 });
  }
  if (m.hp > 0) {
    if (skill.burn) applyDot(b, ev, 'burn', skill.burn.coef * sm, skill.burn.turns, p.atkType);
    if (skill.poison) applyDot(b, ev, 'poison', skill.poison.coef * sm, skill.poison.turns, p.atkType);
    if (skill.stun && !isDummy(m)) {
      const turns = m.boss ? 1 : skill.stun;
      m.stun = Math.max(m.stun ?? 0, turns);
      ev.push({ k: 'mStun', turns });
      ev.push({ k: 'text', text: `${m.name}이(가) 움직일 수 없게 되었다! (${turns}턴)`, tone: 'good' });
    }
    if (skill.defDown) {
      m.defDown = { pct: skill.defDown.pct, turns: skill.defDown.turns };
      ev.push({ k: 'text', text: `${m.name}의 방어력이 ${skill.defDown.pct}% 감소했다! (${skill.defDown.turns}턴)`, tone: 'good' });
    }
    if (skill.terror) {
      m.terror = { ...skill.terror };
      ev.push({ k: 'trait', kind: 'terror', value: skill.terror.turns });
      ev.push({ k: 'text', text: `${m.name}이(가) 공포에 질렸다! (주는 피해 −${skill.terror.pct}%, 얼어붙을 수 있음, ${skill.terror.turns}턴)`, tone: 'good' });
    }
    if (skill.mark) {
      m.mark = { ...skill.mark };
      ev.push({ k: 'trait', kind: 'mark', value: skill.mark.turns });
      ev.push({ k: 'text', text: `JARVIS: 약점 분석 완료. ${m.name}이(가) 받는 피해 +${skill.mark.pct}% (${skill.mark.turns}턴)`, tone: 'good' });
    }
    if (skill.drain) {
      m.drain = { ...skill.drain };
      p.buffs.push({ kind: 'atk', pct: skill.drain.pct, turns: skill.drain.turns });
      ev.push({ k: 'trait', kind: 'drain', value: skill.drain.turns });
      ev.push({ k: 'text', text: `${m.name}의 힘을 빼앗았다! (적 공격 −${skill.drain.pct}%, ${skill.drain.turns}턴)`, tone: 'good' });
      ev.push({ k: 'pBuff', text: `공격력 +${skill.drain.pct}% (${skill.drain.turns}턴)` });
    }
  }
  if (skill.lifesteal && total > 0) healPlayer(b, ev, total * skill.lifesteal);
  if (skill.healPct) {
    healPlayer(b, ev, (p.maxHp * skill.healPct) / 100);
    if (b.setup.modifiers.curse4) ev.push({ k: 'text', text: '죽음의 저주로 회복량이 절반이 되었다…', tone: 'warn' });
  }
  if (skill.cleanse && (p.poison || p.curse || p.armorBreak)) {
    p.poison = null;
    p.curse = null;
    p.armorBreak = null;
    ev.push({ k: 'text', text: '독과 저주가 깨끗이 사라졌다!', tone: 'good' });
  }
  if (skill.rewind) {
    const best = Math.max(p.hp, ...(p.hpLog ?? []));
    ev.push({ k: 'trait', kind: 'rewind', value: best });
    ev.push({ k: 'text', text: '타임라인을 되감았다! 몸이 몇 턴 전의 상태로 돌아간다.', tone: 'good' });
    healPlayer(b, ev, Math.max(best - p.hp, p.maxHp * 0.15));
  }
  if (skill.cdReset) {
    for (const id of Object.keys(p.cooldowns)) if (id !== skill.id && id !== 'transform') p.cooldowns[id] = 0;
    ev.push({ k: 'text', text: '시간이 되돌아간다… 모든 스킬을 다시 쓸 수 있다!', tone: 'good' });
  }
  if (skill.shieldPct) {
    p.shield = Math.max(p.shield ?? 0, Math.round((p.maxHp * skill.shieldPct) / 100));
    p.shieldTurns = TRAIT.shieldTurns;
    ev.push({ k: 'trait', kind: 'shield', value: p.shield });
    ev.push({ k: 'text', text: `나노 보호막 전개! (${p.shield.toLocaleString()} 피해 흡수, ${TRAIT.shieldTurns}턴)`, tone: 'good' });
  }
  if (skill.bots) {
    const before = p.bots ?? 0;
    p.bots = Math.min(TRAIT.botsMax, before + skill.bots);
    ev.push({ k: 'trait', kind: 'bots', value: p.bots });
    ev.push({ k: 'text', text: p.bots > before ? `Doombot ${p.bots - before}기가 순간이동해 왔다! (Doombot ${p.bots}기)` : `Doombot이 이미 ${TRAIT.botsMax}기 모두 모여 있다.`, tone: 'good' });
  }
  if (skill.stones) gainStones(b, ev, skill.stones);
  if (skill.buff) {
    if (skill.buff.atkPct) p.buffs.push({ kind: 'atk', pct: skill.buff.atkPct, turns: skill.buff.turns });
    if (skill.buff.defPct) p.buffs.push({ kind: 'def', pct: skill.buff.defPct, turns: skill.buff.turns });
    ev.push({ k: 'pBuff', text: `${skill.buff.atkPct ? `공격력 +${skill.buff.atkPct}% ` : ''}${skill.buff.defPct ? `방어력 +${skill.buff.defPct}% ` : ''}(${skill.buff.turns}턴)` });
  }
}

/** Thanos gathers Infinity Stones (in INFINITY_STONES order, up to six). */
function gainStones(b: BattleState, ev: BattleEvent[], n: number) {
  const p = b.player;
  const before = Math.min(6, p.stones ?? 0);
  if (before >= 6) return;
  p.stones = Math.min(6, before + n);
  const got = INFINITY_STONES.slice(before, p.stones).map((x) => x.ko).join(' · ');
  ev.push({ k: 'trait', kind: 'stones', value: p.stones });
  ev.push({ k: 'text', text: `${got} Stone을 손에 넣었다! (${p.stones}/6)${p.stones >= 6 ? ' — 여섯 개의 Infinity Stone이 모두 모였다!' : ''}`, tone: 'good' });
}

/** Marvel traits that act along with the player's action (reactor charge, Doombots, Kang variants). */
function traitsAct(b: BattleState, ev: BattleEvent[], rng: Rng, action: PlayerAction) {
  const p = b.player;
  const m = b.monster;
  const sm = p.skillMult ?? 1;
  if (p.charId === 'armor') {
    const beam = action.type === 'skill' && activeSkills(p.charId, p.stage).find((x) => x.id === action.skillId)?.reactor;
    const before = p.reactor ?? 0;
    if (!beam && before < TRAIT.reactorMax) {
      p.reactor = Math.min(TRAIT.reactorMax, before + TRAIT.reactorGain);
      ev.push({ k: 'trait', kind: 'reactor', value: p.reactor });
    }
  }
  if (m.hp <= 0) return;
  if (p.charId === 'doom' && (p.bots ?? 0) > 0) {
    for (let i = 0; i < (p.bots ?? 0); i++) {
      if (m.hp <= 0) break;
      dealHit(b, ev, rng, { type: 'magic', mult: TRAIT.botShot * sm, pierce: 0.25, fx: 'dm_bolt', hitIndex: i, follow: 'bot' });
    }
  }
  if (p.charId === 'time' && (p.variants ?? 0) > 0) {
    for (let i = 0; i < (p.variants ?? 0); i++) {
      if (m.hp <= 0) break;
      dealHit(b, ev, rng, { type: 'holy', mult: TRAIT.variantShot * sm, pierce: 0.2, fx: 'tm_bullet', hitIndex: i, follow: 'variant' });
    }
  }
}

/** End of round: regeneration, new Kang variants, the shield and the monster's trait debuffs wear off. */
function traitsEndRound(b: BattleState, ev: BattleEvent[]) {
  const p = b.player;
  const m = b.monster;
  if (p.charId === 'void' && p.hp < p.maxHp) healPlayer(b, ev, (p.maxHp * TRAIT.voidRegenPct) / 100);
  const sb = stoneBonus(p);
  if (sb.regen && p.hp < p.maxHp) healPlayer(b, ev, (p.maxHp * sb.regen) / 100);
  if (p.charId === 'time' && (p.variants ?? 0) < TRAIT.variantsMax) {
    p.variants = (p.variants ?? 0) + 1;
    ev.push({ k: 'trait', kind: 'variants', value: p.variants });
    ev.push({ k: 'text', text: `다른 시간대의 Kang이 합류했다! (Kang ${p.variants}명)`, tone: 'good' });
  }
  if ((p.shieldTurns ?? 0) > 0) {
    p.shieldTurns = (p.shieldTurns ?? 1) - 1;
    if (p.shieldTurns <= 0 && (p.shield ?? 0) > 0) {
      p.shield = 0;
      ev.push({ k: 'trait', kind: 'shield', value: 0 });
      ev.push({ k: 'text', text: '나노 보호막이 사라졌다.', tone: 'info' });
    }
  }
  for (const key of ['terror', 'mark', 'drain'] as const) {
    const st = m[key];
    if (!st) continue;
    st.turns -= 1;
    if (st.turns <= 0) {
      m[key] = null;
      ev.push({ k: 'trait', kind: key, value: 0 });
    }
  }
  p.hpLog = [...(p.hpLog ?? []), p.hp].slice(-3);
}

/**
 * Second chances when the player falls: Void reforms once, then a deployed World
 * Creator re-creates the player once (full HP). Returns true if the player is (still / again) alive.
 */
function voidRevive(b: BattleState, ev: BattleEvent[]) {
  const p = b.player;
  if (p.hp > 0) return true;
  if (p.charId !== 'void' || p.revived) return creatorRevive(b, ev);
  p.revived = true;
  p.hp = Math.max(1, Math.round((p.maxHp * TRAIT.voidRevivePct) / 100));
  p.poison = null;
  p.curse = null;
  ev.push({ k: 'trait', kind: 'revive', pHp: p.hp });
  ev.push({ k: 'text', text: `불멸의 공허! 어둠 속에서 다시 태어났다! (HP ${TRAIT.voidRevivePct}%)`, tone: 'good' });
  return true;
}

/** World Creator (deployed in any slot): once per battle, the fallen player is re-created at CREATOR_REVIVE_PCT % HP / MP. */
function creatorRevive(b: BattleState, ev: BattleEvent[]) {
  const p = b.player;
  if (p.genesis) return false;
  const slot = (p.pets ?? []).findIndex((x) => PETS[x.kind]?.creator);
  if (slot < 0) return false;
  p.genesis = true;
  p.hp = Math.max(1, Math.round((p.maxHp * CREATOR_REVIVE_PCT) / 100));
  p.mp = Math.max(p.mp, Math.round((p.maxMp * CREATOR_REVIVE_PCT) / 100));
  p.poison = null;
  p.curse = null;
  ev.push({ k: 'petSkill', kind: p.pets![slot].kind, name: '창조의 가호', slot, level: p.pets![slot].awaken });
  ev.push({ k: 'pHeal', hp: p.hp, mp: p.mp, pHp: p.hp, pMp: p.mp });
  ev.push({ k: 'text', text: `창조의 가호! 세계의 창시자가 쓰러진 몸을 다시 빚어냈다! (HP·MP ${CREATOR_REVIVE_PCT}%)`, tone: 'good' });
  return true;
}

/**
 * Pet hits on the monster (the training dummy only shows them). Returns the damage dealt.
 * `atk` gives the attack type of each hit (one type, or one per hit in turn — GOD).
 */
function petHits(b: BattleState, ev: BattleEvent[], rng: Rng, kind: PetKind, coef: number, hits: number, atk: Pick<PetAction, 'type' | 'types'>, pierce: number, slot = 0) {
  const p = b.player;
  const m = b.monster;
  const stat = Math.max(playerAtk(p), playerMatk(p));
  if (isDummy(m)) {
    for (let i = 0; i < hits; i++) ev.push({ k: 'petAct', kind, dmg: Math.max(1, Math.round(calcDamage(stat, monsterDef(m), rng, coef, pierce))), mHp: m.hp, hitIndex: i, slot, type: petHitType(atk, i) });
    return 0;
  }
  let dealt = 0;
  for (let i = 0; i < hits; i++) {
    if (m.hp <= 0) break;
    const type = petHitType(atk, i);
    const dmg = Math.max(1, Math.round(calcDamage(stat, monsterDef(m), rng, coef, pierce) * affinityMult(m.defId, type)));
    m.hp = Math.max(0, m.hp - dmg);
    dealt += dmg;
    b.stats.dmgDealt += dmg;
    b.stats.maxHit = Math.max(b.stats.maxHit, dmg);
    ev.push({ k: 'petAct', kind, dmg, mHp: m.hp, hitIndex: i, aff: affOf(m.defId, type), slot, type });
  }
  return dealt;
}

function restoreMp(b: BattleState, ev: BattleEvent[], pct: number) {
  const p = b.player;
  if (p.mp >= p.maxMp) return;
  p.mp = Math.min(p.maxMp, p.mp + Math.max(1, Math.round((p.maxMp * pct) / 100)));
  ev.push({ k: 'pMp', pMp: p.mp });
}

/** Every deployed pet acts in order (lead first) while the monster stands. */
function petsTurn(b: BattleState, ev: BattleEvent[], rng: Rng) {
  const pets = b.player.pets ?? [];
  for (let i = 0; i < pets.length; i++) {
    if (b.monster.hp <= 0) break;
    petTurn(b, ev, rng, pets[i], i);
  }
}

/** Whether an awakened pet casts its awakening skill this turn. */
export function awakensThisTurn(level: number, turn: number) {
  return level > 0 && turn % AWAKEN_INTERVAL[Math.min(AWAKEN_INTERVAL.length, level) - 1] === 0;
}

/** One pet's action: attack (vs. monster affinities), heal, MP restore, drain — plus the awakening skill. */
function petTurn(b: BattleState, ev: BattleEvent[], rng: Rng, pet: BattlePet, slot: number) {
  const def = PETS[pet.kind];
  const a = petAction(pet.kind, pet.rarity);
  const p = b.player;
  ev.push({ k: 'text', text: `${def.name}의 ${def.actionText}!`, tone: 'good' });
  const dealt = a.attack ? petHits(b, ev, rng, pet.kind, a.attack, a.hits || 1, a, PET_PIERCE, slot) : 0;
  if (a.drainPct && dealt > 0) healPlayer(b, ev, (dealt * a.drainPct) / 100);
  if (a.healPct) healPlayer(b, ev, (p.maxHp * a.healPct) / 100);
  if (a.mpPct) restoreMp(b, ev, a.mpPct);
  const lv = pet.awaken ?? 0;
  if (awakensThisTurn(lv, b.turn) && b.monster.hp > 0) petAwakening(b, ev, rng, pet, slot);
}

/** An awakened pet's awakening skill (stronger and more frequent with its awakening level). */
function petAwakening(b: BattleState, ev: BattleEvent[], rng: Rng, pet: BattlePet, slot: number) {
  const lv = pet.awaken ?? 1;
  const a = petAwakenSkill(pet.kind, pet.rarity, lv);
  const p = b.player;
  const m = b.monster;
  ev.push({ k: 'petSkill', kind: pet.kind, name: a.name, slot, level: lv });
  ev.push({ k: 'text', text: `각성 스킬${lv > 1 ? ` (${lv}단계)` : ''}! ${PETS[pet.kind].name}의 ${a.name}!`, tone: 'good' });
  const dealt = a.attack ? petHits(b, ev, rng, pet.kind, a.attack, a.hits || 1, a, a.pierce ?? PET_PIERCE, slot) : 0;
  if (dealt > 0 && m.hp > 0) {
    if (a.burnPct) {
      const d = Math.max(1, Math.round((dealt * a.burnPct) / 100));
      m.burn = { dmg: Math.max(m.burn?.dmg ?? 0, d), turns: Math.max(m.burn?.turns ?? 0, 3) };
      ev.push({ k: 'text', text: `${m.name}이(가) 불타오른다! (매 턴 ${m.burn.dmg} 피해, ${m.burn.turns}턴)`, tone: 'good' });
    }
    if (a.defDown) {
      m.defDown = { pct: Math.max(m.defDown?.pct ?? 0, a.defDown), turns: Math.max(m.defDown?.turns ?? 0, 2) };
      ev.push({ k: 'text', text: `${m.name}의 방어력이 ${m.defDown.pct}% 감소했다! (${m.defDown.turns}턴)`, tone: 'good' });
    }
  }
  if (a.drainPct && dealt > 0) healPlayer(b, ev, (dealt * a.drainPct) / 100);
  if (a.healPct) healPlayer(b, ev, (p.maxHp * a.healPct) / 100);
  if (a.mpPct) restoreMp(b, ev, a.mpPct);
  if (a.cleanse && (p.poison || p.curse)) {
    p.poison = null;
    p.curse = null;
    ev.push({ k: 'text', text: '독과 저주가 깨끗이 씻겨 나갔다!', tone: 'good' });
  }
}

/** End-of-round burn / poison on the monster. Returns true if the battle just ended or the monster changed. */
function tickMonsterDots(b: BattleState, ev: BattleEvent[]) {
  const m = b.monster;
  if (m.hp <= 0) return;
  for (const kind of ['burn', 'poison'] as const) {
    const dot = m[kind];
    if (!dot || m.hp <= 0) continue;
    m.hp = Math.max(0, m.hp - dot.dmg);
    b.stats.dmgDealt += dot.dmg;
    ev.push({ k: 'mDot', kind, dmg: dot.dmg, mHp: m.hp });
    dot.turns -= 1;
    if (dot.turns <= 0) m[kind] = null;
  }
  if (m.hp <= 0) checkMonsterDeath(b, ev);
}

/** Handles monster death (reassemble, next wave, victory). Returns true if the battle continues with a living monster. */
function checkMonsterDeath(b: BattleState, ev: BattleEvent[]): boolean {
  const m = b.monster;
  if (m.hp > 0) return true;
  if (m.skills.includes('reassemble') && !m.reassembled) {
    m.reassembled = true;
    m.hp = Math.round(m.maxHp * 0.35);
    ev.push({ k: 'mRevive', mHp: m.hp, text: `${m.name}의 뼈가 다시 조립되었다!` });
    return true;
  }
  ev.push({ k: 'mDefeated', name: m.name });
  b.defeated.push({ ...m });
  if (b.wave + 1 < b.setup.waves.length) {
    b.wave += 1;
    const next = { ...b.setup.waves[b.wave] };
    b.monster = next;
    ev.push({ k: 'wave', index: b.wave, monster: next });
    ev.push({ k: 'text', text: `${next.name}이(가) 나타났다!`, tone: 'warn' });
    return false;
  }
  b.over = 'victory';
  ev.push({ k: 'victory' });
  return false;
}

export function resolveTurn(input: BattleState, action: PlayerAction, rng: Rng): { state: BattleState; events: BattleEvent[] } {
  const b = clone(input);
  const ev: BattleEvent[] = [];
  if (b.over) return { state: b, events: ev };
  const p = b.player;
  p.defending = false;
  let monsterActs = true;

  switch (action.type) {
    case 'attack':
      dealHit(b, ev, rng, { type: p.atkType, mult: 1, fx: BASIC_FX[p.atkType], hitIndex: 0, canMiss: true });
      break;
    case 'skill': {
      const skill = activeSkills(p.charId, p.stage).find((x) => x.id === action.skillId);
      if (!skill) return { state: input, events: [{ k: 'text', text: '사용할 수 없는 스킬입니다.', tone: 'bad' }] };
      if ((p.cooldowns[skill.id] || 0) > 0) return { state: input, events: [{ k: 'text', text: `${skill.name}은(는) 아직 재사용 대기 중이다! (${p.cooldowns[skill.id]}턴)`, tone: 'bad' }] };
      if (p.mp < skillMp(p.maxMp, skill, p.mpSave ?? 0)) return { state: input, events: [{ k: 'text', text: 'MP가 부족하다!', tone: 'bad' }] };
      useSkill(b, ev, rng, skill);
      break;
    }
    case 'transform': {
      // a free action: change form (skills, attack type, look) and keep the turn
      if (!(p.forms ?? []).includes(action.form)) return { state: input, events: [{ k: 'text', text: '아직 해금하지 않은 형태입니다.', tone: 'bad' }] };
      if (action.form === p.charId) return { state: input, events: [{ k: 'text', text: '이미 그 모습이다.', tone: 'bad' }] };
      if (TRANSFORM.cd > 0 && (p.cooldowns.transform || 0) > 0) return { state: input, events: [{ k: 'text', text: `변신은 아직 재사용 대기 중이다! (${p.cooldowns.transform}턴)`, tone: 'bad' }] };
      const from = p.charId;
      const to = getCharacter(action.form);
      p.charId = to.id;
      p.atkType = to.type;
      if (TRANSFORM.cd > 0) p.cooldowns.transform = TRANSFORM.cd;
      else delete p.cooldowns.transform;
      // the transform buff is refreshed, never stacked (no cooldown → switching freely adds nothing)
      p.buffs = p.buffs.filter((x) => x.src !== 'transform');
      p.buffs.push({ kind: 'atk', pct: TRANSFORM.atkPct, turns: TRANSFORM.turns, src: 'transform' });
      ev.push({ k: 'pTransform', form: to.id, from });
      ev.push({ k: 'text', text: `변신! ${fullName(to)}의 모습이 되었다! (공격 +${TRANSFORM.atkPct}% ${TRANSFORM.turns}턴)`, tone: 'good' });
      if (to.id === 'doom' && (p.bots ?? 0) < 1) {
        p.bots = 1;
        ev.push({ k: 'trait', kind: 'bots', value: 1 });
        ev.push({ k: 'text', text: 'Doombot 1기가 Doom을 따라 도착했다!', tone: 'good' });
      }
      if (to.id === 'time' && (p.variants ?? 0) < 1) {
        p.variants = 1;
        ev.push({ k: 'trait', kind: 'variants', value: 1 });
        ev.push({ k: 'text', text: '다른 시간대의 Kang이 합류했다!', tone: 'good' });
      }
      return { state: b, events: ev };
    }
    case 'defend':
      p.defending = true;
      p.mp = Math.min(p.maxMp, p.mp + Math.max(2, Math.round(p.maxMp * 0.08)));
      ev.push({ k: 'pDefend', pMp: p.mp });
      ev.push({ k: 'text', text: '방어 자세를 취했다. (받는 피해 55% 감소, MP 회복)', tone: 'info' });
      break;
    case 'item': {
      b.stats.itemsUsed++;
      const e = action.effect;
      ev.push({ k: 'text', text: `${action.name} 사용!`, tone: 'info' });
      if (e.type === 'heal') {
        const hp0 = p.hp;
        const mp0 = p.mp;
        if (e.full) {
          p.hp = p.maxHp;
          p.mp = p.maxMp;
        } else {
          p.hp = Math.min(p.maxHp, p.hp + Math.round((e.hp || 0) * healMult(b)));
          p.mp = Math.min(p.maxMp, p.mp + (e.mp || 0));
        }
        ev.push({ k: 'pHeal', hp: p.hp - hp0, mp: p.mp - mp0, pHp: p.hp, pMp: p.mp });
      } else if (e.type === 'battleBuff') {
        if (e.atkPct) p.buffs.push({ kind: 'atk', pct: e.atkPct, turns: e.turns });
        if (e.defPct) p.buffs.push({ kind: 'def', pct: e.defPct, turns: e.turns });
        ev.push({ k: 'pBuff', text: e.atkPct ? `공격력 +${e.atkPct}% (${e.turns}턴)` : `방어력 +${e.defPct}% (${e.turns}턴)` });
      } else if (e.type === 'escape') {
        if (b.setup.canEscape) {
          b.over = 'escape';
          ev.push({ k: 'escape', ok: true });
          return { state: b, events: ev };
        }
        ev.push({ k: 'text', text: '이 전투에서는 도망칠 수 없다!', tone: 'bad' });
      }
      break;
    }
    case 'escape': {
      if (isDummy(b.monster)) {
        b.over = 'escape';
        ev.push({ k: 'text', text: '훈련을 마쳤다.', tone: 'info' });
        ev.push({ k: 'escape', ok: true });
        return { state: b, events: ev };
      }
      if (!b.setup.canEscape) {
        ev.push({ k: 'text', text: '이 전투에서는 도망칠 수 없다!', tone: 'bad' });
        return { state: input, events: ev };
      }
      const chance = Math.max(0.25, Math.min(0.9, 0.5 + (p.dex - b.monster.level * 1.2) * 0.02));
      if (rng() < chance) {
        b.over = 'escape';
        ev.push({ k: 'escape', ok: true });
        ev.push({ k: 'text', text: '무사히 도망쳤다!', tone: 'info' });
        return { state: b, events: ev };
      }
      ev.push({ k: 'escape', ok: false });
      ev.push({ k: 'text', text: '도망치지 못했다!', tone: 'bad' });
      break;
    }
  }

  // Marvel traits act with the player (reactor, Doombots, Kang variants), then the pets
  if (action.type !== 'escape') traitsAct(b, ev, rng, action);
  if (b.monster.hp > 0 && action.type !== 'escape') petsTurn(b, ev, rng);

  if (!checkMonsterDeath(b, ev)) monsterActs = false;
  if (b.over) return { state: b, events: ev };

  if (monsterActs) monsterTurn(b, ev, rng);
  if (p.hp <= 0 && !voidRevive(b, ev)) {
    p.hp = 0;
    b.over = 'defeat';
    ev.push({ k: 'defeat' });
    return { state: b, events: ev };
  }

  // end of round: the monster's burn / poison, then skill cooldowns
  tickMonsterDots(b, ev);
  if (b.over) return { state: b, events: ev };
  for (const id of Object.keys(p.cooldowns)) p.cooldowns[id] = Math.max(0, p.cooldowns[id] - 1);

  // end of round: poison damage
  if (p.poison) {
    const dmg = Math.max(1, Math.round((p.maxHp * p.poison.pct) / 100));
    p.hp = Math.max(0, p.hp - dmg);
    ev.push({ k: 'pDot', dmg, pHp: p.hp, text: `독이 퍼진다… ${dmg} 피해` });
    p.poison.turns -= 1;
    if (p.poison.turns <= 0) {
      p.poison = null;
      if (p.hp > 0) ev.push({ k: 'text', text: '독이 해독되었다.', tone: 'good' });
    }
    if (p.hp <= 0 && !voidRevive(b, ev)) {
      b.over = 'defeat';
      ev.push({ k: 'defeat' });
      return { state: b, events: ev };
    }
  }
  if (p.armorBreak) {
    p.armorBreak.turns -= 1;
    if (p.armorBreak.turns <= 0) {
      p.armorBreak = null;
      ev.push({ k: 'text', text: '방어력이 회복되었다.', tone: 'good' });
    }
  }
  // tick statuses
  p.buffs = p.buffs.map((x) => ({ ...x, turns: x.turns - 1 })).filter((x) => x.turns > 0);
  if (p.curse) {
    p.curse.turns -= 1;
    if (p.curse.turns <= 0) {
      p.curse = null;
      ev.push({ k: 'text', text: '저주가 풀렸다.', tone: 'good' });
    }
  }
  const m = b.monster;
  if (m.defUp) {
    m.defUp.turns -= 1;
    if (m.defUp.turns <= 0) m.defUp = null;
  }
  if (m.defDown) {
    m.defDown.turns -= 1;
    if (m.defDown.turns <= 0) m.defDown = null;
  }
  if (b.setup.modifiers.mpRegen && p.hp > 0) restoreMp(b, ev, b.setup.modifiers.mpRegen);
  traitsEndRound(b, ev);
  b.turn += 1;
  return { state: b, events: ev };
}

// ── monster turn ─────────────────────────────────────────────
function hitPlayer(b: BattleState, ev: BattleEvent[], rng: Rng, mult: number, fx: Extract<BattleEvent, { k: 'mAttack' }>['fx'], opts: { magic?: boolean; canMiss?: boolean; trueDmg?: number; pierce?: number } = {}) {
  const p = b.player;
  const m = b.monster;
  if (opts.trueDmg === undefined) {
    if (opts.canMiss !== false) {
      const evade = Math.min(0.15, 0.03 + p.dex * 0.001) + Math.min(30, p.dodge ?? 0) / 100 + stoneBonus(p).dodge / 100;
      if (rng() < evade) {
        ev.push({ k: 'mAttack', dmg: 0, crit: false, miss: true, fx, pHp: p.hp, guarded: p.defending });
        return 0;
      }
    }
    // Kang has already seen this attack in another timeline
    if (p.charId === 'time' && rng() * 100 < TRAIT.foresight) {
      ev.push({ k: 'mAttack', dmg: 0, crit: false, miss: true, fx, pHp: p.hp, guarded: false, foresight: true });
      return 0;
    }
    // a Doombot throws itself in front of its master
    if (p.charId === 'doom' && (p.bots ?? 0) > 0) {
      p.bots = (p.bots ?? 1) - 1;
      ev.push({ k: 'mAttack', dmg: 0, crit: false, miss: false, fx, pHp: p.hp, guarded: false, blocked: true });
      ev.push({ k: 'trait', kind: 'bots', value: p.bots });
      return 0;
    }
  }
  let dmg: number;
  let crit = false;
  if (opts.trueDmg !== undefined) {
    dmg = opts.trueDmg;
  } else {
    const def = playerDef(p) * (opts.magic ? 0.6 : 1) * (1 - (opts.pierce || 0));
    dmg = calcDamage(monsterAtk(m), def, rng, mult);
    if (rng() < 0.05) {
      crit = true;
      dmg = Math.round(dmg * 1.5);
    }
  }
  if (p.defending) dmg = Math.max(1, Math.round(dmg * 0.45));
  // armor damage reduction (true damage — death sentence, doom, glitches — ignores it)
  if (opts.trueDmg === undefined && (p.dmgReduce ?? 0) > 0) dmg = Math.max(1, Math.round(dmg * (1 - Math.min(60, p.dmgReduce ?? 0) / 100)));
  // Void's terror: the frightened monster holds back
  if (opts.trueDmg === undefined && m.terror) dmg = Math.max(1, Math.round(dmg * (1 - m.terror.pct / 100)));
  // Iron Man's nano shield takes the hit first
  let absorbed = 0;
  if ((p.shield ?? 0) > 0) {
    absorbed = Math.min(p.shield ?? 0, dmg);
    p.shield = (p.shield ?? 0) - absorbed;
    dmg -= absorbed;
  }
  p.hp = Math.max(0, p.hp - dmg);
  ev.push({ k: 'mAttack', dmg, crit, miss: false, fx, pHp: p.hp, guarded: p.defending, absorbed: absorbed || undefined });
  if (absorbed) {
    if ((p.shield ?? 0) <= 0) p.shieldTurns = 0;
    ev.push({ k: 'trait', kind: 'shield', value: p.shield ?? 0 });
  }
  return dmg;
}

function monsterTurn(b: BattleState, ev: BattleEvent[], rng: Rng) {
  const m = b.monster;
  const p = b.player;
  if (isDummy(m)) {
    ev.push({ k: 'text', text: '허수아비는 묵묵히 서 있다…', tone: 'info' });
    return;
  }
  // tower duel clock (광폭화): counts every action, even a stunned one
  if (m.berserkAt) {
    m.acted = (m.acted ?? 0) + 1;
    const left = m.berserkAt - m.acted;
    if (left <= 0) {
      m.berserk = (m.berserk ?? 0) + 1;
      if (m.berserk === 1) ev.push({ k: 'mBuff', text: `${m.name}이(가) 광폭화했다!! 매 턴 공격력이 치솟는다!` });
      ev.push({ k: 'counter', kind: 'furyOn', value: m.berserk });
    } else {
      ev.push({ k: 'counter', kind: 'fury', value: left });
      if (left <= 2) ev.push({ k: 'text', text: `${m.name}의 광폭화까지 ${left}턴! 그 전에 쓰러뜨려라!`, tone: 'bad' });
    }
  }
  if ((m.stun ?? 0) > 0) {
    m.stun = (m.stun ?? 1) - 1;
    ev.push({ k: 'mStun', turns: m.stun, skip: true });
    ev.push({ k: 'text', text: `${m.name}은(는) 움직일 수 없다!`, tone: 'good' });
    return;
  }
  // terror (보이드): it may freeze in fear
  if (m.terror && rng() < TRAIT.terrorFreeze * (m.boss ? 0.5 : 1)) {
    ev.push({ k: 'trait', kind: 'freeze' });
    ev.push({ k: 'text', text: `${m.name}은(는) 공포에 얼어붙어 움직이지 못한다!`, tone: 'good' });
    return;
  }

  // boss phase change
  if (m.boss && !m.enraged && m.hp < m.maxHp * 0.5) {
    m.enraged = true;
    ev.push({ k: 'mBuff', text: `${m.name}이(가) 분노했다! 공격력 상승!` });
  }

  const kit = monsterSkills(m.defId);
  // execute charged attacks first
  if (m.charging) {
    const c = m.charging;
    m.charging = null;
    if (c === 'ult' && kit) {
      useMonsterSkill(b, ev, rng, kit.ult, true);
    } else if (c === 'darkcharge') {
      ev.push({ k: 'text', text: '암흑 베기!!', tone: 'bad' });
      hitPlayer(b, ev, rng, 2.4, 'dark', { canMiss: false });
    } else if (c === 'breath') {
      ev.push({ k: 'text', text: '브레스가 쏟아진다!!', tone: 'bad' });
      hitPlayer(b, ev, rng, 2.2, 'breath', { magic: true, canMiss: false });
    }
  } else if (kit && wantsUltimate(m)) {
    // 궁극기: at ≤50% HP (bosses again at ≤25%)
    m.ultUses += 1;
    if (kit.ult.charge) {
      m.charging = 'ult';
      ev.push({ k: 'mCharge', charge: true, text: `${m.name}이(가) 궁극기 『${kit.ult.name}』을(를) 준비한다…! 다음 턴에 방어하라!` });
    } else {
      useMonsterSkill(b, ev, rng, kit.ult, true);
    }
  } else {
    const usable = m.skills.filter((sk) => sk !== 'reassemble');
    const useSkill = (usable.length > 0 || kit) && rng() < m.skillRate;
    if (useSkill && kit && (usable.length === 0 || rng() < 0.6)) useMonsterSkill(b, ev, rng, kit.sig, false);
    else monsterAction(b, ev, rng, useSkill && usable.length ? pick(rng, usable) : 'attack');
  }

  // death sentence countdown (Reaper)
  if (m.deathCount !== null && m.hp > 0 && p.hp > 0) {
    m.deathCount -= 1;
    if (m.deathCount <= 0) {
      m.deathCount = null;
      const dmg = Math.round(p.maxHp * (p.defending ? 0.15 : 0.6));
      ev.push({ k: 'text', text: p.defending ? '죽음의 집행! …방어로 버텨냈다!' : '죽음의 선고가 집행되었다!!', tone: 'bad' });
      hitPlayer(b, ev, rng, 1, 'death', { trueDmg: Math.round(dmg / (p.defending ? 0.45 : 1)) });
    }
    ev.push({ k: 'counter', kind: 'death', value: m.deathCount });
  }

  // doom clock (13th floor)
  if (m.doom !== null && m.hp > 0 && p.hp > 0) {
    m.doom -= 1;
    if (m.doom <= 0) {
      const raw = Math.round(p.maxHp * 0.7);
      ev.push({ k: 'text', text: p.defending ? '파멸의 시계가 울렸다! …방어로 충격을 줄였다!' : '파멸의 시계가 울렸다!!!', tone: 'bad' });
      const shown = p.defending ? Math.round(p.maxHp * 0.2) : raw;
      hitPlayer(b, ev, rng, 1, 'doom', { trueDmg: Math.round(shown / (p.defending ? 0.45 : 1)) });
      m.doom = 13;
    }
    ev.push({ k: 'counter', kind: 'doom', value: m.doom });
  }
}

function wantsUltimate(m: MonsterInstance) {
  if (m.hp <= 0) return false;
  if (m.ultUses === 0 && m.hp <= m.maxHp * 0.5) return true;
  return m.boss && m.ultUses === 1 && m.hp <= m.maxHp * 0.25;
}

/** Executes a data-driven monster skill (signature or ultimate). */
function useMonsterSkill(b: BattleState, ev: BattleEvent[], rng: Rng, sk: MSkill, ult: boolean) {
  const m = b.monster;
  const p = b.player;
  ev.push({ k: 'text', text: ult ? `궁극기 『${sk.name}』!!` : `${m.name}의 『${sk.name}』!`, tone: ult ? 'bad' : 'warn' });
  let total = 0;
  if (sk.power) {
    const hits = sk.hits || 1;
    for (let i = 0; i < hits && p.hp > 0; i++) {
      total += hitPlayer(b, ev, rng, sk.power, sk.fx, { magic: sk.magic, pierce: sk.pierce, canMiss: !ult });
    }
  }
  if (sk.truePct && p.hp > 0) {
    total += hitPlayer(b, ev, rng, 1, sk.fx, { trueDmg: Math.max(1, Math.round((p.maxHp * sk.truePct) / 100)) });
  }
  if (sk.drain && total > 0) {
    const heal = Math.round(total * sk.drain);
    m.hp = Math.min(m.maxHp, m.hp + heal);
    ev.push({ k: 'mHeal', hp: heal, mHp: m.hp });
  }
  if (sk.heal) {
    const heal = Math.round((m.maxHp * sk.heal) / 100);
    m.hp = Math.min(m.maxHp, m.hp + heal);
    ev.push({ k: 'mHeal', hp: heal, mHp: m.hp });
  }
  if (sk.buffAtk) {
    m.atkBuff = (m.atkBuff || 0) + sk.buffAtk;
    ev.push({ k: 'mBuff', text: `${m.name}의 공격력이 ${sk.buffAtk}% 올랐다!` });
  }
  if (sk.buffDef) {
    m.defUp = { ...sk.buffDef };
    ev.push({ k: 'mBuff', text: `${m.name}의 방어력이 ${sk.buffDef.pct}% 올랐다! (${sk.buffDef.turns}턴)` });
  }
  if (p.hp <= 0) return;
  if (sk.curse) {
    p.curse = { ...sk.curse };
    ev.push({ k: 'text', text: `공격력이 ${sk.curse.pct}% 떨어졌다! (${sk.curse.turns}턴)`, tone: 'bad' });
  }
  if (sk.armorBreak) {
    p.armorBreak = { ...sk.armorBreak };
    ev.push({ k: 'text', text: `방어력이 ${sk.armorBreak.pct}% 떨어졌다! (${sk.armorBreak.turns}턴)`, tone: 'bad' });
  }
  if (sk.poison) {
    p.poison = { ...sk.poison };
    ev.push({ k: 'text', text: `중독되었다! 매 턴 최대 HP의 ${sk.poison.pct}% 피해 (${sk.poison.turns}턴)`, tone: 'bad' });
  }
  if (sk.steal) {
    const amount = Math.min(p.gold - b.stolenGold, goldIncome(5 + m.level * 3));
    if (amount > 0) {
      b.stolenGold += amount;
      ev.push({ k: 'text', text: `${amount.toLocaleString()} G를 빼앗겼다! (쓰러뜨리면 되찾는다)`, tone: 'bad' });
    }
  }
}

function monsterAction(b: BattleState, ev: BattleEvent[], rng: Rng, sk: string) {
  const m = b.monster;
  const p = b.player;
  const basic = () => hitPlayer(b, ev, rng, 1, m.magic ? 'magic' : 'melee', { magic: m.magic });
  switch (sk) {
    case 'splash':
      ev.push({ k: 'text', text: `${m.name}이(가) 점액을 튀겼다!` });
      hitPlayer(b, ev, rng, 1.25, 'melee');
      break;
    case 'regen':
      if (m.hp < m.maxHp * 0.7) {
        const heal = Math.round(m.maxHp * 0.15);
        m.hp = Math.min(m.maxHp, m.hp + heal);
        ev.push({ k: 'text', text: `${m.name}의 몸이 다시 뭉쳤다!` });
        ev.push({ k: 'mHeal', hp: heal, mHp: m.hp });
      } else basic();
      break;
    case 'ember':
      ev.push({ k: 'text', text: `${m.name}이(가) 불꽃을 뿜었다!` });
      hitPlayer(b, ev, rng, 1.3, 'magic', { magic: true });
      break;
    case 'drain': {
      ev.push({ k: 'text', text: `${m.name}이(가) 생명력을 흡수한다!` });
      const dmg = hitPlayer(b, ev, rng, 1.0, 'magic', { magic: true });
      if (dmg > 0) {
        const heal = Math.round(dmg * 0.5);
        m.hp = Math.min(m.maxHp, m.hp + heal);
        ev.push({ k: 'mHeal', hp: heal, mHp: m.hp });
      }
      break;
    }
    case 'goldrain':
      ev.push({ k: 'text', text: '황금 비가 쏟아진다!' });
      hitPlayer(b, ev, rng, 0.75, 'gold');
      if (p.hp > 0) hitPlayer(b, ev, rng, 0.75, 'gold');
      break;
    case 'ambush':
      ev.push({ k: 'text', text: `${m.name}의 기습!` });
      hitPlayer(b, ev, rng, 1.4, 'melee');
      break;
    case 'steal': {
      const amount = Math.min(p.gold - b.stolenGold, goldIncome(5 + m.level * 2));
      if (amount > 0) {
        b.stolenGold += amount;
        ev.push({ k: 'text', text: `${m.name}이(가) ${amount.toLocaleString()} G를 훔쳤다! (쓰러뜨리면 되찾는다)`, tone: 'bad' });
        hitPlayer(b, ev, rng, 0.6, 'melee');
      } else basic();
      break;
    }
    case 'arrow':
      ev.push({ k: 'text', text: '화살 두 발이 날아온다!' });
      hitPlayer(b, ev, rng, 0.7, 'melee');
      if (p.hp > 0) hitPlayer(b, ev, rng, 0.7, 'melee');
      break;
    case 'heavy':
      ev.push({ k: 'text', text: `${m.name}의 강타!` });
      hitPlayer(b, ev, rng, 1.6, 'melee');
      break;
    case 'warcry':
      if (!m.enraged) {
        m.enraged = true;
        ev.push({ k: 'mBuff', text: `${m.name}의 전투의 함성! 공격력이 올랐다!` });
      } else basic();
      break;
    case 'bonethrow':
      ev.push({ k: 'text', text: `${m.name}이(가) 뼈를 던졌다!` });
      hitPlayer(b, ev, rng, 1.3, 'melee');
      break;
    case 'fireball':
      ev.push({ k: 'text', text: `${m.name}의 화염구!` });
      hitPlayer(b, ev, rng, 1.45, 'magic', { magic: true });
      break;
    case 'curse':
      if (!p.curse) {
        p.curse = { pct: 25, turns: 3 };
        ev.push({ k: 'text', text: `${m.name}의 저주! 공격력이 25% 감소했다 (3턴)`, tone: 'bad' });
        hitPlayer(b, ev, rng, 0.5, 'magic', { magic: true });
      } else basic();
      break;
    case 'darkcharge':
      m.charging = 'darkcharge';
      ev.push({ k: 'mCharge', text: `${m.name}이(가) 어둠의 힘을 모으고 있다…! 다음 턴에 방어하라!`, charge: true });
      break;
    case 'breath':
      m.charging = 'breath';
      ev.push({ k: 'mCharge', text: `${m.name}이(가) 숨을 크게 들이마신다…! 다음 턴에 방어하라!`, charge: true });
      break;
    case 'ironwall':
      if (!m.defUp) {
        m.defUp = { pct: 40, turns: 3 };
        ev.push({ k: 'mBuff', text: `${m.name}이(가) 방어 태세를 갖췄다! 방어력 +40%` });
      } else basic();
      break;
    case 'quake':
      ev.push({ k: 'text', text: '대지가 흔들린다!' });
      hitPlayer(b, ev, rng, 1.35, 'melee', { canMiss: false });
      break;
    case 'scythe':
      ev.push({ k: 'text', text: '사신의 낫이 휘둘러진다!' });
      hitPlayer(b, ev, rng, 1.5, 'dark', { magic: true });
      break;
    case 'deathsentence':
      if (m.deathCount === null) {
        m.deathCount = 5; // ticks to 4 at the end of this turn
        ev.push({ k: 'mCharge', text: '죽음의 선고! 4턴 뒤 죽음이 집행된다. 카운트가 1일 때 방어하라!' });
      } else basic();
      break;
    case 'doom':
      if (m.doom !== null && m.doom > 3) {
        m.doom -= 2;
        ev.push({ k: 'mCharge', text: '열세 번째 손님이 시계바늘을 앞당겼다! (−2)' });
      } else basic();
      break;
    case 'glitch': {
      ev.push({ k: 'text', text: 'G̷L̷I̷T̷C̷H̷ — 현실이 일그러진다!', tone: 'bad' });
      const dmg = Math.round(p.maxHp * 0.13);
      hitPlayer(b, ev, rng, 1, 'glitch', { trueDmg: Math.round(p.defending ? dmg / 0.45 : dmg) });
      break;
    }
    default:
      basic();
  }
}

export function totalRewards(b: BattleState) {
  let exp = 0;
  let gold = 0;
  for (const m of b.defeated) {
    exp += m.exp;
    gold += m.gold;
  }
  const mod = b.setup.modifiers;
  return { exp: Math.round(exp * (mod.expMult ?? 1)), gold: Math.round(gold * (mod.goldMult ?? 1)) };
}
