import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { makeCtx } from './core';
import { GIFT_MAX, GIFT_MEMORY, giftProblem, koreanAmount, parseAmount, receiveGifts } from './gifts';
import { seeded } from './rng';
import { createNewGame, normalizeState } from './state';
import type { GameState } from './types';

describe('gifts from the admin', () => {
  it('adds each gift once and announces the total', () => {
    const s0 = createNewGame('g');
    const ctx = makeCtx(seeded(1), 1);
    const gifts = [
      { id: 'a', gold: 1000, gems: 5, diamonds: 0, note: '보상' },
      { id: 'b', gold: 0, gems: 0, diamonds: 2, note: '' },
      { id: 'a', gold: 1000, gems: 5, diamonds: 0, note: '보상' }, // the same gift twice in one batch
    ];
    const s1 = produce(s0, (d) => void receiveGifts(d as GameState, ctx, gifts));
    expect(s1.player.gold).toBe(s0.player.gold + 1000);
    expect(s1.player.gems).toBe((s0.player.gems ?? 0) + 5);
    expect(s1.player.diamonds).toBe((s0.player.diamonds ?? 0) + 2);
    expect(s1.giftsReceived).toEqual(['a', 'b']);
    expect(ctx.events).toContainEqual({ type: 'gift', gold: 1000, gems: 5, diamonds: 2, count: 2, notes: ['보상'] });
    // taken gifts are ignored later
    const ctx2 = makeCtx(seeded(1), 2);
    const s2 = produce(s1, (d) => void receiveGifts(d as GameState, ctx2, gifts));
    expect(s2).toBe(s1);
    expect(ctx2.events).toEqual([]);
  });

  it('remembers the latest ids only, and old saves start with none', () => {
    const s0 = createNewGame('m');
    const many = Array.from({ length: GIFT_MEMORY + 20 }, (_, i) => ({ id: 'g' + i, gold: 1, gems: 0, diamonds: 0, note: '' }));
    const s1 = produce(s0, (d) => void receiveGifts(d as GameState, makeCtx(seeded(1), 1), many));
    expect(s1.player.gold).toBe(s0.player.gold + many.length);
    expect(s1.giftsReceived).toHaveLength(GIFT_MEMORY);
    expect(s1.giftsReceived[s1.giftsReceived.length - 1]).toBe('g' + (many.length - 1));
    const old = JSON.parse(JSON.stringify(s0));
    delete old.giftsReceived;
    expect(normalizeState(old).giftsReceived).toEqual([]);
    expect(normalizeState({ ...s1, giftsReceived: ['x', 3, null, 'y'] }).giftsReceived).toEqual(['x', 'y']);
  });

  it('reads amounts typed with Korean units and checks what can be sent', () => {
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('1,500,000')).toBe(1_500_000);
    expect(parseAmount('150만')).toBe(1_500_000);
    expect(parseAmount('2.5억')).toBe(250_000_000);
    expect(parseAmount('3조 5000억')).toBe(3_500_000_000_000);
    expect(parseAmount('1억2345만6789')).toBe(123_456_789);
    expect(parseAmount('abc')).toBeNaN();
    expect(parseAmount('1.5')).toBeNaN();
    expect(parseAmount('-3')).toBeNaN();
    expect(koreanAmount(123_456_789)).toBe('1억 2,345만 6,789');
    expect(koreanAmount(1e12)).toBe('1조');
    expect(koreanAmount(9999)).toBe('9,999');
    expect(giftProblem({ gold: 1, gems: 0, diamonds: 0 })).toBeNull();
    expect(giftProblem({ gold: 0, gems: 0, diamonds: 0 })).toContain('하나 이상');
    expect(giftProblem({ gold: GIFT_MAX + 1, gems: 0, diamonds: 0 })).toContain('1,000조');
    expect(giftProblem({ gold: 1, gems: 0, diamonds: 0, note: 'x'.repeat(101) })).toContain('메모');
  });
});
