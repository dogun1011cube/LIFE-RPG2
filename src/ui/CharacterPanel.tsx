import { useEffect, useState } from 'react';
import { ATK_INFO, CHARACTERS, FORM_SHARDS, fullName, getCharacter, isFormOnly, TRANSFORM, WITCH, WITCH_FORMS } from '../data/characters';
import type { CharacterDef } from '../data/characters';
import { skillMp } from '../data/characters';
import { CHAR_STAGES, COPY_SHARDS, EVOLVE_COPIES, STAGE_MAX, stageInfo, stageSkills, stageTitle } from '../data/evolution';
import { charStageOf, deriveStats } from '../game/progression';
import { setActiveCharacter } from '../game/inventory';
import type { GameState } from '../game/types';
import { act, useGame } from '../store/store';
import { go } from './uiStore';
import { CHAR_GACHA } from '../data/pets';
import { charShards, unlockCharacter, unlockShards } from '../game/pets';
import { canEvolve, charCopies, evolveCharacter, fuseWitch, hasWitch, witchFusionStatus } from '../game/evolution';
import { Btn, PixelIcon, Win } from './components';
import { spriteCanvas, toDataURL } from '../render/draw';
import { playSfx } from '../audio/sfx';

export function CharFace({ ch, size = 4 }: { ch: CharacterDef; size?: number }) {
  const url = toDataURL(spriteCanvas(ch.sprite, ch.palette || {}), size);
  return <img className="pixel" src={url} alt={ch.name} draggable={false} />;
}

/** The face with its evolution glow (stage 2+ outline, crown at Legendary). */
export function EvoFace({ ch, stage, size = 4 }: { ch: CharacterDef; stage: number; size?: number }) {
  const st = (ch.tier ?? 'base') === 'base' ? stage : STAGE_MAX;
  const info = stageInfo(st);
  return (
    <span className={`evo-face s${st} ${ch.tier ?? 'base'}`} style={{ ['--c1' as string]: (ch.tier ?? 'base') === 'base' ? info.color : ch.color, ['--c2' as string]: info.color2 } as React.CSSProperties}>
      {st >= 4 && (ch.tier ?? 'base') === 'base' && <img className="pixel evo-crown" src={toDataURL(spriteCanvas('crown'), Math.max(1, Math.round(size / 2)))} alt="" draggable={false} />}
      <CharFace ch={ch} size={size} />
    </span>
  );
}

export function StageBadge({ stage, small }: { stage: number; small?: boolean }) {
  const st = stageInfo(stage);
  return (
    <span className={`stage-badge s${st.stage} ${small ? 'sm' : ''}`} style={{ ['--c1' as string]: st.color } as React.CSSProperties}>
      {st.ko}
    </span>
  );
}

/** Characters shown in the picker: the five heroes, or after the fusion the witch and her forms. */
function pickerList(s: GameState): CharacterDef[] {
  if (!hasWitch(s)) return CHARACTERS;
  return [WITCH, ...WITCH_FORMS, ...CHARACTERS.filter((c) => s.ownedCharacters.includes(c.id))];
}

/** Row of owned / unowned characters; click an owned one to bring it into battle. */
export function CharacterPicker({ compact }: { compact?: boolean }) {
  const s = useGame();
  const list = pickerList(s);
  return (
    <div className={`char-picker ${compact ? 'compact' : ''}`} style={list.length > 5 ? { gridTemplateColumns: `repeat(${Math.min(list.length, 6)}, minmax(0, 1fr))` } : undefined}>
      {list.map((ch) => {
        const owned = s.ownedCharacters.includes(ch.id);
        const on = s.player.activeCharacter === ch.id;
        const need = unlockShards(ch.id);
        const have = charShards(s, ch.id);
        const stage = charStageOf(s, ch.id);
        const form = ch.tier === 'form';
        const formOnly = owned && isFormOnly(ch); // forms: transform in battle, never set out as one
        return (
          <button
            key={ch.id}
            className={`char-card ${on ? 'on' : ''} ${owned ? '' : 'locked'} ${formOnly ? 'form-only' : ''} ${ch.tier ?? 'base'}`}
            style={{ ['--tc' as string]: ch.color } as React.CSSProperties}
            title={
              owned
                ? `${fullName(ch)} — ${ATK_INFO[ch.type].ko} 유형${form ? ' (출전 불가 · Scarlet Witch로 출전한 뒤 전투 중에 변신)' : ''}`
                : `캐릭터 소환에서 조각을 ${need}개 모으면 해금 (${have}/${need})`
            }
            onClick={() => {
              if (!owned) {
                if (have >= need) act((d, c) => unlockCharacter(d, c, ch.id));
                else go('gacha');
                return;
              }
              if (formOnly) return;
              if (!on) act((d, c) => setActiveCharacter(d, c, ch.id));
            }}
          >
            <span className={`char-face ${owned ? '' : 'silhouette'}`}>
              {owned ? <EvoFace ch={ch} stage={stage} size={compact ? 3 : 4} /> : <CharFace ch={ch} size={compact ? 3 : 4} />}
            </span>
            <span className="char-name">{owned ? ch.name : '???'}</span>
            <span className="tiny" style={{ color: ATK_INFO[ch.type].color }}>
              {ATK_INFO[ch.type].ko}
            </span>
            {owned && (ch.tier ?? 'base') === 'base' && stage > 0 && <StageBadge stage={stage} small />}
            {owned && ch.tier === 'witch' && <span className="stage-badge sm chaos">CHAOS</span>}
            {on && <span className="char-on tiny">출전</span>}
            {formOnly && <span className="char-on tiny form-tag">전투 중 변신</span>}
            {!owned && (have >= need ? <span className="char-on tiny gold-t">해금!</span> : <span className="char-on tiny dim">{have}/{need}</span>)}
          </button>
        );
      })}
    </div>
  );
}

/** Full detail of the active character: stage, type, modifiers and the four Q/W/E/R skills. */
export function CharacterDetail({ state }: { state: GameState }) {
  const ch = getCharacter(state.player.activeCharacter);
  const stage = charStageOf(state, ch.id);
  const base = (ch.tier ?? 'base') === 'base';
  const d = deriveStats(state);
  const info = ATK_INFO[ch.type];
  const st = stageInfo(base ? stage : STAGE_MAX);
  const forms = WITCH_FORMS.filter((f) => state.ownedCharacters.includes(f.id));
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 10 }}>
        <span className="char-face big">
          <EvoFace ch={ch} stage={stage} size={6} />
        </span>
        <div className="grow">
          <div style={{ color: ch.color }}>
            {stageTitle(ch, stage) !== ch.name && <b>{stageTitle(ch, stage)}</b>} <span className="big">{ch.name}</span>
          </div>
          <div className="small row" style={{ gap: 4, flexWrap: 'wrap' }}>
            <span className="tag" style={{ background: info.color, color: '#000' }}>
              {info.ko} 유형
            </span>
            {base ? <StageBadge stage={stage} /> : <span className="stage-badge chaos">{ch.tier === 'witch' ? '혼돈의 마녀' : '변신 형태'}</span>}
          </div>
          <div className="tiny muted" style={{ marginTop: 4 }}>
            {info.desc}
          </div>
        </div>
      </div>
      <div className="tiny muted">{ch.desc}</div>
      <div className="tiny">
        보정:{' '}
        {[
          ['HP', ch.mods.hp],
          ['방어', ch.mods.def],
          ['공격', ch.mods.atk],
          ['마공', ch.mods.matk],
        ]
          .filter(([, v]) => v !== 1)
          .map(([k, v]) => (
            <span key={k as string} className={(v as number) > 1 ? 'green-t' : 'red-t'} style={{ marginRight: 6 }}>
              {k} {(v as number) > 1 ? '+' : ''}
              {Math.round(((v as number) - 1) * 100)}%
            </span>
          ))}
        {ch.mods.crit ? <span className="green-t">치명타 +{ch.mods.crit}%</span> : null}
      </div>
      {(base ? stage > 0 : true) && (
        <div className="tiny" style={{ color: st.color }}>
          {base ? `${st.ko} 단계` : 'Legendary 효과 적용'}: 능력치 ×{base ? st.statMult : 1} · 스킬 피해 ×{st.skillMult} — {CHAR_STAGES.slice(1, (base ? stage : STAGE_MAX) + 1).flatMap((x) => x.perks.slice(1)).filter((p) => !p.includes('융합')).join(' · ')}
        </div>
      )}
      {ch.trait && (
        <div className="form-trait tiny" style={{ ['--tc' as string]: ch.color } as React.CSSProperties}>
          <b>특성 · {ch.trait.name}</b> {ch.trait.desc}
        </div>
      )}
      <div className="col" style={{ gap: 4 }}>
        {stageSkills(ch, stage).map((sk) => (
          <div key={sk.id} className={`skill-row ${sk.id.endsWith('_r2') ? 'evo' : ''}`}>
            <span className="sk-key sm" style={{ background: ch.color }}>
              {sk.key}
            </span>
            <b>{sk.name}</b>
            <span className="tiny muted grow">{sk.desc}</span>
            <span className="tiny blue-t">
              MP {skillMp(d.maxMp, sk, d.mpSave)} · 쿨 {sk.cd}
            </span>
          </div>
        ))}
      </div>
      {!base && (
        <div className="tiny form-note">
          <b>변신</b> (전투 중 <span className="kbd">T</span> 또는 변신 버튼): 출전은 Scarlet Witch로만 하고, 전투 중에 해금한 형태로 바꿔요. <b>쿨타임 없이</b> 언제든 다시 바꿀 수 있고 턴도 쓰지 않아요. 바꿀 때마다 공격 +{TRANSFORM.atkPct}% ({TRANSFORM.turns}턴, 겹치지 않음).
          <br />
          해금한 형태: {forms.length ? forms.map((f) => f.name).join(' · ') : '아직 없음 — 캐릭터 소환에서 조각을 모으세요'}
        </div>
      )}
      <Btn size="sm" variant="ghost" onClick={() => go('gacha')}>
        <PixelIcon icon="orb" tint="#e599f7" size={14} /> {hasWitch(state) ? '변신 형태 소환하러 가기' : '캐릭터 소환하러 가기'}
      </Btn>
    </div>
  );
}

// ── Evolution ────────────────────────────────────────────────
type Reveal = { kind: 'stage'; id: string; stage: number } | { kind: 'witch' } | { kind: 'form'; id: string };

/** 각성 → 진화 → 초월 → Legendary for each hero, then the fusion into the chaos witch. */
export function EvolutionPanel() {
  const s = useGame();
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [confirm, setConfirm] = useState(false);
  const fusion = witchFusionStatus(s);
  const witch = hasWitch(s);
  const evolve = (id: string) => {
    const r = act((d, c) => evolveCharacter(d, c, id));
    if (r.ok) setReveal({ kind: 'stage', id, stage: r.value.stage });
  };
  const fuse = () => {
    setConfirm(false);
    const r = act((d, c) => fuseWitch(d, c));
    if (r.ok) setReveal({ kind: 'witch' });
  };
  const unlockForm = (id: string) => {
    const r = act((d, c) => unlockCharacter(d, c, id));
    if (r.ok) setReveal({ kind: 'form', id });
  };
  return (
    <Win title="EVOLUTION" sub={witch ? '혼돈의 마녀 · 변신 형태' : '캐릭터 진화 · 같은 캐릭터 5명 = 1단계'} color="purple" className="evo-win">
      {reveal && <EvoReveal r={reveal} onClose={() => setReveal(null)} />}
      {!witch && (
        <>
          <div className="evo-stages tiny">
            {CHAR_STAGES.map((st, i) => (
              <span key={st.stage} className="row" style={{ gap: 3 }}>
                <StageBadge stage={st.stage} small />
                {i < STAGE_MAX && <span className="dim">→</span>}
              </span>
            ))}
          </div>
          <div className="col" style={{ gap: 6 }}>
            {CHARACTERS.map((c) => {
              const owned = s.ownedCharacters.includes(c.id);
              const stage = charStageOf(s, c.id);
              const next = stage < STAGE_MAX ? CHAR_STAGES[stage + 1] : null;
              const copies = owned ? charCopies(s, c.id) : 0;
              const chk = canEvolve(s, c.id);
              const spare = owned ? charShards(s, c.id) % COPY_SHARDS : 0;
              return (
                <div key={c.id} className={`evo-row s${stage} ${owned ? '' : 'locked'}`} style={{ ['--c1' as string]: stageInfo(stage).color } as React.CSSProperties}>
                  <span className={`evo-row-face ${owned ? '' : 'silhouette'}`}>{owned ? <EvoFace ch={c} stage={stage} size={3} /> : <CharFace ch={c} size={3} />}</span>
                  <span className="grow col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                      <b style={{ color: c.color }}>{owned ? stageTitle(c, stage) : c.title}</b>
                      <span className="tiny muted">{c.name}</span>
                      {owned && <StageBadge stage={stage} small />}
                    </span>
                    <span className="evo-pips" aria-label={`${stage}/${STAGE_MAX}단계`}>
                      {Array.from({ length: STAGE_MAX }, (_, i) => (
                        <i key={i} className={i < stage ? 'on' : ''} style={{ ['--c1' as string]: CHAR_STAGES[i + 1].color } as React.CSSProperties} />
                      ))}
                    </span>
                    {!owned ? (
                      <span className="tiny dim">먼저 캐릭터 소환에서 해금하세요 ({charShards(s, c.id)}/{CHAR_GACHA.shardsToUnlock})</span>
                    ) : next ? (
                      <span className="tiny">
                        다음 <b style={{ color: next.color }}>{next.ko}</b>: 복제본 <b className={copies >= EVOLVE_COPIES ? 'green-t' : 'red-t'}>{Math.min(copies, 99)}/{EVOLVE_COPIES}</b>
                        <span className="dim"> (+조각 {spare}/{COPY_SHARDS})</span> · <b className={s.player.gold >= next.cost!.gold ? 'gold-t' : 'red-t'}>{next.cost!.gold.toLocaleString()} G</b>
                      </span>
                    ) : (
                      <span className="tiny gold-t">✦ Legendary 달성 · 혼돈의 마녀 융합 재료</span>
                    )}
                  </span>
                  {owned && next && (
                    <Btn size="sm" variant={chk.ok ? 'gold' : 'ghost'} disabled={!chk.ok} title={chk.reason} onClick={() => evolve(c.id)}>
                      {next.ko}
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
          <div className="tiny muted" style={{ marginTop: 6 }}>
            · 이미 가진 캐릭터의 조각 {COPY_SHARDS}개 = 복제본 1명. 복제본 {EVOLVE_COPIES}명 + 골드로 한 단계씩 진화해요.
            <br />· 진화할수록 능력치·스킬 피해가 오르고, <b>진화</b> 단계부터 R 스킬이 전용 궁극기로 바뀌어요. 초월부터 날개, Legendary는 왕관이 생겨요.
          </div>
          <div className="sep" />
          <div className={`fusion-box ${fusion.ready ? 'ready' : ''}`}>
            <div className="fusion-needs">
              {fusion.parts.map((p) => {
                const ch = getCharacter(p.id);
                const ok = p.owned && p.stage >= STAGE_MAX;
                return (
                  <span key={p.id} className={`fusion-slot ${ok ? 'ok' : ''}`} title={`Legendary ${ch.name}`}>
                    {p.owned ? <EvoFace ch={ch} stage={p.stage} size={2} /> : <span className="silhouette"><CharFace ch={ch} size={2} /></span>}
                    <span className="tiny">{ok ? '✔' : 'Leg.'}</span>
                  </span>
                );
              })}
            </div>
            <span className="arrow">→</span>
            <span className="fusion-result">
              <span className={fusion.ready ? '' : 'silhouette'}>
                <EvoFace ch={WITCH} stage={STAGE_MAX} size={3} />
              </span>
              <b style={{ color: WITCH.color }}>{WITCH.title}</b>
            </span>
            <Btn variant="purple" size="sm" disabled={!fusion.ready} onClick={() => setConfirm(true)}>
              융합 ({fusion.legendary}/5)
            </Btn>
          </div>
          <div className="tiny muted">Legendary 단계의 서로 다른 다섯 캐릭터를 합치면 <b style={{ color: WITCH.color }}>{fullName(WITCH)}</b>이(가) 깨어나요. 다섯 캐릭터는 마녀가 되어 사라지고, 남은 조각은 골드로 바뀌어요.</div>
          {confirm && (
            <div className="evo-confirm win red">
              <div className="small">
                <b>정말 융합할까요?</b> 검사·마도사·화염술사·독술사·성직자가 사라지고 <b style={{ color: WITCH.color }}>{WITCH.title}</b> 한 명이 됩니다. 되돌릴 수 없어요.
              </div>
              <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                <Btn size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  취소
                </Btn>
                <Btn size="sm" variant="purple" onClick={fuse}>
                  융합한다
                </Btn>
              </div>
            </div>
          )}
        </>
      )}
      {witch && (
        <>
          <div className="row" style={{ gap: 10, marginBottom: 6 }}>
            <span className="char-face big">
              <EvoFace ch={WITCH} stage={STAGE_MAX} size={5} />
            </span>
            <div className="grow tiny">
              <b className="small" style={{ color: WITCH.color }}>
                {fullName(WITCH)}
              </b>
              <div className="muted">{WITCH.desc}</div>
              <div style={{ marginTop: 3 }}>
                출전은 Scarlet Witch로만 해요. 전투에 들어가면 <span className="kbd">T</span> 또는 변신 버튼으로 해금한 형태와 Scarlet Witch 사이를 <b>쿨타임 없이</b> 자유롭게 바꿔요. 변신은 턴을 쓰지 않아요 (공격 +{TRANSFORM.atkPct}% {TRANSFORM.turns}턴, 겹치지 않음).
              </div>
            </div>
          </div>
          <div className="col" style={{ gap: 6 }}>
            {WITCH_FORMS.map((f) => {
              const owned = s.ownedCharacters.includes(f.id);
              const have = charShards(s, f.id);
              return (
                <div key={f.id} className={`evo-row form ${owned ? 'owned' : ''}`} style={{ ['--c1' as string]: f.color } as React.CSSProperties}>
                  <span className={`evo-row-face ${owned || have > 0 ? '' : 'silhouette'}`}>{owned ? <EvoFace ch={f} stage={STAGE_MAX} size={3} /> : <CharFace ch={f} size={3} />}</span>
                  <span className="grow col" style={{ gap: 2, minWidth: 0 }}>
                    <span>
                      <b style={{ color: f.color }}>{f.title}</b> <span className="tiny muted">{f.name} · {ATK_INFO[f.type].ko}</span>
                    </span>
                    {f.trait && (
                      <span className="tiny" style={{ color: f.color }}>
                        특성 · {f.trait.name}
                      </span>
                    )}
                    <span className="tiny muted">{f.skills.map((x) => x.name).join(' · ')}</span>
                    {!owned && (
                      <span className="shard-bar">
                        <span style={{ width: Math.min(100, (have / FORM_SHARDS) * 100) + '%', background: f.color }} />
                        <b className="tiny">
                          {have}/{FORM_SHARDS}
                        </b>
                      </span>
                    )}
                  </span>
                  {owned ? (
                    <span className="tag" style={{ background: f.color, color: '#000' }}>
                      해금
                    </span>
                  ) : have >= FORM_SHARDS ? (
                    <Btn size="sm" variant="gold" onClick={() => unlockForm(f.id)}>
                      해금
                    </Btn>
                  ) : (
                    <Btn size="sm" variant="ghost" onClick={() => go('gacha')}>
                      소환
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Win>
  );
}

const REVEAL_SPARK = ['#ffffff', '#ffe066', '#ff3d7f', '#9d4edd', '#4dd8ff', '#b197fc', '#ffa94d', '#38d9a9'];

/** Evolution / fusion / form-unlock ceremony (shares the GOD reveal's staging). */
export function EvoReveal({ r, onClose }: { r: Reveal; onClose: () => void }) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 850);
    const t2 = setTimeout(() => setPhase(2), 1900);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  useEffect(() => {
    if (phase === 1) playSfx('explode');
  }, [phase]);
  const ch = getCharacter(r.kind === 'witch' ? WITCH.id : r.id);
  const stage = r.kind === 'stage' ? r.stage : STAGE_MAX;
  const st = stageInfo(stage);
  const c1 = r.kind === 'stage' ? st.color : ch.color;
  const c2 = r.kind === 'stage' ? st.color2 : r.kind === 'witch' ? '#ffe066' : '#ffffff';
  const title = r.kind === 'stage' ? st.en : r.kind === 'witch' ? 'CHAOS' : 'NEW FORM';
  const sub = r.kind === 'stage' ? `✦ ${ch.name} → ${stageTitle(ch, stage)} ✦` : `✦ ${fullName(ch)} ✦`;
  const sparks = r.kind === 'stage' ? [c1, c2, '#ffffff'] : REVEAL_SPARK;
  return (
    <div className={`god-reveal evo-reveal k-${r.kind} s${stage} ph-${phase}`} style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 } as React.CSSProperties} role="dialog" aria-label={title} onClick={() => phase >= 2 && onClose()}>
      <div className="gr-bg" />
      <div className="gr-rays" />
      <div className="gr-rays gr-rays2" />
      <div className="gr-ring r1" />
      <div className="gr-ring r2" />
      <div className="gr-ring r3" />
      <div className="gr-sparks" aria-hidden>
        {Array.from({ length: 32 }, (_, i) => (
          <i key={i} style={{ ['--a' as string]: `${(i * 360) / 32}deg`, ['--d' as string]: `${130 + (i % 4) * 55}px`, ['--t' as string]: `${(i % 8) * 0.09}s`, ['--c' as string]: sparks[i % sparks.length] } as React.CSSProperties} />
        ))}
      </div>
      <div className="gr-flash" />
      <div className="gr-center">
        <div className="gr-pet evo-pet">
          <span className="gr-halo" />
          <EvoFace ch={ch} stage={stage} size={9} />
        </div>
        <div className="gr-title" data-text={title}>
          {title}
        </div>
        <div className="gr-sub">{sub}</div>
        {phase >= 2 && (
          <div className="gr-info" onClick={(e) => e.stopPropagation()}>
            {r.kind === 'stage' && (
              <>
                {st.perks.map((p) => (
                  <div key={p} className="tiny" style={{ color: c1 }}>
                    {p}
                  </div>
                ))}
                {stage === 2 && ch.evoUlt && <div className="small gold-t">새 궁극기: {ch.evoUlt.name}</div>}
              </>
            )}
            {r.kind === 'witch' && (
              <>
                <div className="small" style={{ color: c1 }}>
                  다섯 영웅이 하나가 되었다.
                </div>
                <div className="tiny muted">이제 캐릭터 소환에서 변신 형태 다섯의 조각이 나와요. 조각 {FORM_SHARDS}개로 하나씩 해금하고, 전투 중 T로 변신하세요.</div>
              </>
            )}
            {r.kind === 'form' && (
              <>
                <div className="tiny muted">{ch.desc}</div>
                <div className="tiny" style={{ color: c1 }}>
                  {ch.skills.map((x) => `[${x.key}] ${x.name}`).join(' · ')}
                </div>
              </>
            )}
            <Btn variant="gold" onClick={onClose}>
              ✦ 확인 ✦
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}
