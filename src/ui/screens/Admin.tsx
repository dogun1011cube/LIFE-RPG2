import { useEffect, useRef, useState } from 'react';
import { getCharacter } from '../../data/characters';
import { getItem, SLOT_LABEL } from '../../data/items';
import { PET_RARITY_INFO } from '../../data/pets';
import { deployedUids, petLabel } from '../../game/pets';
import { starOf } from '../../game/runes';
import { ADMIN_MAX_DIAMONDS, ADMIN_MAX_GEMS, ADMIN_MAX_GOLD, ADMIN_MAX_LEVEL, adminMaxOut } from '../../game/admin';
import { AWAKEN_MAX, awakenLevel, RUNE_ROMAN, RUNE_TIERS, STAR_MAX } from '../../data/gems';
import { MAX_PLUS } from '../../game/inventory';
import { currentRank, deriveStats, levelFromExp } from '../../game/progression';
import { fmtDuration } from '../../game/study';
import { GIFT_NOTE_MAX, giftProblem, koreanAmount, parseAmount } from '../../game/gifts';
import type { EquipPosition, GameState } from '../../game/types';
import { EQUIP_POSITIONS } from '../../game/types';
import { decodeSave } from '../../online/codec';
import { adminCancelGift, adminListGifts, adminListPlayers, adminSendGift, isAdmin, useOnline } from '../../online/session';
import type { AdminPlayer, Gift } from '../../online/types';
import { formatUid } from '../../online/types';
import { addSnapshot } from '../../store/persistence';
import { act, emitEvents, getState, useGame } from '../../store/store';
import { Btn, ItemIcon, PixelIcon, Win } from '../components';
import { confirmDialog } from '../uiStore';

// ─────────────────────────────────────────────────────────────
// Admin screen (UID 10000001 only): max-out tool, a read-only view of
// every player's progress, and gifts of currency to a player (they reach
// the player's game the next time it checks in). Both are also enforced by
// firestore.rules on the server.
// ─────────────────────────────────────────────────────────────

const when = (t?: number) => (t ? new Date(t).toLocaleString('ko-KR') : '—');

function totalStudy(s: GameState) {
  return s.study.reduce((a, r) => a + (r.seconds || 0), 0);
}

function PlayerDetail({ p }: { p: AdminPlayer }) {
  let st: GameState | null = null;
  let err = '';
  try {
    st = p.save ? decodeSave(p.save.data) : null;
  } catch (e) {
    err = (e as Error).message;
  }
  if (!st) return <div className="empty-state">{err || '아직 클라우드에 저장된 진행 상황이 없어요.'}</div>;
  const d = deriveStats(st);
  const bySubject = new Map<string, number>();
  for (const r of st.study) bySubject.set(r.subject, (bySubject.get(r.subject) || 0) + r.seconds);
  const topSubjects = [...bySubject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const recent = st.study.slice().sort((a, b) => b.at - a.at).slice(0, 6);
  const party = deployedUids(st)
    .map((u) => st!.pets?.find((x) => x.uid === u))
    .filter((x): x is NonNullable<typeof x> => !!x);
  return (
    <div className="col admin-detail">
      <div className="row between wrap">
        <div>
          <div className="uid-big">{formatUid(p.uid)}</div>
          <div className="small">
            아이디 <b>{p.username}</b> · 캐릭터 이름 <b>{st.player.name}</b>
          </div>
          <div className="tiny muted">
            가입 {when(p.createdAt)} · 마지막 저장 {when(p.save?.savedAt)} · 저장 {p.save?.rev}회
          </div>
        </div>
        <div className="tag" style={{ background: 'var(--gold)', color: '#000' }}>
          Lv {d.level} · 랭크 {currentRank(st)}
        </div>
      </div>
      <div className="admin-stats">
        <span>HP {d.maxHp}</span>
        <span>MP {d.maxMp}</span>
        <span>ATK {d.atk}</span>
        <span>MATK {d.matk}</span>
        <span>DEF {d.def}</span>
        <span>CRIT {d.crit}%</span>
        <span>골드 {st.player.gold.toLocaleString()} G</span>
        <span>에메랄드 {(st.player.gems ?? 0).toLocaleString()}개</span>
        <span>다이아몬드 {(st.player.diamonds ?? 0).toLocaleString()}개</span>
        <span>DAY {st.day.number}</span>
        <span>
          연속 {st.streak.current}일 (최고 {st.streak.longest})
        </span>
        <span>탑 {st.tower.highestCleared}층</span>
        <span>보스 {st.stats.bossesDefeated.length}종</span>
        <span>누적 공부 {fmtDuration(totalStudy(st))}</span>
      </div>
      <div className="small">
        출전 캐릭터 <b>{getCharacter(st.player.activeCharacter).title}</b> · 보유 캐릭터 {st.ownedCharacters.length}/5 · 펫 {st.pets?.length ?? 0}마리
        {party.length > 0 && (
          <>
            {' '}
            · 출전 펫{' '}
            {party.map((pet, i) => (
              <span key={pet.uid}>
                {i > 0 && ', '}
                <b style={{ color: PET_RARITY_INFO[pet.rarity].color }}>{petLabel(pet)}</b>
                {awakenLevel(pet) > 0 && <span className="tiny"> 각성{awakenLevel(pet)}</span>}
              </span>
            ))}
          </>
        )}
      </div>
      <div className="win-title" style={{ margin: '4px 0 0' }}>
        EQUIPMENT <span className="sub">장착 장비</span>
      </div>
      <div className="admin-equip">
        {EQUIP_POSITIONS.map((pos: EquipPosition) => {
          const uid = st!.player.equipment[pos];
          const e = uid ? st!.inventory.find((x) => x.uid === uid) : null;
          return (
            <div key={pos} className="row small">
              <span className="tiny muted" style={{ width: 54 }}>
                {SLOT_LABEL[pos]}
              </span>
              {e ? (
                <>
                  <ItemIcon item={e.itemId} size={18} /> {getItem(e.itemId).name}
                  {e.plus ? ` +${e.plus}` : ''}
                  {starOf(e) ? ` ★${starOf(e)}` : ''}
                  {e.runes?.length ? <span className="tiny muted"> · 룬 {e.runes.length}</span> : null}
                </>
              ) : (
                <span className="dim">—</span>
              )}
            </div>
          );
        })}
      </div>
      <div className="win-title" style={{ margin: '4px 0 0' }}>
        STUDY <span className="sub">과목별 · 최근 기록</span>
      </div>
      <div className="row wrap small" style={{ gap: 8 }}>
        {topSubjects.length ? topSubjects.map(([sub, sec]) => <span key={sub} className="pet-chip">{sub} {fmtDuration(sec)}</span>) : <span className="dim">공부 기록 없음</span>}
      </div>
      <div className="col" style={{ gap: 2 }}>
        {recent.map((r) => (
          <div key={r.id} className="tiny">
            DAY {r.day} · {r.subject} {fmtDuration(r.seconds)} <span className="dim">({when(r.at)})</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type Cur = 'gold' | 'gems' | 'diamonds';
const CURRENCIES: { key: Cur; label: string; icon: string; tint: string; unit: string; quick: number[] }[] = [
  { key: 'gold', label: '골드', icon: 'coin', tint: '#ffcf4a', unit: ' G', quick: [1e6, 1e8, 1e10, 1e12] },
  { key: 'gems', label: '에메랄드', icon: 'emerald', tint: '#34d27b', unit: '개', quick: [1e4, 1e5, 1e6, 1e7] },
  { key: 'diamonds', label: '다이아몬드', icon: 'diamond', tint: '#c5f6fa', unit: '개', quick: [1, 10, 100, 1000] },
];

/** "골드 1억 G · 에메랄드 10만개" */
function giftText(g: Record<Cur, number>) {
  return (
    CURRENCIES.filter((c) => g[c.key] > 0)
      .map((c) => `${c.label} ${koreanAmount(g[c.key])}${c.unit}`)
      .join(' · ') || '—'
  );
}

function GiftPanel({ p }: { p: AdminPlayer }) {
  const [text, setText] = useState<Record<Cur, string>>({ gold: '', gems: '', diamonds: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gifts, setGifts] = useState<Gift[] | null>(null);
  const [listError, setListError] = useState('');

  const loadGifts = async () => {
    setListError('');
    try {
      setGifts(await adminListGifts(p.authId));
    } catch (e) {
      setListError((e as Error).message);
    }
  };
  useEffect(() => {
    setText({ gold: '', gems: '', diamonds: '' });
    setNote('');
    setError('');
    setGifts(null);
    void loadGifts();
  }, [p.authId]); // eslint-disable-line react-hooks/exhaustive-deps

  const amount: Record<Cur, number> = { gold: parseAmount(text.gold), gems: parseAmount(text.gems), diamonds: parseAmount(text.diamonds) };
  const unreadable = CURRENCIES.some((c) => Number.isNaN(amount[c.key]));
  const problem = unreadable ? '수량을 읽을 수 없어요. 숫자나 만·억·조 단위로 입력해 주세요.' : giftProblem({ ...amount, note });
  const name = p.save?.summary?.name ?? p.username;

  const add = (k: Cur, v: number) => {
    const cur = Number.isNaN(amount[k]) ? 0 : amount[k];
    setText((t) => ({ ...t, [k]: String(cur + v) }));
  };

  const send = async () => {
    if (problem) return;
    const ok = await confirmDialog({
      title: '선물 보내기',
      text: `${formatUid(p.uid)} · ${p.username} (${name})에게 보냅니다.\n\n${giftText(amount)}${note.trim() ? `\n메모: ${note.trim()}` : ''}\n\n유저가 게임을 켜 두었다면 1분 안에, 아니면 다음에 접속할 때 바로 들어가요. 받기 전에는 아래 목록에서 취소할 수 있어요.`,
      ok: '보내기',
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await adminSendGift(p.authId, { ...amount, note });
      emitEvents([{ type: 'toast', kind: 'gold', title: '선물을 보냈어요', text: `${p.username} · ${giftText(amount)}` }]);
      setText({ gold: '', gems: '', diamonds: '' });
      setNote('');
      await loadGifts();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (g: Gift) => {
    const ok = await confirmDialog({ title: '선물 취소', text: `아직 받지 않은 선물을 취소할까요?\n${giftText(g)}`, ok: '취소하기' });
    if (!ok) return;
    try {
      await adminCancelGift(p.authId, g.id);
    } catch (e) {
      setListError((e as Error).message);
    }
    await loadGifts();
  };

  return (
    <div className="col gift-panel">
      <div className="small">
        <b>{p.username}</b> ({name})에게 재화를 보내요. 숫자 또는 <b>150만 · 3억 · 2조 5000억</b>처럼 입력할 수 있어요.
      </div>
      {CURRENCIES.map((c) => (
        <div key={c.key} className="gift-field">
          <label className="row" style={{ gap: 6 }}>
            <PixelIcon icon={c.icon} tint={c.tint} size={16} />
            <span className="gift-label">{c.label}</span>
            <input
              className="input grow"
              inputMode="numeric"
              placeholder="0"
              value={text[c.key]}
              onChange={(e) => setText((t) => ({ ...t, [c.key]: e.target.value }))}
              aria-label={`${c.label} 수량`}
            />
          </label>
          <div className="row wrap gift-quick">
            {c.quick.map((v) => (
              <Btn key={v} size="sm" variant="ghost" onClick={() => add(c.key, v)}>
                +{koreanAmount(v)}
              </Btn>
            ))}
            {text[c.key] && (
              <Btn size="sm" variant="ghost" onClick={() => setText((t) => ({ ...t, [c.key]: '' }))}>
                지우기
              </Btn>
            )}
            <span className={`tiny ${Number.isNaN(amount[c.key]) ? 'warn-t' : 'muted'}`} style={{ marginLeft: 'auto' }}>
              {Number.isNaN(amount[c.key]) ? '읽을 수 없는 수량' : amount[c.key] > 0 ? `= ${amount[c.key].toLocaleString()}${c.unit}` : ''}
            </span>
          </div>
        </div>
      ))}
      <input className="input" maxLength={GIFT_NOTE_MAX} placeholder="유저에게 보일 메모 (선택)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="메모" />
      {error && <div className="warn-line">{error}</div>}
      <Btn variant="gold" disabled={busy || !!problem} onClick={send} title={problem ?? undefined}>
        {busy ? '보내는 중…' : `선물 보내기${problem ? '' : ` · ${giftText(amount)}`}`}
      </Btn>
      {problem && (text.gold || text.gems || text.diamonds) ? <div className="tiny warn-t">{problem}</div> : null}

      <div className="row between" style={{ marginTop: 6 }}>
        <div className="win-title" style={{ margin: 0 }}>
          SENT <span className="sub">보낸 선물 (최근 30개)</span>
        </div>
        <Btn size="sm" variant="ghost" onClick={() => void loadGifts()}>
          새로고침
        </Btn>
      </div>
      {listError && <div className="warn-line">{listError}</div>}
      {!gifts && !listError && <div className="tiny dim">불러오는 중…</div>}
      {gifts && gifts.length === 0 && <div className="tiny dim">아직 보낸 선물이 없어요.</div>}
      {gifts && gifts.length > 0 && (
        <div className="col gift-list">
          {gifts.map((g) => (
            <div key={g.id} className="gift-item">
              <div className="row between" style={{ gap: 6 }}>
                <span className="small">{giftText(g)}</span>
                {g.claimedAt ? (
                  <span className="tag gift-done">받음</span>
                ) : (
                  <span className="row" style={{ gap: 4 }}>
                    <span className="tag gift-wait">대기 중</span>
                    <Btn size="sm" variant="ghost" onClick={() => cancel(g)}>
                      취소
                    </Btn>
                  </span>
                )}
              </div>
              <div className="tiny dim">
                보냄 {when(g.createdAt)}
                {g.claimedAt ? ` · 받음 ${when(g.claimedAt)}` : ''}
                {g.note ? ` · 💬 ${g.note}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Admin() {
  const s = useGame();
  const online = useOnline();
  const admin = isAdmin(online);
  const [players, setPlayers] = useState<AdminPlayer[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  // on a narrow screen the detail is below the list: bring it into view when a player is picked
  useEffect(() => {
    if (sel && typeof window !== 'undefined' && window.innerWidth <= 900) rightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [sel]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setPlayers(await adminListPlayers());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (admin) void load();
  }, [admin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!admin) {
    return (
      <Win title="ADMIN" sub="관리자">
        <div className="empty-state">관리자 계정(UID 10000001)으로 로그인했을 때만 볼 수 있어요.</div>
      </Win>
    );
  }

  const maxOut = async () => {
    const ok = await confirmDialog({
      title: '만렙 적용',
      text: `이 계정을 최대치로 만듭니다.\n· 레벨 ${ADMIN_MAX_LEVEL} · 골드 ${ADMIN_MAX_GOLD.toLocaleString()} G · 에메랄드 ${ADMIN_MAX_GEMS.toLocaleString()}개 · 다이아몬드 ${ADMIN_MAX_DIAMONDS.toLocaleString()}개 · 탑 100층 · 랭크 SSS\n· 모든 캐릭터·외형, 디바인 장비 풀세트 (+${MAX_PLUS} · 초월 ★${STAR_MAX} · 룬 칸 전부 확장 · ${RUNE_ROMAN[RUNE_TIERS - 1]}단계 룬)\n· 펫 동시 출전 칸 전부: 세계의 창시자 + GOD + 유니버셜 시크릿 천사 출전, 악마·신화 정령 6종 — 모두 각성 ${AWAKEN_MAX}단계\n공부 기록은 그대로 두고, 적용 전 상태는 설정 → 자동 백업에 보관합니다.`,
      ok: '만렙 적용',
    });
    if (!ok) return;
    addSnapshot(getState(), '관리자 만렙 적용 전');
    act((d, c) => adminMaxOut(d, c));
  };

  const selPlayer = players?.find((p) => p.authId === sel) ?? null;

  return (
    <div className="admin">
      <div className="admin-left">
        <Win title="ADMIN" sub={`관리자 · ${formatUid(online.account!.uid)}`} color="red">
          <p className="small">
            관리자 계정입니다. 지금 <b>Lv {levelFromExp(s.player.totalExp)}</b> · 골드 {s.player.gold.toLocaleString()} G · 에메랄드 {(s.player.gems ?? 0).toLocaleString()}개 · 다이아몬드 {(s.player.diamonds ?? 0).toLocaleString()}개 · 탑 {s.tower.highestCleared}층
          </p>
          <Btn variant="red" onClick={maxOut}>
            만렙 적용 (모든 것을 최대로)
          </Btn>
          <div className="tiny dim" style={{ marginTop: 4 }}>
            적용 전 상태는 설정 → 자동 백업에서 되돌릴 수 있어요.
          </div>
        </Win>

        <Win title="PLAYERS" sub={`전체 유저 · ${players?.length ?? 0}명`} right={<Btn size="sm" variant="ghost" disabled={loading} onClick={load}>{loading ? '불러오는 중…' : '새로고침'}</Btn>}>
          {error && <div className="warn-line">{error}</div>}
          {!players && !error && <div className="empty-state">불러오는 중…</div>}
          {players && (
            <div className="admin-table">
              <div className="admin-row head tiny muted">
                <span>UID</span>
                <span>아이디</span>
                <span>이름</span>
                <span>Lv</span>
                <span>DAY</span>
                <span>누적 공부</span>
                <span>마지막 저장</span>
              </div>
              {players.map((p) => (
                <button key={p.authId} className={`admin-row ${sel === p.authId ? 'on' : ''}`} onClick={() => setSel(p.authId)}>
                  <span className="num">{p.uid}</span>
                  <span>{p.username}</span>
                  <span>{p.save?.summary?.name ?? '—'}</span>
                  <span className="num">{p.save?.summary ? levelFromExp(p.save.summary.totalExp) : '—'}</span>
                  <span className="num">{p.save?.summary?.day ?? '—'}</span>
                  <span>{p.save?.summary ? fmtDuration(p.save.summary.studySeconds) : '—'}</span>
                  <span className="tiny dim">{p.save ? new Date(p.save.savedAt).toLocaleDateString('ko-KR') : '저장 없음'}</span>
                </button>
              ))}
            </div>
          )}
        </Win>
      </div>
      <div className="admin-right" ref={rightRef}>
        <Win title="PLAYER" sub="유저 상태 (읽기 전용)">
          {selPlayer ? <PlayerDetail p={selPlayer} /> : <div className="empty-state">왼쪽 목록에서 유저를 선택하세요.</div>}
        </Win>
        {selPlayer && (
          <Win title="GIFT" sub="재화 지급" color="gold">
            <GiftPanel p={selPlayer} />
          </Win>
        )}
      </div>
    </div>
  );
}
