import { FORM_IDS, STARTER_CHARACTER, WITCH } from '../data/characters';
import { STAGE_MAX } from '../data/evolution';
import { DEFAULT_SUBJECTS } from '../data/subjects';
import { ITEM_MAP } from '../data/items';
import { awakenLevel, PET_SLOT_MAX, RUNE_EXTRA_MAX, STAR_MAX } from '../data/gems';
import { CREATOR_RARITY, ELEMENTAL_MAX_RARITY, ELEMENTAL_PETS, godFusionGathered, PET_RARITIES } from '../data/pets';
import type { GameState, LifetimeStats, Settings } from './types';
import { TOP_RARITY } from './types';
import { levelFromExp, unlockStage } from './progression';
import { deepestMineDepth } from '../data/world';
import { goldIncome } from '../data/economy';
import { GIFT_MEMORY } from './gifts';

export const SAVE_VERSION = 3;

export function defaultStats(): LifetimeStats {
  return {
    goldEarned: 0,
    goldSpent: 0,
    expFromStudy: 0,
    expFromBattle: 0,
    expFromQuests: 0,
    expFromOther: 0,
    monstersDefeated: 0,
    battlesWon: 0,
    battlesLost: 0,
    escapes: 0,
    bossesDefeated: [],
    criticalHits: 0,
    highestDamage: 0,
    chestsOpened: 0,
    itemsBought: 0,
    itemsUsed: 0,
    upgradesSucceeded: 0,
    daysCompleted: 0,
    synthesized: 0,
    autoGachaRuns: 0,
    mineRuns: 0,
    mineDeepest: 0,
    petMerges: 0,
    godFusions: 0,
    godsDismantled: 0,
    creatorsMade: 0,
    gemsBought: 0,
    gemsSpent: 0,
    diamondsMade: 0,
    runeMerges: 0,
    transcends: 0,
    socketsAdded: 0,
    petsAwakened: 0,
  };
}

export function defaultSettings(): Settings {
  return {
    sound: true,
    volume: 0.6,
    music: false,
    voice: true,
    dailyGoalMinutes: 60,
    scanlines: true,
    reduceMotion: false,
    cinematic: true,
    introSeen: false,
  };
}

export function createNewGame(name: string, now = Date.now()): GameState {
  const starter = [
    { uid: 'start_w', itemId: 'w_wood', qty: 1, plus: 0, obtainedAt: now },
    { uid: 'start_a', itemId: 'a_tunic', qty: 1, plus: 0, obtainedAt: now },
    { uid: 'start_p', itemId: 'p_small', qty: 3, plus: 0, obtainedAt: now },
  ];
  return {
    version: SAVE_VERSION,
    createdAt: now,
    savedAt: now,
    player: {
      name: name.trim() || '모험가',
      createdAt: now,
      totalExp: 0,
      hp: 133,
      mp: 34,
      gold: goldIncome(100), // 100 G × gold income (×100)
      gems: 0,
      diamonds: 0,
      equipment: { weapon: 'start_w', helmet: null, armor: 'start_a', gloves: null, boots: null, acc1: null, acc2: null },
      cosmetics: { title: null, cape: null, aura: null },
      activeCharacter: STARTER_CHARACTER,
      activePet: null,
      petSlots: 0,
      subPets: [],
      godFusionOpen: false,
      godDust: 0,
      studyBuff: { expPct: 0, goldPct: 0 },
    },
    inventory: starter,
    ownedCosmetics: [],
    ownedCharacters: [STARTER_CHARACTER],
    subjects: DEFAULT_SUBJECTS.map((s) => ({ ...s })),
    study: [],
    day: {
      number: 1,
      status: 'active',
      startedAt: now,
      sleptAt: null,
      expEarned: 0,
      goldEarned: 0,
      goldSpent: 0,
      monstersDefeated: 0,
      floorsCleared: 0,
      battlesWon: 0,
      gachaPulls: 0,
    },
    dayHistory: [],
    streak: { current: 0, longest: 0 },
    tower: { highestCleared: 0, currentFloor: 1, flags: {}, runs: 0, autoExp: 0 },
    quests: { dailyClaimed: [], achievementsClaimed: [], notified: [] },
    monsters: {},
    gacha: { pulls: 0, pity: 0, charPity: 0, charPulls: 0, petPulls: 0, petPity: 0, history: [] },
    pets: [],
    charShards: {},
    charStage: {},
    idle: { startedAt: null },
    attendance: { lastDay: 0, streak: 0, total: 0 },
    stats: defaultStats(),
    discovered: starter.map((e) => e.itemId),
    rankSeen: 'F',
    stageSeen: 'F',
    timer: null,
    realReward: null,
    settings: defaultSettings(),
    legacy: null,
    giftsReceived: [],
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Deep-fill missing fields of a loaded save with defaults so that adding
 * new features in future updates never breaks (or wipes) an existing save.
 */
export function fillDefaults<T>(loaded: unknown, defaults: T): T {
  if (!isObj(loaded) || !isObj(defaults)) return (loaded === undefined ? defaults : (loaded as T));
  const out: Record<string, unknown> = { ...loaded };
  for (const [k, dv] of Object.entries(defaults as Record<string, unknown>)) {
    const lv = (loaded as Record<string, unknown>)[k];
    if (lv === undefined || lv === null) {
      out[k] = dv; // nullable fields have null defaults, so explicit nulls survive
    } else if (isObj(dv) && isObj(lv)) {
      out[k] = fillDefaults(lv, dv);
    }
  }
  return out as T;
}

/** Repairs a loaded state (missing fields, invalid numbers). Never deletes records. */
export function normalizeState(raw: unknown): GameState {
  const base = createNewGame(isObj(raw) && isObj(raw.player) ? String(raw.player.name ?? '모험가') : '모험가');
  const s = fillDefaults(raw, base);
  // saves made before unlock stages existed: don't re-announce stages already reached
  if (isObj(raw) && raw.stageSeen === undefined) s.stageSeen = unlockStage(s);
  // characters: the starter is always owned; the active one must be owned
  // (after the chaos-witch fusion the five base characters live on in the witch instead)
  if (!Array.isArray(s.ownedCharacters)) s.ownedCharacters = [STARTER_CHARACTER];
  const witch = s.ownedCharacters.includes(WITCH.id);
  if (!witch && !s.ownedCharacters.includes(STARTER_CHARACTER)) s.ownedCharacters.unshift(STARTER_CHARACTER);
  if (!s.ownedCharacters.includes(s.player.activeCharacter)) s.player.activeCharacter = witch ? WITCH.id : STARTER_CHARACTER;
  // the forms are only reached by transforming in battle: a save that set out as a form sets out as the witch
  if (FORM_IDS.includes(s.player.activeCharacter)) s.player.activeCharacter = witch ? WITCH.id : STARTER_CHARACTER;
  // evolution stages: whole numbers 0…4
  if (!isObj(s.charStage)) s.charStage = {};
  for (const k of Object.keys(s.charStage)) s.charStage[k] = Math.max(0, Math.min(STAGE_MAX, Math.floor(Number(s.charStage[k])) || 0));
  // pets: the active pet must exist
  if (!Array.isArray(s.pets)) s.pets = [];
  for (const p of s.pets) {
    // the GOD grade belongs to the GOD pet only, Divine to the World Creator only (and they always have them)
    if (p.kind === 'god') p.rarity = 'god';
    else if (p.kind === 'creator') p.rarity = CREATOR_RARITY;
    else if (p.rarity === 'god' || p.rarity === CREATOR_RARITY) p.rarity = TOP_RARITY;
  }
  // elemental spirits now stop at Mythic: spirits above Mythic (old S … Ultra S merges) are removed
  s.pets = s.pets.filter((p) => !(ELEMENTAL_PETS.includes(p.kind) && PET_RARITIES.indexOf(p.rarity) > PET_RARITIES.indexOf(ELEMENTAL_MAX_RARITY)));
  if (s.player.activePet && !s.pets.some((p) => p.uid === s.player.activePet)) s.player.activePet = null;
  s.player.godDust = Math.max(0, Math.floor(Number(s.player.godDust)) || 0);
  // awakening levels: old saves had `awakened: true` (= level 1)
  for (const p of s.pets) {
    const lv = awakenLevel(p);
    delete p.awakened;
    if (lv > 0) p.awaken = lv;
    else delete p.awaken;
  }
  // pet party: bought slots (clamped) and the pets in them (existing, not the lead, no repeats)
  s.player.petSlots = Math.max(0, Math.min(PET_SLOT_MAX, Math.floor(Number(s.player.petSlots)) || 0));
  {
    const seen = new Set<string>(s.player.activePet ? [s.player.activePet] : []);
    const subs = Array.isArray(s.player.subPets) ? s.player.subPets : [];
    s.player.subPets = subs.filter((u) => typeof u === 'string' && !seen.has(u) && s.pets.some((p) => p.uid === u) && (seen.add(u), true)).slice(0, s.player.petSlots);
    if (!s.player.activePet && s.player.subPets.length) s.player.activePet = s.player.subPets.shift()!;
  }
  // divine fusion: hidden until its materials were first owned (older saves: decide from what they hold now)
  s.player.godFusionOpen = s.player.godFusionOpen === true || s.pets.some((p) => p.kind === 'god') || godFusionGathered(s.pets);
  // codex: saves made before it existed start with everything they currently hold / have pulled
  if (!isObj(raw) || !Array.isArray(raw.discovered)) {
    const ids = [...s.inventory.map((e) => e.itemId), ...(s.ownedCosmetics || []), ...((s.gacha?.history || []).map((h) => h.itemId))];
    s.discovered = Array.from(new Set(ids.filter((x) => typeof x === 'string')));
  }
  // Equipment slots are nullable; if the slot object came from defaults for an old save,
  // don't auto-equip starter items that the inventory doesn't contain.
  for (const pos of Object.keys(s.player.equipment) as (keyof typeof s.player.equipment)[]) {
    const uid = s.player.equipment[pos];
    if (uid && !s.inventory.some((e) => e.uid === uid)) s.player.equipment[pos] = null;
  }
  const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  s.player.totalExp = Math.max(0, num(s.player.totalExp));
  s.player.gold = Math.max(0, Math.floor(num(s.player.gold)));
  s.player.gems = Math.max(0, Math.floor(num(s.player.gems)));
  s.player.diamonds = Math.max(0, Math.floor(num(s.player.diamonds)));
  s.stats.diamondsMade = Math.max(0, Math.floor(num(s.stats.diamondsMade)));
  // deepest mine depth cleared: saves from before it was recorded that have mine runs count the
  // deepest depth open at their level (so a veteran never gets the beginner bonus by mistake)
  if (isObj(raw) && isObj(raw.stats) && raw.stats.mineDeepest === undefined && num(s.stats.mineRuns) > 0)
    s.stats.mineDeepest = deepestMineDepth(levelFromExp(num(s.player.totalExp)));
  s.stats.mineDeepest = Math.max(0, Math.floor(num(s.stats.mineDeepest)));
  s.tower.autoExp = Math.max(0, Math.floor(num(s.tower.autoExp)));
  s.giftsReceived = Array.isArray(s.giftsReceived) ? s.giftsReceived.filter((id): id is string => typeof id === 'string' && !!id).slice(-GIFT_MEMORY) : [];
  // the sleep step is gone: an old save left "sleeping" just continues its day
  if (s.day.status !== 'active') {
    s.day.status = 'active';
    s.day.sleptAt = null;
  }
  s.player.hp = num(s.player.hp, 100);
  s.player.mp = num(s.player.mp, 30);
  if (!Array.isArray(s.study)) s.study = [];
  if (!Array.isArray(s.inventory)) s.inventory = [];
  // socketed runes: keep only real rune ids (the field is optional)
  for (const e of s.inventory) {
    if (e.runes === undefined) continue;
    const ok = Array.isArray(e.runes) ? e.runes.filter((id) => typeof id === 'string' && !!ITEM_MAP[id]?.rune) : [];
    if (ok.length) e.runes = ok;
    else delete e.runes;
  }
  // opened rune sockets / transcendence ★: whole numbers in range (optional fields)
  for (const e of s.inventory) {
    if (e.runeSlots !== undefined) {
      const n = Math.max(0, Math.min(RUNE_EXTRA_MAX, Math.floor(Number(e.runeSlots)) || 0));
      if (n) e.runeSlots = n;
      else delete e.runeSlots;
    }
    if (e.star !== undefined) {
      const n = Math.max(0, Math.min(STAR_MAX, Math.floor(Number(e.star)) || 0));
      if (n) e.star = n;
      else delete e.star;
    }
  }
  if (!Array.isArray(s.dayHistory)) s.dayHistory = [];
  if (!Array.isArray(s.subjects)) s.subjects = DEFAULT_SUBJECTS.map((x) => ({ ...x }));
  // NOTE: default subjects are only used for brand-new games. An existing save keeps its own
  // subject list (the player may have deleted defaults on purpose).
  // any subject referenced in records but missing from the list → add as custom
  for (const r of s.study) {
    if (!s.subjects.some((x) => x.name === r.subject)) {
      s.subjects.push({ name: r.subject, en: r.subject, stat: 'int', color: '#91a7ff', custom: true });
    }
  }
  s.version = SAVE_VERSION;
  return s;
}
