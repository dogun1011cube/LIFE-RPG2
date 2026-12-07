import type { BattleScene } from './BattleScene';
import type { Ease, Shot } from './camera';
import { easeInOut, easeSnap } from './camera';
import type { Panel } from './cine';
import { VH, VW } from './backgrounds';

// ─────────────────────────────────────────────────────────────
// The camera kit shared by the director (direct.ts) and the per-skill
// choreography (choreo.ts): screen layers, scheduled camera beats and
// the bigger moves (barrel roll, whip pan, orbit, handheld, panels).
// Screen layers run on real time (they keep going through hit-stops);
// camera beats run on the scene clock and are dropped when a newer beat
// of the fight has started.
// ─────────────────────────────────────────────────────────────

export const rnow = () => performance.now();
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const sign = () => (Math.random() < 0.5 ? -1 : 1);
export const TAU = Math.PI * 2;

/** Real milliseconds for a screen layer at the current battle speed. */
export function R(s: BattleScene, ms: number) {
  return ms / Math.max(1, s.speed);
}

export function focus(s: BattleScene, wx: number, wy: number, color: string, ms: number, r = 34, n = 44) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.focus = { t0: t, until: t + R(s, ms), wx, wy, color, r, n };
}

export function speedLines(s: BattleScene, dir: number, color: string, ms: number) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.speed = { t0: t, until: t + R(s, ms), dir, color };
}

export function blur(s: BattleScene, wx: number, wy: number, amt: number, ms: number) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.blur = { t0: t, until: t + R(s, ms), wx, wy, amt };
}

export function split(s: BattleScene, amt: number, ms: number) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.split = { t0: t, until: t + R(s, ms), amt };
}

export function vignette(s: BattleScene, color: string, ms: number) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.vignette = { t0: t, until: t + R(s, ms), color };
}

export function smear(s: BattleScene, dx: number, dy: number, ms: number) {
  if (!s.camOn) return;
  const t = rnow();
  s.cine.smear = { t0: t, until: t + R(s, ms), dx, dy };
}

/** A new beat of the fight: camera moves scheduled before it are dropped. */
export function beat(s: BattleScene) {
  s.camBeat++;
}

/** Runs a camera beat `ms` (scene ms at ×1) from now — unless a newer beat took over or the camera is off. */
export function later(s: BattleScene, ms: number, fn: () => void) {
  const b = s.camBeat;
  if (ms <= 0) {
    if (s.camOn) fn();
    return;
  }
  void s.wait(ms).then(() => {
    if (s.camOn && s.camBeat === b) fn();
  });
}

/** A list of timed beats: [ms, fn] pairs run with later(). */
export function script(s: BattleScene, beats: [number, () => void][]) {
  for (const [ms, fn] of beats) later(s, ms, fn);
}

// ── moves ───────────────────────────────────────────────────
export function cut(s: BattleScene, shot: Shot) {
  s.shot(shot, 0);
}

export function move(s: BattleScene, shot: Shot, ms: number, ease: Ease = easeInOut) {
  s.shot(shot, ms, ease);
}

/** A barrel roll: the frame turns a full `turns` times on its way to the shot (zoom rises on its own to cover the turn). */
export function roll(s: BattleScene, shot: Shot, ms: number, turns = 1, ease: Ease = easeInOut) {
  const r0 = s.cam.rot;
  s.shot({ ...shot, rot: r0 + (shot.rot ?? 0) + turns * TAU }, ms, ease);
}

/** A whip pan: a fast move with the frame smeared along the way. */
export function whip(s: BattleScene, shot: Shot, ms: number, color?: string) {
  const from = s.cam.x;
  s.shot(shot, ms, easeSnap);
  const dir = Math.sign((shot.x ?? from) - from) || 1;
  smear(s, dir * 14, 0, ms + 120);
  if (color) speedLines(s, dir, color, ms + 160);
}

/** Swing round to the other side (or back): the flip passes through edge-on, hidden by a smear. */
export function orbit(s: BattleScene, shot: Shot, ms: number) {
  const to = s.cam.flip > 0 ? -1 : 1;
  s.shot({ ...shot, flip: to }, ms, easeInOut);
  smear(s, to * 10, 0, ms * 0.8);
}

/** The frame wanders like a handheld camera for `ms` (scene ms at ×1). */
export function handheld(s: BattleScene, amp: number, ms: number) {
  if (!s.camOn) return;
  s.cam.handheld(amp, ms / s.speed, s.now());
}

// ── manga panels ────────────────────────────────────────────
type Pt = { x: number; y: number };
type PanelShot = Omit<Panel, 'poly'> & { at?: Pt };

/** Panel layouts (screen polygons, logical units), slanted with gutters. */
export const LAYOUT = {
  /** Two panels split by a slant. */
  two: (): [number, number][][] => [
    [
      [0, 0],
      [176, 0],
      [140, VH],
      [0, VH],
    ],
    [
      [182, 0],
      [VW, 0],
      [VW, VH],
      [146, VH],
    ],
  ],
  /** Three vertical slanted panels. */
  three: (): [number, number][][] => [
    [
      [0, 0],
      [112, 0],
      [92, VH],
      [0, VH],
    ],
    [
      [118, 0],
      [214, 0],
      [196, VH],
      [98, VH],
    ],
    [
      [220, 0],
      [VW, 0],
      [VW, VH],
      [202, VH],
    ],
  ],
  /** A wide band across the middle with a panel above and one below. */
  bands: (): [number, number][][] => [
    [
      [0, 0],
      [VW, 0],
      [VW, 46],
      [0, 58],
    ],
    [
      [0, 64],
      [VW, 52],
      [VW, 120],
      [0, 132],
    ],
    [
      [0, 138],
      [VW, 126],
      [VW, VH],
      [0, VH],
    ],
  ],
};

/** Cuts the screen into manga panels for `ms`, each a close-up of a world point. The view goes wide underneath. */
export function panels(s: BattleScene, layout: keyof typeof LAYOUT, shots: PanelShot[], color: string, ms: number) {
  if (!s.camOn) return;
  cut(s, { x: VW / 2, y: VH / 2, zoom: 1, rot: 0, flip: 1 });
  const polys = LAYOUT[layout]();
  const t = rnow();
  const from: ('l' | 'r' | 't' | 'b')[] = layout === 'bands' ? ['l', 'r', 'l'] : ['t', 'b', 't'];
  s.cine.panels = {
    t0: t,
    until: t + R(s, ms),
    color,
    items: shots.slice(0, polys.length).map((p, i) => ({
      ...p,
      poly: polys[i],
      delay: R(s, p.delay ?? i * 70),
      from: p.from ?? from[i],
    })),
  };
}
