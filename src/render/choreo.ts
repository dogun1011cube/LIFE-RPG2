import type { BattleEvent } from '../game/battle';
import type { BattleScene } from './BattleScene';
import type { Shot } from './camera';
import { easeInOut, easeOut, easeSnap } from './camera';
import { VH, VW } from './backgrounds';
import { blur, cut, focus, handheld, move, orbit, panels, rnd, roll, script, smear, speedLines, split, vignette, whip } from './camKit';

// ─────────────────────────────────────────────────────────────
// Per-skill choreography: every skill of every character has its own
// shot list — when the camera cuts, which side it shoots from, how it
// tilts, rolls, orbits and punches — plus extra pixel effects (sparks,
// slashes, shockwave rings, pillars, lightning, magic circles, smoke,
// star glints) layered on the hand-drawn animation in BattleScene /
// heroFx. Timings follow those animations (ms at ×1; the scene clock
// shortens them at higher battle speeds and freezes them in hit-stops).
//
// Camera calls do nothing when the camera is off (setting / reduced
// motion); the pixel effects always play.
// ─────────────────────────────────────────────────────────────

type Hit = Extract<BattleEvent, { k: 'pAttack' }>;
type Pt = { x: number; y: number };

export interface K {
  /** Hero centre, hero's hand, hero's feet (y). */
  h: Pt;
  hand: Pt;
  hf: number;
  /** Monster centre / size, its feet (y), the top of its head (y). */
  c: { x: number; y: number; w: number; h: number };
  gy: number;
  top: number;
  col: string;
  col2: string;
  ult: boolean;
  hits?: number;
}

export interface Choreo {
  /** The cast (after the generic name pop-up / cut-in has started). */
  cast?(s: BattleScene, k: K): void;
  /** The start of hit `n`. */
  hit?(s: BattleScene, k: K, n: number, ev: Hit): void;
  /** How hit `n` lands on camera: a shot to cut to, 'keep' to stay on the current framing, or nothing for the generic snap-in. */
  impact?(s: BattleScene, k: K, n: number, lvl: number, ev: Hit): Shot | 'keep' | void;
  /** Extra pixel effects as hit `n` lands. */
  vfx?(s: BattleScene, k: K, n: number, lvl: number, ev: Hit): void;
  /** Let the generic director ride projectiles of this skill (default true). */
  ride?: boolean;
}

// ── framing helpers ─────────────────────────────────────────
const at = (x: number, y: number, zoom = 1.5, rot = 0, flip = 1): Shot => ({
  x,
  y,
  zoom,
  rot,
  flip,
});
const onHero = (k: K, zoom: number, rot = 0, dx = 0, dy = 0, flip = 1) => at(k.h.x + dx, k.h.y + dy, zoom, rot, flip);
const onMon = (k: K, zoom: number, rot = 0, dx = 0, dy = 0, flip = 1) => at(k.c.x + dx, k.c.y + dy, zoom, rot, flip);
const two = (k: K, zoom = 1.25, rot = 0, flip = 1) => at((k.h.x + k.c.x) / 2, (k.h.y + k.c.y) / 2 - 4, zoom, rot, flip);
/** Low angle: down at the feet, tilted up. */
const low = (x: number, k: K, zoom = 2, rot = -0.08, flip = 1) => at(x, k.gy - 46 / zoom, zoom, rot, flip);
/** High angle: up in the sky above `x`. */
const sky = (x: number, zoom = 2, rot = 0, flip = 1) => at(x, 34, zoom, rot, flip);
const WIDE_SHOT = at(VW / 2, VH / 2, 1, 0, 1);

/** Alternating dutch angles for a run of hits. */
const tiltOf = (n: number, a = 0.1) => (n % 2 ? a : -a) * (1 + (n % 3) * 0.25);

/** A set of hits that each land from a different side / height / tilt (jump cuts). */
function jumpCut(s: BattleScene, k: K, n: number, zooms = [2, 2.5, 2, 3]) {
  const z = zooms[n % zooms.length];
  const flip = n % 3 === 1 ? -1 : 1;
  cut(s, onMon(k, z, tiltOf(n, 0.11), rnd(-14, 14), rnd(-10, 8), flip));
}

/** Pixel effects at the monster. */
const fxAt = (s: BattleScene, k: K) => ({
  spark: (col = k.col, sc = 1, d = 0) =>
    s.vfx('spark', k.c.x + rnd(-10, 10), k.c.y + rnd(-10, 10), col, sc, 0, {
      delay: d,
    }),
  slash: (rot: number, col = k.col, sc = 1.25, d = 0) => s.vfx('slash', k.c.x, k.c.y, col, sc, rot, { delay: d }),
  boom: (col = k.col, sc = 1, d = 0, ox = 0, oy = 0) => s.vfx('boom', k.c.x + ox, k.c.y + oy, col, sc, 0, { delay: d }),
  burst: (col = k.col, sc = 1, d = 0) => s.vfx('burst', k.c.x, k.c.y, col, sc, 0, { delay: d }),
  ring: (col = k.col, sc = 1, d = 0) => s.vfx('ring', k.c.x, k.c.y, col, sc, 0, { delay: d }),
  /** A shockwave laid flat on the ground under the monster. */
  floor: (col = k.col, sc = 1.2, d = 0) => s.vfx('ring', k.c.x, k.gy, col, sc, 0, { delay: d, sy: 0.32, back: true }),
  pillar: (col = k.col, sc = 1, d = 0, ox = 0) => s.vfx('pillar', k.c.x + ox, k.gy + 2, col, sc, 0, { delay: d }),
  bolt: (col = k.col, sc = 1, d = 0, ox = 0, y = k.c.y + 10) => s.vfx('bolt', k.c.x + ox, y, col, sc, 0, { delay: d }),
  rune: (col = k.col, sc = 1, d = 0, y = k.c.y) => s.vfx('rune', k.c.x, y, col, sc, 0, { delay: d }),
  /** A magic circle on the ground under the monster. */
  runeFloor: (col = k.col, sc = 1.1, d = 0) => s.vfx('rune', k.c.x, k.gy, col, sc, 0, { delay: d, sy: 0.32, back: true }),
  smoke: (col = k.col, sc = 1, d = 0, ox = 0, oy = 0) => s.vfx('smoke', k.c.x + ox, k.c.y + oy, col, sc, 0, { delay: d }),
  flare: (col = '#ffffff', sc = 1, d = 0, ox = 0, oy = 0) => s.vfx('flare', k.c.x + ox, k.c.y + oy, col, sc, 0, { delay: d }),
});

/** Pixel effects at the hero. */
const fxHero = (s: BattleScene, k: K) => ({
  runeFloor: (col = k.col, sc = 0.8, d = 0) =>
    s.vfx('rune', k.h.x, k.hf - 1, col, sc, 0, {
      delay: d,
      sy: 0.32,
      back: true,
    }),
  rune: (col = k.col, sc = 0.5, d = 0) => s.vfx('rune', k.hand.x + 8, k.hand.y, col, sc, 0, { delay: d }),
  flare: (col = '#ffffff', sc = 1, d = 0, ox = 0, oy = 0) => s.vfx('flare', k.h.x + ox, k.h.y + oy, col, sc, 0, { delay: d }),
  handFlare: (col = '#ffffff', sc = 0.8, d = 0) => s.vfx('flare', k.hand.x, k.hand.y, col, sc, 0, { delay: d }),
  ring: (col = k.col, sc = 0.8, d = 0) => s.vfx('ring', k.h.x, k.h.y, col, sc, 0, { delay: d }),
  floor: (col = k.col, sc = 0.9, d = 0) =>
    s.vfx('ring', k.h.x, k.hf - 1, col, sc, 0, {
      delay: d,
      sy: 0.32,
      back: true,
    }),
  pillar: (col = k.col, sc = 0.8, d = 0) => s.vfx('pillar', k.h.x, k.hf + 2, col, sc, 0, { delay: d }),
});

/** A skill's eye glint as it starts. */
function glint(s: BattleScene, k: K, col = '#ffffff') {
  fxHero(s, k).flare(col, 0.7, 0, 3, -9);
}

/** The big landing of a heavy blow: burst + rings + glints. */
function bigLand(s: BattleScene, k: K, col = k.col, col2 = k.col2) {
  const f = fxAt(s, k);
  f.burst(col, 1.2);
  f.ring(col2, 1.3, 40);
  f.floor(col, 1.6, 20);
  f.flare('#ffffff', 1.2, 30, rnd(-20, -10), rnd(-16, -6));
  f.flare(col2, 0.9, 110, rnd(10, 22), rnd(0, 12));
}

// ══════════════════════════════════════════════════════════════
// Class skills
// ══════════════════════════════════════════════════════════════

export const CHOREO: Record<string, Choreo> = {
  // ── Swordsman ──────────────────────────────────────────────
  slash: {
    cast(s, k) {
      cut(s, onHero(k, 2.5, -0.07, 6, -6));
      glint(s, k);
      focus(s, k.h.x, k.h.y - 6, k.col, 260, 22, 40);
    },
    hit(s, k) {
      // ride the dash, then swing round so the cut is seen from behind the monster
      s.cam.follow(() => ({ x: s.hero.x + s.hero.offX + 40, y: s.hero.y - 30 }), 18, 2, 0.06);
      speedLines(s, 1, k.col, 280);
      script(s, [[130, () => orbit(s, onMon(k, 2, 0.05, 18), 120)]]);
    },
    impact: (s, k) => onMon(k, 2.5, -0.11, -6, 0, 1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.slash(-0.5, k.col, 1.5);
      f.ring(k.col2, 0.7, 30);
      f.flare('#ffffff', 0.9, 20, 18, -14);
    },
  },
  gravity: {
    cast(s, k) {
      cut(s, low(k.h.x + 8, k, 2, 0.07));
      fxHero(s, k).runeFloor(k.col, 0.9);
    },
    hit(s, k) {
      // follow the leap from below, then look straight down from the top of it
      s.cam.follow(
        () => ({
          x: s.hero.x + s.hero.offX + 26,
          y: s.hero.y + s.hero.offY - 40,
        }),
        14,
        2,
        0.08,
      );
      script(s, [[310, () => cut(s, at(k.c.x - 10, k.c.y - 34, 2.5, -0.1))]]);
    },
    impact: (s, k) => low(k.c.x - 8, k, 2.5, 0.12),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.floor(k.col, 1.8);
      f.boom(k.col, 1.1, 0, 0, 10);
      f.smoke('#ced4da', 1.1, 60, -18, 18);
      f.smoke('#ced4da', 1, 90, 20, 18);
    },
  },
  cleave: {
    cast(s, k) {
      move(s, two(k, 1.5, -0.04), 200, easeSnap);
    },
    hit(s, k, n) {
      if (n === 0) {
        s.cam.follow(() => ({ x: s.hero.x + s.hero.offX + 40, y: s.hero.y - 30 }), 18, 2, -0.05);
        speedLines(s, 1, k.col, 240);
      }
    },
    impact(s, k, n) {
      // three cuts from three sides: front-left, the reverse shot, and a crash-in from straight on
      const shots = [onMon(k, 2, -0.12, -8), onMon(k, 2.5, 0.14, 10, -4, -1), onMon(k, 3, 0, 0, -2)];
      if (n === 1) smear(s, -12, 0, 160);
      return shots[n % 3];
    },
    vfx(s, k, n) {
      const f = fxAt(s, k);
      if (n % 3 === 2) {
        f.slash(-0.6, '#ffd43b', 1.6);
        f.slash(-0.6 + Math.PI * 0.55, k.col, 1.4, 30);
        f.ring('#ffd43b', 0.9, 40);
      } else f.slash(n % 2 ? 2.4 : -0.4, k.col, 1.3);
      f.spark('#ffffff', 1, 20);
    },
  },
  insight: {
    hit(s, k) {
      // 일섬: three panels freeze the moment — the eyes, the hand on the hilt, the target — then it is already over
      panels(
        s,
        'three',
        [
          { wx: k.h.x + 2, wy: k.h.y - 8, zoom: 3, rot: -0.06, dx: 4 },
          { wx: k.hand.x, wy: k.hand.y + 2, zoom: 2, rot: 0.05, dy: -3 },
          { wx: k.c.x, wy: k.c.y - 4, zoom: 2.5, rot: 0.08, dx: -4 },
        ],
        k.col,
        420,
      );
      script(s, [
        [400, () => (cut(s, onMon(k, 2, 0, 34, -2, -1)), speedLines(s, 1, k.col, 300))],
        [560, () => move(s, onMon(k, 2.5, -0.06, 0, -6, -1), 360, easeOut)],
      ]);
    },
    impact(s, k) {
      // the cut lands: the whole frame barrels round once and settles on the halves
      roll(s, onMon(k, 2.5, 0.04, -4, 0, 1), 460, 1, easeOut);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.slash(0.02, k.col, 2.2);
      f.burst(k.col, 1.2, 20);
      f.ring('#ffffff', 1.4, 60);
      for (let i = 0; i < 3; i++) f.flare('#ffffff', 1, 60 + i * 70, -40 + i * 40, -4 + i * 3);
    },
  },

  // ── Mage ───────────────────────────────────────────────────
  orb: {
    cast(s, k) {
      cut(s, at(k.hand.x + 6, k.hand.y - 2, 2.5, -0.05));
      fxHero(s, k).runeFloor(k.col, 0.7);
      fxHero(s, k).rune(k.col, 0.45);
    },
    hit(s, k) {
      whip(s, onMon(k, 2, 0.06, -30), 260, k.col);
    },
    impact: (s, k) => onMon(k, 2, 0.1, 6, 0, -1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.ring(k.col, 0.8);
      f.spark('#ffffff', 1.2, 20);
    },
    ride: false,
  },
  formula: {
    cast(s, k) {
      cut(s, at(k.h.x + 8, k.h.y - 22, 2, 0.06));
      fxHero(s, k).runeFloor(k.col, 0.9);
    },
    hit(s, k) {
      // circle the glyph as it fills, then come back round for the blast
      fxAt(s, k).rune(k.col, 0.85);
      cut(s, onMon(k, 2, -0.06, -24));
      script(s, [[60, () => orbit(s, onMon(k, 2, 0.06, 20), 380)]]);
    },
    impact: (s, k) => onMon(k, 2.5, 0.09, 0, 0, 1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.burst(k.col);
      f.ring(k.col2, 1.1, 40);
    },
  },
  chain: {
    cast(s, k) {
      move(s, two(k, 1.5, 0.06), 220, easeSnap);
      fxHero(s, k).runeFloor(k.col, 0.8);
    },
    hit(s, k, n) {
      if (n === 0) cut(s, at(k.hand.x + 10, k.hand.y, 2.5, -0.1));
      else if (n === 1) cut(s, at(k.c.x + 10, k.c.y - 34, 2, 0.13));
      else cut(s, low(k.c.x - 16, k, 2.5, -0.13, -1));
    },
    impact(s, k, n) {
      if (n === 0) {
        whip(s, onMon(k, 2, 0.08, -8), 120, k.col);
        return 'keep';
      }
      return 'keep';
    },
    vfx(s, k, n) {
      const f = fxAt(s, k);
      f.bolt(k.col, 0.9, 0, rnd(-14, 14));
      f.spark('#ffffff', 1, 30);
      if (n >= 2) f.ring(k.col, 1, 40);
    },
  },
  nova: {
    cast(s, k) {
      // the generic ult crash zoom, then a slow orbit round the gathering light
      script(s, [
        [520, () => orbit(s, onHero(k, 2, 0.05, 10), 520)],
        [1050, () => whip(s, onMon(k, 1.5, 0, 0, -16), 180, k.col)],
      ]);
      fxHero(s, k).runeFloor(k.col, 1.1);
    },
    hit(s, k) {
      fxAt(s, k).rune(k.col, 1.4);
      fxAt(s, k).runeFloor(k.col2, 1.4);
      cut(s, at(k.c.x, k.c.y - 24, 1.5, 0));
      script(s, [[40, () => move(s, onMon(k, 2.5, 0.03), 500, easeInOut)]]);
      handheld(s, 3, 600);
    },
    impact(s, k) {
      // the world spins with the explosion
      roll(s, onMon(k, 1.25, 0, 0, -4), 760, 1, easeOut);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.burst('#fff3bf', 1.6);
      f.ring(k.col, 1.5, 30);
      f.ring('#ffffff', 1.9, 140);
      for (let i = 0; i < 4; i++) f.flare('#ffffff', 1.1, 40 + i * 60, Math.cos(i * 1.6) * 40, Math.sin(i * 1.6) * 26);
    },
  },

  // ── Pyromancer ─────────────────────────────────────────────
  fire: {
    cast(s, k) {
      cut(s, at(k.hand.x + 4, k.hand.y + 6, 2.5, 0.07));
      fxHero(s, k).handFlare('#ffe066', 0.8);
      fxHero(s, k).runeFloor(k.col, 0.7);
    },
    hit(s, k) {
      s.cam.follow(() => ({ x: k.c.x - 30, y: k.c.y }), 9, 2, -0.06);
      speedLines(s, 1, k.col, 320);
    },
    impact: (s, k) => onMon(k, 2, 0.11, -6),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.boom(k.col);
      f.ring('#ffe066', 0.7, 30);
    },
    ride: false,
  },
  firepillar: {
    cast(s, k) {
      cut(s, low(k.h.x + 10, k, 2, 0.06));
      fxHero(s, k).runeFloor('#ff4500', 0.8);
    },
    hit(s, k) {
      // flat on the ground at the target's feet, then tilting up the pillar as it erupts
      fxAt(s, k).runeFloor('#ff4500', 1);
      cut(s, low(k.c.x, k, 2.5, -0.09));
      fxAt(s, k).pillar(k.col, 1.15, 260);
      script(s, [[260, () => (move(s, at(k.c.x, k.c.y - 40, 1.5, 0.06), 320, easeOut), handheld(s, 4, 700))]]);
    },
    impact: (s, k) => at(k.c.x, k.c.y - 18, 2, 0.05),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.boom(k.col, 1.1);
      f.floor('#ffe066', 1.4, 20);
    },
  },
  blaze: {
    cast(s, k) {
      move(s, onHero(k, 2, -0.05, 14), 220, easeSnap);
    },
    hit(s, k, n) {
      if (n === 0) {
        cut(s, onMon(k, 2, 0.04));
        move(s, onMon(k, 2.5, -0.03), 400, easeInOut);
        handheld(s, 3, 500);
      } else {
        // a cut on every detonation
        for (let i = 0; i < 4; i++) {
          const z = [2, 3, 2.5, 2][i];
          script(s, [[i * 90, () => cut(s, onMon(k, z, tiltOf(i, 0.12), rnd(-16, 16), rnd(-12, 10), i === 2 ? -1 : 1))]]);
          fxAt(s, k).boom(i % 2 ? '#ffe066' : k.col, 0.8, i * 90, rnd(-0.4, 0.4) * k.c.w, rnd(-0.35, 0.35) * k.c.h);
        }
      }
    },
    impact: (s, k, n) => (n === 0 ? onMon(k, 2, 0.1, 0, 0, -1) : at(k.c.x - 20, k.c.y - 6, 1.25, 0)),
    vfx(s, k, n) {
      const f = fxAt(s, k);
      if (n === 0) f.boom(k.col, 1.2);
      else f.burst(k.col, 1.1);
      f.ring('#ffd43b', 1, 30);
    },
  },
  meteor: {
    hit(s, k) {
      // look up to where it comes from, ride it down, then watch it land from the ground
      cut(s, sky(k.c.x + 90, 2, 0.08));
      script(s, [[460, () => cut(s, low(k.c.x - 24, k, 2, -0.11, -1))]]);
    },
    impact(s, k) {
      cut(s, onMon(k, 2, 0.16, 0, 0, 1));
      move(s, at(VW / 2, VH / 2 - 4, 1, 0), 700, easeOut);
      handheld(s, 5, 900);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.pillar(k.col, 1.3);
      f.boom(k.col, 1.5, 0);
      f.boom('#ffe066', 1.2, 120, -30, 10);
      f.boom(k.col, 1.1, 200, 34, 12);
      f.floor('#ffe066', 2, 20);
      f.floor(k.col, 2.6, 140);
      f.burst('#fff3bf', 1.2, 40);
    },
  },

  // ── Toxicologist ───────────────────────────────────────────
  poison: {
    cast(s, k) {
      cut(s, at(k.hand.x + 2, k.hand.y, 2.5, 0.06));
      fxHero(s, k).handFlare(k.col, 0.6);
    },
    hit(s, k) {
      whip(s, onMon(k, 2, -0.05, -20), 180, k.col);
    },
    impact: (s, k) => onMon(k, 2, -0.09, 4),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.smoke(k.col, 0.8);
      f.spark(k.col2, 1, 20);
    },
    ride: false,
  },
  venom: {
    ride: false,
    cast(s, k) {
      move(s, onHero(k, 2, 0.05, 6), 220, easeSnap);
    },
    hit(s, k) {
      // up where the glob drops from, then down with it
      cut(s, at(k.c.x + 4, k.top - 34, 2, 0.06));
      move(s, onMon(k, 2, -0.04), 280, (q) => q * q);
    },
    impact: (s, k) => low(k.c.x + 8, k, 2.5, 0.1, -1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.boom(k.col, 1);
      f.smoke(k.col, 1.1, 40, -12, 6);
      f.smoke(k.col2, 1, 90, 14, 4);
    },
  },
  mist: {
    cast(s, k) {
      move(s, onHero(k, 1.5, 0.07, 20), 260, easeOut);
    },
    hit(s, k) {
      // a slow, sick sway round the cloud
      cut(s, onMon(k, 1.5, 0.1, -10));
      orbit(s, onMon(k, 2, -0.1, 10), 700);
      handheld(s, 4, 1000);
      const f = fxAt(s, k);
      for (let i = 0; i < 3; i++) f.smoke(i % 2 ? k.col2 : k.col, 1.1, i * 120, (i - 1) * 22, 10 - i * 4);
    },
    impact: () => 'keep',
    vfx(s, k) {
      fxAt(s, k).spark(k.col2, 1, 0);
    },
  },
  plague: {
    hit(s, k, n) {
      if (n === 0) {
        // under the grinning skull, turning slowly as the cloud swells
        cut(s, at(k.c.x - 6, k.top - 12, 2.5, -0.11));
        move(s, at(k.c.x + 6, k.top - 4, 2, 0.12), 520, easeInOut);
        handheld(s, 3, 600);
        fxAt(s, k).smoke(k.col, 1.4, 120, 0, 8);
      } else {
        for (let i = 0; i < 5; i++) {
          script(s, [[i * 80, () => cut(s, onMon(k, [2, 2.5, 3, 2.5, 2][i], tiltOf(i, 0.13), rnd(-18, 18), rnd(-12, 10), i % 2 ? -1 : 1))]]);
          fxAt(s, k).smoke(i % 2 ? k.col2 : k.col, 0.7, i * 80, rnd(-0.5, 0.5) * k.c.w, rnd(-0.4, 0.4) * k.c.h);
        }
      }
    },
    impact(s, k, n) {
      if (n === 0) {
        cut(s, onMon(k, 2.5, 0.08));
        move(s, two(k, 1.25, -0.03), 600, easeOut);
        split(s, 4, 320);
        return 'keep';
      }
      return onMon(k, 2, 0.1, 0, 0, -1);
    },
    vfx(s, k, n) {
      const f = fxAt(s, k);
      if (n === 0) {
        f.burst(k.col, 1.2);
        f.ring(k.col2, 1.4, 40);
        f.smoke(k.col2, 1.3, 80, -26, 4);
        f.smoke(k.col, 1.3, 120, 26, 2);
      } else f.ring(k.col, 1, 0);
    },
  },

  // ── Cleric ─────────────────────────────────────────────────
  holy: {
    cast(s, k) {
      cut(s, at(k.h.x + 6, k.h.y - 24, 2, 0.04));
      fxHero(s, k).flare('#fff3bf', 1, 0, 0, -30);
    },
    impact: (s, k) => onMon(k, 2, 0.07, -4),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.flare('#ffffff', 1.3);
      f.ring(k.col, 0.8, 20);
    },
  },
  holypillar: {
    cast(s, k) {
      cut(s, at(k.h.x, k.h.y - 20, 2, -0.05));
      fxHero(s, k).runeFloor('#ffd43b', 0.8);
    },
    hit(s, k) {
      // from straight above down the beam, then from the ground up it
      fxAt(s, k).runeFloor('#ffd43b', 1);
      cut(s, sky(k.c.x, 2, 0.05));
      fxAt(s, k).pillar('#fff3bf', 1.15, 200);
      script(s, [[200, () => move(s, onMon(k, 2.5, -0.04), 140, easeSnap)]]);
    },
    impact: (s, k) => low(k.c.x, k, 2, 0.08),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.flare('#ffffff', 1.4);
      f.floor('#ffe066', 1.5, 20);
    },
  },
  heal: {
    cast(s, k) {
      // a slow circle round the hero in the light
      cut(s, at(k.h.x, k.h.y - 16, 2, 0));
      orbit(s, at(k.h.x, k.h.y - 10, 2, 0.04), 520);
      script(s, [[560, () => orbit(s, at(k.h.x + 10, k.h.y - 6, 1.5, 0), 420)]]);
      const f = fxHero(s, k);
      f.runeFloor(k.col, 1);
      f.pillar('#d3f9d8', 0.8, 120);
      f.flare('#ffffff', 0.9, 200, -12, -20);
      f.flare('#ffffff', 0.8, 320, 14, -6);
    },
  },
  judge: {
    hit(s, k) {
      // up into the opening sky, ride the blade down, the ground answers from below
      cut(s, sky(k.c.x, 2, -0.05));
      script(s, [[380, () => cut(s, low(k.c.x + 10, k, 2, 0.1, -1))]]);
      fxAt(s, k).runeFloor('#ffd43b', 1.3);
    },
    impact(s, k) {
      roll(s, onMon(k, 1.5, 0, 0, -10), 640, 1, easeOut);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.pillar('#fff3bf', 1.4);
      f.burst('#ffe066', 1.3, 20);
      f.floor('#ffffff', 2, 40);
      for (let i = 0; i < 3; i++) f.flare('#ffffff', 1.1, 60 + i * 80, (i - 1) * 34, -20 + i * 8);
    },
  },

  // ══════════════════════════════════════════════════════════════
  // Evolved ultimates
  // ══════════════════════════════════════════════════════════════
  sw_evo: {
    ride: false,
    cast(s, k) {
      script(s, [[760, () => orbit(s, onHero(k, 2, 0.06, 6, -6), 520)]]);
      fxHero(s, k).runeFloor(k.col, 1.1);
    },
    hit(s, k, n, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 7) - 1;
      if (n === 0) cut(s, at(k.c.x, 40, 1.5, 0.05));
      if (lastHit) {
        // the giant blade: up to the sky, three panels, then the fall
        cut(s, sky(k.c.x, 2, 0.04));
        script(s, [
          [
            220,
            () =>
              panels(
                s,
                'three',
                [
                  { wx: k.h.x, wy: k.h.y - 34, zoom: 3, rot: -0.07 },
                  { wx: k.c.x, wy: 40, zoom: 2, rot: 0.04, dy: 8 },
                  { wx: k.c.x, wy: k.c.y, zoom: 2.5, rot: 0.08 },
                ],
                k.col,
                280,
              ),
          ],
        ]);
      }
    },
    impact(s, k, n, lvl, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 7) - 1;
      if (lastHit) {
        roll(s, onMon(k, 2, 0, 0, -4), 520, 1, easeOut);
        return 'keep';
      }
      // a storm of swords: every hit from a new side
      smear(s, n % 2 ? 12 : -12, 0, 140);
      return onMon(k, [2, 2.5, 2, 3, 2.5, 2][n % 6], tiltOf(n, 0.12), rnd(-12, 12), rnd(-8, 6), n % 2 ? -1 : 1);
    },
    vfx(s, k, n, lvl, ev) {
      const f = fxAt(s, k);
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 7) - 1;
      if (lastHit) {
        f.pillar('#fff3bf', 1.4);
        bigLand(s, k);
      } else {
        f.slash(rnd(-3, 3), n % 2 ? k.col2 : k.col, 1.2);
        f.spark('#ffffff', 1, 20);
      }
    },
  },
  mg_evo: {
    cast(s, k) {
      script(s, [[760, () => orbit(s, onHero(k, 2, -0.05, 6), 520)]]);
      fxHero(s, k).runeFloor(k.col, 1.2);
    },
    hit(s, k) {
      // the three circles light, the camera circles them, then cuts with the storm
      const f = fxAt(s, k);
      f.runeFloor(k.col, 1.5);
      f.rune(k.col2, 1.1);
      f.rune(k.col, 1.2, 80, k.c.y - 60);
      cut(s, at(k.c.x, k.c.y - 24, 1.25, 0.04));
      orbit(s, at(k.c.x, k.c.y - 18, 1.5, -0.05), 560);
      for (let i = 0; i < 8; i++) f.bolt(i % 2 ? k.col2 : k.col, 0.85, 600 + i * 55, rnd(-30, 30));
      script(s, [
        [600, () => cut(s, onMon(k, 2, 0.12, -10, -6, 1))],
        [710, () => cut(s, onMon(k, 2.5, -0.13, 12, 4, -1))],
        [820, () => cut(s, at(k.c.x, k.c.y - 30, 2, 0.09))],
        [930, () => cut(s, low(k.c.x - 8, k, 2.5, -0.12))],
      ]);
    },
    impact(s, k) {
      roll(s, onMon(k, 1.25, 0, 0, -6), 700, 1, easeOut);
      split(s, 5, 420);
      return 'keep';
    },
    vfx(s, k) {
      bigLand(s, k);
    },
  },
  pf_evo: {
    cast(s, k) {
      script(s, [[760, () => roll(s, onHero(k, 2, 0, 6), 600, 1)]]);
      fxHero(s, k).runeFloor('#ff4500', 1.1);
    },
    hit(s, k) {
      // look up into the new star, push into it as it collapses
      fxAt(s, k).runeFloor('#ff4500', 1.5);
      cut(s, low(k.c.x - 6, k, 2, 0.09));
      handheld(s, 4, 1100);
      script(s, [
        [480, () => move(s, onMon(k, 3, -0.04, 0, -6), 600, easeInOut)],
        [1100, () => cut(s, WIDE_SHOT)],
      ]);
    },
    impact(s, k) {
      roll(s, at(VW / 2, VH / 2 - 6, 1.25, 0), 900, 1.5, easeOut);
      blur(s, k.c.x, k.c.y, 0.08, 480);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      for (const [i, ox] of [-40, 0, 40].entries()) f.pillar(i === 1 ? '#ffe066' : k.col, i === 1 ? 1.4 : 1, i * 60, ox);
      f.boom(k.col, 1.6, 0);
      f.boom('#ffe066', 1.2, 90, -40, 12);
      f.boom(k.col, 1.2, 160, 40, 12);
      bigLand(s, k, '#ffe066', k.col);
    },
  },
  px_evo: {
    cast(s, k) {
      script(s, [[760, () => orbit(s, onHero(k, 2, 0.07, 6), 520)]]);
    },
    hit(s, k, n) {
      if (n === 0) {
        cut(s, at(k.c.x - 8, k.top - 16, 2.5, -0.1));
        handheld(s, 4, 800);
        script(s, [[380, () => orbit(s, onMon(k, 2, 0.1, 10), 300)]]);
        const f = fxAt(s, k);
        for (let i = 0; i < 4; i++) f.smoke(i % 2 ? k.col2 : k.col, 1.2, 120 + i * 90, (i - 1.5) * 24, 10);
      } else {
        for (let i = 0; i < 4; i++) script(s, [[i * 120, () => jumpCut(s, k, i + 1)]]);
        for (let i = 0; i < 7; i++) fxAt(s, k).smoke(i % 2 ? k.col2 : k.col, 0.7, i * 70, rnd(-0.55, 0.55) * k.c.w, rnd(-0.45, 0.45) * k.c.h);
      }
    },
    impact(s, k, n) {
      if (n === 0) return onMon(k, 3, 0.1, 0, 0, 1);
      roll(s, two(k, 1.25, 0), 640, 1, easeOut);
      return 'keep';
    },
    vfx(s, k) {
      bigLand(s, k);
    },
  },
  cl_evo: {
    ride: false,
    cast(s, k) {
      script(s, [[760, () => orbit(s, at(k.h.x, k.h.y - 20, 2, 0.04), 520)]]);
      fxHero(s, k).runeFloor('#ffd43b', 1.1);
    },
    hit(s, k) {
      // five blades fall in a fan: a cut for every one, then the ground answers
      fxAt(s, k).runeFloor('#ffd43b', 1.6);
      cut(s, sky(k.c.x, 1.5, 0));
      for (let i = 0; i < 5; i++) {
        script(s, [[i * 140, () => cut(s, at(k.c.x + (i - 2) * 22, k.c.y - 20 - (i % 2) * 20, i % 2 ? 2.5 : 2, tiltOf(i, 0.1), i % 2 ? -1 : 1))]]);
        fxAt(s, k).pillar('#fff3bf', 0.75, 300 + i * 140, (i - 2) * 22);
      }
      script(s, [[820, () => cut(s, low(k.c.x, k, 2, 0.1))]]);
    },
    impact(s, k) {
      roll(s, onMon(k, 1.25, 0, 0, -12), 720, 1, easeOut);
      return 'keep';
    },
    vfx(s, k) {
      fxAt(s, k).pillar('#ffffff', 1.5);
      bigLand(s, k, '#ffe066', '#ffffff');
    },
  },
};

// ══════════════════════════════════════════════════════════════
// The chaos witch and her five forms
// ══════════════════════════════════════════════════════════════

/** The ~2.8 s build-up of a chaos skill, shot in each form's own way. */
export const CHARGE: Record<string, (s: BattleScene, k: K) => void> = {
  // Scarlet Witch: a spiral round her as the hex gathers
  cw(s, k) {
    cut(s, onHero(k, 2.5, -0.06, 4, -6));
    script(s, [
      [320, () => orbit(s, onHero(k, 2, 0.06, 8), 700)],
      [1250, () => roll(s, onHero(k, 1.5, 0, 20), 900, 1)],
      [2250, () => move(s, two(k, 1.25, -0.03), 500, easeInOut)],
      [2800, () => whip(s, onMon(k, 1.5, 0.04, -20), 200, k.col)],
    ]);
    fxHero(s, k).runeFloor(k.col, 1, 200);
    fxHero(s, k).runeFloor(k.col2, 1.2, 1300);
  },
  // the Void: a slow, shaking push into the dark
  vd(s, k) {
    cut(s, onHero(k, 1.5, 0.04, 12));
    move(s, onHero(k, 3, -0.06, 2, -8), 1800, easeInOut);
    handheld(s, 4, 2600);
    vignette(s, '#10002b', 2600);
    script(s, [
      [1850, () => orbit(s, onHero(k, 2, 0.08, 10), 600)],
      [2750, () => whip(s, onMon(k, 1.5, -0.05, -20), 220, k.col)],
    ]);
    fxHero(s, k).floor(k.col, 1, 600);
    fxHero(s, k).floor(k.col2, 1.3, 1500);
  },
  // Iron Man: hero shot from below, an orbit as the suit powers up, a roll out
  ar(s, k) {
    cut(s, low(k.h.x + 6, k, 2, 0.07));
    script(s, [
      [900, () => orbit(s, onHero(k, 2, -0.05, 6, -4), 700)],
      [1800, () => roll(s, two(k, 1.25, 0), 800, 1)],
      [2750, () => whip(s, onMon(k, 1.5, 0.05, -20), 200, k.col)],
    ]);
    fxHero(s, k).handFlare('#4dd8ff', 0.9, 400);
    fxHero(s, k).ring(k.col, 0.7, 1400);
  },
  // Doctor Doom: looming from below, then down on the cowering enemy
  dm(s, k) {
    cut(s, low(k.h.x + 2, k, 2.5, -0.09));
    script(s, [
      [1100, () => move(s, low(k.h.x + 10, k, 2, 0.08), 700, easeInOut)],
      [2000, () => cut(s, at(k.c.x - 6, k.c.y - 30, 2, -0.1))],
      [2550, () => orbit(s, two(k, 1.25, 0.03), 380)],
    ]);
    fxHero(s, k).runeFloor(k.col, 1, 300);
    fxHero(s, k).runeFloor('#ffd43b', 1.25, 1400);
  },
  // Thanos: a titan from the ground, the gauntlet in close-up, a two-shot from behind
  tt(s, k) {
    cut(s, low(k.h.x + 4, k, 2, 0.11));
    handheld(s, 5, 2700);
    script(s, [
      [1300, () => cut(s, at(k.hand.x + 2, k.hand.y - 2, 3, -0.05))],
      [2150, () => cut(s, two(k, 1.5, -0.04, -1))],
      [2700, () => orbit(s, two(k, 1.25, 0.03), 300)],
    ]);
    fxHero(s, k).floor(k.col, 1.2, 600);
    fxHero(s, k).handFlare('#ffe066', 1, 1400);
  },
  // Kang: the frame turns like a clock hand round him
  tm(s, k) {
    cut(s, onHero(k, 2, 0, 6, -4));
    roll(s, onHero(k, 2, 0, 6, -4), 2000, 1, easeInOut);
    script(s, [
      [2100, () => cut(s, onHero(k, 2.5, 0.12, 4, -6, -1))],
      [2400, () => cut(s, two(k, 1.5, -0.1))],
      [2750, () => whip(s, onMon(k, 1.5, 0.04, -20), 200, k.col)],
    ]);
    fxHero(s, k).runeFloor(k.col, 1.1, 200);
    fxHero(s, k).runeFloor(k.col2, 0.8, 1100);
  },
};

/** The cast of a chaos ultimate (~1.5 s): crash in, a full roll, then three panels as the power peaks. */
export function chaosUltCast(s: BattleScene, k: K) {
  cut(s, onHero(k, 2.5, -0.07, 4, -8));
  focus(s, k.h.x, k.h.y - 6, k.col, 900, 24, 56);
  vignette(s, k.col, 1500);
  script(s, [
    [240, () => roll(s, onHero(k, 2, 0.04, 10), 700, 1)],
    [
      980,
      () =>
        panels(
          s,
          'bands',
          [
            { wx: k.h.x + 2, wy: k.h.y - 10, zoom: 3, rot: -0.04, dx: 10 },
            { wx: k.hand.x, wy: k.hand.y, zoom: 2, rot: 0.03, dx: -8 },
            { wx: k.c.x, wy: k.c.y - 4, zoom: 2.5, rot: -0.03, dx: 8 },
          ],
          k.col,
          420,
        ),
    ],
  ]);
  fxHero(s, k).runeFloor(k.col, 1.3);
  fxHero(s, k).flare('#ffffff', 1.1, 1300, 3, -9);
}

Object.assign(CHOREO, {
  // ── Scarlet Witch ──────────────────────────────────────────
  cw_orb: {
    hit(s, k) {
      whip(s, onMon(k, 2, 0.05, -30), 260, k.col);
    },
    impact(s, k) {
      cut(s, onMon(k, 2.5, 0.12, 4, 0, -1));
      script(s, [[320, () => orbit(s, onMon(k, 1.5, -0.03, -30), 700)]]);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.rune(k.col, 0.6);
      f.ring(k.col2, 1, 30);
      f.flare('#ffffff', 1, 40, 12, -12);
    },
    ride: false,
  },
  cw_warp: {
    hit(s, k) {
      cut(s, onMon(k, 2.5, 0.15, -6));
      handheld(s, 5, 700);
    },
    impact(s, k) {
      // reality folds: a quick full roll out
      roll(s, onMon(k, 1.5, 0, -10), 520, 1, easeOut);
      split(s, 5, 360);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.burst(k.col, 1.1);
      f.ring(k.col2, 1.2, 40);
      f.ring(k.col, 1.6, 140);
    },
  },
  cw_mind: {
    hit(s, k) {
      cut(s, two(k, 1.5, -0.1));
      script(s, [[200, () => move(s, at(k.c.x, k.top + 10, 3, 0.08), 260, easeSnap)]]);
      fxAt(s, k).rune(k.col, 0.5, 300, k.top - 10);
    },
    impact: () => 'keep',
    vfx(s, k) {
      fxAt(s, k).flare(k.col2, 1, 0, 0, -k.c.h / 3);
      fxAt(s, k).ring(k.col, 0.7, 20);
    },
  },
  cw_genesis: {
    ride: false,
    hit(s, k, n, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 6) - 1;
      if (n === 0) {
        cut(s, low(k.h.x, k, 2, 0.08));
        script(s, [[240, () => whip(s, onMon(k, 1.5, -0.05), 200, k.col)]]);
      } else jumpCut(s, k, n);
      if (lastHit)
        script(s, [
          [
            n === 0 ? 460 : 0,
            () =>
              panels(
                s,
                'three',
                [
                  { wx: k.h.x, wy: k.h.y - 26, zoom: 3, rot: -0.06 },
                  { wx: k.h.x - 6, wy: k.h.y - 40, zoom: 1, rot: 0.03, dy: -6 },
                  { wx: k.c.x, wy: k.c.y, zoom: 2.5, rot: 0.07 },
                ],
                k.col,
                400,
              ),
          ],
        ]);
    },
    impact(s, k, n, lvl, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 6) - 1;
      if (lastHit) {
        roll(s, onMon(k, 1.5, 0, 0, -6), 640, 1, easeOut);
        return 'keep';
      }
      if (n % 3 === 2) {
        roll(s, onMon(k, 2, 0.05, rnd(-10, 10)), 360, 1, easeOut);
        return 'keep';
      }
      smear(s, n % 2 ? 12 : -12, 0, 140);
      return onMon(k, n % 2 ? 2.5 : 2, tiltOf(n, 0.13), rnd(-12, 12), rnd(-8, 6), n % 2 ? -1 : 1);
    },
    vfx(s, k, n, lvl, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 6) - 1;
      if (lastHit) bigLand(s, k);
      else {
        fxAt(s, k).ring(n % 2 ? k.col2 : k.col, 0.8);
        fxAt(s, k).spark('#ffffff', 1, 20);
      }
    },
  },

  // ── The Void ───────────────────────────────────────────────
  vd_tendril: {
    hit(s, k) {
      cut(s, low(k.c.x - 10, k, 2.5, 0.1));
      move(s, onMon(k, 2, -0.05), 330, easeOut);
      fxAt(s, k).floor(k.col, 1.2);
    },
    impact: (s, k) => onMon(k, 2, 0.08, 6, 0, -1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.smoke('#3c096c', 1.1);
      f.ring(k.col, 0.9, 30);
    },
  },
  vd_terror: {
    hit(s, k) {
      cut(s, at(k.c.x, k.top - 26, 2.5, 0.06));
      script(s, [[280, () => move(s, onMon(k, 2, -0.08), 320, easeInOut)]]);
      handheld(s, 5, 900);
      fxAt(s, k).rune('#3c096c', 1, 100);
    },
    impact(s, k) {
      split(s, 6, 380);
      return onMon(k, 3, -0.13, 0, -4);
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.smoke('#10002b', 1.3);
      f.smoke(k.col, 1, 60, 16, -6);
      f.ring(k.col2, 1.1, 40);
    },
  },
  vd_devour: {
    hit(s, k) {
      // pulled into the hole: a half turn as it swallows
      cut(s, onMon(k, 2, 0));
      roll(s, onMon(k, 3, 0), 500, 0.5, easeInOut);
    },
    impact(s, k) {
      script(s, [[180, () => whip(s, onHero(k, 2, 0.06, 8), 220, k.col)]]);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.ring(k.col, 1);
      f.smoke('#10002b', 1.2, 20);
      fxHero(s, k).ring(k.col2, 0.8, 380);
    },
  },
  vd_collapse: {
    hit(s, k, n) {
      if (n === 0) {
        // the black hole: a slow spiral in as space caves
        cut(s, WIDE_SHOT);
        roll(s, onMon(k, 3, 0), 1150, 1, easeInOut);
        handheld(s, 4, 1200);
        fxAt(s, k).rune('#3c096c', 1.4, 200);
      } else cut(s, onMon(k, 2.5, 0.1));
    },
    impact(s, k, n) {
      if (n === 0) return 'keep';
      roll(s, at(VW / 2, VH / 2, 1.25, 0), 700, -1, easeOut);
      blur(s, k.c.x, k.c.y, 0.08, 420);
      return 'keep';
    },
    vfx(s, k, n) {
      if (n === 0) fxAt(s, k).ring(k.col, 1.2);
      else {
        bigLand(s, k);
        fxAt(s, k).smoke('#10002b', 1.4, 60);
      }
    },
  },

  // ── Iron Man ───────────────────────────────────────────────
  ar_repulsor: {
    hit(s, k) {
      cut(s, at(k.hand.x + 2, k.hand.y, 3, -0.05));
      fxHero(s, k).handFlare('#a5f3ff', 1);
      script(s, [[120, () => whip(s, onMon(k, 2, 0.04, -24), 140, k.col)]]);
    },
    impact: (s, k) => onMon(k, 2, 0.1, 4, 0, -1),
    vfx(s, k) {
      const f = fxAt(s, k);
      f.ring(k.col, 0.9);
      f.spark('#ffffff', 1.2, 20);
    },
    ride: false,
  },
  ar_missile: {
    hit(s, k, n) {
      if (n === 0) {
        // lock on, then turn to the launch from the other side
        cut(s, onMon(k, 2.5, 0));
        script(s, [[200, () => cut(s, onHero(k, 2, 0.06, 20, -10, -1))]]);
      } else if (n % 2) cut(s, at((k.h.x + k.c.x) / 2, k.c.y - 30, 1.5, tiltOf(n, 0.1)));
    },
    impact(s, k, n) {
      return onMon(k, [2, 2.5, 2][n % 3], tiltOf(n, 0.12), rnd(-12, 12), rnd(-8, 8), n % 2 ? -1 : 1);
    },
    vfx(s, k, n, lvl, ev) {
      const f = fxAt(s, k);
      f.boom(n % 2 ? '#ffe066' : '#ff922b', 0.8, 0, rnd(-10, 10), rnd(-10, 10));
      if (ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 6) - 1) f.burst('#ff922b', 1.1, 40);
    },
  },
  ar_cannon: {
    hit(s, k) {
      // the reactor in close-up, then the beam crossing the frame from behind him
      cut(s, at(k.h.x + 4, k.h.y - 2, 3, 0));
      handheld(s, 3, 620);
      fxHero(s, k).flare('#a5f3ff', 1.3, 300, 4, -2);
      script(s, [[620, () => (cut(s, at(k.h.x + 60, k.h.y, 1.5, 0.04, -1)), speedLines(s, 1, k.col, 400), smear(s, 16, 0, 300))]]);
      fxHero(s, k).ring('#ffffff', 1.1, 800);
    },
    impact(s, k) {
      cut(s, onMon(k, 2, 0.11));
      handheld(s, 6, 900);
      script(s, [[420, () => roll(s, two(k, 1.25, 0), 700, 1, easeOut)]]);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.boom('#ff922b', 1.3);
      f.boom('#ffe066', 1.1, 100, 20, -10);
      bigLand(s, k);
    },
  },

  // ── Doctor Doom ────────────────────────────────────────────
  dm_bolt: {
    hit(s, k, n) {
      if (n === 0) {
        cut(s, at(k.hand.x + 4, k.hand.y, 2.5, -0.08));
        fxHero(s, k).handFlare(k.col, 0.9);
        script(s, [[80, () => whip(s, onMon(k, 2, 0.05, -10), 120, k.col)]]);
      } else cut(s, onMon(k, 2, 0.11, 8, 0, -1));
    },
    impact: () => 'keep',
    vfx(s, k) {
      const f = fxAt(s, k);
      f.ring(k.col, 0.8);
      f.spark('#ffd43b', 1, 20);
    },
  },
  dm_bots: {
    hit(s, k) {
      // the portal in the sky, a cut down the lasers, the blast from the ground
      cut(s, sky(k.c.x, 2, 0.06));
      fxAt(s, k).rune(k.col, 1, 0, 30);
      script(s, [
        [300, () => cut(s, at(k.c.x, k.c.y - 36, 2, -0.1))],
        [420, () => cut(s, onMon(k, 2.5, 0.12, 10, 0, -1))],
      ]);
      for (let i = 0; i < 4; i++) fxAt(s, k).spark('#ffffff', 0.8, 300 + i * 60);
    },
    impact: (s, k) => low(k.c.x - 8, k, 2, -0.1, -1),
    vfx(s, k) {
      fxAt(s, k).boom(k.col, 1.1);
      fxAt(s, k).ring(k.col2, 1, 30);
    },
  },
  dm_drain: {
    hit(s, k) {
      cut(s, two(k, 1.5, 0.05, -1));
      fxAt(s, k).rune(k.col, 0.9, 100);
    },
    impact(s, k) {
      cut(s, onMon(k, 2.5, -0.09));
      script(s, [[300, () => whip(s, low(k.h.x + 6, k, 2.5, 0.09), 220, k.col)]]);
      return 'keep';
    },
    vfx(s, k) {
      fxAt(s, k).smoke(k.col, 1.1);
      fxHero(s, k).flare(k.col2, 1.1, 700, 0, -10);
      fxHero(s, k).ring(k.col2, 0.9, 700);
    },
  },
  dm_edict: {
    hit(s, k) {
      // the circle in a violet sky, the lord's apparition from below, the pillar slamming down
      cut(s, sky(k.c.x, 1.5, 0.05));
      fxAt(s, k).rune(k.col, 1.4, 0, 26);
      fxAt(s, k).runeFloor('#ffd43b', 1.5, 200);
      script(s, [
        [400, () => cut(s, low(k.c.x + 30, k, 2, -0.09))],
        [900, () => cut(s, at(k.c.x, k.c.y - 30, 2, 0.06))],
      ]);
      fxAt(s, k).pillar(k.col, 1.5, 900);
    },
    impact(s, k) {
      roll(s, onMon(k, 1.25, 0, 0, -8), 700, 1, easeOut);
      split(s, 5, 400);
      return 'keep';
    },
    vfx(s, k) {
      fxAt(s, k).boom('#ffd43b', 1.3);
      bigLand(s, k);
    },
  },

  // ── Thanos ─────────────────────────────────────────────────
  tt_fist: {
    hit(s, k, n) {
      if (n === 0) s.cam.follow(() => ({ x: s.hero.x + s.hero.offX + 30, y: s.hero.y - 26 }), 16, 2, 0.08);
      script(s, [[150, () => cut(s, onMon(k, 2.5, -0.1, 14, 0, -1))]]);
    },
    impact(s) {
      if (s.camOn) s.cam.punch(0.25, 0.06);
      return 'keep';
    },
    vfx(s, k) {
      const f = fxAt(s, k);
      f.boom(k.col, 1.2);
      f.floor(k.col, 1.6, 20);
      f.smoke('#868e96', 1.1, 60, -20, 18);
      f.smoke('#868e96', 1, 100, 22, 18);
    },
  },
  tt_gauntlet: {
    ride: false,
    hit(s, k, n) {
      jumpCut(s, k, n, [2, 2.5, 2, 3, 2.5]);
    },
    impact: () => 'keep',
    vfx(s, k, n) {
      const f = fxAt(s, k);
      const cols = ['#ffffff', '#b197fc', '#ff922b', '#94d82d', '#ffe066'];
      const col = cols[n % 5];
      [
        () => f.slash(-0.5, col, 1.3),
        () => (f.rune(col, 0.6), f.ring(col, 0.9, 20)),
        () => f.pillar(col, 0.8),
        () => f.smoke(col, 1),
        () => (f.flare(col, 1.2), f.ring(col, 0.9, 20)),
      ][n % 5]();
    },
  },
  tt_balance: {
    hit(s, k, n) {
      if (n === 0) {
        // the stones in close-up, three panels, then the snap
        cut(s, at(k.hand.x, k.hand.y - 2, 3, -0.05));
        handheld(s, 3, 600);
        script(s, [
          [
            560,
            () =>
              panels(
                s,
                'three',
                [
                  { wx: k.h.x + 2, wy: k.h.y - 10, zoom: 3, rot: -0.05 },
                  { wx: k.hand.x, wy: k.hand.y - 2, zoom: 3, rot: 0.06 },
                  { wx: k.c.x, wy: k.c.y, zoom: 2, rot: -0.04 },
                ],
                k.col,
                420,
              ),
          ],
          [990, () => cut(s, at(k.hand.x, k.hand.y - 4, 3, 0.08))],
        ]);
        fxHero(s, k).handFlare('#ffffff', 1.4, 1000);
      } else {
        cut(s, onMon(k, 2.5, 0.06));
        move(s, two(k, 1.25, -0.04), 1000, easeOut);
      }
    },
    impact(s, k, n) {
      if (n === 0) {
        whip(s, onMon(k, 2, 0.08), 200, k.col);
        return 'keep';
      }
      return 'keep';
    },
    vfx(s, k, n) {
      const f = fxAt(s, k);
      if (n === 0) bigLand(s, k, '#ffe066', k.col);
      else {
        f.smoke('#5c4033', 1.3, 0, -10, 0);
        f.smoke('#868e96', 1.2, 120, 14, -8);
      }
    },
  },

  // ── Kang ───────────────────────────────────────────────────
  tm_bullet: {
    hit(s, k, n) {
      if (n === 0) {
        // bullet time
        cut(s, at(k.hand.x + 8, k.hand.y, 3, -0.06));
        fxHero(s, k).handFlare('#ffffff', 0.9);
        s.slowMo(0.4, 220);
        script(s, [[60, () => whip(s, onMon(k, 2, 0.05, -16), 120, k.col)]]);
      } else cut(s, onMon(k, 2.5, 0.12, 8, 0, -1));
    },
    impact: () => 'keep',
    vfx(s, k) {
      fxAt(s, k).ring(k.col, 0.7);
      fxAt(s, k).flare('#ffffff', 0.9, 20);
    },
    ride: false,
  },
  tm_stop: {
    hit(s, k) {
      // the clock turns the frame backwards, then everything stops at a hard angle
      cut(s, at(VW / 2, 70, 1.5, 0));
      roll(s, at(VW / 2, 70, 1.5, 0), 600, -1, easeInOut);
      fxAt(s, k).rune(k.col, 1.3, 0, 70);
      script(s, [[600, () => cut(s, onMon(k, 2, 0.13, -10))]]);
    },
    impact: () => 'keep',
    vfx(s, k) {
      fxAt(s, k).ring(k.col2, 1.8);
      fxAt(s, k).flare('#ffffff', 1.2, 30);
    },
  },
  tm_conquest: {
    hit(s, k, n, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 9) - 1;
      // round the enemy with every Kang that steps out: the camera goes to each portal's side
      const ang = n * 0.75 + 0.4;
      const side = Math.cos(ang) > 0 ? 1 : -1;
      cut(s, onMon(k, n >= 9 ? 2.5 : 2, tiltOf(n, 0.1), Math.cos(ang) * 30, -10, side));
      fxAt(s, k).ring(k.col, 0.5, 0);
      if (lastHit)
        script(s, [
          [
            0,
            () =>
              panels(
                s,
                'three',
                [
                  { wx: k.c.x - 40, wy: k.gy - 24, zoom: 2.5, rot: -0.06 },
                  { wx: k.c.x, wy: k.c.y, zoom: 2, rot: 0.04 },
                  { wx: k.c.x + 40, wy: k.gy - 24, zoom: 2.5, rot: 0.06 },
                ],
                k.col,
                360,
              ),
          ],
        ]);
    },
    impact(s, k, n, lvl, ev) {
      const lastHit = ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 9) - 1;
      if (lastHit) {
        roll(s, onMon(k, 1.5, 0, 0, -6), 680, 1, easeOut);
        return 'keep';
      }
      if (n >= 9 && n % 2) {
        roll(s, onMon(k, 2, 0.04), 280, 1, easeOut);
        return 'keep';
      }
      return 'keep';
    },
    vfx(s, k, n, lvl, ev) {
      if (ev.mHp <= 0 || ev.hitIndex >= (k.hits ?? 9) - 1) bigLand(s, k);
      else fxAt(s, k).spark(n % 2 ? k.col2 : k.col, 1);
    },
  },
} satisfies Record<string, Choreo>);

/** Extra camera after a chaos skill that lands no hit (shield, roar, rewind): played once its own cast part starts. */
export const SELF: Record<string, (s: BattleScene, k: K) => void> = {
  ar_nano(s, k) {
    cut(s, onHero(k, 3, 0, 2, -2));
    orbit(s, onHero(k, 2.5, 0.05, 2, -2), 420);
    script(s, [[460, () => orbit(s, onHero(k, 2, -0.04, 6), 420)]]);
    fxHero(s, k).ring('#4dd8ff', 0.9, 500);
    fxHero(s, k).flare('#ffd43b', 1, 520, 0, -4);
  },
  tt_roar(s, k) {
    cut(s, low(k.h.x + 2, k, 3, 0.1));
    handheld(s, 8, 800);
    focus(s, k.h.x, k.h.y - 8, k.col, 700, 20, 60);
    for (let i = 0; i < 3; i++) fxHero(s, k).ring(i % 2 ? '#ffe066' : k.col, 1 + i * 0.4, i * 120);
    script(s, [[420, () => cut(s, onMon(k, 2, -0.1, 0, 0, -1))]]);
  },
  tm_rewind(s, k) {
    cut(s, onHero(k, 2, 0, 4, -4));
    roll(s, onHero(k, 2, 0, 4, -4, -1), 800, -1, easeInOut);
    fxHero(s, k).runeFloor(k.col, 1);
    fxHero(s, k).flare('#ffffff', 1, 600, 0, -8);
  },
};
