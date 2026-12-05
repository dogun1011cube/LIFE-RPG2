import type { Ctx } from './core';
import { GameError, fullHeal, gainGold, sfx, toast } from './core';
import { claimAllDaily } from './quests';
import { todayRecords, todaySeconds, todaySubjects } from './study';
import type { DaySummary, GameState } from './types';

/**
 * RPG DAY SYSTEM
 * ──────────────
 * The day never changes because of the real-world clock. It changes only
 * when the player presses "날짜 넘기기" — right away — and after that the
 * next change is possible 18 hours later.
 */

export function goalSeconds(s: GameState) {
  return Math.max(1, s.settings.dailyGoalMinutes) * 60;
}

export function daySummaryNow(s: GameState, now = Date.now()): DaySummary {
  const studySeconds = todaySeconds(s);
  return {
    number: s.day.number,
    startedAt: s.day.startedAt,
    endedAt: s.day.sleptAt ?? now,
    studySeconds,
    subjects: todaySubjects(s),
    records: todayRecords(s).length,
    exp: s.day.expEarned,
    gold: s.day.goldEarned,
    monsters: s.day.monstersDefeated,
    floors: s.day.floorsCleared,
    goalMet: studySeconds >= goalSeconds(s),
    goalMinutes: s.settings.dailyGoalMinutes,
  };
}

/** After a day change, the next one is possible only this many hours later. */
export const DAY_MIN_HOURS = 18;

/**
 * Timestamp from which the date may change again: 18 hours after the last
 * change. The very first change (no finished day yet) is possible right away.
 */
export function nextDayAvailableAt(s: GameState) {
  if (!s.dayHistory.length) return 0;
  return (s.day.startedAt || 0) + DAY_MIN_HOURS * 3600 * 1000;
}

/** ms until the date may change again (0 when it already may). */
export function msUntilNextDay(s: GameState, now: number) {
  return Math.max(0, nextDayAvailableAt(s) - now);
}

/** Changes the date right away: finalises the current RPG day and starts the next one. */
export function advanceDay(s: GameState, ctx: Ctx) {
  const wait = msUntilNextDay(s, ctx.now);
  if (wait > 0) {
    const m = Math.ceil(wait / 60000);
    throw new GameError(`아직 날짜를 바꿀 수 없어요. 날짜를 바꾸고 ${DAY_MIN_HOURS}시간이 지나야 다시 바꿀 수 있어요. (${Math.floor(m / 60)}시간 ${m % 60}분 남음)`);
  }
  s.day.sleptAt = ctx.now;
  // a running stopwatch is paused (its time is kept and can still be recorded)
  if (s.timer?.startedAt) {
    s.timer.accumulated += ctx.now - s.timer.startedAt;
    s.timer.startedAt = null;
  }
  // 1) rewards of the finished day are never lost: auto-claim completed daily quests
  claimAllDaily(s, ctx, true);

  // 2) archive the finished day (records themselves are kept forever in s.study)
  const summary = daySummaryNow(s, ctx.now);
  summary.endedAt = ctx.now;
  s.dayHistory.push(summary);

  // 3) streak — based on completed RPG days, never on midnight
  if (summary.goalMet) {
    s.streak.current += 1;
    s.streak.longest = Math.max(s.streak.longest, s.streak.current);
    s.stats.daysCompleted += 1;
  } else {
    s.streak.current = 0;
  }

  // 4) start the new day
  const prev = s.day.number;
  s.day = {
    number: prev + 1,
    status: 'active',
    startedAt: ctx.now,
    sleptAt: null,
    expEarned: 0,
    goldEarned: 0,
    goldSpent: 0,
    monstersDefeated: 0,
    floorsCleared: 0,
    battlesWon: 0,
    gachaPulls: 0,
  };
  s.quests.dailyClaimed = [];
  s.quests.notified = s.quests.notified.filter((k) => !k.startsWith('d:'));
  delete s.tower.flags['f7_slot_day'];
  fullHeal(s);

  // 5) morning reward
  if (summary.goalMet) {
    const g = gainGold(s, 300 + 100 * Math.min(10, s.streak.current), false, false, true);
    toast(ctx, 'gold', 'DAILY REWARD', `목표 달성 보상: +${g.toLocaleString()} G · 연속 ${s.streak.current}일`);
  } else {
    toast(ctx, 'info', `DAY ${s.day.number}`, '좋은 아침! 오늘도 한 층 더 올라가 봐요.');
  }
  sfx(ctx, 'wake');
  return summary;
}

export function dayElapsedHours(s: GameState, now = Date.now()) {
  return (now - s.day.startedAt) / 3600000;
}
