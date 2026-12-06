import { useMemo, useState } from 'react';
import { DIVINE_BOOST, DIVINE_SLOTS, divineItemOf, divineParts, divinePartsText } from '../../data/divine';
import { getItem, RARITY_INFO, SLOT_LABEL } from '../../data/items';
import type { DivineResult } from '../../game/divine';
import { checkDivine, fuseDivine } from '../../game/divine';
import type { EquipSlot } from '../../game/types';
import { act, useGame } from '../../store/store';
import { DivineReveal } from '../DivineReveal';
import { GearFamilyLine, statText } from '../GearInfo';
import { AscendedLayers, Btn, ItemIcon, ItemSlot, PixelIcon, RarityText } from '../components';
import { confirmDialog } from '../uiStore';

/**
 * ✦ 디바인 합성 — every Universal Secret piece of one slot (one of each kind) → that
 * slot's Divine piece, which stacks all of their effects with higher stats.
 */
export function DivinePanel() {
  const s = useGame();
  const [slot, setSlot] = useState<EquipSlot>('weapon');
  const [done, setDone] = useState<DivineResult | null>(null);
  const checks = useMemo(() => Object.fromEntries(DIVINE_SLOTS.map((sl) => [sl, checkDivine(s, sl)])) as Record<EquipSlot, ReturnType<typeof checkDivine>>, [s.inventory, s.player.equipment]); // eslint-disable-line react-hooks/exhaustive-deps
  const chk = checks[slot];
  const target = divineItemOf(slot);
  const parts = divineParts(slot);

  const run = async () => {
    const warn: string[] = [];
    if (chk.equippedCount) warn.push(`· 장착 중인 장비 ${chk.equippedCount}개 (디바인 장비가 그 자리에 바로 장착돼요)`);
    if (chk.lockedCount) warn.push(`· 잠긴 장비 ${chk.lockedCount}개`);
    if (chk.investedCount) warn.push(`· 강화·초월·룬을 넣은 장비 ${chk.investedCount}개 (가장 높은 +${chk.plus}${chk.star ? ` · ★${chk.star}` : ''}${chk.runeSlots ? ` · 추가 룬 칸 ${chk.runeSlots}` : ''}은 디바인 장비가 이어받고, 룬 ${chk.runesBack}개는 가방으로 돌아와요)`);
    const ok = await confirmDialog({
      title: '디바인 합성',
      text: `유니버셜 시크릿 ${divinePartsText(slot)} ${parts.length}개를 하나로 합쳐 「${target.name}」을(를) 만들어요.\n재료 ${parts.length}개는 사라집니다.${warn.length ? '\n\n재료에 포함된 것:\n' + warn.join('\n') : ''}`,
      ok: '✦ 합성',
      danger: warn.length > 0,
    });
    if (!ok) return;
    const r = act((d, c) => fuseDivine(d, c, slot));
    if (r.ok) setDone(r.value);
  };

  return (
    <div className="divine-panel">
      <div className="small muted">
        같은 부위의 <span className="r-universal">유니버셜 시크릿</span> 장비를 <b>모든 종류 1개씩</b> 모으면 하나로 합쳐 <span className="r-divine">디바인</span> 장비가 돼요. 무기 15종 · 투구 4종 · 갑옷 4종 · 장갑 4종 · 신발 4종 · 장신구 6종. 재료의 <b>모든 효과가 중첩</b>되고 능력치는 재료 합계의 <b>{Math.round(DIVINE_BOOST * 100)}%</b>! 장착·잠금 중인 장비도 쓸 수 있어요. (골드 무료)
      </div>
      <div className="divine-slots">
        {DIVINE_SLOTS.map((sl) => {
          const c = checks[sl];
          const def = divineItemOf(sl);
          const total = c.parts.length;
          return (
            <button key={sl} className={`divine-slot ${slot === sl ? 'on' : ''} ${c.ok ? 'ready' : ''}`} onClick={() => setSlot(sl)}>
              <span className="divine-slot-ico">
                <ItemIcon item={def} size={30} />
              </span>
              <span className="tiny">{SLOT_LABEL[sl]}</span>
              <span className={`tiny num ${c.ok ? 'r-divine' : 'muted'}`}>
                {total - c.missing}/{total}
              </span>
            </button>
          );
        })}
      </div>

      <div className="divine-bench">
        <div className="divine-parts">
          {chk.parts.map((p) => {
            const def = getItem(p.itemId);
            return (
              <div key={p.itemId} className={`divine-part ${p.pick ? 'ok' : 'miss'}`} title={`${def.name}${p.owned ? ` — 보유 ${p.owned}개` : ' — 없음'}${p.equippedAt ? ' (장착 중)' : ''}${p.pick?.locked ? ' (잠김)' : ''}`}>
                <ItemSlot item={def} plus={p.pick?.plus} star={p.pick?.star} equipped={!!p.equippedAt} locked={p.pick?.locked} size={40} />
                <span className="tiny divine-part-n">{p.owned ? `×${p.owned}` : '없음'}</span>
              </div>
            );
          })}
        </div>
        <div className="divine-arrow">
          <span className="r-divine big">▶</span>
          <span className="tiny muted">무료</span>
        </div>
        <div className="divine-out">
          <div className={`divine-out-ico ${chk.ok ? 'ready' : ''}`}>
            <ItemSlot item={target} plus={chk.ok ? chk.plus : undefined} star={chk.ok ? chk.star : undefined} size={84} />
          </div>
          <div className="small">
            <RarityText rarity="divine">{target.name}</RarityText>
          </div>
          <div className="tiny muted">
            {RARITY_INFO.divine.ko} · {SLOT_LABEL[slot]}
          </div>
        </div>
      </div>

      <div className="row wrap" style={{ justifyContent: 'center', margin: '10px 0' }}>
        <Btn variant="gold" className="divine-btn" disabled={!chk.ok} onClick={run} sfx={null}>
          <PixelIcon icon="star" tint="#ff9cf2" size={16} /> ✦ 디바인 합성
        </Btn>
      </div>
      {!chk.ok && <div className="warn-line">{chk.reason} 없는 장비는 같은 부위·같은 종류 슈퍼 시크릿 3개를 합성하면 얻을 수 있어요.</div>}

      <div className="divine-info">
        <div className="small">
          <b>능력치</b> <span className="tiny muted">(재료 {parts.length}개 합계 × {DIVINE_BOOST})</span>
        </div>
        <div className="small blue-t">{statText(target.stats ?? {})}</div>
        <GearFamilyLine def={target} s={s} />
        <div className="tiny dim">{target.desc}</div>
      </div>

      {done && (
        <DivineReveal
          title="DIVINE"
          sub={`✦ ${getItem(done.itemId).name} ✦`}
          label="디바인 합성"
          cta="✦ 신의 장비를 손에 넣는다 ✦"
          onClose={() => setDone(null)}
          art={
            <span className="divine-reveal-item asc asc-divine">
              <ItemIcon item={done.itemId} size={120} />
              <AscendedLayers def={getItem(done.itemId)} size={120} />
            </span>
          }
        >
          <div className="small r-divine">유니버셜 시크릿 {done.consumed}개의 모든 힘이 하나로!</div>
          <div className="tiny blue-t">{statText(getItem(done.itemId).stats ?? {})}</div>
          <div className="tiny">
            {done.plus ? `+${done.plus} ` : ''}
            {done.star ? `★${done.star} ` : ''}
            {done.equippedAt ? '— 바로 장착했어요 (잠금 상태)' : '— 가방에 들어갔어요 (잠금 상태)'}
          </div>
        </DivineReveal>
      )}
    </div>
  );
}
