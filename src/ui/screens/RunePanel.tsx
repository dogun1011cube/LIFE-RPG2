import { useMemo, useState } from 'react';
import { getItem, RARITY_INFO, SLOT_LABEL } from '../../data/items';
import { RUNE_EXTRA_MAX, RUNE_MERGE_COUNT, RUNE_ROMAN, RUNE_SOCKET_STONE, RUNE_SOCKETS, RUNE_TIERS, runeId, runeStats, STAR_MAX, STAR_STAT, STAR_STONE, starCost } from '../../data/gems';
import { pickGear, pickPool } from '../../game/gems';
import { addRuneSocket, extraRuneSockets, mergeRunes, ownedRunes, runeMergePreview, runeSockets, socketBlocker, socketRune, starOf, transcendBlocker, transcendItem, unsocketRune } from '../../game/runes';
import { MAX_PLUS } from '../../game/inventory';
import { scaledStats } from '../../game/progression';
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
  const sockets = runeSockets(def, entry);
  const extra = extraRuneSockets(entry);
  const [picking, setPicking] = useState(false);
  const runes = entry.runes ?? [];
  const bag = useMemo(() => ownedRunes(s), [s.inventory]); // eslint-disable-line react-hooks/exhaustive-deps
  const stones = useMemo(() => s.inventory.find((e) => e.itemId === RUNE_SOCKET_STONE)?.qty ?? 0, [s.inventory]);
  if (def.category !== 'equipment') return null;
  const blocker = socketBlocker(s, entry);
  const drill = async () => {
    const ok = await confirmDialog({ title: '룬 칸 확장', text: `룬 칸 확장석 1개로 ${def.name}에 룬 칸을 1칸 더 뚫을까요?\n(장비는 자동으로 잠겨요. 장비를 팔면 뚫은 칸은 사라져요)`, ok: '뚫기' });
    if (ok) act((d, c) => addRuneSocket(d, c, entry.uid));
  };
  return (
    <div className="forge rune-box">
      <div className="win-title" style={{ marginBottom: 4 }}>
        RUNES <span className="sub">룬 각인 {sockets ? `· ${runes.length}/${sockets}칸` : ''}{extra ? ` (확장 +${extra})` : ''}</span>
      </div>
      <div className="row wrap rune-drill">
        <span className="tiny grow">
          룬 칸 확장 <b>+{extra}/{RUNE_EXTRA_MAX}</b> · 확장석 보유 <b>{stones}</b>개
        </span>
        <Btn size="sm" variant="purple" disabled={!!blocker} onClick={drill} title={blocker ?? ''}>
          <ItemIcon item={getItem(RUNE_SOCKET_STONE)} size={14} /> 칸 뚫기
        </Btn>
        {!stones && extra < RUNE_EXTRA_MAX && (
          <button className="link-btn tiny" onClick={() => go('shop')}>
            상점 → EMERALD
          </button>
        )}
      </div>
      {!sockets ? (
        <div className="tiny muted">
          {RARITY_INFO[SOCKET_FROM].ko} 등급 이상 장비에는 기본 룬 칸이 있어요. (등급이 높을수록 많아요 — 최대 3칸) 이 장비는 룬 칸 확장석으로 칸을 뚫으면 룬을 끼울 수 있어요.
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
                    상점 → EMERALD
                  </button>
                  에서 에메랄드로 살 수 있어요.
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
          <div className="tiny dim">룬을 끼우면 장비가 자동으로 잠겨요. 빼는 건 무료이고, 장비를 팔면 끼운 룬은 가방으로 돌아와요. (확장석으로 칸을 최대 +{RUNE_EXTRA_MAX}칸 더 뚫을 수 있어요)</div>
        </>
      )}
    </div>
  );
}

/** Transcendence (초월 강화): +10 gear → ★1 … ★STAR_MAX with transcend stones. */
export function TranscendPanel({ s, entry }: { s: GameState; entry: InventoryEntry }) {
  const def = getItem(entry.itemId);
  const stones = useMemo(() => s.inventory.find((e) => e.itemId === STAR_STONE)?.qty ?? 0, [s.inventory]);
  if (def.category !== 'equipment') return null;
  const star = starOf(entry);
  const blocker = transcendBlocker(s, entry, MAX_PLUS);
  const need = star < STAR_MAX ? starCost(star + 1) : 0;
  const stars = Array.from({ length: STAR_MAX }, (_, i) => (i < star ? '★' : '☆')).join('');
  const go1 = async () => {
    const ok = await confirmDialog({ title: '초월 강화', text: `초월석 ${need}개로 ${def.name}을(를) ★${star + 1}(으)로 초월할까요?\n실패는 없어요. (장비는 자동으로 잠겨요)`, ok: '초월' });
    if (ok) act((d, c) => transcendItem(d, c, entry.uid, MAX_PLUS));
  };
  return (
    <div className="forge trans-box">
      <div className="win-title" style={{ marginBottom: 4 }}>
        TRANSCEND <span className="sub">초월 강화</span>
      </div>
      <div className="trans-stars" aria-label={`초월 ${star}단계`}>
        {stars} <span className="tiny muted">★{star}/{STAR_MAX}</span>
      </div>
      {entry.plus < MAX_PLUS ? (
        <div className="tiny muted">+{MAX_PLUS}까지 강화하면 초월석으로 초월 강화를 할 수 있어요. ★ 1개마다 기본 능력치 +{STAR_STAT * 100}%.</div>
      ) : star >= STAR_MAX ? (
        <div className="gold-t small">최고 초월 단계 (★{STAR_MAX}) — 기본 능력치 +{STAR_STAT * 100 * STAR_MAX}%</div>
      ) : (
        <>
          <div className="small">
            ★{star} → <b className="star-t">★{star + 1}</b> · 초월석 <b>{need}</b>개 (보유 {stones}) · 성공 100%
          </div>
          {def.stats && (
            <div className="tiny blue-t">
              {statText(scaledStats(def.stats, entry.plus, star))} → <b>{statText(scaledStats(def.stats, entry.plus, star + 1))}</b>
            </div>
          )}
          <div className="row wrap">
            <Btn variant="gold" size="sm" disabled={!!blocker} onClick={go1} title={blocker ?? ''}>
              <ItemIcon item={getItem(STAR_STONE)} size={14} /> 초월하기
            </Btn>
            {stones < need && (
              <button className="link-btn tiny" onClick={() => go('shop')}>
                상점 → EMERALD에서 초월석 사기
              </button>
            )}
          </div>
        </>
      )}
      <div className="tiny dim">★n으로 올릴 때 초월석 n개 (★{STAR_MAX}까지 총 {Array.from({ length: STAR_MAX }, (_, i) => starCost(i + 1)).reduce((a, b) => a + b, 0)}개). 초월한 장비는 합성 재료로 쓸 수 없어요.</div>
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
      <div className="tiny dim">룬은 장비를 고른 뒤 [룬 각인]에서 끼울 수 있어요. (전설 이상 장비는 기본 칸이 있고, 확장석으로 칸을 더 뚫을 수 있어요)</div>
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
