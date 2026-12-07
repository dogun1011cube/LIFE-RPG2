import { useEffect, useRef } from 'react';
import { drawLobby, LH, LW } from '../render/lobby';
import { monsterCanvas, RES, spriteCanvas } from '../render/draw';
import type { HeroSpriteId } from '../render/sprites';

/** The animated night-valley backdrop of the home lobby (hero + slime in front of the Tower of Trials). */
export function LobbyScene(props: { heroSprite: HeroSpriteId; heroPalette: Record<string, string>; aura?: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const palKey = JSON.stringify(props.heroPalette);
  useEffect(() => {
    const c = ref.current!;
    c.width = LW * RES;
    c.height = LH * RES;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(RES, 0, 0, RES, 0, 0);
    const actors = { hero: spriteCanvas(props.heroSprite, props.heroPalette), slime: monsterCanvas('slime_green'), aura: props.aura };
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) {
      drawLobby(ctx, 2, actors);
      return;
    }
    // draw only while the scene is on screen (saves battery when the page is scrolled down)
    let visible = true;
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => (visible = e.isIntersecting)) : null;
    io?.observe(c);
    let raf = 0;
    const loop = (now: number) => {
      if (visible) drawLobby(ctx, now / 1000, actors);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
    };
  }, [props.heroSprite, palKey, props.aura]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} className="pixel lobby-canvas" aria-label="시련의 탑이 보이는 밤의 마을" role="img" />;
}
