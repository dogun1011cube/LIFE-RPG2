import { ITEMS } from '../data/items';
import type { PetKind, PetRarity } from '../data/pets';
import { CHAR_GACHA, ELEMENTAL_PETS, nextPetRarity, PET_FUSIONS, PET_GACHA, PET_MERGE_COUNT, PET_ORDER, PET_RARITIES, PET_RARITY_INFO, PETS } from '../data/pets';
import type { Ctx } from './core';
import { GameError, gainGold, plain, removeEntry, sfx, spendGold, toast } from './core';
import { CHARACTERS, getCharacter } from '../data/characters';
import { pick, uid as makeUid, weighted } from './rng';
import type { GachaRecord, GameState, PetEntry, Rarity } from './types';
import { RARITIES } from './types';
import { AWAKEN_MIN_RARITY, AWAKEN_STONE } from '../data/gems';

// ─────────────────────────────────────────────────────────────
// Pets: ownership, active pet, 3→1 merging, Secret fusions,
// and the two new summon banners (pets, characters).
// ─────────────────────────────────────────────────────────────

export function petLabel(p: Pick<PetEntry, 'kind' | 'rarity'>) {
  return `${PET_RARITY_INFO[p.rarity].ko} ${PETS[p.kind].name}`;
}

export function addPet(s: GameState, ctx: Ctx | null, kind: PetKind, rarity: PetRarity, awakened = false): PetEntry {
  const pet: PetEntry = { uid: makeUid('pet'), kind, rarity, obtainedAt: ctx?.now ?? Date.now() };
  if (awakened) pet.awakened = true;
  s.pets.push(pet);
  // the first pet joins right away
  if (!s.player.activePet) s.player.activePet = pet.uid;
  return pet;
}

export function activePet(s: GameState): PetEntry | null {
  return s.pets.find((p) => p.uid === s.player.activePet) ?? null;
}

export function setActivePet(s: GameState, ctx: Ctx, uid: string | null) {
  if (uid && !s.pets.some((p) => p.uid === uid)) throw new GameError('펫을 찾을 수 없습니다.');
  s.player.activePet = uid;
  if (uid) {
    const p = s.pets.find((x) => x.uid === uid)!;
    toast(ctx, 'info', 'PET', `${petLabel(p)}이(가) 함께합니다!`);
    sfx(ctx, 'confirm');
  }
}

export function togglePetLock(s: GameState, ctx: Ctx, uid: string) {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  p.locked = !p.locked;
  sfx(ctx, 'click');
}

// ── Awakening (각성) ─────────────────────────────────────────
/** Why this pet can't be awakened right now (null = it can). */
export function awakenBlocker(s: GameState, p: PetEntry): string | null {
  if (p.awakened) return '이미 각성한 펫이에요.';
  if (PET_RARITIES.indexOf(p.rarity) < PET_RARITIES.indexOf(AWAKEN_MIN_RARITY)) return `${PET_RARITY_INFO[AWAKEN_MIN_RARITY].ko} 등급 이상 펫만 각성할 수 있어요. (합성으로 등급을 올리세요)`;
  if (!s.inventory.some((e) => e.itemId === AWAKEN_STONE)) return '각성석이 없어요. 상점 → GEMS에서 보석으로 살 수 있어요.';
  return null;
}

/** Spends one awakening stone: the pet uses its awakening skill in battle from now on. */
export function awakenPet(s: GameState, ctx: Ctx, uid: string): PetEntry {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  const why = awakenBlocker(s, p);
  if (why) throw new GameError(why);
  removeEntry(s, s.inventory.find((e) => e.itemId === AWAKEN_STONE)!.uid, 1);
  p.awakened = true;
  s.stats.petsAwakened += 1;
  s.stats.itemsUsed += 1;
  toast(ctx, 'item', 'AWAKENING!', `${petLabel(p)} 각성! 각성 스킬: ${PETS[p.kind].awaken.name}`);
  sfx(ctx, 'gachaLegend');
  return p;
}

/** Pets that may be used as merge / fusion material (not active, not locked). */
export function petMaterials(s: GameState): PetEntry[] {
  return s.pets.filter((p) => p.uid !== s.player.activePet && !p.locked);
}

export interface PetMergeCheck {
  ok: boolean;
  reason?: string;
  kind?: PetKind;
  from?: PetRarity;
  to?: PetRarity;
}

export function checkPetMerge(s: GameState, uids: string[]): PetMergeCheck {
  if (uids.length !== PET_MERGE_COUNT || new Set(uids).size !== PET_MERGE_COUNT) return { ok: false, reason: `같은 정령·같은 등급 펫 ${PET_MERGE_COUNT}마리를 골라 주세요.` };
  const pets = uids.map((u) => s.pets.find((p) => p.uid === u));
  if (pets.some((p) => !p)) return { ok: false, reason: '펫을 찾을 수 없습니다.' };
  if (pets.some((p) => p!.uid === s.player.activePet)) return { ok: false, reason: '함께하는 중인 펫은 합성할 수 없어요. (다른 펫을 먼저 출전시키세요)' };
  if (pets.some((p) => p!.locked)) return { ok: false, reason: '잠긴 펫은 합성할 수 없어요.' };
  const { kind, rarity } = pets[0]!;
  if (pets.some((p) => p!.kind !== kind || p!.rarity !== rarity)) return { ok: false, reason: '같은 정령, 같은 등급끼리만 합성할 수 있어요.' };
  const to = nextPetRarity(rarity, kind);
  if (!to)
    return {
      ok: false,
      reason: PETS[kind].secret ? `${PET_RARITY_INFO[rarity].ko}는 ${PETS[kind].name}의 최고 등급이에요.` : `${PET_RARITY_INFO[rarity].ko}는 정령의 최고 등급이에요. (천사·악마는 신화 정령 융합으로)`,
    };
  return { ok: true, kind, from: rarity, to };
}

/** 3 same pets → 1 pet of the next grade. Returns the new pet. */
export function mergePets(s: GameState, ctx: Ctx, uids: string[]): PetEntry {
  const chk = checkPetMerge(s, uids);
  if (!chk.ok) throw new GameError(chk.reason);
  const awakened = s.pets.some((p) => uids.includes(p.uid) && p.awakened);
  s.pets = s.pets.filter((p) => !uids.includes(p.uid));
  const pet = addPet(s, ctx, chk.kind!, chk.to!, awakened);
  s.stats.petMerges += 1;
  toast(ctx, 'item', 'PET MERGE!', `${PETS[chk.kind!].name} ${PET_RARITY_INFO[chk.from!].ko} ×3 → ${PET_RARITY_INFO[chk.to!].ko}`);
  sfx(ctx, PET_RARITIES.indexOf(chk.to!) >= 4 ? 'gachaLegend' : 'gachaRare');
  return pet;
}

/**
 * Merge picks for a selected pet: the pet itself (when it can be material), then
 * the others of its kind and grade — non-awakened ones first, so awakening stones
 * aren't merged away.
 */
export function mergePickFor(s: GameState, sel: PetEntry): PetEntry[] {
  const same = petMaterials(s).filter((p) => p.kind === sel.kind && p.rarity === sel.rarity);
  const self = same.filter((p) => p.uid === sel.uid);
  const rest = same.filter((p) => p.uid !== sel.uid).sort((a, b) => Number(!!a.awakened) - Number(!!b.awakened));
  return [...self, ...rest];
}

/** Mergeable pets grouped by "kind|rarity" (array order kept). Awakened pets are merged by hand only. */
function petBuckets(pets: PetEntry[], active: string | null) {
  const m = new Map<string, PetEntry[]>();
  for (const p of pets) {
    if (p.uid === active || p.locked || p.awakened) continue;
    const k = p.kind + '|' + p.rarity;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(p);
  }
  return m;
}

/** Trios that "merge all" would merge right now (results up to `upTo`, no chaining). */
export function mergeAllTrios(s: GameState, upTo: PetRarity = 'mythic'): number {
  const buckets = petBuckets(plain(s.pets), s.player.activePet);
  let n = 0;
  for (const r of PET_RARITIES)
    for (const k of PET_ORDER) {
      const to = nextPetRarity(r, k);
      if (to && PET_RARITIES.indexOf(to) <= PET_RARITIES.indexOf(upTo)) n += Math.floor((buckets.get(k + '|' + r)?.length ?? 0) / PET_MERGE_COUNT);
    }
  return n;
}

/**
 * Merges every available trio, lowest grades first (chains upward), making pets
 * up to `upTo` — by default Mythic, so Mythic spirits stay for the Secret fusion
 * and Angels / Devils are only merged by hand. Returns the new pets.
 */
export function mergeAllPets(s: GameState, ctx: Ctx, upTo: PetRarity = 'mythic'): PetEntry[] {
  // Plain copy + buckets: one pass per grade instead of rescanning every pet for
  // every merge. Lower grades go first, so new pets chain upward in the same run.
  const pets = plain(s.pets).slice();
  const buckets = petBuckets(pets, s.player.activePet);
  const used = new Set<string>();
  const made: PetEntry[] = [];
  const cap = PET_RARITIES.indexOf(upTo);
  for (const r of PET_RARITIES) {
    for (const k of PET_ORDER) {
      const to = nextPetRarity(r, k);
      if (!to || PET_RARITIES.indexOf(to) > cap) continue;
      const list = buckets.get(k + '|' + r) ?? [];
      for (let i = 0; i + PET_MERGE_COUNT <= list.length; i += PET_MERGE_COUNT) {
        for (const p of list.slice(i, i + PET_MERGE_COUNT)) used.add(p.uid);
        const pet: PetEntry = { uid: makeUid('pet'), kind: k, rarity: to, obtainedAt: ctx.now };
        pets.push(pet);
        made.push(pet);
        const key = k + '|' + to;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(pet);
      }
    }
  }
  if (!made.length) throw new GameError('합성할 수 있는 펫 3마리 묶음이 없어요.');
  s.pets = pets.filter((p) => !used.has(p.uid));
  s.stats.petMerges += made.length;
  const bestOf = (list: PetEntry[]) => list.reduce<PetEntry | null>((b, p) => (!b || PET_RARITIES.indexOf(p.rarity) > PET_RARITIES.indexOf(b.rarity) ? p : b), null);
  const best = bestOf(made)!;
  // no pet joined yet → the best new pet joins (like addPet does for the first pet)
  if (!s.player.activePet) s.player.activePet = (bestOf(made.filter((p) => !used.has(p.uid))) ?? s.pets[0])?.uid ?? null;
  toast(ctx, 'item', `PET MERGE ×${made.length}`, `최고 ${PET_RARITY_INFO[best.rarity].ko} ${PETS[best.kind].name}`);
  sfx(ctx, PET_RARITIES.indexOf(best.rarity) >= 4 ? 'gachaLegend' : 'gachaRare');
  return made;
}

/** Mythic pets that a Secret fusion would use (one per required spirit), or null if missing. */
export function fusionMaterials(s: GameState, result: PetKind): PetEntry[] | null {
  const f = PET_FUSIONS.find((x) => x.result === result);
  if (!f) return null;
  const mats = petMaterials(s);
  // non-awakened first (an awakened spirit still works and passes its awakening on)
  const picked = f.needs.map((k) => mats.find((p) => p.kind === k && p.rarity === 'mythic' && !p.awakened) ?? mats.find((p) => p.kind === k && p.rarity === 'mythic'));
  return picked.every(Boolean) ? (picked as PetEntry[]) : null;
}

/** Mythic Undine + Bell + Licht → Angel, Mythic Salamander + Yami + Zagred → Devil (Secret). */
export function fusePets(s: GameState, ctx: Ctx, result: PetKind): PetEntry {
  const mats = fusionMaterials(s, result);
  const f = PET_FUSIONS.find((x) => x.result === result);
  if (!f) throw new GameError('융합할 수 없는 펫입니다.');
  if (!mats) throw new GameError(`신화 등급 ${f.needs.map((k) => PETS[k].name).join(' · ')}이(가) 한 마리씩 필요해요. (출전·잠금 중인 펫 제외)`);
  const ids = mats.map((p) => p.uid);
  s.pets = s.pets.filter((p) => !ids.includes(p.uid));
  const pet = addPet(s, ctx, result, 'secret', mats.some((p) => p.awakened));
  s.stats.petMerges += 1;
  toast(ctx, 'item', 'SECRET FUSION!!', `${PETS[result].name} 강림! (${f.needs.map((k) => PETS[k].name).join(' + ')})`);
  sfx(ctx, 'gachaLegend');
  return pet;
}

// ── Pet summon ───────────────────────────────────────────────
export interface PetPullResult {
  kind: PetKind;
  rarity: PetRarity;
  uid: string;
  pity?: boolean;
}

export function petGachaPull(s: GameState, ctx: Ctx, count: 1 | 10): PetPullResult[] {
  spendGold(s, count === 10 ? PET_GACHA.multi : PET_GACHA.single);
  const out: PetPullResult[] = [];
  for (let i = 0; i < count; i++) {
    let rarity: Rarity = weighted(ctx.rng, PET_GACHA.rates);
    let pity = false;
    if (s.gacha.petPity + 1 >= PET_GACHA.pity && RARITIES.indexOf(rarity) < RARITIES.indexOf('epic')) {
      rarity = 'epic';
      pity = true;
    }
    // 10-pull: at least one Rare or better
    if (count === 10 && i === 9 && !out.some((r) => PET_RARITIES.indexOf(r.rarity) >= 2) && RARITIES.indexOf(rarity) < 2) rarity = 'rare';
    if (RARITIES.indexOf(rarity) >= RARITIES.indexOf('epic')) s.gacha.petPity = 0;
    else s.gacha.petPity += 1;
    const kind = pick(ctx.rng, ELEMENTAL_PETS);
    const pet = addPet(s, ctx, kind, rarity);
    const rec: GachaRecord = { at: ctx.now, itemId: 'pet:' + kind, rarity, banner: 'pet' };
    s.gacha.history.unshift(rec);
    out.push({ kind, rarity, uid: pet.uid, pity });
  }
  s.gacha.history = s.gacha.history.slice(0, 200);
  s.gacha.petPulls += count;
  s.gacha.pulls += count;
  s.day.gachaPulls += count;
  return out;
}

// ── Character summon (shards) ────────────────────────────────
export interface CharPullResult {
  charId: string;
  /** Shards gained by this pull. */
  shards: number;
  /** Shards of this character after the pull. */
  total: number;
  /** The character can now be unlocked (50+ shards). */
  ready: boolean;
}

/** Characters (ids) the player does not own yet, in roster order. */
export function lockedCharacters(s: GameState): string[] {
  return CHARACTERS.filter((c) => !s.ownedCharacters.includes(c.id)).map((c) => c.id);
}

/** Kept for older call sites: items of characters the player does not own. */
export function unownedCharacters(s: GameState) {
  return ITEMS.filter((i) => i.category === 'character' && i.character && !s.ownedCharacters.includes(i.character));
}

export function charShards(s: GameState, id: string) {
  return s.charShards?.[id] ?? 0;
}

/** Grade used for the summon animation / stars of a shard roll. */
export function shardRollRarity(n: number): Rarity {
  return n >= 20 ? 'mythic' : n >= 10 ? 'legendary' : n >= 7 ? 'epic' : n >= 4 ? 'rare' : 'uncommon';
}

export function charGachaPull(s: GameState, ctx: Ctx, count: 1 | 10): CharPullResult[] {
  if (!lockedCharacters(s).length) throw new GameError('이미 모든 캐릭터를 보유하고 있어요!');
  spendGold(s, count === 10 ? CHAR_GACHA.multi : CHAR_GACHA.single);
  if (!s.charShards) s.charShards = {};
  const out: CharPullResult[] = [];
  for (let i = 0; i < count; i++) {
    // characters still short of 50 shards come first; once every locked one is ready, shards keep stacking
    const locked = lockedCharacters(s);
    const short = locked.filter((id) => charShards(s, id) < CHAR_GACHA.shardsToUnlock);
    const charId = pick(ctx.rng, short.length ? short : locked);
    let shards = weighted(ctx.rng, CHAR_GACHA.shardRolls);
    if (count === 10 && i === count - 1 && !out.some((r) => r.shards >= CHAR_GACHA.multiGuarantee) && shards < CHAR_GACHA.multiGuarantee) shards = CHAR_GACHA.multiGuarantee;
    const before = charShards(s, charId);
    s.charShards[charId] = before + shards;
    const total = s.charShards[charId];
    const ready = total >= CHAR_GACHA.shardsToUnlock;
    if (ready && before < CHAR_GACHA.shardsToUnlock) toast(ctx, 'item', '캐릭터 해금 가능!', `${getCharacter(charId).title} ${getCharacter(charId).name} 조각 ${total}/${CHAR_GACHA.shardsToUnlock}`);
    s.gacha.history.unshift({ at: ctx.now, itemId: 'shard:' + charId, rarity: shardRollRarity(shards), banner: 'char' });
    out.push({ charId, shards, total, ready });
  }
  s.gacha.history = s.gacha.history.slice(0, 200);
  s.gacha.charPulls += count;
  s.gacha.pulls += count;
  s.day.gachaPulls += count;
  return out;
}

/** Spends 50 shards to unlock a character; shards above 50 turn into gold. */
export function unlockCharacter(s: GameState, ctx: Ctx, charId: string) {
  const ch = getCharacter(charId);
  if (s.ownedCharacters.includes(charId)) throw new GameError('이미 보유한 캐릭터입니다.');
  const have = charShards(s, charId);
  if (have < CHAR_GACHA.shardsToUnlock) throw new GameError(`조각이 부족해요. (${have}/${CHAR_GACHA.shardsToUnlock})`);
  const leftover = have - CHAR_GACHA.shardsToUnlock;
  s.charShards[charId] = 0;
  s.ownedCharacters.push(charId);
  const itemId = ITEMS.find((i) => i.character === charId)?.id;
  if (itemId && !s.discovered.includes(itemId)) s.discovered.push(itemId);
  let refund = 0;
  if (leftover > 0) refund = gainGold(s, leftover * CHAR_GACHA.leftoverGold);
  toast(ctx, 'item', 'NEW CHARACTER!', `${ch.title} ${ch.name} 해금!${refund ? ` (남은 조각 ${leftover}개 → ${refund} G)` : ''}`);
  sfx(ctx, 'gachaLegend');
  return { leftover, refund };
}
