import { useMemo, useState } from 'react';
import { getItem, RARITY_INFO, SLOT_LABEL } from '../../data/items';
import { RUNE_MERGE_COUNT, RUNE_ROMAN, RUNE_SOCKETS, RUNE_TIERS, runeId, runeStats } from '../../data/gems';
import { pickGear, pickPool } from '../../game/gems';
import { mergeRunes, ownedRunes, runeMergePreview, runeSockets, socketRune, unsocketRune } from '../../game/runes';
import type { GameState, InventoryEntry, Rarity } from '../../game/types';
import { act } from '../../store/store';
import { Btn, ItemIcon, ItemSlot, Modal, RarityText } from '../components';
import { familyLabel, GEAR_TABS, GearFamilyLine, statText } from '../GearInfo';
import type { GearTab } from '../GearInfo';
import { confirmDialog, go } from '../uiStore';
import { equippedFor, StatCompare } from './Shop';

/** Lowest grade with rune sockets. */
const SOCKET_FROM = (Object.keys(RUNE_SOCKETS) as Rarity[])[0];

/** Rune sockets of a piece of equipment: take runes out, put runes from the bag in. */
export function RuneSockets({ s, entry }: { s: GameState; entry: InventoryEntry }) {
  const def = getItem(entry.itemId);
  const sockets = runeSockets(def);
  const [picking, setPicking] = useState(false);
  const runes = entry.runes ?? [];
  const bag = useMemo(() => ownedRunes(s), [s.inventory]); // eslint-disable-line react-hooks/exhaustive-deps
  if (def.category !== 'equipment') return null;
  return (
    <div className="forge rune-box">
      <div className="win-title" style={{ marginBottom: 4 }}>
        RUNES <span className="sub">룬 각인 {sockets ? `· ${runes.length}/${sockets}칸` : ''}</span>
      </div>
      {!sockets ? (
        <div className="tiny muted">
          {RARITY_INFO[SOCKET_FROM].ko} 등급 이상 장비에만 룬 칸이 있어요. (등급이 높을수록 칸이 많아요 — 최대 3칸)
        </div>
      ) : (
        <>
          <div className="rune-sockets">
            {Array.from({ length: sockets }, (_, i) => {
              const id = runes[i];
              if (!id)
                return (
                  <button key={i} className={`rune-socket empty ${picking ? 'on' : ''}`} onClick={() => setPicking(!picking)} title="룬 끼우기">
                    <span className="rune-plus">+</span>
                    <span className="tiny">빈 칸</span>
                  </button>
                );
              const r = getItem(id);
              return (
                <div key={i} className="rune-socket" title={r.desc}>
                  <ItemIcon item={r} size={26} />
                  <span className="grow col" style={{ gap: 0 }}>
                    <RarityText rarity={r.rarity}>{r.name}</RarityText>
                    <span className="tiny blue-t">{statText(runeStats(r))}</span>
                  </span>
                  <Btn size="sm" variant="ghost" onClick={() => act((d, c) => unsocketRune(d, c, entry.uid, i))}>
                    빼기
                  </Btn>
                </div>
              );
            })}
          </div>
          {picking && runes.length < sockets && (
            <div className="rune-pick">
              {bag.length === 0 ? (
                <div className="tiny muted">
                  가방에 룬이 없어요.{' '}
                  <button className="link-btn" onClick={() => go('shop')}>
                    상점 → GEMS
                  </button>
                  에서 보석으로 살 수 있어요.
                </div>
              ) : (
                bag.map((e) => {
                  const r = getItem(e.itemId);
                  return (
                    <button
                      key={e.uid}
                      className="rune-chip"
                      onClick={() => {
                        const res = act((d, c) => socketRune(d, c, entry.uid, e.itemId));
                        if (res.ok && runes.length + 1 >= sockets) setPicking(false);
                      }}
                      title={r.desc}
                    >
                      <ItemIcon item={r} size={20} />
                      <RarityText rarity={r.rarity}>{r.name}</RarityText>
                      <span className="tiny blue-t">{statText(runeStats(r))}</span>
                      <span className="tiny muted">×{e.qty}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}
          <div className="tiny dim">룬을 끼우면 장비가 자동으로 잠겨요. 빼는 건 무료이고, 장비를 팔면 끼운 룬은 가방으로 돌아와요.</div>
        </>
      )}
    </div>
  );
}

/** Rune item detail: merge 3 → 1 of the next tier. */
export function RuneMergePanel({ s, entry }: { s: GameState; entry: InventoryEntry }) {
  const def = getItem(entry.itemId);
  const r = def.rune;
  if (!r) return null;
  const all = runeMergePreview(s, def.id);
  const next = r.tier < RUNE_TIERS ? getItem(runeId(r.kind, r.tier + 1)) : null;
  return (
    <div className="forge rune-box">
      <div className="win-title" style={{ marginBottom: 4 }}>
        RUNE MERGE <span className="sub">룬 합성</span>
      </div>
      {next ? (
        <>
          <div className="small">
            {def.name} ×{RUNE_MERGE_COUNT} → <RarityText rarity={next.rarity}>{next.name}</RarityText> <span className="tiny blue-t">({statText(runeStats(next))})</span>
            <span className="tiny muted"> · 보유 {entry.qty}</span>
          </div>
          <div className="row wrap">
            <Btn variant="purple" size="sm" disabled={entry.qty < RUNE_MERGE_COUNT} onClick={() => act((d, c) => mergeRunes(d, c, def.id))}>
              합성 1회
            </Btn>
            <Btn variant="green" size="sm" disabled={all < 2} onClick={() => act((d, c) => mergeRunes(d, c, def.id, true))}>
              모두 합성 ({all}회 · {RUNE_ROMAN[RUNE_TIERS - 1]}단계까지 연쇄)
            </Btn>
          </div>
        </>
      ) : (
        <div className="gold-t small">최고 단계({RUNE_ROMAN[RUNE_TIERS - 1]}) 룬이에요.</div>
      )}
      <div className="tiny dim">룬은 전설 이상 장비를 고른 뒤 [룬 각인]에서 끼울 수 있어요.</div>
    </div>
  );
}

/** Gear selection ticket: pick the piece to receive. */
export function PickGearModal({ s, ticket, onClose, onPicked }: { s: GameState; ticket: InventoryEntry; onClose: () => void; onPicked: (uid: string) => void }) {
  const tdef = getItem(ticket.itemId);
  const rarity = tdef.use?.type === 'pickGear' ? tdef.use.rarity : tdef.rarity;
  const pool = pickPool(rarity);
  const [tab, setTab] = useState<GearTab>('weapon');
  const list = pool.filter((i) => i.slot === tab);
  const [sel, setSel] = useState<string | null>(null);
  const def = list.find((i) => i.id === sel) ?? list[0];

  const take = async () => {
    if (!def) return;
    const ok = await confirmDialog({ title: '장비 선택', text: `${tdef.name} 1장으로 ${def.name}을(를) 받을까요?`, ok: '받기' });
    if (!ok) return;
    const r = act((d, c) => pickGear(d, c, ticket.uid, def.id));
    if (r.ok) onPicked(r.value);
  };

  return (
    <Modal title="GEAR SELECTOR" sub={`${tdef.name} — ${RARITY_INFO[rarity].ko} 장비 ${pool.length}종 중 하나`} color="gold" wide onClose={onClose}>
      <div className="tabs">
        {GEAR_TABS.map((t) => (
          <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {SLOT_LABEL[t]} <span className="tiny">{pool.filter((i) => i.slot === t).length}</span>
          </button>
        ))}
      </div>
      <div className="pick-body">
        <div className="pick-grid">
          {list.map((it) => (
            <div key={it.id} className="pick-cell" onClick={() => setSel(it.id)}>
              <ItemSlot item={it} size={48} selected={def?.id === it.id} onClick={() => setSel(it.id)} />
              <span className="tiny">{familyLabel(it)}</span>
            </div>
          ))}
        </div>
        {def && (
          <div className="pick-detail col">
            <div className="row">
              <ItemSlot item={def} size={56} />
              <div className="grow">
                <RarityText rarity={def.rarity}>{def.name}</RarityText>
                <div className="tiny muted">
                  {RARITY_INFO[def.rarity].en} · {familyLabel(def)}
                </div>
              </div>
            </div>
            <p className="small">{def.desc}</p>
            <GearFamilyLine def={def} s={s} />
            {def.stats && <StatCompare stats={def.stats} compare={equippedFor(s, def)} />}
            <div className="tiny muted">룬 칸 {runeSockets(def)}칸 · 오른쪽 숫자는 지금 낀 장비와 비교한 값이에요.</div>
            <Btn variant="gold" size="lg" block onClick={take}>
              이 장비 받기
            </Btn>
          </div>
        )}
      </div>
      <div className="modal-actions">
        <Btn variant="ghost" onClick={onClose}>
          닫기 (선택권은 그대로)
        </Btn>
      </div>
    </Modal>
  );
}
