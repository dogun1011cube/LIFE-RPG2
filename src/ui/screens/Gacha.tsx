import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { playSfx } from '../../audio/sfx';
import { getItem, RARITY_INFO } from '../../data/items';
import { bulkPremiumPct, GACHA } from '../../data/world';
import type { AutoGachaResult, GachaResult } from '../../game/shop';
import { AUTO_KEEP_GRADES, autoGachaMaxCost, autoGachaMaxGems, autoGachaStep, autoKeep, autoUnitPrice, autoUsesEmeralds, gachaPull, minAutoKeep, newAutoRun } from '../../game/shop';
import { emeraldsFor, formatGems, GEM_RATE } from '../../data/gems';
import { GemAmount } from './GemShop';
import type { Rarity } from '../../game/types';
import { isAscended, RARITIES } from '../../game/types';
import { act, useGame } from '../../store/store';
import { AscendedLayers, Btn, ItemIcon, PixelIcon, RarityText, Win } from '../components';
import { CharBanner, gridPick, gridRevealStep, PetBanner, premiumLadder } from './GachaBanners';
import { bestTier, CardStars, StarFall } from '../StarFall';
import { confirmDialog, useHotkey } from '../uiStore';

/** Auto-summon stop targets; 'none' = never stop early (pull the full count). */
type AutoTarget = Rarity | 'none';
const AUTO_TARGETS: AutoTarget[] = ['rare', 'epic', 'legendary', 'mythic', 's', 'ss', 'none'];
const targetLabel = (t: AutoTarget) => (t === 'none' ? '끝까지 (멈추지 않음)' : `${RARITY_INFO[t].ko} 이상`);
const STOP_TEXT: Record<AutoGachaResult['stopReason'], string> = {
  target: '목표 등급 획득! 자동 소환을 멈췄습니다.',
  max: '설정한 최대 횟수에 도달했습니다.',
  gold: '골드가 부족해 자동 소환을 멈췄습니다.',
  emerald: '에메랄드가 부족해 자동 소환을 멈췄습니다.',
  user: '자동 소환을 멈췄습니다.',
};
const keepLabel = (r: Rarity) => (r === 'common' ? '모두 보관' : `${RARITY_INFO[r].ko} 이상`);

type Phase = 'idle' | 'charge' | 'reveal';
type LastPull = { kind: 'pull'; n: 1 | 10 } | { kind: 'auto'; target: AutoTarget; max: number; keep: Rarity };

/** One cell of the auto-summon result grid; memoised so each reveal tick renders only the new cells. */
const AutoCell = memo(function AutoCell({ itemId, rarity, best, sold }: { itemId: string; rarity: Rarity; best: boolean; sold?: number }) {
  return (
    <div className={`auto-cell rc-${rarity} ${best ? 'best' : ''} ${sold ? 'sold' : ''}`} style={{ ['--rc' as string]: RARITY_INFO[rarity].color } as React.CSSProperties} title={getItem(itemId).name + (sold ? ` (판매 +${sold.toLocaleString()} G)` : '')}>
      <ItemIcon item={itemId} size={26} />
    </div>
  );
});

/** Equipment banner (장비 소환): gear, consumables and cosmetics. */
function EquipBanner() {
  const s = useGame();
  const [phase, setPhase] = useState<Phase>('idle');
  const [results, setResults] = useState<GachaResult[]>([]);
  const [flipped, setFlipped] = useState(0);
  const [tab, setTab] = useState<'rates' | 'history'>('rates');
  const [auto, setAuto] = useState<AutoGachaResult | null>(null);
  const [autoTarget, setAutoTarget] = useState<AutoTarget>('legendary');
  const [autoMax, setAutoMax] = useState<number>(30);
  const [autoKeepSel, setAutoKeepSel] = useState<Rarity>('common');
  const keepEff = autoKeep(autoMax, autoKeepSel);
  const keepMin = minAutoKeep(autoMax);
  const [last, setLast] = useState<LastPull | null>(null);
  // a long auto run goes in steps: progress between them, and a stop button
  const [prog, setProg] = useState<{ pulled: number; max: number; spent: number; gems: number; gemRun: boolean } | null>(null);
  // auto runs whose gold price reaches one emerald's worth are paid in emeralds only (exact gold value)
  const canAuto = (max: number) => (autoUsesEmeralds(max) ? (s.player.gems || 0) >= emeraldsFor(autoUnitPrice(max)) : s.player.gold >= autoUnitPrice(max));
  const autoGem = autoUsesEmeralds(autoMax);
  // smallest max count that is paid in emeralds (for the notes)
  const autoGemFrom = GACHA.autoMaxPulls.find(autoUsesEmeralds);
  const stopRef = useRef(false);
  useEffect(() => () => void (stopRef.current = true), []);

  const best = results.reduce((a, r) => Math.max(a, RARITIES.indexOf(r.rarity)), 0);
  const bestColor = RARITY_INFO[RARITIES[best]].color;

  const pull = (n: 1 | 10) => {
    const r = act((d, c) => gachaPull(d, c, n));
    if (!r.ok) return;
    setLast({ kind: 'pull', n });
    setAuto(null);
    setResults(r.value);
    setFlipped(0);
    setPhase('charge');
  };


  const runAuto = async (target: AutoTarget, max: number, keep: Rarity) => {
    const run = newAutoRun({ stopAt: target === 'none' ? null : target, maxPulls: max, keep });
    stopRef.current = false;
    let first = true;
    while (!run.done) {
      const r = act((d, c) => autoGachaStep(d, c, run, GACHA.autoChunk));
      if (!r.ok) break;
      if (first) {
        first = false;
        setLast({ kind: 'auto', target, max, keep });
        setAuto(null);
        setPhase('idle');
      }
      if (run.done) break;
      if (stopRef.current) {
        run.stopReason = 'user';
        run.done = true;
        break;
      }
      setProg({ pulled: run.pulled, max: run.maxPulls, spent: run.spent, gems: run.spentGems, gemRun: run.currency === 'emerald' });
      await new Promise((res) => setTimeout(res, 0));
    }
    setProg(null);
    if (!run.pulled) return;
    setAuto({ ...run });
    setResults(run.results);
    setFlipped(0);
    setPhase('charge');
  };

  const startAuto = async () => {
    const maxCost = autoGachaMaxCost(autoMax);
    const unit = autoUnitPrice(autoMax);
    const pct = bulkPremiumPct(autoMax);
    const cur = autoGem ? '에메랄드' : '골드';
    const priceLine = autoGem
      ? `에메랄드 전용 (골드 가격 ${GEM_RATE.toLocaleString()} G 이상) · 최대 에메랄드 ${formatGems(autoGachaMaxGems(autoMax))}개 (${maxCost.toLocaleString()} G 가치)\n(1회 ${unit.toLocaleString()} G 가치${pct ? `, 대량 소환 프리미엄 +${pct.toLocaleString()}%` : ''} — 에메랄드 1개 = ${GEM_RATE.toLocaleString()} G로 환산해 소환한 만큼만 정확히 내요)`
      : `1회 ${unit.toLocaleString()} G (자동 소환 ${GACHA.auto.toLocaleString()} G${pct ? ` + 대량 소환 프리미엄 +${pct.toLocaleString()}%` : ''}) · 최대 ${maxCost.toLocaleString()} G`;
    const ok = await confirmDialog({
      title: autoGem ? '자동 소환 (에메랄드)' : '자동 소환',
      text: `${autoTarget === 'none' ? `멈추지 않고 ${autoMax.toLocaleString()}회 자동으로 소환합니다.` : `${RARITY_INFO[autoTarget].ko} 이상이 나올 때까지 최대 ${autoMax.toLocaleString()}회 자동으로 소환합니다.`}\n${priceLine}\n${keepEff === 'common' ? '나온 아이템은 모두 가방에 담아요.' : `보관 등급: ${RARITY_INFO[keepEff].ko} 이상 — 그보다 낮은 장비는 바로 판매해 골드로 받아요.`}\n${autoTarget === 'none' ? `${cur}가 떨어지면` : `목표 등급이 나오거나 ${cur}가 떨어지면`} 바로 멈춥니다.\n결과 화면에서 G를 누르면 같은 설정으로 이어서 소환해요.`,
      ok: '자동 소환 시작',
    });
    if (!ok) return;
    runAuto(autoTarget, autoMax, keepEff);
  };

  // what the reveal walks through: every card, or the auto-summon grid (the best GRID_MAX when there are more)
  const cells = useMemo(() => (auto ? gridPick(results, (r) => RARITIES.indexOf(r.rarity)) : results.map((v, i) => ({ v, i }))), [results, auto]);
  useEffect(() => {
    if (phase !== 'reveal' || flipped >= cells.length) return;
    const isAuto = !!auto;
    const t = setTimeout(
      () => {
        const step = isAuto ? gridRevealStep(cells.length) : 1;
        const end = Math.min(cells.length, flipped + step);
        const top = cells.slice(flipped, end).reduce((a, c) => Math.max(a, RARITIES.indexOf(c.v.rarity)), 0);
        if (!isAuto || top >= 2 || end === cells.length) playSfx(top >= 4 ? 'gachaLegend' : top >= 2 ? 'gachaRare' : 'gachaReveal');
        setFlipped(end);
      },
      isAuto ? (cells.length > 40 ? 35 : 70) : flipped === 0 ? 150 : 230,
    );
    return () => clearTimeout(t);
  }, [phase, flipped, cells, auto]);

  const done = phase === 'reveal' && flipped >= cells.length;
  const busy = !!prog || phase === 'charge' || (phase === 'reveal' && !done);
  const lastCost = !last ? GACHA.single : last.kind === 'auto' ? autoUnitPrice(last.max) : last.n === 10 ? GACHA.multi : GACHA.single;
  const canRepeat = last?.kind === 'auto' ? canAuto(last.max) : s.player.gold >= lastCost;
  const lastLabel = !last ? '1회' : last.kind === 'auto' ? `자동 ${last.max.toLocaleString()}회${last.target === 'none' ? '' : ` · ${RARITY_INFO[last.target].ko} 이상`}` : `${last.n}회`;
  const repeat = () => {
    if (!last || last.kind === 'pull') pull(last?.kind === 'pull' ? last.n : 1);
    else runAuto(last.target, last.max, last.keep);
  };
  // G: skip the card reveal, then pull again with the same setting
  // (the star-fall listens for any key itself and skips on its own)
  useHotkey('g', () => {
    if (prog || phase === 'charge') return;
    if (phase === 'reveal' && !done) {
      setFlipped(cells.length);
      return;
    }
    if (!canRepeat) return;
    playSfx('confirm');
    repeat();
  });
  const rarityCounts = useMemo(() => {
    const m = new Map<Rarity, number>();
    if (auto) for (const r of RARITIES) auto.counts[r] && m.set(r, auto.counts[r]!);
    else for (const r of results) m.set(r.rarity, (m.get(r.rarity) || 0) + 1);
    return m;
  }, [results, auto]);
  const equipHistory = s.gacha.history.filter((h) => (h.banner ?? 'equip') === 'equip' && !h.itemId.startsWith('pet:') && getItem(h.itemId).category !== 'character');

  return (
    <div className="gacha">
      {phase === 'charge' && <StarFall tier={bestTier(results.map((r) => r.rarity))} count={results.length} onDone={() => setPhase('reveal')} />}
      <Win className="gacha-stage" color="purple" title="SUMMONING ALTAR" sub="소환의 제단">
        <div className={`altar ${phase}`} style={{ ['--best' as string]: bestColor } as React.CSSProperties}>
          <div className="altar-rays" />
          <div className="orb">
            <div className="orb-core" />
            <div className="orb-shine" />
          </div>
          <div className="altar-base" />
          {phase === 'idle' && <div className="altar-hint small">골드를 바쳐 장비 · 소모품 · 외형을 소환한다</div>}
        </div>

        {prog && (
          <div className="auto-progress">
            <div className="small">
              자동 소환 중… <b className="gold-t">{prog.pulled.toLocaleString()}</b> / {prog.max.toLocaleString()}회
            </div>
            <div className="auto-progress-bar">
              <span style={{ width: (prog.pulled / prog.max) * 100 + '%' }} />
            </div>
            <div className="row" style={{ gap: 10, justifyContent: 'center' }}>
              <span className="tiny muted">사용 {prog.gemRun ? `에메랄드 ${formatGems(prog.gems)}개` : `${prog.spent.toLocaleString()} G`}</span>
              <Btn variant="ghost" size="sm" onClick={() => (stopRef.current = true)}>
                멈추기
              </Btn>
            </div>
          </div>
        )}

        {phase === 'reveal' && auto && (
          <div className="auto-reveal">
            <div className="auto-grid">
              {cells.slice(0, flipped).map(({ v: r, i }) => (
                <AutoCell key={i} itemId={r.itemId} rarity={r.rarity} best={i === auto.bestIndex && done} sold={r.sold} />
              ))}
            </div>
            {done && (
              <div className="auto-summary">
                <div className="small gold-t">{STOP_TEXT[auto.stopReason]}</div>
                <div className="row wrap small" style={{ gap: 10, justifyContent: 'center' }}>
                  <span>
                    소환 <b>{auto.pulled.toLocaleString()}</b>회
                  </span>
                  <span>
                    {auto.currency === 'emerald' ? (
                      <>
                        사용 <GemAmount n={auto.spentGems} /> <span className="tiny muted">(에메랄드 전용 · 1회 {auto.unit.toLocaleString()} G 가치)</span>
                      </>
                    ) : (
                      <>
                        사용 <b className="gold-t">{auto.spent.toLocaleString()} G</b> <span className="tiny muted">(1회 {auto.unit.toLocaleString()} G)</span>
                      </>
                    )}
                  </span>
                  {RARITIES.map((r) => {
                    const n = rarityCounts.get(r) || 0;
                    return n ? (
                      <span key={r}>
                        <RarityText rarity={r}>{RARITY_INFO[r].ko}</RarityText> {n.toLocaleString()}
                      </span>
                    ) : null;
                  })}
                </div>
                {auto.sold > 0 && (
                  <div className="small">
                    보관 등급(<RarityText rarity={auto.keep}>{RARITY_INFO[auto.keep].ko}</RarityText> 이상) 미만 장비 <b>{auto.sold.toLocaleString()}</b>개 자동 판매 → <b className="gold-t">+{auto.soldGold.toLocaleString()} G</b>
                  </div>
                )}
                {results.length > cells.length && (
                  <div className="tiny muted">
                    등급이 높은 {cells.length.toLocaleString()}개만 보여줘요. (전체 {results.length.toLocaleString()}개)
                  </div>
                )}
                {results.length < auto.pulled && results.length <= cells.length && (
                  <div className="tiny muted">보관 등급 이상만 보여줘요. ({results.length.toLocaleString()}개)</div>
                )}
                {results[auto.bestIndex] ? (
                  <div className="auto-best">
                    <span className="tiny muted">최고 등급</span>
                    <ItemIcon item={results[auto.bestIndex].itemId} size={40} />
                    <RarityText rarity={results[auto.bestIndex].rarity}>{getItem(results[auto.bestIndex].itemId).name}</RarityText>
                  </div>
                ) : (
                  <div className="tiny muted">보관 등급 이상은 나오지 않았어요.</div>
                )}
              </div>
            )}
          </div>
        )}

        {phase === 'reveal' && !auto && (
          <div className={`gacha-cards ${results.length === 1 ? 'single' : ''}`}>
            {results.map((r, i) => {
              const def = getItem(r.itemId);
              const open = i < flipped;
              return (
                <div key={i} className={`gcard ${open ? 'open' : ''} rc-${r.rarity}`} style={{ ['--rc' as string]: RARITY_INFO[r.rarity].color } as React.CSSProperties}>
                  <div className="gcard-inner">
                    <div className="gcard-back">?</div>
                    <div className={`gcard-front ${isAscended(r.rarity) ? `asc asc-${r.rarity}` : ''}`}>
                      <CardStars tier={r.rarity} />
                      <span className="gcard-icon">
                        <ItemIcon item={def} size={results.length === 1 ? 72 : 44} />
                        {isAscended(r.rarity) && <AscendedLayers def={def} size={results.length === 1 ? 72 : 44} />}
                      </span>
                      {isAscended(r.rarity) && <span className="asc-shine" />}
                      <div className="gcard-rarity">{RARITY_INFO[r.rarity].en}</div>
                      <div className="gcard-name">
                        <RarityText rarity={r.rarity}>{def.name}</RarityText>
                      </div>
                      {r.converted ? <div className="tiny gold-t">중복 → +{r.converted} G</div> : null}
                      {r.pity ? <div className="tiny red-t">천장 보장!</div> : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="gacha-actions">
          {done && (
            <Btn variant="ghost" onClick={() => setPhase('idle')}>
              닫기
            </Btn>
          )}
          {done && last && (
            <Btn variant="green" size="lg" disabled={!canRepeat} onClick={repeat}>
              이어서 소환 · {lastLabel} <span className="kbd">G</span>
            </Btn>
          )}
          <Btn variant="purple" size="lg" disabled={busy || s.player.gold < GACHA.single} onClick={() => pull(1)}>
            1회 소환 · {GACHA.single.toLocaleString()} G
          </Btn>
          <Btn variant="gold" size="lg" disabled={busy || s.player.gold < GACHA.multi} onClick={() => pull(10)}>
            10회 소환 · {GACHA.multi.toLocaleString()} G <span className="kbd">희귀 1개 이상 확정</span>
          </Btn>
        </div>
        <div className="auto-panel">
          <div className="win-title" style={{ marginBottom: 6 }}>
            AUTO SUMMON{' '}
            <span className="sub">
              {autoGem ? (
                <>
                  자동 소환 · <b className="gem-t">에메랄드 전용</b> · 최대 <GemAmount n={autoGachaMaxGems(autoMax)} size={12} />
                </>
              ) : (
                <>자동 소환 · 1회 {autoUnitPrice(autoMax).toLocaleString()} G{bulkPremiumPct(autoMax) ? ` (대량 프리미엄 +${bulkPremiumPct(autoMax)}%)` : ' (프리미엄)'}</>
              )}
            </span>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="small row" style={{ gap: 6 }}>
              목표
              <select className="input" style={{ width: 150 }} value={autoTarget} onChange={(e) => setAutoTarget(e.target.value as AutoTarget)}>
                {AUTO_TARGETS.map((r) => (
                  <option key={r} value={r}>
                    {targetLabel(r)}
                  </option>
                ))}
              </select>
            </label>
            <label className="small row" style={{ gap: 6 }}>
              최대
              <select className="input" style={{ width: 150 }} value={autoMax} onChange={(e) => setAutoMax(Number(e.target.value))}>
                {GACHA.autoMaxPulls.map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString()}회 · {autoUsesEmeralds(n) ? `에메랄드 최대 ${formatGems(autoGachaMaxGems(n))}개` : `1회 ${autoUnitPrice(n).toLocaleString()} G`}
                  </option>
                ))}
              </select>
            </label>
            <label className="small row" style={{ gap: 6 }} title="이 등급보다 낮은 장비는 가방에 넣지 않고 바로 판매해요">
              보관
              <select className="input" style={{ width: 130 }} value={keepEff} onChange={(e) => setAutoKeepSel(e.target.value as Rarity)}>
                {AUTO_KEEP_GRADES.filter((r) => RARITIES.indexOf(r) >= RARITIES.indexOf(keepMin)).map((r) => (
                  <option key={r} value={r}>
                    {keepLabel(r)}
                  </option>
                ))}
              </select>
            </label>
            <span className="grow" />
            <Btn variant="red" disabled={busy || !canAuto(autoMax)} onClick={startAuto} sfx="confirm">
              {autoGem ? '에메랄드로 자동 소환' : '자동 소환 시작'}
            </Btn>
          </div>
          <div className="tiny dim" style={{ marginTop: 4 }}>
            {autoGem ? (
              <>
                최대 에메랄드 {formatGems(autoGachaMaxGems(autoMax))}개 ({autoGachaMaxCost(autoMax).toLocaleString()} G 가치)
              </>
            ) : (
              <>최대 {autoGachaMaxCost(autoMax).toLocaleString()} G</>
            )}{' '}
            · <b className="gem-t">골드 가격이 에메랄드 1개({GEM_RATE.toLocaleString()} G) 이상인 소환은 에메랄드로만</b>({autoGemFrom ? `지금은 최대 횟수 ${autoGemFrom.toLocaleString()}회 이상 · ` : ''}골드 가격 ÷ {GEM_RATE.toLocaleString()} G를 소수점까지 그대로, 소환한 만큼만) · 한 번에 최대 {GACHA.autoMaxCap.toLocaleString()}회 · 목표 등급이 나오거나 골드(에메랄드)가 떨어지면 자동으로 멈춰요 (목표를 '끝까지'로 두면 횟수를 다 채울 때까지 소환). 편한 대신 일반 소환({GACHA.single.toLocaleString()} G)보다 비싸고, 한 번에 많이 뽑을수록 프리미엄이 더 붙어요 — <b className="red-t">{GACHA.autoBagLimit.toLocaleString()}회를 넘으면 프리미엄이 크게 뛰어요</b>: {premiumLadder(GACHA.autoMaxCap)}
            <br />
            보관 등급보다 낮은 장비는 가방에 넣지 않고 바로 판매해 골드로 받아요 (소모품·외형은 그대로). {GACHA.autoBagLimit.toLocaleString()}회를 넘게 뽑으면 가방이 넘치지 않도록 보관 등급에 하한이 생겨요
            {keepMin !== 'common' ? (
              <>
                {' '}— {autoMax.toLocaleString()}회는 <RarityText rarity={keepMin}>{RARITY_INFO[keepMin].ko}</RarityText> 이상만 보관
              </>
            ) : null}
            .
          </div>
        </div>
        <div className="row between small" style={{ marginTop: 8 }}>
          <span>
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b> · <GemAmount n={s.player.gems || 0} />
          </span>
          <span className="tiny dim">
            <span className="kbd">G</span> 이어서 소환
          </span>
          <span className="muted">
            전설 천장까지 <b className="gold-t">{GACHA.pity - s.gacha.pity}</b>회 · 총 {s.gacha.pulls.toLocaleString()}회 소환
          </span>
        </div>
      </Win>

      <Win className="gacha-info">
        <div className="tabs">
          <button className={`tab ${tab === 'rates' ? 'on' : ''}`} onClick={() => setTab('rates')}>
            확률표
          </button>
          <button className={`tab ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>
            소환 기록 {equipHistory.length}
          </button>
        </div>
        {tab === 'rates' ? (
          <div className="col">
            {GACHA.rates.map(([r, p]) => (
              <div key={r} className="rate-row">
                <RarityText rarity={r}>{RARITY_INFO[r].en}</RarityText>
                <span className="tiny muted">{RARITY_INFO[r].ko !== RARITY_INFO[r].en ? RARITY_INFO[r].ko : ''}</span>
                <span className="grow rate-track">
                  <span style={{ width: Math.max(1, p * 2) + '%', background: RARITY_INFO[r].color }} />
                </span>
                <b className="num">{p}%</b>
              </div>
            ))}
            <div className="sep" />
            <div className="tiny muted">
              · {GACHA.pity}회 연속으로 전설 이상이 나오지 않으면 다음 소환은 전설 확정.
              <br />· <span className="r-s">S</span>·<span className="r-ss">SS</span>는 소환에서 아주 드물게 나와요. <span className="r-sss">SSS</span>·<span className="r-ultra">울트라S</span>·<span className="r-secret">시크릿</span>·<span className="r-supersecret">슈퍼 시크릿</span>·<span className="r-universal">유니버셜 시크릿</span>은 합성으로만 얻을 수 있어요 (같은 등급 3개 → 한 단계 위).
              <br />· 10회 소환은 희귀 이상 1개 이상 확정.
              <br />· 같은 외형(칭호·망토·오라)이 중복되면 등급 가치의 50%를 골드로 돌려받습니다.
              <br />· 자동 소환은 1회 {GACHA.auto.toLocaleString()} G부터 최대 {GACHA.autoMaxCap.toLocaleString()}회까지, 최대 횟수가 클수록 대량 소환 프리미엄이 붙어요 ({premiumLadder(GACHA.autoMaxCap)}). 확률·천장은 동일합니다 (10회 확정 보장은 없음).
              <br />· 캐릭터는 <b>캐릭터 소환</b>, 펫은 <b>펫 소환</b> 탭에서 따로 소환해요.
              <br />· 소환은 언제나 보상을 줍니다. 꽝은 없습니다.
            </div>
          </div>
        ) : (
          <div className="gacha-history">
            {equipHistory.length === 0 && <div className="empty-state">아직 소환 기록이 없습니다.</div>}
            {equipHistory.slice(0, 60).map((h, i) => (
              <div key={i} className="row small">
                <ItemIcon item={h.itemId} size={20} />
                <RarityText rarity={h.rarity}>{getItem(h.itemId).name}</RarityText>
                <span className="grow" />
                {h.converted ? <span className="tiny gold-t">+{h.converted} G</span> : null}
                <span className="tiny dim">{new Date(h.at).toLocaleDateString('ko-KR')}</span>
              </div>
            ))}
          </div>
        )}
      </Win>
    </div>
  );
}

type Banner = 'equip' | 'char' | 'pet';
const BANNERS: { id: Banner; label: string; sub: string; icon: string; tint: string }[] = [
  { id: 'equip', label: '장비 소환', sub: '장비 · 소모품 · 외형', icon: 'sword', tint: '#ffd43b' },
  { id: 'char', label: '캐릭터 소환', sub: '새 캐릭터', icon: 'person', tint: '#74c0fc' },
  { id: 'pet', label: '펫 소환', sub: '정령 펫', icon: 'pet_undine', tint: '#4dabf7' },
];

/** Summoning altar with three separate banners. */
export function Gacha() {
  const [banner, setBanner] = useState<Banner>(() => {
    try {
      return (sessionStorage.getItem('lifeRPG3.banner') as Banner) || 'equip';
    } catch {
      return 'equip';
    }
  });
  const pickBanner = (b: Banner) => {
    setBanner(b);
    try {
      sessionStorage.setItem('lifeRPG3.banner', b);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="gacha-wrap">
      <div className="banner-tabs">
        {BANNERS.map((b) => (
          <button key={b.id} className={`banner-tab ${banner === b.id ? 'on' : ''}`} onClick={() => pickBanner(b.id)}>
            <PixelIcon icon={b.icon} tint={b.tint} size={22} />
            <span>
              <b>{b.label}</b>
              <span className="tiny muted"> {b.sub}</span>
            </span>
          </button>
        ))}
      </div>
      {banner === 'equip' ? <EquipBanner /> : banner === 'char' ? <CharBanner /> : <PetBanner />}
    </div>
  );
}
