import { VH, VW } from './backgrounds';

// ─────────────────────────────────────────────────────────────
// Battle camera: the world layer (background, fighters, effects,
// particles) is drawn through it, so a skill can push in on the
// hero, whip across to the monster, tilt, swing round to the other
// side (reverse shot) or punch in on an impact. The view never shows
// past the edge of the 320×180 world: zoom rises to cover a tilt and
// the centre is clamped.
// ─────────────────────────────────────────────────────────────

export interface Shot {
  /** World point at the centre of the screen. */
  x?: number;
  y?: number;
  /** 1 = the whole stage; 1.5 / 2 / 2.5 keep whole device pixels at RES 2. */
  zoom?: number;
  /** Dutch tilt (radians). */
  rot?: number;
  /** 1 = normal, -1 = reverse shot (seen from the other side); in between = swinging round. */
  flip?: number;
}

type Full = Required<Shot>;
export type Ease = (k: number) => number;

export const easeOut: Ease = (k) => 1 - Math.pow(1 - k, 3);
export const easeInOut: Ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/** Slams in fast and settles (crash zoom). */
export const easeSnap: Ease = (k) => 1 - Math.pow(1 - k, 5);
/** Overshoots a little before settling (whip pan). */
export const easeBack: Ease = (k) => {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
};

/** An angle folded into (-π, π]. */
export function wrapAngle(a: number) {
  const t = Math.PI * 2;
  a = ((a % t) + t) % t;
  return a > Math.PI ? a - t : a;
}

/** How narrow the frame gets at the middle of a swing round (a reverse-shot orbit). */
const SWING_MIN = 0.55;

export const WIDE: Full = { x: VW / 2, y: VH / 2, zoom: 1, rot: 0, flip: 1 };

export class Camera {
  x = WIDE.x;
  y = WIDE.y;
  zoom = 1;
  rot = 0;
  flip = 1;
  /** Extra zoom kick that springs back (impacts). */
  kick = 0;
  private kickV = 0;
  /** Extra tilt kick that springs back. */
  kickRot = 0;
  private kickRotV = 0;
  private tw: { from: Full; to: Full; t0: number; dur: number; ease: Ease } | null = null;
  private track: { fn: () => { x: number; y: number }; rate: number; zoom?: number; rot?: number } | null = null;
  /** Handheld drift: the frame wanders a little (amp in world px), fading in and out. */
  private drift: { amp: number; t0: number; until: number } | null = null;
  private tNow = 0;
  /** Last transform (for projecting world points to the screen). */
  private m = { cx: WIDE.x, cy: WIDE.y, z: 1, zf: 1, cos: 1, sin: 0 };

  get busy() {
    return !!this.tw || !!this.track || Math.abs(this.zoom - 1) > 0.001 || Math.abs(this.rot) > 0.001 || this.flip !== 1 || Math.abs(this.x - WIDE.x) > 0.5 || Math.abs(this.y - WIDE.y) > 0.5;
  }

  private cur(): Full {
    return { x: this.x, y: this.y, zoom: this.zoom, rot: this.rot, flip: this.flip };
  }

  /** Moves to a shot over `dur` ms of scene time (0 = a cut). */
  go(shot: Shot, dur: number, now: number, ease: Ease = easeInOut) {
    this.track = null;
    // start from the short way round (a roll may have left the angle past ±π)
    this.rot = wrapAngle(this.rot);
    const to: Full = { ...this.cur(), ...shot };
    if (dur <= 0) {
      this.tw = null;
      this.set(to);
      return;
    }
    this.tw = { from: this.cur(), to, t0: now, dur, ease };
  }

  /** Keeps a moving point (a dashing hero, a flying projectile) in frame, easing toward `zoom` / `rot`. */
  follow(fn: () => { x: number; y: number }, rate = 10, zoom?: number, rot?: number) {
    this.tw = null;
    this.track = { fn, rate, zoom, rot };
  }

  /** A handheld feel for `dur` ms of scene time: the frame drifts by up to `amp` px and sways a little. */
  handheld(amp: number, dur: number, now: number) {
    this.drift = { amp, t0: now, until: now + dur };
  }

  /** A punch on impact: zoom springs in by `z` (0.1 = 10 %) and the frame twists by `r`. */
  punch(z: number, r = 0) {
    this.kickV += z * 26;
    this.kickRotV += r * 26;
  }

  private set(s: Full) {
    this.x = s.x;
    this.y = s.y;
    this.zoom = s.zoom;
    this.rot = s.rot;
    this.flip = s.flip;
  }

  update(now: number, dt: number) {
    this.tNow = now;
    if (this.drift && now >= this.drift.until) this.drift = null;
    if (this.tw) {
      const { from, to, t0, dur, ease } = this.tw;
      const k = Math.max(0, Math.min(1, (now - t0) / dur));
      const e = ease(k);
      const mix = (a: number, b: number) => a + (b - a) * e;
      this.set({ x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: mix(from.zoom, to.zoom), rot: mix(from.rot, to.rot), flip: mix(from.flip, to.flip) });
      if (k >= 1) {
        this.tw = null;
        // a finished barrel roll lands back in (-π, π]
        this.rot = wrapAngle(this.rot);
      }
    } else if (this.track) {
      const p = this.track.fn();
      const f = 1 - Math.exp(-dt * this.track.rate);
      this.x += (p.x - this.x) * f;
      this.y += (p.y - this.y) * f;
      if (this.track.zoom !== undefined) this.zoom += (this.track.zoom - this.zoom) * f;
      if (this.track.rot !== undefined) this.rot += (this.track.rot - this.rot) * f;
      this.flip += (Math.sign(this.flip || 1) - this.flip) * f;
    }
    // damped springs for the kicks
    if (dt > 0) {
      const step = (v: number, x: number) => {
        const acc = -x * 520 - v * 30;
        v += acc * dt;
        return [v, x + v * dt];
      };
      [this.kickV, this.kick] = step(this.kickV, this.kick);
      [this.kickRotV, this.kickRot] = step(this.kickRotV, this.kickRot);
      if (Math.abs(this.kick) < 1e-4 && Math.abs(this.kickV) < 1e-3) this.kick = this.kickV = 0;
      if (Math.abs(this.kickRot) < 1e-5 && Math.abs(this.kickRotV) < 1e-4) this.kickRot = this.kickRotV = 0;
    }
  }

  /** Sets ctx to draw the world through the camera (ctx must be at the identity; res = backing-store scale). */
  apply(ctx: CanvasRenderingContext2D, res: number, shakeX = 0, shakeY = 0) {
    let dx = 0;
    let dy = 0;
    let dr = 0;
    if (this.drift) {
      const { amp, t0, until } = this.drift;
      const t = this.tNow;
      const env = Math.max(0, Math.min(1, (t - t0) / 200, (until - t) / 260));
      dx = amp * env * (Math.sin(t * 0.0031) + 0.6 * Math.sin(t * 0.0057 + 1.3)) * 0.62;
      dy = amp * env * (Math.sin(t * 0.0026 + 2.1) + 0.5 * Math.sin(t * 0.0049 + 0.4)) * 0.45;
      dr = amp * env * 0.004 * Math.sin(t * 0.0021 + 0.7);
    }
    const rot = this.rot + this.kickRot + dr;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const ac = Math.abs(cos);
    const as = Math.abs(sin);
    // a swing round never goes edge-on: the frame narrows to just over half and snaps across (under a smear)
    const af = Math.min(1, Math.abs(this.flip));
    const fm = SWING_MIN + (1 - SWING_MIN) * af;
    const flip = this.flip < 0 ? -fm : fm;
    // zoom high enough that the tilted (and narrowed) view stays inside the stage
    const z = Math.max(1, this.zoom * (1 + this.kick), ac + (VW / VH) * as, (ac + (VH / VW) * as) / fm);
    const zf = z * flip;
    // half-extents of the view in world units
    const bw = ((VW / 2) * ac + (VH / 2) * as) / (z * fm);
    const bh = ((VW / 2) * as + (VH / 2) * ac) / z;
    const cx = bw * 2 >= VW ? VW / 2 : Math.max(bw, Math.min(VW - bw, this.x + dx));
    const cy = bh * 2 >= VH ? VH / 2 : Math.max(bh, Math.min(VH - bh, this.y + dy));
    this.m = { cx, cy, z, zf, cos, sin };
    const a = res * cos * zf;
    const b = res * sin * zf;
    const c = -res * sin * z;
    const d = res * cos * z;
    // whole device pixels for the origin: no shimmer on held shots
    const e = Math.round(res * (VW / 2 + shakeX - cos * zf * cx + sin * z * cy));
    const f = Math.round(res * (VH / 2 + shakeY - sin * zf * cx - cos * z * cy));
    ctx.setTransform(a, b, c, d, e, f);
  }

  /** Where a world point lands on the screen (logical 320×180 units). */
  toScreen(x: number, y: number) {
    const { cx, cy, z, zf, cos, sin } = this.m;
    const dx = x - cx;
    const dy = y - cy;
    return { x: VW / 2 + cos * zf * dx - sin * z * dy, y: VH / 2 + sin * zf * dx + cos * z * dy };
  }

  /** The zoom the last frame was drawn at. */
  get scale() {
    return this.m.z;
  }

  /** Back to the identity at once. */
  reset() {
    this.tw = null;
    this.track = null;
    this.drift = null;
    this.set(WIDE);
    this.kick = this.kickV = this.kickRot = this.kickRotV = 0;
  }
}
