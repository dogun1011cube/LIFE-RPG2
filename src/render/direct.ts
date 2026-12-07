import type { BattleEvent } from '../game/battle';
import type { BattleScene, Fx, SkillCtx } from './BattleScene';
import { VH, VW } from './backgrounds';
import { easeBack, easeInOut, easeOut, easeSnap } from './camera';

// ─────────────────────────────────────────────────────────────
// The battle director: camera work and screen layers for every beat
// of a fight. BattleScene calls these at the shared moments (a cast,
// a projectile leaving the hand, a hit landing, a finishing blow, the
// monster's turn, a new wave) so every skill — the class skills, the
// evolved ultimates and the chaos forms — gets the same grammar:
//   cast    → crash zoom on the hero (+ letterbox and focus lines for ultimates)
//   travel  → the camera rides the projectile / the dashing hero
//   ult     → the camera swings round to a reverse shot as it launches
//   impact  → cut in on the target, hit-stop, punch, impact frames
//   kill    → slow motion, "FINISH!", the view holds on the monster
//   after   → the stage eases back to the wide shot
// All of it is skipped when the camera is off (setting / reduced motion).
// ─────────────────────────────────────────────────────────────

type Hit = Extract<BattleEvent, { k: 'pAttack' }>;

const rnow = () => performance.now();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const sign = () => (Math.random() < 0.5 ? -1 : 1);

/** Effects that fly from one point to another (the camera rides them). */
const TRAVEL = new Set(['proj', 'orb', 'meteor', 'missile', 'sword']);
const MELEE = new Set(['slash', 'cleave', 'insight', 'gravity', 'melee', 'tt_fist', 'sw_evo']);
const TOXIC = new Set(['poison', 'venom', 'mist', 'plague']);

/** Real milliseconds for a screen layer at the current battle speed. */
function R(s: BattleScene, ms: number) {
  return ms / Math.max(1, s.battleSpeed);
}

function focus(s: BattleScene, wx: number, wy: number, color: string, ms: number, r = 34, n = 44) {
  const t = rnow();
  s.cine.focus = { t0: t, until: t + R(s, ms), wx, wy, color, r, n };
}

function speedLines(s: BattleScene, dir: number, color: string, ms: number) {
  const t = rnow();
  s.cine.speed = { t0: t, until: t + R(s, ms), dir, color };
}

function blur(s: BattleScene, wx: number, wy: number, amt: number, ms: number) {
  const t = rnow();
  s.cine.blur = { t0: t, until: t + R(s, ms), wx, wy, amt };
}

function split(s: BattleScene, amt: number, ms: number) {
  const t = rnow();
  s.cine.split = { t0: t, until: t + R(s, ms), amt };
}

function vignette(s: BattleScene, color: string, ms: number) {
  const t = rnow();
  s.cine.vignette = { t0: t, until: t + R(s, ms), color };
}

/** A new beat of the fight: camera moves scheduled before it are dropped. */
function beat(s: BattleScene) {
  s.camBeat++;
}

/** Runs a little camera script beside the skill (it never holds the battle up) — unless a newer beat took over. */
function later(s: BattleScene, ms: number, fn: () => void) {
  const b = s.camBeat;
  void s.wait(ms).then(() => {
    if (s.camOn && s.camBeat === b) fn();
  });
}

// ── cast ────────────────────────────────────────────────────
export function cast(s: BattleScene, fx: string, ult: boolean, color: string, color2: string, chaos: boolean) {
  if (!s.camOn) return;
  beat(s);
  const h = s.heroCenter();
  const c = s.monsterCenter();
  if (ult) {
    // letterbox, a crash zoom into the hero's face, focus lines; then the frame drifts as the power builds
    if (!chaos) {
      const t = rnow();
      s.cine.bars = { t0: t, until: t + 60_000, color, closeMs: R(s, 260) };
    }
    s.shot({ x: h.x + 6, y: h.y - 8, zoom: 2.5, rot: -0.07, flip: 1 }, 240, easeSnap);
    focus(s, h.x, h.y - 6, color, 900, 26, 56);
    vignette(s, color, 1400);
    later(s, 520, () => s.shot({ x: h.x + 34, y: h.y - 2, zoom: 1.5, rot: 0.05 }, 760, easeInOut));
    later(s, 1150, () => focus(s, h.x, h.y, color2, 360, 40, 40));
    return;
  }
  if (MELEE.has(fx)) {
    // a quick push in toward the line of attack
    s.shot({ x: (h.x * 2 + c.x) / 3, y: (h.y + c.y) / 2, zoom: 1.5, rot: -0.02 }, 200, easeSnap);
    return;
  }
  if (fx === 'heal') {
    s.shot({ x: h.x + 10, y: h.y - 6, zoom: 2, rot: 0 }, 420, easeOut);
    return;
  }
  // ranged casts: push in on the hero gathering power
  s.shot({ x: h.x + 30, y: h.y - 4, zoom: chaos ? 2 : 1.5, rot: -0.03 * sign() }, 240, easeSnap);
  focus(s, h.x, h.y, color, chaos ? 520 : 300, 30, 36);
  if (chaos) {
    // a chaos scene runs for seconds: keep the camera travelling — close-up, medium, then the two-shot
    later(s, 650, () => s.shot({ x: h.x + 46, y: h.y - 2, zoom: 1.5, rot: 0.04 }, 900, easeInOut));
    later(s, 1600, () => s.shot({ x: (h.x + c.x) / 2, y: (h.y + c.y) / 2 - 4, zoom: 1.25, rot: -0.02 }, 1100, easeInOut));
    later(s, 2800, () => s.shot({ x: (h.x + c.x * 2) / 3, y: c.y, zoom: 1.5, rot: 0.03 }, 1200, easeInOut));
  }
}

// ── the start of each hit ───────────────────────────────────
export function hitStart(s: BattleScene, ev: Hit, sk: SkillCtx) {
  if (!s.camOn) return;
  beat(s);
  const h = s.heroCenter();
  const c = s.monsterCenter();
  const first = sk.n === 0;
  if (sk.ult && first) {
    // the launch: the camera swings round to the other side (reverse shot) with streaks
    s.shot({ x: (h.x + c.x) / 2 - 20, y: (h.y + c.y) / 2, zoom: 1.5, rot: 0.03, flip: -1 }, 260, easeInOut);
    speedLines(s, -1, sk.color, 520);
    return;
  }
  switch (sk.fx) {
    case 'slash':
    case 'cleave':
    case 'tt_fist':
      if (first) {
        // ride along with the dash
        s.cam.follow(() => ({ x: s.hero.x + s.hero.offX + 42, y: s.hero.y - 30 }), 16, 1.5, -0.03);
        speedLines(s, 1, sk.color, 260);
      }
      return;
    case 'gravity':
      if (first) s.cam.follow(() => ({ x: s.hero.x + s.hero.offX + 30, y: s.hero.y + s.hero.offY - 34 }), 14, 1.5, 0.04);
      return;
    case 'insight':
      // 일섬: a whip to the far side as the hero vanishes, then a reverse shot from behind the monster
      s.shot({ x: c.x + 30, y: c.y, zoom: 2, rot: 0, flip: -1 }, 120, easeSnap);
      speedLines(s, 1, sk.color, 300);
      later(s, 460, () => s.shot({ x: c.x, y: c.y - 6, zoom: 2.5, rot: -0.05, flip: -1 }, 380, easeOut));
      return;
    case 'chain': {
      // jump cuts: every bolt lands from a different framing
      const z = first ? 1.5 : [2, 1.5, 2.5][sk.n % 3];
      s.shot({ x: c.x + rnd(-24, 24), y: c.y + rnd(-14, 10), zoom: z, rot: rnd(-0.06, 0.06) }, 0);
      return;
    }
    case 'meteor':
    case 'judge':
      // look up into the sky where it comes from
      s.shot({ x: c.x + (sk.fx === 'meteor' ? 50 : 0), y: 46, zoom: 1.5, rot: sk.fx === 'meteor' ? 0.05 : 0 }, 220, easeOut);
      return;
    case 'nova':
    case 'formula':
      // slow push in on the gathering light
      s.shot({ x: c.x, y: c.y, zoom: 2, rot: 0.02 }, 520, easeInOut);
      return;
    case 'firepillar':
    case 'holypillar':
      // low angle at the target's feet, then tilting up along the pillar
      s.shot({ x: c.x, y: VH - 50, zoom: 2, rot: -0.04 }, 160, easeOut);
      later(s, 260, () => s.shot({ x: c.x, y: c.y - 20, zoom: 1.5, rot: 0.03 }, 420, easeOut));
      return;
    case 'blaze':
      if (!first) s.shot({ x: c.x, y: c.y, zoom: 2, rot: 0 }, 140, easeSnap);
      return;
  }
  if (TOXIC.has(sk.fx)) {
    // a sickly, swaying frame
    s.shot({ x: c.x - 10, y: c.y, zoom: 1.5, rot: 0.06 * sign() }, 380, easeInOut);
    return;
  }
}

// ── travelling effects ──────────────────────────────────────
/** Called for every effect added: the camera rides projectiles while a skill plays. */
export function onFx(s: BattleScene, f: Fx) {
  if (!s.camOn || !s.skill || !TRAVEL.has(f.kind) || f.x2 === undefined || f.y2 === undefined) return;
  // short hops (a basic orb) aren't worth a ride
  if (Math.hypot(f.x2 - f.x, (f.y2 ?? f.y) - f.y) < 50) return;
  beat(s);
  const t0 = f.t0;
  const x1 = f.x2;
  const y1 = f.y2;
  const zoom = f.kind === 'meteor' || f.kind === 'sword' ? 1.5 : 2;
  s.cam.follow(
    () => {
      const k = Math.max(0, Math.min(1, (s.now() - t0) / f.dur));
      const e = f.kind === 'meteor' ? k * k : easeOut(k);
      return { x: f.x + (x1 - f.x) * e, y: f.y + (y1 - f.y) * e };
    },
    f.kind === 'meteor' ? 9 : 13,
    zoom,
    (x1 > f.x ? -1 : 1) * 0.04,
  );
  speedLines(s, x1 > f.x ? 1 : -1, s.skill.color, Math.min(500, f.dur));
}

// ── impact ──────────────────────────────────────────────────
/** A skill hit landing. `big` = the skill's heavy blow. */
export function impact(s: BattleScene, ev: Hit, sk: SkillCtx, big: boolean) {
  const c = s.monsterCenter();
  const color = sk.color;
  if (ev.miss) {
    if (s.camOn) s.shot({ x: c.x, y: c.y, zoom: 1.5, rot: 0 }, 120, easeOut);
    return;
  }
  const kill = ev.mHp <= 0;
  const lvl = kill ? 4 : sk.ult || big ? 3 : ev.crit ? 2 : 1;
  // the pixel spark lands even without camera work
  s.vfx(lvl >= 3 ? 'burst' : MELEE.has(sk.fx) ? 'slash' : 'spark', c.x + rnd(-6, 6), c.y + rnd(-6, 6), color, lvl >= 3 ? 1 : 1, rnd(-0.4, 0.4));
  if (lvl >= 2) s.vfx('spark', c.x + rnd(-14, 14), c.y + rnd(-14, 10), '#ffffff', 1);
  if (!s.camOn) return;
  beat(s);
  const z = [1, 1.5, 1.5, 2, 2.5][lvl];
  const tilt = (sk.fx === 'cleave' ? (sk.n % 2 ? 1 : -1) : sign()) * [0, 0.02, 0.04, 0.06, 0.08][lvl];
  // cut back from a reverse shot / snap in on the target
  s.shot({ x: c.x - 6, y: c.y, zoom: z, rot: tilt, flip: 1 }, lvl >= 3 || s.cam.flip < 0 ? 0 : 90, easeSnap);
  s.cam.punch(0.05 * lvl, tilt * 0.6);
  s.hitStop([0, 45, 80, 120, 150][lvl]);
  if (lvl >= 2) s.impactFrames(lvl >= 3 ? ['mono', 'invert', 'mono'] : ['invert'], color, c.x, c.y, lvl >= 3 ? 50 : 40);
  if (lvl >= 3) {
    blur(s, c.x, c.y, 0.06, 360);
    split(s, 4, 320);
    focus(s, c.x, c.y, color, 420, 30, 50);
    vignette(s, color, 700);
  } else if (lvl === 2) blur(s, c.x, c.y, 0.035, 220);
  if (kill) finisher(s, color, sk.ult ? 'ULTIMATE FINISH' : undefined);
}

/** A basic attack (no skill) landing. */
export function basicHit(s: BattleScene, ev: Hit, color: string, melee: boolean) {
  const c = s.monsterCenter();
  if (ev.miss) return;
  const kill = ev.mHp <= 0;
  s.vfx(melee ? 'slash' : 'spark', c.x + rnd(-6, 6), c.y + rnd(-6, 6), color, 1, rnd(-0.5, 0.5));
  if (!s.camOn) return;
  const lvl = kill ? 3 : ev.crit ? 2 : 1;
  s.shot({ x: c.x - 10, y: c.y, zoom: lvl >= 2 ? 1.5 : 1.25, rot: sign() * 0.02 * lvl }, 80, easeSnap);
  s.cam.punch(0.04 * lvl, sign() * 0.01 * lvl);
  s.hitStop([0, 35, 70, 110][lvl]);
  if (ev.crit) s.impactFrames(['invert'], color, c.x, c.y, 40);
  if (kill) finisher(s, color);
}

/** The finishing blow: slow motion, the view holds on the monster, a stamped word. */
export function finisher(s: BattleScene, color: string, sub?: string) {
  if (!s.camOn) return;
  const c = s.monsterCenter();
  s.holdKill = true;
  s.slowMo(0.25, 700);
  s.shot({ x: c.x, y: c.y - 4, zoom: 2.5, rot: sign() * 0.07, flip: 1 }, 0);
  later(s, 120, () => s.shot({ x: c.x - 10, y: c.y, zoom: 2, rot: 0 }, 900, easeOut));
  focus(s, c.x, c.y, color, 900, 34, 60);
  const t = rnow();
  s.cine.stamp = { t0: t, until: t + R(s, 1100), text: 'FINISH!', sub, color, color2: hexMix(color) };
}

/** A darker partner of a colour for the stamp's slash. */
function hexMix(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  const r = Math.round(((n >> 16) & 255) * 0.45);
  const g = Math.round(((n >> 8) & 255) * 0.45);
  const b = Math.round((n & 255) * 0.45);
  return `rgb(${r},${g},${b})`;
}

// ── wrap-up ─────────────────────────────────────────────────
export function skillDone(s: BattleScene) {
  beat(s);
  const t = rnow();
  if (s.cine.bars && s.cine.bars.until > t + 300) s.cine.bars.until = t + R(s, 300);
  s.wide(520, easeInOut);
}

export function settle(s: BattleScene, ms = 360) {
  beat(s);
  if (s.cam.busy) s.wide(ms, easeInOut);
}

// ── the monster's turn ──────────────────────────────────────
export function monsterWindup(s: BattleScene, fx?: string) {
  if (!s.camOn) return;
  beat(s);
  const c = s.monsterCenter();
  const h = s.heroCenter();
  if (fx === 'doom') {
    s.shot({ x: VW / 2, y: VH / 2 - 10, zoom: 1.5, rot: 0.08 }, 300, easeOut);
    vignette(s, '#ff0028', 1100);
    return;
  }
  s.shot({ x: (h.x + c.x * 2) / 3, y: (h.y + c.y) / 2, zoom: 1.25, rot: 0.02 }, 200, easeOut);
}

export function monsterCharge(s: BattleScene) {
  if (!s.camOn) return;
  const c = s.monsterCenter();
  s.shot({ x: c.x, y: c.y - 6, zoom: 2, rot: -0.05 }, 260, easeSnap);
  focus(s, c.x, c.y, '#ff4d6d', 650, 36, 40);
  vignette(s, '#7048e8', 900);
}

export function heroHurt(s: BattleScene, dmg: number, crit: boolean, heavy: boolean) {
  if (!s.camOn) return;
  const h = s.heroCenter();
  const lvl = heavy ? 3 : crit ? 2 : 1;
  s.shot({ x: h.x + 10, y: h.y, zoom: lvl >= 2 ? 2 : 1.5, rot: sign() * 0.03 * lvl }, 0);
  s.cam.punch(0.05 * lvl, sign() * 0.02 * lvl);
  s.hitStop(dmg > 0 ? [0, 40, 70, 100][lvl] : 0);
  if (lvl >= 2) s.impactFrames(['invert'], '#ff4d4d', h.x, h.y, 40);
  if (lvl >= 3) split(s, 3, 260);
}

// ── fights starting, ending ─────────────────────────────────
/** A monster steps in: open close on it, then pull back to the stage. */
export function entrance(s: BattleScene) {
  if (!s.camOn) return;
  beat(s);
  const c = s.monsterCenter();
  s.shot({ x: c.x + 10, y: c.y - 6, zoom: 2, rot: 0.04 }, 0);
  later(s, 280, () => s.shot({ x: VW / 2, y: VH / 2, zoom: 1, rot: 0 }, 900, easeInOut));
}

export function victory(s: BattleScene) {
  if (!s.camOn) return;
  const h = s.heroCenter();
  s.shot({ x: h.x + 24, y: h.y - 10, zoom: 1.5, rot: -0.03 }, 700, easeOut);
}

export function defeat(s: BattleScene) {
  if (!s.camOn) return;
  const h = s.heroCenter();
  s.slowMo(0.4, 600);
  s.shot({ x: h.x, y: s.hero.y - 12, zoom: 2, rot: 0.1 }, 600, easeOut);
  vignette(s, '#780000', 1400);
}

// ── pets ────────────────────────────────────────────────────
export function petCall(s: BattleScene, p: { x: number; y: number }, color: string, grand: boolean) {
  if (!s.camOn) return;
  s.shot({ x: p.x + 12, y: p.y, zoom: grand ? 2.5 : 2, rot: -0.05 }, 220, easeSnap);
  focus(s, p.x, p.y, color, grand ? 800 : 500, 22, grand ? 56 : 40);
  if (grand) vignette(s, color, 1200);
}

export function petHit(s: BattleScene, first: boolean) {
  if (!s.camOn) return;
  const c = s.monsterCenter();
  if (first) s.shot({ x: c.x - 16, y: c.y, zoom: 1.5, rot: sign() * 0.02 }, 140, easeSnap);
  s.cam.punch(0.03, sign() * 0.01);
}

// ── transformation ──────────────────────────────────────────
/** The witch changing form: the camera circles her (swings round and back) close up. */
export function transform(s: BattleScene, color: string) {
  if (!s.camOn) return;
  beat(s);
  const h = s.heroCenter();
  s.shot({ x: h.x, y: h.y - 6, zoom: 2.5, rot: 0, flip: 1 }, 260, easeSnap);
  later(s, 280, () => s.shot({ flip: -1, rot: 0.05 }, 420, easeInOut));
  later(s, 720, () => s.shot({ flip: 1, rot: -0.04, zoom: 2 }, 420, easeInOut));
  later(s, 1150, () => s.shot({ x: VW / 2, y: VH / 2, zoom: 1, rot: 0, flip: 1 }, 600, easeBack));
  focus(s, h.x, h.y, color, 1200, 24, 56);
  vignette(s, color, 1600);
}
