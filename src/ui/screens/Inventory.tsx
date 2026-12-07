import { memo, useCallback, useMemo, useState } from 'react';
import { getItem, ITEMS, RARITY_INFO, SLOT_LABEL } from '../../data/items';
import { isEquipped } from '../../game/core';
import type { BulkOpenResult } from '../../game/inventory';
import { equip, isBulkOpenable, isBulkUsable, MAX_PLUS, openMany, planUseAll, positionsFor, sellItem, sellPrice, setCosmetic, toggleLock, unequip, upgradeCost, upgradeItem, UPGRADE_RATES, useAllConsumables, useItem, useMany } from '../../game/inventory';
import { equipBest } from '../../game/bestGear';
import { scaledStats } from '../../game/progression';
import { RARITIES } from '../../game/types';
import type { EquipPosition, InventoryEntry } from '../../game/types';
import { act, useGame } from '../../store/store';
import { Btn, calmClass, HeroSprite, ItemIcon, ItemSlot, Pager, PixelIcon, RarityText, usePaged, Win } from '../components';
import { confirmDialog } from '../uiStore';
import { equippedFor, StatCompare } from './Shop';
import { SynthesisPanel } from './SynthesisPanel';
import { familyLabel, GearCodex, GearFamilyLine, SetBonusSummary } from '../GearInfo';
import { OpenResultModal } from './OpenResult';
import { PickGearModal, RuneMergePanel, RuneSockets, TranscendPanel } from './RunePanel';
import { entryRuneStats, isInvested } from '../../game/runes';
import { statText } from '../GearInfo';

type Filter = 'all' | 'equipment' | 'consumable' | 'special' | 'rune' | 'cosmetic' | 'synth' | 'codex';

/** Slots per inventory page. */
const INV_PAGE = 120;

/** One inventory slot; memoised so selecting an item re-renders only two slots. */
const InvSlot = memo(function InvSlot(props: { e: InventoryEntry; equipped: boolean; selected: boolean; onSelect: (uid: string) => void; onLock: (uid: string) => void }) {
  const { e } = props;
  return (
    <ItemSlot
      item={e.itemId}
      qty={e.qty}
      plus={e.plus}
      star={e.star}
      runes={e.runes?.length}
      equipped={props.equipped}
      locked={!!e.locked}
      selected={props.selected}
      onClick={() => props.onSelect(e.uid)}
      onRightClick={() => props.onLock(e.uid)}
    />
  );
});

export function Inventory() {
  const s = useGame();
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<string | null>(null);
  const [opened, setOpened] = useState<BulkOpenResult | null>(null);
  const [picking, setPicking] = useState<InventoryEntry | null>(null);

  const equippedSet = useMemo(() => new Set(Object.values(s.player.equipment).filter(Boolean) as string[]), [s.player.equipment]);
  // sorted once per change (keys precomputed — the comparator used to look everything up again)
  const entries = useMemo(() => {
    const keyed = s.inventory
      .filter((e) => filter === 'all' || filter === 'cosmetic' || filter === 'synth' || filter === 'codex' || (filter === 'rune' ? !!getItem(e.itemId).rune : getItem(e.itemId).category === filter))
      .map((e, i) => {
        const d = getItem(e.itemId);
        return { e, i, eq: equippedSet.has(e.uid) ? 1 : 0, cat: d.category, r: RARITIES.indexOf(d.rarity) };
      });
    keyed.sort((a, b) => b.eq - a.eq || (a.cat !== b.cat ? a.cat.localeCompare(b.cat) : 0) || b.r - a.r || a.i - b.i);
    return keyed.map((k) => k.e);
  }, [s.inventory, equippedSet, filter]);
  const paged = usePaged(entries, INV_PAGE, filter);
  const onSelect = useCallback((u: string) => setSel(u), []);
  const onLock = useCallback((u: string) => act((d, c) => toggleLock(d, c, u)), []);
  const selEntry: InventoryEntry | undefined = s.inventory.find((e) => e.uid === sel) ?? (filter !== 'cosmetic' && filter !== 'synth' && filter !== 'codex' ? entries[0] : undefined);
  const def = selEntry ? getItem(selEntry.itemId) : null;
  const eq = selEntry ? isEquipped(s, selEntry.uid) : false;
  const eqPos = selEntry ? (Object.entries(s.player.equipment).find(([, u]) => u === selEntry.uid)?.[0] as EquipPosition | undefined) : undefined;

  const doUse = () => {
    if (!selEntry) return;
    act((d, c) => useItem(d, c, selEntry.uid));
  };
  /** Opens `n` chests / eggs of the selected stack at once. */
  const doOpen = async (n: number) => {
    if (!selEntry || !def) return;
    if (n >= 100) {
      const ok = await confirmDialog({ title: '한 번에 열기', text: `${def.name} ${n.toLocaleString()}개를 한 번에 엽니다. 진행할까요?`, ok: '열기' });
      if (!ok) return;
    }
    const r = act((d, c) => openMany(d, c, selEntry.uid, n));
    if (r.ok) setOpened(r.value);
  };

  /** Uses every EXP book and as many potions as it takes to fill HP / MP, after showing the list. */
  const doUseAll = async () => {
    const plan = planUseAll(s);
    if (!plan.length) {
      act(useAllConsumables); // shows why there is nothing to use
      return;
    }
    const lines = plan.map((x) => `· ${getItem(x.itemId).name} ×${x.n.toLocaleString()}`);
    const levels = plan.some((x) => getItem(x.itemId).use?.type === 'exp') && !plan.some((x) => getItem(x.itemId).use?.type === 'heal');
    const ok = await confirmDialog({
      title: '소모품 일괄 사용',
      text: `${lines.slice(0, 12).join('\n')}${lines.length > 12 ? `\n… 외 ${lines.length - 12}종` : ''}\n\n경험의 서는 모두 읽고, 물약·엘릭서는 HP·MP가 가득 찰 만큼만 써요(작은 물약부터).${levels ? '\n레벨이 오르면 HP·MP가 저절로 다 차니 물약은 아껴 둬요.' : ''}`,
      ok: '사용',
    });
    if (ok) act(useAllConsumables);
  };

  const cosmetics = ITEMS.filter((i) => i.category === 'cosmetic');
  const totalSlots = paged.pages > 1 ? paged.items.length : Math.max(30, Math.ceil((paged.items.length + 1) / 6) * 6);

  return (
    <div className="inventory">
      <div className="inv-left">
        <Win title="INVENTORY" sub={`가방 · ${s.inventory.length}종`} right={<span className="chip gold">{s.player.gold.toLocaleString()} G</span>}>
          <div className="tabs">
            {(
              [
                ['all', '전체'],
                ['equipment', '장비'],
                ['consumable', '소모품'],
                ['special', '특수'],
                ['rune', '룬'],
                ['cosmetic', '외형'],
                ['synth', '합성'],
                ['codex', '장비 도감'],
              ] as [Filter, string][]
            ).map(([f, l]) => (
              <button key={f} className={`tab ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
                {l}
              </button>
            ))}
          </div>
          {filter === 'synth' ? (
            <SynthesisPanel />
          ) : filter === 'codex' ? (
            <GearCodex s={s} />
          ) : filter !== 'cosmetic' ? (
            <>
              {filter === 'consumable' && (
                <div className="sell-all-bar bulk-use-bar">
                  <Btn variant="green" size="sm" onClick={() => void doUseAll()}>
                    소모품 일괄 사용
                  </Btn>
                  <span className="tiny muted">경험의 서는 모두 읽고, 물약·엘릭서는 HP·MP가 가득 찰 만큼만 써요.</span>
                </div>
              )}
              <Pager {...paged} />
              <div className={'inv-grid' + calmClass(paged.items.map((e) => getItem(e.itemId).rarity))}>
                {paged.items.map((e) => (
                  <InvSlot key={e.uid} e={e} equipped={equippedSet.has(e.uid)} selected={selEntry?.uid === e.uid} onSelect={onSelect} onLock={onLock} />
                ))}
                {Array.from({ length: totalSlots - paged.items.length }, (_, i) => (
                  <div key={'e' + i} className="slot empty" />
                ))}
              </div>
              <Pager {...paged} />
            </>
          ) : (
            <div className="cos-list">
              {(['title', 'cape', 'aura'] as const).map((kind) => (
                <div key={kind} className="cos-group">
                  <div className="tiny muted">{kind === 'title' ? '칭호' : kind === 'cape' ? '망토' : '오라'}</div>
                  <div className="row wrap">
                    <button className={`cos-chip ${!s.player.cosmetics[kind] ? 'on' : ''}`} onClick={() => act((d, c) => setCosmetic(d, c, kind, null))}>
                      없음
                    </button>
                    {cosmetics
                      .filter((c) => c.cosmetic!.kind === kind)
                      .map((c) => {
                        const owned = s.ownedCosmetics.includes(c.id);
                        return (
                          <button key={c.id} className={`cos-chip ${s.player.cosmetics[kind] === c.id ? 'on' : ''}`} disabled={!owned} onClick={() => act((d, cx) => setCosmetic(d, cx, kind, c.id))} title={owned ? c.desc : '소환에서 획득 가능'}>
                            <ItemIcon item={c} size={18} />
                            <RarityText rarity={c.rarity}>{owned ? c.cosmetic!.value.startsWith('#') || c.cosmetic!.value === 'rainbow' ? c.name.replace(/^칭호: /, '') : c.cosmetic!.value : '???'}</RarityText>
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
              <div className="tiny dim">외형 아이템은 소환의 제단(가챠)에서 얻을 수 있어요.</div>
            </div>
          )}
        </Win>
      </div>

      <div className="inv-right">
        <Win
          title="EQUIPPED"
          sub="장착 장비"
          right={
            <Btn size="sm" variant="gold" onClick={() => act(equipBest)} title="가방의 모든 장비 중 전투력(공격·치명타·관통·피해량 × 체력·방어·회피·피해 감소)이 가장 높은 조합을 세트 효과·종류 효과·룬·강화까지 따져서 장착해요.">
              최고 조합 장착
            </Btn>
          }
        >
          <div className="paper-doll">
            <div className="doll-hero">
              <HeroSprite state={s} scale={7} />
            </div>
            <div className="doll-slots">
              {(['weapon', 'helmet', 'armor', 'gloves', 'boots', 'acc1', 'acc2'] as EquipPosition[]).map((pos) => {
                const uid = s.player.equipment[pos];
                const e = uid ? s.inventory.find((x) => x.uid === uid) : null;
                return (
                  <div key={pos} className="doll-slot">
                    {e ? <ItemSlot item={e.itemId} plus={e.plus} star={e.star} runes={e.runes?.length} size={44} selected={selEntry?.uid === e.uid} onClick={() => setSel(e.uid)} /> : <div className="slot empty" style={{ width: 44, height: 44 }} />}
                    <span className="tiny muted">{SLOT_LABEL[pos]}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <SetBonusSummary s={s} />
        </Win>

        <Win title="DETAIL" sub="상세" color={def && RARITIES.indexOf(def.rarity) >= 4 ? 'gold' : undefined}>
          {selEntry && def ? (
            <div className="col">
              <div className="row">
                <ItemSlot item={def} plus={selEntry.plus} size={64} />
                <div className="grow">
                  <div className="big">
                    <RarityText rarity={def.rarity}>
                      {def.name}
                      {selEntry.plus ? ` +${selEntry.plus}` : ''}
                    </RarityText>
                    {selEntry.star ? <b className="star-t"> ★{selEntry.star}</b> : null}
                  </div>
                  <div className="tiny muted">
                    {RARITY_INFO[def.rarity].en} {def.slot ? `· ${familyLabel(def)}` : ''} {def.level ? `· 권장 Lv ${def.level}` : ''} {selEntry.qty > 1 ? `· 보유 ${selEntry.qty}` : ''}
                    {eq && <span className="gold-t"> · 장착 중 ({SLOT_LABEL[eqPos!]})</span>}
                  </div>
                </div>
              </div>
              <p className="small">{def.desc}</p>
              <GearFamilyLine def={def} s={s} />
              {def.stats && <StatCompare stats={scaledStats(def.stats, selEntry.plus, selEntry.star)} compare={eq ? undefined : equippedFor(s, def)} />}
              {selEntry.runes?.length ? <div className="tiny blue-t">룬 각인: {statText(entryRuneStats(selEntry))}</div> : null}
              <div className="row wrap">
                {def.category === 'equipment' &&
                  (eq ? (
                    <Btn variant="ghost" onClick={() => act((d, c) => unequip(d, c, eqPos!))}>
                      해제
                    </Btn>
                  ) : (
                    <>
                      <Btn variant="gold" onClick={() => act((d, c) => equip(d, c, selEntry.uid))}>
                        장착
                      </Btn>
                      {def.slot === 'accessory' &&
                        positionsFor('accessory').map((p) => (
                          <Btn key={p} size="sm" variant="ghost" onClick={() => act((d, c) => equip(d, c, selEntry.uid, p))}>
                            {SLOT_LABEL[p]}에 장착
                          </Btn>
                        ))}
                    </>
                  ))}
                {def.use && !isBulkOpenable(def) && (
                  <Btn variant="green" onClick={() => (def.use?.type === 'pickGear' ? setPicking(selEntry) : doUse())}>
                    {def.use.type === 'pickGear' ? '사용 (장비 고르기)' : '사용'}
                  </Btn>
                )}
                {isBulkUsable(def) && selEntry.qty > 1 && def.use?.type === 'heal' && (
                  <Btn variant="green" size="sm" onClick={() => act((d, c) => useMany(d, c, selEntry.uid, selEntry.qty))} title="HP·MP가 가득 찰 만큼만 쓰고 나머지는 남겨 둬요.">
                    가득 찰 때까지 사용
                  </Btn>
                )}
                {isBulkUsable(def) && def.use?.type === 'exp' && (
                  <>
                    {selEntry.qty >= 20 && (
                      <Btn variant="green" size="sm" onClick={() => act((d, c) => useMany(d, c, selEntry.uid, 10))}>
                        10개 사용
                      </Btn>
                    )}
                    {selEntry.qty > 1 && (
                      <Btn variant="gold" size="sm" onClick={() => act((d, c) => useMany(d, c, selEntry.uid, selEntry.qty))}>
                        모두 사용 ×{selEntry.qty.toLocaleString()}
                      </Btn>
                    )}
                  </>
                )}
                {isBulkOpenable(def) && (
                  <>
                    <Btn variant="green" onClick={() => doOpen(1)}>
                      열기
                    </Btn>
                    {selEntry.qty >= 20 && (
                      <Btn variant="green" size="sm" onClick={() => doOpen(10)}>
                        10개 열기
                      </Btn>
                    )}
                    {selEntry.qty > 1 && (
                      <Btn variant="gold" size="sm" onClick={() => doOpen(selEntry.qty)}>
                        모두 열기 ×{selEntry.qty.toLocaleString()}
                      </Btn>
                    )}
                  </>
                )}
                <Btn variant="ghost" size="sm" onClick={() => act((d, c) => toggleLock(d, c, selEntry.uid))} sfx={null}>
                  <PixelIcon icon="lock" tint={selEntry.locked ? '#ffd43b' : '#8d94c4'} size={14} /> {selEntry.locked ? '잠금 해제' : '잠금'}
                </Btn>
                <Btn
                  variant="ghost"
                  size="sm"
                  disabled={eq || !!selEntry.locked}
                  onClick={async () => {
                    const invested = isInvested(selEntry);
                    if (RARITIES.indexOf(def.rarity) >= 3 || def.unique || invested) {
                      const note = invested ? '\n※ 뚫은 룬 칸과 초월(★)은 사라져요. (끼운 룬은 가방으로 돌아와요)' : '';
                      const ok = await confirmDialog({ title: '판매 확인', text: `${def.name}을(를) ${sellPrice(selEntry).toLocaleString()} G에 판매할까요?${note}`, ok: '판매', danger: true });
                      if (!ok) return;
                    }
                    act((d, c) => sellItem(d, c, selEntry.uid, 1));
                    setSel(null);
                  }}
                >
                  판매 {sellPrice(selEntry).toLocaleString()} G
                </Btn>
              </div>
              <RuneMergePanel s={s} entry={selEntry} />
              <RuneSockets key={selEntry.uid} s={s} entry={selEntry} />
              {def.category === 'equipment' && (
                <div className="forge">
                  <div className="win-title" style={{ marginBottom: 4 }}>
                    FORGE <span className="sub">대장간 강화</span>
                  </div>
                  {selEntry.plus < MAX_PLUS ? (
                    <>
                      <div className="small">
                        +{selEntry.plus} → <b className="gold-t">+{selEntry.plus + 1}</b> · 성공 확률 <b>{UPGRADE_RATES[selEntry.plus]}%</b> · 비용 <b className="gold-t">{upgradeCost(selEntry)} G</b>
                      </div>
                      <div className="tiny muted">강화 1단계마다 모든 능력치 +10%. 실패해도 장비는 사라지지 않아요.</div>
                      <Btn variant="purple" disabled={s.player.gold < upgradeCost(selEntry)} onClick={() => act((d, c) => upgradeItem(d, c, selEntry.uid))}>
                        <PixelIcon icon="hammer" tint="#e5dbff" size={16} /> 강화하기
                      </Btn>
                    </>
                  ) : (
                    <div className="gold-t small">최대 강화 단계 (+{MAX_PLUS}) — 아래 초월 강화로 더 올릴 수 있어요.</div>
                  )}
                </div>
              )}
              <TranscendPanel s={s} entry={selEntry} />
            </div>
          ) : (
            <div className="empty-state">아이템을 선택하세요.</div>
          )}
        </Win>
      </div>

      {opened && <OpenResultModal r={opened} onClose={() => setOpened(null)} />}
      {picking && (
        <PickGearModal
          s={s}
          ticket={picking}
          onClose={() => setPicking(null)}
          onPicked={(uid) => {
            setPicking(null);
            setFilter('equipment');
            setSel(uid);
          }}
        />
      )}
    </div>
  );
}
