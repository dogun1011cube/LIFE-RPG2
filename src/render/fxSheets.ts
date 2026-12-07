import sparkUrl from '../assets/fx/spark.png';
import slashUrl from '../assets/fx/slash.png';
import boomUrl from '../assets/fx/boom.png';
import burstUrl from '../assets/fx/burst.png';
import { makeCanvas } from './draw';

// ─────────────────────────────────────────────────────────────
// Hand-drawn pixel effect strips (art/vfx in the pixel-art-vfx workflow):
// each frame grows, holds the impact, breaks up and fades by stepping a
// 5-slot ramp (deep · dark · mid · light · white) — never by alpha. The
// strips are drawn in a fixed review palette; here every pixel is mapped
// back to its ramp slot so one strip can be recoloured for any skill.
// ─────────────────────────────────────────────────────────────

export type VfxName = 'spark' | 'slash' | 'boom' | 'burst';

interface Def {
  url: string;
  /** Frame size (square, logical pixels). */
  size: number;
  /** Frame durations (ms at ×1); the impact frame is the longest of the opening ones. */
  ms: number[];
}

const DEFS: Record<VfxName, Def> = {
  spark: { url: sparkUrl, size: 32, ms: [40, 90, 60, 60, 70, 70, 80] },
  slash: { url: slashUrl, size: 64, ms: [40, 50, 100, 60, 70, 70] },
  boom: { url: boomUrl, size: 64, ms: [40, 80, 70, 70, 80, 90, 90, 100, 100] },
  burst: { url: burstUrl, size: 96, ms: [40, 110, 70, 70, 80, 80, 90] },
};

/** The review palette the strips were rendered in → ramp slot (1 deep … 5 white). */
const SLOT: Record<string, number> = { '1a1033': 1, '3b4cca': 2, '4dabf7': 3, a5d8ff: 4, ffffff: 5 };

interface Strip {
  w: number;
  h: number;
  /** Ramp slot per pixel (0 = empty). */
  idx: Uint8Array;
}

const strips: Partial<Record<VfxName, Strip>> = {};
const tinted = new Map<string, HTMLCanvasElement>();

function load() {
  if (typeof Image === 'undefined' || typeof document === 'undefined') return;
  for (const name of Object.keys(DEFS) as VfxName[]) {
    const img = new Image();
    img.onload = () => {
      const c = makeCanvas(img.width, img.height);
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      const idx = new Uint8Array(img.width * img.height);
      for (let i = 0; i < idx.length; i++) {
        if (d[i * 4 + 3] < 128) continue;
        const hex = ((d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2]).toString(16).padStart(6, '0');
        idx[i] = SLOT[hex] ?? 3;
      }
      strips[name] = { w: img.width, h: img.height, idx };
    };
    img.src = DEFS[name].url;
  }
}
load();

function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const DEEP: [number, number, number] = [11, 8, 32];

/** The 5-slot ramp of a skill colour: deep, dark, mid (the colour), light, white. */
export function vfxRamp(color: string): [number, number, number][] {
  const c = rgb(color) ?? [255, 255, 255];
  const mix = (a: [number, number, number], b: [number, number, number], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k)) as [number, number, number];
  return [mix(c, DEEP, 0.72), mix(c, DEEP, 0.38), c, mix(c, [255, 255, 255], 0.5), [255, 255, 255]];
}

function stripFor(name: VfxName, color: string): HTMLCanvasElement | null {
  const key = `${name}|${color}`;
  const hit = tinted.get(key);
  if (hit) return hit;
  const s = strips[name];
  if (!s) return null;
  const ramp = vfxRamp(color);
  const c = makeCanvas(s.w, s.h);
  const g = c.getContext('2d')!;
  const img = g.createImageData(s.w, s.h);
  for (let i = 0; i < s.idx.length; i++) {
    const k = s.idx[i];
    if (!k) continue;
    const [r, gg, b] = ramp[k - 1];
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = gg;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  if (tinted.size > 64) tinted.clear();
  tinted.set(key, c);
  return c;
}

/** How long an effect plays (ms). */
export function vfxDuration(name: VfxName) {
  return DEFS[name].ms.reduce((a, b) => a + b, 0);
}

/** Which frame shows `t` ms in (−1 once it is over). */
export function vfxFrame(name: VfxName, t: number) {
  let acc = 0;
  const ms = DEFS[name].ms;
  for (let i = 0; i < ms.length; i++) {
    acc += ms[i];
    if (t < acc) return i;
  }
  return -1;
}

/** Draws the frame of `name` showing `t` ms in, centred on (x, y), `scale`× and turned by `rot`. */
export function drawVfx(ctx: CanvasRenderingContext2D, name: VfxName, color: string, t: number, x: number, y: number, scale = 1, rot = 0) {
  const def = DEFS[name];
  if (!def) return;
  const i = vfxFrame(name, t);
  if (i < 0) return;
  const strip = stripFor(name, color);
  if (!strip) return;
  const s = def.size;
  const d = Math.round(s * scale);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (rot) ctx.rotate(rot);
  ctx.drawImage(strip, i * s, 0, s, s, -Math.round(d / 2), -Math.round(d / 2), d, d);
  ctx.restore();
}
