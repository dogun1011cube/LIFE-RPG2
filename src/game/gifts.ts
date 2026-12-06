import type { Ctx } from './core';
import { sfx } from './core';
import type { GameState } from './types';

// ─────────────────────────────────────────────────────────────
// Gifts from the admin (관리자 선물): currency the admin sends to a player
// from the admin screen. The gift waits on the server (users/{id}/gifts) until
// the player's game picks it up (src/online/session.ts → checkGifts); it is
// added to the save here and only then marked as received on the server. The
// save remembers the ids it has taken, so a gift can never be added twice.
// ─────────────────────────────────────────────────────────────

export interface GiftAmounts {
  gold: number;
  /** Emeralds (stored as gems). */
  gems: number;
  diamonds: number;
}

export interface GiftPayload extends GiftAmounts {
  id: string;
  note: string;
}

/** Most the admin can send of one currency in one gift (1,000조 — well inside safe integers). */
export const GIFT_MAX = 1_000_000_000_000_000;
export const GIFT_NOTE_MAX = 100;
/** How many received gift ids a save keeps (far more than ever arrive between two check-ins). */
export const GIFT_MEMORY = 300;

const whole = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(GIFT_MAX, Math.floor(v))) : 0);

/** Returns an error message, or null when the gift can be sent. */
export function giftProblem(g: GiftAmounts & { note?: string }): string | null {
  for (const v of [g.gold, g.gems, g.diamonds]) {
    if (!Number.isFinite(v) || v < 0 || Math.floor(v) !== v) return '수량은 0 이상의 정수로 입력해 주세요.';
    if (v > GIFT_MAX) return '한 번에 보낼 수 있는 수량은 재화마다 1,000조까지예요.';
  }
  if (g.gold + g.gems + g.diamonds <= 0) return '보낼 재화를 하나 이상 입력해 주세요.';
  if ((g.note ?? '').length > GIFT_NOTE_MAX) return `메모는 ${GIFT_NOTE_MAX}자까지 쓸 수 있어요.`;
  return null;
}

/**
 * Adds gifts to the save (those not taken before) and announces them.
 * Returns the gifts that were added now.
 */
export function receiveGifts(s: GameState, ctx: Ctx, gifts: GiftPayload[]): GiftPayload[] {
  const seen = new Set(s.giftsReceived);
  const fresh: GiftPayload[] = [];
  for (const g of gifts) {
    if (!g.id || seen.has(g.id)) continue;
    seen.add(g.id);
    fresh.push(g);
  }
  if (!fresh.length) return [];
  let gold = 0;
  let gems = 0;
  let diamonds = 0;
  for (const g of fresh) {
    gold += whole(g.gold);
    gems += whole(g.gems);
    diamonds += whole(g.diamonds);
    s.giftsReceived.push(g.id);
  }
  // a gift is not income: it skips gold bonuses and doesn't count toward quests or earned-gold stats
  s.player.gold += gold;
  s.player.gems = (s.player.gems || 0) + gems;
  s.player.diamonds = (s.player.diamonds || 0) + diamonds;
  if (s.giftsReceived.length > GIFT_MEMORY) s.giftsReceived.splice(0, s.giftsReceived.length - GIFT_MEMORY);
  ctx.events.push({ type: 'gift', gold, gems, diamonds, count: fresh.length, notes: fresh.map((g) => (g.note || '').trim()).filter(Boolean) });
  sfx(ctx, 'chest');
  return fresh;
}

/** Korean money units for big numbers: 123456789 → "1억 2,345만 6,789". */
export function koreanAmount(n: number): string {
  n = Math.floor(Math.max(0, n));
  if (n < 10_000) return n.toLocaleString('ko-KR');
  const units: [number, string][] = [
    [1e16, '경'],
    [1e12, '조'],
    [1e8, '억'],
    [1e4, '만'],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [u, name] of units) {
    const q = Math.floor(rest / u);
    if (q > 0) {
      parts.push(`${q.toLocaleString('ko-KR')}${name}`);
      rest -= q * u;
    }
  }
  if (rest > 0) parts.push(rest.toLocaleString('ko-KR'));
  return parts.join(' ');
}

/**
 * Reads an amount typed by the admin: "1500000", "1,500,000", "150만", "3조 5000억", "2.5억".
 * Returns NaN when it can't be read.
 */
export function parseAmount(raw: string): number {
  const t = raw.replace(/[,\s]/g, '');
  if (!t) return 0;
  const unit: Record<string, number> = { 경: 1e16, 조: 1e12, 억: 1e8, 만: 1e4, 천: 1e3 };
  const re = /(\d+(?:\.\d+)?)(경|조|억|만|천)?/gy;
  let total = 0;
  let pos = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    total += parseFloat(m[1]) * (m[2] ? unit[m[2]] : 1);
    pos = re.lastIndex;
    if (pos >= t.length) break;
  }
  if (pos !== t.length) return NaN;
  const n = Math.round(total);
  return Math.abs(total - n) < 1e-6 ? n : NaN; // "1.5" (no unit) isn't a whole number
}
