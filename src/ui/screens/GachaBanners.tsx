import { memo, useEffect, useMemo, useState } from 'react';
import { playSfx } from '../../audio/sfx';
import { ATK_INFO, CHARACTERS, FORM_SHARDS, getCharacter, WITCH, WITCH_FORMS } from '../../data/characters';
import { COPY_SHARDS } from '../../data/evolution';
import { charSummonPool, hasWitch } from '../../game/evolution';
import { charStageOf } from '../../game/progression';
import { RARITY_INFO } from '../../data/items';
import { CHAR_GACHA, ELEMENTAL_PETS, godFusionVisible, PET_GACHA, PET_RARITIES, PET_RARITY_INFO, petFxRarity, PETS } from '../../data/pets';
import type { PetRarity } from '../../data/pets';
import type { CharPullCount, CharPullResult, PetBulkResult, PetPullResult } from '../../game/pets';
import { charGachaPull, charPullGems, charPullPrice, charPullUsesEmeralds, charShards, petBulkMaxCost, petBulkMaxGems, petBulkUnitPrice, petBulkUsesEmeralds, petGachaBulk, petGachaPull, shardRollRarity, unlockCharacter } from '../../game/pets';
import { emeraldsFor, formatGems, GEM_RATE } from '../../data/gems';
import { GemAmount } from './GemShop';
import { BULK_PREMIUM, bulkPremiumPct } from '../../data/world';
import { goldIncome } from '../../data/economy';
import { CharFace, EvoFace, EvoReveal, StageBadge } from '../CharacterPanel';
import { act, useGame } from '../../store/store';
import { Btn, PixelIcon, Win } from '../components';
import { confirmDialog, go, useHotkey } from '../uiStore';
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

/** "~50회 +0% · ~100회 +10% · …" — the bulk summon premium ladder (up to `cap` pulls), for texts. */
export const premiumLadder = (cap = Infinity) =>
  BULK_PREMIUM.filter(([n], i) => n <= cap || (i > 0 && BULK_PREMIUM[i - 1][0] < cap))
    .map(([n, p]) => `~${n.toLocaleString()}회 +${p.toLocaleString()}%`)
    .join(' · ');

/** Most cells a bulk / auto summon result grid shows (the best ones when there are more). */
export const GRID_MAX = 1000;

/**
 * The cells a result grid shows: every result in pull order, or — when there are
 * more than `max` — the `max` best ones (best first, ties in pull order).
 */
export function gridPick<T>(list: readonly T[], rank: (t: T) => number, max = GRID_MAX): { v: T; i: number }[] {
  const all = list.map((v, i) => ({ v, i }));
  if (all.length <= max) return all;
  return all.sort((a, b) => rank(b.v) - rank(a.v) || a.i - b.i).slice(0, max);
}

/** Grid cells revealed per tick, so even a big grid finishes in about 2.5 s. */
export function gridRevealStep(total: number) {
  return Math.max(1, Math.ceil(total / 70));
}

/**
 * Charge → reveal animation shared by the two banners. `bulk` results show as a
 * fast-filling grid instead of flipping cards one by one.
 */
function useReveal() {
  const [phase, setPhase] = useState<'idle' | 'charge' | 'reveal'>('idle');
  const [cards, setCards] = useState<Card[]>([]);
  const [flipped, setFlipped] = useState(0);
  const [bulk, setBulk] = useState(false);
  useEffect(() => {
    if (phase !== 'reveal' || flipped >= cards.length) return;
    const t = setTimeout(
      () => {
        const step = bulk ? gridRevealStep(cards.length) : 1;
        const end = Math.min(cards.length, flipped + step);
        const top = cards.slice(flipped, end).reduce((a, c) => Math.max(a, c.level), 0);
        if (!bulk || top >= 1 || end === cards.length) playSfx(top >= 2 ? 'gachaLegend' : top >= 1 ? 'gachaRare' : 'gachaReveal');
        setFlipped(end);
      },
      bulk ? (cards.length > 40 ? 35 : 70) : flipped === 0 ? 150 : 220,
    );
    return () => clearTimeout(t);
  }, [phase, flipped, cards, bulk]);
  const start = (c: Card[], asGrid = false) => {
    setCards(c);
    setBulk(asGrid);
    setFlipped(0);
    setPhase('charge');
  };
  const done = phase === 'reveal' && flipped >= cards.length;
  const busy = phase === 'charge' || (phase === 'reveal' && !done);
  const best = cards.reduce((a, c) => (c.level > a.level ? c : a), cards[0] ?? { color: '#9b6bff', level: 0 });
  const starFall = phase === 'charge' ? <StarFall tier={bestTier(cards.map((c) => c.tier))} count={cards.length} onDone={() => setPhase('reveal')} /> : null;
  return { phase, cards, flipped, done, busy, bulk, start, close: () => setPhase('idle'), skip: () => setFlipped(cards.length), bestColor: best?.color ?? '#9b6bff', starFall };
}

/**
 * G = "이어서 소환": skips the card reveal if it is still running, otherwise pulls
 * again with the last setting (`first` before the first pull).
 */
function useRepeatPull<T>(r: ReturnType<typeof useReveal>, pull: (t: T) => void, affordable: (t: T) => boolean, first: T, disabled = false) {
  const [last, setLast] = useState<T | null>(null);
  const doPull = (t: T) => {
    setLast(t);
    pull(t);
  };
  const t = last ?? first;
  useHotkey('g', () => {
    if (r.phase === 'charge') return;
    if (r.busy) return r.skip();
    if (disabled || !affordable(t)) return;
    playSfx('confirm');
    doPull(t);
  });
  return { last, doPull, t, canRepeat: !disabled && affordable(t) };
}

function RepeatBtn<T>({ rp, label }: { rp: { last: T | null; t: T; doPull: (t: T) => void; canRepeat: boolean }; label: string }) {
  if (rp.last === null) return null;
  return (
    <Btn variant="green" size="lg" disabled={!rp.canRepeat} onClick={() => rp.doPull(rp.t)}>
      이어서 소환 · {label} <span className="kbd">G</span>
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

/** One cell of a bulk result grid; memoised so each reveal tick renders only the new cells. */
const GridCell = memo(function GridCell({ c, best }: { c: Card; best: boolean }) {
  return (
    <div className={`auto-cell ${c.level >= 2 ? 'rc-legendary' : c.level >= 1 ? 'rc-epic' : 'rc-common'} ${best ? 'best' : ''}`} style={{ ['--rc' as string]: c.color } as React.CSSProperties}>
      {c.node}
    </div>
  );
});

function Cards({ r, bestKey }: { r: ReturnType<typeof useReveal>; bestKey?: string }) {
  if (r.phase !== 'reveal') return null;
  if (r.bulk)
    return (
      <div className="auto-grid">
        {r.cards.slice(0, r.flipped).map((c) => (
          <GridCell key={c.key} c={c} best={r.done && c.key === bestKey} />
        ))}
      </div>
    );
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
  const pool = charSummonPool(s);
  const allOwned = pool.ids.length === 0;
  const witch = hasWitch(s);
  const need = witch ? FORM_SHARDS : CHAR_GACHA.shardsToUnlock;
  const [formReveal, setFormReveal] = useState<string | null>(null);
  const unlock = (id: string) => {
    const res = act((d, cx) => unlockCharacter(d, cx, id));
    if (res.ok && witch) setFormReveal(id);
  };
  // the 100-pull is paid in emeralds only
  const canChar = (n: CharPullCount) => (charPullUsesEmeralds(n) ? (s.player.gems || 0) >= charPullGems(n) : s.player.gold >= charPullPrice(n));
  const rp = useRepeatPull<CharPullCount>(r, (n) => pull(n), canChar, 1, allOwned);
  // a 100-pull: shards gained per character, shown under the result grid
  const [sum, setSum] = useState<{ id: string; shards: number }[] | null>(null);
  const pull = (n: CharPullCount) => {
    const res = act((d, c) => charGachaPull(d, c, n));
    if (!res.ok) return;
    if (n > 10) {
      const m = new Map<string, number>();
      for (const x of res.value as CharPullResult[]) m.set(x.charId, (m.get(x.charId) || 0) + x.shards);
      setSum([...m].map(([id, shards]) => ({ id, shards })).sort((a, b) => b.shards - a.shards));
    } else setSum(null);
    r.start(
      res.value.map((x: CharPullResult, i: number) => {
        const ch = getCharacter(x.charId);
        const tier = shardRollRarity(x.shards);
        return {
          key: x.charId + i,
          node: (
            <span className="shard-wrap">
              <span className="shard-art" style={{ ['--tc' as string]: ch.color } as React.CSSProperties}>
                <CharFace ch={ch} size={res.value.length === 1 ? 4 : res.value.length > 10 ? 2 : 3} />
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
          note: x.owned ? (
            <div className="tiny blue-t">
              복제본 {Math.floor(x.total / COPY_SHARDS)}명 <span className="dim">({x.total % COPY_SHARDS}/{COPY_SHARDS})</span>
            </div>
          ) : x.ready ? (
            <div className="tiny gold-t">해금 가능! ({x.total}/{x.need})</div>
          ) : (
            <div className="tiny muted">
              {x.total}/{x.need}
            </div>
          ),
          tier,
          level: x.shards >= 10 ? 2 : x.shards >= 5 ? 1 : 0,
        };
      }),
      n > 10,
    );
  };
  return (
    <div className="gacha">
      {r.starFall}
      {formReveal && <EvoReveal r={{ kind: 'form', id: formReveal }} onClose={() => setFormReveal(null)} />}
      <Win className="gacha-stage" color="purple" title={witch ? 'CHAOS SUMMON' : 'HERO SUMMON'} sub={witch ? '혼돈의 마녀 · 변신 형태 조각' : '캐릭터 소환 · 조각'}>
        <Altar
          phase={r.phase}
          color={r.bestColor}
          hint={allOwned ? pool.done ?? '모두 모았어요!' : witch ? `변신 형태의 조각을 모은다 · ${FORM_SHARDS}개면 해금` : `동료의 조각을 모은다 · ${need}개면 해금 · 보유 캐릭터는 복제본`}
        />
        <Cards r={r} />
        {r.done && r.bulk && sum && (
          <div className="auto-summary char-sum">
            <div className="small gold-t">캐릭터 100회 소환 결과 · 조각 {sum.reduce((a, x) => a + x.shards, 0).toLocaleString()}개</div>
            <div className="row wrap small" style={{ gap: 10, justifyContent: 'center' }}>
              {sum.map((x) => {
                const ch = getCharacter(x.id);
                const total = charShards(s, x.id);
                const owned = s.ownedCharacters.includes(x.id);
                const needX = witch ? FORM_SHARDS : CHAR_GACHA.shardsToUnlock;
                return (
                  <span key={x.id} className="row" style={{ gap: 4 }}>
                    <CharFace ch={ch} size={2} />
                    <b style={{ color: ch.color }}>{ch.name}</b> +{x.shards}
                    <span className={`tiny ${!owned && total >= needX ? 'gold-t' : 'muted'}`}>
                      {owned ? `복제본 ${Math.floor(total / COPY_SHARDS)}명` : `${total}/${needX}${total >= needX ? ' 해금 가능!' : ''}`}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
        <div className="gacha-actions">
          {r.done && (
            <>
              <Btn variant="ghost" onClick={r.close}>
                닫기
              </Btn>
              <RepeatBtn rp={rp} label={`${rp.t}회`} />
            </>
          )}
          <Btn variant="purple" size="lg" disabled={allOwned || r.busy || s.player.gold < CHAR_GACHA.single} onClick={() => rp.doPull(1)}>
            1회 소환 · {CHAR_GACHA.single.toLocaleString()} G
          </Btn>
          <Btn variant="gold" size="lg" disabled={allOwned || r.busy || s.player.gold < CHAR_GACHA.multi} onClick={() => rp.doPull(10)}>
            10회 소환 · {CHAR_GACHA.multi.toLocaleString()} G <span className="kbd">조각 {CHAR_GACHA.multiGuarantee}개 묶음 1회 확정</span>
          </Btn>
          {charPullUsesEmeralds(100) ? (
            <Btn variant="red" size="lg" disabled={allOwned || r.busy || !canChar(100)} onClick={() => rp.doPull(100)} title={`골드 가격이 ${GEM_RATE.toLocaleString()} G 이상이라 에메랄드 전용 (${charPullPrice(100).toLocaleString()} G 가치)`}>
              100회 소환 · <GemAmount n={charPullGems(100)} /> <span className="kbd">에메랄드 전용 · 10회마다 {CHAR_GACHA.multiGuarantee}개 묶음 확정</span>
            </Btn>
          ) : (
            <Btn variant="red" size="lg" disabled={allOwned || r.busy || !canChar(100)} onClick={() => rp.doPull(100)}>
              100회 소환 · {charPullPrice(100).toLocaleString()} G <span className="kbd">10회마다 {CHAR_GACHA.multiGuarantee}개 묶음 확정</span>
            </Btn>
          )}
        </div>
        <div className="row between small" style={{ marginTop: 8 }}>
          <span>
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b> · <GemAmount n={s.player.gems || 0} />
          </span>
          <span className="tiny dim">
            <span className="kbd">G</span> 이어서 소환
          </span>
          <span className="muted">{allOwned ? '소환 완료' : witch ? `조각 ${FORM_SHARDS}개 = 형태 1개` : `조각 ${need}개 = 캐릭터 1명`}</span>
        </div>
      </Win>
      <Win className="gacha-info" title={witch ? 'FORMS' : 'CHARACTERS'} sub={witch ? '변신 형태 · 조각 500개' : '조각 · 해금 · 복제본'}>
        <div className="col">
          {witch && (
            <div className="char-line owned">
              <span className="char-mini">
                <EvoFace ch={WITCH} stage={4} size={2} />
              </span>
              <span className="grow">
                <b style={{ color: WITCH.color }}>{WITCH.title}</b> <span className="tiny muted">출전한 뒤 해금한 형태로 전투 중 자유롭게 변신</span>
              </span>
              <span className="stage-badge sm chaos">CHAOS</span>
            </div>
          )}
          {(witch ? WITCH_FORMS : CHARACTERS).map((c) => {
            const owned = s.ownedCharacters.includes(c.id);
            const have = charShards(s, c.id);
            const ready = !owned && have >= need;
            const stage = charStageOf(s, c.id);
            return (
              <div key={c.id} className={`char-line ${owned ? 'owned' : ''} ${ready ? 'ready' : ''}`}>
                <span className={`char-mini ${owned || have > 0 ? '' : 'silhouette'}`}>{owned ? <EvoFace ch={c} stage={stage} size={2} /> : <CharFace ch={c} size={2} />}</span>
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
                  {owned && !witch && (
                    <span className="tiny blue-t">
                      복제본 {Math.floor(have / COPY_SHARDS)}명 <span className="dim">(+{have % COPY_SHARDS}/{COPY_SHARDS})</span>
                    </span>
                  )}
                </span>
                {owned ? (
                  witch ? (
                    <span className="tag" style={{ background: c.color, color: '#000' }}>
                      해금
                    </span>
                  ) : (
                    <StageBadge stage={stage} small />
                  )
                ) : ready ? (
                  <Btn size="sm" variant="gold" onClick={() => unlock(c.id)}>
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
            · 조각 개수: {CHAR_GACHA.shardRolls.map(([n, w]) => `${n}개 ${Math.round((w / CHAR_GACHA.shardRolls.reduce((a, [, x]) => a + x, 0)) * 100)}%`).join(' · ')} · 10회 소환은 조각 {CHAR_GACHA.multiGuarantee}개 이상 묶음이 1번 확정, 100회 소환({charPullUsesEmeralds(100) ? <><b className="gem-t">에메랄드 전용</b> · 에메랄드 {formatGems(charPullGems(100))}개</> : <>{charPullPrice(100).toLocaleString()} G</>})은 10회마다 1번씩 확정. (꽝 없음)
            {witch ? (
              <>
                <br />· 혼돈의 마녀를 얻은 뒤에는 기존 캐릭터 대신 <b>변신 형태 다섯</b>의 조각이 나와요. 조각 {FORM_SHARDS}개로 해금하고, 넘친 조각은 1개당 {goldIncome(CHAR_GACHA.leftoverGold).toLocaleString()} G가 돼요.
                <br />· 해금한 형태는 전투 중 <span className="kbd">T</span>로 변신해서 써요.
              </>
            ) : (
              <>
                <br />· 아직 없는 캐릭터가 먼저 나오고, 모두 해금하면 진화에 필요한 캐릭터의 조각이 나와요.
                <br />· 이미 가진 캐릭터의 조각 {COPY_SHARDS}개 = <b>복제본</b> 1명. 복제본 5명 + 골드로 진화해요 (스테이터스 → EVOLUTION).
                <br />· Legendary 다섯 명을 융합하면 혼돈의 마녀가 깨어나고, 이 소환은 변신 형태 소환으로 바뀌어요.
              </>
            )}
          </div>
        </div>
      </Win>
    </div>
  );
}

// ── Pet banner ───────────────────────────────────────────────
type PetPull = 1 | 10 | { bulk: number };
const petPullCost = (t: PetPull) => (t === 1 ? PET_GACHA.single : t === 10 ? PET_GACHA.multi : petBulkUnitPrice(t.bulk));

const petPullLabel = (t: PetPull) => (typeof t === 'number' ? `${t}회` : `연속 ${t.bulk.toLocaleString()}회`);
const petLevel = (rarity: PetRarity) => (rarity === 'legendary' ? 2 : rarity === 'epic' || rarity === 'rare' ? 1 : 0);
const BULK_STOP: Record<PetBulkResult['stopReason'], string> = {
  max: '설정한 횟수만큼 모두 소환했어요.',
  gold: '골드가 부족해 연속 소환을 멈췄어요.',
  emerald: '에메랄드가 부족해 연속 소환을 멈췄어요.',
};

export function PetBanner() {
  const s = useGame();
  const r = useReveal();
  const [bulkN, setBulkN] = useState<number>(100);
  const [bulk, setBulk] = useState<PetBulkResult | null>(null);
  // bulk runs whose gold price reaches one emerald's worth are paid in emeralds only (exact gold value)
  const canPet = (t: PetPull) => (typeof t !== 'number' && petBulkUsesEmeralds(t.bulk) ? (s.player.gems || 0) >= emeraldsFor(petBulkUnitPrice(t.bulk)) : s.player.gold >= petPullCost(t));
  const bulkGem = petBulkUsesEmeralds(bulkN);
  // smallest count that is paid in emeralds (for the notes)
  const petGemFrom = PET_GACHA.bulkPulls.find(petBulkUsesEmeralds);
  const rp = useRepeatPull<PetPull>(r, (t) => (typeof t === 'number' ? pull(t) : runBulk(t.bulk)), canPet, 1);
  const pull = (n: 1 | 10) => {
    const res = act((d, c) => petGachaPull(d, c, n));
    if (!res.ok) return;
    setBulk(null);
    r.start(
      res.value.map((x: PetPullResult) => ({
        key: x.uid,
        node: <PetIcon kind={x.kind} size={res.value.length === 1 ? 72 : 44} />,
        name: <PetRarityText rarity={x.rarity}>{PETS[x.kind].name}</PetRarityText>,
        color: PET_RARITY_INFO[x.rarity].color,
        label: PET_RARITY_INFO[x.rarity].en,
        note: x.pity ? <div className="tiny red-t">천장 보장!</div> : <div className="tiny muted">{PETS[x.kind].title}</div>,
        tier: petFxRarity(x.rarity),
        level: petLevel(x.rarity),
      })),
    );
  };
  const runBulk = (n: number) => {
    const res = act((d, c) => petGachaBulk(d, c, n));
    if (!res.ok) return;
    setBulk(res.value);
    r.start(
      gridPick(res.value.results, (x) => PET_RARITIES.indexOf(x.rarity)).map(({ v: x }) => ({
        key: x.uid,
        node: <PetIcon kind={x.kind} size={26} />,
        name: <PetRarityText rarity={x.rarity}>{PETS[x.kind].name}</PetRarityText>,
        color: PET_RARITY_INFO[x.rarity].color,
        label: PET_RARITY_INFO[x.rarity].en,
        tier: petFxRarity(x.rarity),
        level: petLevel(x.rarity),
      })),
      true,
    );
  };
  const startBulk = async () => {
    const ok = await confirmDialog({
      title: '연속 소환',
      text: bulkGem
        ? `펫을 ${bulkN.toLocaleString()}회 연속으로 소환합니다.\n10회 소환(희귀 1마리 이상 확정)을 ${(bulkN / 10).toLocaleString()}번 반복 · 에메랄드 전용 (골드 가격 ${GEM_RATE.toLocaleString()} G 이상) · 최대 에메랄드 ${formatGems(petBulkMaxGems(bulkN))}개 (${petBulkMaxCost(bulkN).toLocaleString()} G 가치)\n(10회당 ${petBulkUnitPrice(bulkN).toLocaleString()} G 가치${bulkPremiumPct(bulkN) ? `, 대량 소환 프리미엄 +${bulkPremiumPct(bulkN)}%` : ''} — 에메랄드 1개 = ${GEM_RATE.toLocaleString()} G로 환산해 소환한 만큼만 정확히 내요)\n에메랄드가 떨어지면 바로 멈춥니다.\n결과 화면에서 G를 누르면 같은 횟수로 이어서 소환해요.`
        : `펫을 ${bulkN.toLocaleString()}회 연속으로 소환합니다.\n10회 소환(희귀 1마리 이상 확정)을 ${(bulkN / 10).toLocaleString()}번 반복 · 10회당 ${petBulkUnitPrice(bulkN).toLocaleString()} G${bulkPremiumPct(bulkN) ? ` (기본 ${PET_GACHA.multi.toLocaleString()} G + 대량 소환 프리미엄 +${bulkPremiumPct(bulkN)}%)` : ''} · 최대 ${petBulkMaxCost(bulkN).toLocaleString()} G\n골드가 떨어지면 바로 멈춥니다.\n결과 화면에서 G를 누르면 같은 횟수로 이어서 소환해요.`,
      ok: bulkGem ? '에메랄드로 연속 소환' : '연속 소환 시작',
    });
    if (!ok) return;
    rp.doPull({ bulk: bulkN });
  };
  const bulkCounts = useMemo(() => {
    const m = new Map<PetRarity, number>();
    for (const x of bulk?.results ?? []) m.set(x.rarity, (m.get(x.rarity) || 0) + 1);
    return m;
  }, [bulk]);
  const bulkBest = bulk?.results[bulk.bestIndex];
  return (
    <div className="gacha">
      {r.starFall}
      <Win className="gacha-stage" color="purple" title="SPIRIT SUMMON" sub="펫 소환">
        <Altar phase={r.phase} color={r.bestColor} hint="여섯 원소의 정령을 부른다" />
        {r.bulk ? (
          r.phase === 'reveal' && (
            <div className="auto-reveal">
              <Cards r={r} bestKey={bulkBest?.uid} />
              {r.done && bulk && bulkBest && (
                <div className="auto-summary">
                  <div className="small gold-t">{BULK_STOP[bulk.stopReason]}</div>
                  <div className="row wrap small" style={{ gap: 10, justifyContent: 'center' }}>
                    <span>
                      소환 <b>{bulk.results.length.toLocaleString()}</b>회
                    </span>
                    <span>
                      {bulk.currency === 'emerald' ? (
                        <>
                          사용 <GemAmount n={bulk.spentGems} /> <span className="tiny muted">(에메랄드 전용 · 10회당 {bulk.unit.toLocaleString()} G 가치)</span>
                        </>
                      ) : (
                        <>
                          사용 <b className="gold-t">{bulk.spent.toLocaleString()} G</b> <span className="tiny muted">(10회당 {bulk.unit.toLocaleString()} G)</span>
                        </>
                      )}
                    </span>
                    {PET_RARITIES.map((rr) => {
                      const n = bulkCounts.get(rr) || 0;
                      return n ? (
                        <span key={rr}>
                          <PetRarityText rarity={rr}>{PET_RARITY_INFO[rr].ko}</PetRarityText> {n.toLocaleString()}
                        </span>
                      ) : null;
                    })}
                  </div>
                  {bulk.results.length > r.cards.length && (
                    <div className="tiny muted">
                      등급이 높은 {r.cards.length.toLocaleString()}마리만 보여줘요. (전체 {bulk.results.length.toLocaleString()}마리)
                    </div>
                  )}
                  <div className="auto-best">
                    <span className="tiny muted">최고 등급</span>
                    <PetIcon kind={bulkBest.kind} size={40} />
                    <PetRarityText rarity={bulkBest.rarity}>{PETS[bulkBest.kind].name}</PetRarityText>
                  </div>
                  <div className="tiny dim">많이 모인 펫은 펫 화면의 일괄 합성으로 한 번에 합칠 수 있어요.</div>
                </div>
              )}
            </div>
          )
        ) : (
          <Cards r={r} />
        )}
        <div className="gacha-actions">
          {r.done && (
            <>
              <Btn variant="ghost" onClick={r.close}>
                닫기
              </Btn>
              <Btn variant="ghost" onClick={() => go('pets')}>
                펫 관리 →
              </Btn>
              <RepeatBtn rp={rp} label={petPullLabel(rp.t)} />
            </>
          )}
          <Btn variant="purple" size="lg" disabled={r.busy || s.player.gold < PET_GACHA.single} onClick={() => rp.doPull(1)}>
            1회 소환 · {PET_GACHA.single.toLocaleString()} G
          </Btn>
          <Btn variant="gold" size="lg" disabled={r.busy || s.player.gold < PET_GACHA.multi} onClick={() => rp.doPull(10)}>
            10회 소환 · {PET_GACHA.multi.toLocaleString()} G <span className="kbd">희귀 1마리 이상 확정</span>
          </Btn>
        </div>
        <div className="auto-panel">
          <div className="win-title" style={{ marginBottom: 6 }}>
            BULK SUMMON{' '}
            <span className="sub">
              {bulkGem ? (
                <>
                  연속 소환 · <b className="gem-t">에메랄드 전용</b> · 최대 <GemAmount n={petBulkMaxGems(bulkN)} size={12} />
                </>
              ) : (
                <>연속 소환 · 10회당 {petBulkUnitPrice(bulkN).toLocaleString()} G{bulkPremiumPct(bulkN) ? ` (대량 프리미엄 +${bulkPremiumPct(bulkN)}%)` : ''}</>
              )}
            </span>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="small row" style={{ gap: 6 }}>
              횟수
              <select className="input" style={{ width: 170 }} value={bulkN} onChange={(e) => setBulkN(Number(e.target.value))}>
                {PET_GACHA.bulkPulls.map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString()}회 · {petBulkUsesEmeralds(n) ? `에메랄드 최대 ${formatGems(petBulkMaxGems(n))}개` : `10회당 ${petBulkUnitPrice(n).toLocaleString()} G`}
                  </option>
                ))}
              </select>
            </label>
            <span className="grow" />
            <Btn variant="red" disabled={r.busy || !canPet({ bulk: bulkN })} onClick={startBulk} sfx="confirm">
              {bulkGem ? '에메랄드로 연속 소환' : '연속 소환 시작'}
            </Btn>
          </div>
          <div className="tiny dim" style={{ marginTop: 4 }}>
            {bulkGem ? <>최대 에메랄드 {formatGems(petBulkMaxGems(bulkN))}개 ({petBulkMaxCost(bulkN).toLocaleString()} G 가치)</> : <>최대 {petBulkMaxCost(bulkN).toLocaleString()} G</>} · <b className="gem-t">골드 가격이 에메랄드 1개({GEM_RATE.toLocaleString()} G) 이상인 소환은 에메랄드로만</b>({petGemFrom ? `지금은 ${petGemFrom.toLocaleString()}회 이상 · ` : ''}골드 가격 ÷ {GEM_RATE.toLocaleString()} G를 소수점까지 그대로, 소환한 만큼만) · 한 번에 최대 {PET_GACHA.bulkMax.toLocaleString()}회 · 10회마다 희귀 1마리 이상 확정, 천장도 그대로예요. 골드(에메랄드)가 떨어지면 자동으로 멈춰요. 한 번에 많이 뽑을수록 프리미엄이 더 붙어요: {premiumLadder(PET_GACHA.bulkMax)}
          </div>
        </div>
        <div className="row between small" style={{ marginTop: 8 }}>
          <span>
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b> · <GemAmount n={s.player.gems || 0} /> · 펫 {s.pets.length}마리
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
