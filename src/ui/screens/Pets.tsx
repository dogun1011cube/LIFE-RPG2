import { memo, useCallback, useMemo, useState } from 'react';
import { ATK_INFO } from '../../data/characters';
import type { PetKind, PetRarity } from '../../data/pets';
import { PET_FUSIONS, PET_MERGE_COUNT, PET_ORDER, PET_RARITIES, PET_RARITY_INFO, petAction, petAwakenSkill, petPassive, PETS, nextPetRarity } from '../../data/pets';
import { AWAKEN_INTERVAL, AWAKEN_MAX, AWAKEN_POWER, AWAKEN_STONE, awakenCost, awakenLevel, PET_SLOT_GEMS, PET_SLOT_MAX } from '../../data/gems';
import { countItem } from '../../game/core';
import { activePet, addSubPet, awakenBlocker, awakenPet, deployedPets, deployedUids, fusePets, fusionMaterials, mergeAllPets, mergeAllTrios, mergePets, mergePickFor, petMaterials, petSlots, removeDeployedPet, setActivePet, togglePetLock } from '../../game/pets';
import { isAscended, type PetEntry, type StatBlock } from '../../game/types';
import { act, useGame } from '../../store/store';
import { AscFx, Btn, calmClass, Pager, PixelIcon, usePaged, Win } from '../components';
import { statText } from '../GearInfo';
import { confirmDialog, go } from '../uiStore';
import { PetIcon, PetRarityText } from './GachaBanners';

/** "매 턴: 공격력의 52% 화염 피해 · HP 5.5% 회복" */
export function petActionText(kind: PetKind, rarity: PetRarity) {
  const a = petAction(kind, rarity);
  const parts: string[] = [];
  if (a.attack) parts.push(`공격력의 ${Math.round(a.attack * 100)}%${a.hits && a.hits > 1 ? ` ×${a.hits}` : ''} ${ATK_INFO[a.type ?? 'magic'].ko} 피해`);
  if (a.drainPct) parts.push(`준 피해의 ${a.drainPct}% 흡수`);
  if (a.healPct) parts.push(`HP ${a.healPct}% 회복`);
  if (a.mpPct) parts.push(`MP ${a.mpPct}% 회복`);
  return '매 턴: ' + parts.join(' · ');
}

/** "3턴마다 「홍련 폭풍」: 공격력의 115% 화염 피해 · 준 피해의 30% 화상(3턴)" (at awakening level `lv`) */
export function petAwakenText(kind: PetKind, rarity: PetRarity, lv = 1) {
  const level = Math.max(1, Math.min(AWAKEN_MAX, lv));
  const a = petAwakenSkill(kind, rarity, level);
  const parts: string[] = [];
  if (a.attack) parts.push(`공격력의 ${Math.round(a.attack * 100)}%${a.hits && a.hits > 1 ? ` ×${a.hits}` : ''} ${ATK_INFO[a.type ?? 'magic'].ko} 피해${a.pierce ? ` (방어 ${Math.round(a.pierce * 100)}% 무시)` : ''}`);
  if (a.burnPct) parts.push(`준 피해의 ${a.burnPct}% 화상(3턴)`);
  if (a.defDown) parts.push(`적 방어력 −${a.defDown}%(2턴)`);
  if (a.drainPct) parts.push(`준 피해의 ${a.drainPct}% 흡수`);
  if (a.healPct) parts.push(`HP ${a.healPct}% 회복`);
  if (a.mpPct) parts.push(`MP ${a.mpPct}% 회복`);
  if (a.cleanse) parts.push('독·저주 해제');
  return `${AWAKEN_INTERVAL[level - 1]}턴마다 「${a.name}」: ${parts.join(' · ')}`;
}

/** Glowing awakened badge on pet cards / portraits ("각성", "각성 3"). */
function AwkBadge({ lv }: { lv: number }) {
  return (
    <span className="awk-badge" title={`각성 ${lv}단계`}>
      각성{lv > 1 ? ` ${lv}` : ''}
    </span>
  );
}

function sumStats(list: StatBlock[]): StatBlock {
  const out: StatBlock = {};
  for (const b of list) for (const [k, v] of Object.entries(b) as [keyof StatBlock, number][]) out[k] = Math.round(((out[k] || 0) + v) * 10) / 10;
  return out;
}

/** Pet cards per page. */
const PET_PAGE = 120;

const PetCard = memo(function PetCard({ p, active, selected, onSelect, onLock }: { p: PetEntry; active: boolean; selected: boolean; onSelect: (uid: string) => void; onLock: (uid: string) => void }) {
  const onClick = () => onSelect(p.uid);
  const awk = awakenLevel(p);
  return (
    <div
      className={`pet-card pr-${p.rarity} ${isAscended(p.rarity) ? `asc asc-${p.rarity}` : ''} ${awk ? 'awakened' : ''} ${selected ? 'sel' : ''}`}
      style={{ ['--pc' as string]: PET_RARITY_INFO[p.rarity].color } as React.CSSProperties}
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onLock(p.uid);
      }}
      role="button"
      tabIndex={0}
      title={`${PET_RARITY_INFO[p.rarity].ko} ${PETS[p.kind].name} (${PETS[p.kind].title})${awk ? ` · 각성 ${awk}단계` : ''}${active ? ' · 출전 중' : ''}${p.locked ? ' (잠김)' : ''} — 우클릭: 잠금`}
    >
      <PetIcon kind={p.kind} size={36} />
      {isAscended(p.rarity) && <AscFx icon={'pet_' + p.kind} tint={PETS[p.kind].color} rarity={p.rarity} size={36} blend="color" />}
      <span className="pet-card-r">{PET_RARITY_INFO[p.rarity].short}</span>
      {active && <span className="eq">E</span>}
      {p.locked && <PixelIcon icon="lock" tint="#ffd43b" size={12} className="lock-badge" />}
      {awk > 0 && <AwkBadge lv={awk} />}
    </div>
  );
});

export function Pets() {
  const s = useGame();
  const [filter, setFilter] = useState<PetKind | 'all'>('all');
  const [sel, setSel] = useState<string | null>(null);
  const partner = activePet(s);
  const party = deployedPets(s);
  const deployed = useMemo(() => new Set(deployedUids(s)), [s.player.activePet, s.player.subPets]); // eslint-disable-line react-hooks/exhaustive-deps
  const slots = petSlots(s);
  const sorted = useMemo(
    () =>
      s.pets
        .filter((p) => filter === 'all' || p.kind === filter)
        .sort((a, b) => PET_RARITIES.indexOf(b.rarity) - PET_RARITIES.indexOf(a.rarity) || PET_ORDER.indexOf(a.kind) - PET_ORDER.indexOf(b.kind)),
    [s.pets, filter],
  );
  const kindCounts = useMemo(() => {
    const m = new Map<PetKind, number>();
    for (const p of s.pets) m.set(p.kind, (m.get(p.kind) || 0) + 1);
    return m;
  }, [s.pets]);
  const paged = usePaged(sorted, PET_PAGE, filter);
  const onSelect = useCallback((u: string) => setSel(u), []);
  const onLock = useCallback((u: string) => act((d, c) => togglePetLock(d, c, u)), []);
  const selPet = s.pets.find((p) => p.uid === sel) ?? partner ?? null;
  const mats = useMemo(() => petMaterials(s), [s.pets, s.player.activePet, s.player.subPets]); // eslint-disable-line react-hooks/exhaustive-deps
  const sameMats = useMemo(() => (selPet ? mergePickFor(s, selPet) : []), [s.pets, s.player.activePet, s.player.subPets, selPet]); // eslint-disable-line react-hooks/exhaustive-deps
  const selAwk = selPet ? awakenLevel(selPet) : 0;
  const selDeployed = !!selPet && deployed.has(selPet.uid);
  const subsFull = (s.player.subPets?.length ?? 0) >= slots;
  const stones = countItem(s, AWAKEN_STONE);
  const selNext = selPet ? nextPetRarity(selPet.rarity, selPet.kind) : null;
  const canMergeSel = !!selPet && !!selNext && sameMats.length >= PET_MERGE_COUNT;
  const [upTo, setUpTo] = useState<PetRarity>('mythic');
  const trios = useMemo(() => mergeAllTrios(s, upTo), [s.pets, s.player.activePet, s.player.subPets, upTo]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="pets">
      <div className="pets-left">
        <Win title="MY PETS" sub={`펫 보관함 · ${s.pets.length}마리`} right={<Btn size="sm" variant="purple" onClick={() => go('gacha')}>펫 소환 →</Btn>}>
          <div className="kind-filter">
            <button className={`kind-chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
              전체
            </button>
            {PET_ORDER.map((k) => (
              <button key={k} className={`kind-chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
                <PetIcon kind={k} size={14} /> {PETS[k].name} <span className="tiny">{kindCounts.get(k) || 0}</span>
              </button>
            ))}
          </div>
          {s.pets.length === 0 ? (
            <div className="empty-state">
              아직 펫이 없어요. 소환의 제단 → <b>펫 소환</b>에서 정령을 만나 보세요!
            </div>
          ) : (
            <>
              <Pager {...paged} unit="마리" />
              <div className={'pet-grid' + calmClass(paged.items.map((p) => p.rarity))}>
                {paged.items.map((p) => (
                  <PetCard key={p.uid} p={p} active={deployed.has(p.uid)} selected={selPet?.uid === p.uid} onSelect={onSelect} onLock={onLock} />
                ))}
              </div>
              <Pager {...paged} unit="마리" />
            </>
          )}
          <div className="tiny dim" style={{ marginTop: 6 }}>
            우클릭 = 잠금 (잠긴 펫과 출전 중인 펫은 합성 재료로 쓰이지 않아요) · E = 출전 중
          </div>
        </Win>

        <Win title="SECRET FUSION" sub="시크릿 융합" color="purple">
          {PET_FUSIONS.map((f) => {
            const ready = fusionMaterials(s, f.result);
            return (
              <div key={f.result} className="fusion-row">
                <div className="fusion-needs">
                  {f.needs.map((k, i) => {
                    const have = mats.some((p) => p.kind === k && p.rarity === 'mythic');
                    return (
                      <span key={k} className={`fusion-slot ${have ? 'ok' : ''}`} title={`신화 ${PETS[k].name}`}>
                        <PetIcon kind={k} size={28} />
                        <span className="tiny">{have ? '✔' : '신화'}</span>
                        {i < f.needs.length - 1 && <span className="plus-sign">+</span>}
                      </span>
                    );
                  })}
                </div>
                <span className="arrow">→</span>
                <span className="fusion-result">
                  <PetIcon kind={f.result} size={40} />
                  <PetRarityText rarity="secret">{PETS[f.result].name}</PetRarityText>
                </span>
                <Btn variant="purple" size="sm" disabled={!ready} onClick={() => act((d, c) => setSel(fusePets(d, c, f.result).uid))}>
                  융합
                </Btn>
              </div>
            );
          })}
          <div className="tiny muted">신화 등급 정령 3마리(서로 다른 정령)를 하나로 융합합니다. 천사·악마는 시크릿 등급이에요.</div>
        </Win>
      </div>

      <div className="pets-right">
        <Win title="PARTY" sub={`출전 펫 · ${party.length}/${slots + 1}마리`} color="gold">
          {partner ? (
            <div className="row">
              <div className={`pet-portrait pr-${partner.rarity} ${isAscended(partner.rarity) ? `asc asc-${partner.rarity}` : ''} ${awakenLevel(partner) ? 'awakened' : ''}`} style={{ ['--pc' as string]: PET_RARITY_INFO[partner.rarity].color } as React.CSSProperties}>
                <PetIcon kind={partner.kind} size={64} />
                {isAscended(partner.rarity) && <AscFx icon={'pet_' + partner.kind} tint={PETS[partner.kind].color} rarity={partner.rarity} size={64} blend="color" />}
                {awakenLevel(partner) > 0 && <AwkBadge lv={awakenLevel(partner)} />}
              </div>
              <div className="grow col" style={{ gap: 2 }}>
                <div className="big">
                  <PetRarityText rarity={partner.rarity}>{PETS[partner.kind].name}</PetRarityText> <span className="tiny muted">{PETS[partner.kind].title} · 대표</span>
                </div>
                <div className="small">
                  <PetRarityText rarity={partner.rarity} /> 등급
                </div>
                <div className="small blue-t">{statText(petPassive(partner.kind, partner.rarity))}</div>
                <div className="small green-t">{petActionText(partner.kind, partner.rarity)}</div>
                {awakenLevel(partner) > 0 && <div className="small awk-t">{petAwakenText(partner.kind, partner.rarity, awakenLevel(partner))}</div>}
              </div>
            </div>
          ) : (
            <div className="empty-state">출전한 펫이 없어요. 아래에서 펫을 골라 출전시키세요.</div>
          )}
          <div className="party-slots">
            {Array.from({ length: PET_SLOT_MAX }, (_, i) => {
              const p = party[i + 1];
              if (i >= slots)
                return (
                  <button key={i} className="party-slot locked" onClick={() => go('shop')} title="상점 → GEMS에서 출전 칸 열기">
                    <PixelIcon icon="lock" tint="#8d94c4" size={14} />
                    <span className="tiny">
                      출전 칸 {i + 2} · <span className="gem-t">💎{PET_SLOT_GEMS}</span>
                    </span>
                  </button>
                );
              if (!p)
                return (
                  <div key={i} className="party-slot empty">
                    <span className="tiny muted">빈 칸 {i + 2} — 펫을 골라 [함께 출전]</span>
                  </div>
                );
              const lv = awakenLevel(p);
              return (
                <button key={i} className={`party-slot ${selPet?.uid === p.uid ? 'sel' : ''}`} onClick={() => setSel(p.uid)} title={petActionText(p.kind, p.rarity)}>
                  <PetIcon kind={p.kind} size={28} />
                  <span className="col" style={{ gap: 0 }}>
                    <PetRarityText rarity={p.rarity}>{PETS[p.kind].name}</PetRarityText>
                    <span className="tiny blue-t">{statText(petPassive(p.kind, p.rarity))}</span>
                  </span>
                  {lv > 0 && <AwkBadge lv={lv} />}
                </button>
              );
            })}
          </div>
          {party.length > 1 && <div className="tiny blue-t">파티 보너스 합계: {statText(sumStats(party.map((p) => petPassive(p.kind, p.rarity))))}</div>}
          <div className="tiny dim">출전한 펫은 모두 함께 싸우고 패시브도 모두 적용돼요. 출전 칸은 상점 → GEMS에서 보석 {PET_SLOT_GEMS}개씩 열 수 있어요. (최대 {PET_SLOT_MAX + 1}마리)</div>
        </Win>

        <Win title="DETAIL" sub="펫 정보">
          {selPet ? (
            <div className="col">
              <div className="row">
                <div className={`pet-portrait pr-${selPet.rarity} ${isAscended(selPet.rarity) ? `asc asc-${selPet.rarity}` : ''} ${selAwk ? 'awakened' : ''}`} style={{ ['--pc' as string]: PET_RARITY_INFO[selPet.rarity].color } as React.CSSProperties}>
                  <PetIcon kind={selPet.kind} size={48} />
                  {isAscended(selPet.rarity) && <AscFx icon={'pet_' + selPet.kind} tint={PETS[selPet.kind].color} rarity={selPet.rarity} size={48} blend="color" />}
                  {selAwk > 0 && <AwkBadge lv={selAwk} />}
                </div>
                <div className="grow">
                  <div>
                    <PetRarityText rarity={selPet.rarity}>
                      {PET_RARITY_INFO[selPet.rarity].ko} {PETS[selPet.kind].name}
                    </PetRarityText>{' '}
                    <span className="tiny muted">{PETS[selPet.kind].title}</span>
                  </div>
                  <div className="tiny">{PETS[selPet.kind].desc}</div>
                </div>
              </div>
              <div className="small blue-t">보너스: {statText(petPassive(selPet.kind, selPet.rarity))}</div>
              <div className="small green-t">{petActionText(selPet.kind, selPet.rarity)}</div>
              <div className="row wrap">
                {selDeployed ? (
                  <>
                    {selPet.uid !== s.player.activePet && (
                      <Btn variant="gold" size="sm" onClick={() => act((d, c) => setActivePet(d, c, selPet.uid))}>
                        대표로 바꾸기
                      </Btn>
                    )}
                    <Btn variant="ghost" size="sm" onClick={() => act((d, c) => removeDeployedPet(d, c, selPet.uid))}>
                      출전 해제
                    </Btn>
                  </>
                ) : (
                  <>
                    <Btn variant="gold" size="sm" onClick={() => act((d, c) => setActivePet(d, c, selPet.uid))}>
                      {partner ? '대표로 출전' : '함께하기 (출전)'}
                    </Btn>
                    {partner && slots > 0 && (
                      <Btn variant="green" size="sm" disabled={subsFull} onClick={() => act((d, c) => addSubPet(d, c, selPet.uid))} title={subsFull ? '출전 칸이 모두 찼어요' : ''}>
                        함께 출전 ({party.length}/{slots + 1})
                      </Btn>
                    )}
                    {partner && slots < PET_SLOT_MAX && (
                      <Btn variant="ghost" size="sm" onClick={() => go('shop')}>
                        출전 칸 늘리기 💎{PET_SLOT_GEMS}
                      </Btn>
                    )}
                  </>
                )}
                <Btn variant="ghost" size="sm" onClick={() => act((d, c) => togglePetLock(d, c, selPet.uid))} sfx={null}>
                  <PixelIcon icon="lock" tint={selPet.locked ? '#ffd43b' : '#8d94c4'} size={12} /> {selPet.locked ? '잠금 해제' : '잠금'}
                </Btn>
              </div>
              <div className="sep" />
              <div className="win-title" style={{ marginBottom: 2 }}>
                AWAKENING <span className="sub">펫 각성</span>
              </div>
              <div className="awk-levels" aria-label={`각성 ${selAwk}단계`}>
                {Array.from({ length: AWAKEN_MAX }, (_, i) => (
                  <span key={i} className={i < selAwk ? 'on' : ''} title={`${i + 1}단계: 위력 ×${AWAKEN_POWER[i]} · ${AWAKEN_INTERVAL[i]}턴마다`} />
                ))}
                <span className="tiny muted"> 각성 {selAwk}/{AWAKEN_MAX}단계</span>
              </div>
              {selAwk > 0 && <div className="small awk-t">지금 — {petAwakenText(selPet.kind, selPet.rarity, selAwk)}</div>}
              {selAwk >= AWAKEN_MAX ? (
                <div className="small gold-t">최고 각성 단계예요.</div>
              ) : (
                <>
                  <div className="small">
                    <span className="muted">{selAwk ? `${selAwk + 1}단계가 되면:` : '각성하면:'}</span> <span className="awk-t">{petAwakenText(selPet.kind, selPet.rarity, selAwk + 1)}</span>
                  </div>
                  <div className="row wrap">
                    <Btn
                      variant="purple"
                      size="sm"
                      disabled={!!awakenBlocker(s, selPet)}
                      onClick={async () => {
                        const need = awakenCost(selAwk + 1);
                        const ok = await confirmDialog({
                          title: '펫 각성',
                          text: `각성석 ${need}개로 ${PET_RARITY_INFO[selPet.rarity].ko} ${PETS[selPet.kind].name}을(를) ${selAwk ? `각성 ${selAwk + 1}단계로 올릴까요?` : '각성시킬까요?'}\n합성·융합해도 각성 단계는 이어져요.`,
                          ok: '각성',
                        });
                        if (ok) act((d, c) => awakenPet(d, c, selPet.uid));
                      }}
                      sfx={null}
                    >
                      <PixelIcon icon="awaken" tint="#e599f7" size={14} /> {selAwk ? `각성 ${selAwk + 1}단계로` : '각성'} (각성석 {awakenCost(selAwk + 1)}개)
                    </Btn>
                    <span className="tiny muted">보유 각성석 {stones}개</span>
                    {stones === 0 && (
                      <Btn size="sm" variant="ghost" onClick={() => go('shop')}>
                        상점 → GEMS
                      </Btn>
                    )}
                  </div>
                  {awakenBlocker(s, selPet) && <div className="tiny red-t">{awakenBlocker(s, selPet)}</div>}
                </>
              )}
              <div className="sep" />
              <div className="win-title" style={{ marginBottom: 2 }}>
                MERGE <span className="sub">합성</span>
              </div>
              {selNext ? (
                <>
                  <div className="small">
                    {PETS[selPet.kind].name} <PetRarityText rarity={selPet.rarity} /> ×{PET_MERGE_COUNT} → <PetRarityText rarity={selNext} /> 1마리
                    <span className="tiny muted"> (재료 {sameMats.length}/{PET_MERGE_COUNT})</span>
                  </div>
                  <Btn variant="purple" disabled={!canMergeSel} onClick={() => act((d, c) => setSel(mergePets(d, c, sameMats.slice(0, PET_MERGE_COUNT).map((p) => p.uid)).uid))}>
                    합성하기
                  </Btn>
                  {selPet.rarity === 'mythic' && !PETS[selPet.kind].secret && <div className="tiny muted">신화 정령은 왼쪽 아래 시크릿 융합(천사·악마) 재료로도 쓸 수 있어요.</div>}
                  {sameMats.slice(0, PET_MERGE_COUNT).some((p) => awakenLevel(p)) && (
                    <div className="tiny awk-t">각성한 펫이 재료에 있어서 결과 펫은 가장 높은 각성 단계({Math.max(...sameMats.slice(0, PET_MERGE_COUNT).map(awakenLevel))}단계)를 이어받아요.</div>
                  )}
                </>
              ) : (
                <div className="small muted">{PETS[selPet.kind].secret ? '최고 등급입니다.' : `${PET_RARITY_INFO[selPet.rarity].ko}는 정령의 최고 등급이에요. (시크릿 이상은 천사·악마 전용)`}</div>
              )}
            </div>
          ) : (
            <div className="empty-state">펫을 선택하세요.</div>
          )}
          <div className="sep" />
          <div className="row between">
            <span className="small">
              일괄 합성 <span className="tiny muted">가능한 묶음 {trios}개 (낮은 등급부터 연쇄 합성)</span>
            </span>
            <select className="input" style={{ width: 132, color: PET_RARITY_INFO[upTo].color }} value={upTo} onChange={(e) => setUpTo(e.target.value as PetRarity)} title="이 등급까지만 만들어요">
              {PET_RARITIES.filter((r) => PET_RARITIES.indexOf(r) >= PET_RARITIES.indexOf('mythic') && r !== 'secret').map((r) => (
                <option key={r} value={r} style={{ color: PET_RARITY_INFO[r].color }}>
                  {PET_RARITY_INFO[r].ko}까지
                </option>
              ))}
            </select>
            <Btn variant="green" size="sm" disabled={trios === 0} onClick={() => act((d, c) => mergeAllPets(d, c, upTo))}>
              모두 합성
            </Btn>
          </div>
          <div className="tiny dim">각성한 펫과 출전 중인 펫은 일괄 합성에서 빠져요. (위에서 직접 합성하면 각성이 이어져요)</div>
        </Win>
      </div>
    </div>
  );
}
