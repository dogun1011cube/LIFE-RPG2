import { getItem, SLOT_LABEL } from '../data/items';
import { ATK_INFO, getCharacter } from '../data/characters';
import { monsterBase } from './battle';
import type { Ctx } from './core';
import { clampVitals, plain, sfx, toast } from './core';
import { deriveStats, subjectTotals } from './progression';
import type { AtkType } from '../data/characters';
import type { DerivedStats, EquipPosition, EquipSlot, GameState, InventoryEntry, StudyRecord } from './types';
import { EQUIP_POSITIONS } from './types';

// ─────────────────────────────────────────────────────────────
// 최고 조합 장착: picks the equipment combination with the highest combat power from the whole bag.
// Combat power ≈ damage dealt before going down against a monster of your level:
//   (hit with ATK or MATK — whichever your character attacks with — through the monster's DEF after
//    pierce) × all/type damage % × expected crit
//   × (max HP ÷ damage taken per hit after DEF, damage reduction and evasion, lifesteal softening it)
//   × a little for skill MP saving.
// Set bonuses, weapon / accessory kind passives, runes, +upgrades, ★ and the stat caps all come from
// deriveStats itself, so they count exactly as they would in battle.
// ─────────────────────────────────────────────────────────────

/** Combat power of a set of derived stats (only ratios between two of these mean anything). */
export function combatPower(d: DerivedStats, type: AtkType): number {
  const mon = monsterBase(Math.max(1, d.level));
  const info = ATK_INFO[type];
  const stat = Math.max(1, info.stat === 'atk' ? d.atk : d.matk);
  const pierce = 1 - (1 - info.pierce) * (1 - d.pierce);
  const hit = (stat * stat) / Math.max(1, stat + mon.def * (1 - pierce));
  const dmgMult = Math.max(0.1, 1 + (d.dmgPct + (d.typeDmg[type] ?? 0)) / 100);
  const critMult = 1 + (Math.min(75, d.crit) / 100) * Math.max(0, d.critDmg + (type === 'phys' ? 0.5 : 0) - 1);
  const offense = hit * dmgMult * critMult;
  const evade = Math.min(0.15, 0.03 + d.dex * 0.001) + Math.min(30, d.dodge) / 100;
  const taken = ((mon.atk * mon.atk) / Math.max(1, mon.atk + d.def)) * (1 - Math.min(60, d.dmgReduce) / 100) * (1 - evade);
  // lifesteal heals back part of what is taken (counted at half — not every turn is a hit), at most ×4
  const loss = Math.max(taken * 0.25, taken - (offense * d.lifesteal) / 200);
  const survive = Math.max(1, d.maxHp) / Math.max(1e-9, loss);
  const mp = 1 + Math.min(50, d.mpSave) / 200;
  // EXP / gold bonuses only break ties between combinations that fight the same
  const tie = 1 + (d.expBonus + d.goldBonus) * 1e-7;
  return offense * survive * mp * tie;
}

const SLOT_OF: Record<EquipPosition, EquipSlot> = { weapon: 'weapon', helmet: 'helmet', armor: 'armor', gloves: 'gloves', boots: 'boots', acc1: 'accessory', acc2: 'accessory' };
const ARMOR_POS: EquipPosition[] = ['helmet', 'armor', 'gloves', 'boots'];

type Loadout = Record<EquipPosition, InventoryEntry | null>;

/**
 * Evaluates loadouts fast: a copy of the state with the study log folded into one record per subject,
 * only the deployed pets and an inventory holding just the pieces being tried.
 */
function makeEvaluator(s: GameState) {
  const p = plain(s);
  const deployed = new Set([p.player.activePet, ...(p.player.subPets ?? [])].filter(Boolean));
  const study = Object.entries(subjectTotals(p)).map(([subject, seconds]) => ({ subject, seconds }) as StudyRecord);
  const lite: GameState = { ...p, study, pets: (p.pets ?? []).filter((x) => deployed.has(x.uid)), inventory: [], player: { ...p.player } };
  const type = getCharacter(p.player.activeCharacter).type;
  const cache = new Map<string, number>();
  return (lo: Loadout) => {
    const key = EQUIP_POSITIONS.map((pos) => lo[pos]?.uid ?? '').join('|');
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const inv: InventoryEntry[] = [];
    const eq = {} as Record<EquipPosition, string | null>;
    for (const pos of EQUIP_POSITIONS) {
      const e = lo[pos];
      eq[pos] = e?.uid ?? null;
      if (e) inv.push(e);
    }
    lite.inventory = inv;
    lite.player = { ...lite.player, equipment: eq };
    const v = combatPower(deriveStats(lite), type);
    cache.set(key, v);
    return v;
  };
}

/** Same item, upgrades, ★ and runes → the same piece as far as stats go. */
const signature = (e: InventoryEntry) => `${e.itemId}|${e.plus}|${e.star ?? 0}|${(e.runes ?? []).join(',')}`;

/** A family for keeping variety among the candidates (sets and passives can beat raw stats). */
function familyOf(e: InventoryEntry) {
  const d = getItem(e.itemId);
  if (d.materials || d.kinds || d.accKinds) return 'divine';
  return d.material ?? d.kind ?? d.accKind ?? 'none';
}

export interface BestGearPlan {
  equipment: Record<EquipPosition, string | null>;
  /** Combat power now and with the plan (compare as a ratio). */
  before: number;
  after: number;
  /** Positions that change. */
  changes: { pos: EquipPosition; from: string | null; to: string | null }[];
}

/** The strongest equipment combination in the bag (nothing is changed). */
export function planBestGear(s: GameState): BestGearPlan {
  const p = plain(s);
  const evaluate = makeEvaluator(p);
  const byUid = new Map(p.inventory.map((e) => [e.uid, e]));
  const current = {} as Loadout;
  for (const pos of EQUIP_POSITIONS) {
    const u = p.player.equipment[pos];
    current[pos] = (u && byUid.get(u)) || null;
  }
  const equippedUids = new Set(EQUIP_POSITIONS.map((pos) => current[pos]?.uid).filter(Boolean));

  // one representative per identical piece (two for accessories — there are two slots), equipped ones first
  const groups = new Map<EquipSlot, Map<string, InventoryEntry[]>>();
  const gear = p.inventory.filter((e) => {
    const d = getItem(e.itemId);
    return d.category === 'equipment' && !!d.slot;
  });
  gear.sort((a, b) => (equippedUids.has(b.uid) ? 1 : 0) - (equippedUids.has(a.uid) ? 1 : 0));
  for (const e of gear) {
    const slot = getItem(e.itemId).slot!;
    let g = groups.get(slot);
    if (!g) groups.set(slot, (g = new Map()));
    const sig = signature(e);
    const list = g.get(sig);
    if (!list) g.set(sig, [e]);
    else if (slot === 'accessory' && list.length < 2) list.push(e);
  }

  // keep the strongest pieces of each slot on their own, plus the best few of every family
  const cands = new Map<EquipSlot, InventoryEntry[]>();
  for (const [slot, g] of groups) {
    const pos = (slot === 'accessory' ? 'acc1' : slot) as EquipPosition;
    const scored = [...g.values()].map((list) => ({ list, v: evaluate({ ...current, [pos]: list[0] }) }));
    scored.sort((a, b) => b.v - a.v);
    const keep = new Set(scored.slice(0, 12));
    const perFamily = new Map<string, number>();
    for (const x of scored) {
      const f = familyOf(x.list[0]);
      const n = perFamily.get(f) ?? 0;
      if (n < 3) keep.add(x);
      perFamily.set(f, n + 1);
    }
    for (const x of scored) if (x.list.some((e) => equippedUids.has(e.uid))) keep.add(x);
    cands.set(
      slot,
      scored.filter((x) => keep.has(x)).flatMap((x) => x.list),
    );
  }

  const used = (lo: Loadout, pos: EquipPosition, e: InventoryEntry) => EQUIP_POSITIONS.some((q) => q !== pos && lo[q]?.uid === e.uid);

  const climb = (start: Loadout) => {
    let best = { ...start };
    let bestV = evaluate(best);
    const tryLo = (lo: Loadout) => {
      const v = evaluate(lo);
      if (v > bestV * (1 + 1e-9)) {
        best = lo;
        bestV = v;
        return true;
      }
      return false;
    };
    for (let round = 0; round < 40; round++) {
      let improved = false;
      // one slot at a time (empty included)
      for (const pos of EQUIP_POSITIONS) {
        for (const e of [null, ...(cands.get(SLOT_OF[pos]) ?? [])]) {
          if (e && used(best, pos, e)) continue;
          if (tryLo({ ...best, [pos]: e })) improved = true;
        }
      }
      // armor sets: 2~4 pieces of one family together (one swap alone may not show a set's worth)
      const families = new Set<string>();
      for (const pos of ARMOR_POS) for (const e of cands.get(SLOT_OF[pos]) ?? []) families.add(familyOf(e));
      for (const f of families) {
        const top = new Map<EquipPosition, InventoryEntry>();
        for (const pos of ARMOR_POS) {
          const list = (cands.get(SLOT_OF[pos]) ?? []).filter((e) => familyOf(e) === f);
          let pick: InventoryEntry | undefined;
          let pv = -1;
          for (const e of list) {
            const v = evaluate({ ...best, [pos]: e });
            if (v > pv) [pick, pv] = [e, v];
          }
          if (pick) top.set(pos, pick);
        }
        for (let mask = 3; mask < 16; mask++) {
          const ps = ARMOR_POS.filter((_, i) => mask & (1 << i));
          if (ps.length < 2 || !ps.every((pos) => top.has(pos))) continue;
          const lo = { ...best };
          for (const pos of ps) lo[pos] = top.get(pos)!;
          if (tryLo(lo)) improved = true;
        }
      }
      // both accessory slots together
      const acc = (cands.get('accessory') ?? []).slice(0, 24);
      for (let i = 0; i < acc.length; i++)
        for (let j = i + 1; j < acc.length; j++) if (tryLo({ ...best, acc1: acc[i], acc2: acc[j] })) improved = true;
      if (!improved) break;
    }
    return { lo: best, v: bestV };
  };

  // climb from what is worn now and from the best piece of every slot on its own; keep the better
  const greedy = { ...current };
  for (const pos of EQUIP_POSITIONS) {
    const list = cands.get(SLOT_OF[pos]) ?? [];
    const free = list.filter((e) => !used(greedy, pos, e));
    if (free.length) greedy[pos] = free[0];
  }
  const a = climb(current);
  const b = climb(greedy);
  const win = b.v > a.v * (1 + 1e-9) ? b : a;
  const before = evaluate(current);
  const lo = win.v > before * (1 + 1e-9) ? win.lo : current;

  const equipment = {} as Record<EquipPosition, string | null>;
  const changes: BestGearPlan['changes'] = [];
  for (const pos of EQUIP_POSITIONS) {
    equipment[pos] = lo[pos]?.uid ?? null;
    if (equipment[pos] !== (current[pos]?.uid ?? null)) changes.push({ pos, from: current[pos]?.itemId ?? null, to: lo[pos]?.itemId ?? null });
  }
  return { equipment, before, after: evaluate(lo), changes };
}

/** Equips the strongest combination in the bag. */
export function equipBest(s: GameState, ctx: Ctx): BestGearPlan {
  const plan = planBestGear(s);
  if (!plan.changes.length) {
    toast(ctx, 'item', '최고 조합 장착', '이미 가장 강한 조합을 장착하고 있어요.');
    sfx(ctx, 'confirm');
    return plan;
  }
  for (const pos of EQUIP_POSITIONS) s.player.equipment[pos] = plan.equipment[pos];
  clampVitals(s);
  const gain = (plan.after / Math.max(1e-9, plan.before) - 1) * 100;
  const names = plan.changes.map((c) => `${SLOT_LABEL[c.pos]} ${c.to ? getItem(c.to).name : '해제'}`);
  toast(ctx, 'item', `최고 조합 장착 · 전투력 +${gain >= 10 ? Math.round(gain) : gain.toFixed(1)}%`, `${plan.changes.length}곳 교체 — ${names.slice(0, 4).join(', ')}${names.length > 4 ? ' 외' : ''}`);
  sfx(ctx, 'upgradeOk');
  return plan;
}

/** Combat power of what is equipped now (same measure as the planner). */
export function loadoutPower(s: GameState) {
  return combatPower(deriveStats(s), getCharacter(s.player.activeCharacter).type);
}
