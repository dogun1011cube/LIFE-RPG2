import { describe, expect, it } from 'vitest';
import { Camera, WIDE } from './camera';
import { VH, VW } from './backgrounds';
import { vfxDuration, vfxFrame, vfxRamp } from './fxSheets';

/** A ctx stand-in that records the last transform. */
function fakeCtx() {
  const m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  return {
    m,
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
      Object.assign(m, { a, b, c, d, e, f });
    },
  } as unknown as CanvasRenderingContext2D & { m: typeof m };
}

/** Where a world point lands in device pixels under the recorded transform. */
function project(ctx: { m: { a: number; b: number; c: number; d: number; e: number; f: number } }, x: number, y: number) {
  const { a, b, c, d, e, f } = ctx.m;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

describe('battle camera', () => {
  it('starts wide: the identity at RES', () => {
    const cam = new Camera();
    const ctx = fakeCtx();
    cam.apply(ctx, 2);
    expect(ctx.m).toEqual({ a: 2, b: 0, c: -0, d: 2, e: 0, f: 0 });
    expect(cam.busy).toBe(false);
  });

  it('never shows past the edge of the stage, even zoomed and tilted at a corner', () => {
    for (const rot of [0, 0.05, -0.12, 0.3]) {
      for (const zoom of [1, 1.5, 2.5]) {
        const cam = new Camera();
        cam.go({ x: 0, y: 0, zoom, rot }, 0, 0);
        const ctx = fakeCtx();
        cam.apply(ctx, 1);
        // invert the transform for each screen corner: it must land inside the world
        const { a, b, c, d, e, f } = ctx.m;
        const det = a * d - b * c;
        for (const [sx, sy] of [
          [0, 0],
          [VW, 0],
          [0, VH],
          [VW, VH],
        ]) {
          const wx = (d * (sx - e) - c * (sy - f)) / det;
          const wy = (-b * (sx - e) + a * (sy - f)) / det;
          expect(wx).toBeGreaterThanOrEqual(-1.01);
          expect(wx).toBeLessThanOrEqual(VW + 1.01);
          expect(wy).toBeGreaterThanOrEqual(-1.01);
          expect(wy).toBeLessThanOrEqual(VH + 1.01);
        }
      }
    }
  });

  it('toScreen agrees with the transform it applied', () => {
    const cam = new Camera();
    cam.go({ x: 120, y: 100, zoom: 2, rot: -0.07, flip: -1 }, 0, 0);
    const ctx = fakeCtx();
    cam.apply(ctx, 1);
    for (const [x, y] of [
      [120, 100],
      [60, 140],
      [200, 80],
    ]) {
      const p = project(ctx, x, y);
      const q = cam.toScreen(x, y);
      // the origin is rounded to whole pixels, so allow half a pixel
      expect(Math.abs(p.x - q.x)).toBeLessThan(0.51);
      expect(Math.abs(p.y - q.y)).toBeLessThan(0.51);
    }
    // reverse shot mirrors left and right around the centre
    expect(cam.toScreen(110, 100).x).toBeGreaterThan(cam.toScreen(130, 100).x);
  });

  it('tweens over scene time and lands on the shot', () => {
    const cam = new Camera();
    cam.go({ x: 100, zoom: 2 }, 400, 1000);
    cam.update(1200, 0.016);
    expect(cam.zoom).toBeGreaterThan(1);
    expect(cam.zoom).toBeLessThan(2);
    cam.update(1400, 0.016);
    expect(cam.zoom).toBe(2);
    expect(cam.x).toBe(100);
    cam.go(WIDE, 0, 1500);
    expect(cam.busy).toBe(false);
  });

  it('a punch springs back to rest', () => {
    const cam = new Camera();
    cam.punch(0.2, 0.05);
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      cam.update(i * 16, 0.016);
      peak = Math.max(peak, cam.kick);
    }
    expect(peak).toBeGreaterThan(0.05);
    expect(Math.abs(cam.kick)).toBeLessThan(0.001);
    expect(Math.abs(cam.kickRot)).toBeLessThan(0.001);
  });

  it('follows a moving point', () => {
    const cam = new Camera();
    const p = { x: 60, y: 120 };
    cam.follow(() => p, 12, 2);
    for (let i = 0; i < 60; i++) cam.update(i * 16, 0.016);
    expect(Math.abs(cam.x - 60)).toBeLessThan(1);
    expect(Math.abs(cam.zoom - 2)).toBeLessThan(0.01);
  });
});

describe('pixel VFX strips', () => {
  it('ramp runs deep → white with the skill colour in the middle', () => {
    const r = vfxRamp('#ff4400');
    expect(r).toHaveLength(5);
    expect(r[2]).toEqual([255, 68, 0]);
    expect(r[4]).toEqual([255, 255, 255]);
    const lum = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    for (let i = 1; i < 5; i++) expect(lum(r[i])).toBeGreaterThan(lum(r[i - 1]));
    // bad colours fall back to white instead of throwing
    expect(vfxRamp('nope')[2]).toEqual([255, 255, 255]);
  });

  it('frames step through the timing table and end', () => {
    expect(vfxFrame('spark', 0)).toBe(0);
    expect(vfxFrame('spark', 45)).toBe(1); // the held impact frame
    expect(vfxFrame('spark', 129)).toBe(1);
    expect(vfxFrame('spark', vfxDuration('spark') - 1)).toBe(6);
    expect(vfxFrame('spark', vfxDuration('spark'))).toBe(-1);
    for (const n of ['spark', 'slash', 'boom', 'burst'] as const) expect(vfxDuration(n)).toBeGreaterThan(300);
  });
});
