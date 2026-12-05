import type { ChestTier, RankId, Rarity } from '../game/types';
import { goldPrice } from './economy';

export type BgId = 'town' | 'training' | 'forest' | 'dungeon' | 'arena' | 'tower' | 'mine' | 'f4' | 'f7' | 'f13' | 'summit';

export interface LocationDef {
  id: 'town' | 'training' | 'forest' | 'dungeon' | 'arena' | 'mine' | 'tower';
  name: string;
  nameEn: string;
  desc: string;
  kind: 'town' | 'training' | 'field' | 'arena' | 'mine' | 'tower';
  unlock?: { rank?: RankId; floor?: number; text: string };
  pool?: string[];
  levelRange?: [number, number];
  bg: BgId;
  map: { x: number; y: number }; // % position on the world map
}

export const LOCATIONS: LocationDef[] = [
  { id: 'town', name: '시작의 마을', nameEn: 'TOWN', desc: '모험가들이 쉬어 가는 마을. 여관에서 쉬고, 상점과 소환의 제단을 이용할 수 있다.', kind: 'town', bg: 'town', map: { x: 22, y: 70 } },
  { id: 'training', name: '훈련장', nameEn: 'TRAINING GROUND', desc: '허수아비를 상대로 스킬을 연습한다. 자동사냥을 켜 두면 게임을 꺼도 골드·EXP·아이템이 쌓인다.', kind: 'training', bg: 'training', map: { x: 10, y: 45 } },
  { id: 'forest', name: '속삭이는 숲', nameEn: 'WHISPERING FOREST', desc: '슬라임과 고블린, 도깨비불이 사는 숲. 몬스터 레벨이 나보다 조금 낮게 맞춰진다. (Lv 1~20)', kind: 'field', pool: ['slime_green', 'slime_blue', 'goblin', 'goblin_archer', 'wisp', 'slime_red'], levelRange: [1, 20], bg: 'forest', map: { x: 40, y: 50 } },
  { id: 'dungeon', name: '잊혀진 지하묘지', nameEn: 'FORGOTTEN CATACOMBS', desc: '해골과 암흑기사가 잠든 지하묘지. 좋은 장비를 떨어뜨린다. (Lv 10 이상, 상한 없음)', kind: 'field', pool: ['skeleton', 'skeleton_warrior', 'skeleton_mage', 'imp', 'dark_knight', 'gargoyle', 'wraith', 'black_paladin', 'golem'], levelRange: [10, 1000000], bg: 'dungeon', unlock: { rank: 'D', text: 'Lv 10 · 탑 10층 · 보스 1종 달성 시 해금' }, map: { x: 62, y: 76 } },
  { id: 'arena', name: '투기장', nameEn: 'ARENA', desc: '강화된 엘리트 몬스터와 싸운다. 보상 2배, 영웅 장비 확률 상승.', kind: 'arena', bg: 'arena', unlock: { rank: 'C', floor: 13, text: 'Lv 15 · 탑 15층 · 보스 3종 달성 시 해금' }, map: { x: 80, y: 52 } },
  { id: 'mine', name: '황금 광산', nameEn: 'GOLDEN MINE', desc: '금맥을 지키는 황금 몬스터들이 우글거리는 광산. 몬스터를 연달아 쓰러뜨리면 골드가 쏟아진다. 깊이 내려갈수록 강하지만 골드 배율이 커진다. (EXP는 적게 줌)', kind: 'mine', bg: 'mine', map: { x: 27, y: 24 } },
  { id: 'tower', name: '시련의 탑', nameEn: 'TOWER OF TRIALS', desc: '구름 너머로 끝없이 솟은 탑. 100층 정상에 무엇이 있는지 아무도 모른다.', kind: 'tower', bg: 'tower', map: { x: 58, y: 22 } },
];

// ── Golden Mine (황금 광산) ─────────────────────────────────
// B1~B4 are hand-made; after that a new depth opens every MINE_STEP levels,
// forever, each one tuned to the level it opens at and paying more than the last.
// Each depth covers a level band (its unlock level up to the next depth's): inside
// the band its monsters follow the player's level, above it they stay at the
// band's top — so the deepest open depth always matches you, and older depths
// get easier (and pay less) as you outgrow them.
export interface MineDepth {
  depth: number;
  name: string;
  desc: string;
  /** Monster level = player level (capped at the top of this depth's band) + this. */
  levelOffset: number;
  waves: number;
  /** Gold multiplier on everything the run drops. */
  goldMult: number;
  minLevel: number;
  /** The last wave is this monster (elite). */
  finale?: string;
  /** Chance per wave that a Treasure Goblin shows up instead (MINE.goblinChance if unset). */
  goblinChance?: number;
}

/** Levels between two depths after the hand-made ones. */
export const MINE_STEP = 10;
/** Deepest depth the game will ever generate (far beyond any real level). */
export const MINE_MAX_DEPTH = 100_000;

const MINE_THEMES: { name: string; desc: string }[] = [
  { name: '수정 동굴', desc: '금맥 사이로 수정이 빛나는 동굴.' },
  { name: '용암 갱도', desc: '녹아내린 금이 용암처럼 흐르는 뜨거운 갱도.' },
  { name: '심연의 광맥', desc: '빛이 닿지 않는 깊은 곳에서 금빛만 번쩍인다.' },
  { name: '고대 금고', desc: '잊혀진 왕국이 숨겨 둔 금고. 금화가 산처럼 쌓여 있다.' },
  { name: '용의 둥지', desc: '황금 용들이 금을 모아 둥지를 튼 곳.' },
  { name: '별빛 광맥', desc: '별이 떨어져 생긴 광맥. 금이 별처럼 반짝인다.' },
  { name: '마그마 심층', desc: '땅의 심장 가까이, 금이 끓어오르는 심층.' },
  { name: '황금 왕국 유적', desc: '전설의 황금 왕국이 잠든 유적.' },
  { name: '혼돈의 광맥', desc: '금맥이 뒤엉킨 혼돈의 갱도. 몬스터가 들끓는다.' },
  { name: '태초의 금광', desc: '세상이 처음 만들어질 때 생긴 금광.' },
];

const HAND_MADE_DEPTHS: MineDepth[] = [
  { depth: 1, name: '얕은 갱도', desc: '입구 근처의 갱도. 몬스터가 나보다 조금 약하다.', levelOffset: -2, waves: 3, goldMult: 1, minLevel: 1 },
  { depth: 2, name: '깊은 갱도', desc: '어둠 속에서 금빛이 번쩍인다. 나와 같은 레벨의 몬스터.', levelOffset: 0, waves: 3, goldMult: 1.2, minLevel: 10 },
  { depth: 3, name: '황금 광맥', desc: '벽 전체가 금으로 된 광맥. 몬스터가 더 강하고 4연전.', levelOffset: 2, waves: 4, goldMult: 1.5, minLevel: 25 },
  { depth: 4, name: '용의 금고', desc: '마지막에 금화 더미 위에 잠든 황금 용이 깨어난다.', levelOffset: 3, waves: 4, goldMult: 2, minLevel: 40, finale: 'gold_dragon' },
];

export const MINE = {
  pool: ['slime_gold', 'goblin_miner', 'gem_imp', 'golem_gold'],
  /** Chance per wave that a Treasure Goblin shows up instead. */
  goblinChance: 0.1,
  /** Mine runs are about gold: EXP is cut. */
  expMult: 0.5,
  /** Mine monsters are sized to the character you bring so a fight is a back-and-forth (티키타카):
   *  each takes about this many turns of your real damage (skills, ultimates, pets included)… */
  turnsToKill: 6,
  /** …the finale (황금 용) this many. */
  finaleTurns: 10,
  /** Long fights: the mine's golden air restores this % of max MP every round, so skills keep flowing. */
  mpRegen: 6,
  /** Fights are only stretched as far as you can take it: a whole run may cost at most about this share
   *  of your HP (net of healing), so a character the monsters already hurt a lot gets shorter fights. */
  hpBudget: 0.5,
  /** …but they hit hard: a plain monster attack takes about this share of your max HP after your DEF
   *  and damage reduction, so about three hits finish you (guard, dodge, shields and heals still help). */
  hitShare: 0.36,
  /** The hand-made depths (B1~B4); deeper ones come from getMineDepth. */
  depths: HAND_MADE_DEPTHS,
};

/** Level a depth opens at: B1~B4 as listed, then every MINE_STEP levels. */
export function mineMinLevel(depth: number): number {
  const last = HAND_MADE_DEPTHS[HAND_MADE_DEPTHS.length - 1];
  if (depth <= last.depth) return HAND_MADE_DEPTHS[Math.max(0, depth - 1)].minLevel;
  return last.minLevel + (depth - last.depth) * MINE_STEP;
}

/** Deepest depth open at this player level. */
export function deepestMineDepth(level: number): number {
  const last = HAND_MADE_DEPTHS[HAND_MADE_DEPTHS.length - 1];
  if (level < last.minLevel) return [...HAND_MADE_DEPTHS].reverse().find((d) => level >= d.minLevel)?.depth ?? 1;
  return Math.min(MINE_MAX_DEPTH, last.depth + Math.floor((level - last.minLevel) / MINE_STEP));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Any depth (1 … MINE_MAX_DEPTH): hand-made for B1~B4, generated after that. */
export function getMineDepth(depth: number): MineDepth {
  const n = Math.max(1, Math.min(MINE_MAX_DEPTH, Math.floor(depth) || 1));
  const last = HAND_MADE_DEPTHS[HAND_MADE_DEPTHS.length - 1];
  if (n <= last.depth) return HAND_MADE_DEPTHS[n - 1];
  const k = n - last.depth; // 1, 2, 3, … below B4
  const theme = MINE_THEMES[(k - 1) % MINE_THEMES.length];
  const lap = Math.floor((k - 1) / MINE_THEMES.length);
  const minLevel = mineMinLevel(n);
  return {
    depth: n,
    name: lap ? `${theme.name} ${lap + 1}구역` : theme.name,
    desc: `${theme.desc} Lv ${minLevel}부터 열리는 광산. 마지막에 황금 용이 깨어난다.`,
    // same difficulty as B4 at your level (4 waves ending with the Golden Dragon, +3 levels);
    // what keeps growing is the reward
    levelOffset: 3,
    waves: 4,
    // climbs gently from B4's ×2 (+0.1 per depth): the monsters' own gold already grows
    // with their level, so a steep multiplier on top would explode deep down
    goldMult: round1(last.goldMult + 0.1 * k),
    minLevel,
    finale: 'gold_dragon',
    // the Treasure Goblin gets a little more common the deeper you go (up to 25%)
    goblinChance: Math.min(0.25, round1((MINE.goblinChance + 0.005 * k) * 1000) / 1000),
  };
}

/** Monster level of a depth for a player of `playerLevel` (capped at the top of the depth's band). */
export function mineMonsterLevel(dp: MineDepth, playerLevel: number): number {
  const top = mineMinLevel(dp.depth + 1) - 1;
  return Math.max(1, Math.min(playerLevel, top) + dp.levelOffset);
}

export function getLocation(id: string) {
  return LOCATIONS.find((l) => l.id === id)!;
}

// ── Gacha ───────────────────────────────────────────────────
export const GACHA = {
  single: goldPrice(300),
  multi: goldPrice(2700),
  auto: goldPrice(500), // per pull — auto summon is a premium convenience (single 300, 10-pull 270 per pull, base prices)
  autoMaxPulls: [10, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 20000, 30000, 50000, 100000, 300000, 500000, 1000000] as const,
  /** Hard cap for one auto-summon run. */
  autoMaxCap: 1_000_000,
  /**
   * About how many items one auto run may put into the bag. Runs big enough to go past it sell the
   * gear below a keep grade on the spot (see `minAutoKeep`), so the bag and the save stay small.
   */
  autoBagLimit: 10_000,
  /** Pulls per step of a long auto run (the screen shows progress between steps). */
  autoChunk: 25_000,
  pity: 60, // guaranteed Legendary+ after this many pulls without one
  rates: [
    ['common', 45],
    ['uncommon', 30],
    ['rare', 15],
    ['epic', 7.5],
    ['legendary', 2.2],
    ['mythic', 0.3],
    ['s', 0.05],
    ['ss', 0.01],
  ] as [Rarity, number][],
};

/**
 * Bulk premium (대량 소환 프리미엄): the more pulls one auto / bulk run is set to,
 * the higher the price of every pull in it. [up to this many pulls, +% on the base price]
 */
export const BULK_PREMIUM: [number, number][] = [
  [50, 0],
  [100, 20],
  [300, 40],
  [500, 60],
  [1000, 80],
  [3000, 120],
  [5000, 160],
  [10000, 200],
  // past 10,000 pulls the premium climbs steeply
  [20000, 400],
  [30000, 600],
  [50000, 900],
  [100000, 1400],
  [300000, 2400],
  [500000, 3400],
  [1000000, 4900],
];

/** Premium (%) for a run of `count` pulls. */
export function bulkPremiumPct(count: number): number {
  for (const [upTo, pct] of BULK_PREMIUM) if (count <= upTo) return pct;
  return BULK_PREMIUM[BULK_PREMIUM.length - 1][1];
}

/** A base price with the bulk premium for `count` pulls (rounded to 10 G). */
export function withBulkPremium(base: number, count: number): number {
  return Math.round((base * (1 + bulkPremiumPct(count) / 100)) / 10) * 10;
}

// ── Treasure chests ─────────────────────────────────────────
export const CHESTS: Record<ChestTier, { gold: [number, number]; items: number; weights: [Rarity, number][]; guarantee?: Rarity[] }> = {
  bronze: { gold: [150, 450], items: 1, weights: [['common', 50], ['uncommon', 35], ['rare', 13], ['epic', 2]] },
  silver: { gold: [500, 1300], items: 2, weights: [['uncommon', 40], ['rare', 40], ['epic', 17], ['legendary', 3]] },
  gold: { gold: [1500, 3250], items: 2, weights: [['rare', 45], ['epic', 40], ['legendary', 13], ['mythic', 2]], guarantee: ['epic', 'legendary', 'mythic'] },
};

// ── Floor-7 slot machine ────────────────────────────────────
export const SLOT_SYMBOLS = ['seven', 'gem', 'coin', 'potion', 'star'] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];
export const SLOT_WEIGHTS: Record<SlotSymbol, number> = { seven: 12, gem: 16, coin: 26, potion: 24, star: 22 };

// ── Knowledge quiz (floor 13 seals) ─────────────────────────
export interface QuizQ {
  q: string;
  options: string[];
  answer: number;
  subject: string;
}

export const QUIZ: QuizQ[] = [
  { subject: '화학', q: '물 분자(H₂O)의 결합각에 가장 가까운 값은?', options: ['90°', '104.5°', '109.5°', '120°'], answer: 1 },
  { subject: '화학', q: '아보가드로수에 가장 가까운 값은?', options: ['3.00×10⁸', '6.02×10²³', '1.60×10⁻¹⁹', '9.81×10¹'], answer: 1 },
  { subject: '화학', q: '0°C, 1기압에서 이상 기체 1몰의 부피는 약?', options: ['11.2 L', '22.4 L', '24.5 L', '1.0 L'], answer: 1 },
  { subject: '화학', q: '망가니즈(Mn)의 산화수가 +7인 화합물은?', options: ['MnO₂', 'KMnO₄', 'MnCl₂', 'Mn₂O₃'], answer: 1 },
  { subject: '화학', q: 'pH가 3인 수용액의 [H⁺]는?', options: ['3 M', '1×10⁻³ M', '1×10⁻¹¹ M', '0.3 M'], answer: 1 },
  { subject: '화학', q: '메테인(CH₄) 분자의 구조는?', options: ['평면 삼각형', '굽은형', '정사면체', '직선형'], answer: 2 },
  { subject: '화학', q: '전자 배치가 1s² 2s² 2p⁶ 3s¹ 인 원소는?', options: ['Ne', 'Na', 'Mg', 'K'], answer: 1 },
  { subject: '화학', q: '같은 주기에서 원자 번호가 커질수록 원자 반지름은 대체로?', options: ['커진다', '작아진다', '변하지 않는다', '불규칙하다'], answer: 1 },
  { subject: '화학', q: 'ΔH < 0 인 반응은?', options: ['흡열 반응', '발열 반응', '중화 반응만', '상태 변화만'], answer: 1 },
  { subject: '화학', q: '발열 반응이 평형일 때 온도를 높이면 평형은?', options: ['정반응 쪽으로', '역반응 쪽으로', '이동하지 않음', '반응이 멈춤'], answer: 1 },
  { subject: '물리', q: '힘의 단위 N(뉴턴)을 SI 기본 단위로 나타내면?', options: ['kg·m/s', 'kg·m/s²', 'kg·m²/s²', 'J/s'], answer: 1 },
  { subject: '물리', q: '지표면 근처에서 자유 낙하하는 물체의 가속도는 약?', options: ['1.6 m/s²', '9.8 m/s²', '3.0 m/s²', '98 m/s²'], answer: 1 },
  { subject: '물리', q: '질량 2 kg인 물체가 3 m/s로 움직일 때 운동 에너지는?', options: ['3 J', '6 J', '9 J', '18 J'], answer: 2 },
  { subject: '물리', q: '진공에서 빛의 속력은 약?', options: ['3×10⁵ m/s', '3×10⁸ m/s', '3×10¹⁰ m/s', '340 m/s'], answer: 1 },
  { subject: '물리', q: '저항값이 R인 저항 두 개를 병렬로 연결한 합성 저항은?', options: ['2R', 'R', 'R/2', 'R/4'], answer: 2 },
  { subject: '물리', q: '파동의 속력 v, 진동수 f, 파장 λ의 관계는?', options: ['v = f/λ', 'v = fλ', 'v = λ/f', 'v = f + λ'], answer: 1 },
  { subject: '물리', q: '등속 원운동하는 물체의 가속도 방향은?', options: ['운동 방향', '원의 중심 방향', '원의 바깥 방향', '가속도가 0'], answer: 1 },
  { subject: '물리', q: '광전 효과에서 튀어나오는 전자의 최대 운동 에너지를 결정하는 것은?', options: ['빛의 세기', '빛의 진동수', '비춘 시간', '금속의 질량'], answer: 1 },
  { subject: '물리', q: '운동량의 단위는?', options: ['kg·m/s', 'kg·m/s²', 'N/m', 'J·s'], answer: 0 },
  { subject: '물리', q: '특수 상대성 이론에 따르면, 빠르게 움직이는 시계는 정지한 관찰자가 볼 때?', options: ['빠르게 간다', '느리게 간다', '똑같이 간다', '멈춘다'], answer: 1 },
  { subject: '수학', q: 'f(x) = x³ 일 때 f′(2)의 값은?', options: ['6', '8', '12', '4'], answer: 2 },
  { subject: '수학', q: '∫₀¹ 2x dx 의 값은?', options: ['1/2', '1', '2', '0'], answer: 1 },
  { subject: '수학', q: 'log₂ 32 의 값은?', options: ['4', '5', '6', '16'], answer: 1 },
  { subject: '수학', q: 'sin²θ + cos²θ 의 값은?', options: ['0', '1', '2', 'tanθ'], answer: 1 },
  { subject: '수학', q: '등차수열 2, 5, 8, … 의 10번째 항은?', options: ['26', '29', '32', '30'], answer: 1 },
  { subject: '수학', q: '이차방정식 x² − 5x + 6 = 0 의 두 근의 합은?', options: ['−5', '5', '6', '−6'], answer: 1 },
  { subject: '수학', q: 'lim(x→0) (sin x)/x 의 값은?', options: ['0', '1', '∞', '존재하지 않음'], answer: 1 },
  { subject: '수학', q: '5! 의 값은?', options: ['25', '60', '120', '720'], answer: 2 },
  { subject: '기하', q: '두 변의 길이가 3, 4인 직각삼각형의 빗변의 길이는?', options: ['5', '6', '7', '√7'], answer: 0 },
  { subject: '기하', q: '원 x² + y² = 25 의 반지름은?', options: ['5', '25', '√5', '10'], answer: 0 },
  { subject: '기하', q: '정육면체의 꼭짓점 개수는?', options: ['6', '8', '12', '4'], answer: 1 },
];
