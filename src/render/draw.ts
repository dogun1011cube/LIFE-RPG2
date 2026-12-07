import { getMonster } from '../data/monsters';
import type { SpriteId } from '../data/monsters';
import type { HeroSpriteId } from './sprites';
import type { SpriteDef } from './sprites';
import { ICON_ALIAS, ICON_DENSITY, ICONS, SPRITES } from './sprites';

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number) {
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, l, 0];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, l, s];
}

function hslToRgb(h: number, l: number, s: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/**
 * A pixel-art shade of a colour: amount < 0 darkens and leans the hue toward blue-violet,
 * amount > 0 lightens toward warm yellow (hue-shifted ramps instead of plain black/white mixing).
 */
export function tone(hex: string, amount: number) {
  const [r, g, b] = hexToRgb(hex);
  let [h, l, s] = rgbToHsl(r, g, b);
  const grey = s < 0.08;
  const target = amount < 0 ? (grey ? 0.66 : 0.7) : grey ? 0.14 : 0.15;
  const shift = grey ? 0 : (amount < 0 ? 0.05 : 0.02) * Math.min(1, Math.abs(amount) / 0.4);
  const d = ((((target - h + 0.5) % 1) + 1) % 1) - 0.5;
  h = (h + Math.max(-shift, Math.min(shift, d)) + 1) % 1;
  if (amount < 0) {
    l = l * (1 + amount);
    s = Math.min(1, s * (1 + (0.15 * -amount) / 0.4) + (grey ? 0.06 : 0));
  } else {
    l = l + (1 - l) * amount;
    s = s * (1 - 0.35 * amount);
  }
  const [R, G, B] = hslToRgb(h, l, s);
  return rgbToHex(R, G, B);
}

/** amount > 0 → lighter, < 0 → darker. */
export function shade(hex: string, amount: number) {
  const [r, g, b] = hexToRgb(hex);
  if (amount >= 0) return rgbToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  return rgbToHex(r * (1 + amount), g * (1 + amount), b * (1 + amount));
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** Backing-store pixels per logical pixel of the battle / stage canvases (lets double-detail art show). */
export const RES = 2;

const cache = new Map<string, HTMLCanvasElement>();

type Dense = HTMLCanvasElement & { __d?: number };

/** Source pixels per logical pixel of a sprite canvas (2 = drawn at double detail). */
export function dens(c: CanvasImageSource): number {
  return (c as Dense).__d || 1;
}
/** Logical width / height of a sprite canvas (what `width` meant before double-detail art). */
export const sw = (c: HTMLCanvasElement) => c.width / dens(c);
export const sh = (c: HTMLCanvasElement) => c.height / dens(c);

/** Renders a pixel grid to a 1:1 canvas (cached). Rows are padded to equal width. */
export function gridCanvas(rows: string[], palette: Record<string, string>, key: string, density = 1): HTMLCanvasElement {
  const hit = cache.get(key);
  if (hit) return hit;
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const c = makeCanvas(w, h) as Dense;
  if (density !== 1) c.__d = density;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const col = palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  cache.set(key, c);
  return c;
}

/** A sprite's palette with overrides applied; derived shade keys follow the colour they come from. */
export function resolvePalette(def: SpriteDef, overrides: Record<string, string> = {}): Record<string, string> {
  const pal = { ...def.palette, ...overrides };
  if (def.derive) {
    for (const [k, [from, amt]] of Object.entries(def.derive)) {
      if (k in overrides) continue;
      const base = pal[from];
      if (base) pal[k] = tone(base, amt);
    }
  }
  return pal;
}

export function spriteCanvas(id: SpriteId | HeroSpriteId | 'crown', overrides: Record<string, string> = {}): HTMLCanvasElement {
  const def = SPRITES[id];
  const key = 'spr:' + id + ':' + JSON.stringify(overrides);
  const hit = cache.get(key);
  if (hit) return hit;
  return gridCanvas(def.rows, resolvePalette(def, overrides), key, def.density ?? 1);
}

export function monsterCanvas(defId: string) {
  const m = getMonster(defId);
  return spriteCanvas(m.sprite, m.colors || {});
}

/** White (or colored) silhouette used for hit flashes. */
export function silhouette(src: HTMLCanvasElement, color = '#ffffff'): HTMLCanvasElement {
  const tagged = src as HTMLCanvasElement & { __sil?: Record<string, HTMLCanvasElement> };
  tagged.__sil ||= {};
  if (tagged.__sil[color]) return tagged.__sil[color];
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  tagged.__sil[color] = c;
  return c;
}

export function iconPalette(tint: string): Record<string, string> {
  return {
    m: tint,
    l: shade(tint, 0.45),
    d: shade(tint, -0.4),
    // double-detail icons: a soft mid-shadow, a deep shadow and a tinted highlight
    M: tone(tint, -0.2),
    D: tone(tint, -0.58),
    L: tone(tint, 0.72),
    k: '#0b0b14',
    g: '#ffd43b',
    w: '#ffffff',
    s: '#ffd8a8',
    // fixed colours (not tinted) — used by the GOD / World Creator pet icons and Divine gear
    r: '#ff4d6d',
    o: '#ff922b',
    y: '#fff3bf',
    e: '#69db7c',
    c: '#4dd8ff',
    b: '#5c7cfa',
    v: '#b197fc',
    p: '#f783ac',
    h: '#5f3dc4',
    n: '#c5f6fa',
    // World Creator / Divine gear: crimson & black demon wing, dark gold, dark orb, magenta ring, feather grey, light gold
    x: '#a3123a',
    z: '#2b0a1a',
    u: '#c48a12',
    a: '#8f3dff',
    q: '#ff3dbe',
    i: '#cfd8e3',
    f: '#ffe98a',
  };
}

export function iconCanvas(icon: string, tint: string): HTMLCanvasElement {
  const name = ICONS[icon] ? icon : ICON_ALIAS[icon] || 'gem';
  return gridCanvas(ICONS[name], iconPalette(tint), 'ico:' + name + ':' + tint, ICON_DENSITY);
}

/** Draws a canvas scaled with nearest-neighbour. */
export function blit(ctx: CanvasRenderingContext2D, src: CanvasImageSource, x: number, y: number, scale: number, w?: number, h?: number) {
  ctx.imageSmoothingEnabled = false;
  const sw = w ?? (src as HTMLCanvasElement).width;
  const sh = h ?? (src as HTMLCanvasElement).height;
  ctx.drawImage(src, Math.round(x), Math.round(y), sw * scale, sh * scale);
}

/**
 * <img> props for a sprite at a logical scale: the bitmap keeps every source pixel
 * (double-detail art renders at twice the size) and width/height set the on-screen size,
 * so phones with high-density screens show the full detail.
 */
export function pixelImg(c: HTMLCanvasElement, scale: number): { src: string; width: number; height: number } {
  return { src: toDataURL(c, scale), width: Math.round(sw(c) * scale), height: Math.round(sh(c) * scale) };
}

/** Data URL of a canvas enlarged `scale`× per source pixel (nearest-neighbour). */
export function toDataURL(c: HTMLCanvasElement, scale: number): string {
  const key = 'url:' + scale;
  const tagged = c as HTMLCanvasElement & { __urls?: Record<string, string> };
  tagged.__urls ||= {};
  if (tagged.__urls[key]) return tagged.__urls[key];
  const out = makeCanvas(c.width * scale, c.height * scale);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, 0, 0, out.width, out.height);
  const url = out.toDataURL();
  tagged.__urls[key] = url;
  return url;
}
