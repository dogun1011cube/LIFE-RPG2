import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createNewGame, normalizeState } from './state';
import { makeCtx } from './core';
import type { Ctx } from './core';
import { seeded } from './rng';
import type { GameState } from './types';
import { CHARACTERS, FORM_IDS, FORM_SHARDS, fullName, getCharacter, INFINITY_STONES, TRAIT, TRANSFORM, WITCH, WITCH_FORMS } from '../data/characters';
import { CHAR_STAGES, COPY_SHARDS, EVOLVE_COPIES, STAGE_MAX, stageBonus, stageSkills } from '../data/evolution';
import { canEvolve, charBattleOpts, charCopies, charSummonPool, evolveCharacter, fuseWitch, witchFusionStatus } from './evolution';
import { charGachaPull, unlockCharacter } from './pets';
import { activeSkills, canTransform, createBattle, monsterAtk, resolveTurn, spawnMonster, stoneBonus } from './battle';
import type { BattleEvent, BattlePlayer, BattleState } from './battle';
import { deriveStats } from './progression';
import { setActiveCharacter } from './inventory';
import { CHAR_GACHA } from '../data/pets';
import { GOLD_INCOME_MULT } from '../data/economy';
import { EPIC_COLORS } from '../render/heroFx';

function run<T>(s: GameState, fn: (d: GameState, ctx: Ctx) => T, ctx = makeCtx(seeded(42), 1_700_000_000_000)) {
  let out!: T;
  const next = produce(s, (d) => {
    out = fn(d, ctx);
  });
  return { s: next, out };
}

const ALL = CHARACTERS.map((c) => c.id);
/** A save that owns every hero with `shards` spare shards each and lots of gold. */
function rich(shards = 0, stage = 0): GameState {
  return produce(createNewGame('t'), (d) => {
    d.ownedCharacters = [...ALL];
    d.charShards = Object.fromEntries(ALL.map((id) => [id, shards]));
    d.charStage = Object.fromEntries(ALL.map((id) => [id, stage]));
    d.player.gold = 5_000_000_000_000;
  });
}

function battle(s: GameState, monster = 'skeleton_warrior', lvl = 30, hp = 1e9): BattleState {
  const d = deriveStats(s);
  const m = spawnMonster(monster, lvl);
  m.maxHp = m.hp = hp;
  return createBattle({ kind: 'field', locationId: 'forest', title: '', waves: [m], canEscape: true, bg: 'forest', modifiers: {} }, d, d.maxHp, d.maxMp, 0, s.player.activeCharacter, [], charBattleOpts(s));
}

describe('character evolution', () => {
  it('has 5 stages ending at Legendary, each costing 5 copies and more gold', () => {
    expect(CHAR_STAGES.map((x) => x.ko)).toEqual(['기본', '각성', '진화', '초월', 'Legendary']);
    for (let i = 1; i <= STAGE_MAX; i++) {
      expect(CHAR_STAGES[i].cost!.copies).toBe(EVOLVE_COPIES);
      expect(CHAR_STAGES[i].cost!.gold).toBeGreaterThan(CHAR_STAGES[i - 1].cost?.gold ?? 0);
      expect(CHAR_STAGES[i].statMult).toBeGreaterThan(CHAR_STAGES[i - 1].statMult);
      expect(CHAR_STAGES[i].skillMult).toBeGreaterThan(CHAR_STAGES[i - 1].skillMult);
    }
    // reaching Legendary costs 500,000,000,000 G in all (1 : 5 : 20 : 80; gold prices ×1000)
    expect(CHAR_STAGES.reduce((sum, x) => sum + (x.cost?.gold ?? 0), 0)).toBe(500_000_000_000);
    for (const c of CHARACTERS) {
      expect(c.evoNames?.length).toBe(4);
      expect(c.evoUlt?.key).toBe('R');
    }
  });

  it('5 copies (250 shards) + gold raise one stage; it needs both', () => {
    let s = rich(COPY_SHARDS * EVOLVE_COPIES - 1);
    expect(charCopies(s, 'mage')).toBe(4);
    expect(canEvolve(s, 'mage').ok).toBe(false);
    expect(() => run(s, (d, c) => evolveCharacter(d, c, 'mage'))).toThrow('5명');
    s = produce(s, (d) => void (d.charShards.mage += 1 + 7));
    const gold0 = s.player.gold;
    const r = run(s, (d, c) => evolveCharacter(d, c, 'mage'));
    expect(r.s.charStage.mage).toBe(1);
    expect(r.s.charShards.mage).toBe(7);
    expect(r.s.player.gold).toBe(gold0 - CHAR_STAGES[1].cost!.gold);
    // no gold → refused
    const poor = produce(rich(250), (d) => void (d.player.gold = 10));
    expect(() => run(poor, (d, c) => evolveCharacter(d, c, 'mage'))).toThrow('골드');
    // not owned → refused
    const none = produce(createNewGame('t'), (d) => void (d.charShards = { mage: 999 }));
    expect(canEvolve(none, 'mage').ok).toBe(false);
  });

  it('stops at Legendary', () => {
    let s = rich(COPY_SHARDS * EVOLVE_COPIES * 5);
    for (let i = 0; i < STAGE_MAX; i++) s = run(s, (d, c) => evolveCharacter(d, c, 'pyro')).s;
    expect(s.charStage.pyro).toBe(STAGE_MAX);
    expect(() => run(s, (d, c) => evolveCharacter(d, c, 'pyro'))).toThrow('Legendary');
  });

  it('each stage makes the character stronger, and 진화 swaps R for the evolved ultimate', () => {
    const at = (stage: number) => deriveStats(produce(rich(0, stage), (d) => void (d.player.activeCharacter = 'swordsman')));
    let prev = at(0);
    for (let st = 1; st <= STAGE_MAX; st++) {
      const cur = at(st);
      expect(cur.maxHp, `stage ${st}`).toBeGreaterThan(prev.maxHp);
      expect(cur.atk).toBeGreaterThan(prev.atk);
      prev = cur;
    }
    const sw = getCharacter('swordsman');
    expect(stageSkills(sw, 1).find((x) => x.key === 'R')!.id).toBe('sw_r');
    expect(stageSkills(sw, 2).find((x) => x.key === 'R')!.id).toBe('sw_r2');
    expect(activeSkills('swordsman', 3).find((x) => x.key === 'R')!.name).toBe(sw.evoUlt!.name);
    expect(stageBonus(4)).toMatchObject({ crit: 5, mpSave: 10, typeDmg: 20, lifesteal: 5, dmg: 45, dmgReduce: 15 });
  });

  it('a Legendary ultimate out-damages the base one', () => {
    const dmg = (stage: number) => {
      const s = produce(rich(0, stage), (d) => void (d.player.activeCharacter = 'mage'));
      const b = battle(s);
      const r = activeSkills('mage', stage).find((x) => x.key === 'R')!;
      const res = resolveTurn({ ...b, player: { ...b.player, mp: 1e7, maxMp: 1e7 } }, { type: 'skill', skillId: r.id }, seeded(4));
      return res.events.reduce((a, e) => a + (e.k === 'pAttack' ? e.dmg : 0), 0);
    };
    expect(dmg(4)).toBeGreaterThan(dmg(0) * 3);
  });

  it('old saves without charStage normalize to stage 0; bad values are clamped', () => {
    const raw = JSON.parse(JSON.stringify(createNewGame('t')));
    delete raw.charStage;
    expect(normalizeState(raw).charStage).toEqual({});
    raw.charStage = { mage: 99, pyro: -3, toxin: 'x' };
    expect(normalizeState(raw).charStage).toEqual({ mage: 4, pyro: 0, toxin: 0 });
  });

  it('the summon gives copies to owned heroes until every evolution is covered', () => {
    const s = rich(0, 0);
    expect(charSummonPool(s).ids.sort()).toEqual([...ALL].sort());
    // everyone Legendary → nothing more to gather
    const done = rich(0, STAGE_MAX);
    expect(charSummonPool(done).ids).toEqual([]);
    expect(() => run(done, (d, c) => charGachaPull(d, c, 1))).toThrow('진화');
    // locked heroes short of 50 come first
    const fresh = produce(createNewGame('t'), (d) => void (d.player.gold = 1e7));
    expect(charSummonPool(fresh).ids).not.toContain('swordsman');
  });
});

describe('chaos witch fusion', () => {
  it('needs five different Legendary heroes', () => {
    const s = produce(rich(0, STAGE_MAX), (d) => void (d.charStage.toxin = 3));
    expect(witchFusionStatus(s).ready).toBe(false);
    expect(witchFusionStatus(s).legendary).toBe(4);
    expect(() => run(s, (d, c) => fuseWitch(d, c))).toThrow('Legendary');
  });

  it('fuses the five into the witch; spare shards become gold', () => {
    const s = rich(30, STAGE_MAX);
    const gold0 = s.player.gold;
    const r = run(s, (d, c) => fuseWitch(d, c));
    expect(r.s.ownedCharacters).toEqual([WITCH.id]);
    expect(r.s.player.activeCharacter).toBe(WITCH.id);
    expect(r.out.spare).toBe(150);
    expect(r.s.player.gold).toBeGreaterThan(gold0);
    for (const id of ALL) {
      expect(r.s.charShards[id]).toBeUndefined();
      expect(r.s.charStage[id]).toBeUndefined();
    }
    expect(() => run(r.s, (d, c) => fuseWitch(d, c))).toThrow('이미');
    // the save stays valid: no starter is forced back in
    const n = normalizeState(JSON.parse(JSON.stringify(r.s)));
    expect(n.ownedCharacters).toEqual([WITCH.id]);
    expect(n.player.activeCharacter).toBe(WITCH.id);
  });

  it('the witch is far stronger than a Legendary hero', () => {
    const leg = deriveStats(produce(rich(0, STAGE_MAX), (d) => void (d.player.activeCharacter = 'mage')));
    const w = deriveStats(run(rich(0, STAGE_MAX), (d, c) => fuseWitch(d, c)).s);
    expect(w.maxHp).toBeGreaterThan(leg.maxHp);
    expect(w.matk).toBeGreaterThan(leg.matk);
  });

  it('after the fusion the summon offers the five forms; 500 shards unlock one', () => {
    let s = run(rich(0, STAGE_MAX), (d, c) => fuseWitch(d, c)).s;
    expect(charSummonPool(s).ids.sort()).toEqual([...FORM_IDS].sort());
    const r = run(s, (d, c) => charGachaPull(d, c, 10));
    expect(r.out.every((x) => FORM_IDS.includes(x.charId) && x.need === FORM_SHARDS)).toBe(true);
    s = r.s;
    // heroes can no longer be unlocked, forms need the full 500
    expect(() => run(produce(s, (d) => void (d.charShards.mage = 60)), (d, c) => unlockCharacter(d, c, 'mage'))).toThrow();
    const id = r.out[0].charId;
    expect(() => run(s, (d, c) => unlockCharacter(d, c, id))).toThrow('조각이 부족');
    s = produce(s, (d) => void (d.charShards[id] = FORM_SHARDS + 12));
    const gold0 = s.player.gold;
    const u = run(s, (d, c) => unlockCharacter(d, c, id));
    expect(u.s.ownedCharacters).toContain(id);
    expect(u.s.charShards[id]).toBe(0);
    expect(u.s.player.gold).toBe(gold0 + 12 * CHAR_GACHA.leftoverGold * GOLD_INCOME_MULT);
    // all five owned → the banner is complete
    const all = produce(u.s, (d) => void (d.ownedCharacters = [WITCH.id, ...FORM_IDS]));
    expect(charSummonPool(all).done).toContain('변신');
    expect(() => run(all, (d, c) => charGachaPull(d, c, 1))).toThrow('변신');
  });

  it('forms cannot be unlocked without the witch', () => {
    const s = produce(createNewGame('t'), (d) => void (d.charShards = { void: 9999 }));
    expect(() => run(s, (d, c) => unlockCharacter(d, c, 'void'))).toThrow('마녀');
  });
});

describe('witch transformation in battle', () => {
  const witchSave = (forms: string[] = FORM_IDS) => produce(run(rich(0, STAGE_MAX), (d, c) => fuseWitch(d, c)).s, (d) => void d.ownedCharacters.push(...forms));

  it('each form has Q/W/E/R skills with its own new effects', () => {
    for (const f of [WITCH, ...WITCH_FORMS]) {
      expect(f.skills.map((x) => x.key)).toEqual(['Q', 'W', 'E', 'R']);
      for (const sk of f.skills) expect(EPIC_COLORS[sk.fx], sk.fx).toBeDefined();
    }
    for (const c of CHARACTERS) expect(EPIC_COLORS[c.evoUlt!.fx]).toBeDefined();
  });

  it('only unlocked forms are offered; transforming keeps the turn and has no cooldown', () => {
    const s = witchSave(['armor']);
    const b = battle(s);
    expect(b.player.forms).toEqual(['witch', 'armor']);
    expect(canTransform(b, 'void')).toBe(false);
    expect(canTransform(b, 'witch')).toBe(false); // already her
    const r = resolveTurn(b, { type: 'transform', form: 'armor' }, seeded(1));
    expect(r.state.player.charId).toBe('armor');
    expect(r.state.player.atkType).toBe('fire');
    expect(r.state.turn).toBe(b.turn); // free action: no round passed
    expect(r.state.monster.hp).toBe(b.monster.hp);
    expect(r.events.some((e) => e.k === 'pTransform' && e.form === 'armor')).toBe(true);
    expect(r.events.some((e) => e.k === 'mAttack')).toBe(false);
    expect(TRANSFORM.cd).toBe(0);
    expect(r.state.player.cooldowns.transform ?? 0).toBe(0);
    // the form's skills are usable right away
    const q = activeSkills('armor')[0];
    const r2 = resolveTurn(r.state, { type: 'skill', skillId: q.id }, seeded(2));
    expect(r2.events.some((e) => e.k === 'pSkill' && e.fx === 'ar_repulsor')).toBe(true);
    // no cooldown: switch back (or on) right away, as often as you like — still a free action
    expect(canTransform(r2.state, 'witch')).toBe(true);
    expect(canTransform(r.state, 'void')).toBe(false); // not unlocked
    const back = resolveTurn(r.state, { type: 'transform', form: 'witch' }, seeded(1));
    expect(back.state.player.charId).toBe('witch');
    expect(back.state.turn).toBe(b.turn);
    let again = back.state;
    for (let i = 0; i < 6; i++) again = resolveTurn(again, { type: 'transform', form: i % 2 ? 'witch' : 'armor' }, seeded(1)).state;
    expect(again.player.charId).toBe('witch');
    // the +atk buff is refreshed, never stacked
    const tbuffs = again.player.buffs.filter((x) => x.src === 'transform');
    expect(tbuffs.length).toBe(1);
    expect(tbuffs[0]).toMatchObject({ kind: 'atk', pct: TRANSFORM.atkPct, turns: TRANSFORM.turns });
    const unlocked = resolveTurn(r.state, { type: 'transform', form: 'void' }, seeded(1));
    expect(unlocked.state).toBe(r.state);
  });

  it('a non-witch character has no forms', () => {
    const b = battle(rich(0, 0));
    expect(b.player.forms).toEqual([]);
    expect(resolveTurn(b, { type: 'transform', form: 'void' }, seeded(1)).state).toBe(b);
  });

  it('only the Scarlet Witch sets out; the forms are picked by transforming in battle', () => {
    expect(WITCH.name).toBe('Scarlet Witch');
    expect(fullName(WITCH)).toBe('Scarlet Witch');
    const s0 = witchSave(['time', 'doom']);
    expect(s0.player.activeCharacter).toBe('witch');
    expect(() => run(s0, (d, c) => setActiveCharacter(d, c, 'time'))).toThrow('변신 형태는 출전할 수 없어요');
    expect(run(s0, (d, c) => setActiveCharacter(d, c, 'witch')).s.player.activeCharacter).toBe('witch');
    const b = battle(s0);
    expect(b.player.charId).toBe('witch');
    expect(b.player.forms).toEqual(['witch', 'doom', 'time']);
    // switching in battle brings each form's own start-up
    const t = resolveTurn(b, { type: 'transform', form: 'time' }, seeded(1)).state;
    expect(t.player.variants).toBe(1); // Kang arrives with his first variant
    expect(resolveTurn(t, { type: 'transform', form: 'doom' }, seeded(1)).state.player.bots).toBe(1);
    // an old save that set out as a form now sets out as the witch (forms stay owned)
    const old = JSON.parse(JSON.stringify(produce(s0, (d) => void (d.player.activeCharacter = 'doom'))));
    const n = normalizeState(old);
    expect(n.player.activeCharacter).toBe('witch');
    expect(n.ownedCharacters).toEqual(expect.arrayContaining(['witch', 'time', 'doom']));
  });

  it('stun skips the monster; bosses only for one turn', () => {
    const s = witchSave();
    const b = battle(s, 'skeleton_warrior');
    const e = activeSkills('witch')[2];
    const r = resolveTurn({ ...b, player: { ...b.player, mp: 1e7, maxMp: 1e7 } }, { type: 'skill', skillId: e.id }, seeded(3));
    expect(r.events.some((x) => x.k === 'mStun' && !x.skip)).toBe(true);
    expect(r.events.some((x) => x.k === 'mAttack')).toBe(false);
    // time stop on a boss: capped at 1
    const t = resolveTurn(b, { type: 'transform', form: 'time' }, seeded(1)).state;
    const boss = { ...t, player: { ...t.player, mp: 1e7, maxMp: 1e7 }, monster: { ...t.monster, boss: true } };
    const w = activeSkills('time')[1];
    const r2 = resolveTurn(boss, { type: 'skill', skillId: w.id }, seeded(3));
    const st = r2.events.find((x) => x.k === 'mStun' && !x.skip);
    expect(st && st.k === 'mStun' && st.turns).toBe(1);
  });

  it('erasing skills take a share of current HP (much less on bosses)', () => {
    const s = witchSave();
    const t = resolveTurn(battle(s), { type: 'transform', form: 'titan' }, seeded(1)).state;
    const pre = { ...t, player: { ...t.player, mp: 1e7, maxMp: 1e7, stones: 6 } };
    const r = activeSkills('titan')[3];
    const hp0 = pre.monster.hp;
    const norm = resolveTurn(pre, { type: 'skill', skillId: r.id }, seeded(5));
    const cut = (ev: typeof norm) => ev.events.filter((e) => e.k === 'pAttack').pop()!;
    const c1 = cut(norm);
    const boss = resolveTurn({ ...pre, monster: { ...pre.monster, boss: true } }, { type: 'skill', skillId: r.id }, seeded(5));
    const c2 = cut(boss);
    expect(c1.k === 'pAttack' && c1.dmg).toBeGreaterThan(hp0 * 0.3);
    expect(c2.k === 'pAttack' && c2.dmg).toBeLessThan(c1.k === 'pAttack' ? c1.dmg : 0);
  });

  it('time rewind resets the other cooldowns', () => {
    const s = witchSave();
    const t = resolveTurn(battle(s), { type: 'transform', form: 'time' }, seeded(1)).state;
    const [q, w, e] = activeSkills('time');
    const used = { ...t, player: { ...t.player, mp: 1e7, maxMp: 1e7, cooldowns: { ...t.player.cooldowns, [w.id]: 5 } } };
    const r = resolveTurn(used, { type: 'skill', skillId: e.id }, seeded(2));
    expect(r.state.player.cooldowns[w.id] ?? 0).toBe(0);
    expect(r.state.player.cooldowns[e.id]).toBe(e.cd - 1);
    expect(canTransform(r.state, 'witch')).toBe(true); // transforming never waits
    expect(q).toBeDefined();
  });

  it('every witch / form skill resolves without errors', () => {
    const s = witchSave();
    for (const f of [WITCH, ...WITCH_FORMS]) {
      let b = battle(s);
      if (f.id !== 'witch') b = resolveTurn(b, { type: 'transform', form: f.id }, seeded(1)).state;
      for (const sk of f.skills) {
        const r = resolveTurn({ ...b, player: { ...b.player, mp: 1e7, maxMp: 1e7 } }, { type: 'skill', skillId: sk.id }, seeded(7));
        expect(r.events.some((e) => e.k === 'pSkill'), `${f.id} ${sk.key}`).toBe(true);
      }
    }
  });
});

describe('Marvel form traits', () => {
  const save = produce(run(rich(0, STAGE_MAX), (d, c) => fuseWitch(d, c)).s, (d) => void d.ownedCharacters.push(...FORM_IDS));
  /** A battle already in `form`, with endless MP and optional player / monster overrides. */
  const inForm = (form: string, pl: Partial<BattlePlayer> = {}, mon: Partial<BattleState['monster']> = {}): BattleState => {
    let b = battle(save);
    if (form !== 'witch') b = resolveTurn(b, { type: 'transform', form }, seeded(1)).state;
    return { ...b, player: { ...b.player, mp: 1e7, maxMp: 1e7, ...pl }, monster: { ...b.monster, ...mon } };
  };
  const use = (b: BattleState, key: 'Q' | 'W' | 'E' | 'R', rng = seeded(7)) => resolveTurn(b, { type: 'skill', skillId: activeSkills(b.player.charId).find((x) => x.key === key)!.id }, rng);
  const defend = (b: BattleState, rng = seeded(7)) => resolveTurn(b, { type: 'defend' }, rng);
  /** Always the same roll: no misses, no crits, plain monster attacks. */
  const flat = (v = 0.99) => () => v;
  const firstHit = (ev: BattleEvent[]) => {
    const h = ev.find((e) => e.k === 'pAttack');
    return h && h.k === 'pAttack' ? h.dmg : 0;
  };
  const traitEv = (ev: BattleEvent[], kind: string) => ev.filter((e) => e.k === 'trait' && e.kind === kind);
  const follows = (ev: BattleEvent[], kind: string) => ev.filter((e) => e.k === 'followUp' && e.kind === kind);
  const STUN = { stun: 99 };

  it('every form has a trait', () => {
    for (const f of WITCH_FORMS) expect(f.trait?.name, f.id).toBeTruthy();
    expect(WITCH.trait).toBeUndefined();
  });

  it('The Void: comes back once at 50% HP (poison gone), the second death is final', () => {
    const b = inForm('void', { hp: 1, poison: { pct: 50, turns: 3 } });
    const r = defend(b);
    expect(r.state.over).toBeFalsy();
    expect(r.state.player.revived).toBe(true);
    expect(r.state.player.poison).toBeNull();
    expect(r.state.player.hp).toBeGreaterThanOrEqual(Math.round((b.player.maxHp * TRAIT.voidRevivePct) / 100));
    expect(traitEv(r.events, 'revive')).toHaveLength(1);
    const again = defend({ ...r.state, player: { ...r.state.player, hp: 1, poison: { pct: 50, turns: 3 } } });
    expect(again.state.over).toBe('defeat');
    // other forms just die
    expect(defend(inForm('armor', { hp: 1, poison: { pct: 50, turns: 3 } })).state.over).toBe('defeat');
  });

  it('The Void: regenerates 5% HP every round', () => {
    const b = inForm('void', {}, STUN);
    const hp0 = Math.round(b.player.maxHp / 2);
    const r = defend({ ...b, player: { ...b.player, hp: hp0 } });
    expect(r.state.player.hp).toBe(hp0 + Math.round((b.player.maxHp * TRAIT.voidRegenPct) / 100));
    const w = inForm('witch', {}, STUN);
    expect(defend({ ...w, player: { ...w.player, hp: hp0 } }).state.player.hp).toBe(hp0);
  });

  it('The Void: terror weakens and can freeze the monster; Channel the Void hits the frightened harder', () => {
    const b = inForm('void', {}, STUN);
    const w = use(b, 'W');
    expect(w.state.monster.terror).toEqual({ pct: 40, turns: 2 });
    expect(traitEv(w.events, 'terror')).toHaveLength(1);
    // −40% damage taken from a frightened monster
    const strong = inForm('void', {}, { atk: 1e6 });
    const hit = (st: BattleState) => {
      const a = defend(st, flat()).events.find((e) => e.k === 'mAttack');
      return a && a.k === 'mAttack' ? a.dmg : 0;
    };
    const plain = hit(strong);
    const scared = hit({ ...strong, monster: { ...strong.monster, terror: { pct: 40, turns: 3 } } });
    expect(plain).toBeGreaterThan(100);
    expect(scared).toBe(Math.round(plain * 0.6));
    // freezes 25% of the time (bosses half as often)
    const scaredMon = { terror: { pct: 40, turns: 3 } };
    const froze = defend(inForm('void', {}, scaredMon), flat(0.2));
    expect(traitEv(froze.events, 'freeze')).toHaveLength(1);
    expect(froze.events.some((e) => e.k === 'mAttack')).toBe(false);
    expect(traitEv(defend(inForm('void', {}, { ...scaredMon, boss: true }), flat(0.2)).events, 'freeze')).toHaveLength(0);
    // devour: ×1.6 on a frightened monster
    const e1 = firstHit(use(b, 'E', flat()).events);
    const e2 = firstHit(use({ ...b, monster: { ...b.monster, terror: { pct: 40, turns: 3 } } }, 'E', flat()).events);
    expect(e2 / e1).toBeCloseTo(1.6, 1); // rounding of small hits
  });

  it('Iron Man: the arc reactor charges with every action and the Unibeam spends it', () => {
    let b = inForm('armor', {}, STUN);
    expect(b.player.reactor ?? 0).toBe(0);
    b = use(b, 'Q').state;
    expect(b.player.reactor).toBe(TRAIT.reactorGain);
    for (let i = 0; i < 6; i++) b = defend(b).state;
    expect(b.player.reactor).toBe(TRAIT.reactorMax);
    const full = use(b, 'R', flat());
    expect(full.state.player.reactor).toBe(0);
    const empty = use({ ...b, player: { ...b.player, reactor: 0 } }, 'R', flat());
    expect(firstHit(full.events) / firstHit(empty.events)).toBeCloseTo(2, 2);
  });

  it('Iron Man: the nano shield soaks damage first and lasts 3 rounds', () => {
    const b = inForm('armor', {}, STUN);
    const e = use(b, 'E');
    const shield = Math.round(b.player.maxHp * 0.35);
    expect(e.state.player.shield).toBe(shield);
    expect(defend(e.state).state.player.shield).toBe(shield);
    expect(defend(defend(e.state).state).state.player.shield).toBe(0);
    // a big hit: the shield takes its share, the rest goes through
    const atk = Math.round(e.state.player.maxHp * 2); // hits harder than the shield, but not lethal
    const hurt = defend({ ...e.state, player: { ...e.state.player, hp: e.state.player.maxHp }, monster: { ...e.state.monster, stun: 0, atk } }, flat());
    const a = hurt.events.find((x) => x.k === 'mAttack');
    expect(a && a.k === 'mAttack' && a.absorbed).toBe(shield);
    expect(hurt.state.player.shield).toBe(0);
    expect(a && a.k === 'mAttack' && a.dmg).toBeGreaterThan(0);
    expect(hurt.state.player.hp).toBe(e.state.player.maxHp - (a && a.k === 'mAttack' ? a.dmg : 0));
  });

  it('Iron Man: House Party Protocol (JARVIS) marks the monster to take +25% damage', () => {
    const b = inForm('armor', {}, STUN);
    const w = use(b, 'W');
    expect(w.state.monster.mark).toEqual({ pct: 25, turns: 2 });
    const q1 = firstHit(use(b, 'Q', flat()).events);
    const q2 = firstHit(use({ ...b, monster: { ...b.monster, mark: { pct: 25, turns: 3 } } }, 'Q', flat()).events);
    expect(q2 / q1).toBeCloseTo(1.25, 2);
  });

  it('Doctor Doom: Doombots arrive, fire after every action and take hits for him', () => {
    const b = inForm('doom', {}, STUN);
    expect(b.player.bots).toBe(1);
    const w = use(b, 'W');
    expect(w.state.player.bots).toBe(TRAIT.botsMax);
    expect(use(w.state, 'Q').state.player.bots).toBe(TRAIT.botsMax); // capped
    expect(follows(use(w.state, 'Q').events, 'bot')).toHaveLength(3);
    // only while he is Doom
    expect(follows(use({ ...w.state, player: { ...w.state.player, charId: 'witch' } }, 'Q').events, 'bot')).toHaveLength(0);
    // a bot throws itself in front of the attack
    const hit = defend({ ...w.state, monster: { ...w.state.monster, stun: 0, atk: 1e7 } }, flat());
    const a = hit.events.find((x) => x.k === 'mAttack');
    expect(a && a.k === 'mAttack' && a.blocked).toBe(true);
    expect(hit.state.player.hp).toBe(w.state.player.hp);
    expect(hit.state.player.bots).toBe(TRAIT.botsMax - 1);
  });

  it('Doctor Doom: Doom\'s Time sends every bot in to explode; Invocation of Sorcery steals the monster\'s attack', () => {
    const b = inForm('doom', { bots: 3 }, STUN);
    const r = use(b, 'R');
    expect(follows(r.events, 'botBlast')).toHaveLength(3);
    expect(follows(r.events, 'bot')).toHaveLength(0);
    expect(r.state.player.bots).toBe(0);
    const e = use(b, 'E');
    expect(e.state.monster.drain).toEqual({ pct: 35, turns: 2 });
    expect(monsterAtk(e.state.monster)).toBeCloseTo(monsterAtk(b.monster) * 0.65, 5);
    expect(e.state.player.buffs.some((x) => x.kind === 'atk' && x.pct === 35)).toBe(true);
  });

  it('Thanos: skills gather the Infinity Stones in order, each adding a power', () => {
    let b = inForm('titan', {}, STUN);
    expect(b.player.stones ?? 0).toBe(0);
    b = use(b, 'Q').state;
    expect(b.player.stones).toBe(1);
    b = use(b, 'W').state;
    expect(b.player.stones).toBe(3);
    b = use(b, 'E').state;
    expect(b.player.stones).toBe(4);
    b = use(use(b, 'Q').state, 'Q').state;
    b = use(b, 'Q').state;
    expect(b.player.stones).toBe(6); // never more than six
    expect(INFINITY_STONES.map((x) => x.ko)).toEqual(['Power', 'Space', 'Reality', 'Soul', 'Mind', 'Time']);
    const at = (n: number, charId = 'titan') => stoneBonus({ ...b.player, charId, stones: n });
    expect(at(0)).toMatchObject({ n: 0, dmg: 0, dodge: 0, pierce: 0, lifesteal: 0, crit: 0, regen: 0 });
    expect(at(1)).toMatchObject({ dmg: 15, dodge: 0 });
    expect(at(3)).toMatchObject({ dmg: 15, dodge: 15, pierce: 0.15, lifesteal: 0 });
    expect(at(6)).toMatchObject({ n: 6, lifesteal: 8, crit: 15, regen: 4 });
    expect(at(6, 'witch').n).toBe(0); // only in his form
    // the power stone: +15% damage
    const p0 = inForm('titan', {}, STUN);
    const q0 = firstHit(use(p0, 'Q', flat()).events);
    const q1 = firstHit(use({ ...p0, player: { ...p0.player, stones: 1 } }, 'Q', flat()).events);
    expect(q1 / q0).toBeCloseTo(1.15, 2);
    // the time stone: 4% HP every round
    const half = Math.round(p0.player.maxHp / 2);
    expect(defend({ ...p0, player: { ...p0.player, hp: half, stones: 6 } }).state.player.hp).toBe(half + Math.round(p0.player.maxHp * 0.04));
  });

  it('Thanos: the snap erases 8% per stone (50% and double damage with all six) and spends them', () => {
    const b = inForm('titan', {}, STUN);
    const cutOf = (r: ReturnType<typeof use>) => {
      const t = r.events.find((e) => e.k === 'text' && e.text.startsWith('딱.'));
      return t && t.k === 'text' ? Number(/HP (\d+)%/.exec(t.text)![1]) : 0;
    };
    expect(cutOf(use({ ...b, player: { ...b.player, stones: 0 } }, 'R'))).toBe(0);
    expect(cutOf(use({ ...b, player: { ...b.player, stones: 3 } }, 'R'))).toBe(24);
    const six = use({ ...b, player: { ...b.player, stones: 6 } }, 'R', flat());
    expect(cutOf(six)).toBe(50);
    expect(six.state.player.stones).toBe(0);
    expect(traitEv(six.events, 'snap')[0]).toMatchObject({ value: 6 });
    const five = use({ ...b, player: { ...b.player, stones: 5 } }, 'R', flat());
    expect(firstHit(six.events) / firstHit(five.events)).toBeCloseTo((2 * 1.15 * 1) / (1.15 * 1), 0); // ×2 on top
    expect(cutOf(use({ ...b, player: { ...b.player, stones: 6 }, monster: { ...b.monster, boss: true } }, 'R'))).toBe(18);
  });

  it('Kang: a new variant joins every round (up to five) and they all shoot with him', () => {
    let b = inForm('time', {}, STUN);
    expect(b.player.variants).toBe(1);
    b = defend(b).state;
    expect(b.player.variants).toBe(2);
    for (let i = 0; i < 6; i++) b = defend(b).state;
    expect(b.player.variants).toBe(TRAIT.variantsMax);
    expect(follows(use(b, 'Q').events, 'variant')).toHaveLength(TRAIT.variantsMax);
    expect(b.player.hpLog?.length).toBe(3);
  });

  it('Kang: Multiversal War adds 2 hits per variant; foresight dodges about 20% of attacks', () => {
    const b = inForm('time', { variants: 4 }, STUN);
    const r = use(b, 'R');
    const sk = r.events.find((e) => e.k === 'pSkill');
    expect(sk && sk.k === 'pSkill' && sk.hits).toBe(9 + 4 * 2);
    expect(r.events.filter((e) => e.k === 'pAttack')).toHaveLength(17);
    let seen = 0;
    let attacks = 0;
    for (let i = 1; i <= 400; i++) {
      for (const e of defend(inForm('time', {}, { atk: 1 }), seeded(i)).events) {
        if (e.k !== 'mAttack') continue;
        attacks++;
        if (e.foresight) seen++;
      }
    }
    expect(seen / attacks).toBeGreaterThan(0.12);
    expect(seen / attacks).toBeLessThan(0.28);
    for (let i = 1; i <= 50; i++) expect(defend(inForm('doom', { bots: 0 }, { atk: 1 }), seeded(i)).events.some((e) => e.k === 'mAttack' && e.foresight)).toBe(false);
  });

  it('Kang: Reset Charge returns HP to its best of the last 3 rounds (at least +15%)', () => {
    const b = inForm('time', { variants: 0 }, STUN); // no variant shots (their lifesteal would heal too)
    const max = b.player.maxHp;
    const r = use({ ...b, player: { ...b.player, hp: Math.round(max * 0.3), hpLog: [Math.round(max * 0.9), Math.round(max * 0.5), Math.round(max * 0.4)] } }, 'E');
    expect(traitEv(r.events, 'rewind')).toHaveLength(1);
    expect(r.state.player.hp).toBe(Math.round(max * 0.9));
    const low = use({ ...b, player: { ...b.player, hp: Math.round(max * 0.5), hpLog: [] } }, 'E');
    expect(low.state.player.hp).toBe(Math.round(max * 0.5) + Math.round(max * 0.15));
  });
});
