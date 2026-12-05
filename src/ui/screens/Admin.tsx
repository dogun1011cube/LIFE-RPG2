import { useEffect, useState } from 'react';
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
import type { EquipPosition, GameState } from '../../game/types';
import { EQUIP_POSITIONS } from '../../game/types';
import { decodeSave } from '../../online/codec';
import { adminListPlayers, isAdmin, useOnline } from '../../online/session';
import type { AdminPlayer } from '../../online/types';
import { formatUid } from '../../online/types';
import { addSnapshot } from '../../store/persistence';
import { act, getState, useGame } from '../../store/store';
import { Btn, ItemIcon, Win } from '../components';
import { confirmDialog } from '../uiStore';

// ─────────────────────────────────────────────────────────────
// Admin screen (UID 10000001 only): max-out tool and a read-only view of
// every player's progress. Reading other players is also enforced by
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

export function Admin() {
  const s = useGame();
  const online = useOnline();
  const admin = isAdmin(online);
  const [players, setPlayers] = useState<AdminPlayer[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string | null>(null);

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
      text: `이 계정을 최대치로 만듭니다.\n· 레벨 ${ADMIN_MAX_LEVEL} · 골드 ${ADMIN_MAX_GOLD.toLocaleString()} G · 에메랄드 ${ADMIN_MAX_GEMS.toLocaleString()}개 · 다이아몬드 ${ADMIN_MAX_DIAMONDS.toLocaleString()}개 · 탑 100층 · 랭크 SSS\n· 모든 캐릭터·외형, 유니버셜 시크릿 장비 풀세트 (+${MAX_PLUS} · 초월 ★${STAR_MAX} · 룬 칸 전부 확장 · ${RUNE_ROMAN[RUNE_TIERS - 1]}단계 룬)\n· 펫 동시 출전 칸 전부: GOD + 유니버셜 시크릿 천사·악마 출전, 울트라S 정령 6종 — 모두 각성 ${AWAKEN_MAX}단계\n공부 기록은 그대로 두고, 적용 전 상태는 설정 → 자동 백업에 보관합니다.`,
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
      <div className="admin-right">
        <Win title="PLAYER" sub="유저 상태 (읽기 전용)">
          {selPlayer ? <PlayerDetail p={selPlayer} /> : <div className="empty-state">왼쪽 목록에서 유저를 선택하세요.</div>}
        </Win>
      </div>
    </div>
  );
}
