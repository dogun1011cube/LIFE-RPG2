import { CHARACTERS, FORM_IDS, FORM_SHARDS, fullName, getCharacter, WITCH } from '../data/characters';
import { CHAR_STAGES, COPY_SHARDS, EVOLVE_COPIES, STAGE_MAX, stageInfo, stageTitle } from '../data/evolution';
import { CHAR_GACHA } from '../data/pets';
import type { Ctx } from './core';
import { GameError, gainGold, spendGold, sfx, toast } from './core';
import { charStageOf } from './progression';
import type { CharBattleOpts } from './battle';
import type { GameState } from './types';

// ─────────────────────────────────────────────────────────────
// Character evolution + the chaos-witch fusion.
// ─────────────────────────────────────────────────────────────

export function hasWitch(s: GameState) {
  return s.ownedCharacters.includes(WITCH.id);
}

/** Copies (복제본) of an owned base character: every 50 shards after it was unlocked. */
export function charCopies(s: GameState, id: string) {
  return Math.floor((s.charShards?.[id] ?? 0) / COPY_SHARDS);
}

export function canEvolve(s: GameState, id: string): { ok: boolean; reason?: string } {
  const ch = getCharacter(id);
  if ((ch.tier ?? 'base') !== 'base' || ch.id !== id) return { ok: false, reason: '진화할 수 없는 캐릭터입니다.' };
  if (!s.ownedCharacters.includes(id)) return { ok: false, reason: '먼저 캐릭터를 해금하세요.' };
  const stage = charStageOf(s, id);
  if (stage >= STAGE_MAX) return { ok: false, reason: '이미 Legendary 단계입니다.' };
  const next = CHAR_STAGES[stage + 1];
  const copies = charCopies(s, id);
  if (copies < next.cost!.copies) return { ok: false, reason: `같은 캐릭터가 ${next.cost!.copies}명 필요해요. (${copies}/${next.cost!.copies})` };
  if (s.player.gold < next.cost!.gold) return { ok: false, reason: `골드가 부족해요. (${next.cost!.gold.toLocaleString()} G)` };
  return { ok: true };
}

/** 5 copies + gold → one stage up (기본 → 각성 → 진화 → 초월 → Legendary). */
export function evolveCharacter(s: GameState, ctx: Ctx, id: string) {
  const chk = canEvolve(s, id);
  if (!chk.ok) throw new GameError(chk.reason!);
  const ch = getCharacter(id);
  const stage = charStageOf(s, id);
  const next = CHAR_STAGES[stage + 1];
  spendGold(s, next.cost!.gold);
  s.charShards[id] = (s.charShards[id] ?? 0) - next.cost!.copies * COPY_SHARDS;
  if (!s.charStage) s.charStage = {};
  s.charStage[id] = stage + 1;
  toast(ctx, 'item', `${next.ko.toUpperCase()}!`, `${ch.name} → ${stageTitle(ch, stage + 1)} (${next.ko})`);
  sfx(ctx, 'gachaLegend');
  return { id, stage: stage + 1 };
}

/** The five base characters, all at Legendary, ready to fuse. */
export function witchFusionStatus(s: GameState) {
  const parts = CHARACTERS.map((c) => ({ id: c.id, owned: s.ownedCharacters.includes(c.id), stage: charStageOf(s, c.id) }));
  const ready = !hasWitch(s) && parts.every((p) => p.owned && p.stage >= STAGE_MAX);
  return { parts, ready, done: hasWitch(s), legendary: parts.filter((p) => p.owned && p.stage >= STAGE_MAX).length };
}

/**
 * Five different Legendary characters → the chaos witch. The five merge into her
 * (they leave the roster); spare shards turn into gold.
 */
export function fuseWitch(s: GameState, ctx: Ctx) {
  const st = witchFusionStatus(s);
  if (st.done) throw new GameError('이미 혼돈의 마녀가 깨어났어요.');
  if (!st.ready) throw new GameError(`다섯 캐릭터 모두 Legendary 단계여야 해요. (${st.legendary}/5)`);
  let spare = 0;
  for (const c of CHARACTERS) {
    spare += s.charShards?.[c.id] ?? 0;
    delete s.charShards[c.id];
    delete s.charStage[c.id];
  }
  s.ownedCharacters = [...s.ownedCharacters.filter((id) => !CHARACTERS.some((c) => c.id === id)), WITCH.id];
  s.player.activeCharacter = WITCH.id;
  const refund = spare > 0 ? gainGold(s, spare * CHAR_GACHA.leftoverGold) : 0;
  toast(ctx, 'item', '혼돈의 마녀 강림!', `${fullName(WITCH)}${refund ? ` (남은 조각 ${spare}개 → ${refund.toLocaleString()} G)` : ''}`);
  sfx(ctx, 'gachaLegend');
  return { refund, spare };
}

/** What the character summon gives shards for right now. */
export function charSummonPool(s: GameState): { ids: string[]; done: string | null } {
  if (hasWitch(s)) {
    const locked = FORM_IDS.filter((id) => !s.ownedCharacters.includes(id));
    const short = locked.filter((id) => (s.charShards?.[id] ?? 0) < FORM_SHARDS);
    if (!locked.length) return { ids: [], done: '혼돈의 마녀의 모든 변신 형태를 해금했어요!' };
    return { ids: short.length ? short : locked, done: null };
  }
  const shards = (id: string) => s.charShards?.[id] ?? 0;
  const locked = CHARACTERS.filter((c) => !s.ownedCharacters.includes(c.id)).map((c) => c.id);
  const shortLocked = locked.filter((id) => shards(id) < CHAR_GACHA.shardsToUnlock);
  if (shortLocked.length) return { ids: shortLocked, done: null };
  // shards still needed for every remaining evolution (copies)
  const need = (id: string) => {
    const stage = s.ownedCharacters.includes(id) ? charStageOf(s, id) : 0;
    const base = s.ownedCharacters.includes(id) ? 0 : CHAR_GACHA.shardsToUnlock;
    return base + (STAGE_MAX - stage) * EVOLVE_COPIES * COPY_SHARDS - shards(id);
  };
  const hungry = CHARACTERS.map((c) => c.id).filter((id) => need(id) > 0);
  if (hungry.length) return { ids: hungry, done: null };
  return { ids: [], done: '진화에 필요한 조각을 모두 모았어요! 진화를 진행하세요.' };
}

/** Stage, skills and forms of the active character for a battle. */
export function charBattleOpts(s: GameState): CharBattleOpts {
  const id = s.player.activeCharacter;
  const ch = getCharacter(id);
  const witch = ch.tier === 'witch' || ch.tier === 'form';
  return {
    stage: charStageOf(s, id),
    forms: witch ? [WITCH.id, ...FORM_IDS.filter((f) => s.ownedCharacters.includes(f))] : [],
  };
}

/** Display title of a character for this save (evolution title for base characters). */
export function charTitle(s: GameState, id: string) {
  const ch = getCharacter(id);
  return stageTitle(ch, charStageOf(s, id));
}

export { stageInfo };
