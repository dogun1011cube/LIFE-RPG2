/**
 * The home lobby scene: a night valley under the moon with floating islands, the crystal-topped
 * Tower of Trials, a forest, and a stone path where the hero waits with a slime companion.
 *
 * Everything is drawn in logical 320×180 pixels at double detail (half-pixel steps), the static
 * layer once into a cache and the living parts (stars, crystal, lantern, fireflies, water) per frame.
 */
import { seeded } from '../game/rng';
import { makeCanvas, RES, sh, sw } from './draw';

export const LW = 320;
export const LH = 180;
/** Feet line of the hero and the slime on the path. */
export const LOBBY_GROUND = 141;
export const TOWER_X = 190;
/** Height of the glowing heart of the crystal crown. */
const CRYSTAL_Y = 36;

type Ctx = CanvasRenderingContext2D;

const H = 0.5; // one detail pixel

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, c: string) {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}

/** Checkerboard of detail pixels in colour c over a box (soft band transitions without blur). */
function dither(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, c: string, density = 0.5) {
  ctx.fillStyle = c;
  for (let y = y0; y < y1; y += H) {
    for (let x = x0; x < x1; x += H) {
      const i = Math.round(x / H) + Math.round(y / H);
      if (density >= 0.5 ? i % 2 === 0 : i % 4 === 0 && Math.round(y / H) % 2 === 0) ctx.fillRect(x, y, H, H);
    }
  }
}

function disc(ctx: Ctx, cx: number, cy: number, r: number, c: string) {
  ctx.fillStyle = c;
  for (let y = -r; y <= r; y += H) {
    const w = Math.sqrt(Math.max(0, r * r - y * y));
    const ww = Math.round(w / H) * H;
    ctx.fillRect(cx - ww, cy + y, ww * 2, H);
  }
}

// ── palette ────────────────────────────────────────────────────────────
const SKY = ['#060920', '#0a0f2c', '#0f1538', '#151b47', '#1c2054', '#25245f', '#30286b', '#3d2d77', '#4b3383'];
const MOON = { hi: '#fffbe6', lit: '#fff1c4', mid: '#efd99a', dark: '#d2b874', crater: '#dcc283', craterLit: '#fff6d6' };
const CLOUD = { dark: '#231f55', mid: '#2f2a69', rim: '#57519a', lit: '#8f86c8' };
const MTN_FAR = { base: '#2a2864', lit: '#3a3a80', shade: '#221f55', snow: '#a9a8e0', snowShade: '#7472b8' };
const MTN_MID = { base: '#1d1b4c', lit: '#2a2a68', shade: '#171542', snow: '#8381c4', snowShade: '#5b58a0' };
const ISLE = { grassHi: '#7fd49a', grass: '#4fa77a', grassDk: '#2e7560', dirt: '#5b3f5e', rockHi: '#56508e', rock: '#3d376d', rockDk: '#2a2552', rockDeep: '#1b1838' };
const STONE = { hi: '#8a90cc', lit: '#6c73b4', mid: '#535a98', dark: '#3d4378', deep: '#2a2f5c', mortar: '#1d2046' };
const CRYSTAL = { white: '#fbf0ff', hi: '#e6c6ff', lit: '#c99cff', mid: '#a06bff', dark: '#7642e0', deep: '#4b22a6', night: '#2c1170' };
const TREE = { far: '#1c2650', farLit: '#2a3868', mid: '#15203f', midLit: '#24385e', near: '#0f1730', nearLit: '#1f3456', trunk: '#120f22' };
const PATH = { hi: '#7c80b6', lit: '#62669c', mid: '#4c5084', dark: '#383b68', deep: '#262849', gap: '#191a33', grass: '#3e8a68', grassHi: '#69bb84', grassDk: '#255a4a' };
const WOOD = { hi: '#a2785a', mid: '#7a5440', dark: '#523629', deep: '#2e1d18', rope: '#c2a878', ropeDk: '#8a7250' };

// ── sky ────────────────────────────────────────────────────────────────
function sky(ctx: Ctx) {
  const bandH = 108 / SKY.length;
  SKY.forEach((c, i) => rect(ctx, 0, i * bandH, LW, bandH + 1, c));
  // dithered seams between bands
  for (let i = 1; i < SKY.length; i++) dither(ctx, 0, i * bandH - 2, LW, i * bandH, SKY[i]);
  rect(ctx, 0, 108, LW, 72, SKY[SKY.length - 1]);
  // faint violet glow over the horizon behind the tower
  ctx.fillStyle = 'rgba(160, 110, 255, 0.10)';
  for (let r = 70; r > 10; r -= 12) {
    ctx.beginPath();
    ctx.ellipse(TOWER_X, 104, r * 1.6, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function staticStars(ctx: Ctx) {
  const rng = seeded(4242);
  const cols = ['#ffffff', '#d8e6ff', '#fff0c2', '#c9b8ff'];
  for (let i = 0; i < 170; i++) {
    const x = Math.floor(rng() * LW / H) * H;
    const y = Math.floor((rng() ** 1.4) * 100 / H) * H;
    ctx.globalAlpha = 0.25 + rng() * 0.6;
    rect(ctx, x, y, H, H, cols[Math.floor(rng() * cols.length)]);
  }
  ctx.globalAlpha = 1;
  // a soft milky band across the sky
  for (let i = 0; i < 260; i++) {
    const t = rng();
    const x = t * LW;
    const y = 8 + t * 46 + (rng() - 0.5) * 18;
    ctx.globalAlpha = 0.12 + rng() * 0.25;
    rect(ctx, Math.floor(x / H) * H, Math.floor(y / H) * H, H, H, '#cdd6ff');
  }
  ctx.globalAlpha = 1;
}

export const MOON_X = 104;
export const MOON_Y = 40;
const MOON_R = 13;

function moon(ctx: Ctx) {
  // halo rings
  for (const [r, a] of [[30, 0.05], [24, 0.07], [19, 0.1]] as const) {
    ctx.globalAlpha = a;
    disc(ctx, MOON_X, MOON_Y, r, '#ffeec0');
  }
  ctx.globalAlpha = 1;
  disc(ctx, MOON_X, MOON_Y, MOON_R + H, '#3a3170');
  disc(ctx, MOON_X, MOON_Y, MOON_R, MOON.mid);
  // light from the top-left: lit body and hot spot, shaded rim bottom-right
  disc(ctx, MOON_X - 1, MOON_Y - 1, MOON_R - 1.5, MOON.lit);
  disc(ctx, MOON_X - 4, MOON_Y - 4, 5, MOON.hi);
  ctx.save();
  ctx.beginPath();
  ctx.arc(MOON_X, MOON_Y, MOON_R, 0, Math.PI * 2);
  ctx.clip();
  disc(ctx, MOON_X + 5, MOON_Y + 5, MOON_R - 3, 'rgba(0,0,0,0)');
  ctx.fillStyle = MOON.dark;
  for (let y = -MOON_R; y <= MOON_R; y += H) {
    const w = Math.sqrt(Math.max(0, MOON_R * MOON_R - y * y));
    const edge = Math.round((w - 1.5 - Math.max(0, y) * 0.12) / H) * H;
    if (y > -6) ctx.fillRect(MOON_X + edge, MOON_Y + y, w - edge + 1, H);
  }
  // craters (dark bowl + lit lower-right lip)
  for (const [x, y, r] of [[-4, 3, 2.5], [4, -3, 2], [2, 6, 1.5], [-6, -5, 1.5], [6, 3, 1]] as const) {
    disc(ctx, MOON_X + x, MOON_Y + y, r, MOON.crater);
    disc(ctx, MOON_X + x + H, MOON_Y + y + H, r - H, MOON.dark);
    rect(ctx, MOON_X + x + r - 1, MOON_Y + y + r - 1, 1, H, MOON.craterLit);
  }
  ctx.restore();
}

/** Puffy night cloud: a row of discs, lit on top by the moon. */
function cloud(ctx: Ctx, x: number, y: number, puffs: [number, number, number][]) {
  for (const [dx, dy, r] of puffs) disc(ctx, x + dx, y + dy + 1, r, CLOUD.dark);
  for (const [dx, dy, r] of puffs) disc(ctx, x + dx, y + dy, r - H, CLOUD.mid);
  for (const [dx, dy, r] of puffs) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, r - H, Math.PI * 1.05, Math.PI * 1.75);
    ctx.lineWidth = 1;
    ctx.strokeStyle = CLOUD.rim;
    ctx.stroke();
    ctx.restore();
    rect(ctx, x + dx - r * 0.5, y + dy - r + 1, r * 0.6, H, CLOUD.lit);
  }
  // flat underside
  const minX = Math.min(...puffs.map(([dx, , r]) => dx - r));
  const maxX = Math.max(...puffs.map(([dx, , r]) => dx + r));
  const by = Math.max(...puffs.map(([, dy]) => dy)) + 2;
  rect(ctx, x + minX + 2, y + by, maxX - minX - 4, 2, CLOUD.dark);
}

// ── mountains ──────────────────────────────────────────────────────────
function ridge(ctx: Ctx, pts: [number, number][], pal: typeof MTN_FAR, snowLine: number, bottom: number) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const rising = y1 < y0; // the face turned to the moon (left) is lit
    for (let x = x0; x < x1; x += H) {
      const t = (x - x0) / (x1 - x0);
      const y = Math.round((y0 + (y1 - y0) * t) / H) * H;
      rect(ctx, x, y, H, bottom - y, rising ? pal.lit : pal.shade);
      // the far foot of every face fades into the base colour
      rect(ctx, x, y + (bottom - y) * 0.55, H, bottom - y, pal.base);
      if (y < snowLine) {
        const depth = Math.min(snowLine - y, 5 + ((x * 7) % 3));
        rect(ctx, x, y, H, depth, rising ? pal.snow : pal.snowShade);
      }
    }
  }
  // dithered seam where faces meet the base
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const yy = Math.max(y0, y1);
    dither(ctx, x0, yy + (bottom - yy) * 0.5, x1, yy + (bottom - yy) * 0.55 + 1, pal.base);
  }
}

// ── floating islands ───────────────────────────────────────────────────
function island(ctx: Ctx, cx: number, top: number, w: number, depth: number, seed: number, trees: number[]) {
  const rng = seeded(seed);
  const half = w / 2;
  // rocky underside: a jagged inverted cone with drips
  for (let x = -half; x < half; x += H) {
    const t = Math.abs(x) / half;
    let d = depth * (1 - t * t) * (0.75 + 0.25 * Math.sin(x * 0.9 + seed)) + 3;
    if (rng() < 0.12) d += 2 + rng() * 4;
    const y0 = top + 3;
    const xx = cx + x;
    rect(ctx, xx, y0, H, d, x < -half * 0.35 ? ISLE.rock : ISLE.rockDk);
    if (x < -half * 0.55) rect(ctx, xx, y0, H, d * 0.5, ISLE.rockHi);
    rect(ctx, xx, y0 + d - 1.5, H, 1.5, ISLE.rockDeep);
    // strata lines
    if (Math.round(x / H) % 9 === 0) rect(ctx, xx, y0 + 2, H, d - 3, ISLE.rockDeep);
  }
  // dirt rim and grass cap (lighter on the moon side)
  rect(ctx, cx - half, top + 2, w, 2, ISLE.dirt);
  for (let x = -half - 1; x < half + 1; x += H) {
    const bump = Math.sin(x * 1.7 + seed) > 0.6 ? H : 0;
    rect(ctx, cx + x, top - bump, H, 2.5 + bump, x < 0 ? ISLE.grass : ISLE.grassDk);
    rect(ctx, cx + x, top - bump, H, H, x < half * 0.2 ? ISLE.grassHi : ISLE.grass);
  }
  // grass blades hanging over the edge
  for (let x = -half; x < half; x += 2.5) if (rng() < 0.6) rect(ctx, cx + x, top + 2.5, H, 1 + rng() * 1.5, ISLE.grassDk);
  for (const tx of trees) pine(ctx, cx + tx, top + 1, 7 + (Math.abs(tx) % 3) * 2, TREE.mid, TREE.midLit);
}

// ── trees ──────────────────────────────────────────────────────────────
function pine(ctx: Ctx, cx: number, base: number, h: number, body: string, lit: string) {
  rect(ctx, cx - H, base - 2, 1, 2, TREE.trunk);
  const tiers = Math.max(2, Math.round(h / 4));
  for (let i = 0; i < tiers; i++) {
    const ty = base - 1.5 - (i * (h - 2)) / tiers;
    const tw = ((tiers - i) / tiers) * h * 0.38 + 1;
    for (let r = 0; r < 4; r += H) {
      const w = Math.round((tw * (r + 1)) / 4 / H) * H;
      const y = ty - 4 + r;
      rect(ctx, cx - w, y, w * 2, H, body);
      rect(ctx, cx - w, y, Math.max(H, w * 0.5), H, lit);
    }
  }
  rect(ctx, cx - H, base - h - 1, 1, 1.5, lit);
}

function forest(ctx: Ctx, y: number, n: number, seed: number, body: string, lit: string, hMin: number, hVar: number) {
  const rng = seeded(seed);
  for (let i = 0; i < n; i++) {
    const x = (i / n) * (LW + 20) - 10 + rng() * 6;
    pine(ctx, Math.round(x / H) * H, y + rng() * 3, hMin + rng() * hVar, body, lit);
  }
  rect(ctx, 0, y + 1, LW, LH - y, body);
}

// ── tower of trials ────────────────────────────────────────────────────
function bricks(ctx: Ctx, x0: number, y0: number, w: number, h: number) {
  // stone body: lit on the moon side (left), shaded on the right third
  rect(ctx, x0, y0, w, h, STONE.mid);
  rect(ctx, x0, y0, w * 0.3, h, STONE.lit);
  rect(ctx, x0 + w * 0.68, y0, w * 0.32, h, STONE.dark);
  rect(ctx, x0 + w - 1.5, y0, 1.5, h, STONE.deep);
  rect(ctx, x0, y0, H, h, STONE.hi);
  for (let y = y0 + 3, row = 0; y < y0 + h; y += 3.5, row++) {
    rect(ctx, x0 + H, y, w - 1, H, STONE.mortar);
    for (let x = x0 + (row % 2 ? 2 : 4.5); x < x0 + w - 1; x += 5) rect(ctx, x, y - 3, H, 3, STONE.mortar);
  }
  // a few lit brick tops
  const rng = seeded(x0 * 31 + y0);
  for (let i = 0; i < (w * h) / 40; i++) {
    const bx = x0 + 1 + Math.floor((rng() * (w * 0.6)) / H) * H;
    const by = y0 + 3.5 + Math.floor(rng() * (h / 3.5 - 1)) * 3.5;
    rect(ctx, bx, by + H, 2, H, STONE.hi);
  }
}

function ledge(ctx: Ctx, cx: number, y: number, w: number) {
  rect(ctx, cx - w / 2, y, w, 3, STONE.mid);
  rect(ctx, cx - w / 2, y, w, 1, STONE.hi);
  rect(ctx, cx + w / 6, y, w / 3, 3, STONE.dark);
  rect(ctx, cx - w / 2, y + 3, w, 1, STONE.deep);
  // crenellations
  for (let x = cx - w / 2; x < cx + w / 2 - 2; x += 4) {
    rect(ctx, x, y - 2.5, 2.5, 2.5, x < cx + w / 6 ? STONE.lit : STONE.dark);
    rect(ctx, x, y - 2.5, 2.5, H, STONE.hi);
  }
}

function archWindow(ctx: Ctx, x: number, y: number, w: number, h: number) {
  rect(ctx, x - H, y, w + 1, h + H, STONE.deep);
  rect(ctx, x, y + 1, w, h - 1, CRYSTAL.dark);
  rect(ctx, x + H, y + H, w - 1, H, CRYSTAL.dark);
  rect(ctx, x, y + 1.5, w, h - 2, CRYSTAL.lit);
  rect(ctx, x + H, y + 2, w * 0.4, h - 3, CRYSTAL.hi);
}

/** A faceted crystal: left facets lit, right facets dark, with a bright ridge. */
function crystal(ctx: Ctx, cx: number, base: number, w: number, h: number, lean = 0) {
  const tip = base - h;
  for (let y = tip; y < base; y += H) {
    const t = (y - tip) / h; // 0 at the tip
    const shoulder = t < 0.65 ? t / 0.65 : 1 - (t - 0.65) * 0.5;
    const half = Math.round((w / 2) * shoulder / H) * H;
    const c = cx + lean * (1 - t);
    const mid = Math.round(c / H) * H;
    if (half < 1) {
      rect(ctx, mid - H, y, 1, H, CRYSTAL.hi);
      rect(ctx, mid - H, y, H, H, CRYSTAL.white);
      continue;
    }
    rect(ctx, mid - half - H, y, half * 2 + 1, H, CRYSTAL.night);
    rect(ctx, mid - half, y, half, H, CRYSTAL.lit);
    rect(ctx, mid - half, y, Math.max(H, half * 0.35), H, CRYSTAL.hi);
    rect(ctx, mid, y, half, H, CRYSTAL.mid);
    rect(ctx, mid + half * 0.55, y, half * 0.45, H, CRYSTAL.dark);
    rect(ctx, mid - H, y, H, H, CRYSTAL.white);
  }
  // facet break line
  for (let x = -w / 2; x < w / 2; x += H) rect(ctx, cx + x, base - h * 0.35 + Math.abs(x) * 0.4, H, H, CRYSTAL.deep);
}

function tower(ctx: Ctx) {
  const cx = TOWER_X;
  // foundation steps
  rect(ctx, cx - 27, 133, 54, 4, STONE.dark);
  rect(ctx, cx - 27, 133, 54, 1, STONE.lit);
  rect(ctx, cx - 24, 130, 48, 3.5, STONE.mid);
  rect(ctx, cx - 24, 130, 48, H, STONE.hi);
  // tiers
  bricks(ctx, cx - 20, 98, 40, 32);
  ledge(ctx, cx, 96, 48);
  bricks(ctx, cx - 16, 72, 32, 24);
  ledge(ctx, cx, 70, 40);
  bricks(ctx, cx - 12, 56, 24, 14);
  ledge(ctx, cx, 54, 32);
  // door: tall glowing arch with steps
  rect(ctx, cx - 6.5, 113, 13, 17, STONE.deep);
  rect(ctx, cx - 5.5, 114, 11, 16, CRYSTAL.deep);
  rect(ctx, cx - 4.5, 113, 9, 1, CRYSTAL.deep);
  rect(ctx, cx - 4.5, 115.5, 9, 14.5, CRYSTAL.mid);
  rect(ctx, cx - 3.5, 116.5, 3, 13.5, CRYSTAL.lit);
  rect(ctx, cx - 3, 117.5, 1, 10, CRYSTAL.hi);
  rect(ctx, cx - 7.5, 111.5, 15, 1.5, STONE.hi);
  // windows
  archWindow(ctx, cx - 14, 104, 4, 7);
  archWindow(ctx, cx + 10, 104, 4, 7);
  archWindow(ctx, cx - 9, 79, 4, 8);
  archWindow(ctx, cx + 5, 79, 4, 8);
  archWindow(ctx, cx - 2, 58, 4, 7);
  // banners hanging from the middle ledge
  for (const bx of [cx - 14, cx + 11]) {
    rect(ctx, bx, 73, 3, 9, '#8f2a4d');
    rect(ctx, bx, 73, 1, 9, '#c43f69');
    rect(ctx, bx, 82, 1, 1, '#8f2a4d');
    rect(ctx, bx + 2, 82, 1, 1, '#8f2a4d');
    rect(ctx, bx + 1, 76, 1, 1, '#ffcf4a');
  }
  // crystal crown
  crystal(ctx, cx - 8, 53, 7, 12, -2);
  crystal(ctx, cx + 8, 53, 7, 11, 2);
  crystal(ctx, cx, 53, 14, 29);
  rect(ctx, cx - 10, 52, 20, 2, STONE.deep);
}

// ── path, fence and lantern ────────────────────────────────────────────
function path(ctx: Ctx) {
  const top = 134;
  rect(ctx, 0, top, LW, LH - top, PATH.gap);
  const rng = seeded(77);
  let y = top + 1;
  let rowH = 5;
  let row = 0;
  while (y < LH) {
    let x = (row % 2) * -5 - rng() * 4;
    while (x < LW) {
      const w = 9 + Math.floor(rng() * 6) + row * 1.5;
      const h = rowH - 1;
      const pick = rng();
      const body = pick < 0.25 ? PATH.lit : pick < 0.8 ? PATH.mid : PATH.dark;
      rect(ctx, x + H, y, w - 1, h, body);
      rect(ctx, x + H, y, w - 1, H, PATH.hi);
      rect(ctx, x + H, y, H, h, PATH.hi);
      rect(ctx, x + H, y + h - H, w - 1, H, PATH.deep);
      rect(ctx, x + w - 1, y, H, h, PATH.deep);
      // cracks and moss
      if (rng() < 0.3) rect(ctx, x + w * 0.4, y + 1, H, h - 2, PATH.deep);
      if (rng() < 0.25) rect(ctx, x + 1, y + h - 1, 2, H, PATH.grassDk);
      x += w;
    }
    y += rowH;
    rowH += 1.5;
    row++;
  }
  // grass lip along the back edge with tufts
  for (let x = 0; x < LW; x += H) {
    const tuft = Math.sin(x * 2.3) + Math.sin(x * 0.7) > 1.2 ? 1.5 : Math.sin(x * 5.1) > 0.7 ? H : 0;
    rect(ctx, x, top - tuft - H, H, 2 + tuft, PATH.grass);
    rect(ctx, x, top - tuft - H, H, H, PATH.grassHi);
    rect(ctx, x, top + 1.5, H, H, PATH.grassDk);
  }
}

function fence(ctx: Ctx, x0: number, x1: number, base: number) {
  const posts: number[] = [];
  for (let x = x0; x <= x1; x += 15) posts.push(x);
  // ropes (two sagging lines)
  for (let i = 0; i < posts.length - 1; i++) {
    const a = posts[i] + 1.5;
    const b = posts[i + 1] + 1.5;
    for (const [yy, sag] of [[base - 9, 2], [base - 5, 1.5]] as const) {
      for (let x = a; x < b; x += H) {
        const t = (x - a) / (b - a);
        const y = Math.round((yy + Math.sin(t * Math.PI) * sag) / H) * H;
        rect(ctx, x, y, H, H, WOOD.rope);
        rect(ctx, x, y + H, H, H, WOOD.ropeDk);
      }
    }
  }
  for (const x of posts) {
    rect(ctx, x - H, base - 12.5, 4, 13, WOOD.deep);
    rect(ctx, x, base - 12, 3, 12, WOOD.mid);
    rect(ctx, x, base - 12, 1, 12, WOOD.hi);
    rect(ctx, x + 2, base - 12, 1, 12, WOOD.dark);
    rect(ctx, x, base - 12, 3, H, WOOD.hi);
    rect(ctx, x - H, base, 4, 1, '#0f1024');
  }
}

/** Dark foreground foliage that frames the bottom corners (rim-lit by the moon). */
function bush(ctx: Ctx, cx: number, base: number, puffs: [number, number, number][]) {
  for (const [dx, dy, r] of puffs) disc(ctx, cx + dx, base + dy, r + H, '#070b18');
  for (const [dx, dy, r] of puffs) disc(ctx, cx + dx, base + dy, r, '#0e1630');
  for (const [dx, dy, r] of puffs) {
    for (let a = Math.PI * 1.1; a < Math.PI * 1.6; a += 0.12) {
      rect(ctx, Math.round((cx + dx + Math.cos(a) * (r - 1)) / H) * H, Math.round((base + dy + Math.sin(a) * (r - 1)) / H) * H, 1, H, '#22406a');
    }
    rect(ctx, cx + dx - r * 0.4, base + dy - r * 0.55, 1, H, '#3a6a94');
  }
}

function flowers(ctx: Ctx, y: number) {
  const rng = seeded(58);
  const cols = ['#ff9ec7', '#ffe58a', '#9ad8ff', '#d7b4ff'];
  for (let i = 0; i < 26; i++) {
    const x = Math.round((rng() * LW) / H) * H;
    if (x > 168 && x < 212) continue; // keep the tower foot clear
    const c = cols[Math.floor(rng() * cols.length)];
    rect(ctx, x, y - 1, H, 1.5, PATH.grassDk);
    rect(ctx, x - H, y - 2, 1.5, 1, c);
    rect(ctx, x, y - 2, H, H, '#ffffff');
  }
}

export const LANTERN = { x: 92, y: 103 };

function lanternPost(ctx: Ctx) {
  const px = 86;
  // pole with a curled arm
  rect(ctx, px - H, 100, 3, 37, '#141022');
  rect(ctx, px, 100, 2, 36, '#3a3150');
  rect(ctx, px, 100, H, 36, '#5c5078');
  rect(ctx, px - 1.5, 134, 5, 3, '#141022');
  rect(ctx, px - 1, 134, 4, 2, '#3a3150');
  rect(ctx, px, 99, 8, 1.5, '#3a3150');
  rect(ctx, px, 99, 8, H, '#5c5078');
  rect(ctx, px + 7, 99, 1, 2.5, '#3a3150');
  // lantern cage
  const { x, y } = LANTERN;
  rect(ctx, x - 3.5, y - 2.5, 7, 1.5, '#141022');
  rect(ctx, x - 2.5, y - 3.5, 5, 1, '#3a3150');
  rect(ctx, x - 3, y - 1, 6, 8, '#141022');
  rect(ctx, x - 2.5, y - 1, 5, 7.5, '#ffd77a');
  rect(ctx, x - 2, y, 1.5, 6, '#fff4cf');
  rect(ctx, x + 1, y - 1, 1.5, 7.5, '#f0a843');
  rect(ctx, x - H, y - 1, H, 7.5, '#141022');
  rect(ctx, x - 3.5, y + 6.5, 7, 1.5, '#141022');
  rect(ctx, x - 1, y + 8, 2, 1, '#3a3150');
}

// ── static layer ───────────────────────────────────────────────────────
let staticLayer: HTMLCanvasElement | null = null;

export function lobbyBackground(): HTMLCanvasElement {
  if (staticLayer) return staticLayer;
  const c = makeCanvas(LW * RES, LH * RES);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(RES, 0, 0, RES, 0, 0);
  ctx.imageSmoothingEnabled = false;
  sky(ctx);
  staticStars(ctx);
  moon(ctx);
  cloud(ctx, 40, 66, [[0, 0, 5], [6, -2, 6], [13, 0, 5], [19, 1, 4]]);
  cloud(ctx, 252, 50, [[0, 0, 4], [5, -2, 5], [11, 0, 4]]);
  ridge(ctx, [[-4, 112], [18, 96], [34, 104], [58, 86], [80, 102], [104, 92], [128, 106], [150, 98], [176, 108], [212, 100], [236, 88], [262, 100], [286, 90], [310, 102], [326, 96]], MTN_FAR, 97, 134);
  island(ctx, 136, 58, 26, 14, 3, [-6, 5]);
  island(ctx, 268, 78, 34, 18, 9, [-9, 2, 10]);
  island(ctx, 46, 84, 30, 16, 5, [-7, 6]);
  ridge(ctx, [[-4, 122], [24, 110], [44, 118], [70, 106], [96, 120], [124, 114], [148, 122], [230, 120], [254, 108], [282, 118], [304, 110], [326, 120]], MTN_MID, 112, 136);
  forest(ctx, 126, 34, 11, TREE.far, TREE.farLit, 8, 6);
  tower(ctx);
  forest(ctx, 132, 26, 23, TREE.mid, TREE.midLit, 8, 8);
  path(ctx);
  flowers(ctx, 134);
  fence(ctx, 156, 318, 134);
  lanternPost(ctx);
  // the near ground falls into shadow, and leaves frame the corners
  for (let i = 0; i < 16; i++) {
    ctx.globalAlpha = 0.04 + i * 0.04;
    rect(ctx, 0, 146 + i * 2.25, LW, 2.25, '#05060f');
  }
  ctx.globalAlpha = 1;
  bush(ctx, 6, 166, [[-6, 0, 12], [8, 5, 10], [20, 11, 8]]);
  bush(ctx, 316, 162, [[0, 0, 13], [-14, 7, 9], [-24, 13, 7]]);
  staticLayer = c;
  return c;
}

// ── living layer ───────────────────────────────────────────────────────
const TWINKLE = (() => {
  const rng = seeded(911);
  return Array.from({ length: 22 }, () => ({ x: Math.floor(rng() * LW), y: Math.floor(rng() * 90), p: rng() * 6.28, s: 0.6 + rng() * 1.6 }));
})();
const FLIES = (() => {
  const rng = seeded(313);
  return Array.from({ length: 14 }, () => ({ x: 20 + rng() * 280, y: 112 + rng() * 30, p: rng() * 6.28, sp: 0.3 + rng() * 0.6, c: rng() < 0.6 ? '#fff2a8' : '#a8ffe0' }));
})();

function sparkle(ctx: Ctx, x: number, y: number, a: number, big: boolean, c = '#ffffff') {
  ctx.globalAlpha = a;
  rect(ctx, x, y, 1, 1, c);
  if (big) {
    ctx.globalAlpha = a * 0.6;
    rect(ctx, x - 1, y + 0.25, 1, H, c);
    rect(ctx, x + 1, y + 0.25, 1, H, c);
    rect(ctx, x + 0.25, y - 1, H, 1, c);
    rect(ctx, x + 0.25, y + 1, H, 1, c);
  }
  ctx.globalAlpha = 1;
}

function glow(ctx: Ctx, x: number, y: number, r: number, color: string, a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = a;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

export interface LobbyActors {
  hero: HTMLCanvasElement;
  slime: HTMLCanvasElement;
  aura?: string | null;
}

/** Draws one frame of the lobby (call with the context already scaled by RES). */
export function drawLobby(ctx: Ctx, t: number, actors: LobbyActors) {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(lobbyBackground(), 0, 0, LW, LH);

  // twinkling stars and a rare shooting star
  for (const s of TWINKLE) {
    const a = 0.5 + 0.5 * Math.sin(t * s.s + s.p);
    sparkle(ctx, s.x, s.y, a, a > 0.85);
  }
  const shoot = (t % 11) / 11;
  if (shoot < 0.08) {
    const k = shoot / 0.08;
    const sx = 230 - k * 70;
    const sy = 10 + k * 26;
    for (let i = 0; i < 10; i++) {
      ctx.globalAlpha = (1 - i / 10) * (1 - k);
      rect(ctx, sx + i * 1.4, sy - i * 0.52, 1, H, '#ffffff');
    }
    ctx.globalAlpha = 1;
  }

  // crystal glow + orbiting shards
  const pulse = 0.5 + 0.5 * Math.sin(t * 1.8);
  glow(ctx, TOWER_X, CRYSTAL_Y, 34, 'rgba(190,130,255,0.9)', 0.18 + pulse * 0.12);
  glow(ctx, TOWER_X, CRYSTAL_Y, 12, 'rgba(255,230,255,1)', 0.15 + pulse * 0.15);
  // a faint beam into the sky
  for (let y = 0; y < CRYSTAL_Y - 12; y += H) {
    ctx.globalAlpha = (0.05 + pulse * 0.08) * (y / (CRYSTAL_Y - 12));
    rect(ctx, TOWER_X - 1.5, y, 3, H, '#c99cff');
    rect(ctx, TOWER_X - H, y, 1, H, '#f6e8ff');
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 4; i++) {
    const a = t * 0.9 + (i * Math.PI) / 2;
    const x = TOWER_X + Math.cos(a) * 16;
    const y = CRYSTAL_Y + Math.sin(a) * 4 - 2;
    const front = Math.sin(a) > 0;
    ctx.globalAlpha = front ? 1 : 0.55;
    rect(ctx, x - H, y - 1.5, 1, 3, CRYSTAL.lit);
    rect(ctx, x - 1, y - H, 2, 1, CRYSTAL.mid);
    rect(ctx, x - H, y - 1.5, H, 1.5, CRYSTAL.white);
    ctx.globalAlpha = 1;
  }
  // tower windows breathe
  ctx.globalAlpha = 0.25 + 0.2 * Math.sin(t * 2.4);
  glow(ctx, TOWER_X, 122, 12, 'rgba(200,150,255,1)', 0.35);
  ctx.globalAlpha = 1;

  // waterfall off the left island
  for (let y = 96; y < 128; y += H) {
    const k = (y - 96) / 32;
    ctx.globalAlpha = 0.75 * (1 - k);
    rect(ctx, 57, y, 2, H, '#7fb8ff');
    const stripe = (y * 2 - t * 40) % 6;
    if (stripe < 1.2) rect(ctx, 57.5, y, 1, H, '#e8f4ff');
  }
  ctx.globalAlpha = 1;

  // clouds drifting slowly across the far sky
  const drift = (t * 1.5) % (LW + 60);
  ctx.globalAlpha = 0.55;
  rect(ctx, Math.round((drift - 40) / H) * H, 74, 30, 1.5, CLOUD.mid);
  rect(ctx, Math.round((drift - 34) / H) * H, 73, 16, 1, CLOUD.rim);
  rect(ctx, Math.round(((drift + 170) % (LW + 60) - 40) / H) * H, 60, 22, 1, CLOUD.mid);
  ctx.globalAlpha = 1;

  // lantern light (flickers)
  const flick = 0.85 + 0.1 * Math.sin(t * 9) + 0.05 * Math.sin(t * 23);
  glow(ctx, LANTERN.x, LANTERN.y + 3, 30, 'rgba(255,190,90,1)', 0.22 * flick);
  glow(ctx, LANTERN.x, LANTERN.y + 3, 9, 'rgba(255,240,190,1)', 0.35 * flick);
  ctx.save();
  ctx.translate(LANTERN.x - 2, 138);
  ctx.scale(1, 0.22);
  glow(ctx, 0, 0, 26, 'rgba(255,200,110,1)', 0.3 * flick);
  ctx.restore();

  // hero
  const { hero, slime } = actors;
  const hx = 122;
  const bob = Math.round(Math.sin(t * 2.6) * 2) * H;
  ctx.fillStyle = 'rgba(8,8,24,.45)';
  ctx.fillRect(hx - 10, LOBBY_GROUND - 1, 20, 2.5);
  if (actors.aura) {
    for (let i = 0; i < 10; i++) {
      const a = t * 1.6 + (i / 10) * Math.PI * 2;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 4 + i);
      ctx.fillStyle = actors.aura === 'rainbow' ? `hsl(${(t * 120 + i * 36) % 360} 90% 65%)` : actors.aura;
      ctx.fillRect(Math.round(hx + Math.cos(a) * 14), Math.round(LOBBY_GROUND - 16 + Math.sin(a) * 18), 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  }
  const hs = 2;
  ctx.drawImage(hero, hx - (sw(hero) * hs) / 2, LOBBY_GROUND + 1 - sh(hero) * hs + bob, sw(hero) * hs, sh(hero) * hs);

  // slime companion: squash-and-stretch hop, with a "!" bubble now and then
  const sx = 152;
  const cyc = (t * 1.25) % 2;
  const hop = cyc < 1 ? Math.sin(cyc * Math.PI) * 5 : 0;
  const squash = cyc >= 1 ? 1 + 0.08 * Math.sin((cyc - 1) * Math.PI * 2) : 1;
  const w = sw(slime) * 1.25 * squash;
  const h = sh(slime) * 1.25 / squash;
  ctx.fillStyle = 'rgba(8,8,24,.45)';
  ctx.fillRect(sx - 7 + hop * 0.4, LOBBY_GROUND - 0.5, 14 - hop * 0.8, 2);
  ctx.drawImage(slime, Math.round((sx - w / 2) / H) * H, Math.round((LOBBY_GROUND + 1 - h - hop) / H) * H, Math.round(w / H) * H, Math.round(h / H) * H);
  const bub = t % 5;
  if (bub > 1 && bub < 3.4) {
    const pop = Math.min(1, (bub - 1) * 6);
    const by = LOBBY_GROUND - 30 - hop + (1 - pop) * 3;
    ctx.globalAlpha = pop;
    rect(ctx, sx - 4, by - 1, 8, 10, '#1a1224');
    rect(ctx, sx - 3, by - 2, 6, 12, '#1a1224');
    rect(ctx, sx - 3, by - 1, 6, 10, '#fff8e6');
    rect(ctx, sx - 3, by - 1, 6, 1, '#ffffff');
    rect(ctx, sx - 2, by + 8, 4, 1, '#e0cfa8');
    rect(ctx, sx - 1, by + 10, 2, 1.5, '#1a1224');
    rect(ctx, sx - H, by + 10, 1, 1, '#fff8e6');
    rect(ctx, sx - 1, by + 0.5, 2, 5, '#ff8a2a');
    rect(ctx, sx - 1, by + 0.5, 1, 5, '#ffc04a');
    rect(ctx, sx - 1, by + 6.5, 2, 1.5, '#ff8a2a');
    ctx.globalAlpha = 1;
  }

  // fireflies
  for (const f of FLIES) {
    const x = f.x + Math.sin(t * f.sp + f.p) * 8;
    const y = f.y + Math.cos(t * f.sp * 1.3 + f.p) * 4;
    const a = Math.max(0, Math.sin(t * 2 * f.sp + f.p * 3));
    if (a < 0.05) continue;
    glow(ctx, x, y, 3, f.c, a * 0.5);
    ctx.globalAlpha = a;
    rect(ctx, Math.round(x / H) * H, Math.round(y / H) * H, 1, 1, f.c);
    ctx.globalAlpha = 1;
  }
}
