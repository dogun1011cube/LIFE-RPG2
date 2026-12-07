import { describe, expect, it } from 'vitest';
import { fmtPower, mainQuestTarget } from './lobby';

describe('home lobby helpers', () => {
  it('formats combat power exactly, then in Korean units', () => {
    expect(fmtPower(12580)).toBe('12,580');
    expect(fmtPower(99_999)).toBe('99,999');
    expect(fmtPower(123_456)).toBe('12.3만');
    expect(fmtPower(5_000_000)).toBe('500만');
    expect(fmtPower(250_000_000)).toBe('2.5억');
    expect(fmtPower(3e12)).toBe('3조');
    expect(fmtPower(-5)).toBe('0');
  });

  it('main quest aims at floor 50, then the next 50', () => {
    expect(mainQuestTarget(0)).toBe(50);
    expect(mainQuestTarget(24)).toBe(50);
    expect(mainQuestTarget(49)).toBe(50);
    expect(mainQuestTarget(50)).toBe(100);
    expect(mainQuestTarget(137)).toBe(150);
  });
});
