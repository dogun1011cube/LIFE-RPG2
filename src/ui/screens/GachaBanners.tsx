import { useEffect, useState } from 'react';
import { playSfx } from '../../audio/sfx';
import { ATK_INFO, CHARACTERS, getCharacter } from '../../data/characters';
import { RARITY_INFO } from '../../data/items';
import { CHAR_GACHA, ELEMENTAL_PETS, godFusionVisible, PET_GACHA, PET_RARITY_INFO, petFxRarity, PETS } from '../../data/pets';
import type { PetRarity } from '../../data/pets';
import type { CharPullResult, PetPullResult } from '../../game/pets';
import { charGachaPull, charShards, lockedCharacters, petGachaPull, shardRollRarity, unlockCharacter } from '../../game/pets';
import { CharFace } from '../CharacterPanel';
import { act, useGame } from '../../store/store';
import { Btn, PixelIcon, Win } from '../components';
import { go, useHotkey } from '../uiStore';
import type { StarTier } from '../StarFall';
import { bestTier, CardStars, StarFall } from '../StarFall';

// ─────────────────────────────────────────────────────────────
// Character & pet summon banners (the equipment banner lives in Gacha.tsx).
// ─────────────────────────────────────────────────────────────

interface Card {
  key: string;
  /** Grade shown as ★ and used for the star-fall colour. */
  tier: StarTier;
  node: React.ReactNode;
  name: React.ReactNode;
  color: string;
  label: string;
  note?: React.ReactNode;
  /** 0 = plain, 1 = good, 2 = great (sfx / glow). */
  level: number;
}

/** Charge → reveal animation shared by the two banners. */
function useReveal() {
  const [phase, setPhase] = useState<'idle' | 'charge' | 'reveal'>('idle');
  const [cards, setCards] = useState<Card[]>([]);
  const [flipped, setFlipped] = useState(0);
  useEffect(() => {
    if (phase !== 'reveal' || flipped >= cards.length) return;
    const t = setTimeout(
      () => {
        const c = cards[flipped];
        playSfx(c.level >= 2 ? 'gachaLegend' : c.level >= 1 ? 'gachaRare' : 'gachaReveal');
        setFlipped(flipped + 1);
      },
      flipped === 0 ? 150 : 220,
    );
    return () => clearTimeout(t);
  }, [phase, flipped, cards]);
  const start = (c: Card[]) => {
    setCards(c);
    setFlipped(0);
    setPhase('charge');
  };
  const done = phase === 'reveal' && flipped >= cards.length;
  const busy = phase === 'charge' || (phase === 'reveal' && !done);
  const best = cards.reduce((a, c) => (c.level > a.level ? c : a), cards[0] ?? { color: '#9b6bff', level: 0 });
  const starFall = phase === 'charge' ? <StarFall tier={bestTier(cards.map((c) => c.tier))} count={cards.length} onDone={() => setPhase('reveal')} /> : null;
  return { phase, cards, flipped, done, busy, start, close: () => setPhase('idle'), skip: () => setFlipped(cards.length), bestColor: best?.color ?? '#9b6bff', starFall };
}

/**
 * G = "이어서 소환": skips the card reveal if it is still running, otherwise pulls
 * again with the last count (1 or 10; 1 before the first pull).
 */
function useRepeatPull(r: ReturnType<typeof useReveal>, pull: (n: 1 | 10) => void, cost: (n: 1 | 10) => number, gold: number, disabled = false) {
  const [last, setLast] = useState<1 | 10 | null>(null);
  const doPull = (n: 1 | 10) => {
    setLast(n);
    pull(n);
  };
  const n = last ?? 1;
  useHotkey('g', () => {
    if (r.phase === 'charge') return;
    if (r.busy) return r.skip();
    if (disabled || gold < cost(n)) return;
    playSfx('confirm');
    doPull(n);
  });
  return { last, doPull, n, canRepeat: !disabled && gold >= cost(n) };
}

function RepeatBtn({ rp }: { rp: ReturnType<typeof useRepeatPull> }) {
  if (!rp.last) return null;
  return (
    <Btn variant="green" size="lg" disabled={!rp.canRepeat} onClick={() => rp.doPull(rp.n)}>
      이어서 소환 · {rp.n}회 <span className="kbd">G</span>
    </Btn>
  );
}

function Altar({ phase, color, hint }: { phase: string; color: string; hint: string }) {
  return (
    <div className={`altar ${phase}`} style={{ ['--best' as string]: color } as React.CSSProperties}>
      <div className="altar-rays" />
      <div className="orb">
        <div className="orb-core" />
        <div className="orb-shine" />
      </div>
      <div className="altar-base" />
      {phase === 'idle' && <div className="altar-hint small">{hint}</div>}
    </div>
  );
}

function Cards({ r }: { r: ReturnType<typeof useReveal> }) {
  if (r.phase !== 'reveal') return null;
  return (
    <div className={`gacha-cards ${r.cards.length === 1 ? 'single' : ''}`}>
      {r.cards.map((c, i) => (
        <div key={c.key + i} className={`gcard ${i < r.flipped ? 'open' : ''} ${c.level >= 2 ? 'rc-legendary' : c.level >= 1 ? 'rc-epic' : ''}`} style={{ ['--rc' as string]: c.color } as React.CSSProperties}>
          <div className="gcard-inner">
            <div className="gcard-back">?</div>
            <div className="gcard-front">
              <CardStars tier={c.tier} />
              {c.node}
              <div className="gcard-rarity">{c.label}</div>
              <div className="gcard-name">{c.name}</div>
              {c.note}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function PetIcon({ kind, size = 36 }: { kind: keyof typeof PETS; size?: number }) {
  const icon = <PixelIcon icon={'pet_' + kind} tint={PETS[kind].color} size={size} title={PETS[kind].name} />;
  // GOD: rainbow halo + golden glow wherever its icon shows up
  if (PETS[kind].god)
    return (
      <span className="god-ico" style={{ width: size, height: size }}>
        <span className="god-ico-halo" />
        {icon}
      </span>
    );
  return icon;
}

export function PetRarityText({ rarity, children }: { rarity: PetRarity; children?: React.ReactNode }) {
  return (
    <span className={`pet-rarity r-${rarity}`} style={{ color: PET_RARITY_INFO[rarity].color }}>
      {children ?? PET_RARITY_INFO[rarity].ko}
    </span>
  );
}

// ── Character banner (shards) ────────────────────────────────
export function CharBanner() {
  const s = useGame();
  const r = useReveal();
  const locked = lockedCharacters(s);
  const allOwned = locked.length === 0;
  const need = CHAR_GACHA.shardsToUnlock;
  const rp = useRepeatPull(r, (n) => pull(n), (n) => (n === 10 ? CHAR_GACHA.multi : CHAR_GACHA.single), s.player.gold, allOwned);
  const pull = (n: 1 | 10) => {
    const res = act((d, c) => charGachaPull(d, c, n));
    if (!res.ok) return;
    r.start(
      res.value.map((x: CharPullResult, i: number) => {
        const ch = getCharacter(x.charId);
        const tier = shardRollRarity(x.shards);
        return {
          key: x.charId + i,
          node: (
            <span className="shard-wrap">
              <span className="shard-art" style={{ ['--tc' as string]: ch.color } as React.CSSProperties}>
                <CharFace ch={ch} size={res.value.length === 1 ? 4 : 3} />
              </span>
              <span className="shard-count">×{x.shards}</span>
            </span>
          ),
          name: (
            <span style={{ color: ch.color }}>
              {ch.title} 조각
            </span>
          ),
          color: RARITY_INFO[tier].color,
          label: `${ch.name} · ${ATK_INFO[ch.type].ko}`,
          note: x.ready ? <div className="tiny gold-t">해금 가능! ({x.total}/{need})</div> : <div className="tiny muted">{x.total}/{need}</div>,
          tier,
          level: x.shards >= 10 ? 2 : x.shards >= 5 ? 1 : 0,
        };
      }),
    );
  };
  return (
    <div className="gacha">
      {r.starFall}
      <Win className="gacha-stage" color="purple" title="HERO SUMMON" sub="캐릭터 소환 · 조각">
        <Altar phase={r.phase} color={r.bestColor} hint={allOwned ? '모든 캐릭터를 모았어요!' : `동료의 조각을 모은다 · ${need}개면 해금`} />
        <Cards r={r} />
        <div className="gacha-actions">
          {r.done && (
            <>
              <Btn variant="ghost" onClick={r.close}>
                닫기
              </Btn>
              <RepeatBtn rp={rp} />
            </>
          )}
          <Btn variant="purple" size="lg" disabled={allOwned || r.busy || s.player.gold < CHAR_GACHA.single} onClick={() => rp.doPull(1)}>
            1회 소환 · {CHAR_GACHA.single} G
          </Btn>
          <Btn variant="gold" size="lg" disabled={allOwned || r.busy || s.player.gold < CHAR_GACHA.multi} onClick={() => rp.doPull(10)}>
            10회 소환 · {CHAR_GACHA.multi.toLocaleString()} G <span className="kbd">조각 {CHAR_GACHA.multiGuarantee}개 묶음 1회 확정</span>
          </Btn>
        </div>
        <div className="row between small" style={{ marginTop: 8 }}>
          <span>
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b>
          </span>
          <span className="tiny dim">
            <span className="kbd">G</span> 이어서 소환
          </span>
          <span className="muted">{allOwned ? '모든 캐릭터 보유' : `조각 ${need}개 = 캐릭터 1명`}</span>
        </div>
      </Win>
      <Win className="gacha-info" title="CHARACTERS" sub="조각 · 해금">
        <div className="col">
          {CHARACTERS.map((c) => {
            const owned = s.ownedCharacters.includes(c.id);
            const have = charShards(s, c.id);
            const ready = !owned && have >= need;
            return (
              <div key={c.id} className={`char-line ${owned ? 'owned' : ''} ${ready ? 'ready' : ''}`}>
                <span className={`char-mini ${owned || have > 0 ? '' : 'silhouette'}`}>
                  <CharFace ch={c} size={2} />
                </span>
                <span className="grow col" style={{ gap: 2 }}>
                  <span>
                    <b style={{ color: c.color }}>{c.title}</b> <span className="tiny muted">{c.name} · {ATK_INFO[c.type].ko}</span>
                  </span>
                  {!owned && (
                    <span className="shard-bar">
                      <span style={{ width: Math.min(100, (have / need) * 100) + '%', background: c.color }} />
                      <b className="tiny">
                        {have}/{need}
                      </b>
                    </span>
                  )}
                </span>
                {owned ? (
                  <span className="tag" style={{ background: 'var(--green)', color: '#000' }}>
                    보유
                  </span>
                ) : ready ? (
                  <Btn size="sm" variant="gold" onClick={() => act((d, cx) => unlockCharacter(d, cx, c.id))}>
                    해금
                  </Btn>
                ) : (
                  <span className="tiny dim">{need - have}개 남음</span>
                )}
              </div>
            );
          })}
          <div className="sep" />
          <div className="tiny muted">
            · 매 소환마다 아직 없는 캐릭터 중 한 명의 <b>조각</b>이 나와요. (꽝 없음)
            <br />· 조각 개수: {CHAR_GACHA.shardRolls.map(([n, w]) => `${n}개 ${Math.round((w / CHAR_GACHA.shardRolls.reduce((a, [, x]) => a + x, 0)) * 100)}%`).join(' · ')}
            <br />· 10회 소환은 조각 {CHAR_GACHA.multiGuarantee}개 이상 묶음이 1번 확정.
            <br />· 조각 {need}개를 모으면 <b>해금</b> 버튼이 생겨요. 50개를 넘긴 조각은 해금할 때 1개당 {CHAR_GACHA.leftoverGold} G로 바꿔 드려요.
            <br />· 이미 가진 캐릭터의 조각은 나오지 않아요.
          </div>
        </div>
      </Win>
    </div>
  );
}

// ── Pet banner ───────────────────────────────────────────────
export function PetBanner() {
  const s = useGame();
  const r = useReveal();
  const rp = useRepeatPull(r, (n) => pull(n), (n) => (n === 10 ? PET_GACHA.multi : PET_GACHA.single), s.player.gold);
  const pull = (n: 1 | 10) => {
    const res = act((d, c) => petGachaPull(d, c, n));
    if (!res.ok) return;
    r.start(
      res.value.map((x: PetPullResult) => ({
        key: x.uid,
        node: <PetIcon kind={x.kind} size={res.value.length === 1 ? 72 : 44} />,
        name: <PetRarityText rarity={x.rarity}>{PETS[x.kind].name}</PetRarityText>,
        color: PET_RARITY_INFO[x.rarity].color,
        label: PET_RARITY_INFO[x.rarity].en,
        note: x.pity ? <div className="tiny red-t">천장 보장!</div> : <div className="tiny muted">{PETS[x.kind].title}</div>,
        tier: petFxRarity(x.rarity),
        level: x.rarity === 'legendary' ? 2 : x.rarity === 'epic' || x.rarity === 'rare' ? 1 : 0,
      })),
    );
  };
  return (
    <div className="gacha">
      {r.starFall}
      <Win className="gacha-stage" color="purple" title="SPIRIT SUMMON" sub="펫 소환">
        <Altar phase={r.phase} color={r.bestColor} hint="여섯 원소의 정령을 부른다" />
        <Cards r={r} />
        <div className="gacha-actions">
          {r.done && (
            <>
              <Btn variant="ghost" onClick={r.close}>
                닫기
              </Btn>
              <Btn variant="ghost" onClick={() => go('pets')}>
                펫 관리 →
              </Btn>
              <RepeatBtn rp={rp} />
            </>
          )}
          <Btn variant="purple" size="lg" disabled={r.busy || s.player.gold < PET_GACHA.single} onClick={() => rp.doPull(1)}>
            1회 소환 · {PET_GACHA.single} G
          </Btn>
          <Btn variant="gold" size="lg" disabled={r.busy || s.player.gold < PET_GACHA.multi} onClick={() => rp.doPull(10)}>
            10회 소환 · {PET_GACHA.multi.toLocaleString()} G <span className="kbd">희귀 1마리 이상 확정</span>
          </Btn>
        </div>
        <div className="row between small" style={{ marginTop: 8 }}>
          <span>
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b> · 펫 {s.pets.length}마리
          </span>
          <span className="tiny dim">
            <span className="kbd">G</span> 이어서 소환
          </span>
          <span className="muted">
            영웅 확정까지 <b className="gold-t">{PET_GACHA.pity - s.gacha.petPity}</b>회
          </span>
        </div>
      </Win>
      <Win className="gacha-info" title="RATES" sub="확률표">
        <div className="col">
          {PET_GACHA.rates.map(([rr, p]) => (
            <div key={rr} className="rate-row">
              <PetRarityText rarity={rr}>{PET_RARITY_INFO[rr].en}</PetRarityText>
              <span className="tiny muted">{PET_RARITY_INFO[rr].ko}</span>
              <span className="grow rate-track">
                <span style={{ width: Math.max(2, p * 1.6) + '%', background: PET_RARITY_INFO[rr].color }} />
              </span>
              <b className="num">{p}%</b>
            </div>
          ))}
          <div className="row wrap" style={{ gap: 6, justifyContent: 'center', margin: '6px 0' }}>
            {ELEMENTAL_PETS.map((k) => (
              <span key={k} className="pet-chip" title={PETS[k].desc}>
                <PetIcon kind={k} size={20} /> {PETS[k].title}({PETS[k].name})
              </span>
            ))}
          </div>
          <div className="sep" />
          <div className="tiny muted">
            · 여섯 정령이 같은 확률로 나와요. 신화 이상 등급은 소환으로는 나오지 않고 <b>합성</b>으로만 만들 수 있어요.
            <br />· {PET_GACHA.pity}회 동안 영웅 이상이 안 나오면 다음 소환은 영웅 확정. 10회 소환은 희귀 이상 1마리 확정.
            <br />· 같은 정령·같은 등급 3마리 → 한 등급 위 (펫 화면에서 합성). 정령은 신화 → <span className="r-s">S</span> → <span className="r-ss">SS</span> → <span className="r-sss">SSS</span> → <span className="r-ultra">울트라S</span>까지.
            <br />· 신화 <b>물+바람+빛</b> → <span style={{ color: PET_RARITY_INFO.secret.color }}>천사 (SECRET)</span>, 신화 <b>불+어둠+파괴</b> → <span style={{ color: PET_RARITY_INFO.secret.color }}>악마 (SECRET)</span>
            <br />· 천사·악마 3마리 → <span className="r-supersecret">슈퍼 시크릿</span> → <span className="r-universal">유니버셜 시크릿</span>
            {godFusionVisible(s) && (
              <>
                <br />· <span className="r-universal">유니버셜 시크릿</span> 천사 ×3 + 악마 ×3 → <span className="pet-rarity r-god">GOD</span> (모든 펫의 능력을 가진 창세의 신)
              </>
            )}
          </div>
        </div>
      </Win>
    </div>
  );
}
