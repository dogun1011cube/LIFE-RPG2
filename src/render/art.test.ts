import { describe, expect, it } from 'vitest';
import { resolvePalette, tone } from './draw';
import { ICON_DENSITY, ICONS, SPRITES } from './sprites';
import { CARD_ART_IDS, cardArtRows } from './cardArt';

describe('double-detail art', () => {
  it('every sprite and icon is a full grid of its density, using only palette keys', () => {
    for (const [id, def] of Object.entries(SPRITES)) {
      const w = def.rows[0].length;
      expect(def.rows.every((r) => r.length === w), id).toBe(true);
      expect(w % (def.density ?? 1), id).toBe(0);
      const keys = new Set([...Object.keys(def.palette), ...Object.keys(def.derive ?? {})]);
      for (const r of def.rows) for (const c of r) if (c !== '.') expect(keys.has(c), `${id} uses '${c}'`).toBe(true);
      for (const [k, [from]] of Object.entries(def.derive ?? {})) expect(def.palette[from], `${id} ${k}←${from}`).toBeTruthy();
    }
    for (const [id, rows] of Object.entries(ICONS)) {
      expect(rows.length % ICON_DENSITY, id).toBe(0);
      expect(rows.every((r) => r.length === rows[0].length), id).toBe(true);
    }
  });

  it('palette overrides recolour the derived shades too', () => {
    const def = SPRITES.slime;
    const base = resolvePalette(def);
    const over: Record<string, string> = { a: '#1c7ed6', b: '#4dabf7', c: '#a5d8ff', d: '#1864ab' };
    const blue = resolvePalette(def, over);
    const derived = Object.entries(def.derive ?? {}).filter(([, [from]]) => from in over);
    expect(derived.length).toBeGreaterThan(0);
    for (const [k] of derived) expect(blue[k], k).not.toBe(base[k]);
    // a hue-shifted shadow is darker than its base, a highlight lighter
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11; };
    expect(lum(tone('#4dabf7', -0.3))).toBeLessThan(lum('#4dabf7'));
    expect(lum(tone('#4dabf7', 0.3))).toBeGreaterThan(lum('#4dabf7'));
  });

  it('lobby card illustrations are 64×64 grids using only their palette', () => {
    expect(CARD_ART_IDS.length).toBe(5);
    for (const id of CARD_ART_IDS) {
      const { rows, palette } = cardArtRows(id);
      expect(rows.length, id).toBe(64);
      expect(rows.every((r) => r.length === 64), id).toBe(true);
      for (const r of rows) for (const c of r) if (c !== '.') expect(palette[c], `${id} uses '${c}'`).toBeTruthy();
    }
  });
});
