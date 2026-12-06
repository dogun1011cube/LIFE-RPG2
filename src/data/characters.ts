import { getMonster } from './monsters';

// ─────────────────────────────────────────────────────────────
// Attack types (공격 유형) and playable characters.
// Each character uses exactly one attack type and has four skills
// bound to the Q / W / E / R keys.
// ─────────────────────────────────────────────────────────────

/**
 * Balance patch (펫 너프 · 캐릭터 버프): every hero gets this much more max HP, and their
 * attacks / skills / DoTs deal HERO_DMG_MULT × damage (pets are not affected).
 */
export const HERO_HP_MULT = 1.2;
export const HERO_DMG_MULT = 1.2;

export type AtkType = 'phys' | 'magic' | 'fire' | 'poison' | 'holy';
export const ATK_TYPES: AtkType[] = ['phys', 'magic', 'fire', 'poison', 'holy'];

export interface AtkTypeInfo {
  id: AtkType;
  ko: string;
  en: string;
  color: string;
  /** Stat the damage scales with. */
  stat: 'atk' | 'matk';
  /** Fraction of the enemy's DEF that this type ignores. */
  pierce: number;
  desc: string;
}

export const ATK_INFO: Record<AtkType, AtkTypeInfo> = {
  phys: { id: 'phys', ko: '물리', en: 'PHYSICAL', color: '#dee2e6', stat: 'atk', pierce: 0.2, desc: '공격력(ATK)으로 때린다. 방어력 20%를 무시하고, 치명타 피해가 +50% 더 강하다.' },
  magic: { id: 'magic', ko: '마법', en: 'MAGIC', color: '#74c0fc', stat: 'matk', pierce: 0.25, desc: '마법공격력(MATK)으로 때린다. 적 방어력을 25% 무시하고, 스킬이 방어를 더 꿰뚫는다.' },
  fire: { id: 'fire', ko: '화염', en: 'FIRE', color: '#ff922b', stat: 'matk', pierce: 0.2, desc: 'MATK로 때리고 적에게 화상(매 턴 지속 피해)을 입힌다.' },
  poison: { id: 'poison', ko: '독', en: 'POISON', color: '#94d82d', stat: 'matk', pierce: 0.5, desc: '직접 피해는 약하지만 독이 겹겹이 쌓여 매 턴 피해를 준다. 방어력 50% 무시.' },
  holy: { id: 'holy', ko: '신성', en: 'HOLY', color: '#ffe066', stat: 'matk', pierce: 0.25, desc: '방어력 25%를 무시하고, 피해의 일부를 HP로 흡수한다. 언데드에게 특효.' },
};

export type SkillKey = 'Q' | 'W' | 'E' | 'R';
export const SKILL_KEYS: SkillKey[] = ['Q', 'W', 'E', 'R'];

export type CSkillFx =
  | 'slash' | 'cleave' | 'insight' | 'gravity'
  | 'orb' | 'formula' | 'chain' | 'nova'
  | 'fire' | 'firepillar' | 'blaze' | 'meteor'
  | 'poison' | 'venom' | 'mist' | 'plague'
  | 'holy' | 'holypillar' | 'judge'
  | 'heal' | 'buff'
  // evolved ultimates (진화 단계부터 R)
  | 'sw_evo' | 'mg_evo' | 'pf_evo' | 'px_evo' | 'cl_evo'
  // chaos witch (혼돈의 마녀) + transformation forms
  | 'cw_orb' | 'cw_warp' | 'cw_mind' | 'cw_genesis'
  | 'vd_tendril' | 'vd_erase' | 'vd_devour' | 'vd_collapse'
  | 'ar_repulsor' | 'ar_missile' | 'ar_nano' | 'ar_cannon'
  | 'dm_bolt' | 'dm_dread' | 'dm_ward' | 'dm_edict'
  | 'tt_fist' | 'tt_gauntlet' | 'tt_roar' | 'tt_balance'
  | 'tm_bullet' | 'tm_stop' | 'tm_rewind' | 'tm_conquest'
  // Marvel traits (new skills)
  | 'vd_terror' | 'dm_bots' | 'dm_drain';

export interface CSkill {
  id: string;
  key: SkillKey;
  name: string;
  desc: string;
  /** A line the character really says in Marvel films / comics, shown as a subtitle while the skill plays. */
  line?: string;
  /** MP cost as % of max MP. */
  mpPct: number;
  /** Cooldown in turns (starts when used, resets every battle). */
  cd: number;
  /** Damage multiplier per hit (omit for non-damaging skills). */
  power?: number;
  hits?: number;
  pierce?: number; // extra DEF pierce (stacks with the type's)
  critBonus?: number;
  guaranteedCrit?: boolean;
  /** Heal the user for this fraction of the damage dealt. */
  lifesteal?: number;
  healPct?: number; // heal % of max HP
  buff?: { atkPct?: number; defPct?: number; turns: number };
  defDown?: { pct: number; turns: number };
  /** Damage over time: per-turn damage = coef × attack stat. */
  burn?: { coef: number; turns: number };
  poison?: { coef: number; turns: number };
  /** Immediately deal all remaining DoT damage × mult, and clear the DoTs. */
  burst?: number;
  /** Damage multiplier against undead/ghost/demon-type enemies. */
  undeadBonus?: number;
  /** The monster loses its next N actions (bosses: at most 1). */
  stun?: number;
  /** Erases this fraction of the monster's current HP (bosses take 35% of it). */
  hpCut?: number;
  /** Hits cycle through these attack types (one per hit) instead of the character's type. */
  cycleTypes?: AtkType[];
  /** Resets every other skill's cooldown. */
  cdReset?: boolean;
  /** Clears the user's poison and curse. */
  cleanse?: boolean;
  // ── Marvel form traits (see TRAIT below) ──
  /** Terror (공포): the monster deals pct% less damage and may freeze in fear. */
  terror?: { pct: number; turns: number };
  /** Damage multiplier against a terrified monster. */
  vsTerror?: number;
  /** JARVIS analysis (약점 분석): the monster takes pct% more damage from every hit. */
  mark?: { pct: number; turns: number };
  /** Nano shield of this % of max HP (absorbs damage first, TRAIT.shieldTurns turns). */
  shieldPct?: number;
  /** Fires the arc reactor: damage × (1 + energy / 100), using up the energy. */
  reactor?: boolean;
  /** Summons this many Doombots (up to TRAIT.botsMax). */
  bots?: number;
  /** Power absorption: the monster's ATK −pct% and the user's ATK +pct% for N turns. */
  drain?: { pct: number; turns: number };
  /** Every Doombot dives in and explodes for this damage multiplier (using them up). */
  botBlast?: number;
  /** Infinity Stones gained (Thanos). */
  stones?: number;
  /** Finger snap: erases TRAIT.snapPerStone of current HP per stone (all six: 50% and ×2 damage); uses up the stones. */
  snap?: boolean;
  /** Rewinds HP to its highest point in the last rounds (at least +15%). */
  rewind?: boolean;
  /** Every Kang variant joins with this many extra hits. */
  council?: number;
  fx: CSkillFx;
}

export type CharSprite = 'hero' | 'hero_mage' | 'hero_fire' | 'hero_poison' | 'hero_holy' | 'hero_witch' | 'hero_void' | 'hero_armor' | 'hero_doom' | 'hero_titan' | 'hero_time';

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  type: AtkType;
  rarity: 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
  color: string; // theme color
  desc: string;
  starter?: boolean;
  /** base = the 5 evolving characters, witch = the chaos witch, form = her transformations. */
  tier?: 'base' | 'witch' | 'form';
  /** Sprite key (see render/sprites.ts) */
  sprite: CharSprite;
  palette?: Record<string, string>;
  mods: { hp: number; def: number; atk: number; matk: number; crit: number };
  skills: CSkill[];
  /** Titles of the evolution stages 각성 / 진화 / 초월 / Legendary. */
  evoNames?: [string, string, string, string];
  /** The R skill from the 진화 stage on. */
  evoUlt?: CSkill;
  /** Passive trait of a transformation form (특성). */
  trait?: { name: string; desc: string };
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'swordsman',
    name: '견습 검사',
    title: '검사',
    type: 'phys',
    rarity: 'common',
    color: '#dee2e6',
    desc: '여정을 시작한 모험가 본인. 단단하고 치명타가 강한 물리 전사.',
    starter: true,
    sprite: 'hero',
    mods: { hp: 1.25, def: 1.2, atk: 1.25, matk: 1, crit: 4 },
    skills: [
      { id: 'sw_q', key: 'Q', name: '집중 베기', desc: '정신을 집중해 강하게 벤다. (물리 ×1.6)', mpPct: 6, cd: 0, power: 1.6, fx: 'slash' },
      { id: 'sw_w', key: 'W', name: '방패 가르기', desc: '방어구를 쪼갠다. (물리 ×1.4, 3턴간 적 방어 −30%)', mpPct: 10, cd: 3, power: 1.4, defDown: { pct: 30, turns: 3 }, fx: 'gravity' },
      { id: 'sw_e', key: 'E', name: '연속 베기', desc: '검을 세 번 휘두른다. (물리 ×0.85 × 3회, 치명타 +15%)', mpPct: 16, cd: 3, power: 0.85, hits: 3, critBonus: 15, fx: 'cleave' },
      { id: 'sw_r', key: 'R', name: '일섬', desc: '모든 힘을 담은 단 한 번의 베기. (물리 ×4.0, 치명타 +40%)', mpPct: 28, cd: 5, power: 4.0, critBonus: 40, fx: 'insight' },
    ],
    evoNames: ['각성 검사', '성검사', '검성', '천검의 군주'],
    evoUlt: { id: 'sw_r2', key: 'R', name: '천검난무', desc: '하늘을 가르는 수천 개의 검기가 쏟아진다. (물리 ×1.05 × 7회, 치명타 +30%)', mpPct: 30, cd: 5, power: 1.05, hits: 7, critBonus: 30, fx: 'sw_evo' },
  },
  {
    id: 'mage',
    name: '에테르',
    title: '마도사',
    type: 'magic',
    rarity: 'epic',
    color: '#74c0fc',
    desc: '공식을 마력으로 바꾸는 천재 마도사. 방어를 무시하는 강력한 마법.',
    sprite: 'hero_mage',
    palette: {},
    mods: { hp: 1.0, def: 0.95, atk: 1, matk: 1.2, crit: 0 },
    skills: [
      { id: 'mg_q', key: 'Q', name: '마력탄', desc: '압축한 마력을 쏜다. (마법 ×1.5)', mpPct: 6, cd: 0, power: 1.5, fx: 'orb' },
      { id: 'mg_w', key: 'W', name: '공식 폭발', desc: '외운 공식을 터뜨린다. (마법 ×2.0, 방어 추가 20% 무시)', mpPct: 10, cd: 2, power: 2.0, pierce: 0.2, fx: 'formula' },
      { id: 'mg_e', key: 'E', name: '연쇄 반응', desc: '연속으로 폭발한다. (마법 ×0.95 × 3회)', mpPct: 16, cd: 3, power: 0.95, hits: 3, fx: 'chain' },
      { id: 'mg_r', key: 'R', name: '유레카', desc: '깨달음의 빛이 폭발한다. (마법 ×3.7, 방어 추가 25% 무시)', mpPct: 28, cd: 5, power: 3.7, pierce: 0.25, fx: 'nova' },
    ],
    evoNames: ['각성 마도사', '대마도사', '현자', '시공의 대현자'],
    evoUlt: { id: 'mg_r2', key: 'R', name: '아카식 레코드', desc: '세계의 모든 공식이 한 점에 모인다. (마법 ×6.2, 방어 추가 45% 무시)', mpPct: 30, cd: 5, power: 6.2, pierce: 0.45, fx: 'mg_evo' },
  },
  {
    id: 'pyro',
    name: '이그니스',
    title: '화염술사',
    type: 'fire',
    rarity: 'epic',
    color: '#ff922b',
    desc: '연소 반응을 다루는 화염술사. 화상으로 오래 태울수록 강해진다.',
    sprite: 'hero_fire',
    palette: {},
    mods: { hp: 1.0, def: 0.95, atk: 1, matk: 1.25, crit: 3 },
    skills: [
      { id: 'pf_q', key: 'Q', name: '화염구', desc: '불덩이를 던진다. (화염 ×1.3, 3턴 화상)', mpPct: 6, cd: 0, power: 1.3, burn: { coef: 0.34, turns: 3 }, fx: 'fire' },
      { id: 'pf_w', key: 'W', name: '불기둥', desc: '땅에서 불기둥이 솟는다. (화염 ×1.7, 4턴 강한 화상)', mpPct: 10, cd: 2, power: 1.7, burn: { coef: 0.48, turns: 4 }, fx: 'firepillar' },
      { id: 'pf_e', key: 'E', name: '폭염 폭발', desc: '쌓인 화상을 한꺼번에 터뜨린다. (화염 ×1.0 + 남은 화상 피해 ×1.3 즉시 폭발)', mpPct: 16, cd: 3, power: 1.0, burst: 1.3, fx: 'blaze' },
      { id: 'pf_r', key: 'R', name: '태양 낙하', desc: '작은 태양을 떨어뜨린다. (화염 ×3.3, 5턴 맹렬한 화상)', mpPct: 28, cd: 5, power: 3.3, burn: { coef: 0.66, turns: 5 }, fx: 'meteor' },
    ],
    evoNames: ['각성 화염술사', '업화술사', '염제', '태양의 화신'],
    evoUlt: { id: 'pf_r2', key: 'R', name: '초신성', desc: '별이 폭발하는 순간을 재현한다. (화염 ×5.4, 6턴 업화)', mpPct: 30, cd: 5, power: 5.4, burn: { coef: 0.95, turns: 6 }, fx: 'pf_evo' },
  },
  {
    id: 'toxin',
    name: '비올라',
    title: '독술사',
    type: 'poison',
    rarity: 'epic',
    color: '#94d82d',
    desc: '약을 조제하는 독술사. 독을 겹겹이 쌓아 끈질기게 적을 녹인다.',
    sprite: 'hero_poison',
    palette: {},
    mods: { hp: 1.0, def: 1.0, atk: 1, matk: 1.25, crit: 6 },
    skills: [
      { id: 'px_q', key: 'Q', name: '독침', desc: '독을 바른 침을 쏜다. (독 ×0.9, 4턴 중독)', mpPct: 6, cd: 0, power: 0.9, poison: { coef: 0.4, turns: 4 }, fx: 'poison' },
      { id: 'px_w', key: 'W', name: '맹독 도포', desc: '강한 독을 퍼붓는다. (독 ×1.0, 4턴 맹독)', mpPct: 10, cd: 2, power: 1.0, poison: { coef: 0.6, turns: 4 }, fx: 'venom' },
      { id: 'px_e', key: 'E', name: '부식 안개', desc: '갑옷을 녹이는 안개. (독 ×0.8, 3턴간 적 방어 −35%, 4턴 중독)', mpPct: 16, cd: 3, power: 0.8, defDown: { pct: 35, turns: 3 }, poison: { coef: 0.42, turns: 4 }, fx: 'mist' },
      { id: 'px_r', key: 'R', name: '팬데믹', desc: '독이 폭발적으로 번진다. (독 ×1.2 + 남은 독 피해 ×1.6 즉시 폭발 + 6턴 맹독)', mpPct: 28, cd: 5, power: 1.2, burst: 1.6, poison: { coef: 0.72, turns: 6 }, fx: 'plague' },
    ],
    evoNames: ['각성 독술사', '맹독술사', '역병의 군주', '절멸의 여왕'],
    evoUlt: { id: 'px_r2', key: 'R', name: '절멸의 역병', desc: '모든 생명을 녹이는 역병. (독 ×1.6 + 남은 독 피해 ×2.3 즉시 폭발 + 6턴 절멸독)', mpPct: 30, cd: 5, power: 1.6, burst: 2.3, poison: { coef: 0.95, turns: 6 }, fx: 'px_evo' },
  },
  {
    id: 'cleric',
    name: '세라핌',
    title: '성직자',
    type: 'holy',
    rarity: 'legendary',
    color: '#ffe066',
    desc: '새벽의 빛을 받드는 성직자. 피해를 흡수해 오래 버티고, 언데드를 정화한다.',
    sprite: 'hero_holy',
    palette: {},
    mods: { hp: 1.15, def: 1.05, atk: 1, matk: 1.2, crit: 0 },
    skills: [
      { id: 'cl_q', key: 'Q', name: '성광', desc: '빛의 화살. (신성 ×1.4, 피해의 15% 흡수)', mpPct: 6, cd: 0, power: 1.4, lifesteal: 0.15, fx: 'holy' },
      { id: 'cl_w', key: 'W', name: '심판의 빛', desc: '죄를 묻는 빛기둥. (신성 ×1.8, 언데드에게 ×1.5)', mpPct: 10, cd: 2, power: 1.8, undeadBonus: 1.5, fx: 'holypillar' },
      { id: 'cl_e', key: 'E', name: '축복', desc: '치유와 가호. (최대 HP 30% 회복, 3턴간 방어 +35%)', mpPct: 16, cd: 4, healPct: 30, buff: { defPct: 35, turns: 3 }, fx: 'heal' },
      { id: 'cl_r', key: 'R', name: '천벌', desc: '하늘이 내리는 벌. (신성 ×3.4, 방어 추가 20% 무시, 언데드 ×1.5, 피해의 25% 흡수)', mpPct: 28, cd: 5, power: 3.4, pierce: 0.2, undeadBonus: 1.5, lifesteal: 0.25, fx: 'judge' },
    ],
    evoNames: ['각성 성직자', '대주교', '성자', '빛의 화신'],
    evoUlt: { id: 'cl_r2', key: 'R', name: '최후의 심판', desc: '하늘이 열리고 심판의 빛이 내린다. (신성 ×5.6, 방어 추가 25% 무시, 언데드 ×1.8, 피해의 35% 흡수)', mpPct: 30, cd: 5, power: 5.6, pierce: 0.25, undeadBonus: 1.8, lifesteal: 0.35, fx: 'cl_evo' },
  },
];

// ── Chaos witch (혼돈의 마녀) and her transformation forms ─────
// The five base characters at Legendary fuse into the witch. After that the character summon
// offers her five forms instead (500 shards each); in battle she can turn into any unlocked form.
const WITCH_MODS = { hp: 2.9, def: 2.7, atk: 2.9, matk: 2.9, crit: 12 };

export const WITCH: CharacterDef = {
  id: 'witch',
  name: 'Scarlet Witch',
  title: 'Scarlet Witch',
  type: 'magic',
  rarity: 'mythic',
  color: '#ff3d7f',
  desc: 'Legendary에 이른 다섯 영웅이 하나로 합쳐져 태어난 마녀. 현실을 비트는 혼돈 마법을 쓰고, 출전한 뒤 전투 중에 해금한 형태로 자유롭게 변신한다.',
  tier: 'witch',
  sprite: 'hero_witch',
  mods: WITCH_MODS,
  skills: [
    { id: 'cw_q', key: 'Q', name: 'Hex Bolt', line: "I can't control their fear. Only my own.", desc: '진홍빛 헥스 에너지를 쏜다. (마법 ×2.0)', mpPct: 6, cd: 0, power: 2.0, fx: 'cw_orb' },
    { id: 'cw_w', key: 'W', name: 'Chaos Magic', line: 'This is chaos magic, Wanda. And that makes you the Scarlet Witch.', desc: '현실을 비틀어 적의 방어를 무너뜨린다. (마법 ×2.4, 방어 추가 20% 무시, 3턴간 적 방어 −40%)', mpPct: 10, cd: 2, power: 2.4, pierce: 0.2, defDown: { pct: 40, turns: 3 }, fx: 'cw_warp' },
    { id: 'cw_e', key: 'E', name: 'Westview Hex', line: "You break the rules and become a hero. I do it and I become the enemy. That doesn't seem fair.", desc: '적의 정신을 붙잡는다. (마법 ×1.6, 적이 1턴 동안 행동 불가)', mpPct: 16, cd: 5, power: 1.6, stun: 1, fx: 'cw_mind' },
    { id: 'cw_r', key: 'R', name: 'Reality Warp', line: 'You took everything from me.', desc: '현실 전체를 혼돈으로 다시 쓴다. (마법 ×1.25 × 6회, 방어 추가 30% 무시)', mpPct: 30, cd: 5, power: 1.25, hits: 6, pierce: 0.3, fx: 'cw_genesis' },
  ],
};

export const WITCH_FORMS: CharacterDef[] = [
  {
    id: 'void',
    name: 'The Void',
    title: "Sentry's Shadow",
    type: 'poison',
    rarity: 'mythic',
    color: '#9d4edd',
    desc: 'Sentry의 어두운 그림자, 빛조차 삼키는 공허 그 자체. 원자 하나만 남아도 다시 태어나고, 적의 공포를 먹고 자란다.',
    tier: 'form',
    sprite: 'hero_void',
    mods: WITCH_MODS,
    trait: { name: 'Undying Void', desc: 'HP가 0이 되면 전투마다 한 번, 어둠에서 다시 태어나 HP 50%로 부활 (독·저주 해제) · The Void로 있는 동안 매 턴 HP 5% 재생' },
    skills: [
      { id: 'vd_q', key: 'Q', name: 'Abyssal Glimpse', line: 'Look into the dark.', desc: '순간이동해 심연 깊은 곳의 힘을 코앞에서 터뜨린다. (독 ×1.7, 4턴 공허 침식)', mpPct: 6, cd: 0, power: 1.7, poison: { coef: 0.6, turns: 4 }, fx: 'vd_tendril' },
      { id: 'vd_w', key: 'W', name: 'Existential Threat', line: 'Your fear feeds the Void.', desc: '응축된 어둠을 모아 터뜨려 적을 공포에 빠뜨린다. (독 ×1.4, 3턴 공포: 적이 주는 피해 −40%, 매 턴 25% 확률로 공포에 얼어붙음 · 보스 12%)', mpPct: 12, cd: 3, power: 1.4, terror: { pct: 40, turns: 3 }, fx: 'vd_terror' },
      { id: 'vd_e', key: 'E', name: 'Channel the Void', line: 'The Void swallows everything.', desc: '블랙홀이 열려 적을 통째로 삼킨다. (독 ×2.0, 공포에 질린 적에게 피해 ×1.6, 피해의 45% 흡수)', mpPct: 14, cd: 3, power: 2.0, vsTerror: 1.6, lifesteal: 0.45, fx: 'vd_devour' },
      { id: 'vd_r', key: 'R', name: 'Conquer the Void', line: 'The power of a million exploding suns.', desc: 'Sentry가 잠시 공허를 누르고 적의 주위에 갓 태어난 태양을 피워 올린다. (독 ×1.8 + 남은 독 피해 ×2.2 즉시 폭발 + 적 현재 HP 12% 삭제 + 6턴 공허 침식)', mpPct: 30, cd: 5, power: 1.8, burst: 2.2, pierce: 0.2, hpCut: 0.12, poison: { coef: 0.95, turns: 6 }, fx: 'vd_collapse' },
    ],
  },
  {
    id: 'armor',
    name: 'Iron Man',
    title: 'Armored Avenger',
    type: 'fire',
    rarity: 'mythic',
    color: '#4dd8ff',
    desc: '가슴의 Arc Reactor로 움직이는 슈트를 입은 천재 발명가. JARVIS가 약점을 분석하고, 나노 슈트가 몸을 지킨다.',
    tier: 'form',
    sprite: 'hero_armor',
    mods: WITCH_MODS,
    trait: { name: 'Arc Reactor', desc: 'Iron Man으로 행동할 때마다 리액터 에너지 +20 (최대 100) · Unibeam이 에너지를 모두 써서 1%당 피해 +1% (최대 ×2)' },
    skills: [
      { id: 'ar_q', key: 'Q', name: 'Repulsor Blast', line: 'Sometimes you gotta run before you can walk.', desc: '손바닥에서 추진 빔을 쏜다. (화염 ×2.1, 3턴 화상)', mpPct: 6, cd: 0, power: 2.1, burn: { coef: 0.35, turns: 3 }, fx: 'ar_repulsor' },
      { id: 'ar_w', key: 'W', name: 'House Party Protocol', line: 'JARVIS, House Party Protocol.', desc: 'JARVIS가 약점을 분석하고 대기 중이던 슈트들이 날아와 미사일을 일제히 쏜다. (화염 ×0.62 × 6회, 3턴간 약점 분석: 적이 받는 모든 피해 +25%)', mpPct: 12, cd: 3, power: 0.62, hits: 6, mark: { pct: 25, turns: 3 }, fx: 'ar_missile' },
      { id: 'ar_e', key: 'E', name: 'Armor Overdrive', line: 'Genius, billionaire, playboy, philanthropist.', desc: '슈트 출력을 한계까지 끌어올리고 나노 입자가 몸을 감싸 보호막이 된다. (최대 HP 35% 보호막 3턴 · 피해를 먼저 막아 줌, 3턴간 공격 +25%)', mpPct: 14, cd: 4, shieldPct: 35, buff: { atkPct: 25, turns: 3 }, fx: 'ar_nano' },
      { id: 'ar_r', key: 'R', name: 'Unibeam', line: 'I am... Iron Man.', desc: '가슴의 Arc Reactor를 최대 출력으로 개방한다. (화염 ×6.0, 방어 추가 35% 무시, 치명타 +25%, 4턴 화상 · 리액터 에너지 1%당 피해 +1%)', mpPct: 30, cd: 5, power: 6.0, pierce: 0.35, critBonus: 25, burn: { coef: 0.8, turns: 4 }, reactor: true, fx: 'ar_cannon' },
    ],
  },
  {
    id: 'doom',
    name: 'Doctor Doom',
    title: 'Monarch of Latveria',
    type: 'magic',
    rarity: 'mythic',
    color: '#b197fc',
    desc: '철가면 뒤에 얼굴을 숨긴 Latveria의 군주. 마법과 과학을 함께 다루고, Doombot 군단을 거느리며, 남의 힘을 빼앗아 제 것으로 만든다.',
    tier: 'form',
    sprite: 'hero_doom',
    mods: WITCH_MODS,
    trait: { name: 'Doombot Legion', desc: '변신하면 Doombot 1기가 함께 온다 (최대 3기) · Doom이 행동할 때마다 Doombot이 레이저로 추가 공격 (마법 ×0.45씩) · 적의 공격을 Doombot이 대신 맞아 준다 (1기당 1회)' },
    skills: [
      { id: 'dm_q', key: 'Q', name: 'Plasma Beam', line: 'You dare defy Doom?', desc: '두 손에서 플라즈마 광선이 뿜어진다. (마법 ×1.05 × 2회, 방어 추가 25% 무시)', mpPct: 6, cd: 0, power: 1.05, hits: 2, pierce: 0.25, fx: 'dm_bolt' },
      { id: 'dm_w', key: 'W', name: 'Photon Array', line: 'Doombots! Destroy them!', desc: 'Latveria의 Doombot이 순간이동해 와 광자탄을 일제히 쏜다. (마법 ×1.2, Doombot 2기 소환 · 최대 3기)', mpPct: 12, cd: 3, power: 1.2, bots: 2, fx: 'dm_bots' },
      { id: 'dm_e', key: 'E', name: 'Invocation of Sorcery', line: 'Your power belongs to Doom now.', desc: '마법을 불러내 적의 힘을 빨아들여 자신의 것으로 만든다. (마법 ×1.5, 3턴간 적 공격 −35% · 자신 공격 +35%, 독·저주 해제)', mpPct: 14, cd: 4, power: 1.5, drain: { pct: 35, turns: 3 }, cleanse: true, fx: 'dm_drain' },
      { id: 'dm_r', key: 'R', name: "Doom's Time", line: 'Kneel before Doom!', desc: '군주의 시간이 왔다. Doombot이 모두 돌진해 자폭한다. (마법 ×7.2, 방어 추가 40% 무시 + Doombot 1기당 마법 ×1.4)', mpPct: 32, cd: 5, power: 7.2, pierce: 0.4, botBlast: 1.4, fx: 'dm_edict' },
    ],
  },
  {
    id: 'titan',
    name: 'Thanos',
    title: 'The Mad Titan',
    type: 'phys',
    rarity: 'mythic',
    color: '#ffa94d',
    desc: 'Infinity Stone을 모으는 Mad Titan. 스톤을 하나씩 모을 때마다 강해지고, 여섯 개가 모이면 손가락을 튕겨 우주의 절반을 지운다.',
    tier: 'form',
    sprite: 'hero_titan',
    mods: WITCH_MODS,
    trait: { name: 'Infinity Stones', desc: '스킬을 쓸 때마다 스톤을 모은다 (Power → Space → Reality → Soul → Mind → Time) · 스톤마다 능력: Power 모든 피해 +15%, Space 회피 +15%, Reality 방어 무시 +15%, Soul 흡혈 +8%, Mind 치명타 +15%, Time 매 턴 HP 4% 회복 · 궁극기의 핑거 스냅이 스톤을 모두 쓴다' },
    skills: [
      { id: 'tt_q', key: 'Q', name: "I'll Do It Myself", line: "Fine. I'll do it myself.", desc: '건틀릿으로 내리친다. (물리 ×2.3, 치명타 +20%, 스톤 1개)', mpPct: 6, cd: 0, power: 2.3, critBonus: 20, stones: 1, fx: 'tt_fist' },
      { id: 'tt_w', key: 'W', name: 'Perfectly Balanced', line: 'Perfectly balanced, as all things should be.', desc: '건틀릿의 스톤이 차례로 빛난다. (물리→마법→화염→독→신성 ×0.95 × 5회, 매 타격 약점 판정, 스톤 2개)', mpPct: 12, cd: 3, power: 0.95, hits: 5, cycleTypes: ['phys', 'magic', 'fire', 'poison', 'holy'], stones: 2, fx: 'tt_gauntlet' },
      { id: 'tt_e', key: 'E', name: 'Dread It, Run From It', line: 'Dread it. Run from it. Destiny arrives all the same.', desc: '대지가 흔들리는 포효. (3턴간 공격 +50%, 3턴간 적 방어 −30%, 스톤 1개)', mpPct: 12, cd: 4, buff: { atkPct: 50, turns: 3 }, defDown: { pct: 30, turns: 3 }, stones: 1, fx: 'tt_roar' },
      { id: 'tt_r', key: 'R', name: 'I Am Inevitable', line: 'I am... inevitable.', desc: '모든 스톤이 빛나고, 손가락을 튕긴다. 핑거 스냅. (물리 ×3.0 + 스톤 1개당 적 현재 HP 8% 삭제 · 여섯 개 모두면 50% 삭제와 피해 ×2 · 보스는 35%만, 스톤을 모두 씀)', mpPct: 34, cd: 5, power: 3.0, snap: true, fx: 'tt_balance' },
    ],
  },
  {
    id: 'time',
    name: 'Kang',
    title: 'The Conqueror',
    type: 'holy',
    rarity: 'mythic',
    color: '#38d9a9',
    desc: '수천 개의 시간대를 정복한 Kang the Conqueror. 다른 시간대의 Kang들이 모여 Council을 이루고, 이미 본 미래의 공격은 피해 간다.',
    tier: 'form',
    sprite: 'hero_time',
    mods: WITCH_MODS,
    trait: { name: 'Council of Kangs', desc: 'Kang으로 있는 동안 매 턴 다른 시간대의 Kang이 1명씩 합류 (최대 5명) · Kang이 행동할 때마다 모든 Kang이 함께 쏜다 (신성 ×0.32씩) · 예지: 적의 공격을 20% 확률로 미리 보고 피한다' },
    skills: [
      { id: 'tm_q', key: 'Q', name: 'Prune', line: 'For crimes against the Sacred Timeline.', desc: '신성한 시간선에서 벗어난 변종을 지운다. 시간 탄환이 두 번 꽂힌다. (신성 ×1.0 × 2회, 피해의 15% 흡수)', mpPct: 6, cd: 0, power: 1.0, hits: 2, lifesteal: 0.15, fx: 'tm_bullet' },
      { id: 'tm_w', key: 'W', name: 'Time Collar', line: 'Your time is up.', desc: '적의 목에 Time Collar를 채워 시간을 멈춘다. (신성 ×1.4, 적 2턴 행동 불가 · 보스 1턴)', mpPct: 16, cd: 6, power: 1.4, stun: 2, fx: 'tm_stop' },
      { id: 'tm_e', key: 'E', name: 'Reset Charge', line: "I've done this a thousand times.", desc: 'Reset Charge를 터뜨려 자신의 시간선만 되돌린다. (HP를 최근 3턴 중 가장 높았던 때로 되돌림 · 최소 15% 회복, 다른 스킬 쿨타임 초기화, 독·저주 해제)', mpPct: 18, cd: 6, rewind: true, cdReset: true, cleanse: true, fx: 'tm_rewind' },
      { id: 'tm_r', key: 'R', name: 'Multiversal War', line: 'See you soon.', desc: 'Council of Kangs가 모든 시간대에서 한꺼번에 쳐들어온다. (신성 ×0.85 × 9회 + 합류한 Kang 1명당 2회, 방어 추가 20% 무시, 피해의 20% 흡수)', mpPct: 32, cd: 5, power: 0.85, hits: 9, council: 2, pierce: 0.2, lifesteal: 0.2, fx: 'tm_conquest' },
    ],
  },
];

/**
 * Name with title: the Marvel characters (the witch and her forms) go by English names, so theirs read
 * "Thanos, the Mad Titan"; the others keep the Korean "칭호 이름" order.
 */
export function fullName(ch: CharacterDef): string {
  if (ch.title === ch.name) return ch.name; // Scarlet Witch
  if (ch.tier === 'witch' || ch.tier === 'form') return `${ch.name}, ${ch.title.replace(/^The /, 'the ')}`;
  return `${ch.title} ${ch.name}`;
}

/** Shards to unlock one transformation form. */
export const FORM_SHARDS = 500;
/**
 * Witch transformation in battle: no cooldown (switch freely, it never uses the turn) and a short
 * attack buff — refreshed, never stacked, so switching back and forth gives no extra power.
 */
export const TRANSFORM = { cd: 0, atkPct: 25, turns: 2 };

/** Whether a character is one of the witch's forms (only reachable by transforming in battle). */
export function isFormOnly(ch: CharacterDef) {
  return ch.tier === 'form';
}

/** Numbers behind the forms' Marvel traits (특성). */
export const TRAIT = {
  /** Void: revive once at this % HP; regenerate this % every round. */
  voidRevivePct: 50,
  voidRegenPct: 5,
  /** Iron Man: reactor energy per action, cap. */
  reactorGain: 20,
  reactorMax: 100,
  shieldTurns: 3,
  /** Doctor Doom: Doombots (cap) and their laser. */
  botsMax: 3,
  botShot: 0.45,
  /** Kang: variants (cap), their shots, foresight dodge %. */
  variantsMax: 5,
  variantShot: 0.32,
  foresight: 20,
  /** Terror: freeze chance per monster action (bosses: half). */
  terrorFreeze: 0.25,
  /** Thanos: HP share erased per stone (all six: snapFull). */
  snapPerStone: 0.08,
  snapFull: 0.5,
};

/** The six Infinity Stones, in the order Thanos gathers them. */
export const INFINITY_STONES = [
  { id: 'power', ko: 'Power', color: '#b197fc', desc: '모든 피해 +15%' },
  { id: 'space', ko: 'Space', color: '#4dabf7', desc: '회피 +15%' },
  { id: 'reality', ko: 'Reality', color: '#ff4d4d', desc: '방어 무시 +15%' },
  { id: 'soul', ko: 'Soul', color: '#ff922b', desc: '흡혈 +8%' },
  { id: 'mind', ko: 'Mind', color: '#ffe066', desc: '치명타 +15%' },
  { id: 'time', ko: 'Time', color: '#51cf66', desc: '매 턴 HP 4% 회복' },
] as const;

export const ALL_CHARACTERS: CharacterDef[] = [...CHARACTERS, WITCH, ...WITCH_FORMS];
export const CHARACTER_MAP: Record<string, CharacterDef> = Object.fromEntries(ALL_CHARACTERS.map((c) => [c.id, c]));
export const FORM_IDS = WITCH_FORMS.map((f) => f.id);
export const isFormId = (id: string) => FORM_IDS.includes(id);
export const STARTER_CHARACTER = CHARACTERS.find((c) => c.starter)!.id;

export function getCharacter(id: string | undefined): CharacterDef {
  return (id && CHARACTER_MAP[id]) || CHARACTER_MAP[STARTER_CHARACTER];
}

/** MP cost of a skill. `mpSave` (%) comes from equipment such as tomes. */
export function skillMp(maxMp: number, sk: CSkill, mpSave = 0) {
  return Math.max(1, Math.ceil(((maxMp * sk.mpPct) / 100) * (1 - Math.min(50, Math.max(0, mpSave)) / 100)));
}

// ── Monster affinities (약점 / 내성 / 면역) ────────────────────
export interface Affinity {
  weak: AtkType[];
  resist: AtkType[];
  immune: AtkType[];
  undead: boolean;
}

export const AFFINITY_MULT = { weak: 1.3, resist: 0.8, immune: 0.5 };

const BY_SPRITE: Record<string, Partial<Affinity>> = {
  slime: { weak: ['fire'], immune: ['poison'] },
  goblin: { weak: ['magic', 'poison'] },
  skeleton: { weak: ['holy', 'fire'], immune: ['poison'], undead: true },
  knight: { weak: ['holy', 'magic'], resist: ['phys'] },
  ghost: { weak: ['holy', 'magic'], resist: ['phys'], immune: ['poison'], undead: true },
  imp: { weak: ['holy'], resist: ['fire'], undead: true },
  reaper: { weak: ['holy'], resist: ['phys'], immune: ['poison'], undead: true },
  dragon: { weak: ['magic'], resist: ['fire'] },
  golem: { weak: ['magic'], resist: ['phys'], immune: ['poison'] },
  lich: { weak: ['holy', 'phys'], resist: ['magic'], immune: ['poison'], undead: true },
  jester: {},
  dummy: {},
};

const BY_ID: Record<string, Partial<Affinity>> = {
  gargoyle: { weak: ['magic'], resist: ['phys', 'fire'], undead: false },
  frost_queen: { weak: ['fire'], resist: ['magic'], immune: ['poison'], undead: false },
  chimera: { weak: ['magic', 'poison'], resist: ['fire'] },
  guest13: { weak: ['holy'], undead: true },
  tower_master: {},
  archdemon: { weak: ['holy'], resist: ['fire'], undead: true },
};

export function affinityOf(defId: string): Affinity {
  const sprite = getMonster(defId).sprite;
  const base = BY_SPRITE[sprite] || {};
  const over = BY_ID[defId] || {};
  const m = { ...base, ...over };
  return { weak: m.weak || [], resist: m.resist || [], immune: m.immune || [], undead: !!m.undead };
}

export function affinityMult(defId: string, type: AtkType): number {
  const a = affinityOf(defId);
  if (a.immune.includes(type)) return AFFINITY_MULT.immune;
  if (a.resist.includes(type)) return AFFINITY_MULT.resist;
  if (a.weak.includes(type)) return AFFINITY_MULT.weak;
  return 1;
}
