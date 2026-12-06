import { memo, useCallback, useMemo, useState } from 'react';
import { WEAPON_KINDS } from '../../data/weapons';
import { ARMOR_MATERIALS } from '../../data/armor';
import { ACC_KINDS } from '../../data/accessories';
import { getItem, RARITY_INFO, SLOT_LABEL } from '../../data/items';
import type { BatchSynthResult, SynthResult } from '../../game/inventory';
import { autoPickSynth, batchSynthesize, batchSynthPreview, checkSynthesis, nextRarity, SYNTH_COST, SYNTH_COUNT, SYNTH_GREAT_CHANCE, synthCandidateCounts, synthCandidates, synthesize } from '../../game/inventory';
import type { InventoryEntry, Rarity } from '../../game/types';
import { isMythicPlus, RARITIES, rarityRank, TOP_RARITY } from '../../game/types';
import { DIVINE_SLOTS } from '../../data/divine';
import { divineReady } from '../../game/divine';
import { DivinePanel } from './DivinePanel';
import { act, useGame } from '../../store/store';
import { Btn, calmClass, ItemSlot, Modal, Pager, PixelIcon, RarityText, usePaged } from '../components';
import { confirmDialog } from '../uiStore';

/** Candidate slots per page. */
const SYNTH_PAGE = 120;

const CandSlot = memo(function CandSlot(props: { e: InventoryEntry; selected: boolean; onToggle: (uid: string) => void }) {
  const { e } = props;
  return <ItemSlot item={e.itemId} plus={e.plus} selected={props.selected} onClick={() => props.onToggle(e.uid)} />;
});

/** 합성소 — 같은 등급 장비 3개 + 골드 → 다음 등급 장비 1개. */
export function SynthesisPanel() {
  const s = useGame();
  const [mode, setMode] = useState<'normal' | 'divine'>('normal');
  const [rarity, setRarity] = useState<Rarity>('common');
  const [sel, setSel] = useState<string[]>([]);
  const [result, setResult] = useState<SynthResult | null>(null);

  // one pass for the tab counts, one for this tab's materials — only when the bag changes
  const counts = useMemo(() => synthCandidateCounts(s), [s.inventory, s.player.equipment]);
  const cands = useMemo(() => synthCandidates(s, rarity), [s.inventory, s.player.equipment, rarity]);
  const candById = useMemo(() => new Map(cands.map((e) => [e.uid, e])), [cands]);
  const chosen = sel.filter((u) => candById.has(u));
  const chk = checkSynthesis(s, chosen);
  const paged = usePaged(cands, SYNTH_PAGE, rarity);
  const target = nextRarity(rarity)!;
  const cost = SYNTH_COST[rarity];
  const slotHint = chosen.length === SYNTH_COUNT ? chk.slot : undefined;
  const readyDivine = useMemo(() => divineReady(s, DIVINE_SLOTS).length, [s.inventory, s.player.equipment]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useCallback(
    (u: string) =>
      setSel((prev) => {
        const cur = prev.filter((x) => candById.has(x));
        if (cur.includes(u)) return cur.filter((x) => x !== u);
        return cur.length < SYNTH_COUNT ? [...cur, u] : cur;
      }),
    [candById],
  );

  const run = async () => {
    const risky = chosen.map((u) => candById.get(u)!).filter((e) => e.plus >= 3 || getItem(e.itemId).unique);
    if (risky.length) {
      const ok = await confirmDialog({
        title: '합성 확인',
        text: `강화했거나 특별한 장비가 재료에 들어 있어요:\n${risky.map((e) => `· ${getItem(e.itemId).name}${e.plus ? ' +' + e.plus : ''}`).join('\n')}\n재료는 사라지고 강화 단계도 이어지지 않습니다. 합성할까요?`,
        ok: '합성',
        danger: true,
      });
      if (!ok) return;
    }
    const r = act((d, c) => synthesize(d, c, chosen));
    if (r.ok) {
      setResult(r.value);
      setSel([]);
    }
  };

  const divineTab = (
    <button className={`tab divine-tab ${mode === 'divine' ? 'on' : ''}`} onClick={() => setMode('divine')} title="유니버셜 시크릿 장비를 모든 종류 1개씩 모아 디바인 장비로">
      <span className={mode === 'divine' ? '' : 'r-divine'}>✦ 디바인</span> {readyDivine ? <b className="divine-dot">{readyDivine}</b> : null}
    </button>
  );
  if (mode === 'divine')
    return (
      <div className="synth">
        <div className="tabs">
          <button className="tab" onClick={() => setMode('normal')}>
            ◀ 일반 합성
          </button>
          {divineTab}
        </div>
        <DivinePanel />
      </div>
    );

  return (
    <div className="synth">
      <div className="small muted">
        같은 등급 장비 <b>{SYNTH_COUNT}개</b>와 골드를 넣으면 <b>한 단계 높은 등급</b>의 장비가 무작위로 나와요. 신화 위로는 <span className="r-s">S</span> → <span className="r-ss">SS</span> → <span className="r-sss">SSS</span> → <span className="r-ultra">울트라S</span> → <span className="r-secret">시크릿</span> → <span className="r-supersecret">슈퍼 시크릿</span> → <span className="r-universal">유니버셜 시크릿</span>까지 올라가요. (그 위 <span className="r-divine">디바인</span>은 오른쪽 ✦ 디바인 탭에서) 세 재료의 부위가 모두 같으면 같은 부위가, 같은 계열 무기·같은 소재 방어구·같은 종류 장신구 3개면 그 계열/소재/종류가 유지되고, {Math.round(SYNTH_GREAT_CHANCE * 100)}% 확률로 <span className="gold-t">대성공</span>(+1~+3 강화된 상태)!
      </div>
      <div className="tabs" style={{ marginTop: 8 }}>
        {RARITIES.filter((r) => rarityRank(r) < rarityRank(TOP_RARITY) && (!isMythicPlus(r) || r === 'mythic' || r === rarity || (counts[r] || 0) > 0)).map((r) => (
          <button
            key={r}
            className={`tab ${rarity === r ? 'on' : ''}`}
            onClick={() => {
              setRarity(r);
              setSel([]);
            }}
          >
            <span className={rarity === r ? '' : `r-${r}`}>{RARITY_INFO[r].ko}</span> {counts[r] || 0}
          </button>
        ))}
        {divineTab}
      </div>

      <div className="synth-bench">
        <div className="synth-mats">
          {Array.from({ length: SYNTH_COUNT }, (_, i) => {
            const u = chosen[i];
            const e = u ? candById.get(u) : null;
            return e ? (
              <ItemSlot key={u} item={e.itemId} plus={e.plus} onClick={() => toggle(u)} />
            ) : (
              <div key={'empty' + i} className="slot empty synth-empty">
                +
              </div>
            );
          })}
        </div>
        <div className="synth-arrow">
          <span className="gold-t">▶</span>
          <span className="tiny muted num">{cost.toLocaleString()} G</span>
        </div>
        <div className="synth-out" style={{ ['--rc' as string]: RARITY_INFO[target].color } as React.CSSProperties}>
          <span className="big">?</span>
          <span className="tiny">
            <RarityText rarity={target}>{RARITY_INFO[target].ko}</RarityText>
          </span>
          <span className="tiny dim">{chosen.length === SYNTH_COUNT && chk.kind ? WEAPON_KINDS[chk.kind].ko : chosen.length === SYNTH_COUNT && chk.material && slotHint ? `${ARMOR_MATERIALS[chk.material].ko} ${SLOT_LABEL[slotHint]}` : chosen.length === SYNTH_COUNT && chk.accKind ? ACC_KINDS[chk.accKind].ko : slotHint ? SLOT_LABEL[slotHint] : '무작위 부위'}</span>
        </div>
      </div>

      <div className="row wrap" style={{ justifyContent: 'center', margin: '10px 0' }}>
        <Btn variant="ghost" size="sm" disabled={cands.length < SYNTH_COUNT} onClick={() => setSel(autoPickSynth(s, rarity))}>
          자동 채우기
        </Btn>
        <Btn variant="ghost" size="sm" disabled={!chosen.length} onClick={() => setSel([])}>
          비우기
        </Btn>
        <Btn variant="purple" disabled={!chk.ok || s.player.gold < cost} onClick={run} sfx={null}>
          <PixelIcon icon="hammer" tint="#e5dbff" size={16} /> 합성하기 ({cost.toLocaleString()} G)
        </Btn>
      </div>
      {chosen.length === SYNTH_COUNT && !chk.ok && <div className="warn-line">{chk.reason}</div>}
      {chk.ok && s.player.gold < cost && <div className="warn-line">골드가 {(cost - s.player.gold).toLocaleString()} G 부족합니다.</div>}

      <BatchSynthBox rarity={rarity} onDone={() => setSel([])} />

      <div className="tiny muted">재료로 쓸 수 있는 {RARITY_INFO[rarity].ko} 장비 (장착 중·잠긴 장비 제외)</div>
      {cands.length === 0 ? (
        <div className="empty-state small">이 등급의 남는 장비가 없어요. 전투 전리품·보물상자·소환으로 모아 보세요.</div>
      ) : (
        <>
          <Pager {...paged} />
          <div className={'inv-grid' + calmClass(paged.items.map((e) => getItem(e.itemId).rarity))} style={{ marginTop: 6 }}>
            {paged.items.map((e) => (
              <CandSlot key={e.uid} e={e} selected={chosen.includes(e.uid)} onToggle={toggle} />
            ))}
          </div>
          <Pager {...paged} />
        </>
      )}

      {result && (
        <Modal title={result.great ? 'SYNTHESIS — 대성공!' : 'SYNTHESIS SUCCESS'} color="gold" onClose={() => setResult(null)}>
          <div className="synth-result" style={{ ['--rc' as string]: RARITY_INFO[getItem(result.itemId).rarity].color } as React.CSSProperties}>
            <ItemSlot item={result.itemId} plus={result.plus} size={84} />
            <div className="big">
              <RarityText rarity={getItem(result.itemId).rarity}>
                {getItem(result.itemId).name}
                {result.plus ? ` +${result.plus}` : ''}
              </RarityText>
            </div>
            <div className="small muted">
              {RARITY_INFO[getItem(result.itemId).rarity].ko} · {SLOT_LABEL[getItem(result.itemId).slot!]}
              {result.sameSlot ? ' (같은 부위 합성)' : ''}
            </div>
            <div className="small">{getItem(result.itemId).desc}</div>
          </div>
          <div className="modal-actions">
            <Btn variant="gold" onClick={() => setResult(null)}>
              확인
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 일괄 합성 — 선택한 등급의 장비를 3개씩 묶어 한 번에 합성 (원하면 목표 등급까지 연쇄). */
function BatchSynthBox({ rarity, onDone }: { rarity: Rarity; onDone: () => void }) {
  const s = useGame();
  const next = nextRarity(rarity)!;
  const [target, setTarget] = useState<Rarity>(next);
  const [includeUpgraded, setIncludeUpgraded] = useState(false);
  const [sameSlotOnly, setSameSlotOnly] = useState(false);
  const [done, setDone] = useState<BatchSynthResult | null>(null);
  const tgt = RARITIES.indexOf(target) > RARITIES.indexOf(rarity) ? target : next;
  const targets = RARITIES.filter((r) => RARITIES.indexOf(r) > RARITIES.indexOf(rarity));
  const opts = useMemo(() => ({ target: tgt, includeUpgraded, sameSlotOnly }), [tgt, includeUpgraded, sameSlotOnly]);
  // the preview plans every trio — recompute only when its inputs change
  const pv = useMemo(() => batchSynthPreview(s, rarity, opts), [s.inventory, s.player.equipment, s.player.gold, rarity, opts]);
  const stepText = pv.steps
    .filter((x) => x.trios > 0)
    .map((x) => `${RARITY_INFO[x.rarity].ko}→${RARITY_INFO[nextRarity(x.rarity)!].ko} ${x.trios}회`)
    .join(' · ');

  const run = async () => {
    const ok = await confirmDialog({
      title: '일괄 합성',
      text:
        `${RARITY_INFO[rarity].ko} 장비 ${pv.materials}개를 재료로 합성합니다.\n` +
        `${stepText}\n총 ${pv.trios}회 · ${pv.cost.toLocaleString()} G` +
        (pv.shortOfGold ? '\n(골드가 모자라 가능한 만큼만 합성해요)' : '') +
        (tgt !== next ? `\n합성 결과와 남는 상위 등급 장비도 ${RARITY_INFO[tgt].ko}까지 이어서 합성돼요.` : '') +
        '\n장착 중·잠긴 장비와 특별한 장비는 쓰지 않습니다. 진행할까요?',
      ok: '일괄 합성',
      danger: tgt !== next,
    });
    if (!ok) return;
    const r = act((d, c) => batchSynthesize(d, c, rarity, opts));
    if (r.ok) {
      setDone(r.value);
      onDone();
    }
  };

  const { finalSorted, counts } = useMemo(() => {
    const finalSorted = done ? done.final.slice().sort((a, b) => RARITIES.indexOf(getItem(b.itemId).rarity) - RARITIES.indexOf(getItem(a.itemId).rarity) || b.plus - a.plus) : [];
    const counts = new Map<Rarity, number>();
    for (const r of finalSorted) counts.set(getItem(r.itemId).rarity, (counts.get(getItem(r.itemId).rarity) || 0) + 1);
    return { finalSorted, counts };
  }, [done]);

  return (
    <div className="batch-synth">
      <div className="row between wrap" style={{ gap: 6 }}>
        <b className="small">
          BATCH <span className="muted">일괄 합성</span>
        </b>
        <label className="small row" style={{ gap: 4 }}>
          목표 등급
          <select className="input" style={{ width: 120, color: RARITY_INFO[tgt].color }} value={tgt} onChange={(e) => setTarget(e.target.value as Rarity)}>
            {targets.map((r) => (
              <option key={r} value={r} style={{ color: RARITY_INFO[r].color }}>
                {RARITY_INFO[r].ko}
                {r === next ? ' (한 단계)' : ' 까지 연쇄'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row wrap small" style={{ gap: 12, margin: '6px 0' }}>
        <label className="row" style={{ gap: 4 }}>
          <input type="checkbox" checked={sameSlotOnly} onChange={(e) => setSameSlotOnly(e.target.checked)} /> 같은 부위끼리만
        </label>
        <label className="row" style={{ gap: 4 }}>
          <input type="checkbox" checked={includeUpgraded} onChange={(e) => setIncludeUpgraded(e.target.checked)} /> 강화된 장비(+1 이상)도 사용
        </label>
      </div>
      <div className="row between wrap" style={{ gap: 6 }}>
        <span className="small muted grow">
          {pv.trios ? (
            <>
              {stepText} · <b className="gold-t">{pv.cost.toLocaleString()} G</b>
              {pv.shortOfGold && <span className="red-t"> (골드 부족 — 일부만)</span>}
            </>
          ) : pv.shortOfGold ? (
            <span className="red-t">골드가 부족해요 ({SYNTH_COST[rarity].toLocaleString()} G 필요)</span>
          ) : (
            `합성할 ${RARITY_INFO[rarity].ko} 장비 묶음(${SYNTH_COUNT}개)이 없어요`
          )}
          {(pv.skippedUpgraded > 0 || pv.skippedUnique > 0) && (
            <span className="tiny dim">
              {' '}
              · 제외: {pv.skippedUpgraded > 0 ? `강화됨 ${pv.skippedUpgraded}` : ''}
              {pv.skippedUpgraded > 0 && pv.skippedUnique > 0 ? ', ' : ''}
              {pv.skippedUnique > 0 ? `특별 ${pv.skippedUnique}` : ''}
            </span>
          )}
        </span>
        <Btn variant="purple" size="sm" disabled={!pv.trios} onClick={run} sfx={null}>
          <PixelIcon icon="hammer" tint="#e5dbff" size={14} /> 일괄 합성 ({pv.trios}회)
        </Btn>
      </div>
      <div className="tiny dim" style={{ marginTop: 4 }}>
        같은 부위·같은 계열끼리 먼저 묶고, 가치가 낮은 장비부터 재료로 써요. 장착 중·잠긴 장비와 특별한 장비는 절대 쓰지 않아요. 연쇄 합성에서는 이번에 나온 장비(대성공 포함)도 다음 단계 재료가 돼요.
      </div>

      {done && (
        <Modal title={`BATCH SYNTHESIS — ${done.results.length}회`} color="gold" onClose={() => setDone(null)}>
          <div className="batch-result">
            <div className="small">
              <b className="gold-t">{done.spent.toLocaleString()} G</b> 사용 · 합성 {done.results.length}회
              {done.great > 0 && (
                <>
                  {' '}
                  · <span className="gold-t">대성공 {done.great}회</span>
                </>
              )}
              {done.stoppedForGold && <span className="red-t"> · 골드가 떨어져 중단</span>}
            </div>
            <div className="row wrap small" style={{ gap: 8, justifyContent: 'center' }}>
              {[...counts].map(([r, n]) => (
                <RarityText key={r} rarity={r}>
                  {RARITY_INFO[r].ko} ×{n}
                </RarityText>
              ))}
            </div>
            <div className="batch-grid">
              {finalSorted.slice(0, 60).map((r) => (
                <ItemSlot key={r.uid} item={r.itemId} plus={r.plus} size={44} />
              ))}
            </div>
            {finalSorted.length > 60 && <div className="tiny muted">외 {finalSorted.length - 60}개 — 가방에서 확인하세요</div>}
          </div>
          <div className="modal-actions">
            <Btn variant="gold" onClick={() => setDone(null)}>
              확인
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
