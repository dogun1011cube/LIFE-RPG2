import { useState } from 'react';
import { RARITY_INFO } from '../../data/items';
import { GEM_BUY_MAX, GEM_RATE } from '../../data/gems';
import { buyWithGems, exchangeGems, gemItemOwned, gemShopItems, maxGemExchange } from '../../game/gems';
import { act, useGame } from '../../store/store';
import { Btn, ItemIcon, ItemSlot, PixelIcon, RarityText, Win } from '../components';
import { confirmDialog } from '../uiStore';

export const GEM_TINT = '#4dd8ff';

/** "💎 1,234" with the pixel gem icon. */
export function GemAmount({ n, size = 14, className = '' }: { n: number; size?: number; className?: string }) {
  return (
    <span className={`gem-t num ${className}`}>
      <PixelIcon icon="gem" tint={GEM_TINT} size={size} /> {n.toLocaleString()}
    </span>
  );
}

/** 보석 탭: 골드 → 보석 환전 + 보석으로만 살 수 있는 상품. */
export function GemShop() {
  const s = useGame();
  const max = maxGemExchange(s);
  const [want, setWant] = useState(1);
  const items = gemShopItems();
  const [sel, setSel] = useState<string>(items[0].id);
  const [qty, setQty] = useState(1);
  const def = items.find((i) => i.id === sel) ?? items[0];
  const owned = gemItemOwned(s, def);
  const stackable = def.category !== 'cosmetic';
  const n = stackable ? Math.max(1, Math.min(GEM_BUY_MAX, qty)) : 1;
  const cost = def.gemPrice! * n;
  const wantN = Math.max(1, Math.floor(want) || 1);

  const exchange = async () => {
    const ok = await confirmDialog({
      title: '보석 환전',
      text: `${(wantN * GEM_RATE).toLocaleString()} G를 보석 ${wantN.toLocaleString()}개로 바꿉니다.\n보석은 다시 골드로 바꿀 수 없어요. 진행할까요?`,
      ok: '환전',
    });
    if (ok) act((d, c) => exchangeGems(d, c, wantN));
  };

  return (
    <div className="gem-shop">
      <Win className="gem-exchange" title="GEM EXCHANGE" sub="보석 환전" color="purple">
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
          <input className="input num" type="number" min={1} max={Math.max(1, max)} value={want} onChange={(e) => setWant(Math.max(1, Math.floor(+e.target.value) || 1))} style={{ width: 120 }} aria-label="바꿀 보석 개수" />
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
            <PixelIcon icon="gem" tint="#e5dbff" size={14} /> 환전하기
          </Btn>
        </div>
        <div className="tiny dim" style={{ marginTop: 4 }}>
          골드는 보석으로 바꿀 수 있지만, 보석은 골드로 되돌릴 수 없어요. 아래 상품은 골드로는 살 수 없고 소환·드롭으로도 나오지 않아요.
        </div>
      </Win>

      <div className="shop-body">
        <Win className="shop-list" title="GEM SHOP" sub="보석 전용 상품">
          {items.map((it) => {
            const have = gemItemOwned(s, it);
            return (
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
                  <span className="tiny dim"> {it.category === 'cosmetic' ? `외형 · ${RARITY_INFO[it.rarity].ko}` : RARITY_INFO[it.rarity].ko}</span>
                </span>
                {have ? <span className="tiny muted">보유 중</span> : <GemAmount n={it.gemPrice!} className={s.player.gems >= it.gemPrice! ? '' : 'red-t'} />}
              </button>
            );
          })}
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
            {stackable && !owned && (
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="small muted">수량</span>
                <input className="input num" type="number" min={1} max={GEM_BUY_MAX} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(GEM_BUY_MAX, Math.floor(+e.target.value) || 1)))} style={{ width: 90 }} aria-label="구매 수량" />
                {[1, 10, 100].map((k) => (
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
              <span className="muted small">가격</span>
              <GemAmount n={cost} size={16} className={s.player.gems >= cost ? '' : 'red-t'} />
            </div>
            {owned ? (
              <div className="warn-line">이미 가지고 있는 외형이에요. 가방 → 외형 탭에서 착용하세요.</div>
            ) : (
              <>
                <Btn variant="purple" size="lg" block disabled={s.player.gems < cost} onClick={() => act((d, c) => buyWithGems(d, c, def.id, n))}>
                  <PixelIcon icon="gem" tint="#e5dbff" size={16} /> 보석으로 구매
                </Btn>
                {s.player.gems < cost && <div className="tiny red-t">보석이 {(cost - s.player.gems).toLocaleString()}개 부족해요 — 위에서 골드를 보석으로 바꿀 수 있어요.</div>}
              </>
            )}
            {stackable && <div className="tiny dim">산 상자·알은 가방(특수)에 들어가요. 가방에서 여러 개를 한 번에 열 수 있어요.</div>}
          </div>
        </Win>
      </div>
    </div>
  );
}
