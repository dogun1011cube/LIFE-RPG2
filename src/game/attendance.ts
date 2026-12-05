import type { Ctx } from './core';
import { addItem, GameError, gainGold, sfx, toast } from './core';
import { levelFromExp } from './progression';
import type { GameState } from './types';
import { goldIncome } from '../data/economy';
import { catchUpGoldMult } from './catchup';

// ─────────────────────────────────────────────────────────────
// Daily attendance (출석 보상): one claim per RPG day. Claiming on
// consecutive days walks a 7-day cycle whose gold grows each day and
// ends with a gold chest; missing a day starts the cycle again.
// ─────────────────────────────────────────────────────────────

export const ATTENDANCE_CYCLE = [1, 1.5, 2, 2.5, 3, 4, 6];
export const ATTENDANCE_ITEMS: Record<number, string> = { 3: 'chest_bronze', 5: 'chest_silver', 7: 'chest_gold' };

/** Gold of cycle day `k` (1~7) at `level`. */
export function attendanceGold(level: number, k: number) {
  return goldIncome(Math.round((500 + 150 * level) * ATTENDANCE_CYCLE[k - 1]));
}

export interface AttendanceStatus {
  canClaim: boolean;
  /** Cycle day (1~7) the next claim gives (or the one claimed today). */
  next: number;
  /** Days of the cycle already done (0~7), counting today if claimed. */
  done: number;
  claimedToday: boolean;
  gold: number;
}

export function attendanceStatus(s: GameState): AttendanceStatus {
  const a = s.attendance;
  const level = levelFromExp(s.player.totalExp);
  const claimedToday = a.lastDay === s.day.number;
  const cu = catchUpGoldMult(s);
  if (claimedToday) return { canClaim: false, next: a.streak, done: a.streak, claimedToday, gold: Math.floor(attendanceGold(level, a.streak || 1) * cu) };
  const continues = a.lastDay > 0 && a.lastDay === s.day.number - 1 && a.streak < 7;
  const next = continues ? a.streak + 1 : 1;
  return { canClaim: true, next, done: next - 1, claimedToday, gold: Math.floor(attendanceGold(level, next) * cu) };
}

export function claimAttendance(s: GameState, ctx: Ctx) {
  const st = attendanceStatus(s);
  if (!st.canClaim) throw new GameError('오늘의 출석 보상은 이미 받았어요. 새 RPG 하루에 다시 받을 수 있어요.');
  const gold = gainGold(s, st.gold, false, true);
  const item = ATTENDANCE_ITEMS[st.next];
  if (item) addItem(s, item, 1, ctx, false);
  s.attendance = { lastDay: s.day.number, streak: st.next, total: (s.attendance.total || 0) + 1 };
  toast(ctx, 'gold', `출석 ${st.next}일차`, `+${gold.toLocaleString()} G${item ? ' · 보물상자' : ''}`);
  sfx(ctx, st.next === 7 ? 'gachaLegend' : 'coin');
  return { day: st.next, gold, item: item ?? null };
}
