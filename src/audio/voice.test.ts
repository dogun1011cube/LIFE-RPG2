import { describe, expect, it } from 'vitest';
import { WITCH, WITCH_FORMS } from '../data/characters';
import { createNewGame, normalizeState } from '../game/state';
import { setVoice } from './voice';

describe('skill lines (대사)', () => {
  it('every Marvel skill has a line, shown as the scene subtitle', () => {
    for (const ch of [WITCH, ...WITCH_FORMS]) for (const sk of ch.skills) expect(sk.line, `${ch.id} ${sk.id}`).toBeTruthy();
  });

  it('old saves get the skill voices turned on', () => {
    const s = createNewGame('t') as unknown as { settings: Record<string, unknown> };
    delete s.settings.voice;
    expect(normalizeState(s).settings.voice).toBe(true);
  });
});

describe('the player’s own skill voices (내 음성)', () => {
  it('cuts the silence at both ends, keeps a little air, and brings a quiet voice up', async () => {
    const { trimSilence } = await import('./customVoice');
    const rate = 8000;
    const data = new Float32Array(rate * 3); // 3 s: 1 s silence, 1 s voice at 0.1, 1 s silence
    for (let i = rate; i < rate * 2; i++) data[i] = 0.1 * Math.sin(i / 3);
    // a little hiss in the silence is not a voice
    for (let i = 0; i < data.length; i += 97) data[i] += 0.004;
    const t = trimSilence(data, rate)!;
    expect(t).not.toBeNull();
    expect(t.start / rate).toBeGreaterThan(0.85);
    expect(t.start / rate).toBeLessThan(1);
    expect(t.end / rate).toBeGreaterThan(2);
    expect(t.end / rate).toBeLessThan(2.3);
    // peak 0.1 → brought up (×4 at most), never turned down
    expect(t.gain).toBeCloseTo(4, 5);
    const loud = new Float32Array(rate).map((_, i) => 0.95 * Math.sin(i / 3));
    expect(trimSilence(loud, rate)!.gain).toBe(1);
    // nothing but silence: no clip
    expect(trimSilence(new Float32Array(rate), rate)).toBeNull();
  });

  it('without a clip (or with the voices off) the skill has no voice — the subtitle only', async () => {
    const { activeClip, customClip, loadClips } = await import('./customVoice');
    await loadClips(); // no IndexedDB here: nothing, quietly
    expect(customClip('cw_q')).toBeUndefined();
    expect(activeClip('cw_q')).toBeUndefined();
    expect(activeClip(undefined)).toBeUndefined();
    setVoice(false, 0.6);
    expect(activeClip('cw_q')).toBeUndefined();
    setVoice(true, 0.6);
  });

  it('a clip that cannot play still lasts its length (subtitle only)', async () => {
    const { playClip } = await import('./customVoice');
    const t0 = performance.now();
    const v = playClip({ skillId: 'cw_q', source: 'record', name: '녹음', ms: 120, savedAt: 0 }, { delay: 30 });
    expect(v.ms).toBe(120);
    await v.done;
    expect(v.spoken).toBe(false);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(140);
  });
});
