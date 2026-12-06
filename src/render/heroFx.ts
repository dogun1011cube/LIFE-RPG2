import { activeClip, playClip } from '../audio/customVoice';
import { lineLength, sayLine } from '../audio/voice';
import { ATK_INFO, fullName, getCharacter } from '../data/characters';
import type { AtkType } from '../data/characters';
import { stageInfo } from '../data/evolution';
import type { BattleEvent } from '../game/battle';
import { VH, VW } from './backgrounds';
import { silhouette, spriteCanvas } from './draw';
import type { BattleScene, Fx, SkillCtx } from './BattleScene';
import type { HeroSpriteId } from './sprites';
import { drawStones, STONE_COLS } from './traitFx';

// ─────────────────────────────────────────────────────────────
// Evolution looks, the chaos witch's transformations and the
// (much flashier) skill effects of evolved ultimates, the witch
// and her five forms. Kept apart from BattleScene to stay readable.
// ─────────────────────────────────────────────────────────────

type HitEv = Extract<BattleEvent, { k: 'pAttack' }>;

export interface HeroLook {
  id: string;
  stage: number;
  tier: 'base' | 'witch' | 'form';
  color: string;
  color2: string;
}

const FORM_COLOR2: Record<string, string> = { witch: '#ffd1e3', void: '#e0aaff', armor: '#ffd43b', doom: '#ffd43b', titan: '#ffe066', time: '#c3fae8' };

export function lookOf(charId: string, stage: number): HeroLook {
  const ch = getCharacter(charId);
  const tier = ch.tier ?? 'base';
  if (tier === 'base') {
    const st = stageInfo(stage);
    return { id: ch.id, stage: st.stage, tier, color: st.color, color2: st.color2 };
  }
  return { id: ch.id, stage: 4, tier, color: ch.color, color2: FORM_COLOR2[ch.id] ?? '#ffffff' };
}

/** Main / second colour of every new skill effect. */
export const EPIC_COLORS: Record<string, [string, string]> = {
  sw_evo: ['#ffe8a3', '#a5d8ff'],
  mg_evo: ['#9775fa', '#66f0ff'],
  pf_evo: ['#ff6b35', '#fff3bf'],
  px_evo: ['#b2f542', '#9c36b5'],
  cl_evo: ['#ffd43b', '#ffffff'],
  cw_orb: ['#ff3d7f', '#ffd1e3'],
  cw_warp: ['#ff3d7f', '#ff9ec4'],
  cw_mind: ['#ff3d7f', '#ffd1e3'],
  cw_genesis: ['#ff3d7f', '#ffe066'],
  vd_tendril: ['#9d4edd', '#e0aaff'],
  vd_erase: ['#9d4edd', '#e0aaff'],
  vd_devour: ['#9d4edd', '#e0aaff'],
  vd_collapse: ['#9d4edd', '#e0aaff'],
  ar_repulsor: ['#4dd8ff', '#ffffff'],
  ar_missile: ['#ff922b', '#ffe066'],
  ar_nano: ['#ffd43b', '#4dd8ff'],
  ar_cannon: ['#4dd8ff', '#ffffff'],
  dm_bolt: ['#b197fc', '#ffffff'],
  dm_dread: ['#b197fc', '#ffd43b'],
  dm_ward: ['#ffd43b', '#b197fc'],
  dm_edict: ['#b197fc', '#ffd43b'],
  tt_fist: ['#ffa94d', '#ffe066'],
  tt_gauntlet: ['#ffa94d', '#ffffff'],
  tt_roar: ['#ffa94d', '#ffe066'],
  tt_balance: ['#ffa94d', '#ffe066'],
  tm_bullet: ['#38d9a9', '#c3fae8'],
  tm_stop: ['#38d9a9', '#c3fae8'],
  tm_rewind: ['#38d9a9', '#c3fae8'],
  tm_conquest: ['#38d9a9', '#c3fae8'],
  vd_terror: ['#9d4edd', '#e0aaff'],
  dm_bots: ['#69db7c', '#ffd43b'],
  dm_drain: ['#b197fc', '#ffd43b'],
};

/** Ultimates that get the long, layered cut-in. */
export const EPIC_ULT = new Set(['sw_evo', 'mg_evo', 'pf_evo', 'px_evo', 'cl_evo', 'cw_genesis', 'vd_collapse', 'ar_cannon', 'dm_edict', 'tt_balance', 'tm_conquest']);
export const isEpicFx = (fx: string) => fx in EPIC_COLORS;
/** Witch / form skills (their cast always shows a chaos sigil). */
/** Chaos-witch family skills (the witch and her five forms) play as ~5 s letterboxed scenes. */
export const isChaos = (fx: string) => /^(cw|vd|ar|dm|tt|tm)_/.test(fx);

const ELEM: AtkType[] = ['phys', 'magic', 'fire', 'poison', 'holy'];
const ELEM_COL = ELEM.map((t) => (t === 'phys' ? '#ffffff' : ATK_INFO[t].color));
const WITCH_RED = ['#ff3d7f', '#ff9ec4', '#c2255c', '#ffffff'];
const VOID_COL = ['#9d4edd', '#e0aaff', '#7b2cbf', '#ffffff'];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function groundY(s: BattleScene) {
  return (s.monster?.y ?? 0) - 1 || s.hero.y;
}

// ══════════════════════════════════════════════════════════════
// Hero looks (evolution stage / witch / forms)
// ══════════════════════════════════════════════════════════════

/** Light rays turning slowly behind a point. */
function rays(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, still: boolean, c1: string, c2: string, n: number, len: number, alpha: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  const rot = still ? 0 : t * 0.5;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const l = len + (still ? 0 : Math.sin(t * 3 + i) * 4);
    ctx.globalAlpha = alpha * (i % 2 ? 0.6 : 1);
    ctx.fillStyle = i % 2 ? c2 : c1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.08) * l, Math.sin(a - 0.08) * l);
    ctx.lineTo(Math.cos(a + 0.08) * l, Math.sin(a + 0.08) * l);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Feathered wings spreading up and back from (ax, ay) — the hero faces right. */
function wings(ctx: CanvasRenderingContext2D, ax: number, ay: number, t: number, still: boolean, c1: string, c2: string, big: boolean) {
  const flap = still ? 0 : Math.sin(t * 3.2) * 0.13;
  const lens = big ? [20, 28, 33, 33, 29, 23, 16] : [17, 23, 27, 26, 22, 16];
  const draw = (ox: number, oy: number, ph: number, alpha: number) => {
    lens.forEach((len, i) => {
      const a = -1.55 - i * 0.24 - flap * (1 + i * 0.15) + ph;
      const tx = ax + ox + Math.cos(a) * len;
      const ty = ay + oy + Math.sin(a) * len;
      const nx = Math.cos(a + Math.PI / 2) * 2.6;
      const ny = Math.sin(a + Math.PI / 2) * 2.6;
      const mx = ax + ox + Math.cos(a) * len * 0.55;
      const my = ay + oy + Math.sin(a) * len * 0.55;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.moveTo(ax + ox, ay + oy);
      ctx.lineTo(mx + nx, my + ny);
      ctx.lineTo(tx, ty);
      ctx.lineTo(mx - nx, my - ny);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = c1;
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    // glowing wing edge
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = c1;
    for (const [i, len] of lens.entries()) {
      const a = -1.55 - i * 0.24 - flap * (1 + i * 0.15) + ph;
      ctx.fillRect(Math.round(ax + ox + Math.cos(a) * len) - 1, Math.round(ay + oy + Math.sin(a) * len) - 1, 3, 3);
    }
    ctx.globalCompositeOperation = 'source-over';
  };
  draw(7, -2, 0.12, 0.45); // far wing
  draw(0, 0, 0, 0.9);
  ctx.globalAlpha = 1;
}

/** Evolution / form decorations drawn behind the hero sprite. */
export function drawHeroBack(s: BattleScene, ctx: CanvasRenderingContext2D, t: number, img: HTMLCanvasElement, x: number, y: number, w: number, hh: number) {
  const L = s.heroLook;
  if (!L || s.hero.down || (L.tier === 'base' && L.stage <= 0)) return;
  const still = s.reduceMotion;
  const cx = x + w / 2;
  const cy = y + hh / 2;
  const feet = y + hh;
  const pulse = still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3);
  const a0 = s.hero.alpha;
  if (L.tier === 'base') {
    s.glow(ctx, cx, cy + 4, 20 + L.stage * 4 + pulse * 3, L.color, (0.14 + L.stage * 0.05) * a0);
    if (L.stage >= 4) rays(ctx, cx, cy - 2, t, still, '#ffd43b', '#fff3bf', 12, 38 + pulse * 4, 0.16 * a0);
    if (L.stage >= 2) s.magicCircle(ctx, cx, feet - 2, 18 + L.stage * 2, t * 0.8, 0.3, L.color, L.color2, (0.3 + 0.1 * pulse) * a0);
    if (L.stage >= 3) wings(ctx, x + w * 0.36, y + hh * 0.42, t, still, L.color, L.color2, L.stage >= 4);
  } else {
    switch (L.id) {
      case 'witch': {
        s.glow(ctx, cx, cy, 34 + pulse * 4, '#ff3d7f', 0.32 * a0);
        s.magicCircle(ctx, cx, feet - 2, 24, t * 1.2, 0.3, '#ff3d7f', '#ff9ec4', 0.55 * a0);
        // chaos ribbons circling the witch (back half)
        ribbons(s, ctx, cx, cy + 4, t, still, false, WITCH_RED);
        break;
      }
      case 'void': {
        s.glow(ctx, cx, cy, 36 + pulse * 5, '#7b2cbf', 0.4 * a0);
        // tendrils waving from her back
        for (let i = 0; i < 4; i++) {
          ctx.strokeStyle = i % 2 ? '#3c096c' : '#240046';
          ctx.lineWidth = 3;
          ctx.beginPath();
          const bx = cx - 6;
          const by = cy - 4 + i * 5;
          ctx.moveTo(bx, by);
          for (let j = 1; j <= 8; j++) {
            const q = j / 8;
            ctx.lineTo(bx - q * (26 + i * 4), by - q * (14 - i * 6) + Math.sin(t * 3 + i * 1.3 + q * 5) * 5 * q);
          }
          ctx.stroke();
          ctx.strokeStyle = '#c77dff';
          ctx.lineWidth = 1;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.6 * a0;
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = a0;
        }
        if (!still && Math.random() < 0.5)
          s.particles.push({ x: cx + rnd(-16, 16), y: feet - rnd(0, 30), vx: rnd(-6, 6), vy: -rnd(10, 26), life: 1, max: 1, color: Math.random() < 0.5 ? '#240046' : '#5a189a', size: 3, grav: 0 });
        break;
      }
      case 'armor': {
        s.glow(ctx, cx, feet - 1, 14 + pulse * 4, '#4dd8ff', 0.55 * a0);
        s.glow(ctx, cx, cy, 30, '#ff6b6b', 0.18 * a0);
        if (!still && Math.random() < 0.7)
          s.particles.push({ x: cx + rnd(-8, 8), y: feet - 2, vx: rnd(-8, 8), vy: rnd(20, 50), life: 0.3, max: 0.3, color: Math.random() < 0.5 ? '#4dd8ff' : '#ffffff', size: 1, grav: 0, glow: true });
        break;
      }
      case 'doom': {
        s.glow(ctx, cx, cy, 32 + pulse * 4, '#7048e8', 0.3 * a0);
        s.magicCircle(ctx, cx, feet - 2, 24, -t * 0.9, 0.3, '#b197fc', '#ffd43b', 0.5 * a0);
        runes(ctx, cx, cy, t, still, false);
        break;
      }
      case 'titan': {
        s.glow(ctx, cx, cy, 34 + pulse * 4, '#ffa94d', 0.3 * a0);
        if (s.trait.stones >= 6) rays(ctx, cx, cy, t, still, '#ffe066', '#ffa94d', 12, 44 + pulse * 4, 0.2 * a0);
        drawStones(s, ctx, cx, cy + 2, false);
        break;
      }
      case 'time': {
        s.glow(ctx, cx, cy, 30 + pulse * 3, '#38d9a9', 0.3 * a0);
        clockFace(ctx, cx, cy - 2, 27, still ? 0 : t * 1.5, '#38d9a9', '#c3fae8', 0.55 * a0);
        break;
      }
    }
  }
  // glowing outline from 진화 on (and always for the witch and her forms)
  if (L.stage >= 2) {
    const sil = silhouette(img, L.color);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (0.35 + 0.3 * pulse) * a0;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.drawImage(sil, x + dx, y + dy, w, hh);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a0;
  }
}

/** Decorations drawn over the hero sprite (crown, front ribbons, motes). */
export function drawHeroFront(s: BattleScene, ctx: CanvasRenderingContext2D, t: number, x: number, y: number, w: number, hh: number) {
  const L = s.heroLook;
  if (!L || s.hero.down || (L.tier === 'base' && L.stage <= 0)) return;
  const still = s.reduceMotion;
  const cx = x + w / 2;
  const cy = y + hh / 2;
  if (L.tier === 'base') {
    if (L.stage >= 4) {
      const crown = spriteCanvas('crown');
      const bob = still ? 0 : Math.round(Math.sin(t * 2.5) * 1.5);
      ctx.drawImage(crown, Math.round(x + w * 0.53 - crown.width), Math.round(y - 12 + bob), crown.width * 2, crown.height * 2);
      if (!still && Math.random() < 0.3)
        s.particles.push({ x: cx + rnd(-22, 22), y: cy + rnd(-26, 20), vx: 0, vy: -rnd(8, 20), life: 0.7, max: 0.7, color: Math.random() < 0.5 ? '#ffd43b' : '#ffffff', size: 1, grav: 0, glow: true, shape: 'plus' });
    }
    if (L.stage >= 2 && !still && Math.random() < 0.15 + L.stage * 0.06)
      s.particles.push({ x: cx + rnd(-16, 16), y: y + hh - rnd(0, 12), vx: 0, vy: -rnd(16, 34), life: 0.8, max: 0.8, color: Math.random() < 0.6 ? L.color : L.color2, size: 1, grav: 0, glow: true });
    return;
  }
  if (L.id === 'witch') ribbons(s, ctx, cx, cy + 4, t, still, true, WITCH_RED);
  if (L.id === 'doom') runes(ctx, cx, cy, t, still, true);
  if (L.id === 'titan') drawStones(s, ctx, cx, cy + 2, true);
  if (!still && Math.random() < 0.35)
    s.particles.push({ x: cx + rnd(-18, 18), y: y + hh - rnd(0, 16), vx: 0, vy: -rnd(18, 36), life: 0.8, max: 0.8, color: Math.random() < 0.6 ? L.color : L.color2, size: 1, grav: 0, glow: true });
}

function ribbons(s: BattleScene, ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, still: boolean, front: boolean, cols: string[]) {
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 9; i++) {
      const a = (still ? 0 : t * 2.4) + (r * Math.PI * 2) / 3 - i * 0.16;
      if (Math.sin(a) > 0 !== front) continue;
      const ox = cx + Math.cos(a) * 24;
      const oy = cy + Math.sin(a) * 9 - r * 6 + 4;
      ctx.globalAlpha = (1 - i / 9) * (front ? 0.95 : 0.5) * s.hero.alpha;
      ctx.fillStyle = cols[(r + (i ? 0 : 3)) % cols.length];
      const sz = i ? 2 : 3;
      ctx.fillRect(Math.round(ox) - 1, Math.round(oy) - 1, sz, sz);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function runes(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, still: boolean, front: boolean) {
  for (let i = 0; i < 8; i++) {
    const a = (still ? 0 : -t * 1.4) + (i * Math.PI) / 4;
    if (Math.sin(a) > 0 !== front) continue;
    const ox = Math.round(cx + Math.cos(a) * 26);
    const oy = Math.round(cy + Math.sin(a) * 8);
    ctx.globalAlpha = front ? 1 : 0.5;
    ctx.fillStyle = i % 2 ? '#ffd43b' : '#b197fc';
    ctx.fillRect(ox - 1, oy - 2, 3, 1);
    ctx.fillRect(ox, oy - 2, 1, 4);
    ctx.fillRect(ox - 1, oy + 1, 3, 1);
  }
  ctx.globalAlpha = 1;
}

function clockFace(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, turn: number, c1: string, c2: string, alpha: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = c1;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = c2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const len = i % 3 ? 2 : 4;
    for (let j = 0; j < len; j++) ctx.fillRect(Math.round(cx + Math.cos(a) * (r * 0.92 - j)), Math.round(cy + Math.sin(a) * (r * 0.92 - j)), 1, 1);
  }
  // hands
  ctx.strokeStyle = c2;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(turn / 12 - Math.PI / 2) * r * 0.45, cy + Math.sin(turn / 12 - Math.PI / 2) * r * 0.45);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(turn - Math.PI / 2) * r * 0.72, cy + Math.sin(turn - Math.PI / 2) * r * 0.72);
  ctx.stroke();
  ctx.restore();
}

// ══════════════════════════════════════════════════════════════
// New FX primitives (drawn by BattleScene.drawFx)
// ══════════════════════════════════════════════════════════════

/** Draws the fx kinds added here; returns false for kinds it doesn't know. */
export function drawEpicFx(s: BattleScene, ctx: CanvasRenderingContext2D, f: Fx, k: number, now: number): boolean {
  switch (f.kind) {
    case 'tint': {
      // full-screen colour wash
      const env = Math.sin(Math.min(1, k) * Math.PI);
      ctx.globalAlpha = (f.w ?? 0.3) * (k < 0.15 ? k / 0.15 : env > 0 ? Math.min(1, env * 1.6) : 0);
      ctx.fillStyle = f.color!;
      ctx.fillRect(-10, -10, VW + 20, VH + 20);
      ctx.globalAlpha = 1;
      return true;
    }
    case 'hbeam': {
      // a horizontal energy beam (repulsor / proton cannon)
      const grow = Math.min(1, k * 6);
      const fade = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const x1 = f.x + (f.x2! - f.x) * grow;
      const wob = 1 + Math.sin(now / 25) * 0.12;
      const w = (f.w ?? 8) * fade * wob;
      ctx.globalCompositeOperation = 'lighter';
      for (const [mul, col, al] of [[1.8, f.color!, 0.25], [1, f.color!, 0.6], [0.45, f.color2 || '#ffffff', 1]] as [number, string, number][]) {
        ctx.globalAlpha = al * fade;
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(f.x), Math.round(f.y - (w * mul) / 2), Math.round(x1 - f.x), Math.max(1, Math.round(w * mul)));
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      s.glow(ctx, f.x, f.y, w * 2.2, f.color!, 0.8 * fade);
      s.glow(ctx, x1, f.y, w * 2.6, f.color!, 0.7 * fade);
      if (Math.random() < 0.9)
        s.particles.push({ x: f.x + Math.random() * (x1 - f.x), y: f.y + rnd(-w / 2, w / 2), vx: rnd(40, 120), vy: rnd(-30, 30), life: 0.3, max: 0.3, color: Math.random() < 0.5 ? f.color! : '#ffffff', size: 1, grav: 0, glow: true, shape: 'spark', drag: 2 });
      return true;
    }
    case 'tendril': {
      // a dark wavy tentacle growing from (x,y) to (x2,y2)
      const grow = ease(Math.min(1, k * 2.4));
      const fade = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
      const n = 14;
      const dx = f.x2! - f.x;
      const dy = f.y2! - f.y;
      const len = Math.hypot(dx, dy) || 1;
      const px = -dy / len;
      const py = dx / len;
      const pts: [number, number][] = [];
      for (let i = 0; i <= n * grow; i++) {
        const q = i / n;
        const wv = Math.sin(q * 7 + now / 90 + (f.seed ?? 0)) * 7 * Math.sin(q * Math.PI);
        pts.push([f.x + dx * q + px * wv, f.y + dy * q + py * wv]);
      }
      if (pts.length < 2) return true;
      ctx.globalAlpha = fade;
      ctx.lineCap = 'round';
      for (const [wid, col, add] of [[7, f.color2 || '#10002b', false], [4, '#240046', false], [2, f.color!, true]] as [number, string, boolean][]) {
        ctx.globalCompositeOperation = add ? 'lighter' : 'source-over';
        ctx.strokeStyle = col;
        ctx.lineWidth = wid;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const [tx, ty] = pts[pts.length - 1];
      s.glow(ctx, tx, ty, 10, f.color!, 0.7 * fade);
      return true;
    }
    case 'hole': {
      // a black hole: dark core, spinning accretion ring, everything pulled in
      const grow = ease(Math.min(1, k * 3));
      const fade = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
      const r = f.r! * grow * fade;
      s.glow(ctx, f.x, f.y, r * 2.4, f.color!, 0.55 * fade);
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate(now / (260 + i * 90) + i);
        ctx.scale(1, 0.32);
        ctx.globalAlpha = 0.75 * fade;
        ctx.strokeStyle = i === 1 ? f.color2 || '#ffffff' : f.color!;
        ctx.lineWidth = 3 - i;
        ctx.beginPath();
        ctx.arc(0, 0, r * (1.35 + i * 0.28), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#05000c';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = f.color2 || '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
      if (k < 0.85 && !s.reduceMotion)
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = f.r! * rnd(2.2, 4);
          s.particles.push({ x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d * 0.7, vx: -Math.cos(a) * d * 2.2, vy: -Math.sin(a) * d * 0.7 * 2.2, life: 0.45, max: 0.45, color: Math.random() < 0.5 ? f.color! : f.color2 || '#ffffff', size: 1, grav: 0, glow: true, shape: 'spark' });
        }
      return true;
    }
    case 'missile': {
      // a micro missile on a curved path with a smoke trail
      const p = ease(k);
      const cx = f.x + (f.x2! - f.x) * 0.4;
      const cy = Math.min(f.y, f.y2!) - (f.r ?? 60);
      const bx = (q: number) => (1 - q) * (1 - q) * f.x + 2 * (1 - q) * q * cx + q * q * f.x2!;
      const by = (q: number) => (1 - q) * (1 - q) * f.y + 2 * (1 - q) * q * cy + q * q * f.y2!;
      const x = bx(p);
      const y = by(p);
      const x0 = bx(Math.max(0, p - 0.04));
      const y0 = by(Math.max(0, p - 0.04));
      s.glow(ctx, x, y, 7, f.color!, 0.9);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x, y);
      ctx.stroke();
      if (!s.reduceMotion) {
        s.particles.push({ x: x0, y: y0, vx: rnd(-6, 6), vy: rnd(-10, 0), life: 0.5, max: 0.5, color: Math.random() < 0.5 ? '#868e96' : '#ced4da', size: 2, grav: -10 });
        s.particles.push({ x: x0, y: y0, vx: rnd(-10, 10), vy: rnd(-10, 10), life: 0.18, max: 0.18, color: f.color!, size: 1, grav: 0, glow: true });
      }
      return true;
    }
    case 'hex': {
      // a honeycomb energy shield around a point
      const grow = ease(Math.min(1, k * 3));
      const fade = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const r = f.r! * grow;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.18 * fade;
      ctx.fillStyle = f.color!;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = f.color!;
      ctx.lineWidth = 1;
      const cell = 7;
      for (let gy = -r * 1.15; gy <= r * 1.15; gy += cell * 0.87) {
        for (let gx = -r; gx <= r; gx += cell * 1.5) {
          const ox = gx + (Math.round(gy / (cell * 0.87)) % 2 ? cell * 0.75 : 0);
          if ((ox * ox) / (r * r) + (gy * gy) / (r * r * 1.3) > 1) continue;
          ctx.globalAlpha = fade * (0.25 + 0.5 * Math.max(0, Math.sin(now / 120 + ox * 0.2 + gy * 0.15)));
          ctx.beginPath();
          for (let i = 0; i <= 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const hx = ox + Math.cos(a) * cell * 0.5;
            const hy = gy + Math.sin(a) * cell * 0.5;
            if (i) ctx.lineTo(hx, hy);
            else ctx.moveTo(hx, hy);
          }
          ctx.stroke();
        }
      }
      ctx.globalAlpha = fade;
      ctx.strokeStyle = f.color2 || '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 1.15, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
      return true;
    }
    case 'clock': {
      // a big clock face; f.a = hand speed (negative runs backwards)
      const grow = ease(Math.min(1, k * 4));
      const fade = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
      const turn = (f.a ?? 1) * (k < 0.7 ? k * 40 : 28 + (k - 0.7) * 2);
      s.glow(ctx, f.x, f.y, f.r! * 1.3 * grow, f.color!, 0.35 * fade);
      clockFace(ctx, f.x, f.y, f.r! * grow, turn, f.color!, f.color2 || '#ffffff', 0.95 * fade);
      return true;
    }
    case 'freeze': {
      // time stopped: a cold wash with scanlines and a ripple
      const fade = k < 0.1 ? k / 0.1 : k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
      ctx.globalAlpha = 0.34 * fade;
      ctx.fillStyle = f.color || '#8ce0ff';
      ctx.fillRect(-10, -10, VW + 20, VH + 20);
      ctx.globalAlpha = 0.16 * fade;
      ctx.fillStyle = '#ffffff';
      for (let y = Math.floor((now / 30) % 4); y < VH; y += 4) ctx.fillRect(0, y, VW, 1);
      ctx.globalAlpha = 1;
      return true;
    }
    case 'rift': {
      // a vertical tear in reality
      const open = k < 0.25 ? ease(k / 0.25) : k > 0.7 ? 1 - ease((k - 0.7) / 0.3) : 1;
      const h = f.r!;
      const wmax = (f.w ?? 10) * open;
      let seed = f.seed ?? 3;
      const rr = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      const pts: [number, number][] = [];
      for (let i = 0; i <= 12; i++) pts.push([f.x + (rr() - 0.5) * 6, f.y - h / 2 + (h * i) / 12]);
      s.glow(ctx, f.x, f.y, h * 0.7 * open, f.color!, 0.5 * open);
      ctx.globalAlpha = open;
      ctx.fillStyle = '#0b0010';
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const ww = wmax * Math.sin((i / 12) * Math.PI);
        if (i) ctx.lineTo(x - ww, y);
        else ctx.moveTo(x, y);
      });
      for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0] + wmax * Math.sin((i / 12) * Math.PI), pts[i][1]);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = f.color!;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (Math.random() < 0.8 * open) s.particles.push({ x: f.x + rnd(-wmax, wmax), y: f.y + rnd(-h / 2, h / 2), vx: rnd(-50, 50), vy: rnd(-40, 20), life: 0.4, max: 0.4, color: Math.random() < 0.5 ? f.color! : '#ffffff', size: 1, grav: 0, glow: true, shape: 'spark' });
      return true;
    }
    case 'shatter': {
      // shards of reality flying outward and spinning
      let seed = f.seed ?? 7;
      const rr = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      const n = s.reduceMotion ? 6 : 16;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const a = rr() * Math.PI * 2;
        const v = (f.r ?? 80) * (0.4 + rr() * 0.6);
        const d = ease(k) * v;
        const x = f.x + Math.cos(a) * d;
        const y = f.y + Math.sin(a) * d * 0.8 + k * k * 20;
        const rot = k * 8 * (rr() - 0.5) + a;
        const sz = 3 + rr() * 5;
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.fillStyle = i % 3 ? f.color! : f.color2 || '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(rot) * sz, y + Math.sin(rot) * sz);
        ctx.lineTo(x + Math.cos(rot + 2.3) * sz * 0.6, y + Math.sin(rot + 2.3) * sz * 0.6);
        ctx.lineTo(x + Math.cos(rot + 3.9) * sz * 0.8, y + Math.sin(rot + 3.9) * sz * 0.8);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      return true;
    }
    case 'gems': {
      // the Infinity Stones she holds orbit the gauntlet, then are pulled together (empty sockets stay dark)
      const r = f.r! * (k < 0.6 ? 1 : 1 - ease((k - 0.6) / 0.4));
      const held = f.seed ?? 6;
      for (let i = 0; i < 6; i++) {
        const a = k * 14 + (i * Math.PI * 2) / 6;
        const x = f.x + Math.cos(a) * r;
        const y = f.y + Math.sin(a) * r * 0.55;
        if (i >= held) {
          ctx.fillStyle = '#495057';
          ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
          continue;
        }
        s.glow(ctx, x, y, 12, STONE_COLS[i], 0.9);
        ctx.fillStyle = STONE_COLS[i];
        ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
      }
      if (k > 0.85) s.glow(ctx, f.x, f.y, 40 * (k - 0.85) * 7, '#ffffff', 0.9);
      return true;
    }
    case 'fist': {
      // a giant golden gauntlet punching from the left
      const p = ease(Math.min(1, k * 3));
      const fade = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      const x = f.x - 70 * (1 - p);
      const y = f.y;
      const S = f.r ?? 3;
      ctx.globalAlpha = fade;
      s.glow(ctx, x + 8 * S, y, 16 * S, f.color!, 0.6 * fade);
      const rects: [number, number, number, number, string][] = [
        [-6, -4, 7, 8, '#c48a12'], // wrist
        [0, -6, 9, 12, f.color!], // back of the hand
        [8, -6, 4, 3, f.color!],
        [8, -3, 4, 3, '#ffe066'],
        [8, 0, 4, 3, f.color!],
        [8, 3, 4, 3, '#ffe066'],
        [2, -8, 4, 2, '#ff4d6d'],
        [2, -2, 2, 2, '#4dabf7'],
        [5, -2, 2, 2, '#69db7c'],
        [2, 2, 2, 2, '#b197fc'],
        [5, 2, 2, 2, '#ff922b'],
      ];
      for (const [rx, ry, rw, rh, col] of rects) {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(x + rx * S), Math.round(y + ry * S), rw * S, rh * S);
      }
      ctx.globalAlpha = 1;
      return true;
    }
    case 'phantom': {
      // a huge translucent apparition of a sprite
      const env = k < 0.25 ? ease(k / 0.25) : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const img = spriteCanvas((f.sprite as HeroSpriteId) ?? 'hero_witch');
      const S = f.r ?? 7;
      const w = img.width * S;
      const h = img.height * S;
      const rise = (1 - env) * 10;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (f.w ?? 0.4) * env;
      ctx.drawImage(silhouette(img, f.color!), Math.round(f.x - w / 2), Math.round(f.y - h + rise), w, h);
      ctx.globalAlpha = (f.w ?? 0.4) * env * 0.45;
      ctx.drawImage(img, Math.round(f.x - w / 2), Math.round(f.y - h + rise), w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      return true;
    }
    case 'clone': {
      // a solid copy of a hero sprite (another timeline's self)
      const env = k < 0.2 ? k / 0.2 : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      const img = spriteCanvas((f.sprite as HeroSpriteId) ?? 'hero');
      const w = img.width * 3;
      const h = img.height * 3;
      const x = Math.round(f.x - w / 2);
      const y = Math.round(f.y - h);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = env * 0.7;
      const sil = silhouette(img, f.color!);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.drawImage(sil, x + dx, y + dy, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = env * 0.9;
      ctx.drawImage(img, x, y, w, h);
      ctx.globalAlpha = 1;
      return true;
    }
    case 'minisword': {
      // a sword of light streaking from (x,y) to (x2,y2)
      const p = ease(Math.min(1, k * 1.4));
      const fade = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      const x = f.x + (f.x2! - f.x) * p;
      const y = f.y + (f.y2! - f.y) * p;
      const a = Math.atan2(f.y2! - f.y, f.x2! - f.x);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.globalAlpha = fade;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = f.color!;
      ctx.globalAlpha = fade * 0.35;
      ctx.fillRect(-40, -1, 40, 3);
      ctx.globalAlpha = fade;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = f.color2 || '#ffffff';
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-18, -2);
      ctx.lineTo(-18, 2);
      ctx.lineTo(-2, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = f.color!;
      ctx.fillRect(-20, -5, 2, 10);
      ctx.fillStyle = '#c99700';
      ctx.fillRect(-26, -1, 6, 2);
      ctx.restore();
      ctx.globalAlpha = 1;
      s.glow(ctx, x, y, 8, f.color!, 0.6 * fade);
      return true;
    }
    case 'sun': {
      // a tiny star that swells, flickers, then collapses
      const r = f.r! * (k < 0.75 ? ease(k / 0.75) : 1 - ease((k - 0.75) / 0.25) * 0.9);
      const flick = 1 + Math.sin(now / 30) * 0.06;
      s.glow(ctx, f.x, f.y, r * 3 * flick, f.color!, 0.6);
      s.glow(ctx, f.x, f.y, r * 1.6 * flick, f.color2 || '#ffffff', 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, Math.max(1, r * 0.7), 0, Math.PI * 2);
      ctx.fill();
      if (!s.reduceMotion && Math.random() < 0.8) {
        const a = Math.random() * Math.PI * 2;
        s.particles.push({ x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30, life: 0.35, max: 0.35, color: Math.random() < 0.5 ? f.color! : '#ffe066', size: 1, grav: 0, glow: true });
      }
      return true;
    }
    case 'stars': {
      // stun: little stars circling above a point
      for (let i = 0; i < 3; i++) {
        const a = now / 220 + (i * Math.PI * 2) / 3;
        const x = Math.round(f.x + Math.cos(a) * 12);
        const y = Math.round(f.y + Math.sin(a) * 3);
        ctx.fillStyle = f.color || '#ffe066';
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
      }
      return true;
    }
  }
  return false;
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

// ══════════════════════════════════════════════════════════════
// Casting (before the hits)
// ══════════════════════════════════════════════════════════════

/** The cast of every new skill. BattleScene has set `s.skill` already. */
/** The build-up of a chaos skill (~2 s): power gathers around the hero in the form's own way. */
async function chaosCharge(s: BattleScene, fx: string, c1: string, c2: string) {
  const h = s.heroCenter();
  const feet = s.hero.y - 1;
  const D = 2800;
  s.dimTo(0.6);
  s.hero.castUntil = s.now() + (D + 400) / s.speed;
  s.hero.castColor = c1;
  s.addFx({ kind: 'tint', dur: D, x: 0, y: 0, color: c1, w: 0.1, layer: 'back' });
  s.addFx({ kind: 'circle', dur: D + 300, x: h.x, y: feet, r: 30, squash: 0.32, color: c1, color2: c2, layer: 'back' });
  s.addFx({ kind: 'circle', dur: D + 300, x: h.x, y: h.y, r: 22, squash: 1, color: c2, color2: c1, layer: 'back' });
  s.addFx({ kind: 'rays', dur: D, x: h.x, y: h.y, r: 96, color: c1, seed: Math.random() });
  // each form gathers its power differently
  const form = fx.slice(0, 2);
  if (form === 'tt') s.addFx({ kind: 'gems', dur: D, x: h.x, y: h.y, r: 26, seed: s.trait.stones });
  else if (form === 'tm') s.addFx({ kind: 'clock', dur: D, x: h.x, y: h.y - 4, r: 32, a: 3, color: c1, color2: c2 });
  else if (form === 'ar' || form === 'dm') s.addFx({ kind: 'hex', dur: D, x: h.x, y: h.y, r: 28, color: c1, color2: c2 });
  else s.addFx({ kind: 'glow', dur: D, x: h.x, y: h.y, r: 44, color: c1 });
  const waves = 5;
  for (let i = 0; i < waves; i++) {
    s.converge(h.x, h.y, [c1, c2, '#ffffff'], 24 + i * 8, 58 + i * 8, 460);
    s.fx.push({ kind: 'shock', t0: s.now(), dur: 520, x: h.x, y: h.y, r: 74 - i * 8, r2: 6, w: 2, color: i % 2 ? c2 : c1, color2: '#ffffff' });
    if (form === 'vd' || form === 'cw')
      for (let j = 0; j < (s.reduceMotion ? 3 : 10); j++) {
        const a = Math.random() * Math.PI * 2;
        s.particles.push({ x: h.x + Math.cos(a) * 50, y: h.y + Math.sin(a) * 30, vx: -Math.cos(a) * 70, vy: -Math.sin(a) * 42, life: 0.7, max: 0.7, color: j % 2 ? c1 : c2, size: 2, grav: 0, glow: true, shape: 'spark' });
      }
    s.shake(420, 0.5 + i * 0.45);
    await s.wait(D / waves - 30);
  }
  s.screenFlash(hexA(c2, 0.42), 200);
  for (let i = 0; i < 2; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 80, dur: 560, x: h.x, y: h.y, r: 4, r2: 72 + i * 26, w: 3 - i, color: i ? c2 : c1, color2: '#ffffff' });
  s.burst(h.x, h.y, [c1, c2, '#ffffff'], 32, 150, 0, 2, 0.6, true, 'spark', 2);
  await s.wait(140);
}

/** The afterglow when a chaos skill ends (~1 s): embers drift up, light fades from the target. */
export async function epicOutro(s: BattleScene, sk: SkillCtx) {
  if (!isChaos(sk.fx) || !EPIC_COLORS[sk.fx]) return;
  const [c1, c2] = EPIC_COLORS[sk.fx];
  const c = s.monsterCenter();
  const h = s.heroCenter();
  s.dimTo(0.32);
  s.addFx({ kind: 'glow', dur: 1000, x: c.x, y: c.y, r: 50, color: c1 });
  s.addFx({ kind: 'tint', dur: 900, x: 0, y: 0, color: c1, w: 0.07 });
  s.fx.push({ kind: 'shock', t0: s.now(), dur: 950, x: c.x, y: c.y, r: 10, r2: 90, w: 1, color: c2, color2: '#ffffff' });
  s.fx.push({ kind: 'shock', t0: s.now(), dur: 900, x: h.x, y: s.hero.y - 1, r: 8, r2: 46, w: 1, squash: 0.32, color: c1, color2: '#ffffff' });
  for (let i = 0; i < (s.reduceMotion ? 8 : 34); i++) {
    const fromHero = i % 3 === 0;
    const x = fromHero ? h.x + rnd(-16, 16) : c.x + rnd(-c.w / 2, c.w / 2);
    const y = fromHero ? s.hero.y - rnd(0, 10) : c.y + rnd(-c.h / 3, c.h / 2);
    s.particles.push({ x, y, vx: rnd(-10, 10), vy: -rnd(16, 46), life: rnd(0.7, 1.1), max: 1.1, color: [c1, c2, '#ffffff'][i % 3], size: 1, grav: -6, glow: true, shape: i % 4 ? 'sq' : 'plus' });
  }
  await s.wait(sk.ult ? 1000 : 1050);
  const cp = s.caption;
  // how long this skill's scene runs on its own (at ×1), so the next cast can fit its line
  if (cp) learnSceneLength(sk.fx, (s.now() - cp.t0) * s.speed);
  if (cp?.voice) {
    // the scene lasts as long as the character's line: linger on the aftermath until it has been said
    const v = cp.voice;
    const left = (v.startedAt ?? cp.t0 + cp.lineAt) + v.ms - s.now();
    if (left > 60 && !v.endedAt) linger(s, c, c1, c2, left);
    await Promise.race([v.done, s.wait(Math.max(0, cp.t0 + cp.lineAt + v.ms * 2 + 2500 - s.now()) * s.speed)]);
    // a breath after the last word
    const rest = (v.endedAt ?? s.now()) + LINE_TAIL_MS / s.speed - s.now();
    if (rest > 0) await s.wait(rest * s.speed);
    return;
  }
  // a chaos skill without a line plays for at least ~4.3 s (≈5 s with the monster's answer): linger on the aftermath
  const t0 = cp?.t0;
  if (t0 !== undefined) {
    const left = CHAOS_MIN_MS / s.speed - (s.now() - t0);
    if (left > 60) {
      linger(s, c, c1, c2, left);
      await s.wait(left * s.speed);
    }
  }
}

/** The aftermath glowing on the monster for `ms` (real time) while the scene holds. */
function linger(s: BattleScene, c: { x: number; y: number; w: number; h: number }, c1: string, c2: string, ms: number) {
  s.addFx({ kind: 'glow', dur: ms * s.speed + 300, x: c.x, y: c.y, r: 40, color: c2 });
  for (let i = 0; i < (s.reduceMotion ? 4 : 16); i++)
    s.particles.push({ x: c.x + rnd(-c.w / 2, c.w / 2), y: c.y + rnd(-c.h / 3, c.h / 2), vx: rnd(-6, 6), vy: -rnd(10, 30), life: rnd(0.8, 1.4), max: 1.4, color: [c1, c2, '#ffffff'][i % 3], size: 1, grav: -4, glow: true });
}

/** A chaos skill's scene speeds up at most this much to end with a short line. */
export const MAX_TEMPO = 2;
/** How long each chaos skill's scene runs on its own (cast → afterglow, ms at ×1) — measured, then
 *  kept up to date from the scenes actually played (the hits and the monster's reactions vary). */
const SCENE_MS: Record<string, number> = {
  cw_orb: 4700, cw_warp: 4700, cw_mind: 4850, cw_genesis: 6000,
  vd_tendril: 4700, vd_terror: 5600, vd_devour: 5100, vd_collapse: 3950,
  ar_repulsor: 4650, ar_missile: 7300, ar_nano: 5250, ar_cannon: 3950,
  dm_bolt: 4700, dm_bots: 5400, dm_drain: 5800, dm_edict: 4150,
  tt_fist: 5150, tt_gauntlet: 6550, tt_roar: 5350, tt_balance: 3800,
  tm_bullet: 4800, tm_stop: 5150, tm_rewind: 4650, tm_conquest: 5150,
};
const sceneMs = new Map<string, number>();
function sceneLength(fx: string) {
  return sceneMs.get(fx) ?? SCENE_MS[fx] ?? 4300;
}
function learnSceneLength(fx: string, ms: number) {
  if (!(ms > 0)) return;
  const was = sceneMs.get(fx) ?? SCENE_MS[fx];
  sceneMs.set(fx, was ? was * 0.5 + ms * 0.5 : ms);
}

/** Shortest a chaos skill's scene lasts when it has no line (before the monster answers), in ms at speed ×1. */
export const CHAOS_MIN_MS = 4300;
/** A chaos skill with a line ends this long after the last word (ms at speed ×1). */
export const LINE_TAIL_MS = 450;

export async function epicCast(s: BattleScene, fx: string, name: string, key: string, ult: boolean, line?: string, skillId?: string) {
  const [c1, c2] = EPIC_COLORS[fx];
  const h = s.heroCenter();
  const feet = s.hero.y - 1;
  const chaos = isChaos(fx);
  // chaos skills play as a scene: letterbox with the name and the character's line, said out loud —
  // in the player's own voice if they recorded one (customVoice.ts), else the machine voice — and the
  // scene lasts as long as the line (see epicOutro)
  if (chaos) {
    const lineAt0 = ult ? 1450 : 200;
    const clip = activeClip(skillId);
    const B = s.battleSpeed;
    // the player's clip plays at its own pace; the machine voice speeds up with the battle
    const len = clip ? clip.ms : line ? lineLength(line, fx, B) : 0;
    // a short line: the whole scene plays faster (up to MAX_TEMPO) so it ends with the line, not seconds after
    if (len) {
      const fit = (sceneLength(fx) - lineAt0) / (B * len + LINE_TAIL_MS);
      s.tempo = Math.max(1, Math.min(MAX_TEMPO, fit));
    }
    const lineAt = lineAt0 / s.speed;
    const text = clip ? clip.caption || line : line;
    const voice = clip ? playClip(clip, { delay: lineAt }) : line ? sayLine(line, fx, { speed: B, delay: lineAt }) : undefined;
    s.caption = { t0: s.now(), name, key, line: text, color: c1, color2: c2, ult, lineAt, voice };
  }
  s.hero.castUntil = s.now() + (ult ? 1900 : 800) / s.speed;
  s.hero.castColor = c1;
  if (ult) {
    s.dimTo(0.82);
    s.cutin = { t0: s.now(), dur: 1500 / s.speed, name, key, color: c1, color2: c2, epic: true, label: s.heroLook?.tier === 'base' ? 'EVOLVED ULTIMATE' : 'CHAOS ULTIMATE' };
    s.addFx({ kind: 'tint', dur: 1700, x: 0, y: 0, color: c1, w: 0.16, layer: 'back' });
    s.addFx({ kind: 'circle', dur: 1800, x: h.x, y: feet, r: 36, squash: 0.32, color: c1, color2: c2, layer: 'back' });
    s.addFx({ kind: 'circle', dur: 1800, x: h.x, y: h.y, r: 26, squash: 1, color: c2, color2: c1, layer: 'back' });
    s.addFx({ kind: 'rays', dur: 1700, x: h.x, y: h.y, r: 120, color: c1, seed: 0.3 });
    s.converge(h.x, h.y, [c1, c2, '#ffffff'], 60, 80, 900);
    s.shake(1300, 1.8);
    await s.wait(700);
    s.converge(h.x, h.y, [c1, c2, '#ffffff'], 40, 60, 500);
    await s.wait(650);
    s.screenFlash(hexA(c2, 0.55), 220);
    for (let i = 0; i < 3; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 90, dur: 600, x: h.x, y: h.y, r: 4, r2: 60 + i * 20, w: 4 - i, color: i % 2 ? c2 : c1, color2: '#ffffff' });
    s.burst(h.x, h.y, [c1, c2, '#ffffff'], 40, 160, 0, 2, 0.7, true, 'spark', 2);
    await s.wait(150);
    return;
  }
  if (chaos) await chaosCharge(s, fx, c1, c2);
  s.dimTo(0.42);
  if (!chaos) s.text(name, h.x + 8, h.y - 46, c1, 11, `[${key}]`, 1000);
  if (chaos) {
    s.addFx({ kind: 'circle', dur: 900, x: h.x, y: feet, r: 26, squash: 0.32, color: c1, color2: c2, layer: 'back' });
    s.addFx({ kind: 'glow', dur: 700, x: h.x, y: h.y, r: 40, color: c1 });
  }
  for (let i = 0; i < (s.reduceMotion ? 5 : 20); i++)
    s.particles.push({ x: h.x + rnd(-18, 18), y: feet - rnd(0, 8), vx: rnd(-8, 8), vy: -rnd(40, 100), life: 0.7, max: 0.7, color: i % 2 ? c1 : c2, size: 1, grav: 0, glow: true });
  switch (fx) {
    case 'ar_nano': {
      // a swarm of nano particles builds a hex shield
      s.converge(h.x, h.y, ['#ffd43b', '#4dd8ff', '#ffffff'], 70, 70, 600);
      await s.wait(560);
      s.addFx({ kind: 'hex', dur: 1300, x: h.x, y: h.y, r: 26, color: '#4dd8ff', color2: '#ffd43b' });
      s.screenFlash('rgba(77,216,255,0.35)', 180);
      s.sparks(h.x, h.y, ['#4dd8ff', '#ffd43b', '#ffffff'], 24, 120);
      await s.wait(300);
      return;
    }
    case 'dm_ward': {
      s.addFx({ kind: 'circle', dur: 1400, x: h.x, y: h.y, r: 32, squash: 1, color: '#ffd43b', color2: '#b197fc' });
      s.addFx({ kind: 'hex', dur: 1400, x: h.x, y: h.y, r: 24, color: '#b197fc', color2: '#ffd43b' });
      s.converge(h.x, h.y, ['#ffd43b', '#b197fc'], 40, 60, 500);
      await s.wait(520);
      s.burst(h.x, h.y, ['#ffd43b', '#ffffff', '#b197fc'], 26, 90, 0, 2, 0.7, true, 'plus', 2);
      s.screenFlash('rgba(255,212,59,0.3)', 160);
      await s.wait(260);
      return;
    }
    case 'tt_roar': {
      // the titan roars: shock rings, rocks lifting, the monster flinches
      s.shake(900, 5);
      s.addFx({ kind: 'tint', dur: 900, x: 0, y: 0, color: '#ffa94d', w: 0.18 });
      for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 120, dur: 700, x: h.x, y: h.y, r: 6, r2: 110 + i * 30, w: 5 - i, color: i % 2 ? '#ffe066' : '#ffa94d', color2: '#ffffff' });
      for (let i = 0; i < (s.reduceMotion ? 6 : 22); i++)
        s.particles.push({ x: rnd(20, VW - 20), y: feet + rnd(-2, 6), vx: rnd(-10, 10), vy: -rnd(60, 140), life: 0.9, max: 0.9, color: ['#868e96', '#5c4033', '#ced4da'][i % 3], size: 2 + Math.round(Math.random() * 2), grav: 160 });
      s.text('ROAR!!', h.x + 14, h.y - 30, '#ffe066', 18, undefined, 900);
      if (s.monster) s.monster.shakeUntil = s.now() + 700;
      await s.wait(700);
      return;
    }
    case 'tm_rewind': {
      // the clock runs backwards and her afterimages rewind
      s.addFx({ kind: 'clock', dur: 1300, x: h.x, y: h.y - 4, r: 34, a: -2, color: '#38d9a9', color2: '#c3fae8' });
      s.addFx({ kind: 'freeze', dur: 1100, x: 0, y: 0, color: '#96f2d7' });
      for (let i = 0; i < 5; i++) s.fx.push({ kind: 'ghost', t0: s.now() + i * 90, dur: 420, x: s.hero.x + 30 - i * 7, y: s.hero.y, color: '#38d9a9' });
      for (let i = 0; i < (s.reduceMotion ? 6 : 26); i++) {
        const a = Math.random() * Math.PI * 2;
        const d = rnd(30, 60);
        s.particles.push({ x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, vx: -Math.cos(a) * d * 1.6, vy: -Math.sin(a) * d * 1.6, life: 0.6, max: 0.6, color: Math.random() < 0.5 ? '#38d9a9' : '#ffffff', size: 1, grav: 0, glow: true, shape: 'plus' });
      }
      await s.wait(800);
      return;
    }
  }
  await s.wait(300);
}

/** "#rrggbb" → "rgba(r,g,b,a)" */
export function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ══════════════════════════════════════════════════════════════
// Hits
// ══════════════════════════════════════════════════════════════

/** Plays one hit of a new skill. Returns false for skills it doesn't handle. */
export async function epicHit(s: BattleScene, ev: HitEv, sk: SkillCtx): Promise<boolean> {
  if (!isEpicFx(sk.fx)) return false;
  const c = s.monsterCenter();
  const h = s.heroCenter();
  const [c1, c2] = EPIC_COLORS[sk.fx];
  const first = sk.n === 0;
  const gy = groundY(s);
  const back = { layer: 'back' as const };
  const last = (hits: number) => ev.mHp <= 0 || ev.hitIndex >= hits - 1;
  const hand = { x: h.x + 14, y: h.y + 2 };
  switch (sk.fx) {
    // ── evolved ultimates ─────────────────────────────────────
    case 'sw_evo': {
      // 천검난무: the hero rises, a sky of swords rains down, a giant blade finishes
      if (first) {
        s.ghosts(0, 0, 3, c1);
        await s.tween(220, (q) => (s.hero.offY = -ease(q) * 28));
        s.addFx({ kind: 'circle', dur: 3200, x: c.x, y: c.y - 62, r: 46, squash: 0.35, color: c1, color2: c2 });
        s.addFx({ kind: 'rays', dur: 3000, x: c.x, y: -10, r: 190, color: '#fff3bf', seed: 0.5 });
      }
      const fx0 = c.x + rnd(-90, 90);
      const tx = c.x + rnd(-8, 8);
      const ty = c.y + rnd(-10, 10);
      for (let i = 0; i < 3; i++) s.fx.push({ kind: 'minisword', t0: s.now() + i * 40, dur: 260, x: fx0 + i * 14 - 14, y: -16 - i * 6, x2: tx + i * 4, y2: ty + i * 3, color: i === 1 ? c2 : c1, color2: '#ffffff' });
      await s.wait(220);
      const a = rnd(-3, 0.5);
      s.addFx({ kind: 'arc', dur: 280, x: c.x, y: c.y, r: 26 + sk.n * 2, a, a2: a + 2.8, w: 6, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'glow', dur: 260, x: tx, y: ty, r: 30, color: c1 });
      s.sparks(tx, ty, [c1, c2, '#ffffff'], 16, 160);
      if (last(7)) {
        s.addFx({ kind: 'sword', dur: 520, x: c.x, y: -90, y2: c.y + 8, color: '#ffd43b', color2: '#ffffff' });
        await s.wait(500);
        s.screenFlash('rgba(255,248,220,0.85)', 380);
        s.addFx({ kind: 'cross', dur: 800, x: c.x, y: c.y, r: 100, color: c1 });
        s.addFx({ kind: 'glow', dur: 800, x: c.x, y: c.y, r: 120, color: '#fff3bf' });
        for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 90, dur: 650, x: c.x, y: gy, r: 6, r2: 130 + i * 25, w: 5 - i, squash: 0.35, color: i % 2 ? c2 : c1, color2: '#ffffff', layer: 'back' });
        s.addFx({ kind: 'shatter', dur: 900, x: c.x, y: c.y, r: 110, color: c1, color2: '#ffffff', seed: Math.random() * 1000 });
        await s.impact(ev, sk, { big: true, hold: 480 });
        await s.tween(200, (q) => (s.hero.offY = -28 * (1 - q)));
        s.hero.offY = 0;
      } else await s.impact(ev, sk, { hold: 110 });
      return true;
    }
    case 'mg_evo': {
      // 아카식 레코드: three stacked circles, runes, a storm of bolts, then light
      s.addFx({ kind: 'circle', dur: 2000, x: c.x, y: gy, r: 52, squash: 0.32, color: c1, color2: c2, ...back });
      s.addFx({ kind: 'circle', dur: 2000, x: c.x, y: c.y, r: 38, squash: 1, color: c2, color2: c1 });
      s.addFx({ kind: 'circle', dur: 2000, x: c.x, y: c.y - 60, r: 44, squash: 0.35, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'tint', dur: 2000, x: 0, y: 0, color: '#3b2483', w: 0.3, ...back });
      s.converge(c.x, c.y, [c1, c2, '#ffffff'], 60, 90, 700);
      await s.wait(600);
      for (let i = 0; i < 8; i++) {
        const sx = c.x + rnd(-70, 70);
        s.addFx({ kind: 'bolt', dur: 260, x: sx, y: c.y - 60, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-12, 12), color: i % 2 ? c2 : c1 });
        s.addFx({ kind: 'glow', dur: 260, x: c.x, y: c.y, r: 28, color: c2 });
        if (i % 2) s.shake(100, 2);
        await s.wait(55);
      }
      s.screenFlash('rgba(230,220,255,0.85)', 380);
      s.addFx({ kind: 'glow', dur: 900, x: c.x, y: c.y, r: 140, color: '#d0bfff' });
      s.addFx({ kind: 'rays', dur: 1000, x: c.x, y: c.y, r: 180, color: c2, seed: 1.1 });
      for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 100, dur: 700, x: c.x, y: c.y, r: 6, r2: 120 + i * 24, w: 5 - i, color: i % 2 ? c2 : c1, color2: '#ffffff' });
      s.addFx({ kind: 'shatter', dur: 900, x: c.x, y: c.y, r: 120, color: c1, color2: c2, seed: Math.random() * 1000 });
      s.burst(c.x, c.y, [c1, c2, '#ffffff'], 70, 230, 0, 2, 1, true, 'spark', 2);
      await s.impact(ev, sk, { big: true, hold: 520 });
      return true;
    }
    case 'pf_evo': {
      // 초신성: a star is born over the enemy, collapses — and goes supernova
      s.addFx({ kind: 'sun', dur: 1100, x: c.x, y: c.y - 6, r: 22, color: c1, color2: '#ffe066' });
      s.addFx({ kind: 'circle', dur: 1600, x: c.x, y: gy, r: 50, squash: 0.32, color: '#ff4500', color2: '#ffe066', ...back });
      s.shake(1000, 1.5);
      await s.wait(820);
      s.converge(c.x, c.y, ['#ff922b', '#ffe066', '#ffffff'], 50, 80, 260);
      await s.wait(280);
      s.screenFlash('rgba(255,255,255,0.95)', 260);
      await s.wait(80);
      s.screenFlash('rgba(255,150,60,0.7)', 520);
      s.addFx({ kind: 'tint', dur: 1300, x: 0, y: 0, color: '#ff6b35', w: 0.28, ...back });
      s.addFx({ kind: 'glow', dur: 1100, x: c.x, y: c.y, r: 170, color: '#ff922b' });
      for (let i = 0; i < 5; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 90, dur: 800, x: c.x, y: c.y, r: 8, r2: 150 + i * 30, w: 6 - i, color: ['#ffffff', '#ffe066', '#ff922b', '#ff4500', '#ffe066'][i], color2: '#ffffff' });
      for (const ox of [-40, 0, 40]) s.addFx({ kind: 'flame', dur: 1000, x: c.x + ox, y: gy, w: ox ? 26 : 50, color: '#ff4500', color2: '#ffe066' });
      s.addFx({ kind: 'embers', dur: 1800, x: VW / 2, y: -10 });
      s.burst(c.x, c.y, ['#ff922b', '#ffe066', '#e03131', '#ffffff'], 80, 260, 80, 3, 1.1, true);
      s.shake(600, 7);
      await s.impact(ev, sk, { big: true, hold: 560 });
      return true;
    }
    case 'px_evo': {
      if (first) {
        // 절멸의 역병: a grinning plague skull, toxic tendrils, a sky gone green
        s.addFx({ kind: 'tint', dur: 2200, x: 0, y: 0, color: '#5c940d', w: 0.32, ...back });
        s.addFx({ kind: 'skull', dur: 1500, x: c.x, y: c.y - c.h / 2 - 26, color: c1, color2: c2 });
        s.addFx({ kind: 'cloud', dur: 2000, x: c.x, y: c.y + 6, r: 70, color: c1, color2: c2, seed: Math.random() * 100 });
        for (let i = 0; i < 5; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 70, dur: 900, x: c.x + rnd(-60, 60), y: gy + 2, x2: c.x + rnd(-12, 12), y2: c.y + rnd(-14, 10), color: c1, color2: '#1b3a0a', seed: i * 2 });
        await s.wait(650);
        s.screenFlash('rgba(178,245,66,0.55)', 300);
        for (let i = 0; i < 3; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 110, dur: 650, x: c.x, y: c.y, r: 6, r2: 120 + i * 20, w: 4, color: i % 2 ? c2 : c1, color2: '#ffffff' });
        s.bubbles(c.x, c.y, 40);
        s.burst(c.x, c.y, [c1, c2, '#d8f5a2'], 50, 190, 60, 2, 0.9, true);
        await s.impact(ev, sk, { big: true, hold: 420 });
      } else {
        // the burst: every dose of poison detonates in a purple-green chain
        for (let i = 0; i < 7; i++) {
          const ex = c.x + rnd(-0.55, 0.55) * c.w;
          const ey = c.y + rnd(-0.45, 0.45) * c.h;
          s.addFx({ kind: 'glow', dur: 380, x: ex, y: ey, r: 34, color: i % 2 ? c2 : c1 });
          s.addFx({ kind: 'shock', dur: 400, x: ex, y: ey, r: 3, r2: 40, w: 3, color: c1, color2: c2 });
          s.bubbles(ex, ey, 6);
          s.shake(90, 3);
          await s.wait(70);
        }
        s.screenFlash('rgba(156,54,181,0.5)', 260);
        await s.impact(ev, sk, { big: true, hold: 360 });
      }
      return true;
    }
    case 'cl_evo': {
      // 최후의 심판: the heavens open and five holy blades fall in a fan
      s.addFx({ kind: 'rays', dur: 2200, x: c.x, y: -30, r: 230, color: '#fff3bf', seed: 0.2 });
      s.addFx({ kind: 'tint', dur: 2200, x: 0, y: 0, color: '#fff3bf', w: 0.18, ...back });
      s.addFx({ kind: 'circle', dur: 2200, x: c.x, y: gy, r: 56, squash: 0.32, color: '#ffd43b', color2: '#ffffff', ...back });
      for (let i = 0; i < 5; i++) {
        s.addFx({ kind: 'sword', dur: 420, x: c.x + (i - 2) * 22, y: -90, y2: c.y + 6 - Math.abs(i - 2) * 6, color: '#ffd43b', color2: '#ffffff' });
        s.shake(120, 3);
        await s.wait(140);
      }
      await s.wait(200);
      s.addFx({ kind: 'beam', dur: 900, x: c.x, y: gy, w: 44, color: '#fff3bf', color2: '#ffffff' });
      s.screenFlash('rgba(255,255,240,0.9)', 420);
      s.addFx({ kind: 'cross', dur: 900, x: c.x, y: c.y, r: 110, color: '#ffe066' });
      s.addFx({ kind: 'glow', dur: 900, x: c.x, y: c.y, r: 150, color: '#fff3bf' });
      for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 100, dur: 700, x: c.x, y: gy, r: 6, r2: 150 + i * 22, w: 5 - i, squash: 0.35, color: '#ffe066', color2: '#ffffff', layer: 'back' });
      s.burst(c.x, c.y, ['#ffe066', '#ffffff', '#fff3bf'], 70, 230, 30, 2, 1.1, true, 'plus', 2);
      await s.impact(ev, sk, { big: true, hold: 540 });
      return true;
    }

    // ── chaos witch ───────────────────────────────────────────
    case 'cw_orb': {
      s.addFx({ kind: 'glow', dur: 300, x: hand.x, y: hand.y, r: 20, color: c1 });
      s.addFx({ kind: 'proj', dur: 300, x: hand.x, y: hand.y, x2: c.x, y2: c.y, r: 6, color: c1, color2: c2, seed: 1 });
      await s.wait(290);
      s.addFx({ kind: 'circle', dur: 600, x: c.x, y: c.y, r: 26, squash: 1, color: c1, color2: c2 });
      s.addFx({ kind: 'glow', dur: 420, x: c.x, y: c.y, r: 46, color: c1 });
      s.addFx({ kind: 'shock', dur: 460, x: c.x, y: c.y, r: 4, r2: 56, w: 4, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'shatter', dur: 600, x: c.x, y: c.y, r: 60, color: c1, color2: c2, seed: Math.random() * 1000 });
      s.burst(c.x, c.y, WITCH_RED, 26, 140, 0, 2, 0.6, true, 'spark', 2);
      await s.impact(ev, sk);
      return true;
    }
    case 'cw_warp': {
      // reality is torn open on the enemy
      s.addFx({ kind: 'tint', dur: 900, x: 0, y: 0, color: '#c2255c', w: 0.25, ...back });
      s.addFx({ kind: 'rift', dur: 900, x: c.x, y: c.y, r: c.h + 40, w: 12, color: c1, seed: Math.random() * 1000 });
      s.glitchUntil = s.now() + 220 / s.speed;
      await s.wait(320);
      s.addFx({ kind: 'shatter', dur: 800, x: c.x, y: c.y, r: 100, color: c1, color2: '#ffffff', seed: Math.random() * 1000 });
      s.addFx({ kind: 'shock', dur: 520, x: c.x, y: c.y, r: 6, r2: 80, w: 4, color: c1, color2: c2 });
      s.screenFlash('rgba(255,61,127,0.4)', 180);
      await s.impact(ev, sk, { big: true });
      return true;
    }
    case 'cw_mind': {
      // crimson threads seize the enemy's mind
      for (let i = 0; i < 3; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 60, dur: 900, x: hand.x, y: hand.y, x2: c.x + rnd(-6, 6), y2: c.y - c.h / 3 + rnd(-6, 6), color: c1, color2: '#5c0f24', seed: i * 3 });
      await s.wait(380);
      s.addFx({ kind: 'circle', dur: 1000, x: c.x, y: c.y - c.h / 2 - 10, r: 18, squash: 1, color: c1, color2: c2 });
      s.addFx({ kind: 'glow', dur: 600, x: c.x, y: c.y - c.h / 3, r: 40, color: c1 });
      if (s.monster) {
        s.monster.flashUntil = s.now() + 400;
        s.monster.shakeUntil = s.now() + 400;
      }
      s.burst(c.x, c.y - c.h / 3, WITCH_RED, 18, 70, 0, 2, 0.6, true, 'ring');
      await s.impact(ev, sk, { hold: 320 });
      return true;
    }
    case 'cw_genesis': {
      // 혼돈 개벽: the witch rises, her giant shadow looms, reality is rewritten hit after hit
      if (first) {
        await s.tween(260, (q) => (s.hero.offY = -ease(q) * 22));
        s.addFx({ kind: 'phantom', dur: 3600, x: s.hero.x - 6, y: s.hero.y + 6, r: 7, color: c1, w: 0.42, sprite: 'hero_witch', ...back });
        s.addFx({ kind: 'tint', dur: 3600, x: 0, y: 0, color: '#c2255c', w: 0.3, ...back });
        s.addFx({ kind: 'circle', dur: 3600, x: c.x, y: c.y, r: 46, squash: 1, color: c1, color2: c2, ...back });
      }
      const sx = rnd(40, VW - 40);
      s.addFx({ kind: 'proj', dur: 240, x: sx, y: -10, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-10, 10), r: 6, color: c1, color2: c2, seed: 1 });
      await s.wait(220);
      s.addFx({ kind: 'rift', dur: 600, x: c.x + rnd(-16, 16), y: c.y, r: c.h + 20, w: 8, color: sk.n % 2 ? c2 : c1, seed: Math.random() * 1000 });
      s.addFx({ kind: 'shock', dur: 420, x: c.x, y: c.y, r: 4, r2: 50, w: 3, color: c1, color2: '#ffffff' });
      s.burst(c.x, c.y, WITCH_RED, 18, 140, 0, 2, 0.5, true, 'spark', 2);
      if (last(6)) {
        s.converge(c.x, c.y, [...WITCH_RED, '#ffe066'], 70, 110, 420);
        await s.wait(420);
        s.screenFlash('rgba(255,255,255,0.95)', 260);
        await s.wait(60);
        s.screenFlash('rgba(255,61,127,0.7)', 500);
        s.glitchUntil = s.now() + 380 / s.speed;
        for (let i = 0; i < 5; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 80, dur: 760, x: c.x, y: c.y, r: 6, r2: 140 + i * 26, w: 6 - i, color: i % 2 ? '#ffe066' : c1, color2: '#ffffff' });
        s.addFx({ kind: 'shatter', dur: 1000, x: c.x, y: c.y, r: 150, color: c1, color2: '#ffe066', seed: Math.random() * 1000 });
        s.addFx({ kind: 'glow', dur: 900, x: c.x, y: c.y, r: 150, color: c1 });
        s.burst(c.x, c.y, [...WITCH_RED, '#ffe066'], 80, 260, 0, 2, 1.1, true, 'spark', 2);
        await s.impact(ev, sk, { big: true, hold: 520 });
        await s.tween(220, (q) => (s.hero.offY = -22 * (1 - q)));
        s.hero.offY = 0;
      } else await s.impact(ev, sk, { hold: 130 });
      return true;
    }

    // ── void ─────────────────────────────────────────────────
    case 'vd_tendril': {
      for (let i = 0; i < 3; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 70, dur: 800, x: c.x + (i - 1) * 26, y: gy + 2, x2: c.x + rnd(-8, 8), y2: c.y + rnd(-12, 8), color: c1, color2: '#10002b', seed: i * 4 });
      s.addFx({ kind: 'crack', dur: 900, x: c.x, y: gy, r: 40, color: c1, seed: Math.random() * 1000, ...back });
      await s.wait(330);
      s.addFx({ kind: 'glow', dur: 400, x: c.x, y: c.y, r: 36, color: '#7b2cbf' });
      s.burst(c.x, c.y, VOID_COL, 20, 110, 0, 2, 0.6, true, 'spark', 2);
      await s.impact(ev, sk);
      return true;
    }
    case 'vd_erase': {
      if (first) {
        s.addFx({ kind: 'hole', dur: 800, x: c.x, y: c.y, r: 12, color: c1, color2: c2 });
        s.addFx({ kind: 'tendril', dur: 700, x: hand.x, y: hand.y, x2: c.x, y2: c.y, color: c1, color2: '#10002b', seed: 2 });
        await s.wait(320);
        await s.impact(ev, sk);
      } else {
        // the erasure: the enemy glitches out of existence for a moment
        const m = s.monster;
        s.glitchUntil = s.now() + 420 / s.speed;
        s.addFx({ kind: 'tint', dur: 700, x: 0, y: 0, color: '#10002b', w: 0.5 });
        if (m) await s.tween(260, (q) => (m.alpha = 1 - 0.8 * Math.abs(Math.sin(q * Math.PI * 3))));
        if (m) m.alpha = 1;
        s.burst(c.x, c.y, ['#10002b', '#3c096c', '#e0aaff', '#000000'], 40, 90, -20, 3, 0.9, false, 'sq', 1);
        s.text('ERASE', c.x, c.y - c.h / 2 - 14, '#e0aaff', 14, undefined, 900);
        await s.impact(ev, sk, { big: true });
      }
      return true;
    }
    case 'vd_devour': {
      // darkness swallows the enemy and flows back into her
      s.addFx({ kind: 'hole', dur: 1000, x: c.x, y: c.y, r: 20, color: c1, color2: c2 });
      s.converge(c.x, c.y, VOID_COL, 40, 70, 500);
      await s.wait(500);
      s.addFx({ kind: 'shock', dur: 500, x: c.x, y: c.y, r: 50, r2: 4, w: 4, color: c1, color2: '#ffffff' });
      await s.impact(ev, sk, { big: true, hold: 160 });
      // stolen life streams back
      for (let i = 0; i < (s.reduceMotion ? 6 : 22); i++) {
        const t = rnd(0.35, 0.55);
        s.particles.push({ x: c.x + rnd(-10, 10), y: c.y + rnd(-10, 10), vx: (h.x - c.x) / t, vy: (h.y - c.y) / t + rnd(-30, 30), life: t, max: t, color: Math.random() < 0.5 ? c1 : c2, size: 2, grav: 0, glow: true });
      }
      await s.wait(300);
      return true;
    }
    case 'vd_collapse': {
      if (first) {
        // 공허 붕괴: the light goes out, a black hole opens and space caves in
        s.dimTo(0.92);
        s.addFx({ kind: 'hole', dur: 2200, x: c.x, y: c.y, r: 34, color: c1, color2: c2 });
        for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 160, dur: 700, x: c.x, y: c.y, r: 150 - i * 10, r2: 6, w: 3, color: i % 2 ? c2 : c1, color2: '#ffffff' });
        for (let i = 0; i < 6; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 90, dur: 1300, x: c.x + Math.cos(i) * 140, y: c.y + Math.sin(i) * 70, x2: c.x, y2: c.y, color: c1, color2: '#10002b', seed: i * 5 });
        s.converge(c.x, c.y, VOID_COL, 80, 150, 1000);
        s.shake(1300, 2.5);
        await s.wait(1150);
        s.screenFlash('rgba(224,170,255,0.6)', 300);
        await s.impact(ev, sk, { big: true, hold: 300 });
      } else {
        // the burst: the collapse rebounds outward
        s.screenFlash('rgba(255,255,255,0.9)', 240);
        s.glitchUntil = s.now() + 300 / s.speed;
        for (let i = 0; i < 5; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 80, dur: 760, x: c.x, y: c.y, r: 6, r2: 150 + i * 26, w: 6 - i, color: i % 2 ? c2 : c1, color2: '#ffffff' });
        s.addFx({ kind: 'shatter', dur: 1000, x: c.x, y: c.y, r: 150, color: c1, color2: c2, seed: Math.random() * 1000 });
        s.burst(c.x, c.y, VOID_COL, 80, 260, 0, 2, 1.1, true, 'spark', 2);
        s.shake(500, 7);
        await s.impact(ev, sk, { big: true, hold: 520 });
      }
      return true;
    }

    case 'vd_terror': {
      // 공포 잠식: the light dies, the void's eyes open over the enemy and shadows coil around it
      s.addFx({ kind: 'tint', dur: 1500, x: 0, y: 0, color: '#10002b', w: 0.55, ...back });
      s.addFx({ kind: 'eyes', dur: 1500, x: c.x, y: c.y - c.h / 2 - 22, r: 20 });
      s.addFx({ kind: 'phantom', dur: 1500, x: c.x + 6, y: gy + 18, r: 7, color: '#3c096c', w: 0.45, sprite: 'hero_void', ...back });
      for (let i = 0; i < 5; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 80, dur: 1000, x: c.x + (i - 2) * 22, y: gy + 2, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-12, 10), color: c1, color2: '#10002b', seed: i * 3 });
      await s.wait(620);
      const m = s.monster;
      if (m) m.shakeUntil = s.now() + 700;
      s.addFx({ kind: 'shock', dur: 600, x: c.x, y: c.y, r: 70, r2: 6, w: 3, color: c1, color2: '#ffffff' });
      s.burst(c.x, c.y, VOID_COL, 34, 100, -20, 2, 0.9, true, 'spark', 2);
      await s.impact(ev, sk, { big: true, hold: 300 });
      return true;
    }

    // ── armor ────────────────────────────────────────────────
    case 'ar_repulsor': {
      s.addFx({ kind: 'glow', dur: 260, x: hand.x, y: hand.y, r: 18, color: c1 });
      await s.wait(120);
      s.addFx({ kind: 'hbeam', dur: 360, x: hand.x, y: hand.y, x2: c.x, w: 7, color: c1, color2: '#ffffff' });
      await s.wait(120);
      s.addFx({ kind: 'shock', dur: 420, x: c.x, y: c.y, r: 4, r2: 46, w: 3, color: c1, color2: '#ffffff' });
      s.burst(c.x, c.y, ['#4dd8ff', '#ffffff', '#ff922b'], 22, 130, 20, 2, 0.6, true, 'spark', 2);
      await s.impact(ev, sk);
      return true;
    }
    case 'ar_missile': {
      if (first) {
        s.sparks(h.x - 6, h.y - 12, ['#ff922b', '#ffffff'], 14, 90);
        s.text('LOCK ON', c.x, c.y - c.h / 2 - 14, '#ff6b6b', 10, undefined, 900);
        s.addFx({ kind: 'reticle', dur: 600, x: c.x, y: c.y });
        await s.wait(200);
      }
      const tx = c.x + rnd(-14, 14);
      const ty = c.y + rnd(-14, 14);
      s.addFx({ kind: 'missile', dur: 360, x: h.x - 4, y: h.y - 14, x2: tx, y2: ty, r: rnd(40, 90), color: c1 });
      await s.wait(350);
      s.addFx({ kind: 'glow', dur: 360, x: tx, y: ty, r: 30, color: c1 });
      s.addFx({ kind: 'shock', dur: 380, x: tx, y: ty, r: 3, r2: 30, w: 3, color: '#ffe066', color2: '#ff4500' });
      s.burst(tx, ty, ['#ff922b', '#ffe066', '#e03131', '#868e96'], 16, 120, 40, 2, 0.6, true);
      s.shake(110, 3);
      await s.impact(ev, sk, { hold: 90 });
      return true;
    }
    case 'ar_cannon': {
      // 프로톤 캐논: the reactor charges, then a beam wide enough to split the screen
      s.converge(h.x + 4, h.y - 2, ['#4dd8ff', '#ffffff', '#a5f3ff'], 60, 70, 600);
      s.addFx({ kind: 'glow', dur: 700, x: h.x + 4, y: h.y - 2, r: 30, color: c1 });
      s.addFx({ kind: 'circle', dur: 900, x: h.x + 22, y: h.y - 2, r: 16, squash: 1, color: c1, color2: '#ffffff' });
      await s.wait(620);
      s.addFx({ kind: 'hbeam', dur: 1000, x: h.x + 8, y: h.y - 2, x2: VW + 20, w: 24, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'tint', dur: 1000, x: 0, y: 0, color: '#4dd8ff', w: 0.22 });
      s.screenFlash('rgba(220,250,255,0.85)', 300);
      s.shake(950, 6);
      await s.wait(260);
      for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 120, dur: 600, x: c.x, y: c.y, r: 8, r2: 90 + i * 20, w: 5 - i, color: i % 2 ? '#ffffff' : c1, color2: '#ffffff' });
      s.addFx({ kind: 'embers', dur: 1200, x: VW / 2, y: -10 });
      s.burst(c.x, c.y, ['#4dd8ff', '#ffffff', '#ff922b', '#ffe066'], 60, 240, 40, 2, 1, true, 'spark', 2);
      await s.impact(ev, sk, { big: true, hold: 560 });
      return true;
    }

    // ── iron-mask lord ───────────────────────────────────────
    case 'dm_bolt': {
      for (let i = 0; i < 2; i++) s.addFx({ kind: 'bolt', dur: 280, x: hand.x, y: hand.y - 3 + i * 6, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-10, 10), color: c1 });
      s.screenFlash('rgba(177,151,252,0.3)', 100);
      await s.wait(90);
      s.addFx({ kind: 'glow', dur: 320, x: c.x, y: c.y, r: 34, color: c1 });
      s.addFx({ kind: 'shock', dur: 360, x: c.x, y: c.y, r: 3, r2: 38, w: 2, color: '#ffd43b', color2: c1 });
      s.sparks(c.x, c.y, [c1, '#ffffff', '#ffd43b'], 18, 160);
      await s.impact(ev, sk, { hold: 170 });
      return true;
    }
    case 'dm_bots': {
      // 둠봇 소환: a portal of arcane tech tears open over the enemy and fires the first volley
      s.addFx({ kind: 'circle', dur: 1200, x: c.x, y: 30, r: 46, squash: 0.35, color: c1, color2: c2 });
      s.addFx({ kind: 'circle', dur: 1200, x: s.hero.x, y: s.hero.y - 1, r: 40, squash: 0.32, color: c1, color2: c2, ...back });
      await s.wait(300);
      for (let i = 0; i < 4; i++) {
        s.addFx({ kind: 'laser', dur: 260, x: c.x + (i - 1.5) * 26, y: 30, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-12, 12), w: 3, color: c1, color2: '#ffffff' });
        await s.wait(60);
      }
      s.addFx({ kind: 'glow', dur: 420, x: c.x, y: c.y, r: 44, color: c1 });
      s.addFx({ kind: 'shock', dur: 460, x: c.x, y: c.y, r: 4, r2: 54, w: 3, color: c2, color2: '#ffffff' });
      s.sparks(c.x, c.y, [c1, c2, '#ffffff'], 22, 160);
      await s.impact(ev, sk, { hold: 200 });
      return true;
    }
    case 'dm_drain': {
      // 힘 흡수: the lord tears the strength out of the enemy and it flows into him
      s.addFx({ kind: 'phantom', dur: 1500, x: s.hero.x + 4, y: s.hero.y + 12, r: 6, color: c1, w: 0.4, sprite: 'hero_doom', ...back });
      s.addFx({ kind: 'circle', dur: 1300, x: c.x, y: c.y, r: 30, squash: 1, color: c1, color2: c2 });
      s.addFx({ kind: 'tint', dur: 1300, x: 0, y: 0, color: '#2b1d5c', w: 0.35, ...back });
      for (let i = 0; i < 3; i++) s.addFx({ kind: 'bolt', dur: 600, x: hand.x, y: hand.y - 4 + i * 4, x2: c.x + rnd(-10, 10), y2: c.y + rnd(-10, 10), color: i % 2 ? c2 : c1 });
      await s.wait(380);
      await s.impact(ev, sk, { big: true, hold: 120 });
      for (let i = 0; i < (s.reduceMotion ? 8 : 40); i++) {
        const t = rnd(0.35, 0.6);
        s.particles.push({ x: c.x + rnd(-14, 14), y: c.y + rnd(-14, 14), vx: (h.x - c.x) / t, vy: (h.y - c.y) / t + rnd(-40, 40), life: t, max: t, color: Math.random() < 0.5 ? c1 : c2, size: 2, grav: 0, glow: true });
      }
      await s.wait(420);
      s.addFx({ kind: 'glow', dur: 500, x: h.x, y: h.y, r: 46, color: c2 });
      s.burst(h.x, h.y, [c1, c2, '#ffffff'], 24, 90, 0, 2, 0.7, true, 'plus', 2);
      s.say('POWER ABSORBED', h.x + 10, h.y - 40, c2, 11, undefined, 1000);
      await s.wait(200);
      return true;
    }
    case 'dm_dread': {
      // the lord's huge mask looms and presses down
      s.addFx({ kind: 'phantom', dur: 1400, x: c.x + 10, y: gy + 10, r: 6, color: c1, w: 0.35, sprite: 'hero_doom', ...back });
      s.addFx({ kind: 'tint', dur: 1300, x: 0, y: 0, color: '#2b1d5c', w: 0.35, ...back });
      await s.wait(520);
      const m = s.monster;
      if (m) void s.tween(260, (q) => (m.offY = Math.sin(q * Math.PI) * 5));
      s.addFx({ kind: 'crack', dur: 900, x: c.x, y: gy, r: 50, color: c1, seed: Math.random() * 1000, ...back });
      for (let i = 0; i < 3; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 100, dur: 600, x: c.x, y: gy, r: 6, r2: 80 + i * 20, w: 4, squash: 0.3, color: i % 2 ? '#ffd43b' : c1, color2: '#ffffff', layer: 'back' });
      s.shake(380, 5);
      await s.impact(ev, sk, { big: true });
      return true;
    }
    case 'dm_edict': {
      // 멸망의 칙령: a circle opens in a violet sky, the lord's apparition decrees, a pillar of ruin falls
      s.addFx({ kind: 'tint', dur: 2200, x: 0, y: 0, color: '#2b1d5c', w: 0.45, ...back });
      s.addFx({ kind: 'phantom', dur: 2200, x: c.x + 30, y: gy + 20, r: 8, color: c1, w: 0.38, sprite: 'hero_doom', ...back });
      s.addFx({ kind: 'circle', dur: 2000, x: c.x, y: 26, r: 64, squash: 0.35, color: c1, color2: '#ffd43b' });
      s.addFx({ kind: 'circle', dur: 2000, x: c.x, y: gy, r: 50, squash: 0.32, color: '#ffd43b', color2: c1, ...back });
      for (let i = 0; i < (s.reduceMotion ? 6 : 26); i++)
        s.particles.push({ x: c.x + rnd(-70, 70), y: rnd(10, 40), vx: 0, vy: rnd(40, 90), life: 1, max: 1, color: Math.random() < 0.5 ? '#ffd43b' : c1, size: 2, grav: 30, glow: true, shape: 'plus' });
      await s.wait(900);
      s.addFx({ kind: 'beam', dur: 1000, x: c.x, y: gy, w: 46, color: c1, color2: '#ffd43b' });
      s.screenFlash('rgba(208,191,255,0.85)', 400);
      s.shake(800, 6);
      await s.wait(200);
      s.addFx({ kind: 'crack', dur: 1200, x: c.x, y: gy, r: 70, color: c1, seed: Math.random() * 1000, ...back });
      for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 100, dur: 700, x: c.x, y: gy, r: 6, r2: 150 + i * 22, w: 5 - i, squash: 0.35, color: i % 2 ? '#ffd43b' : c1, color2: '#ffffff', layer: 'back' });
      s.addFx({ kind: 'glow', dur: 900, x: c.x, y: c.y, r: 140, color: c1 });
      s.burst(c.x, c.y, [c1, '#ffd43b', '#ffffff'], 70, 230, 40, 2, 1.1, true, 'spark', 2);
      await s.impact(ev, sk, { big: true, hold: 560 });
      return true;
    }

    // ── star-gauntlet titan ──────────────────────────────────
    case 'tt_fist': {
      if (first) {
        s.ghosts(0, 40, 3, c1);
        await s.heroDash(40);
      }
      s.addFx({ kind: 'fist', dur: 420, x: c.x - 34, y: c.y, r: 3, color: '#ffd43b' });
      await s.wait(150);
      s.addFx({ kind: 'shock', dur: 500, x: c.x, y: c.y, r: 6, r2: 70, w: 5, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'crack', dur: 900, x: c.x, y: gy, r: 46, color: c1, seed: Math.random() * 1000, ...back });
      s.burst(c.x, gy - 4, ['#868e96', '#5c4033', '#ced4da', c1], 26, 140, 260, 2, 0.8);
      s.screenFlash('rgba(255,169,77,0.35)', 160);
      s.shake(300, 6);
      await s.impact(ev, sk, { big: true });
      if (s.hero.offX !== 0) {
        s.ghosts(s.hero.offX, 0, 2, c1);
        await s.heroBack();
      }
      return true;
    }
    case 'tt_gauntlet': {
      // one star per hit, each in its element's colour
      const i = sk.n % 5;
      const col = ELEM_COL[i];
      s.addFx({ kind: 'glow', dur: 260, x: hand.x, y: hand.y, r: 16, color: col });
      s.addFx({ kind: 'proj', dur: 240, x: hand.x, y: hand.y, x2: c.x, y2: c.y, r: 5, color: col, color2: '#ffffff', seed: i === 2 ? 2 : 1 });
      await s.wait(230);
      s.addFx({ kind: 'glow', dur: 360, x: c.x, y: c.y, r: 34, color: col });
      if (i === 0) s.addFx({ kind: 'arc', dur: 260, x: c.x, y: c.y, r: 26, a: -2.6, a2: 0.6, w: 6, color: '#ffffff', color2: '#ffe066' });
      if (i === 1) s.addFx({ kind: 'shock', dur: 380, x: c.x, y: c.y, r: 4, r2: 44, w: 3, color: col, color2: '#ffffff' });
      if (i === 2) s.addFx({ kind: 'flame', dur: 600, x: c.x, y: gy, w: 22, color: '#ff4500', color2: '#ffe066' });
      if (i === 3) s.bubbles(c.x, c.y, 12);
      if (i === 4) s.addFx({ kind: 'cross', dur: 450, x: c.x, y: c.y, r: 34, color: col });
      s.sparks(c.x, c.y, [col, '#ffffff'], 14, 140);
      await s.impact(ev, sk, { hold: 140 });
      return true;
    }
    case 'tt_balance': {
      if (first) {
        // 핑거 스냅: the stones gather, the titan's shadow rises
        s.addFx({ kind: 'phantom', dur: 2600, x: s.hero.x - 10, y: s.hero.y + 10, r: 8, color: c1, w: 0.4, sprite: 'hero_titan', ...back });
        const held = s.trait.snap;
        const full = held >= 6;
        s.addFx({ kind: 'gems', dur: 1100, x: hand.x, y: hand.y, r: 22, color: c1, seed: held });
        if (full) s.addFx({ kind: 'rays', dur: 1600, x: hand.x, y: hand.y, r: 200, color: '#ffe066', seed: 0.9 });
        await s.wait(1000);
        s.screenFlash(full ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.9)', full ? 420 : 260);
        s.say(full ? 'INFINITY SNAP' : 'SNAP', hand.x + 6, hand.y - 18, full ? '#ffe066' : '#ffffff', full ? 18 : 16, held ? `STONES ×${held}` : undefined, 1000);
        for (let i = 0; i < Math.max(1, held); i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 70, dur: 700, x: hand.x, y: hand.y, r: 4, r2: 90 + i * 22, w: 3, color: held ? STONE_COLS[i] : '#ffffff', color2: '#ffffff' });
        if (full) {
          s.addFx({ kind: 'tint', dur: 1400, x: 0, y: 0, color: '#ffe066', w: 0.25 });
          s.shake(800, 6);
        }
        s.addFx({ kind: 'glow', dur: 700, x: c.x, y: c.y, r: full ? 140 : 90, color: c1 });
        s.burst(c.x, c.y, held ? STONE_COLS.slice(0, held) : ['#ffffff', c1], full ? 80 : 40, full ? 240 : 180, 0, 2, 0.9, true, 'spark', 2);
        await s.impact(ev, sk, { big: true, hold: 300 });
      } else {
        // the erasure: half of it turns to drifting ash
        s.addFx({ kind: 'tint', dur: 1200, x: 0, y: 0, color: '#ffa94d', w: 0.2 });
        for (let i = 0; i < (s.reduceMotion ? 12 : 60); i++)
          s.particles.push({ x: c.x + rnd(-0.5, 0.5) * c.w, y: c.y + rnd(-0.5, 0.5) * c.h, vx: rnd(10, 60), vy: -rnd(10, 40), life: rnd(0.8, 1.6), max: 1.6, color: ['#5c4033', '#868e96', '#ffa94d', '#2b2b3a'][i % 4], size: 2, grav: -6, drag: 0.6 });
        s.text('BALANCE', c.x, c.y - c.h / 2 - 16, '#ffe066', 15, undefined, 1100);
        await s.impact(ev, sk, { big: true, hold: 520 });
      }
      return true;
    }

    // ── time conqueror ───────────────────────────────────────
    case 'tm_bullet': {
      const px = hand.x + 8;
      s.addFx({ kind: 'shock', dur: 360, x: px, y: hand.y, r: 2, r2: 10, w: 2, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'proj', dur: 180, x: px, y: hand.y, x2: c.x, y2: c.y + (sk.n ? 6 : -6), r: 3, color: c1, color2: '#ffffff', seed: 3 });
      await s.wait(170);
      s.addFx({ kind: 'clock', dur: 420, x: c.x, y: c.y, r: 14, a: 3, color: c1, color2: c2 });
      s.addFx({ kind: 'glow', dur: 300, x: c.x, y: c.y, r: 28, color: c1 });
      s.sparks(c.x, c.y, [c1, '#ffffff'], 14, 150);
      await s.impact(ev, sk, { hold: 160 });
      return true;
    }
    case 'tm_stop': {
      // the clock stops and the world turns cold and still
      s.addFx({ kind: 'clock', dur: 1500, x: VW / 2, y: 70, r: 56, a: 1, color: c1, color2: c2 });
      await s.wait(600);
      s.addFx({ kind: 'freeze', dur: 1300, x: 0, y: 0, color: '#8ce0ff' });
      s.screenFlash('rgba(200,255,240,0.6)', 200);
      s.text('TIME STOP', VW / 2, 34, '#c3fae8', 16, undefined, 1200);
      for (let i = 0; i < 3; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 120, dur: 700, x: VW / 2, y: 70, r: 10, r2: 160 + i * 20, w: 2, color: c1, color2: '#ffffff' });
      await s.impact(ev, sk, { big: true, hold: 420 });
      return true;
    }
    case 'tm_conquest': {
      // 시간대 정복: her other selves step out of portals all around the enemy
      if (first) {
        s.addFx({ kind: 'tint', dur: 3200, x: 0, y: 0, color: '#0b5345', w: 0.35, ...back });
        s.addFx({ kind: 'clock', dur: 3200, x: c.x, y: c.y, r: 60, a: 0.6, color: c1, color2: c2 });
      }
      const ang = sk.n * 0.75 + 0.4;
      const px = c.x + Math.cos(ang) * 56;
      const py = gy + 4 - Math.abs(Math.sin(ang)) * 22;
      // past the ninth hit the council joins in: faster, two at a time
      const council = sk.n >= 9;
      if (council && sk.n === 9) {
        s.say('COUNCIL OF KANGS', c.x, c.y - c.h / 2 - 24, c2, 13, undefined, 1200);
        s.screenFlash('rgba(56,217,169,0.45)', 200);
      }
      s.addFx({ kind: 'shock', dur: 600, x: px, y: py - 24, r: 4, r2: 22, w: 2, color: c1, color2: '#ffffff' });
      s.addFx({ kind: 'clone', dur: 520, x: px, y: py, color: council ? '#c3fae8' : c1, sprite: 'hero_time' });
      await s.wait(council ? 90 : 160);
      s.addFx({ kind: 'bolt', dur: 220, x: px, y: py - 26, x2: c.x + rnd(-8, 8), y2: c.y + rnd(-10, 10), color: c1 });
      s.addFx({ kind: 'glow', dur: 280, x: c.x, y: c.y, r: 28, color: c1 });
      s.sparks(c.x, c.y, [c1, c2, '#ffffff'], 12, 150);
      if (last(sk.hits ?? 9)) {
        s.converge(c.x, c.y, [c1, c2, '#ffffff'], 60, 100, 380);
        await s.wait(380);
        s.screenFlash('rgba(220,255,245,0.9)', 360);
        s.addFx({ kind: 'shatter', dur: 1000, x: c.x, y: c.y, r: 140, color: c1, color2: '#ffffff', seed: Math.random() * 1000 });
        for (let i = 0; i < 5; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 80, dur: 760, x: c.x, y: c.y, r: 6, r2: 140 + i * 24, w: 6 - i, color: i % 2 ? c2 : c1, color2: '#ffffff' });
        s.burst(c.x, c.y, [c1, c2, '#ffffff'], 70, 240, 0, 2, 1, true, 'plus', 2);
        await s.impact(ev, sk, { big: true, hold: 520 });
      } else await s.impact(ev, sk, { hold: 100 });
      return true;
    }
  }
  // non-damaging skills (ar_nano, dm_ward, tt_roar, tm_rewind) never reach here with a hit
  s.addFx({ kind: 'glow', dur: 300, x: c.x, y: c.y, r: 30, color: c1 });
  await s.impact(ev, sk);
  return true;
}

/** Transformation: chaos gathers, a flash, and the witch is someone else. */
export async function playTransform(s: BattleScene, form: string, from: string) {
  const to = getCharacter(form);
  const look = lookOf(form, 4);
  const was = lookOf(from, 4);
  const h = s.heroCenter();
  const feet = s.hero.y - 1;
  s.dimTo(0.7);
  s.hero.castUntil = s.now() + 900 / s.speed;
  s.hero.castColor = look.color;
  s.addFx({ kind: 'circle', dur: 1500, x: h.x, y: feet, r: 34, squash: 0.32, color: '#ff3d7f', color2: look.color, layer: 'back' });
  s.addFx({ kind: 'circle', dur: 1300, x: h.x, y: h.y, r: 28, squash: 1, color: look.color, color2: '#ff3d7f', layer: 'back' });
  s.addFx({ kind: 'rays', dur: 1300, x: h.x, y: h.y, r: 110, color: look.color, seed: 0.4 });
  s.converge(h.x, h.y, ['#ff3d7f', '#ff9ec4', look.color, look.color2, '#ffffff'], 70, 70, 650);
  s.shake(700, 1.5);
  // the old form flickers away
  await s.tween(560, (q) => (s.hero.alpha = 1 - 0.7 * Math.abs(Math.sin(q * Math.PI * 4)) * q));
  s.screenFlash('rgba(255,255,255,0.95)', 240);
  s.heroImg = spriteCanvas(to.sprite, to.palette || {});
  s.heroLook = look;
  s.hero.alpha = 1;
  s.cutin = { t0: s.now(), dur: 1000 / s.speed, name: fullName(to), key: 'T', color: look.color, color2: was.color, epic: true, label: 'TRANSFORM' };
  for (let i = 0; i < 4; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 90, dur: 650, x: h.x, y: h.y, r: 4, r2: 70 + i * 22, w: 4 - i * 0.7, color: i % 2 ? '#ff3d7f' : look.color, color2: '#ffffff' });
  s.addFx({ kind: 'shatter', dur: 800, x: h.x, y: h.y, r: 90, color: look.color, color2: '#ff3d7f', seed: Math.random() * 1000 });
  s.burst(h.x, h.y, [look.color, look.color2, '#ff3d7f', '#ffffff'], 46, 170, 0, 2, 0.8, true, 'spark', 2);
  s.shake(300, 4);
  await s.wait(900);
  s.dimTo(0);
}
