import { getItem, ITEMS, itemValue, RARITY_INFO } from '../data/items';
import { CHESTS } from '../data/world';
import type { Ctx } from './core';
import { addItem, clampVitals, GameError, gainExp, gainGold, gainStamina, goldScale, isEquipped, removeEntry, sfx, spendGold, toast } from './core';
import { deriveStats } from './progression';
import { randInt, uid as makeUid, weighted } from './rng';
import { pickBalanced, rollItemOfRarity } from './loot';
import type { AccessoryKind, ArmorMaterial, EquipPosition, GameState, InventoryEntry, ItemDef, Rarity, WeaponKind } from './types';
import { RARITIES, TOP_RARITY } from './types';

export const MAX_PLUS = 10;
export const UPGRADE_RATES = [100, 95, 90, 80, 70, 60, 50, 40, 30, 20];

export function upgradeCost(entry: InventoryEntry) {
  const def = getItem(entry.itemId);
  const base = def.price || RARITY_INFO[def.rarity].value;
  return Math.ceil(Math.max(20, base * 0.22) * (entry.plus + 1));
}

/** Share of an item's value paid back when selling. */
export const SELL_RATE = 0.6;

export function sellPrice(entry: InventoryEntry) {
  return Math.max(1, Math.floor(itemValue(getItem(entry.itemId), entry.plus) * SELL_RATE));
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
  gainGold(s, price);
  toast(ctx, 'gold', 'SOLD', `${def.name}${qty > 1 ? ' ×' + qty : ''} → +${price} G`);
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
  const inScope = (e: InventoryEntry) => scope === 'all' || getItem(e.itemId).category === 'equipment';
  const entries = s.inventory.filter((e) => {
    if (isEquipped(s, e.uid) || e.locked || !inScope(e)) return false;
    return RARITIES.indexOf(getItem(e.itemId).rarity) <= cap;
  });
  const gold = entries.reduce((a, e) => a + sellPrice(e) * e.qty, 0);
  const skippedLocked = s.inventory.filter((e) => e.locked && inScope(e)).length;
  const skippedEquipped = s.inventory.filter((e) => isEquipped(s, e.uid)).length;
  const skippedHigher = s.inventory.filter((e) => !isEquipped(s, e.uid) && !e.locked && inScope(e) && RARITIES.indexOf(getItem(e.itemId).rarity) > cap).length;
  const highRarity = entries.filter((e) => RARITIES.indexOf(getItem(e.itemId).rarity) >= RARITIES.indexOf('epic')).length;
  return { entries, gold, count: entries.reduce((a, e) => a + e.qty, 0), skippedLocked, skippedEquipped, skippedHigher, highRarity };
}

export function sellAll(s: GameState, ctx: Ctx, scope: SellScope, maxRarity: Rarity = TOP_RARITY) {
  const p = sellAllPreview(s, scope, maxRarity);
  if (!p.entries.length) throw new GameError('판매할 아이템이 없습니다. (장착·잠금·선택한 등급보다 높은 아이템은 제외돼요)');
  for (const e of p.entries) removeEntry(s, e.uid, e.qty);
  const g = gainGold(s, p.gold);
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

export function openChest(s: GameState, ctx: Ctx, tier: 'bronze' | 'silver' | 'gold'): ChestResult {
  const cfg = CHESTS[tier];
  const gold = gainGold(s, randInt(ctx.rng, cfg.gold[0], cfg.gold[1]) * goldScale(s), true);
  const items: string[] = [];
  for (let i = 0; i < cfg.items; i++) {
    let rarity = weighted(ctx.rng, cfg.weights);
    if (i === 0 && cfg.guarantee && !cfg.guarantee.includes(rarity)) rarity = cfg.guarantee[0];
    const it = rollItemOfRarity(ctx.rng, rarity, { gacha: true });
    addItem(s, it.id, 1, ctx, false);
    items.push(it.id);
  }
  s.stats.chestsOpened += 1;
  return { gold, items };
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
    case 'stamina': {
      const g = gainStamina(s, u.amount, false);
      res = { kind: 'stamina', text: `기력 +${g}` };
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
      res = { kind: 'chest', text: `+${chest.gold} G`, chest };
      sfx(ctx, 'chest');
      break;
    }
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
  common: 60,
  uncommon: 200,
  rare: 600,
  epic: 1800,
  legendary: 6000,
  mythic: 20_000,
  s: 60_000,
  ss: 180_000,
  sss: 540_000,
  ultra: 1_600_000,
  secret: 5_000_000,
  supersecret: 15_000_000,
  universal: 0,
};
export const SYNTH_GREAT_CHANCE = 0.1;

export function nextRarity(r: Rarity): Rarity | null {
  const i = RARITIES.indexOf(r);
  return i >= 0 && i < RARITIES.length - 1 ? RARITIES[i + 1] : null;
}

/** Equipment entries that can be used as synthesis material. */
export function synthCandidates(s: GameState, rarity?: Rarity): InventoryEntry[] {
  return s.inventory.filter((e) => {
    const d = getItem(e.itemId);
    return d.category === 'equipment' && !isEquipped(s, e.uid) && !e.locked && (!rarity || d.rarity === rarity) && d.rarity !== TOP_RARITY;
  });
}

/** Item family used by synthesis: weapon kind, armor material or accessory kind. */
export type SynthFamily = Partial<Pick<ItemDef, 'kind' | 'material' | 'accKind'>>;

export function synthResultPool(target: Rarity, slot?: string, family?: SynthFamily | WeaponKind) {
  const fam: SynthFamily = typeof family === 'string' ? { kind: family } : family || {};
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
  const entries = uids.map((u) => s.inventory.find((e) => e.uid === u));
  if (entries.some((e) => !e)) return { ok: false, reason: '아이템을 찾을 수 없습니다.' };
  const defs = entries.map((e) => getItem(e!.itemId));
  if (defs.some((d) => d.category !== 'equipment')) return { ok: false, reason: '장비만 합성할 수 있습니다.' };
  if (entries.some((e) => isEquipped(s, e!.uid))) return { ok: false, reason: '장착 중인 장비는 합성 재료로 쓸 수 없습니다.' };
  if (entries.some((e) => e!.locked)) return { ok: false, reason: '잠긴 장비는 합성 재료로 쓸 수 없습니다.' };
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

/** One synthesis without toast/sfx (shared by single and batch synthesis). */
function synthOnce(s: GameState, ctx: Ctx, uids: string[]): SynthResult {
  const chk = checkSynthesis(s, uids);
  if (!chk.ok) throw new GameError(chk.reason);
  spendGold(s, chk.cost!);
  const item = pickBalanced(ctx.rng, synthResultPool(chk.target!, chk.slot, { kind: chk.kind, material: chk.material, accKind: chk.accKind }));
  const great = ctx.rng() < SYNTH_GREAT_CHANCE;
  const plus = great ? randInt(ctx.rng, 1, 3) : 0;
  for (const u of uids) removeEntry(s, u, 1);
  const newUid = makeUid('i');
  s.inventory.push({ uid: newUid, itemId: item.id, qty: 1, plus, obtainedAt: ctx.now });
  if (!s.discovered.includes(item.id)) s.discovered.push(item.id);
  s.stats.synthesized += 1;
  return { uid: newUid, itemId: item.id, plus, great, sameSlot: !!chk.slot };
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
  return synthCandidates(s, rarity).filter((e) => !getItem(e.itemId).unique && (e.plus === 0 || opts.includeUpgraded || made?.has(e.uid)));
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
  for (let r: Rarity | null = rarity; r && r !== TOP_RARITY && rarityIdx(r) < rarityIdx(target); r = nextRarity(r)) {
    const trios = planTrios([...toTokens(batchSynthEligible(s, r, opts)), ...carry], !!opts.sameSlotOnly);
    const cost = SYNTH_COST[r];
    const done = Math.min(trios.length, Math.floor(gold / cost));
    gold -= done * cost;
    if (r === rarity) materials = done * SYNTH_COUNT;
    steps.push({ rarity: r, trios: done, cost: done * cost, skippedForGold: trios.length - done });
    carry = trios.slice(0, done).map((t) => ({ uid: `made${n++}`, slot: t.every((x) => x.slot === t[0].slot) ? t[0].slot : '?', fam: '', score: 0 }));
    if (done < trios.length || !carry.length) break;
  }
  const all = synthCandidates(s, rarity);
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
  for (let r: Rarity | null = rarity; r && r !== TOP_RARITY && rarityIdx(r) < rarityIdx(target); r = nextRarity(r)) {
    const trios = planTrios(toTokens(batchSynthEligible(s, r, opts, made)), !!opts.sameSlotOnly);
    const cost = SYNTH_COST[r];
    let done = 0;
    for (const t of trios) {
      if (s.player.gold < cost) {
        stoppedForGold = true;
        break;
      }
      const res = synthOnce(s, ctx, t.map((x) => x.uid));
      results.push(res);
      made.add(res.uid);
      done++;
    }
    steps.push({ rarity: r, trios: done, cost: done * cost, skippedForGold: trios.length - done });
    if (stoppedForGold || !done) break;
  }
  if (!results.length) throw new GameError(stoppedForGold ? '골드가 부족합니다.' : `합성할 ${RARITY_INFO[rarity].ko} 장비 ${SYNTH_COUNT}개 묶음이 없습니다.`);
  const alive = new Set(s.inventory.map((e) => e.uid));
  const final = results.filter((r) => alive.has(r.uid));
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
  s.player.activeCharacter = id;
  clampVitals(s);
  sfx(ctx, 'confirm');
}
