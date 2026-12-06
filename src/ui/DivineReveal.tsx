import { useEffect, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { Btn } from './components';

/** Light (angel) and dark (demon) colours of the Divine effects. */
export const DIVINE_COLORS = ['#ffffff', '#ffe066', '#ff9cf2', '#ff2d55', '#8f3dff', '#fff3bf', '#a3123a', '#ffe98a'];

/**
 * Full-screen Divine ceremony (Divine gear, the World Creator): charge → white flash →
 * gold-and-crimson rays, rings, sparks → title, then the info box. Re-colours the GOD reveal.
 */
export function DivineReveal(props: { title: string; sub: string; label: string; art: React.ReactNode; cta: string; onClose: () => void; children?: React.ReactNode }) {
  const { onClose } = props;
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 900);
    const t2 = setTimeout(() => setPhase(2), 2000);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  useEffect(() => {
    if (phase === 1) playSfx('explode');
  }, [phase]);
  return (
    <div
      className={`god-reveal evo-reveal divine-reveal ph-${phase}`}
      style={{ ['--c1' as string]: '#ff9cf2', ['--c2' as string]: '#ffe066' } as React.CSSProperties}
      role="dialog"
      aria-label={props.label}
      onClick={() => phase >= 2 && onClose()}
    >
      <div className="gr-bg" />
      <div className="gr-rays" />
      <div className="gr-rays gr-rays2" />
      <div className="gr-ring r1" />
      <div className="gr-ring r2" />
      <div className="gr-ring r3" />
      <div className="gr-sparks" aria-hidden>
        {Array.from({ length: 36 }, (_, i) => (
          <i key={i} style={{ ['--a' as string]: `${(i * 360) / 36}deg`, ['--d' as string]: `${130 + (i % 4) * 55}px`, ['--t' as string]: `${(i % 9) * 0.08}s`, ['--c' as string]: DIVINE_COLORS[i % DIVINE_COLORS.length] } as React.CSSProperties} />
        ))}
      </div>
      <div className="gr-flash" />
      <div className="gr-center">
        <div className="gr-pet divine-art">
          <span className="gr-halo" />
          {props.art}
        </div>
        <div className="gr-title" data-text={props.title}>
          {props.title}
        </div>
        <div className="gr-sub">{props.sub}</div>
        {phase >= 2 && (
          <div className="gr-info" onClick={(e) => e.stopPropagation()}>
            {props.children}
            <Btn variant="gold" onClick={onClose}>
              {props.cta}
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}
