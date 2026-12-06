import { ITEMS } from '../data/items';
import type { PetKind, PetRarity } from '../data/pets';
import { CHAR_GACHA, CREATOR_RARITY, ELEMENTAL_PETS, GOD_DUST, GOD_FUSION, godFusionGathered, isTopPet, nextPetRarity, PET_FUSIONS, PET_GACHA, PET_MERGE_COUNT, PET_ORDER, PET_RARITIES, PET_RARITY_INFO, PETS } from '../data/pets';
import type { Ctx } from './core';
import { GameError, gainGold, plain, removeEntry, sfx, spendGems, spendGold, toast } from './core';
import { CHARACTERS, FORM_SHARDS, fullName, getCharacter, isFormId, WITCH } from '../data/characters';
import { charSummonPool } from './evolution';
import { pick, randInt, uid as makeUid, weighted } from './rng';
import { pushHistory } from './shop';
import { withBulkPremium } from '../data/world';
import type { GachaRecord, GameState, PetEntry, Rarity } from './types';
import { RARITIES } from './types';
import { AWAKEN_MAX, AWAKEN_MIN_RARITY, AWAKEN_STONE, awakenCost, awakenLevel, EMERALD_SUMMON, emeraldsFor, PET_SLOT_MAX } from '../data/gems';

// ─────────────────────────────────────────────────────────────
// Pets: ownership, active pet, 3→1 merging, Secret fusions,
// and the two new summon banners (pets, characters).
// ─────────────────────────────────────────────────────────────

/** "신화 Undine" — the GOD is just "GOD", the World Creator just "세계의 창시자" (one of a kind). */
export function petLabel(p: Pick<PetEntry, 'kind' | 'rarity'>) {
  return isTopPet(p.kind) ? PETS[p.kind].name : `${PET_RARITY_INFO[p.rarity].ko} ${PETS[p.kind].name}`;
}

export function addPet(s: GameState, ctx: Ctx | null, kind: PetKind, rarity: PetRarity, awaken = 0): PetEntry {
  const pet: PetEntry = { uid: makeUid('pet'), kind, rarity, obtainedAt: ctx?.now ?? Date.now() };
  if (awaken > 0) pet.awaken = Math.min(AWAKEN_MAX, awaken);
  s.pets.push(pet);
  // the first pet joins right away
  if (!s.player.activePet) s.player.activePet = pet.uid;
  return pet;
}

export function activePet(s: GameState): PetEntry | null {
  return s.pets.find((p) => p.uid === s.player.activePet) ?? null;
}

/** Extra party slots bought (clamped). */
export function petSlots(s: GameState): number {
  return Math.max(0, Math.min(PET_SLOT_MAX, Math.floor(s.player.petSlots ?? 0) || 0));
}

/** uids of every deployed pet: the active pet, then the extra-slot pets. */
export function deployedUids(s: GameState): string[] {
  const out: string[] = [];
  if (s.player.activePet) out.push(s.player.activePet);
  for (const u of s.player.subPets ?? []) if (!out.includes(u)) out.push(u);
  return out;
}

/** Every deployed pet (active first) — they all fight and give their passives. */
export function deployedPets(s: GameState): PetEntry[] {
  const out: PetEntry[] = [];
  for (const u of deployedUids(s)) {
    const p = s.pets.find((x) => x.uid === u);
    if (p) out.push(p);
  }
  return out;
}

/** Makes `uid` the active (lead) pet. A pet from an extra slot swaps places with the old lead. */
export function setActivePet(s: GameState, ctx: Ctx, uid: string | null) {
  if (uid && !s.pets.some((p) => p.uid === uid)) throw new GameError('펫을 찾을 수 없습니다.');
  const prev = s.player.activePet;
  const subs = s.player.subPets ?? [];
  if (uid && subs.includes(uid)) s.player.subPets = subs.map((u) => (u === uid ? prev : u)).filter((u): u is string => !!u);
  // a new lead: the old lead moves to a free extra slot (if any) instead of leaving the party
  else if (uid && prev && prev !== uid && subs.length < petSlots(s)) s.player.subPets = [...subs, prev];
  s.player.activePet = uid;
  if (uid) {
    const p = s.pets.find((x) => x.uid === uid)!;
    toast(ctx, 'info', 'PET', `${petLabel(p)}이(가) 함께합니다!`);
    sfx(ctx, 'confirm');
  }
}

/** Puts a pet into a free extra party slot (bought with gems). */
export function addSubPet(s: GameState, ctx: Ctx, uid: string) {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  if (deployedUids(s).includes(uid)) throw new GameError('이미 출전 중인 펫이에요.');
  if (!s.player.activePet) return setActivePet(s, ctx, uid);
  const subs = s.player.subPets ?? [];
  const slots = petSlots(s);
  if (!slots) throw new GameError('펫 출전 칸이 없어요. 상점 → EMERALD에서 에메랄드로 열 수 있어요.');
  if (subs.length >= slots) throw new GameError(`출전 칸이 모두 찼어요. (${slots + 1}마리) 다른 펫을 먼저 빼 주세요.`);
  s.player.subPets = [...subs, uid];
  toast(ctx, 'info', 'PET PARTY', `${petLabel(p)}도 함께 출전합니다! (${deployedUids(s).length}/${slots + 1})`);
  sfx(ctx, 'confirm');
}

/** Takes a pet out of the party (the lead pet's place goes to the first extra pet). */
export function removeDeployedPet(s: GameState, ctx: Ctx, uid: string) {
  const subs = s.player.subPets ?? [];
  if (s.player.activePet === uid) {
    s.player.activePet = subs[0] ?? null;
    s.player.subPets = subs.slice(1);
  } else if (subs.includes(uid)) {
    s.player.subPets = subs.filter((u) => u !== uid);
  } else throw new GameError('출전 중인 펫이 아니에요.');
  sfx(ctx, 'cancel');
}

export function togglePetLock(s: GameState, ctx: Ctx, uid: string) {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  p.locked = !p.locked;
  sfx(ctx, 'click');
}

// ── Awakening (각성) ─────────────────────────────────────────
function stonesOwned(s: GameState) {
  let n = 0;
  for (const e of s.inventory) if (e.itemId === AWAKEN_STONE) n += e.qty;
  return n;
}

/** Why this pet can't be awakened (one level up) right now (null = it can). */
export function awakenBlocker(s: GameState, p: PetEntry): string | null {
  const lv = awakenLevel(p);
  if (lv >= AWAKEN_MAX) return `이미 최고 각성 단계(${AWAKEN_MAX}단계)예요.`;
  if (PET_RARITIES.indexOf(p.rarity) < PET_RARITIES.indexOf(AWAKEN_MIN_RARITY)) return `${PET_RARITY_INFO[AWAKEN_MIN_RARITY].ko} 등급 이상 펫만 각성할 수 있어요. (합성으로 등급을 올리세요)`;
  const need = awakenCost(lv + 1);
  const have = stonesOwned(s);
  if (have < need) return `각성석이 부족해요. (${lv + 1}단계: ${need}개 필요 · 보유 ${have}개) 상점 → EMERALD에서 에메랄드로 살 수 있어요.`;
  return null;
}

/** Spends awakening stones: the pet's awakening goes one level up (the skill gets stronger / more frequent). */
export function awakenPet(s: GameState, ctx: Ctx, uid: string): PetEntry {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  const why = awakenBlocker(s, p);
  if (why) throw new GameError(why);
  const next = awakenLevel(p) + 1;
  removeEntry(s, s.inventory.find((e) => e.itemId === AWAKEN_STONE)!.uid, awakenCost(next));
  const pet = s.pets.find((x) => x.uid === uid)!;
  pet.awaken = next;
  delete pet.awakened;
  s.stats.petsAwakened += 1;
  s.stats.itemsUsed += awakenCost(next);
  toast(ctx, 'item', next > 1 ? `AWAKENING Lv.${next}!` : 'AWAKENING!', `${petLabel(pet)} ${next > 1 ? `각성 ${next}단계!` : '각성!'} 각성 스킬: ${PETS[pet.kind].awaken.name}`);
  sfx(ctx, 'gachaLegend');
  return pet;
}

/** Pets that may be used as merge / fusion material (not deployed, not locked). */
export function petMaterials(s: GameState): PetEntry[] {
  const out = new Set(deployedUids(s));
  return s.pets.filter((p) => !out.has(p.uid) && !p.locked);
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
  const out = deployedUids(s);
  if (pets.some((p) => out.includes(p!.uid))) return { ok: false, reason: '출전 중인 펫은 합성할 수 없어요. (먼저 출전에서 빼 주세요)' };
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
  // the new pet keeps the highest awakening level among the materials
  const awaken = Math.max(0, ...s.pets.filter((p) => uids.includes(p.uid)).map(awakenLevel));
  s.pets = s.pets.filter((p) => !uids.includes(p.uid));
  const pet = addPet(s, ctx, chk.kind!, chk.to!, awaken);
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
  const rest = same.filter((p) => p.uid !== sel.uid).sort((a, b) => awakenLevel(a) - awakenLevel(b));
  return [...self, ...rest];
}

/** Mergeable pets grouped by "kind|rarity" (array order kept). Deployed / locked / awakened pets are skipped. */
function petBuckets(pets: PetEntry[], deployed: string[]) {
  const m = new Map<string, PetEntry[]>();
  for (const p of pets) {
    if (deployed.includes(p.uid) || p.locked || awakenLevel(p)) continue;
    const k = p.kind + '|' + p.rarity;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(p);
  }
  return m;
}

/** Trios that "merge all" would merge right now (results up to `upTo`, no chaining). */
export function mergeAllTrios(s: GameState, upTo: PetRarity = 'mythic'): number {
  const buckets = petBuckets(plain(s.pets), deployedUids(s));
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
  const buckets = petBuckets(pets, deployedUids(s));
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
  const picked = f.needs.map((k) => mats.find((p) => p.kind === k && p.rarity === 'mythic' && !awakenLevel(p)) ?? mats.find((p) => p.kind === k && p.rarity === 'mythic'));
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
  const pet = addPet(s, ctx, result, 'secret', Math.max(0, ...mats.map(awakenLevel)));
  s.stats.petMerges += 1;
  toast(ctx, 'item', 'SECRET FUSION!!', `${PETS[result].name} 강림! (${f.needs.map((k) => PETS[k].name).join(' + ')})`);
  sfx(ctx, 'gachaLegend');
  return pet;
}

// ── Divine fusion (신의 융합 → GOD) ─────────────────────────
/**
 * The 6 Universal Secret pets the divine fusion would use (3 Angels + 3 Devils),
 * or null if any are missing. Per kind the most-awakened one goes first (the
 * GOD inherits the highest level), the rest are the least-awakened ones.
 */
export function godFusionMaterials(s: GameState): PetEntry[] | null {
  const mats = petMaterials(s);
  const out: PetEntry[] = [];
  for (const [kind, n] of GOD_FUSION.needs) {
    const list = mats.filter((p) => p.kind === kind && p.rarity === GOD_FUSION.from);
    if (list.length < n) return null;
    const best = list.reduce((a, b) => (awakenLevel(b) > awakenLevel(a) ? b : a));
    const rest = list.filter((p) => p !== best).sort((a, b) => awakenLevel(a) - awakenLevel(b));
    out.push(best, ...rest.slice(0, n - 1));
  }
  return out;
}

/** How many of each divine-fusion material the player has right now (not deployed / locked). */
export function godFusionCounts(s: GameState): Record<string, number> {
  const mats = petMaterials(s);
  const out: Record<string, number> = {};
  for (const [kind] of GOD_FUSION.needs) out[kind] = mats.filter((p) => p.kind === kind && p.rarity === GOD_FUSION.from).length;
  return out;
}

/**
 * Reveals the divine fusion the first time its materials are owned (runs after
 * every action). Returns true when it was revealed just now.
 */
export function revealGodFusion(s: GameState, ctx: Ctx): boolean {
  if (s.player.godFusionOpen) return false;
  if (!godFusionGathered(s.pets) && !s.pets.some((p) => p.kind === GOD_FUSION.result)) return false;
  s.player.godFusionOpen = true;
  toast(ctx, 'item', '✦ 신의 융합 해금 ✦', '유니버셜 시크릿 천사와 악마가 셋씩 모였어요… 펫 화면에 GOD FUSION이 나타났어요!');
  sfx(ctx, 'gachaLegend');
  return true;
}

/** 3 Universal Secret Angels + 3 Universal Secret Devils → GOD (GOD grade). Returns the new GOD. */
export function fuseGod(s: GameState, ctx: Ctx): PetEntry {
  const mats = godFusionMaterials(s);
  if (!mats) {
    const need = GOD_FUSION.needs.map(([k, n]) => `${PETS[k].name} ${n}마리`).join(' + ');
    throw new GameError(`${PET_RARITY_INFO[GOD_FUSION.from].ko} ${need}가 필요해요. (출전·잠금 중인 펫 제외)`);
  }
  const ids = new Set(mats.map((p) => p.uid));
  const awaken = Math.max(0, ...mats.map(awakenLevel));
  s.pets = s.pets.filter((p) => !ids.has(p.uid));
  const pet = addPet(s, ctx, GOD_FUSION.result, GOD_FUSION.rarity, awaken);
  s.player.godFusionOpen = true;
  s.stats.petMerges += 1;
  s.stats.godFusions = (s.stats.godFusions || 0) + 1;
  toast(ctx, 'item', '✦ GOD DESCENDS ✦', `창세의 신 GOD 강림!! (유니버셜 시크릿 천사 ×3 + 악마 ×3)`);
  sfx(ctx, 'godDescend');
  return pet;
}

// ── God dust (신의 가루) → World Creator (세계의 창시자) ──────
/** Why this pet can't be dismantled into god dust right now (null = it can). */
export function dismantleBlocker(p: PetEntry): string | null {
  if (p.kind !== GOD_FUSION.result) return 'GOD 펫만 분해할 수 있어요.';
  const lv = awakenLevel(p);
  if (lv < GOD_DUST.awaken) return `${GOD_DUST.awaken}단계까지 각성한 GOD만 분해할 수 있어요. (지금 ${lv}단계)`;
  if (p.locked) return '잠긴 펫이에요. 잠금을 풀고 분해하세요.';
  return null;
}

export interface DismantleResult {
  dust: number;
  total: number;
}

/** Dismantles a ★5-awakened GOD: it is gone for good, 1–3 god dust drop. */
export function dismantleGod(s: GameState, ctx: Ctx, uid: string): DismantleResult {
  const p = s.pets.find((x) => x.uid === uid);
  if (!p) throw new GameError('펫을 찾을 수 없습니다.');
  const why = dismantleBlocker(p);
  if (why) throw new GameError(why);
  if (deployedUids(s).includes(uid)) removeDeployedPet(s, ctx, uid);
  s.pets = s.pets.filter((x) => x.uid !== uid);
  const dust = randInt(ctx.rng, GOD_DUST.min, GOD_DUST.max);
  s.player.godDust = (s.player.godDust || 0) + dust;
  s.stats.godsDismantled = (s.stats.godsDismantled || 0) + 1;
  toast(ctx, 'item', '✦ 신의 가루 ✦', `GOD가 빛의 가루가 되어 흩어졌어요… 신의 가루 +${dust} (보유 ${s.player.godDust}/${GOD_DUST.creatorCost})`);
  sfx(ctx, 'explode');
  return { dust, total: s.player.godDust };
}

/** 150 god dust → the World Creator (Divine grade). Returns the new pet. */
export function createWorldCreator(s: GameState, ctx: Ctx): PetEntry {
  const have = s.player.godDust || 0;
  if (have < GOD_DUST.creatorCost) throw new GameError(`신의 가루가 부족해요. (${have}/${GOD_DUST.creatorCost}) 5단계까지 각성한 GOD를 분해하면 1~3개씩 얻어요.`);
  s.player.godDust = have - GOD_DUST.creatorCost;
  const pet = addPet(s, ctx, 'creator', CREATOR_RARITY);
  pet.locked = true;
  s.stats.creatorsMade = (s.stats.creatorsMade || 0) + 1;
  toast(ctx, 'item', '✦ WORLD CREATOR ✦', '신의 가루 150개가 모여… 세계의 창시자가 태어났어요!!');
  sfx(ctx, 'godDescend');
  return pet;
}

// ── Pet summon ───────────────────────────────────────────────
export interface PetPullResult {
  kind: PetKind;
  rarity: PetRarity;
  uid: string;
  pity?: boolean;
}

/** One pet summon roll (pity, 10-pull guarantee); the record goes to `recs`. Does not charge gold. */
function rollPet(s: GameState, ctx: Ctx, batch: PetPullResult[], tenPull: boolean, recs: GachaRecord[]): PetPullResult {
  let rarity: Rarity = weighted(ctx.rng, PET_GACHA.rates);
  let pity = false;
  if (s.gacha.petPity + 1 >= PET_GACHA.pity && RARITIES.indexOf(rarity) < RARITIES.indexOf('epic')) {
    rarity = 'epic';
    pity = true;
  }
  // 10-pull: at least one Rare or better
  if (tenPull && batch.length === 9 && !batch.some((r) => PET_RARITIES.indexOf(r.rarity) >= 2) && RARITIES.indexOf(rarity) < 2) rarity = 'rare';
  if (RARITIES.indexOf(rarity) >= RARITIES.indexOf('epic')) s.gacha.petPity = 0;
  else s.gacha.petPity += 1;
  const kind = pick(ctx.rng, ELEMENTAL_PETS);
  const pet = addPet(s, ctx, kind, rarity);
  recs.push({ at: ctx.now, itemId: 'pet:' + kind, rarity, banner: 'pet' });
  return { kind, rarity, uid: pet.uid, pity };
}

function countPetPulls(s: GameState, n: number) {
  s.gacha.petPulls += n;
  s.gacha.pulls += n;
  s.day.gachaPulls += n;
}

export function petGachaPull(s: GameState, ctx: Ctx, count: 1 | 10): PetPullResult[] {
  spendGold(s, count === 10 ? PET_GACHA.multi : PET_GACHA.single);
  const out: PetPullResult[] = [];
  const recs: GachaRecord[] = [];
  for (let i = 0; i < count; i++) out.push(rollPet(s, ctx, out, count === 10, recs));
  pushHistory(s, recs);
  countPetPulls(s, count);
  return out;
}

// ── Bulk pet summon (연속 소환) ───────────────────────────────
export interface PetBulkResult {
  results: PetPullResult[];
  /** Gold spent (gold runs) and emeralds spent (runs of EMERALD_SUMMON.petBulk+ pulls). */
  spent: number;
  spentGems: number;
  currency: 'gold' | 'emerald';
  /** 'max' = every pull asked for was made, 'gold' / 'emerald' = stopped when that ran out. */
  stopReason: 'max' | 'gold' | 'emerald';
  /** Index (in results) of the best pet. */
  bestIndex: number;
  /** Price of each 10-pull in this run (10-pull price + bulk premium for its count). */
  unit: number;
}

/** Pulls rounded to whole 10-pulls (10 … PET_GACHA.bulkMax). */
export function petBulkCount(n: number) {
  return Math.max(10, Math.min(PET_GACHA.bulkMax, Math.floor(n / 10) * 10 || 10));
}

/** Price of each 10-pull in a bulk run of `count` pulls: the bigger the run, the bigger the premium. */
export function petBulkUnitPrice(count: number) {
  return withBulkPremium(PET_GACHA.multi, petBulkCount(count));
}

/** Most gold a bulk summon of `count` pulls can cost. */
export function petBulkMaxCost(count: number) {
  return (petBulkCount(count) / 10) * petBulkUnitPrice(count);
}

/** Bulk runs this big are paid in emeralds only. */
export function petBulkUsesEmeralds(count: number) {
  return petBulkCount(count) >= EMERALD_SUMMON.petBulk;
}

/** Most emeralds an emerald bulk run can cost (its gold value at the exchange rate, rounded up). */
export function petBulkMaxGems(count: number) {
  return emeraldsFor(petBulkMaxCost(count));
}

/**
 * Many 10-pulls in a row (each with its Rare+ guarantee, priced with the bulk
 * premium for the run's size), up to `count` pulls or until gold runs out.
 */
export function petGachaBulk(s: GameState, ctx: Ctx, count: number): PetBulkResult {
  const total = petBulkCount(count);
  const unit = petBulkUnitPrice(total);
  const gemRun = petBulkUsesEmeralds(total);
  if (gemRun) {
    if ((s.player.gems || 0) < emeraldsFor(unit))
      throw new GameError(`에메랄드가 부족합니다. (연속 소환 ${EMERALD_SUMMON.petBulk.toLocaleString()}회 이상은 에메랄드 전용 · 최대 ${petBulkMaxGems(total).toLocaleString()}개)`);
  } else if (s.player.gold < unit) throw new GameError(`골드가 부족합니다. (연속 소환 10회당 ${unit.toLocaleString()} G)`);
  const results: PetPullResult[] = [];
  const recs: GachaRecord[] = [];
  let spent = 0;
  let spentGems = 0;
  let stopReason: PetBulkResult['stopReason'] = 'max';
  while (results.length < total) {
    if (gemRun) {
      // whole emeralds, paid as the run's gold value crosses each one (the first up front)
      const due = emeraldsFor((results.length / 10 + 1) * unit) - spentGems;
      if (due > 0) {
        if ((s.player.gems || 0) < due) {
          stopReason = 'emerald';
          break;
        }
        spendGems(s, due);
        spentGems += due;
      }
    } else {
      if (s.player.gold < unit) {
        stopReason = 'gold';
        break;
      }
      spendGold(s, unit);
      spent += unit;
    }
    const batch: PetPullResult[] = [];
    for (let i = 0; i < 10; i++) batch.push(rollPet(s, ctx, batch, true, recs));
    results.push(...batch);
  }
  pushHistory(s, recs);
  countPetPulls(s, results.length);
  let bestIndex = 0;
  results.forEach((r, i) => {
    if (PET_RARITIES.indexOf(r.rarity) > PET_RARITIES.indexOf(results[bestIndex].rarity)) bestIndex = i;
  });
  return { results, spent, spentGems, currency: gemRun ? 'emerald' : 'gold', stopReason, bestIndex, unit };
}

// ── Character summon (shards) ────────────────────────────────
export interface CharPullResult {
  charId: string;
  /** Shards gained by this pull. */
  shards: number;
  /** Shards of this character after the pull. */
  total: number;
  /** The character can now be unlocked (50+ shards, forms 500+). */
  ready: boolean;
  /** Shards needed to unlock (50, or 500 for a witch form). */
  need: number;
  /** Already owned: the shards count toward copies (50 = 1) for evolution. */
  owned: boolean;
}

/** Shards a character needs to be unlocked. */
export function unlockShards(id: string) {
  return isFormId(id) ? FORM_SHARDS : CHAR_GACHA.shardsToUnlock;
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

/** Character summon counts offered at once. */
export type CharPullCount = 1 | 10 | 100;

/** Gold value of a character summon of `count` pulls (100 = ten 10-pulls). */
export function charPullPrice(count: CharPullCount) {
  return count === 1 ? CHAR_GACHA.single : CHAR_GACHA.multi * (count / 10);
}

/** The character 100-pull is paid in emeralds only. */
export function charPullUsesEmeralds(count: CharPullCount) {
  return count >= EMERALD_SUMMON.char;
}

/** Emerald price of an emerald-only character summon (its gold value at the exchange rate, rounded up). */
export function charPullGems(count: CharPullCount) {
  return charPullUsesEmeralds(count) ? emeraldsFor(charPullPrice(count)) : 0;
}

export function charGachaPull(s: GameState, ctx: Ctx, count: CharPullCount): CharPullResult[] {
  const pool0 = charSummonPool(s);
  if (!pool0.ids.length) throw new GameError(pool0.done ?? '소환할 캐릭터가 없어요.');
  if (charPullUsesEmeralds(count)) spendGems(s, charPullGems(count));
  else spendGold(s, charPullPrice(count));
  if (!s.charShards) s.charShards = {};
  const out: CharPullResult[] = [];
  // a 100-pull would flood the screen with toasts: it sums them up at the end instead
  const quiet = count > 10;
  const nowReady: string[] = [];
  let copiesGained = 0;
  for (let i = 0; i < count; i++) {
    // locked characters short of their unlock shards come first; then copies for evolution
    // (after the chaos witch: her five forms, 500 shards each)
    const pool = charSummonPool(s).ids;
    const charId = pick(ctx.rng, pool.length ? pool : pool0.ids);
    let shards = weighted(ctx.rng, CHAR_GACHA.shardRolls);
    // every 10 pulls of a 10- / 100-pull hold at least one roll of multiGuarantee shards
    if (count >= 10 && i % 10 === 9 && !out.slice(i - 9).some((r) => r.shards >= CHAR_GACHA.multiGuarantee) && shards < CHAR_GACHA.multiGuarantee) shards = CHAR_GACHA.multiGuarantee;
    const before = charShards(s, charId);
    s.charShards[charId] = before + shards;
    const total = s.charShards[charId];
    const owned = s.ownedCharacters.includes(charId);
    const need = unlockShards(charId);
    const ready = !owned && total >= need;
    if (ready && before < need) {
      if (quiet) nowReady.push(charId);
      else toast(ctx, 'item', isFormId(charId) ? '변신 형태 해금 가능!' : '캐릭터 해금 가능!', `${fullName(getCharacter(charId))} 조각 ${total}/${need}`);
    }
    if (owned && Math.floor(total / 50) > Math.floor(before / 50)) {
      if (quiet) copiesGained += Math.floor(total / 50) - Math.floor(before / 50);
      else toast(ctx, 'item', '복제본 +1', `${getCharacter(charId).name} 복제본 ${Math.floor(total / 50)}명`);
    }
    s.gacha.history.unshift({ at: ctx.now, itemId: 'shard:' + charId, rarity: shardRollRarity(shards), banner: 'char' });
    out.push({ charId, shards, total, ready, need, owned });
  }
  if (nowReady.length) toast(ctx, 'item', nowReady.some(isFormId) ? '변신 형태 해금 가능!' : '캐릭터 해금 가능!', nowReady.map((id) => getCharacter(id).name).join(' · '));
  if (copiesGained) toast(ctx, 'item', `복제본 +${copiesGained}`, '진화에 쓸 복제본이 늘었어요.');
  s.gacha.history = s.gacha.history.slice(0, 200);
  s.gacha.charPulls += count;
  s.gacha.pulls += count;
  s.day.gachaPulls += count;
  return out;
}

/**
 * Spends the unlock shards (50, a witch form 500) to unlock a character. Base characters keep the
 * spare shards as copies for evolution; a form's spare shards turn into gold.
 */
export function unlockCharacter(s: GameState, ctx: Ctx, charId: string) {
  const ch = getCharacter(charId);
  if (ch.id !== charId || ch.tier === 'witch') throw new GameError('해금할 수 없는 캐릭터입니다.');
  if (s.ownedCharacters.includes(charId)) throw new GameError('이미 보유한 캐릭터입니다.');
  const form = isFormId(charId);
  if (form && !s.ownedCharacters.includes(WITCH.id)) throw new GameError('혼돈의 마녀가 있어야 변신 형태를 해금할 수 있어요.');
  if (!form && s.ownedCharacters.includes(WITCH.id)) throw new GameError('이미 혼돈의 마녀로 융합된 캐릭터입니다.');
  const need = unlockShards(charId);
  const have = charShards(s, charId);
  if (have < need) throw new GameError(`조각이 부족해요. (${have}/${need})`);
  const leftover = have - need;
  s.ownedCharacters.push(charId);
  const itemId = ITEMS.find((i) => i.character === charId)?.id;
  if (itemId && !s.discovered.includes(itemId)) s.discovered.push(itemId);
  let refund = 0;
  if (form) {
    s.charShards[charId] = 0;
    if (leftover > 0) refund = gainGold(s, leftover * CHAR_GACHA.leftoverGold);
  } else s.charShards[charId] = leftover;
  const copies = form ? 0 : Math.floor(leftover / 50);
  toast(ctx, 'item', form ? 'NEW FORM!' : 'NEW CHARACTER!', `${fullName(ch)} 해금!${refund ? ` (남은 조각 ${leftover}개 → ${refund.toLocaleString()} G)` : copies ? ` (남은 조각 → 복제본 ${copies}명)` : ''}`);
  sfx(ctx, 'gachaLegend');
  return { leftover, refund };
}
