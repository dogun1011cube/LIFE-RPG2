import type { AtkType } from '../data/characters';
import type { PetKind, PetRarity } from '../data/pets';

// ─────────────────────────────────────────────────────────────
// LIFE RPG — core type definitions
// ─────────────────────────────────────────────────────────────

/**
 * Item / pet grades, low → high. Above Mythic: S, SS, SSS, Ultra S, Secret,
 * Super Secret and Universal Secret (only through synthesis, plus a tiny chance
 * of S / SS in the equipment summon). Divine sits above them all: it never comes
 * from the normal 3 → 1 synthesis, only from fusing every Universal Secret piece
 * of a slot (src/game/divine.ts) — and the World Creator pet carries it too.
 */
export type Rarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic'
  | 's'
  | 'ss'
  | 'sss'
  | 'ultra'
  | 'secret'
  | 'supersecret'
  | 'universal'
  | 'divine';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 's', 'ss', 'sss', 'ultra', 'secret', 'supersecret', 'universal', 'divine'];
/** Grades above Mythic reached by the normal synthesis ladder (S … Universal Secret). */
export const ASCENDED_RARITIES: Rarity[] = ['s', 'ss', 'sss', 'ultra', 'secret', 'supersecret', 'universal'];
/** Top of the normal 3 → 1 synthesis ladder. */
export const TOP_RARITY: Rarity = 'universal';
/** The grade above everything: full-set fusion of Universal Secret gear (and the World Creator pet). */
export const DIVINE_RARITY: Rarity = 'divine';
export const isDivine = (r: string) => r === DIVINE_RARITY;
export const rarityRank = (r: Rarity) => RARITIES.indexOf(r);
/** True for the grades above Mythic (S … Universal Secret, Divine). */
export const isAscended = (r: Rarity) => RARITIES.indexOf(r) > RARITIES.indexOf('mythic');
/** Grades whose icons get the animated holographic layer. */
export const HOLO_RARITIES: Rarity[] = ['ultra', 'secret', 'supersecret', 'universal', 'divine'];
/** True for Mythic and every grade above it. */
export const isMythicPlus = (r: Rarity) => RARITIES.indexOf(r) >= RARITIES.indexOf('mythic');

export type StatKey = 'str' | 'int' | 'dex' | 'luk';
export const STAT_KEYS: StatKey[] = ['str', 'int', 'dex', 'luk'];

export type RankId = 'F' | 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';

export type EquipSlot = 'weapon' | 'helmet' | 'armor' | 'gloves' | 'boots' | 'accessory';
export type EquipPosition = 'weapon' | 'helmet' | 'armor' | 'gloves' | 'boots' | 'acc1' | 'acc2';
export const EQUIP_POSITIONS: EquipPosition[] = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'acc1', 'acc2'];

export type ItemCategory = 'equipment' | 'consumable' | 'special' | 'cosmetic' | 'character';
export type ShopTab = 'weapons' | 'armor' | 'accessories' | 'consumables' | 'special';

export type WeaponKind =
  | 'sword' | 'greatsword' | 'katana' | 'dagger' | 'axe' | 'spear' | 'hammer' | 'bow'
  | 'fist' | 'scythe' | 'staff' | 'wand' | 'tome' | 'orb' | 'pen';

/** Material of helmets / armor / gloves / boots — same-material pieces give set bonuses. */
export type ArmorMaterial = 'cloth' | 'leather' | 'mail' | 'plate';
/** Accessory kind — each grants a small fixed passive. */
export type AccessoryKind = 'ring' | 'necklace' | 'charm' | 'earring' | 'bracelet' | 'relic';

export type IconId =
  | 'sword' | 'staff' | 'book' | 'hammer' | 'scythe' | 'pen'
  | 'greatsword' | 'katana' | 'dagger' | 'axe' | 'spear' | 'bow' | 'fist' | 'wand' | 'orb' | 'mace'
  | 'hood' | 'wizhat' | 'plate' | 'vest' | 'gauntlet' | 'greaves' | 'earring' | 'bracelet' | 'compass' | 'calc'
  | 'helmet' | 'armor' | 'robe' | 'gloves' | 'boots'
  | 'ring' | 'amulet' | 'charm' | 'hourglass' | 'seal'
  | 'potion' | 'ether' | 'elixir' | 'scroll' | 'bomb' | 'flask'
  | 'chest' | 'rune' | 'socket' | 'star' | 'petslot' | 'awaken' | 'ticket' | 'cape' | 'crown' | 'aura' | 'gem' | 'coin' | 'drink' | 'person'
  | 'div_weapon' | 'div_helmet' | 'div_armor' | 'div_gloves' | 'div_boots' | 'div_relic' | 'goddust';

/** Flat bonus block used by equipment and derived stats. */
export interface StatBlock {
  hp?: number;
  mp?: number;
  atk?: number;
  def?: number;
  matk?: number;
  crit?: number; // %
  str?: number;
  int?: number;
  dex?: number;
  luk?: number;
  expBonus?: number; // % applied to study EXP
  goldBonus?: number; // % applied to all gold gains
  // ── combat modifiers (weapons) ──
  pierce?: number; // % of enemy DEF ignored
  critDmg?: number; // % extra critical damage
  lifesteal?: number; // % of direct damage healed
  dmg?: number; // % all damage
  physDmg?: number; // % damage of the physical attack type
  magicDmg?: number; // % magic type
  fireDmg?: number; // % fire type
  poisonDmg?: number; // % poison type
  holyDmg?: number; // % holy type
  mpSave?: number; // % less MP for skills
  // ── defensive modifiers (armor / accessories) ──
  dodge?: number; // % extra chance to evade monster attacks
  dmgReduce?: number; // % less damage taken
  hpPct?: number; // % max HP
  mpPct?: number; // % max MP
  defPct?: number; // % DEF
}

export type ChestTier = 'bronze' | 'silver' | 'gold';

export type ConsumableEffect =
  | { type: 'heal'; hp?: number; mp?: number; full?: boolean }
  | { type: 'studyBuff'; expPct?: number; goldPct?: number }
  | { type: 'chest'; tier: ChestTier }
  /** Gear selection ticket (gem shop): pick any one piece of equipment of this grade. */
  | { type: 'pickGear'; rarity: Rarity }
  | { type: 'battleBuff'; atkPct?: number; defPct?: number; turns: number }
  | { type: 'escape' }
  | { type: 'exp'; amount: number }
  | { type: 'realReward'; minutes: number; label: string };

export interface ItemDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  category: ItemCategory;
  slot?: EquipSlot;
  /** Weapon kind (weapons only) — grants a fixed kind passive. */
  kind?: WeaponKind;
  /** Armor material (helmet / armor / gloves / boots) — same-material pieces form a set. */
  material?: ArmorMaterial;
  /** Accessory kind — grants a fixed passive. */
  accKind?: AccessoryKind;
  /** Divine weapon: carries the passives of every weapon kind at once. */
  kinds?: WeaponKind[];
  /** Divine armor piece: counts as one piece of every armor material for set bonuses. */
  materials?: ArmorMaterial[];
  /** Divine accessory: carries the passives of every accessory kind at once. */
  accKinds?: AccessoryKind[];
  rarity: Rarity;
  /** Shop price (also the base value for selling / upgrading). */
  price: number;
  stats?: StatBlock;
  icon: IconId;
  /** Main color of the icon (defaults to rarity color). */
  tint?: string;
  /** Item appears in the shop (subject to rank). */
  shop?: ShopTab;
  minRank?: RankId;
  /** Recommended level — used for loot tables. */
  level?: number;
  use?: ConsumableEffect;
  /** Can be used inside battle. */
  battle?: boolean;
  cosmetic?: { kind: 'title' | 'cape' | 'aura'; value: string };
  /** Playable character unlocked by this item (gacha). */
  character?: string;
  /** Can appear from the gacha. */
  gacha?: boolean;
  /** Can drop from monsters / chests. */
  loot?: boolean;
  /** Unique reward (cannot be bought, never from gacha). */
  unique?: boolean;
  /** Sold only in the gem shop, for this many gems (never for gold, never from gacha / drops). */
  gemPrice?: number;
  /** Rune (gem shop): socketed into equipment. `kind` → RUNE_KINDS, tier 1 … 5. */
  rune?: { kind: string; tier: number };
  /** Gem-shop unlock applied on purchase instead of going to the bag. */
  unlock?: 'petSlot';
}

export interface InventoryEntry {
  uid: string;
  itemId: string;
  qty: number;
  plus: number; // upgrade level (+0 ~ +10)
  obtainedAt: number;
  /** Locked items (right-click) are protected from selling and synthesis. */
  locked?: boolean;
  /** Rune item ids socketed into this piece of equipment (see RUNE_SOCKETS). */
  runes?: string[];
  /** Extra rune sockets bought with socket stones (gem shop, see RUNE_EXTRA_MAX). */
  runeSlots?: number;
  /** Transcendence ★ level (gem shop transcend stones, +10 gear only, see STAR_MAX). */
  star?: number;
}

export interface SubjectDef {
  name: string; // canonical (Korean) name — e.g. "화학2"
  en: string;
  stat: StatKey; // stat trained by studying this subject
  color: string;
  custom?: boolean;
  hidden?: boolean;
}

export interface StudyRecord {
  id: string;
  subject: string;
  seconds: number;
  day: number;
  at: number; // real timestamp
  exp: number;
  gold: number;
  /** Old records only (stamina was removed). */
  stamina?: number;
  bonusPct: number; // total EXP bonus applied
  legacy?: boolean;
}

export interface DaySummary {
  number: number;
  startedAt: number;
  endedAt: number;
  studySeconds: number;
  subjects: Record<string, number>;
  records: number;
  exp: number;
  gold: number;
  monsters: number;
  floors: number;
  goalMet: boolean;
  goalMinutes: number;
}

export interface DayState {
  number: number;
  /** Always 'active' now ('sleeping' only in old saves; normalised on load). */
  status: 'active' | 'sleeping';
  startedAt: number;
  sleptAt: number | null;
  expEarned: number;
  goldEarned: number;
  goldSpent: number;
  monstersDefeated: number;
  floorsCleared: number;
  battlesWon: number;
  gachaPulls: number;
}

export interface StudyTimer {
  subject: string;
  startedAt: number | null; // running since (timestamp) or null when paused
  accumulated: number; // ms accumulated before the current run
}

export interface PlayerState {
  name: string;
  createdAt: number;
  totalExp: number;
  hp: number;
  mp: number;
  gold: number;
  /** Emeralds (에메랄드, the old "gems" — field name kept for saves): bought with gold (see GEM_RATE), spent in the emerald shop. */
  gems: number;
  /** Diamonds (다이아몬드): made from DIAMOND_RATE emeralds each. Uses come later. */
  diamonds: number;
  /** Removed feature — old saves may still carry the number; it is unused. */
  stamina?: number;
  equipment: Record<EquipPosition, string | null>;
  cosmetics: { title: string | null; cape: string | null; aura: string | null };
  /** Character used in battle (shares level / EXP / gear). */
  activeCharacter: string;
  /** uid of the pet that joins battles (null = none). */
  activePet: string | null;
  /** Extra pet party slots bought with gems (0 … PET_SLOT_MAX). */
  petSlots: number;
  /** uids of the pets deployed in the extra slots (fight along with the active pet). */
  subPets: string[];
  /**
   * The divine fusion (GOD) has been revealed: set the first time the player owns
   * its materials (3 Universal Angels + 3 Universal Devils) — hidden until then.
   */
  godFusionOpen: boolean;
  /** God dust (신의 가루): 1–3 per dismantled ★5 GOD; 150 make the World Creator. */
  godDust: number;
  /** Set by the admin "max out" tool — shows the top rank. */
  adminMaxed?: boolean;
  studyBuff: { expPct: number; goldPct: number };
}

export interface LifetimeStats {
  goldEarned: number;
  goldSpent: number;
  expFromStudy: number;
  expFromBattle: number;
  expFromQuests: number;
  expFromOther: number;
  monstersDefeated: number;
  battlesWon: number;
  battlesLost: number;
  escapes: number;
  bossesDefeated: string[];
  criticalHits: number;
  highestDamage: number;
  chestsOpened: number;
  itemsBought: number;
  itemsUsed: number;
  upgradesSucceeded: number;
  daysCompleted: number;
  synthesized: number;
  autoGachaRuns: number;
  mineRuns: number;
  /** Deepest golden mine depth ever cleared (decides the beginner catch-up bonus with the tower). */
  mineDeepest: number;
  petMerges: number;
  /** Divine fusions (GOD pets made). */
  godFusions: number;
  /** GOD pets dismantled into god dust / World Creators made from it. */
  godsDismantled: number;
  creatorsMade: number;
  /** Gems bought with gold / spent in the gem shop. */
  gemsBought: number;
  gemsSpent: number;
  /** Diamonds made from emeralds. */
  diamondsMade: number;
  /** Rune merges (3 → 1) and pet awakenings. */
  runeMerges: number;
  petsAwakened: number;
  /** Transcendence steps (★) and rune sockets added. */
  transcends: number;
  socketsAdded: number;
}

export interface TowerState {
  highestCleared: number;
  currentFloor: number;
  /** Special-floor flags: e.g. { f7_slots: 3 } */
  flags: Record<string, number>;
  runs: number;
  /** EXP an auto-climb earned and hasn't paid yet (paid all at once when the climb ends → one level-up). */
  autoExp: number;
}

export interface MonsterRecord {
  seen: number;
  defeated: number;
  firstAt?: number;
  maxLevel?: number;
}

export interface GachaRecord {
  at: number;
  /** Item id — or "pet:<kind>" for pet summons. */
  itemId: string;
  rarity: Rarity;
  converted?: number; // gold refund for duplicate cosmetic
  banner?: GachaBanner;
}

export type GachaBanner = 'equip' | 'char' | 'pet';

/** An owned pet (spirit). */
export interface PetEntry {
  uid: string;
  kind: PetKind;
  rarity: PetRarity;
  obtainedAt: number;
  locked?: boolean;
  /** Awakening level 1 … AWAKEN_MAX (awakening stones, gem shop): uses its awakening skill in battle. */
  awaken?: number;
  /** Old saves: awakened once (now `awaken: 1`). */
  awakened?: boolean;
}

export interface RealReward {
  name: string;
  until: number;
  startedAt: number;
}

export interface Settings {
  sound: boolean;
  volume: number; // 0..1
  music: boolean;
  /** Marvel characters say their skill lines out loud (the player's own clip, or device speech synthesis). */
  voice: boolean;
  /** Skills without a voice of the player's own are read out by the device's speech synthesis. */
  voiceTts: boolean;
  dailyGoalMinutes: number;
  scanlines: boolean;
  reduceMotion: boolean;
  introSeen: boolean;
}

export interface GameState {
  version: number;
  createdAt: number;
  savedAt: number;
  player: PlayerState;
  inventory: InventoryEntry[];
  ownedCosmetics: string[];
  ownedCharacters: string[];
  subjects: SubjectDef[];
  study: StudyRecord[];
  day: DayState;
  dayHistory: DaySummary[];
  streak: { current: number; longest: number };
  tower: TowerState;
  quests: { dailyClaimed: string[]; achievementsClaimed: string[]; notified: string[] };
  monsters: Record<string, MonsterRecord>;
  gacha: { pulls: number; pity: number; charPity: number; charPulls: number; petPulls: number; petPity: number; history: GachaRecord[] };
  /** Owned pets. */
  pets: PetEntry[];
  /** Character shards collected from the character summon (character id → count). */
  charShards: Record<string, number>;
  /** Evolution stage per base character (0 기본 … 4 Legendary). Missing = 0. */
  charStage: Record<string, number>;
  /** Training ground auto-hunt: when the current hunt started (null = not hunting). */
  idle: { startedAt: number | null };
  /** Daily attendance (출석 보상): one claim per RPG day, 7-day cycle. */
  attendance: { lastDay: number; streak: number; total: number };
  stats: LifetimeStats;
  /** Item ids ever obtained (codex). */
  discovered: string[];
  rankSeen: RankId;
  /** Highest content unlock stage already announced. */
  stageSeen: RankId;
  timer: StudyTimer | null;
  realReward: RealReward | null;
  settings: Settings;
  legacy: { importedFrom?: string; floor?: number; importedAt?: number } | null;
  /** Ids of gifts from the admin already added to this save (so none is added twice). */
  giftsReceived: string[];
}

/** Derived (computed) character stats. */
export interface DerivedStats {
  level: number;
  str: number;
  int: number;
  dex: number;
  luk: number;
  maxHp: number;
  maxMp: number;
  atk: number;
  matk: number;
  def: number;
  crit: number; // %
  critDmg: number; // multiplier
  expBonus: number; // %
  goldBonus: number; // %
  pierce: number; // fraction of enemy DEF ignored (0..0.6)
  lifesteal: number; // % of direct damage healed
  dmgPct: number; // % all damage
  typeDmg: Record<AtkType, number>; // % damage per attack type
  mpSave: number; // % skill MP reduction
  dodge: number; // % extra evasion
  dmgReduce: number; // % less damage taken
  base: Record<StatKey, number>;
  training: Record<StatKey, number>;
  gear: StatBlock;
}

// ── Game events (for notifications / overlays) ──────────────
export type ToastKind =
  | 'study' | 'exp' | 'gold' | 'level' | 'quest' | 'item' | 'rank' | 'tower' | 'info' | 'warn' | 'save';

export type GameEvent =
  | { type: 'toast'; kind: ToastKind; title: string; text?: string }
  | { type: 'levelUp'; from: number; to: number; gains: Record<string, number>; rewards: string[] }
  | { type: 'rankUp'; from: RankId; to: RankId }
  | { type: 'studyReward'; record: StudyRecord; hpRestored: number; trainingNotes: string[] }
  | { type: 'gift'; gold: number; gems: number; diamonds: number; count: number; notes: string[] }
  | { type: 'sfx'; name: SfxName };

export type SfxName =
  | 'click' | 'select' | 'confirm' | 'cancel' | 'error'
  | 'sword' | 'hit' | 'crit' | 'magic' | 'heal' | 'buff' | 'miss'
  | 'monsterAttack' | 'playerHurt' | 'defeatMonster' | 'victory' | 'defeat'
  | 'levelUp' | 'rankUp' | 'item' | 'coin' | 'study' | 'quest'
  | 'gachaCharge' | 'gachaReveal' | 'gachaRare' | 'gachaLegend'
  | 'door' | 'stairs' | 'sleep' | 'wake' | 'slime' | 'upgradeOk' | 'upgradeFail' | 'chest'
  | 'skill' | 'ultimate' | 'explode' | 'zap' | 'godDescend';
