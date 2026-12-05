import { INFINITY_STONES } from '../data/characters';
import type { BattleEvent, BattleState } from '../game/battle';
import { silhouette, spriteCanvas } from './draw';
import type { BattleScene, Fx } from './BattleScene';

// ─────────────────────────────────────────────────────────────
// The Marvel forms' traits on the battlefield: Doombots, the Council
// of Kangs, the Infinity Stones, the nano shield, the arc reactor and
// the monster's terror / JARVIS lock / drained power.
// ─────────────────────────────────────────────────────────────

type TraitEv = Extract<BattleEvent, { k: 'trait' }>;
type FollowEv = Extract<BattleEvent, { k: 'followUp' }>;

export interface SceneTrait {
  shield: number;
  reactor: number;
  bots: number;
  stones: number;
  variants: number;
  terror: boolean;
  mark: boolean;
  drain: boolean;
  /** Stones in the gauntlet for the snap being cast. */
  snap: number;
}

export const emptyTrait = (): SceneTrait => ({ shield: 0, reactor: 0, bots: 0, stones: 0, variants: 0, terror: false, mark: false, drain: false, snap: 0 });

export function traitOf(b: BattleState): SceneTrait {
  const p = b.player;
  const m = b.monster;
  return { shield: p.shield ?? 0, reactor: p.reactor ?? 0, bots: p.bots ?? 0, stones: p.stones ?? 0, variants: p.variants ?? 0, terror: !!m.terror, mark: !!m.mark, drain: !!m.drain, snap: 0 };
}

export const STONE_COLS = INFINITY_STONES.map((x) => x.color as string);
const BOT_GLOW = '#69db7c';
const KANG = '#38d9a9';
const VOID = ['#9d4edd', '#e0aaff', '#240046', '#ffffff'];
/** Where the Doombots hover / the Kang variants stand, relative to the hero's feet. */
const BOT_SLOTS = [
  { x: -46, y: 2 },
  { x: 30, y: -40 },
  { x: 54, y: -2 },
];
const VARIANT_SLOTS = [
  { x: -34, y: -2 },
  { x: 36, y: -4 },
  { x: -56, y: -13 },
  { x: 60, y: -14 },
  { x: 84, y: -3 },
];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const form = (s: BattleScene) => (s.hero.down ? null : (s.heroLook?.id ?? null));

function botFeet(s: BattleScene, i: number) {
  const sl = BOT_SLOTS[i % BOT_SLOTS.length];
  return { x: s.hero.x + sl.x, y: s.hero.y + sl.y + (s.reduceMotion ? 0 : Math.round(Math.sin(s.t * 2.6 + i * 1.7) * 2)) };
}
function variantFeet(s: BattleScene, i: number) {
  const sl = VARIANT_SLOTS[i % VARIANT_SLOTS.length];
  return { x: s.hero.x + sl.x, y: s.hero.y + sl.y };
}

function drawBot(s: BattleScene, ctx: CanvasRenderingContext2D, x: number, y: number, i: number, alpha = 1) {
  const img = spriteCanvas('hero_doom');
  const S = 2;
  const w = img.width * S;
  const h = img.height * S;
  const dx = Math.round(x - w / 2);
  const dy = Math.round(y - h - 4);
  // jet flames under the hover-boots
  s.glow(ctx, x, y - 2, 8, BOT_GLOW, 0.55 * alpha);
  if (!s.reduceMotion && Math.random() < 0.6) s.particles.push({ x: x + rnd(-3, 3), y: y - 3, vx: rnd(-4, 4), vy: rnd(20, 40), life: 0.25, max: 0.25, color: Math.random() < 0.5 ? BOT_GLOW : '#ffffff', size: 1, grav: 0, glow: true });
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx, dy, w, h);
  // steel plating over the lord's colours: it's a robot
  ctx.globalAlpha = 0.42 * alpha;
  ctx.drawImage(silhouette(img, '#ced4da'), dx, dy, w, h);
  ctx.globalAlpha = 1;
  // a scanning visor
  const blink = s.reduceMotion ? 1 : 0.6 + 0.4 * Math.sin(s.t * 6 + i);
  s.glow(ctx, x + 2, dy + h * 0.24, 5, BOT_GLOW, 0.9 * blink * alpha);
}

function drawVariant(s: BattleScene, ctx: CanvasRenderingContext2D, x: number, y: number, i: number) {
  const img = spriteCanvas('hero_time');
  const S = 2;
  const w = Math.round(img.width * S);
  const h = Math.round(img.height * S);
  const dx = Math.round(x - w / 2);
  const dy = Math.round(y - h);
  const flick = s.reduceMotion ? 0.5 : 0.42 + 0.12 * Math.sin(s.t * 5 + i * 2.1) + (Math.random() < 0.03 ? -0.25 : 0);
  // a little portal of their own timeline under their feet
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = KANG;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(x, y - 1, 10, 3, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  const sil = silhouette(img, KANG);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = flick * 0.8;
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.drawImage(sil, dx + ox, dy + oy, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = flick;
  ctx.drawImage(img, dx, dy, w, h);
  ctx.globalAlpha = 1;
}

/** Trait figures drawn behind the hero (Doombots, Kang variants). */
export function drawTraitsBack(s: BattleScene, ctx: CanvasRenderingContext2D) {
  const id = form(s);
  if (id === 'doom') for (let i = 0; i < Math.min(BOT_SLOTS.length, s.trait.bots); i++) {
    const p = botFeet(s, i);
    drawBot(s, ctx, p.x, p.y, i);
  }
  if (id === 'time') for (let i = 0; i < Math.min(VARIANT_SLOTS.length, s.trait.variants); i++) {
    const p = variantFeet(s, i);
    drawVariant(s, ctx, p.x, p.y, i);
  }
}

/** Trait details drawn over the hero (arc reactor, nano shield). */
export function drawTraitsFront(s: BattleScene, ctx: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number) {
  if (s.hero.down) return;
  const t = s.t;
  const cx = x + w / 2;
  const cy = y + hh / 2;
  if (form(s) === 'armor') {
    // the arc reactor in the chest grows brighter with its energy
    const e = Math.min(1, s.trait.reactor / 100);
    const pulse = s.reduceMotion ? 1 : 0.75 + 0.25 * Math.sin(t * (e >= 1 ? 12 : 4));
    s.glow(ctx, cx + 1, cy - 3, 5 + e * 12, '#a5f3ff', (0.35 + 0.55 * e) * pulse);
    if (e >= 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#a5f3ff';
      ctx.globalAlpha = 0.5 * pulse;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx + 1, cy - 3, 9 + 3 * Math.sin(t * 6), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (!s.reduceMotion && Math.random() < 0.35) s.particles.push({ x: cx + 1 + rnd(-4, 4), y: cy - 3 + rnd(-4, 4), vx: rnd(-40, 40), vy: rnd(-40, 40), life: 0.25, max: 0.25, color: '#ffffff', size: 1, grav: 0, glow: true });
    }
  }
  if (s.trait.shield > 0) {
    // the nano shield: a honeycomb bubble around her
    const pulse = s.reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.1 + 0.06 * pulse;
    ctx.fillStyle = '#4dd8ff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35 + 0.2 * pulse;
    ctx.strokeStyle = '#4dd8ff';
    ctx.lineWidth = 1;
    const cell = 7;
    for (let gy = -30; gy <= 30; gy += cell * 0.87) {
      for (let gx = -25; gx <= 25; gx += cell) {
        const ox = gx + ((Math.round(gy / (cell * 0.87)) & 1) * cell) / 2;
        if ((ox * ox) / 625 + (gy * gy) / 900 > 1) continue;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const px = ox + Math.cos(a) * cell * 0.5;
          const py = gy + Math.sin(a) * cell * 0.5;
          if (k) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = '#ffd43b';
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 30, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/** The six stones orbiting Thanos: lit when held, dark sockets when not. */
export function drawStones(s: BattleScene, ctx: CanvasRenderingContext2D, cx: number, cy: number, front: boolean) {
  const t = s.t;
  const held = s.trait.stones;
  for (let i = 0; i < 6; i++) {
    const a = (s.reduceMotion ? 0 : t * 1.6) + (i * Math.PI * 2) / 6;
    if (Math.sin(a) > 0 !== front) continue;
    const ox = cx + Math.cos(a) * 26;
    const oy = cy + Math.sin(a) * 9;
    if (i < held) {
      s.glow(ctx, ox, oy, 8, STONE_COLS[i], front ? 0.9 : 0.45);
      ctx.globalAlpha = front ? 1 : 0.6;
      ctx.fillStyle = STONE_COLS[i];
      ctx.fillRect(Math.round(ox) - 1, Math.round(oy) - 2, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(ox), Math.round(oy) - 1, 1, 1);
    } else {
      ctx.globalAlpha = front ? 0.55 : 0.3;
      ctx.fillStyle = '#495057';
      ctx.fillRect(Math.round(ox) - 1, Math.round(oy) - 1, 2, 2);
    }
  }
  ctx.globalAlpha = 1;
  if (held >= 6 && front) {
    // all six: the gauntlet blazes
    const pulse = s.reduceMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * 8);
    s.glow(ctx, cx + 12, cy + 2, 14 + pulse * 6, '#ffe066', 0.5 + 0.3 * pulse);
    if (!s.reduceMotion && Math.random() < 0.4) s.particles.push({ x: cx + 12 + rnd(-6, 6), y: cy + rnd(-6, 6), vx: rnd(-20, 20), vy: -rnd(20, 50), life: 0.6, max: 0.6, color: STONE_COLS[Math.floor(Math.random() * 6)], size: 1, grav: 0, glow: true, shape: 'plus' });
  }
}

/** Terror / JARVIS lock / drained power shown on the monster. */
export function drawMonsterTraits(s: BattleScene, ctx: CanvasRenderingContext2D) {
  const m = s.monster;
  if (!m || m.gone || m.dying || m.alpha < 0.5) return;
  const c = s.monsterCenter();
  const t = s.t;
  const still = s.reduceMotion;
  if (s.trait.terror) {
    // the void's eyes watch it from above; it trembles in a dark haze
    s.glow(ctx, c.x, c.y, c.w * 0.7, '#240046', 0.45);
    const ey = c.y - c.h / 2 - 16 + (still ? 0 : Math.sin(t * 2) * 2);
    const open = still ? 1 : Math.min(1, Math.abs(Math.sin(t * 0.9)) * 3);
    for (const dx of [-9, 9]) {
      s.glow(ctx, c.x + dx, ey, 7, '#c77dff', 0.8 * open);
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = open;
      ctx.fillRect(Math.round(c.x + dx) - 2, Math.round(ey), 4, Math.max(1, Math.round(2 * open)));
      ctx.globalAlpha = 1;
    }
    if (!still && Math.random() < 0.35) s.particles.push({ x: c.x + rnd(-0.5, 0.5) * c.w, y: c.y + c.h / 2 - rnd(0, 6), vx: rnd(-4, 4), vy: -rnd(8, 20), life: 0.9, max: 0.9, color: Math.random() < 0.5 ? '#240046' : '#5a189a', size: 2, grav: 0 });
    // it trembles now and then
    if (!still && Math.random() < 0.02) m.shakeUntil = s.now() + 160;
  }
  if (s.trait.mark) {
    // JARVIS has it locked: a turning red reticle
    const r = Math.max(14, Math.min(c.w, c.h) * 0.5);
    const a0 = still ? 0 : t * 1.5;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#ff6b6b';
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a0 + Math.PI * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r, a0 + Math.PI, a0 + Math.PI * 1.4);
    ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 - a0 * 0.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
      ctx.lineTo(Math.cos(a) * (r + 4), Math.sin(a) * (r + 4));
      ctx.stroke();
    }
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  if (s.trait.drain && !still && Math.random() < 0.3) {
    // its strength keeps streaming over to the lord
    const h = s.heroCenter();
    const life = rnd(0.5, 0.8);
    s.particles.push({ x: c.x + rnd(-10, 10), y: c.y + rnd(-10, 10), vx: (h.x - c.x) / life, vy: (h.y - c.y) / life + rnd(-20, 20), life, max: life, color: Math.random() < 0.5 ? '#b197fc' : '#ffd43b', size: 1, grav: 0, glow: true });
  }
}

/** The trait effect kinds; returns false for kinds it doesn't know. */
export function drawTraitFx(s: BattleScene, ctx: CanvasRenderingContext2D, f: Fx, k: number): boolean {
  switch (f.kind) {
    case 'laser': {
      const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = f.color!;
      ctx.globalAlpha = 0.5 * fade;
      ctx.lineWidth = (f.w ?? 3) + 3;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x2!, f.y2!);
      ctx.stroke();
      ctx.strokeStyle = f.color2 ?? '#ffffff';
      ctx.globalAlpha = fade;
      ctx.lineWidth = Math.max(1, (f.w ?? 3) - 1);
      ctx.stroke();
      ctx.restore();
      s.glow(ctx, f.x, f.y, 6, f.color!, 0.8 * fade);
      return true;
    }
    case 'botdive': {
      // a Doombot rockets into the enemy
      const p = k * k;
      const x = f.x + (f.x2! - f.x) * p;
      const y = f.y + (f.y2! - f.y) * p - Math.sin(k * Math.PI) * 26;
      if (!s.reduceMotion) for (let i = 0; i < 2; i++) s.particles.push({ x: x + rnd(-2, 2), y: y + rnd(-2, 2), vx: rnd(-10, 10), vy: rnd(-10, 10), life: 0.3, max: 0.3, color: i ? BOT_GLOW : '#ffe066', size: 2, grav: 0, glow: true });
      drawBot(s, ctx, x, y + 16, 0);
      return true;
    }
    case 'eyes': {
      // the void opens its eyes over the enemy
      const env = k < 0.25 ? ease(k / 0.25) : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      const r = f.r ?? 18;
      for (const dx of [-r, r]) {
        s.glow(ctx, f.x + dx, f.y, 18 * env, '#c77dff', 0.9 * env);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = env;
        ctx.fillRect(Math.round(f.x + dx - 5 * env), Math.round(f.y - 1), Math.max(1, Math.round(10 * env)), 3);
        ctx.fillStyle = '#9d4edd';
        ctx.fillRect(Math.round(f.x + dx - 1), Math.round(f.y - 1), 2, 3);
        ctx.globalAlpha = 1;
      }
      return true;
    }
    case 'stone': {
      // a stone rises from the gauntlet, flares and settles in
      const rise = ease(Math.min(1, k * 2)) * 24;
      const fade = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const y = f.y - rise;
      s.glow(ctx, f.x, y, 14 + 8 * Math.sin(k * Math.PI), f.color!, 0.95 * fade);
      ctx.globalAlpha = fade;
      ctx.fillStyle = f.color!;
      ctx.fillRect(Math.round(f.x) - 3, Math.round(y) - 4, 6, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(f.x) - 1, Math.round(y) - 3, 2, 2);
      ctx.globalAlpha = 1;
      return true;
    }
    case 'portal': {
      // a ring torn in time (Kang variants step out of it)
      const open = k < 0.3 ? ease(k / 0.3) : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = f.color!;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.9 * open;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y, 8 * open + 1, (f.r ?? 22) * open + 1, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.25 * open;
      ctx.fillStyle = f.color!;
      ctx.fill();
      ctx.restore();
      return true;
    }
  }
  return false;
}

// ── events ───────────────────────────────────────────────────

/** A trait changed (gauges / figures) or fired. */
export async function playTrait(s: BattleScene, ev: TraitEv) {
  const T = s.trait;
  const v = ev.value ?? 0;
  const h = s.heroCenter();
  const c = s.monsterCenter();
  switch (ev.kind) {
    case 'revive': {
      // 불멸의 공허: she falls apart into darkness — and the darkness stands back up
      s.dimTo(0.9);
      s.addFx({ kind: 'tint', dur: 1500, x: 0, y: 0, color: '#10002b', w: 0.6 });
      await s.tween(380, (q) => (s.hero.alpha = 1 - 0.85 * q));
      for (let i = 0; i < 6; i++) s.fx.push({ kind: 'tendril', t0: s.now() + i * 60, dur: 1000, x: h.x + Math.cos(i) * 110, y: h.y + Math.sin(i) * 50, x2: h.x, y2: h.y, color: '#9d4edd', color2: '#10002b', seed: i * 3 });
      s.converge(h.x, h.y, VOID, 90, 110, 800);
      s.shake(900, 2.5);
      await s.wait(820);
      s.screenFlash('rgba(224,170,255,0.8)', 320);
      s.hero.alpha = 1;
      for (let i = 0; i < 5; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 80, dur: 700, x: h.x, y: h.y, r: 4, r2: 80 + i * 24, w: 5 - i, color: i % 2 ? '#e0aaff' : '#9d4edd', color2: '#ffffff' });
      s.addFx({ kind: 'glow', dur: 900, x: h.x, y: h.y, r: 70, color: '#9d4edd' });
      s.burst(h.x, h.y, VOID, 60, 200, 0, 2, 1, true, 'spark', 2);
      s.cutin = { t0: s.now(), dur: 1100 / s.speed, name: '불멸의 공허', key: '∞', color: '#9d4edd', color2: '#e0aaff', epic: true, label: 'VOID REBORN' };
      s.say(`+${ev.pHp ?? ''}`, h.x, h.y - 30, '#e0aaff', 16, 'REBORN', 1300);
      await s.wait(900);
      s.dimTo(0);
      return;
    }
    case 'shield': {
      const was = T.shield;
      T.shield = v;
      if (was > 0 && v <= 0) {
        s.addFx({ kind: 'shatter', dur: 700, x: h.x, y: h.y, r: 40, color: '#4dd8ff', color2: '#ffd43b', seed: Math.random() * 1000 });
        s.sparks(h.x, h.y, ['#4dd8ff', '#ffffff'], 18, 120);
        s.say('SHIELD BREAK', h.x, h.y - 40, '#4dd8ff', 10, undefined, 900);
        await s.wait(220);
      }
      return;
    }
    case 'reactor': {
      const was = T.reactor;
      T.reactor = v;
      if (v >= 100 && was < 100) {
        s.addFx({ kind: 'glow', dur: 600, x: h.x + 1, y: h.y - 3, r: 40, color: '#a5f3ff' });
        s.addFx({ kind: 'shock', dur: 500, x: h.x + 1, y: h.y - 3, r: 3, r2: 40, w: 2, color: '#a5f3ff', color2: '#ffffff' });
        s.say('FULL POWER', h.x + 6, h.y - 44, '#a5f3ff', 11, 'ARC REACTOR', 1100);
        await s.wait(260);
      } else if (v > was) s.addFx({ kind: 'glow', dur: 300, x: h.x + 1, y: h.y - 3, r: 16, color: '#a5f3ff' });
      return;
    }
    case 'bots': {
      const was = T.bots;
      if (v > was) {
        // Doombots teleport in: a pillar of light per robot
        for (let i = was; i < v; i++) {
          const p = botFeet(s, i);
          s.addFx({ kind: 'beam', dur: 500, x: p.x, y: p.y, w: 14, color: BOT_GLOW, color2: '#ffffff' });
          s.addFx({ kind: 'shock', dur: 500, x: p.x, y: p.y - 2, r: 2, r2: 22, w: 2, squash: 0.35, color: BOT_GLOW, color2: '#ffffff' });
          s.burst(p.x, p.y - 14, [BOT_GLOW, '#ced4da', '#ffffff'], 16, 80, 0, 1, 0.6, true, 'plus');
          await s.wait(140);
          T.bots = i + 1;
        }
        s.say(`DOOMBOT ×${v}`, s.hero.x, s.hero.y - 70, BOT_GLOW, 11, undefined, 1000);
        await s.wait(200);
      } else if (v < was) {
        // destroyed some other way: they blow up where they hover
        for (let i = v; i < was; i++) {
          const p = botFeet(s, i);
          s.burst(p.x, p.y - 14, ['#ffe066', '#ff922b', '#868e96'], 18, 100, 60, 2, 0.6, true);
        }
        T.bots = v;
      }
      return;
    }
    case 'stones': {
      const was = T.stones;
      if (v > was) {
        const hand = { x: h.x + 14, y: h.y + 2 };
        for (let i = was; i < v && i < 6; i++) {
          const st = INFINITY_STONES[i];
          s.addFx({ kind: 'stone', dur: 900, x: hand.x, y: hand.y, color: st.color });
          s.addFx({ kind: 'shock', dur: 500, x: hand.x, y: hand.y, r: 2, r2: 26, w: 2, color: st.color, color2: '#ffffff' });
          s.say(`${st.ko} Stone`, hand.x + 26, hand.y - 18, st.color, 11, 'INFINITY STONE', 1100);
          s.sparks(hand.x, hand.y, [st.color, '#ffffff'], 14, 100);
          await s.wait(260);
          T.stones = i + 1;
        }
        if (v >= 6 && was < 6) {
          s.screenFlash('rgba(255,240,180,0.6)', 260);
          s.addFx({ kind: 'rays', dur: 1200, x: h.x + 12, y: h.y, r: 120, color: '#ffe066', seed: 0.7 });
          for (let i = 0; i < 6; i++) s.fx.push({ kind: 'shock', t0: s.now() + i * 70, dur: 650, x: h.x + 12, y: h.y, r: 4, r2: 60 + i * 14, w: 2, color: STONE_COLS[i], color2: '#ffffff' });
          s.say('ALL SIX STONES', h.x + 20, h.y - 54, '#ffe066', 13, 'INFINITY', 1300);
          await s.wait(420);
        }
      } else if (v < was) {
        // the gauntlet has spent them: smoke curls from the empty sockets
        T.stones = v;
        for (let i = 0; i < (s.reduceMotion ? 4 : 18); i++) s.particles.push({ x: h.x + 14 + rnd(-4, 4), y: h.y + rnd(-4, 4), vx: rnd(-6, 6), vy: -rnd(10, 30), life: 1.1, max: 1.1, color: ['#868e96', '#495057', '#adb5bd'][i % 3], size: 2, grav: 0 });
      }
      return;
    }
    case 'variants': {
      const was = T.variants;
      if (v > was) {
        for (let i = was; i < v && i < VARIANT_SLOTS.length; i++) {
          const p = variantFeet(s, i);
          s.addFx({ kind: 'portal', dur: 700, x: p.x, y: p.y - 18, r: 22, color: KANG });
          s.addFx({ kind: 'clock', dur: 700, x: p.x, y: p.y - 18, r: 12, a: 3, color: KANG, color2: '#c3fae8' });
          await s.wait(260);
          T.variants = i + 1;
          s.burst(p.x, p.y - 18, [KANG, '#c3fae8', '#ffffff'], 14, 70, 0, 1, 0.6, true, 'plus');
        }
        s.say(`KANG ×${v}`, s.hero.x, s.hero.y - 70, KANG, 11, 'COUNCIL', 1000);
        await s.wait(160);
      } else T.variants = v;
      return;
    }
    case 'terror': {
      const on = v > 0;
      const was = T.terror;
      T.terror = on;
      if (on && !was) {
        s.addFx({ kind: 'eyes', dur: 1200, x: c.x, y: c.y - c.h / 2 - 18, r: 16 });
        s.addFx({ kind: 'tint', dur: 900, x: 0, y: 0, color: '#10002b', w: 0.4 });
        s.say('TERROR', c.x, c.y - c.h / 2 - 30, '#c77dff', 13, '공포', 1000);
        if (s.monster) s.monster.shakeUntil = s.now() + 800;
        await s.wait(520);
      }
      return;
    }
    case 'mark': {
      const on = v > 0;
      const was = T.mark;
      T.mark = on;
      if (on && !was) {
        s.addFx({ kind: 'reticle', dur: 700, x: c.x, y: c.y });
        s.say('ANALYZED', c.x, c.y - c.h / 2 - 22, '#ff6b6b', 11, 'J.A.R.V.I.S', 1100);
        await s.wait(300);
      }
      return;
    }
    case 'drain': {
      T.drain = v > 0;
      return;
    }
    case 'freeze': {
      s.addFx({ kind: 'eyes', dur: 800, x: c.x, y: c.y - c.h / 2 - 18, r: 16 });
      s.say('공포에 얼어붙음', c.x, c.y - c.h / 2 - 28, '#c77dff', 11, 'FEAR', 1000);
      if (s.monster) s.monster.shakeUntil = s.now() + 700;
      s.burst(c.x, c.y, ['#240046', '#9d4edd', '#e0aaff'], 14, 50, -10, 2, 0.7);
      await s.wait(560);
      return;
    }
    case 'snap':
      T.snap = v;
      return;
    case 'rewind':
      return;
  }
}

/** Doombot lasers, Kang variants' shots and the Doombots' self-destruct. */
export async function playFollowUp(s: BattleScene, ev: FollowEv, onHit: () => void) {
  const c = s.monsterCenter();
  const tx = c.x + rnd(-8, 8);
  const ty = c.y + rnd(-10, 10);
  if (ev.kind === 'bot') {
    const p = botFeet(s, ev.hitIndex);
    const gx = p.x + 8;
    const gy = p.y - 22;
    s.addFx({ kind: 'laser', dur: 300, x: gx, y: gy, x2: tx, y2: ty, w: 3, color: BOT_GLOW, color2: '#ffffff' });
    await s.wait(90);
    s.addFx({ kind: 'glow', dur: 260, x: tx, y: ty, r: 20, color: BOT_GLOW });
    s.sparks(tx, ty, [BOT_GLOW, '#ffffff'], 10, 120);
    s.monsterHit(ev.crit, ev.mHp <= 0);
    onHit();
    s.text(String(ev.dmg), tx + ev.hitIndex * 8, c.y - c.h / 2, ev.crit ? '#ffe066' : BOT_GLOW, ev.crit ? 14 : 11, 'DOOMBOT');
    await s.wait(150);
    return;
  }
  if (ev.kind === 'variant') {
    const p = variantFeet(s, ev.hitIndex);
    const gx = p.x + 10;
    const gy = p.y - 22;
    s.addFx({ kind: 'shock', dur: 300, x: gx, y: gy, r: 2, r2: 9, w: 1, color: KANG, color2: '#ffffff' });
    s.addFx({ kind: 'proj', dur: 200, x: gx, y: gy, x2: tx, y2: ty, r: 3, color: KANG, color2: '#ffffff', seed: 3 });
    await s.wait(190);
    s.addFx({ kind: 'clock', dur: 360, x: tx, y: ty, r: 10, a: 3, color: KANG, color2: '#c3fae8' });
    s.sparks(tx, ty, [KANG, '#ffffff'], 8, 110);
    s.monsterHit(ev.crit, ev.mHp <= 0);
    onHit();
    s.text(String(ev.dmg), tx + ev.hitIndex * 8, c.y - c.h / 2, ev.crit ? '#ffe066' : KANG, ev.crit ? 14 : 11, 'KANG');
    await s.wait(110);
    return;
  }
  // botBlast: the last Doombot in line rockets in and explodes
  const i = Math.max(0, s.trait.bots - 1);
  const p = botFeet(s, i);
  s.trait.bots = i;
  s.addFx({ kind: 'botdive', dur: 420, x: p.x, y: p.y - 16, x2: c.x, y2: c.y });
  await s.wait(400);
  s.screenFlash('rgba(255,236,170,0.7)', 200);
  s.addFx({ kind: 'glow', dur: 600, x: c.x, y: c.y, r: 60, color: '#ffe066' });
  for (let k = 0; k < 3; k++) s.fx.push({ kind: 'shock', t0: s.now() + k * 70, dur: 560, x: c.x, y: c.y, r: 4, r2: 60 + k * 18, w: 4 - k, color: k % 2 ? BOT_GLOW : '#ffe066', color2: '#ffffff' });
  s.burst(c.x, c.y, ['#ffe066', '#ff922b', '#e03131', '#ced4da', BOT_GLOW], 40, 200, 80, 2, 0.9, true, 'spark', 1.5);
  s.shake(380, 6);
  s.monsterHit(ev.crit, ev.mHp <= 0);
  onHit();
  s.text(String(ev.dmg), c.x + ev.hitIndex * 10, c.y - c.h / 2 - 4, '#ffe066', ev.crit ? 18 : 15, 'DOOMBOT BOOM');
  await s.wait(260);
}

/** A Doombot throws itself in front of the attack (instead of the hero getting hit). */
export async function playBotBlock(s: BattleScene) {
  const i = Math.max(0, s.trait.bots - 1);
  const p = botFeet(s, i);
  s.trait.bots = i;
  const h = s.heroCenter();
  const bx = h.x + 20;
  s.addFx({ kind: 'botdive', dur: 220, x: p.x, y: p.y - 16, x2: bx, y2: h.y });
  await s.wait(200);
  s.addFx({ kind: 'glow', dur: 400, x: bx, y: h.y, r: 34, color: '#ffe066' });
  s.burst(bx, h.y, ['#ffe066', '#ff922b', '#868e96', '#ced4da'], 30, 140, 120, 2, 0.8, true);
  s.addFx({ kind: 'shock', dur: 420, x: bx, y: h.y, r: 3, r2: 36, w: 3, color: '#ffe066', color2: '#ffffff' });
  s.shake(220, 4);
  s.say('DOOMBOT!', bx, h.y - 30, BOT_GLOW, 12, '대신 막음', 1000);
  await s.wait(260);
}

/** Kang already saw this attack coming: an afterimage takes it. */
export async function playForesight(s: BattleScene) {
  const h = s.heroCenter();
  s.addFx({ kind: 'clone', dur: 420, x: s.hero.x + 4, y: s.hero.y, color: KANG, sprite: 'hero_time' });
  s.addFx({ kind: 'clock', dur: 600, x: h.x, y: h.y - 4, r: 20, a: 4, color: KANG, color2: '#c3fae8' });
  s.say('FORESIGHT', h.x, h.y - 36, KANG, 11, '예지', 1000);
  await s.tween(200, (k) => (s.hero.offX = -Math.sin(k * Math.PI) * 18));
}
