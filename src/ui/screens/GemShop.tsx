import { Fragment, useState } from 'react';
import { RARITY_INFO } from '../../data/items';
import { AWAKEN_MAX, DIAMOND_RATE, formatGems, GEM_BUY_MAX, GEM_RATE, GEM_SECTIONS, gemSection, PET_SLOT_MAX, RUNE_EXTRA_MAX, RUNE_SOCKET_STONE, RUNE_SOCKETS, STAR_MAX } from '../../data/gems';
import { buyWithGems, exchangeDiamonds, exchangeGems, gemShopItems, maxDiamondExchange, maxGemExchange, pickPool } from '../../game/gems';
import { countItem } from '../../game/core';
import type { ItemDef } from '../../game/types';
import { act, useGame } from '../../store/store';
import { Btn, ItemIcon, ItemSlot, PixelIcon, RarityText, Win } from '../components';
import { confirmDialog, go } from '../uiStore';

/** Where an emerald-shop item is used, shown under its description. */
function gemUseHint(def: ItemDef) {
  const sec = gemSection(def);
  if (sec === 'rune') {
    const grades = (Object.entries(RUNE_SOCKETS) as [keyof typeof RARITY_INFO, number][]).map(([r, n]) => `${RARITY_INFO[r].ko} ${n}`).join(' · ');
    return `가방에서 장비를 고르고 [룬 각인]에서 끼워요. 빼는 건 무료예요. 기본 룬 칸: ${grades}칸 (확장석으로 +${RUNE_EXTRA_MAX}칸까지).`;
  }
  if (sec === 'forge')
    return def.id === RUNE_SOCKET_STONE
      ? `가방에서 장비를 고르고 [룬 각인 → 칸 뚫기]를 눌러요. 장비당 최대 +${RUNE_EXTRA_MAX}칸, 전설 미만 장비도 돼요.`
      : `가방에서 +10 장비를 고르고 [초월 강화]를 눌러요. ★${STAR_MAX}까지, 실패 없음.`;
  if (def.unlock === 'petSlot') return `사는 즉시 열려요. 펫 화면에서 [함께 출전]으로 펫을 더 내보내세요. 최대 +${PET_SLOT_MAX}칸.`;
  if (sec === 'pick') return `가방(특수)에서 [사용]을 누르면 ${RARITY_INFO[def.use?.type === 'pickGear' ? def.use.rarity : def.rarity].ko} 장비 ${pickPool(def.use?.type === 'pickGear' ? def.use.rarity : def.rarity).length}종 중 하나를 직접 골라 받아요.`;
  return `펫 화면에서 전설 이상 펫을 고르고 [각성]을 눌러요. ${AWAKEN_MAX}단계까지 겹쳐서 올릴 수 있어요.`;
}

/** Emerald green (the old gems are shown as 에메랄드). */
export const GEM_TINT = '#34d27b';
/** Pale diamond cyan. */
export const DIAMOND_TINT = '#c5f6fa';

/** An emerald amount with the pixel emerald icon. */
export function GemAmount({ n, size = 14, className = '' }: { n: number; size?: number; className?: string }) {
  return (
    <span className={`gem-t num ${className}`} title="에메랄드">
      <PixelIcon icon="emerald" tint={GEM_TINT} size={size} /> {formatGems(n)}
    </span>
  );
}

/** A diamond amount with the pixel diamond icon. */
export function DiamondAmount({ n, size = 14, className = '' }: { n: number; size?: number; className?: string }) {
  return (
    <span className={`dia-t num ${className}`} title="다이아몬드">
      <PixelIcon icon="diamond" tint={DIAMOND_TINT} size={size} /> {n.toLocaleString()}
    </span>
  );
}

/** 에메랄드 탭: 골드 → 에메랄드 환전, 에메랄드 → 다이아몬드 교환, 에메랄드로만 살 수 있는 상품. */
export function GemShop() {
  const s = useGame();
  const max = maxGemExchange(s);
  const [want, setWant] = useState(1);
  const items = gemShopItems();
  const [sel, setSel] = useState<string>(items[0].id);
  const [qty, setQty] = useState(1);
  const def = items.find((i) => i.id === sel) ?? items[0];
  const isSlot = def.unlock === 'petSlot';
  const slots = s.player.petSlots || 0;
  const slotLeft = Math.max(0, PET_SLOT_MAX - slots);
  const n = isSlot ? Math.max(1, Math.min(qty, slotLeft || 1)) : Math.max(1, Math.min(GEM_BUY_MAX, qty));
  const cost = def.gemPrice! * n;
  const have = isSlot ? slots : countItem(s, def.id);
  const soldOut = isSlot && slotLeft <= 0;
  const wantN = Math.max(1, Math.floor(want) || 1);
  const diaMax = maxDiamondExchange(s);
  const [diaWant, setDiaWant] = useState(1);
  const diaN = Math.max(1, Math.floor(diaWant) || 1);
  const diamonds = s.player.diamonds || 0;

  const exchange = async () => {
    const ok = await confirmDialog({
      title: '에메랄드 환전',
      text: `${(wantN * GEM_RATE).toLocaleString()} G를 에메랄드 ${wantN.toLocaleString()}개로 바꿉니다.\n에메랄드는 다시 골드로 바꿀 수 없어요. 진행할까요?`,
      ok: '환전',
    });
    if (ok) act((d, c) => exchangeGems(d, c, wantN));
  };

  const makeDiamonds = async () => {
    const ok = await confirmDialog({
      title: '다이아몬드 교환',
      text: `에메랄드 ${(diaN * DIAMOND_RATE).toLocaleString()}개로 다이아몬드 ${diaN.toLocaleString()}개를 만듭니다.\n다이아몬드는 다시 에메랄드로 바꿀 수 없어요. 진행할까요?`,
      ok: '교환',
    });
    if (ok && act((d, c) => exchangeDiamonds(d, c, diaN)).ok) setDiaWant(1);
  };

  return (
    <div className="gem-shop">
      <div className="gem-top">
      <Win className="gem-exchange" title="EMERALD EXCHANGE" sub="에메랄드 환전" color="purple">
        <div className="row wrap" style={{ gap: 14 }}>
          <div className="gem-rate">
            <span className="gold-t num">
              <PixelIcon icon="coin" tint="#ffcf4a" size={16} /> {GEM_RATE.toLocaleString()} G
            </span>
            <span className="arrow">→</span>
            <GemAmount n={1} size={18} />
          </div>
          <div className="small muted grow">
            보유 <b className="gold-t">{s.player.gold.toLocaleString()} G</b> · <GemAmount n={s.player.gems} /> · 지금 최대 <b>{max.toLocaleString()}</b>개 환전 가능
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
          <input className="input num" type="number" min={1} max={Math.max(1, max)} value={want} onChange={(e) => setWant(Math.max(1, Math.floor(+e.target.value) || 1))} style={{ width: 120 }} aria-label="바꿀 에메랄드 개수" />
          {[1, 10, 100].map((k) => (
            <Btn key={k} size="sm" variant="ghost" onClick={() => setWant(k)}>
              {k}개
            </Btn>
          ))}
          <Btn size="sm" variant="ghost" disabled={max < 1} onClick={() => setWant(max)}>
            최대 ({max.toLocaleString()})
          </Btn>
          <span className="small muted grow">= {(wantN * GEM_RATE).toLocaleString()} G</span>
          <Btn variant="purple" disabled={wantN > max} onClick={exchange} sfx={null}>
            <PixelIcon icon="emerald" tint="#d3f9d8" size={14} /> 환전하기
          </Btn>
        </div>
        <div className="tiny dim" style={{ marginTop: 4 }}>
          골드는 에메랄드로 바꿀 수 있지만, 에메랄드는 골드로 되돌릴 수 없어요. 아래 에메랄드 상품은 골드로는 살 수 없고 소환·드롭으로도 나오지 않아요.
        </div>
      </Win>

      <Win className="diamond-exchange" title="DIAMOND" sub="다이아몬드 교환">
        <div className="row wrap" style={{ gap: 14 }}>
          <div className="gem-rate dia">
            <GemAmount n={DIAMOND_RATE} size={16} />
            <span className="arrow">→</span>
            <DiamondAmount n={1} size={18} />
          </div>
          <div className="small muted grow">
            보유 <GemAmount n={s.player.gems} /> · <DiamondAmount n={diamonds} /> · 지금 최대 <b>{diaMax.toLocaleString()}</b>개 교환 가능
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
          <input className="input num" type="number" min={1} max={Math.max(1, diaMax)} value={diaWant} onChange={(e) => setDiaWant(Math.max(1, Math.floor(+e.target.value) || 1))} style={{ width: 120 }} aria-label="만들 다이아몬드 개수" />
          {[1, 10, 100].map((k) => (
            <Btn key={k} size="sm" variant="ghost" onClick={() => setDiaWant(k)}>
              {k}개
            </Btn>
          ))}
          <Btn size="sm" variant="ghost" disabled={diaMax < 1} onClick={() => setDiaWant(diaMax)}>
            최대 ({diaMax.toLocaleString()})
          </Btn>
          <span className="small muted grow">= 에메랄드 {(diaN * DIAMOND_RATE).toLocaleString()}개</span>
          <Btn variant="purple" disabled={diaN > diaMax} onClick={makeDiamonds} sfx={null}>
            <PixelIcon icon="diamond" tint={DIAMOND_TINT} size={14} /> 교환하기
          </Btn>
        </div>
        <div className="tiny dia-soon">
          에메랄드 {DIAMOND_RATE.toLocaleString()}개로 다이아몬드 1개를 만들어요. 다이아몬드는 에메랄드로 되돌릴 수 없어요. <b>다이아몬드 사용처는 다음 업데이트에서 추가돼요.</b>
        </div>
      </Win>
      </div>

      <div className="shop-body">
        <Win className="shop-list" title="EMERALD SHOP" sub="에메랄드 전용 상품">
          {GEM_SECTIONS.map((sec) => (
            <Fragment key={sec.id}>
              <div className="gem-sec">
                <b>{sec.title}</b> <span className="tiny muted">{sec.sub}</span>
              </div>
              {items
                .filter((it) => gemSection(it) === sec.id)
                .map((it) => (
                  <button
                    key={it.id}
                    className={`shop-row ${def.id === it.id ? 'on' : ''}`}
                    onClick={() => {
                      setSel(it.id);
                      setQty(1);
                    }}
                  >
                    <ItemIcon item={it} size={32} />
                    <span className="grow">
                      <RarityText rarity={it.rarity}>{it.name}</RarityText>
                      <span className="tiny dim"> {it.desc.split(/\.(?:\s|$)/)[0]}</span>
                    </span>
                    {it.unlock === 'petSlot' && slots >= PET_SLOT_MAX ? <span className="tiny green-t">모두 열림</span> : <GemAmount n={it.gemPrice!} className={s.player.gems >= it.gemPrice! ? '' : 'red-t'} />}
                  </button>
                ))}
            </Fragment>
          ))}
        </Win>
        <Win className="shop-detail" title="ITEM" sub="상세 정보">
          <div className="col">
            <div className="row">
              <ItemSlot item={def} size={72} />
              <div className="grow">
                <div className="big">
                  <RarityText rarity={def.rarity}>{def.name}</RarityText>
                </div>
                <div className="tiny muted">
                  {def.nameEn} · <RarityText rarity={def.rarity}>{RARITY_INFO[def.rarity].en}</RarityText>
                </div>
              </div>
            </div>
            <p className="small">{def.desc}</p>
            <div className="tiny blue-t">{gemUseHint(def)}</div>
            {isSlot ? (
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="small">
                  열린 칸 <b>{slots}</b>/{PET_SLOT_MAX} · 지금 최대 <b className="green-t">{slots + 1}마리</b> 동시 출전
                </span>
                {slotLeft > 1 && (
                  <>
                    <Btn size="sm" variant="ghost" onClick={() => setQty(1)}>
                      1칸
                    </Btn>
                    <Btn size="sm" variant="ghost" onClick={() => setQty(slotLeft)}>
                      남은 {slotLeft}칸 모두
                    </Btn>
                  </>
                )}
              </div>
            ) : (
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="small muted">수량</span>
              <input className="input num" type="number" min={1} max={GEM_BUY_MAX} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(GEM_BUY_MAX, Math.floor(+e.target.value) || 1)))} style={{ width: 90 }} aria-label="구매 수량" />
              {[1, 3, 10, 100].map((k) => (
                <Btn key={k} size="sm" variant="ghost" onClick={() => setQty(k)}>
                  {k}
                </Btn>
              ))}
              <Btn size="sm" variant="ghost" disabled={s.player.gems < def.gemPrice!} onClick={() => setQty(Math.max(1, Math.min(GEM_BUY_MAX, Math.floor(s.player.gems / def.gemPrice!))))}>
                최대
              </Btn>
            </div>
            )}
            <div className="row between">
              <span className="muted small">
                가격{isSlot ? <span className="tiny"> · {n}칸</span> : have ? <span className="tiny"> · 보유 {have.toLocaleString()}개</span> : null}
              </span>
              <GemAmount n={cost} size={16} className={s.player.gems >= cost ? '' : 'red-t'} />
            </div>
            <Btn variant="purple" size="lg" block disabled={soldOut || s.player.gems < cost} onClick={() => act((d, c) => buyWithGems(d, c, def.id, n))}>
              <PixelIcon icon="emerald" tint="#d3f9d8" size={16} /> {soldOut ? '모두 열었어요' : isSlot ? '에메랄드로 칸 열기' : '에메랄드로 구매'}
            </Btn>
            {!soldOut && s.player.gems < cost && <div className="tiny red-t">에메랄드가 {formatGems(cost - s.player.gems)}개 부족해요 — 위에서 골드를 에메랄드로 바꿀 수 있어요.</div>}
            {have > 0 && (
              <Btn variant="ghost" size="sm" onClick={() => go(gemSection(def) === 'pet' ? 'pets' : 'inventory')}>
                {gemSection(def) === 'pet' ? '펫 화면으로 →' : '가방으로 →'}
              </Btn>
            )}
          </div>
        </Win>
      </div>
    </div>
  );
}
