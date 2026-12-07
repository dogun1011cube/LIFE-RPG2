import React, { useEffect, useMemo, useRef, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { getItem, RARITY_INFO } from '../data/items';
import { getMonster } from '../data/monsters';
import { monsterSkills } from '../data/monsterSkills';
import { affinityOf, ATK_INFO } from '../data/characters';
import { getRank } from '../data/ranks';
import type { GameState, ItemDef, RankId, SfxName } from '../game/types';
import { HOLO_RARITIES, isAscended, RARITIES, type Rarity } from '../game/types';
import { iconCanvas, monsterCanvas, pixelImg, spriteCanvas, toDataURL } from '../render/draw';
import { heroPalette, heroSprite } from './heroLook';

// ── Window ──────────────────────────────────────────────────
export function Win(props: {
  title?: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  color?: 'gold' | 'red' | 'purple';
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={props.id} className={`win ${props.color || ''} ${props.className || ''}`} style={props.style}>
      {props.title && (
        <div className="win-title">
          <span>{props.title}</span>
          {props.sub && <span className="sub">{props.sub}</span>}
          <span className="grow" />
          {props.right}
        </div>
      )}
      {props.children}
    </section>
  );
}

// ── Button ──────────────────────────────────────────────────
export function Btn(
  props: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'gold' | 'purple' | 'red' | 'green' | 'ghost';
    size?: 'sm' | 'lg';
    block?: boolean;
    sfx?: SfxName | null;
  },
) {
  const { variant, size, block, sfx = 'click', className, onClick, ...rest } = props;
  return (
    <button
      type="button"
      {...rest}
      className={`btn ${variant || ''} ${size || ''} ${block ? 'block' : ''} ${className || ''}`}
      onClick={(e) => {
        if (sfx) playSfx(sfx);
        onClick?.(e);
      }}
    />
  );
}

// ── Bar ─────────────────────────────────────────────────────
export function Bar(props: { kind: 'hp' | 'mp' | 'exp' | 'st' | 'boss' | 'plain'; value: number; max: number; label?: React.ReactNode; size?: 'thin' | 'tall'; className?: string }) {
  const pct = props.max > 0 ? Math.max(0, Math.min(100, (props.value / props.max) * 100)) : 0;
  return (
    <div className={`bar ${props.kind} ${props.size || ''} ${props.className || ''}`} role="progressbar" aria-valuenow={Math.round(props.value)} aria-valuemax={props.max}>
      <div className="ghost" style={{ width: pct + '%' }} />
      <div className="fill" style={{ width: pct + '%' }} />
      {props.label !== undefined && <div className="label">{props.label}</div>}
    </div>
  );
}

// ── Pixel icons ─────────────────────────────────────────────
export function useIconUrl(icon: string, tint?: string) {
  return useMemo(() => toDataURL(iconCanvas(icon, tint || '#8d94c4'), 4), [icon, tint]);
}

export function PixelIcon(props: { icon: string; tint?: string; size?: number; className?: string; title?: string }) {
  const url = useIconUrl(props.icon, props.tint);
  const s = props.size ?? 24;
  return <img className={`pixel ${props.className || ''}`} src={url} width={s} height={s} alt={props.title || ''} title={props.title} draggable={false} />;
}

export function ItemIcon(props: { item: ItemDef | string; size?: number }) {
  const def = typeof props.item === 'string' ? getItem(props.item) : props.item;
  return <PixelIcon icon={def.icon} tint={def.tint || RARITY_INFO[def.rarity].color} size={props.size ?? 36} title={def.name} />;
}

export function ItemSlot(props: {
  item: ItemDef | string;
  qty?: number;
  plus?: number;
  equipped?: boolean;
  selected?: boolean;
  locked?: boolean;
  onClick?: () => void;
  /** Right-click handler (used to lock / unlock items). */
  onRightClick?: () => void;
  size?: number;
  /** Number of socketed runes (shown as small diamonds). */
  runes?: number;
  /** Transcendence ★ (shown after the +level). */
  star?: number;
}) {
  const def = typeof props.item === 'string' ? getItem(props.item) : props.item;
  const asc = isAscended(def.rarity);
  return (
    <div
      className={`slot rc-${def.rarity} ${asc ? `asc asc-${def.rarity}` : ''} ${props.selected ? 'sel' : ''} ${props.locked ? 'locked' : ''}`}
      onClick={() => {
        playSfx('select');
        props.onClick?.();
      }}
      onContextMenu={
        props.onRightClick
          ? (e) => {
              e.preventDefault();
              props.onRightClick!();
            }
          : undefined
      }
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') props.onClick?.();
      }}
      title={props.onRightClick ? `${def.name}${props.locked ? ' (잠김)' : ''} — 우클릭: ${props.locked ? '잠금 해제' : '잠금'}` : def.name}
      style={props.size ? { width: props.size, height: props.size } : undefined}
    >
      <ItemIcon item={def} />
      {asc && <AscendedLayers def={def} />}
      {props.locked ? <PixelIcon icon="lock" tint="#ffd43b" size={14} className="lock-badge" /> : null}
      {props.plus || props.star ? (
        <span className="plus">
          {props.plus ? `+${props.plus}` : ''}
          {props.star ? <b className="star-t">★{props.star}</b> : null}
        </span>
      ) : null}
      {props.qty && props.qty > 1 ? <span className="qty">×{props.qty}</span> : null}
      {props.equipped ? <span className="eq">E</span> : null}
      {props.runes ? <span className="rune-dots">{'◆'.repeat(props.runes)}</span> : null}
    </div>
  );
}

/** Holographic icon overlay (Ultra S and above) + light sweep for the grades above Mythic. */
export function AscFx({ icon, tint, rarity, size = 36, blend }: { icon: string; tint: string; rarity: Rarity; size?: number; blend?: 'color' }) {
  const url = useIconUrl(icon, tint);
  const holo = HOLO_RARITIES.includes(rarity);
  return (
    <>
      {holo && (
        <span
          className={`asc-holo ${blend ? 'blend-' + blend : ''}`}
          style={{ width: size, height: size, WebkitMaskImage: `url(${url})`, maskImage: `url(${url})` }}
        />
      )}
      <span className="asc-shine" />
    </>
  );
}

export function AscendedLayers({ def, size = 36 }: { def: ItemDef; size?: number }) {
  return <AscFx icon={def.icon} tint={def.tint || RARITY_INFO[def.rarity].color} rarity={def.rarity} size={size} />;
}

export function RarityText(props: { rarity: ItemDef['rarity']; children?: React.ReactNode }) {
  return <span className={`r-${props.rarity}`}>{props.children ?? RARITY_INFO[props.rarity].ko}</span>;
}

// ── Sprites ─────────────────────────────────────────────────
export function MonsterSprite(props: { id: string; scale?: number; className?: string; silhouette?: boolean }) {
  const img = useMemo(() => pixelImg(monsterCanvas(props.id), props.scale ?? 4), [props.id, props.scale]);
  const def = getMonster(props.id);
  return (
    <span className={`mon-sprite ${def.float ? 'float' : ''} ${def.family === 'slime' ? 'slime' : ''} ${props.className || ''}`} style={props.silhouette ? { filter: 'brightness(0) opacity(.6)' } : undefined}>
      {def.crown && <img className="pixel crown" {...pixelImg(spriteCanvas('crown'), Math.max(2, Math.round((props.scale ?? 4) * 0.75)))} alt="" />}
      <img className="pixel" {...img} alt={def.name} draggable={false} />
    </span>
  );
}

export function HeroSprite(props: { state: GameState; scale?: number; className?: string }) {
  const pal = heroPalette(props.state);
  const key = JSON.stringify(pal);
  const sprite = heroSprite(props.state);
  const img = useMemo(() => pixelImg(spriteCanvas(sprite, pal), props.scale ?? 6), [key, sprite, props.scale]); // eslint-disable-line react-hooks/exhaustive-deps
  const auraId = props.state.player.cosmetics.aura;
  const aura = auraId ? getItem(auraId).cosmetic?.value : null;
  return (
    <span className={`hero-sprite ${props.className || ''} ${aura ? 'has-aura' : ''}`} style={aura ? ({ ['--aura' as string]: aura === 'rainbow' ? '#ff4d6d' : aura } as React.CSSProperties) : undefined}>
      {aura && <span className={`aura ${aura === 'rainbow' ? 'rainbow' : ''}`} />}
      <img className="pixel" {...img} alt="캐릭터" draggable={false} />
    </span>
  );
}

// ── Rank badge ──────────────────────────────────────────────
export function RankBadge(props: { rank: RankId; size?: 'lg' | 'xl' }) {
  const def = getRank(props.rank);
  return (
    <span className={`rank ${props.size || ''}`} style={{ ['--rc' as string]: def.color } as React.CSSProperties} title={`랭크 ${def.id} · ${def.title}`}>
      {def.id}
    </span>
  );
}

/** Head-and-shoulders crop of the active hero inside a gold frame (HUD, lobby banner). */
export function HeroPortrait(props: { s: GameState; size?: number; className?: string }) {
  const size = props.size ?? 44;
  const scale = Math.max(2, Math.round(size / 11));
  const img = pixelImg(spriteCanvas(heroSprite(props.s), heroPalette(props.s)), scale);
  return (
    <span className={`hero-portrait ${props.className || ''}`} style={{ width: size, height: size }}>
      <img className="pixel" {...img} alt="" draggable={false} style={{ marginTop: -Math.round(scale * 0.5) }} />
    </span>
  );
}

// ── Modal ───────────────────────────────────────────────────
export function Modal(props: { onClose?: () => void; children: React.ReactNode; wide?: boolean; color?: 'gold' | 'red' | 'purple'; title?: React.ReactNode; sub?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose?.()}>
      <Win className={`modal ${props.wide ? 'wide' : ''}`} color={props.color} title={props.title} sub={props.sub}>
        {props.children}
      </Win>
    </div>
  );
}

// ── Animated number ─────────────────────────────────────────
export function Ticker(props: { value: number; duration?: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(props.value);
  const fromRef = useRef(props.value);
  useEffect(() => {
    const from = fromRef.current;
    const to = props.value;
    if (from === to) return;
    const t0 = performance.now();
    const dur = props.duration ?? 600;
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else fromRef.current = to;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      fromRef.current = to;
    };
  }, [props.value, props.duration]);
  return <span className="num">{props.format ? props.format(shown) : shown.toLocaleString()}</span>;
}

export function StatLine(props: { icon: string; tint: string; label: string; value: React.ReactNode }) {
  return (
    <div className="stat-line">
      <PixelIcon icon={props.icon} tint={props.tint} size={16} />
      <span className="muted">{props.label}</span>
      <span className="grow" />
      <b className="num">{props.value}</b>
    </div>
  );
}

// ── Paging (big lists: thousands of items / pets) ───────────
/**
 * Shows a long list one page at a time — rendering thousands of slots at once
 * made the inventory, synthesis and sell screens lag. The page goes back to 1
 * whenever `resetKey` changes (e.g. a filter tab).
 */
export function usePaged<T>(list: T[], size: number, resetKey: string | number = '') {
  const [st, setSt] = useState({ page: 0, key: resetKey });
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(st.key === resetKey ? st.page : 0, pages - 1);
  return {
    items: list.slice(page * size, page * size + size),
    page,
    pages,
    total: list.length,
    setPage: (p: number) => setSt({ page: Math.max(0, Math.min(pages - 1, p)), key: resetKey }),
  };
}

/** Grades whose slots animate (glow, spinning frame, shine). */
const ANIMATED_FROM = RARITIES.indexOf('legendary');
/** More animated slots than this on one page → their effects rest until hovered / selected. */
export const CALM_AT = 16;

/** " calm" for a grid page holding many animated grades (keeps big grids smooth), else "". */
export function calmClass(rarities: Iterable<Rarity>) {
  let n = 0;
  for (const r of rarities) if (RARITIES.indexOf(r) >= ANIMATED_FROM && ++n > CALM_AT) return ' calm';
  return '';
}

export function Pager(props: { page: number; pages: number; total: number; setPage: (p: number) => void; unit?: string }) {
  const { page, pages, total, setPage } = props;
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn ghost sm" disabled={page === 0} onClick={() => setPage(0)} aria-label="첫 페이지">
        «
      </button>
      <button className="btn ghost sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="이전 페이지">
        ◀
      </button>
      <span className="small num">
        {page + 1} / {pages} <span className="tiny muted">(총 {total.toLocaleString()}{props.unit ?? '개'})</span>
      </span>
      <button className="btn ghost sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="다음 페이지">
        ▶
      </button>
      <button className="btn ghost sm" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)} aria-label="마지막 페이지">
        »
      </button>
    </div>
  );
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

// ── Monster skill info (bestiary / tower) ───────────────────
export function MonsterSkillInfo(props: { id: string; compact?: boolean }) {
  const kit = monsterSkills(props.id);
  const aff = affinityOf(props.id);
  if (!kit) return null;
  return (
    <div className={`mskill-box ${props.compact ? 'compact' : ''}`}>
      {(aff.weak.length > 0 || aff.resist.length > 0 || aff.immune.length > 0) && (
        <div className="aff-row tiny">
          {aff.weak.map((t) => (
            <span key={'w' + t} className="aff weak" style={{ ['--tc' as string]: ATK_INFO[t].color } as React.CSSProperties}>
              약점 {ATK_INFO[t].ko}
            </span>
          ))}
          {aff.resist.map((t) => (
            <span key={'r' + t} className="aff resist">
              내성 {ATK_INFO[t].ko}
            </span>
          ))}
          {aff.immune.map((t) => (
            <span key={'i' + t} className="aff immune">
              면역 {ATK_INFO[t].ko}
            </span>
          ))}
        </div>
      )}
      <div className="mskill">
        <span className="tag" style={{ background: 'var(--cyan)' }}>고유</span> <b>{kit.sig.name}</b>
        {!props.compact && <div className="tiny muted">{kit.sig.desc}</div>}
      </div>
      <div className="mskill ult">
        <span className="tag" style={{ background: 'var(--red)', color: '#fff' }}>궁극기</span> <b>{kit.ult.name}</b>
        {!props.compact && (
          <div className="tiny muted">
            {kit.ult.desc} {kit.ult.charge ? '(한 턴 전에 예고 — 방어하세요)' : '(즉시 발동)'}
          </div>
        )}
      </div>
    </div>
  );
}
