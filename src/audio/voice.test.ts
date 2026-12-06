import { describe, expect, it } from 'vitest';
import { WITCH, WITCH_FORMS } from '../data/characters';
import { normalizeState } from '../game/state';
import { createNewGame } from '../game/state';
import { lineMs, sayLine, VOICE_PROFILES, voiceProfileFor } from './voice';

describe('spoken skill lines (대사 음성)', () => {
  it('every Marvel skill has a line, and every Marvel character has a voice', () => {
    for (const ch of [WITCH, ...WITCH_FORMS]) {
      for (const sk of ch.skills) {
        expect(sk.line, `${ch.id} ${sk.id}`).toBeTruthy();
        expect(VOICE_PROFILES[(sk.fx ?? '').split('_')[0]], `${sk.fx}`).toBeDefined();
      }
    }
  });

  it('a longer line takes longer; pauses and a slower pace stretch it', () => {
    expect(lineMs('See you soon.')).toBeLessThan(lineMs('Perfectly balanced, as all things should be.'));
    expect(lineMs('I am... Iron Man.')).toBeGreaterThan(lineMs('I am Iron Man.'));
    expect(lineMs('Dread it. Run from it.', 0.8)).toBeGreaterThan(lineMs('Dread it. Run from it.', 1));
    // about 14 letters a second: a long line of Wanda's is several seconds, a short one about one
    const long = "You break the rules and become a hero. I do it and I become the enemy. That doesn't seem fair.";
    expect(lineMs(long) / 1000).toBeGreaterThan(5);
    expect(lineMs(long) / 1000).toBeLessThan(9);
    expect(lineMs('See you soon.') / 1000).toBeLessThan(1.5);
  });

  it('each character sounds different (Thanos low and slow, Iron Man quick)', () => {
    expect(voiceProfileFor('tt_balance').pitch).toBeLessThan(voiceProfileFor('ar_cannon').pitch);
    expect(voiceProfileFor('tt_balance').rate).toBeLessThan(voiceProfileFor('ar_cannon').rate);
    expect(voiceProfileFor('cw_orb').female).toBe(true);
    expect(voiceProfileFor('unknown_fx')).toEqual({ pitch: 1, rate: 1 });
  });

  it('without speech support the line still lasts its length (subtitle only)', async () => {
    const t0 = performance.now();
    const v = sayLine('See you soon.', 'tm_conquest', { delay: 20 });
    expect(v.spoken).toBe(false);
    expect(v.ms).toBeGreaterThan(0);
    await v.done;
    expect(v.endedAt).toBeDefined();
    expect(performance.now() - t0).toBeGreaterThanOrEqual(v.ms + 15);
    // a faster battle speeds the voice up
    expect(sayLine('See you soon.', 'tm_conquest', { speed: 2 }).ms).toBeLessThan(v.ms);
  });

  it('old saves get the voice setting turned on', () => {
    const s = createNewGame('t') as unknown as { settings: Record<string, unknown> };
    delete s.settings.voice;
    expect(normalizeState(s).settings.voice).toBe(true);
  });
});
