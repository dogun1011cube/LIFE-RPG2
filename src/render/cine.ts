import { VH, VW } from './backgrounds';
import { makeCanvas, RES } from './draw';

// ─────────────────────────────────────────────────────────────
// Screen-space cinematic layers drawn over the battle: anime focus
// lines, speed streaks, zoom blur, an RGB split, letterbox bars, a
// stamped word ("FINISH!") and a coloured vignette. They run on real
// time so they keep playing through a hit-stop, when the scene's own
// clock is frozen. Lines are drawn into a 320×180 pixel buffer and
// scaled up, so they keep the game's chunky pixels.
// ─────────────────────────────────────────────────────────────

const rnow = () => performance.now();

interface Timed {
  t0: number;
  until: number;
}

export interface FocusLines extends Timed {
  /** Centre on the screen (logical units) — set each frame from the world point. */
  wx: number;
  wy: number;
  color: string;
  /** Clear radius around the centre. */
  r: number;
  n: number;
}

export interface SpeedLines extends Timed {
  /** +1 = streaks fly right to left (the view moves right), -1 = the other way. */
  dir: number;
  color: string;
}

export interface ZoomBlur extends Timed {
  wx: number;
  wy: number;
  amt: number;
}

export interface Split extends Timed {
  amt: number;
}

export interface Bars extends Timed {
  color: string;
  /** Closing: the bars slide away over the last part. */
  closeMs: number;
}

export interface Stamp extends Timed {
  text: string;
  sub?: string;
  color: string;
  color2: string;
}

export interface Vignette extends Timed {
  color: string;
}

/** A whip-pan smear: the frame streaks along (dx, dy) (logical px). */
export interface Smear extends Timed {
  dx: number;
  dy: number;
}

/** One manga panel: a slanted polygon of the screen showing a close-up of a world point. */
export interface Panel {
  /** Corners on the screen (logical 320×180 units). */
  poly: [number, number][];
  /** World point shown at the panel's centre. */
  wx: number;
  wy: number;
  /** Close-up zoom (whole numbers keep the pixels square) and tilt. */
  zoom: number;
  rot: number;
  /** Drift of the close-up over the panel's life (logical px). */
  dx?: number;
  dy?: number;
  /** Slide-in delay (ms) and the side it slides in from. */
  delay?: number;
  from?: 'l' | 'r' | 't' | 'b';
}

export interface Panels extends Timed {
  items: Panel[];
  color: string;
}

/** Packs "#rrggbb" into an ABGR uint32 (ImageData order on little-endian machines). */
function abgr(hex: string, a = 255) {
  const n = parseInt(hex.slice(1, 7), 16);
  return ((a << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | ((n >> 16) & 255)) >>> 0;
}

/** Tiny deterministic random from a seed. */
function rng(seed: number) {
  let s = (Math.floor(seed) * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export class Cine {
  focus: FocusLines | null = null;
  speed: SpeedLines | null = null;
  blur: ZoomBlur | null = null;
  split: Split | null = null;
  bars: Bars | null = null;
  stamp: Stamp | null = null;
  vignette: Vignette | null = null;
  smear: Smear | null = null;
  panels: Panels | null = null;

  private px: HTMLCanvasElement | null = null;
  private pxKey = '';
  private buf: HTMLCanvasElement | null = null;
  private bufR: HTMLCanvasElement | null = null;
  private bufC: HTMLCanvasElement | null = null;

  clear() {
    this.focus = this.speed = this.blur = this.split = this.bars = this.stamp = this.vignette = this.smear = this.panels = null;
  }

  /** Anything that needs the post pass (copies of the frame)? */
  get post() {
    const t = rnow();
    return (
      (!!this.blur && t < this.blur.until) ||
      (!!this.split && t < this.split.until) ||
      (!!this.smear && t < this.smear.until) ||
      (!!this.panels && t < this.panels.until)
    );
  }

  // ── post effects on the finished world frame (ctx at identity, device pixels) ──
  drawPost(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, toScreen: (x: number, y: number) => { x: number; y: number }) {
    const t = rnow();
    const W = canvas.width;
    const H = canvas.height;
    if (!this.buf) this.buf = makeCanvas(W, H);
    const b = this.buf.getContext('2d')!;
    if (this.panels && t < this.panels.until) this.drawPanels(ctx, canvas, b, toScreen, t);
    else if (this.panels) this.panels = null;
    if (this.smear && t < this.smear.until) {
      const sm = this.smear;
      const k = (t - sm.t0) / (sm.until - sm.t0);
      b.clearRect(0, 0, W, H);
      b.drawImage(canvas, 0, 0);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      for (let i = 1; i <= 4; i++) {
        const f = (i / 4) * (1 - k);
        ctx.globalAlpha = 0.3 * (1 - i / 5) * (1 - k);
        ctx.drawImage(this.buf, Math.round(-sm.dx * f * RES), Math.round(-sm.dy * f * RES));
      }
      ctx.restore();
    } else if (this.smear) this.smear = null;
    if (this.blur && t < this.blur.until) {
      const zb = this.blur;
      const k = (t - zb.t0) / (zb.until - zb.t0);
      const p = toScreen(zb.wx, zb.wy);
      b.clearRect(0, 0, W, H);
      b.drawImage(canvas, 0, 0);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const px = p.x * RES;
      const py = p.y * RES;
      for (let i = 1; i <= 3; i++) {
        const s = 1 + zb.amt * i * (1 - k * 0.6);
        ctx.globalAlpha = (0.34 / i) * (1 - k);
        ctx.drawImage(this.buf, px - px * s, py - py * s, W * s, H * s);
      }
      ctx.restore();
    } else if (this.blur) this.blur = null;
    if (this.split && t < this.split.until) {
      const sp = this.split;
      const k = (t - sp.t0) / (sp.until - sp.t0);
      const dx = Math.round(sp.amt * (1 - k) * RES);
      if (dx >= 1) {
        if (!this.bufR) this.bufR = makeCanvas(W, H);
        if (!this.bufC) this.bufC = makeCanvas(W, H);
        b.clearRect(0, 0, W, H);
        b.drawImage(canvas, 0, 0);
        for (const [cv, col] of [[this.bufR, '#ff0000'], [this.bufC, '#00ffff']] as const) {
          const g = cv.getContext('2d')!;
          g.globalCompositeOperation = 'source-over';
          g.clearRect(0, 0, W, H);
          g.drawImage(this.buf, 0, 0);
          g.globalCompositeOperation = 'multiply';
          g.fillStyle = col;
          g.fillRect(0, 0, W, H);
          g.globalCompositeOperation = 'source-over';
        }
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(this.bufR, -dx, 0);
        ctx.drawImage(this.bufC, dx, 0);
        ctx.restore();
      }
    } else if (this.split) this.split = null;
  }

  /** Manga panels: the frame is cut into slanted panels, each a close-up of a world point. */
  private drawPanels(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    b: CanvasRenderingContext2D,
    toScreen: (x: number, y: number) => { x: number; y: number },
    t: number,
  ) {
    const pn = this.panels!;
    const W = canvas.width;
    const H = canvas.height;
    const life = pn.until - pn.t0;
    const k = (t - pn.t0) / life;
    b.clearRect(0, 0, W, H);
    b.drawImage(canvas, 0, 0);
    // the panels fade back into the scene over the last 140 ms
    const out = Math.max(0, Math.min(1, (pn.until - t) / 140));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = out;
    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, W, H);
    // hatching in the gutters
    ctx.fillStyle = pn.color;
    ctx.globalAlpha = out * 0.35;
    for (let x = -H; x < W; x += 10 * RES) {
      ctx.beginPath();
      ctx.moveTo(x, H);
      ctx.lineTo(x + H * 0.6, 0);
      ctx.lineTo(x + H * 0.6 + RES * 2, 0);
      ctx.lineTo(x + RES * 2, H);
      ctx.fill();
    }
    for (const p of pn.items) {
      const age = t - pn.t0 - (p.delay ?? 0);
      if (age < 0) continue;
      const slide = 1 - Math.min(1, age / 130);
      const e = slide * slide * slide;
      const off = { l: [-90, 0], r: [90, 0], t: [0, -60], b: [0, 60] }[p.from ?? 'l'];
      const ox = off[0] * e;
      const oy = off[1] * e;
      const cx = p.poly.reduce((a, q) => a + q[0], 0) / p.poly.length;
      const cy = p.poly.reduce((a, q) => a + q[1], 0) / p.poly.length;
      const path = () => {
        ctx.beginPath();
        p.poly.forEach((q, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, (q[0] + ox) * RES, (q[1] + oy) * RES));
        ctx.closePath();
      };
      ctx.save();
      ctx.globalAlpha = out;
      path();
      ctx.clip();
      const src = toScreen(p.wx, p.wy);
      ctx.translate((cx + ox + (p.dx ?? 0) * k) * RES, (cy + oy + (p.dy ?? 0) * k) * RES);
      ctx.rotate(p.rot);
      ctx.scale(p.zoom, p.zoom);
      ctx.translate(-src.x * RES, -src.y * RES);
      ctx.drawImage(this.buf!, 0, 0);
      ctx.restore();
      // ink border, then a white rim and a hairline of the skill colour
      ctx.save();
      ctx.globalAlpha = out;
      path();
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = '#05040c';
      ctx.lineWidth = 4 * RES;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * RES;
      ctx.stroke();
      ctx.strokeStyle = pn.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // ── screen layers (ctx in logical 320×180 units) ──
  drawScreen(ctx: CanvasRenderingContext2D, toScreen: (x: number, y: number) => { x: number; y: number }) {
    const t = rnow();
    if (this.vignette) {
      const v = this.vignette;
      if (t >= v.until) this.vignette = null;
      else {
        const k = (t - v.t0) / (v.until - v.t0);
        const a = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.55;
        const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VW * 0.62);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, v.color);
        ctx.globalAlpha = a;
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, VW, VH);
        ctx.globalAlpha = 1;
      }
    }
    const lines = (this.focus && t < this.focus.until) || (this.speed && t < this.speed.until);
    if (this.focus && t >= this.focus.until) this.focus = null;
    if (this.speed && t >= this.speed.until) this.speed = null;
    if (lines) {
      // re-roll the lines every ~55 ms (anime lines jitter on twos)
      const beat = Math.floor(t / 55);
      const f = this.focus;
      const sp = this.speed;
      const c = f ? toScreen(f.wx, f.wy) : { x: 0, y: 0 };
      const key = `${beat}|${f ? `${Math.round(c.x)},${Math.round(c.y)},${f.r},${f.n},${f.color}` : ''}|${sp ? `${sp.dir},${sp.color}` : ''}`;
      if (key !== this.pxKey) {
        this.pxKey = key;
        this.paintLines(beat, f ? { ...f, cx: c.x, cy: c.y } : null, sp);
      }
      const fade = Math.min(f ? Math.min(1, (f.until - t) / 120) : 1, sp ? Math.min(1, (sp.until - t) / 120) : 1);
      ctx.globalAlpha = Math.max(0, fade);
      ctx.drawImage(this.px!, 0, 0, VW, VH);
      ctx.globalAlpha = 1;
    }
    if (this.bars) {
      const b = this.bars;
      if (t >= b.until) this.bars = null;
      else {
        const open = Math.min(1, (t - b.t0) / 160);
        const close = Math.min(1, (b.until - t) / b.closeMs);
        const h = Math.round(18 * Math.min(open, close));
        if (h > 0) {
          ctx.fillStyle = '#05040c';
          ctx.fillRect(0, 0, VW, h);
          ctx.fillRect(0, VH - h, VW, h);
          ctx.fillStyle = b.color;
          ctx.fillRect(0, h, VW, 1);
          ctx.fillRect(0, VH - h - 1, VW, 1);
        }
      }
    }
    if (this.stamp) {
      const s = this.stamp;
      if (t >= s.until) this.stamp = null;
      else this.drawStamp(ctx, s, (t - s.t0) / (s.until - s.t0));
    }
  }

  private drawStamp(ctx: CanvasRenderingContext2D, s: Stamp, k: number) {
    // slams in big, holds, then breaks up
    const pop = k < 0.1 ? 2.6 - (k / 0.1) * 1.6 : k < 0.16 ? 1 - Math.sin(((k - 0.1) / 0.06) * Math.PI) * 0.08 : 1;
    const out = k > 0.8 ? (k - 0.8) / 0.2 : 0;
    const cx = VW / 2;
    const cy = VH / 2 - 6;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.08);
    ctx.scale(pop * (1 + out * 0.3), pop * (1 - out * 0.7));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 1 - out;
    // a slash of colour behind the word
    ctx.fillStyle = s.color2;
    ctx.beginPath();
    ctx.moveTo(-120, -6);
    ctx.lineTo(120, -12);
    ctx.lineTo(116, 10);
    ctx.lineTo(-124, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#05040c';
    ctx.fillRect(-130, 14, 260, 2);
    ctx.font = 'bold 30px Galmuri11, monospace';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#05040c';
    ctx.strokeText(s.text, 0, 0);
    ctx.fillStyle = s.color;
    ctx.fillText(s.text, 2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(s.text, 0, 0);
    if (s.sub) {
      ctx.font = 'bold 9px Galmuri11, monospace';
      ctx.lineWidth = 3;
      ctx.strokeText(s.sub, 0, 22);
      ctx.fillStyle = s.color;
      ctx.fillText(s.sub, 0, 22);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Paints focus / speed lines into the 1× pixel buffer. */
  private paintLines(beat: number, f: (FocusLines & { cx: number; cy: number }) | null, sp: SpeedLines | null) {
    if (!this.px) this.px = makeCanvas(VW, VH);
    const g = this.px.getContext('2d')!;
    const img = g.createImageData(VW, VH);
    const buf = new Uint32Array(img.data.buffer);
    const rand = rng(beat * 7919 + 13);
    const put = (x: number, y: number, c: number) => {
      if (x >= 0 && y >= 0 && x < VW && y < VH) buf[y * VW + x] = c;
    };
    if (f) {
      const white = abgr('#ffffff', 235);
      const col = abgr(f.color, 235);
      const edge = abgr('#05040c', 200);
      for (let i = 0; i < f.n; i++) {
        const a = (i / f.n) * Math.PI * 2 + (rand() - 0.5) * (Math.PI / f.n) * 1.6;
        const inner = f.r * (0.85 + rand() * 0.9);
        const width = rand() < 0.25 ? 2 : 1;
        const c = rand() < 0.3 ? col : white;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        // from the clear radius out past the screen edge, thickening outward
        for (let r = inner; r < 260; r += 0.7) {
          const x = Math.round(f.cx + dx * r);
          const y = Math.round(f.cy + dy * r);
          if (x < -2 || y < -2 || x > VW + 2 || y > VH + 2) break;
          const w = width + Math.floor((r - inner) / 70);
          for (let o = 0; o < w; o++) put(x + Math.round(-dy * o), y + Math.round(dx * o), c);
          if (r - inner < 3) put(x + Math.round(-dy * w), y + Math.round(dx * w), edge);
        }
      }
    }
    if (sp) {
      const white = abgr('#ffffff', 210);
      const col = abgr(sp.color, 210);
      for (let i = 0; i < 26; i++) {
        const y = Math.floor(rand() * VH);
        const len = 20 + Math.floor(rand() * 70);
        const x0 = Math.floor(rand() * (VW + len)) - len;
        const c = rand() < 0.35 ? col : white;
        for (let x = 0; x < len; x++) {
          // tapered tail
          if (x < len * 0.25 && (x & 1)) continue;
          put(sp.dir > 0 ? x0 + x : x0 + len - x, y, c);
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
}
