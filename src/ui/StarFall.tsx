import { useEffect, useRef } from 'react';
import { playSfx } from '../audio/sfx';
import type { Rarity } from '../game/types';
import { RARITIES } from '../game/types';

// ─────────────────────────────────────────────────────────────
// Summon "star fall": a pixel-art night sky where shooting stars streak
// down, coloured by the best grade of the pull, and burst on landing.
// Click / any key skips it. Drawn on a small canvas scaled up crisp.
// ─────────────────────────────────────────────────────────────

export type StarTier = Rarity;

const TIER_ORDER: StarTier[] = RARITIES;

/** [main, light] colours of the star trail per grade. */
const TIER_COLORS: Record<StarTier, [string, string]> = {
  common: ['#8fb8ff', '#e7f0ff'],
  uncommon: ['#8fb8ff', '#e7f0ff'],
  rare: ['#4dabf7', '#d0ebff'],
  epic: ['#b57bff', '#efe2ff'],
  legendary: ['#ffc531', '#fff4c2'],
  mythic: ['#ff4d6d', '#ffd6de'],
  s: ['#ffb300', '#fff3b0'],
  ss: ['#ff3d8b', '#ffd1e6'],
  sss: ['#29e3ff', '#e6fdff'],
  ultra: ['#3dffb0', '#d4ff5c'],
  secret: ['#ffffff', '#ffffff'],
  supersecret: ['#ffffff', '#ffffff'],
  universal: ['#ffffff', '#ffffff'],
  divine: ['#ff9cf2', '#ffffff'],
};

/** Secret grades streak in shifting rainbow colours. */
const rainbow = (t: StarTier) => TIER_ORDER.indexOf(t) >= TIER_ORDER.indexOf('secret');

/** Number of ★ shown on a result card (S and above: 7, coloured by grade). */
export const STAR_COUNT: Record<StarTier, number> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythic: 6, s: 7, ss: 7, sss: 7, ultra: 7, secret: 7, supersecret: 7, universal: 7, divine: 7 };

export function bestTier(tiers: StarTier[]): StarTier {
  return tiers.reduce<StarTier>((a, t) => (TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(a) ? t : a), 'common');
}

const W = 320;
const H = 180;

interface Meteor {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  start: number;
  dur: number;
  size: number;
  color: [string, string];
  main: boolean;
  trail: { x: number; y: number }[];
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
}

function hsl(t: number) {
  return `hsl(${Math.floor((t * 360) % 360)},95%,70%)`;
}

export function StarFall({ tier, count, onDone }: { tier: StarTier; count: number; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(false);
  const finish = useRef(onDone);
  finish.current = onDone;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const reduce = document.body.classList.contains('reduce-motion');
    const high = TIER_ORDER.indexOf(tier) >= TIER_ORDER.indexOf('legendary');
    const color = TIER_COLORS[tier];
    const impactAt = reduce ? 150 : 1450;
    const endAt = reduce ? 650 : high ? 2700 : 2250;

    // sky stars
    const sky = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.85, p: Math.random() * 6, b: Math.random() < 0.15 }));
    // meteors: the main one lands in the middle; extra small ones for multi-pulls fly past
    const meteors: Meteor[] = [{ x0: W + 30, y0: -30, x1: W * 0.5, y1: H * 0.56, start: 350, dur: 1100, size: high ? 3 : 2, color, main: true, trail: [] }];
    const extra = count > 1 ? Math.min(4, 1 + Math.floor(count / 3)) : 0;
    for (let i = 0; i < extra; i++) {
      const sx = W * (0.55 + Math.random() * 0.5);
      meteors.push({ x0: sx + 40, y0: -20 - Math.random() * 30, x1: sx - 230, y1: H + 30, start: 150 + i * 170 + Math.random() * 120, dur: 900 + Math.random() * 300, size: 1, color: i === 0 && TIER_ORDER.indexOf(tier) >= 3 ? TIER_COLORS.rare : TIER_COLORS.common, main: false, trail: [] });
    }
    const sparks: Spark[] = [];
    let impacted = false;
    const t0 = performance.now();
    let raf = 0;
    playSfx('gachaCharge');

    const px = (x: number, y: number, c: string, s = 1) => {
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x), Math.round(y), s, s);
    };

    const frame = () => {
      const el = performance.now() - t0;
      const t = el / 1000;
      // sky
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#05061a');
      g.addColorStop(0.7, '#130c33');
      g.addColorStop(1, '#2a1546');
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (const s of sky) {
        const a = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.6 + s.p));
        ctx.globalAlpha = a;
        px(s.x, s.y, s.b ? '#fff7d6' : '#c9d3ff', s.b ? 2 : 1);
      }
      ctx.globalAlpha = 1;
      // horizon glow
      const hz = ctx.createRadialGradient(W / 2, H + 40, 10, W / 2, H + 40, 160);
      hz.addColorStop(0, impacted ? (rainbow(tier) ? hsl(t) : color[0]) : '#3b2a70');
      hz.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = impacted ? 0.55 : 0.35;
      ctx.fillStyle = hz;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;

      // meteors
      for (const m of meteors) {
        if (reduce) break;
        const k = (el - m.start) / m.dur;
        if (k < 0) continue;
        const e = Math.min(1, k);
        const ease = m.main ? e * e * (3 - 2 * e) * 0.15 + e * 0.85 : e;
        const x = m.x0 + (m.x1 - m.x0) * ease;
        const y = m.y0 + (m.y1 - m.y0) * ease;
        if (k <= 1) {
          m.trail.push({ x, y });
          if (m.trail.length > (m.main ? 40 : 22)) m.trail.shift();
        } else if (m.trail.length) m.trail.shift();
        const col = rainbow(tier) && m.main ? hsl(t) : m.color[0];
        // trail (fading pixels, interpolated so it stays continuous)
        for (let i = 1; i < m.trail.length; i++) {
          const a = m.trail[i - 1];
          const b = m.trail[i];
          const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
          const fade = i / m.trail.length;
          for (let s = 0; s < steps; s++) {
            const qx = a.x + ((b.x - a.x) * s) / steps;
            const qy = a.y + ((b.y - a.y) * s) / steps;
            ctx.globalAlpha = fade * 0.85;
            px(qx, qy, rainbow(tier) && m.main ? hsl(t + i / 40) : col, m.size >= 3 ? 2 : 1);
          }
        }
        ctx.globalAlpha = 1;
        if (k <= 1) {
          // head
          const s = m.size;
          px(x - s, y - s, col, s * 2 + 1);
          px(x - 1, y - 1, m.color[1], 3);
          px(x, y, '#ffffff', 1);
          if (m.main && Math.random() < 0.7) sparks.push({ x, y, vx: (Math.random() - 0.3) * 30, vy: Math.random() * 25, life: 0.5, max: 0.5, color: col });
        }
      }

      // impact
      if (!impacted && el >= impactAt) {
        impacted = true;
        playSfx(high ? 'gachaLegend' : TIER_ORDER.indexOf(tier) >= 2 ? 'gachaRare' : 'gachaReveal');
        const n = high ? 110 : 60;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = 20 + Math.random() * (high ? 120 : 80);
          sparks.push({ x: W / 2, y: H * 0.56, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 0.6 + Math.random() * 0.8, max: 1.4, color: Math.random() < 0.25 ? '#ffffff' : rainbow(tier) ? hsl(Math.random()) : color[0] });
        }
      }
      if (impacted) {
        const k = (el - impactAt) / 700;
        // expanding pixel ring
        if (k < 1) {
          const r = 6 + k * (high ? 150 : 110);
          ctx.globalAlpha = 1 - k;
          const col = rainbow(tier) ? hsl(t) : color[1];
          for (let i = 0; i < 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            px(W / 2 + Math.cos(a) * r, H * 0.56 + Math.sin(a) * r * 0.55, col, 2);
          }
          ctx.globalAlpha = 1;
        }
        // rotating light rays for Legendary+
        if (high) {
          const ka = Math.min(1, (el - impactAt) / 400) * Math.max(0, 1 - (el - impactAt - 600) / 700);
          ctx.globalAlpha = 0.35 * ka;
          ctx.fillStyle = rainbow(tier) ? hsl(t) : color[0];
          for (let i = 0; i < 8; i++) {
            const a = t * 0.8 + (i / 8) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(W / 2, H * 0.56);
            ctx.lineTo(W / 2 + Math.cos(a - 0.06) * 260, H * 0.56 + Math.sin(a - 0.06) * 260);
            ctx.lineTo(W / 2 + Math.cos(a + 0.06) * 260, H * 0.56 + Math.sin(a + 0.06) * 260);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        // flash
        const f = Math.max(0, 1 - (el - impactAt) / 450);
        if (f > 0) {
          ctx.globalAlpha = f * 0.85;
          ctx.fillStyle = f > 0.6 ? '#ffffff' : rainbow(tier) ? hsl(t) : color[1];
          ctx.fillRect(0, 0, W, H);
          ctx.globalAlpha = 1;
        }
      }

      // sparks
      for (const sp of sparks) {
        sp.life -= 1 / 60;
        sp.vy += 40 / 60;
        sp.x += sp.vx / 60;
        sp.y += sp.vy / 60;
        ctx.globalAlpha = Math.max(0, Math.min(1, sp.life / (sp.max * 0.5)));
        px(sp.x, sp.y, sp.color, 1);
      }
      ctx.globalAlpha = 1;
      for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);

      // fade out at the end
      const out = (el - (endAt - 300)) / 300;
      if (out > 0) {
        ctx.globalAlpha = Math.min(1, out);
        ctx.fillStyle = '#070a1e';
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      }
      if (el >= endAt) {
        if (!doneRef.current) {
          doneRef.current = true;
          finish.current();
        }
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const skip = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.preventDefault();
      if (!doneRef.current) {
        doneRef.current = true;
        finish.current();
      }
    };
    window.addEventListener('keydown', skip);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', skip);
    };
  }, [tier, count]);

  return (
    <div
      className="starfall"
      onClick={() => {
        if (!doneRef.current) {
          doneRef.current = true;
          finish.current();
        }
      }}
      role="presentation"
    >
      <canvas ref={ref} width={W} height={H} />
      <span className="starfall-skip">클릭하면 건너뛰기 ▶▶</span>
    </div>
  );
}

/** Row of ★ that pop in one by one when the card opens. */
export function CardStars({ tier }: { tier: StarTier }) {
  const n = STAR_COUNT[tier];
  const [c] = TIER_COLORS[tier];
  return (
    <div className={`gstars ${rainbow(tier) ? 'secret' : ''}`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="gstar" style={{ animationDelay: `${0.25 + i * 0.09}s`, color: tier === 'common' || tier === 'uncommon' ? '#ffd43b' : c }}>
          ★
        </span>
      ))}
    </div>
  );
}
