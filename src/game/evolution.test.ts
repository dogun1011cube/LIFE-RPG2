import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createNewGame, normalizeState } from './state';
import { makeCtx } from './core';
import type { Ctx } from './core';
import { seeded } from './rng';
import type { GameState } from './types';
import { CHARACTERS, FORM_IDS, FORM_SHARDS, getCharacter, TRANSFORM, WITCH, WITCH_FORMS } from '../data/characters';
import { CHAR_STAGES, COPY_SHARDS, EVOLVE_COPIES, STAGE_MAX, stageBonus, stageSkills } from '../data/evolution';
import { canEvolve, charBattleOpts, charCopies, charSummonPool, evolveCharacter, fuseWitch, witchFusionStatus } from './evolution';
import { charGachaPull, unlockCharacter } from './pets';
import { activeSkills, canTransform, createBattle, resolveTurn, spawnMonster } from './battle';
import type { BattleState } from './battle';
import { deriveStats } from './progression';
import { setActiveCharacter } from './inventory';
import { CHAR_GACHA } from '../data/pets';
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
    d.player.gold = 5_000_000_000;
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
    // reaching Legendary costs 500,000,000 G in all (1 : 5 : 20 : 80)
    expect(CHAR_STAGES.reduce((sum, x) => sum + (x.cost?.gold ?? 0), 0)).toBe(500_000_000);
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
    expect(u.s.player.gold).toBe(gold0 + 12 * CHAR_GACHA.leftoverGold);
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

  it('only unlocked forms are offered; transforming keeps the turn and goes on cooldown', () => {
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
    expect(r.state.player.cooldowns.transform).toBe(TRANSFORM.cd);
    // the form's skills are usable right away
    const q = activeSkills('armor')[0];
    const r2 = resolveTurn(r.state, { type: 'skill', skillId: q.id }, seeded(2));
    expect(r2.events.some((e) => e.k === 'pSkill' && e.fx === 'ar_repulsor')).toBe(true);
    // can't switch back until the cooldown has run out
    expect(canTransform(r2.state, 'witch')).toBe(false);
    const locked = resolveTurn(r.state, { type: 'transform', form: 'void' }, seeded(1));
    expect(locked.state).toBe(r.state);
  });

  it('a non-witch character has no forms', () => {
    const b = battle(rich(0, 0));
    expect(b.player.forms).toEqual([]);
    expect(resolveTurn(b, { type: 'transform', form: 'void' }, seeded(1)).state).toBe(b);
  });

  it('the starting form can be chosen outside battle', () => {
    const s = run(witchSave(['time']), (d, c) => setActiveCharacter(d, c, 'time')).s;
    const b = battle(s);
    expect(b.player.charId).toBe('time');
    expect(b.player.forms).toContain('witch');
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
    const pre = { ...t, player: { ...t.player, mp: 1e7, maxMp: 1e7 } };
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
    expect(r.state.player.cooldowns.transform).toBeGreaterThan(0); // transform is not reset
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
