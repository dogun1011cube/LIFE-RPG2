import { useMemo } from 'react';
import { getItem, RARITY_INFO } from '../../data/items';
import { PETS } from '../../data/pets';
import type { BulkOpenResult } from '../../game/inventory';
import type { Rarity } from '../../game/types';
import { RARITIES } from '../../game/types';
import { Btn, ItemIcon, ItemSlot, Modal, PixelIcon, RarityText } from '../components';
import { PetIcon } from './GachaBanners';

/** Most item slots shown in a bulk-open result (the rest are counted). */
const SHOW = 60;

/** Result of opening one or many chests / gem eggs. */
export function OpenResultModal({ r, onClose }: { r: BulkOpenResult; onClose: () => void }) {
  const def = getItem(r.itemId);
  const { sorted, counts } = useMemo(() => {
    const rank = (x: Rarity) => RARITIES.indexOf(x);
    const sorted = r.items.slice().sort((a, b) => rank(getItem(b).rarity) - rank(getItem(a).rarity));
    const counts = new Map<Rarity, number>();
    for (const id of r.items) counts.set(getItem(id).rarity, (counts.get(getItem(id).rarity) || 0) + 1);
    for (const p of r.pets) counts.set(p.rarity, (counts.get(p.rarity) || 0) + 1);
    return { sorted, counts };
  }, [r]);
  const pets = useMemo(() => r.pets.slice().sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity)), [r]);
  const single = r.opened === 1;

  return (
    <Modal title={single ? (r.pets.length ? 'EGG HATCHED!' : 'TREASURE OPENED!') : `${def.name} ×${r.opened.toLocaleString()}`} color="gold" onClose={onClose}>
      <div className="open-result batch-result">
        <div className="treasure-open">
          <PixelIcon icon={def.icon} tint={def.tint || '#ffd43b'} size={single ? 64 : 44} />
        </div>
        {r.gold > 0 && (
          <div>
            <PixelIcon icon="coin" tint="#ffcf4a" size={18} /> <b className="gold-t">+{r.gold.toLocaleString()} G</b>
          </div>
        )}
        {!single && (
          <div className="row wrap small" style={{ gap: 8, justifyContent: 'center' }}>
            {RARITIES.filter((x) => counts.get(x))
              .reverse()
              .map((x) => (
                <RarityText key={x} rarity={x}>
                  {RARITY_INFO[x].ko} ×{counts.get(x)!.toLocaleString()}
                </RarityText>
              ))}
          </div>
        )}
        {single && r.items.length > 0 ? (
          <div className="col">
            {r.items.map((id, i) => (
              <div key={i} className="row">
                <ItemIcon item={id} size={28} /> <RarityText rarity={getItem(id).rarity}>{getItem(id).name}</RarityText>
              </div>
            ))}
          </div>
        ) : (
          r.items.length > 0 && (
            <>
              <div className="batch-grid">
                {sorted.slice(0, SHOW).map((id, i) => (
                  <ItemSlot key={i} item={id} size={44} />
                ))}
              </div>
              {sorted.length > SHOW && <div className="tiny muted">외 {(sorted.length - SHOW).toLocaleString()}개 — 가방에서 확인하세요</div>}
            </>
          )
        )}
        {pets.length > 0 && (
          <div className="pet-line">
            {pets.slice(0, SHOW).map((p) => (
              <span key={p.uid} className="pet-chip" title={PETS[p.kind].title}>
                <PetIcon kind={p.kind} size={24} />
                <RarityText rarity={p.rarity}>
                  {RARITY_INFO[p.rarity].ko} {PETS[p.kind].name}
                </RarityText>
              </span>
            ))}
            {pets.length > SHOW && <div className="tiny muted">외 {(pets.length - SHOW).toLocaleString()}마리 — 펫 화면에서 확인하세요</div>}
          </div>
        )}
      </div>
      <div className="modal-actions">
        <Btn variant="gold" onClick={onClose}>
          확인
        </Btn>
      </div>
    </Modal>
  );
}
