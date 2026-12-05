import type { Ctx } from './core';
import { addItem, GameError, gainExp, gainGold, sfx, toast } from './core';
import { rollDrop } from './loot';
import { deriveStats, levelFromExp } from './progression';
import type { GameState } from './types';
import { goldIncome } from '../data/economy';
import { catchUpGoldMult } from './catchup';

// ─────────────────────────────────────────────────────────────
// Training ground auto-hunt (자동사냥): rewards build up over real time —
// even while the game is closed — up to IDLE.maxHours, and are collected
// with "수령". Free. Studying still gives what hunting can't
// (stat training, streaks), so the gold rate can be generous.
// ─────────────────────────────────────────────────────────────

export const IDLE = {
  maxHours: 12,
  /** An item drop roll every this many minutes of hunting. */
  dropEveryMin: 15,
};

export function idleRates(s: GameState) {
  const level = levelFromExp(s.player.totalExp);
  return {
    // includes the beginner catch-up bonus
    goldPerMin: Math.floor(goldIncome(20 + level * 1) * catchUpGoldMult(s)),
    expPerMin: 5 + level * 0.1,
    monsterLevel: Math.max(1, level - 2),
  };
}

export interface IdleStatus {
  active: boolean;
  startedAt: number | null;
  /** Minutes counted for rewards (capped). */
  minutes: number;
  capped: boolean;
  gold: number;
  exp: number;
  dropRolls: number;
}

export function idleStatus(s: GameState, now: number): IdleStatus {
  const startedAt = s.idle?.startedAt ?? null;
  if (!startedAt) return { active: false, startedAt: null, minutes: 0, capped: false, gold: 0, exp: 0, dropRolls: 0 };
  const raw = Math.max(0, (now - startedAt) / 60000);
  const minutes = Math.min(IDLE.maxHours * 60, raw);
  const r = idleRates(s);
  const bonus = 1 + deriveStats(s).goldBonus / 100;
  return {
    active: true,
    startedAt,
    minutes,
    capped: raw >= IDLE.maxHours * 60,
    gold: Math.floor(minutes * r.goldPerMin * bonus),
    exp: Math.floor(minutes * r.expPerMin),
    dropRolls: Math.floor(minutes / IDLE.dropEveryMin),
  };
}

export function startIdle(s: GameState, ctx: Ctx) {
  if (s.idle?.startedAt) throw new GameError('이미 자동사냥 중이에요.');
  s.idle = { startedAt: ctx.now };
  toast(ctx, 'info', '자동사냥 시작', `최대 ${IDLE.maxHours}시간 동안 보상이 쌓여요. 게임을 꺼도 계속됩니다.`);
  sfx(ctx, 'confirm');
}

export interface IdleClaim {
  minutes: number;
  gold: number;
  exp: number;
  items: string[];
}

/** Collects the rewards built up so far. Hunting goes on unless `stop`. */
export function claimIdle(s: GameState, ctx: Ctx, stop = false): IdleClaim {
  const st = idleStatus(s, ctx.now);
  if (!st.active) throw new GameError('자동사냥 중이 아니에요.');
  const r = idleRates(s);
  const items: string[] = [];
  for (let i = 0; i < st.dropRolls; i++) {
    const it = rollDrop(ctx.rng, r.monsterLevel, deriveStats(s).luk);
    if (it) {
      addItem(s, it.id, 1, ctx, false);
      items.push(it.id);
    }
  }
  const gold = st.gold > 0 ? gainGold(s, st.gold, false, true) : 0;
  const exp = st.exp > 0 ? gainExp(s, st.exp, 'battle') : 0;
  s.idle = { startedAt: stop ? null : ctx.now };
  if (st.minutes >= 1) {
    toast(ctx, 'gold', '자동사냥 보상', `${Math.floor(st.minutes / 60)}시간 ${Math.floor(st.minutes % 60)}분 · +${gold.toLocaleString()} G · EXP +${exp}${items.length ? ` · 아이템 ${items.length}개` : ''}`);
    sfx(ctx, 'coin');
  } else if (stop) {
    toast(ctx, 'info', '자동사냥 중지', '모인 보상이 없었어요.');
  }
  return { minutes: st.minutes, gold, exp, items };
}
