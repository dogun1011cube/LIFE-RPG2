import { getItem, ITEMS, itemValue, RARITY_INFO } from '../data/items';
import { CHESTS } from '../data/world';
import type { Ctx, GrantCache } from './core';
import { addItem, clampVitals, grantCache, GameError, gainExp, gainGold, goldScale, isEquipped, plain, removeEntries, removeEntry, sfx, spendGold, toast } from './core';
import { deriveStats, levelFromExp } from './progression';
import { randInt, uid as makeUid, weighted } from './rng';
import { pickBalanced, rollItemOfRarity } from './loot';
import { isInvested } from './runes';
import type { AccessoryKind, ArmorMaterial, ChestTier, EquipPosition, GameState, InventoryEntry, ItemDef, Rarity, WeaponKind } from './types';
import { RARITIES, TOP_RARITY } from './types';
import { goldIncome, goldPrice } from '../data/economy';
import { getCharacter, isFormOnly } from '../data/characters';

export const MAX_PLUS = 10;
export const UPGRADE_RATES = [100, 95, 90, 80, 70, 60, 50, 40, 30, 20];

export function upgradeCost(entry: InventoryEntry) {
  const def = getItem(entry.itemId);
  const base = def.price || RARITY_INFO[def.rarity].value;
  return goldPrice(Math.ceil(Math.max(20, base * 0.22) * (entry.plus + 1)));
}

/** Share of an item's value paid back when selling. */
export const SELL_RATE = 0.6;

/** Gold one piece sells for — already ×100 like every gold income (paid with `gainGold(…, raw)`). */
export function sellPrice(entry: InventoryEntry) {
  return goldIncome(Math.max(1, Math.floor(itemValue(getItem(entry.itemId), entry.plus) * SELL_RATE)));
}

function entryOf(s: GameState, uid: string) {
  const e = s.inventory.find((x) => x.uid === uid);
  if (!e) throw new GameError('아이템을 찾을 수 없습니다.');
  return e;
}

export function positionsFor(slot: string): EquipPosition[] {
  return slot === 'accessory' ? ['acc1', 'acc2'] : [slot as EquipPosition];
}

export function equip(s: GameState, ctx: Ctx, uid: string, pos?: EquipPosition) {
  const e = entryOf(s, uid);
  const def = getItem(e.itemId);
  if (def.category !== 'equipment' || !def.slot) throw new GameError('장착할 수 없는 아이템입니다.');
  if (isEquipped(s, uid)) return;
  const positions = positionsFor(def.slot);
  const target = pos && positions.includes(pos) ? pos : positions.find((p) => !s.player.equipment[p]) ?? positions[0];
  s.player.equipment[target] = uid;
  clampVitals(s);
  toast(ctx, 'item', 'EQUIPPED', def.name);
  sfx(ctx, 'confirm');
}

export function unequip(s: GameState, ctx: Ctx, pos: EquipPosition) {
  const uid = s.player.equipment[pos];
  if (!uid) return;
  s.player.equipment[pos] = null;
  clampVitals(s);
  sfx(ctx, 'cancel');
}

export function sellItem(s: GameState, ctx: Ctx, uid: string, qty = 1) {
  const e = entryOf(s, uid);
  if (isEquipped(s, uid)) throw new GameError('장착 중인 아이템은 판매할 수 없습니다.');
  if (e.locked) throw new GameError('잠긴 아이템은 판매할 수 없어요. 우클릭(또는 잠금 버튼)으로 잠금을 해제하세요.');
  qty = Math.max(1, Math.min(qty, e.qty));
  const price = sellPrice(e) * qty;
  const def = getItem(e.itemId);
  removeEntry(s, uid, qty);
  gainGold(s, price, false, true);
  toast(ctx, 'gold', 'SOLD', `${def.name}${qty > 1 ? ' ×' + qty : ''} → +${price.toLocaleString()} G`);
  sfx(ctx, 'coin');
  return price;
}

// ── Lock & sell all ──────────────────────────────────────────
export function toggleLock(s: GameState, ctx: Ctx, uid: string) {
  const e = entryOf(s, uid);
  e.locked = !e.locked;
  sfx(ctx, e.locked ? 'confirm' : 'cancel');
  return !!e.locked;
}

export type SellScope = 'equipment' | 'all';

/**
 * Everything "sell all" would sell: never equipped or locked items, and only items
 * of grade `maxRarity` or lower (default: every grade).
 */
export function sellAllPreview(s: GameState, scope: SellScope, maxRarity: Rarity = TOP_RARITY) {
  const cap = RARITIES.indexOf(maxRarity);
  const epic = RARITIES.indexOf('epic');
  const equipped = equippedUids(s);
  const entries: InventoryEntry[] = [];
  let gold = 0;
  let count = 0;
  let skippedLocked = 0;
  let skippedEquipped = 0;
  let skippedHigher = 0;
  let highRarity = 0;
  for (const e of plain(s.inventory)) {
    const def = getItem(e.itemId);
    const inScope = scope === 'all' || def.category === 'equipment';
    const isEq = equipped.has(e.uid);
    if (isEq) skippedEquipped++;
    if (e.locked && inScope) skippedLocked++;
    if (isEq || e.locked || !inScope) continue;
    const ri = RARITIES.indexOf(def.rarity);
    if (ri > cap) {
      skippedHigher++;
      continue;
    }
    entries.push(e);
    gold += sellPrice(e) * e.qty;
    count += e.qty;
    if (ri >= epic) highRarity++;
  }
  return { entries, gold, count, skippedLocked, skippedEquipped, skippedHigher, highRarity };
}

export function sellAll(s: GameState, ctx: Ctx, scope: SellScope, maxRarity: Rarity = TOP_RARITY) {
  const p = sellAllPreview(s, scope, maxRarity);
  if (!p.entries.length) throw new GameError('판매할 아이템이 없습니다. (장착·잠금·선택한 등급보다 높은 아이템은 제외돼요)');
  removeEntries(s, new Map(p.entries.map((e) => [e.uid, e.qty])));
  const g = gainGold(s, p.gold, false, true);
  toast(ctx, 'gold', 'SOLD ALL', `${p.count}개 판매 → +${g.toLocaleString()} G (장착 ${p.skippedEquipped}·잠금 ${p.skippedLocked}·상위 등급 ${p.skippedHigher} 제외)`);
  sfx(ctx, 'coin');
  return { count: p.count, gold: g };
}

export function upgradeItem(s: GameState, ctx: Ctx, uid: string): boolean {
  const e = entryOf(s, uid);
  const def = getItem(e.itemId);
  if (def.category !== 'equipment') throw new GameError('장비만 강화할 수 있습니다.');
  if (e.plus >= MAX_PLUS) throw new GameError('이미 최대 강화 단계입니다.');
  const cost = upgradeCost(e);
  spendGold(s, cost);
  const rate = UPGRADE_RATES[e.plus];
  const ok = ctx.rng() * 100 < rate;
  if (ok) {
    e.plus += 1;
    s.stats.upgradesSucceeded += 1;
    toast(ctx, 'item', 'UPGRADE SUCCESS', `${def.name} +${e.plus}`);
    sfx(ctx, 'upgradeOk');
  } else {
    toast(ctx, 'warn', 'UPGRADE FAILED', `${def.name} 강화 실패 (장비는 무사합니다)`);
    sfx(ctx, 'upgradeFail');
  }
  clampVitals(s);
  return ok;
}

export interface ChestResult {
  gold: number;
  items: string[];
}

/** Rolls one chest's contents and adds the items; the gold is returned unpaid (raw). */
function rollChest(s: GameState, ctx: Ctx, tier: ChestTier, cache?: GrantCache) {
  const cfg = CHESTS[tier];
  const rawGold = randInt(ctx.rng, cfg.gold[0], cfg.gold[1]) * goldScale(s);
  const items: string[] = [];
  for (let i = 0; i < cfg.items; i++) {
    let rarity = weighted(ctx.rng, cfg.weights);
    if (i === 0 && cfg.guarantee && !cfg.guarantee.includes(rarity)) rarity = cfg.guarantee[0];
    const it = rollItemOfRarity(ctx.rng, rarity, { gacha: true });
    addItem(s, it.id, 1, ctx, false, cache);
    items.push(it.id);
  }
  s.stats.chestsOpened += 1;
  return { rawGold, items };
}

export function openChest(s: GameState, ctx: Ctx, tier: ChestTier): ChestResult {
  const r = rollChest(s, ctx, tier);
  return { gold: gainGold(s, r.rawGold, true), items: r.items };
}

export interface BulkOpenResult {
  itemId: string;
  opened: number;
  gold: number;
  /** Item ids from the chests, in order. */
  items: string[];
}

/** Items that can be opened many at a time (chests). */
export function isBulkOpenable(def: ItemDef) {
  return def.use?.type === 'chest';
}

/**
 * Opens `count` chests of one stack at once (capped at the stack size).
 * Items go in with one shared lookup cache, the gold is paid once, one toast.
 */
export function openMany(s: GameState, ctx: Ctx, uid: string, count: number): BulkOpenResult {
  const idx = plain(s.inventory).findIndex((x) => x.uid === uid);
  if (idx < 0) throw new GameError('아이템을 찾을 수 없습니다.');
  const { itemId, qty } = plain(s.inventory)[idx];
  const def = getItem(itemId);
  const u = def.use;
  if (u?.type !== 'chest') throw new GameError('한 번에 열 수 없는 아이템입니다.');
  const n = Math.max(1, Math.min(qty, Math.floor(count) || 1));
  const cache = grantCache(s);
  let raw = 0;
  const items: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = rollChest(s, ctx, u.tier, cache);
    raw += r.rawGold;
    items.push(...r.items);
  }
  // removed after rolling: a chest can roll more of the same chest (they stack on this entry)
  removeEntries(s, new Map([[uid, n]]));
  const gold = raw ? gainGold(s, raw, true) : 0;
  s.stats.itemsUsed += n;
  const best = items.map((id) => getItem(id).rarity).reduce<Rarity | null>((b, r) => (!b || RARITIES.indexOf(r) > RARITIES.indexOf(b) ? r : b), null);
  toast(ctx, 'item', `${def.name}${n > 1 ? ' ×' + n : ''} 열기`, `+${gold.toLocaleString()} G · 아이템 ${items.length}개${best ? ` · 최고 ${RARITY_INFO[best].ko}` : ''}`);
  sfx(ctx, best && RARITIES.indexOf(best) >= RARITIES.indexOf('legendary') ? 'gachaLegend' : 'chest');
  return { itemId, opened: n, gold, items };
}

export interface UseResult {
  kind: string;
  text: string;
  chest?: ChestResult;
}

/** Uses a consumable outside of battle. */
export function useItem(s: GameState, ctx: Ctx, uid: string): UseResult {
  const e = entryOf(s, uid);
  const def = getItem(e.itemId);
  const u = def.use;
  if (!u) throw new GameError('사용할 수 없는 아이템입니다.');
  const d = deriveStats(s);
  let res: UseResult;
  switch (u.type) {
    case 'heal': {
      if (s.player.hp >= d.maxHp && s.player.mp >= d.maxMp) throw new GameError('HP와 MP가 이미 가득 찼습니다.');
      const hp0 = s.player.hp;
      const mp0 = s.player.mp;
      if (u.full) {
        s.player.hp = d.maxHp;
        s.player.mp = d.maxMp;
      } else {
        s.player.hp = Math.min(d.maxHp, s.player.hp + (u.hp || 0));
        s.player.mp = Math.min(d.maxMp, s.player.mp + (u.mp || 0));
      }
      res = { kind: 'heal', text: `HP +${s.player.hp - hp0} · MP +${s.player.mp - mp0}` };
      sfx(ctx, 'heal');
      break;
    }
    case 'studyBuff': {
      s.player.studyBuff.expPct = Math.max(s.player.studyBuff.expPct, u.expPct || 0);
      s.player.studyBuff.goldPct = Math.max(s.player.studyBuff.goldPct, u.goldPct || 0);
      res = { kind: 'buff', text: '다음 공부 기록에 보너스가 적용됩니다.' };
      sfx(ctx, 'buff');
      break;
    }
    case 'exp': {
      gainExp(s, u.amount, 'other');
      res = { kind: 'exp', text: `EXP +${u.amount}` };
      sfx(ctx, 'buff');
      break;
    }
    case 'chest': {
      const chest = openChest(s, ctx, u.tier);
      res = { kind: 'chest', text: `+${chest.gold.toLocaleString()} G`, chest };
      sfx(ctx, 'chest');
      break;
    }
    case 'pickGear':
      throw new GameError('선택권은 가방에서 [사용]을 누른 뒤 받을 장비를 골라 주세요.');
    case 'realReward': {
      if (s.realReward && s.realReward.until > ctx.now) throw new GameError('이미 진행 중인 보상 타이머가 있습니다.');
      s.realReward = { name: u.label, startedAt: ctx.now, until: ctx.now + u.minutes * 60000 };
      res = { kind: 'reward', text: `${u.label} ${u.minutes}분 타이머 시작!` };
      sfx(ctx, 'confirm');
      break;
    }
    default:
      throw new GameError('전투 중에만 사용할 수 있습니다.');
  }
  removeEntry(s, uid, 1);
  s.stats.itemsUsed += 1;
  toast(ctx, 'item', `USED: ${def.name}`, res.text);
  return res;
}

// ── Bulk use (일괄 사용) ─────────────────────────────────────
/** Consumables that can be used many at a time outside battle: healing (only as many as it takes) and EXP books. */
export function isBulkUsable(def: ItemDef) {
  return def.use?.type === 'heal' || def.use?.type === 'exp';
}

/** What using up to `n` of an item would do to HP / MP / EXP right now — `used` may be fewer than `n` for healing. */
function bulkEffect(def: ItemDef, n: number, hp: number, mp: number, maxHp: number, maxMp: number) {
  const u = def.use;
  if (u?.type === 'exp') return { used: n, hp, mp, exp: u.amount * n };
  if (u?.type !== 'heal') return { used: 0, hp, mp, exp: 0 };
  if (u.full) return hp < maxHp || mp < maxMp ? { used: 1, hp: maxHp, mp: maxMp, exp: 0 } : { used: 0, hp, mp, exp: 0 };
  const need = Math.max(u.hp && hp < maxHp ? Math.ceil((maxHp - hp) / u.hp) : 0, u.mp && mp < maxMp ? Math.ceil((maxMp - mp) / u.mp) : 0);
  const used = Math.min(n, need);
  return { used, hp: Math.min(maxHp, hp + used * (u.hp || 0)), mp: Math.min(maxMp, mp + used * (u.mp || 0)), exp: 0 };
}

export interface BulkUseResult {
  /** [itemId, how many were used] per stack. */
  used: [string, number][];
  hp: number;
  mp: number;
  exp: number;
}

function applyBulk(s: GameState, ctx: Ctx, steps: { uid: string; n: number }[], title: string): BulkUseResult {
  const d = deriveStats(s);
  let hp = s.player.hp;
  let mp = s.player.mp;
  let exp = 0;
  const used: [string, number][] = [];
  const remove = new Map<string, number>();
  for (const st of steps) {
    const e = entryOf(s, st.uid);
    const def = getItem(e.itemId);
    const r = bulkEffect(def, Math.min(e.qty, st.n), hp, mp, d.maxHp, d.maxMp);
    if (!r.used) continue;
    hp = r.hp;
    mp = r.mp;
    exp += r.exp;
    used.push([e.itemId, r.used]);
    remove.set(st.uid, (remove.get(st.uid) || 0) + r.used);
  }
  if (!used.length) throw new GameError(hp >= d.maxHp && mp >= d.maxMp ? 'HP와 MP가 이미 가득 찼습니다.' : '쓸 수 있는 아이템이 없습니다.');
  const res: BulkUseResult = { used, hp: hp - s.player.hp, mp: mp - s.player.mp, exp };
  s.player.hp = hp;
  s.player.mp = mp;
  if (exp) gainExp(s, exp, 'other');
  removeEntries(s, remove);
  const n = used.reduce((a, [, k]) => a + k, 0);
  s.stats.itemsUsed += n;
  const parts = [res.hp ? `HP +${res.hp.toLocaleString()}` : '', res.mp ? `MP +${res.mp.toLocaleString()}` : '', exp ? `EXP +${exp.toLocaleString()}` : ''].filter(Boolean);
  toast(ctx, 'item', title, `${n.toLocaleString()}개 사용 · ${parts.join(' · ')}`);
  sfx(ctx, exp ? 'buff' : 'heal');
  return res;
}

/**
 * Uses up to `count` of one stack at once: EXP books all of them, healing items only as many as it
 * takes to fill HP / MP (the rest stay in the bag).
 */
export function useMany(s: GameState, ctx: Ctx, uid: string, count: number): BulkUseResult {
  const e = entryOf(s, uid);
  const def = getItem(e.itemId);
  if (!isBulkUsable(def)) throw new GameError('한 번에 여러 개 쓸 수 없는 아이템입니다.');
  return applyBulk(s, ctx, [{ uid, n: Math.max(1, Math.floor(count) || 1) }], `USED: ${def.name}`);
}

/**
 * The bag's "use everything useful" plan: every EXP book, then healing until HP and MP are full —
 * the smallest potions first, an Elixir only for what they cannot cover. If the books bring a level-up
 * no healing is used at all (a level-up fills HP and MP by itself).
 */
export function planUseAll(s: GameState): { uid: string; itemId: string; n: number }[] {
  const inv = plain(s.inventory);
  const steps: { uid: string; itemId: string; n: number }[] = [];
  let exp = 0;
  for (const e of inv) {
    const def = getItem(e.itemId);
    if (def.use?.type === 'exp') {
      steps.push({ uid: e.uid, itemId: e.itemId, n: e.qty });
      exp += def.use.amount * e.qty;
    }
  }
  if (exp && levelFromExp(s.player.totalExp + exp) > levelFromExp(s.player.totalExp)) return steps;
  const d = deriveStats(s);
  let hp = s.player.hp;
  let mp = s.player.mp;
  const full = (x: ItemDef) => (x.use?.type === 'heal' && x.use.full ? 1 : 0);
  const heals = inv
    .map((e) => ({ e, def: getItem(e.itemId) }))
    .filter((x) => x.def.use?.type === 'heal')
    .sort((a, b) => full(a.def) - full(b.def) || itemValue(a.def) - itemValue(b.def));
  for (const { e, def } of heals) {
    const r = bulkEffect(def, e.qty, hp, mp, d.maxHp, d.maxMp);
    if (!r.used) continue;
    hp = r.hp;
    mp = r.mp;
    steps.push({ uid: e.uid, itemId: e.itemId, n: r.used });
  }
  return steps;
}

/** Uses everything `planUseAll` lists, in one go. */
export function useAllConsumables(s: GameState, ctx: Ctx): BulkUseResult {
  const steps = planUseAll(s);
  if (!steps.length) throw new GameError('지금 쓸 만한 소모품이 없어요. (경험의 서가 없고 HP·MP가 가득 차 있어요)');
  return applyBulk(s, ctx, steps, '소모품 일괄 사용');
}

export function setCosmetic(s: GameState, ctx: Ctx, kind: 'title' | 'cape' | 'aura', itemId: string | null) {
  if (itemId && !s.ownedCosmetics.includes(itemId)) throw new GameError('보유하지 않은 외형입니다.');
  s.player.cosmetics[kind] = itemId;
  sfx(ctx, 'confirm');
}

// ── Synthesis (합성) ─────────────────────────────────────────
// 3 unequipped pieces of equipment of the same rarity + gold
// → 1 random piece of equipment of the next rarity.
// If all three materials share a slot, the result has that slot too.
// Grades go all the way up to Universal Secret (Mythic → S → SS → … ).
export const SYNTH_COUNT = 3;
export const SYNTH_COST: Record<Rarity, number> = {
  common: goldPrice(60),
  uncommon: goldPrice(200),
  rare: goldPrice(600),
  epic: goldPrice(1800),
  legendary: goldPrice(6000),
  mythic: goldPrice(20_000),
  s: goldPrice(60_000),
  ss: goldPrice(180_000),
  sss: goldPrice(540_000),
  ultra: goldPrice(1_600_000),
  secret: goldPrice(5_000_000),
  supersecret: goldPrice(15_000_000),
  universal: 0,
  divine: 0,
};
export const SYNTH_GREAT_CHANCE = 0.1;

/** Next grade of the normal 3 → 1 ladder (stops at Universal Secret; Divine has its own fusion). */
export function nextRarity(r: Rarity): Rarity | null {
  const i = RARITIES.indexOf(r);
  return i >= 0 && i < RARITIES.indexOf(TOP_RARITY) ? RARITIES[i + 1] : null;
}

/** uids of the equipped entries. */
export function equippedUids(s: GameState): Set<string> {
  return new Set(Object.values(s.player.equipment).filter((u): u is string => !!u));
}

function isSynthMaterial(e: InventoryEntry, equipped: Set<string>, rarity?: Rarity) {
  const d = getItem(e.itemId);
  return d.category === 'equipment' && !equipped.has(e.uid) && !e.locked && !isInvested(e) && (!rarity || d.rarity === rarity) && RARITIES.indexOf(d.rarity) < RARITIES.indexOf(TOP_RARITY);
}

/** Equipment entries that can be used as synthesis material. */
export function synthCandidates(s: GameState, rarity?: Rarity): InventoryEntry[] {
  const equipped = equippedUids(s);
  return plain(s.inventory).filter((e) => isSynthMaterial(e, equipped, rarity));
}

/** Number of synthesis materials per rarity (one pass over the inventory). */
export function synthCandidateCounts(s: GameState): Partial<Record<Rarity, number>> {
  const equipped = equippedUids(s);
  const out: Partial<Record<Rarity, number>> = {};
  for (const e of plain(s.inventory)) {
    if (!isSynthMaterial(e, equipped)) continue;
    const r = getItem(e.itemId).rarity;
    out[r] = (out[r] || 0) + 1;
  }
  return out;
}

/** Item family used by synthesis: weapon kind, armor material or accessory kind. */
export type SynthFamily = Partial<Pick<ItemDef, 'kind' | 'material' | 'accKind'>>;

const SYNTH_POOL_CACHE = new Map<string, ItemDef[]>();

/** Possible synthesis results (cached: the item list never changes at runtime). Do not mutate the result. */
export function synthResultPool(target: Rarity, slot?: string, family?: SynthFamily | WeaponKind) {
  const fam: SynthFamily = typeof family === 'string' ? { kind: family } : family || {};
  const key = `${target}|${slot ?? ''}|${fam.kind ?? ''}|${fam.material ?? ''}|${fam.accKind ?? ''}`;
  let pool = SYNTH_POOL_CACHE.get(key);
  if (!pool) {
    pool = buildSynthPool(target, slot, fam);
    SYNTH_POOL_CACHE.set(key, pool);
  }
  return pool;
}

function buildSynthPool(target: Rarity, slot: string | undefined, fam: SynthFamily) {
  const base = ITEMS.filter((i) => i.category === 'equipment' && i.rarity === target && i.gacha && !i.unique);
  if (slot) {
    const same = base.filter((i) => i.slot === slot);
    const sameFam = same.filter((i) => (fam.kind && i.kind === fam.kind) || (fam.material && i.material === fam.material) || (fam.accKind && i.accKind === fam.accKind));
    if (sameFam.length) return sameFam;
    if (same.length) return same;
  }
  return base;
}

export interface SynthCheck {
  ok: boolean;
  reason?: string;
  rarity?: Rarity;
  target?: Rarity;
  cost?: number;
  slot?: string;
  /** All three materials are weapons of this kind → the result keeps the kind (if one exists). */
  kind?: WeaponKind;
  /** Same slot + same armor material → the result keeps the material. */
  material?: ArmorMaterial;
  /** Accessories of the same kind → the result keeps the kind. */
  accKind?: AccessoryKind;
}

export function checkSynthesis(s: GameState, uids: string[]): SynthCheck {
  if (new Set(uids).size !== SYNTH_COUNT || uids.length !== SYNTH_COUNT) return { ok: false, reason: `같은 등급 장비 ${SYNTH_COUNT}개를 넣어 주세요.` };
  const want = new Set(uids);
  const found = new Map<string, InventoryEntry>();
  for (const e of plain(s.inventory)) if (want.has(e.uid)) found.set(e.uid, e);
  return checkSynthEntries(uids.map((u) => found.get(u)), equippedUids(s));
}

/** The synthesis rules for three looked-up entries (shared by single and batch synthesis). */
function checkSynthEntries(entries: (InventoryEntry | undefined)[], equipped: Set<string>): SynthCheck {
  if (entries.some((e) => !e)) return { ok: false, reason: '아이템을 찾을 수 없습니다.' };
  const defs = entries.map((e) => getItem(e!.itemId));
  if (defs.some((d) => d.category !== 'equipment')) return { ok: false, reason: '장비만 합성할 수 있습니다.' };
  if (entries.some((e) => equipped.has(e!.uid))) return { ok: false, reason: '장착 중인 장비는 합성 재료로 쓸 수 없습니다.' };
  if (entries.some((e) => e!.locked)) return { ok: false, reason: '잠긴 장비는 합성 재료로 쓸 수 없습니다.' };
  if (entries.some((e) => isInvested(e!))) return { ok: false, reason: '룬을 끼웠거나 룬 칸을 뚫었거나 초월한 장비는 합성 재료로 쓸 수 없어요.' };
  const rarity = defs[0].rarity;
  if (defs.some((d) => d.rarity !== rarity)) return { ok: false, reason: '재료는 모두 같은 등급이어야 합니다.' };
  const target = nextRarity(rarity);
  if (!target) return { ok: false, reason: `${RARITY_INFO[TOP_RARITY].ko} 등급은 더 이상 합성할 수 없습니다.` };
  const slot = defs.every((d) => d.slot === defs[0].slot) ? defs[0].slot : undefined;
  const same = <K extends 'kind' | 'material' | 'accKind'>(k: K) => (slot && defs.every((d) => d[k] && d[k] === defs[0][k]) ? defs[0][k] : undefined);
  return { ok: true, rarity, target, cost: SYNTH_COST[rarity], slot, kind: same('kind'), material: same('material'), accKind: same('accKind') };
}

export interface SynthResult {
  uid: string;
  itemId: string;
  plus: number;
  great: boolean;
  sameSlot: boolean;
}

/** Pays and rolls one synthesis result (materials are removed by the caller). */
function rollSynth(s: GameState, ctx: Ctx, chk: SynthCheck): { itemId: string; plus: number; great: boolean } {
  spendGold(s, chk.cost!);
  const item = pickBalanced(ctx.rng, synthResultPool(chk.target!, chk.slot, { kind: chk.kind, material: chk.material, accKind: chk.accKind }));
  const great = ctx.rng() < SYNTH_GREAT_CHANCE;
  const plus = great ? randInt(ctx.rng, 1, 3) : 0;
  return { itemId: item.id, plus, great };
}

/** One synthesis without toast/sfx. */
function synthOnce(s: GameState, ctx: Ctx, uids: string[]): SynthResult {
  const chk = checkSynthesis(s, uids);
  if (!chk.ok) throw new GameError(chk.reason);
  const r = rollSynth(s, ctx, chk);
  removeEntries(s, new Map(uids.map((u) => [u, 1])));
  const newUid = makeUid('i');
  s.inventory.push({ uid: newUid, itemId: r.itemId, qty: 1, plus: r.plus, obtainedAt: ctx.now });
  if (!s.discovered.includes(r.itemId)) s.discovered.push(r.itemId);
  s.stats.synthesized += 1;
  return { uid: newUid, itemId: r.itemId, plus: r.plus, great: r.great, sameSlot: !!chk.slot };
}

export function synthesize(s: GameState, ctx: Ctx, uids: string[]): SynthResult {
  const r = synthOnce(s, ctx, uids);
  const item = getItem(r.itemId);
  toast(ctx, 'item', r.great ? 'SYNTHESIS — 대성공!' : 'SYNTHESIS SUCCESS', `${item.name}${r.plus ? ' +' + r.plus : ''} (${RARITY_INFO[item.rarity].ko})`);
  sfx(ctx, r.great || RARITIES.indexOf(item.rarity) >= 4 ? 'gachaLegend' : 'gachaRare');
  return r;
}

/**
 * Picks three materials of a rarity: prefers three pieces of the same slot (so the
 * result keeps that slot), then the least valuable ones (non-unique, lowest upgrade first).
 */
export function autoPickSynth(s: GameState, rarity: Rarity): string[] {
  const score = (e: InventoryEntry) => {
    const d = getItem(e.itemId);
    return (d.unique ? 1e9 : 0) + e.plus * 1e6 + itemValue(d, e.plus);
  };
  const sorted = synthCandidates(s, rarity).slice().sort((a, b) => score(a) - score(b));
  const bySlot = new Map<string, InventoryEntry[]>();
  for (const e of sorted) {
    const slot = getItem(e.itemId).slot || '';
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot)!.push(e);
  }
  let best: InventoryEntry[] | null = null;
  for (const group of bySlot.values()) {
    if (group.length < SYNTH_COUNT) continue;
    const trio = group.slice(0, SYNTH_COUNT);
    if (!best || trio.reduce((a, e) => a + score(e), 0) < best.reduce((a, e) => a + score(e), 0)) best = trio;
  }
  return (best ?? sorted.slice(0, SYNTH_COUNT)).map((e) => e.uid);
}

// ── Batch synthesis (일괄 합성) ─────────────────────────────
// Merges every trio of a rarity at once. Trios are formed so the results stay as
// useful as possible: same slot + same family first, then same slot, then (unless
// `sameSlotOnly`) whatever is left. With a higher `target`, the results — and any
// other eligible pieces of the next rarity — keep merging up to that rarity.
// Never touches equipped, locked or unique items; upgraded (+1 or more) items only
// with `includeUpgraded` (pieces made by this batch are always eligible).

export interface BatchSynthOptions {
  /** Highest rarity to create. Defaults to one step above the materials. */
  target?: Rarity;
  /** Also use pieces upgraded to +1 or more. */
  includeUpgraded?: boolean;
  /** Only merge three pieces of the same slot (results keep their slot). */
  sameSlotOnly?: boolean;
}

/** A synthesis material: a real inventory entry, or (in previews) a piece the batch will make. */
interface SynthToken {
  uid: string;
  slot: string;
  fam: string;
  score: number;
}

const synthScore = (e: InventoryEntry) => e.plus * 1e6 + itemValue(getItem(e.itemId), e.plus);

/** Entries a batch may use as materials of one rarity. */
export function batchSynthEligible(s: GameState, rarity: Rarity, opts: BatchSynthOptions = {}, made?: Set<string>): InventoryEntry[] {
  return eligibleOf(plain(s.inventory), equippedUids(s), rarity, opts, made);
}

function eligibleOf(list: InventoryEntry[], equipped: Set<string>, rarity: Rarity, opts: BatchSynthOptions, made?: Set<string>): InventoryEntry[] {
  return list.filter((e) => isSynthMaterial(e, equipped, rarity) && !getItem(e.itemId).unique && (e.plus === 0 || opts.includeUpgraded || made?.has(e.uid)));
}

function toTokens(entries: InventoryEntry[]): SynthToken[] {
  return entries.map((e) => {
    const d = getItem(e.itemId);
    return { uid: e.uid, slot: d.slot || '', fam: d.kind || d.material || d.accKind || '', score: synthScore(e) };
  });
}

/** Splits tokens into trios: same slot + family, then same slot, then mixed. */
function planTrios(tokens: SynthToken[], sameSlotOnly: boolean): SynthToken[][] {
  const trios: SynthToken[][] = [];
  const byScore = (list: SynthToken[]) => list.slice().sort((a, b) => a.score - b.score || (a.uid < b.uid ? -1 : 1));
  const group = (list: SynthToken[], key: (t: SynthToken) => string) => {
    const m = new Map<string, SynthToken[]>();
    for (const t of list) {
      const k = key(t);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(t);
    }
    return m;
  };
  const takeTrios = (list: SynthToken[]) => {
    const n = Math.floor(list.length / SYNTH_COUNT) * SYNTH_COUNT;
    for (let i = 0; i < n; i += SYNTH_COUNT) trios.push(list.slice(i, i + SYNTH_COUNT));
    return list.slice(n);
  };
  let rest: SynthToken[] = [];
  for (const [k, list] of group(byScore(tokens), (t) => (t.fam ? `${t.slot}|${t.fam}` : ''))) {
    if (!k) rest.push(...list);
    else rest.push(...takeTrios(list));
  }
  const left: SynthToken[] = [];
  for (const list of group(byScore(rest), (t) => t.slot).values()) left.push(...takeTrios(list));
  rest = left;
  if (!sameSlotOnly) takeTrios(byScore(rest));
  return trios;
}

const rarityIdx = (r: Rarity) => RARITIES.indexOf(r);

/** The batch target, clamped to (material rarity, mythic]. */
function batchTarget(rarity: Rarity, target?: Rarity): Rarity {
  const next = nextRarity(rarity) ?? rarity;
  if (!target || rarityIdx(target) <= rarityIdx(rarity)) return next;
  return target;
}

export interface BatchSynthStep {
  /** Material rarity of this step. */
  rarity: Rarity;
  trios: number;
  cost: number;
  /** Trios that could not be done for lack of gold. */
  skippedForGold: number;
}

export interface BatchSynthPreview {
  steps: BatchSynthStep[];
  trios: number;
  cost: number;
  /** Materials of the starting rarity that will be used. */
  materials: number;
  /** The batch stops early because gold runs out. */
  shortOfGold: boolean;
  /** Pieces of the starting rarity skipped because they are upgraded / unique. */
  skippedUpgraded: number;
  skippedUnique: number;
}

/** What a batch synthesis would do (the pieces it makes are counted, not rolled). */
export function batchSynthPreview(s: GameState, rarity: Rarity, opts: BatchSynthOptions = {}): BatchSynthPreview {
  const target = batchTarget(rarity, opts.target);
  const steps: BatchSynthStep[] = [];
  let gold = s.player.gold;
  let carry: SynthToken[] = [];
  let materials = 0;
  let n = 0;
  const inv = plain(s.inventory);
  const equipped = equippedUids(s);
  for (let r: Rarity | null = rarity; r && r !== TOP_RARITY && rarityIdx(r) < rarityIdx(target); r = nextRarity(r)) {
    const trios = planTrios([...toTokens(eligibleOf(inv, equipped, r, opts)), ...carry], !!opts.sameSlotOnly);
    const cost = SYNTH_COST[r];
    const done = Math.min(trios.length, Math.floor(gold / cost));
    gold -= done * cost;
    if (r === rarity) materials = done * SYNTH_COUNT;
    steps.push({ rarity: r, trios: done, cost: done * cost, skippedForGold: trios.length - done });
    carry = trios.slice(0, done).map((t) => ({ uid: `made${n++}`, slot: t.every((x) => x.slot === t[0].slot) ? t[0].slot : '?', fam: '', score: 0 }));
    if (done < trios.length || !carry.length) break;
  }
  const all = inv.filter((e) => isSynthMaterial(e, equipped, rarity));
  return {
    steps,
    trios: steps.reduce((a, x) => a + x.trios, 0),
    cost: steps.reduce((a, x) => a + x.cost, 0),
    materials,
    shortOfGold: steps.some((x) => x.skippedForGold > 0),
    skippedUpgraded: opts.includeUpgraded ? 0 : all.filter((e) => e.plus > 0 && !getItem(e.itemId).unique).length,
    skippedUnique: all.filter((e) => getItem(e.itemId).unique).length,
  };
}

export interface BatchSynthResult {
  /** Every synthesis done, in order. */
  results: SynthResult[];
  /** The pieces still in the inventory at the end (not used up by a later step). */
  final: SynthResult[];
  steps: BatchSynthStep[];
  spent: number;
  great: number;
  stoppedForGold: boolean;
}

export function batchSynthesize(s: GameState, ctx: Ctx, rarity: Rarity, opts: BatchSynthOptions = {}): BatchSynthResult {
  if (rarity === TOP_RARITY) throw new GameError(`${RARITY_INFO[TOP_RARITY].ko} 등급은 더 이상 합성할 수 없습니다.`);
  const target = batchTarget(rarity, opts.target);
  const results: SynthResult[] = [];
  const steps: BatchSynthStep[] = [];
  const made = new Set<string>();
  let stoppedForGold = false;
  // Works on a plain copy of the inventory (no immer proxies, no per-trio scans or
  // splices) and writes the new inventory back once at the end.
  const base = plain(s.inventory);
  const equipped = equippedUids(s);
  const byUid = new Map(base.map((e) => [e.uid, e]));
  const added: InventoryEntry[] = [];
  const used = new Set<string>();
  const known = new Set(plain(s.discovered));
  // new pieces get uids that sort in creation order: material ties are broken by uid,
  // and a fast batch makes many pieces within the same millisecond
  const stamp = makeUid('i');
  let seq = 0;
  const live = () => [...base, ...added].filter((e) => !used.has(e.uid));
  for (let r: Rarity | null = rarity; r && r !== TOP_RARITY && rarityIdx(r) < rarityIdx(target); r = nextRarity(r)) {
    const trios = planTrios(toTokens(eligibleOf(live(), equipped, r, opts, made)), !!opts.sameSlotOnly);
    const cost = SYNTH_COST[r];
    let done = 0;
    for (const t of trios) {
      if (s.player.gold < cost) {
        stoppedForGold = true;
        break;
      }
      const chk = checkSynthEntries(t.map((x) => (used.has(x.uid) ? undefined : byUid.get(x.uid))), equipped);
      if (!chk.ok) throw new GameError(chk.reason);
      const roll = rollSynth(s, ctx, chk);
      for (const x of t) used.add(x.uid);
      const entry: InventoryEntry = { uid: `${stamp}-${(seq++).toString(36).padStart(4, '0')}`, itemId: roll.itemId, qty: 1, plus: roll.plus, obtainedAt: ctx.now };
      added.push(entry);
      byUid.set(entry.uid, entry);
      if (!known.has(entry.itemId)) {
        known.add(entry.itemId);
        s.discovered.push(entry.itemId);
      }
      results.push({ uid: entry.uid, itemId: entry.itemId, plus: entry.plus, great: roll.great, sameSlot: !!chk.slot });
      made.add(entry.uid);
      done++;
    }
    steps.push({ rarity: r, trios: done, cost: done * cost, skippedForGold: trios.length - done });
    if (stoppedForGold || !done) break;
  }
  if (!results.length) throw new GameError(stoppedForGold ? '골드가 부족합니다.' : `합성할 ${RARITY_INFO[rarity].ko} 장비 ${SYNTH_COUNT}개 묶음이 없습니다.`);
  s.inventory = live();
  s.stats.synthesized += results.length;
  const final = results.filter((r) => !used.has(r.uid));
  const spent = steps.reduce((a, x) => a + x.cost, 0);
  const great = results.filter((r) => r.great).length;
  const best = final.reduce((b, r) => (!b || rarityIdx(getItem(r.itemId).rarity) > rarityIdx(getItem(b.itemId).rarity) ? r : b), null as SynthResult | null)!;
  const bestDef = getItem(best.itemId);
  toast(
    ctx,
    'item',
    `일괄 합성 ${results.length}회 완료`,
    `${spent.toLocaleString()} G 사용${great ? ` · 대성공 ${great}회` : ''} · 최고 ${bestDef.name}${best.plus ? ' +' + best.plus : ''} (${RARITY_INFO[bestDef.rarity].ko})`,
  );
  sfx(ctx, great || rarityIdx(bestDef.rarity) >= 4 ? 'gachaLegend' : 'gachaRare');
  return { results, final, steps, spent, great, stoppedForGold };
}

// ── Characters ───────────────────────────────────────────────
export function setActiveCharacter(s: GameState, ctx: Ctx, id: string) {
  if (!s.ownedCharacters.includes(id)) throw new GameError('아직 얻지 못한 캐릭터입니다. 소환의 제단에서 만나 보세요.');
  if (isFormOnly(getCharacter(id))) throw new GameError('변신 형태는 출전할 수 없어요. Scarlet Witch로 출전한 뒤 전투 중에 변신하세요.');
  s.player.activeCharacter = id;
  clampVitals(s);
  sfx(ctx, 'confirm');
}
