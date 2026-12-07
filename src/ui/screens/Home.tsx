import { getRank, nextRank, stageReqText } from '../../data/ranks';
import { GameError, spendGold, fullHeal, sfx, toast } from '../../game/core';
import { goalSeconds, msUntilNextDay } from '../../game/day';
import { currentRank, deriveStats, unlockStage } from '../../game/progression';
import { allQuestStatus, claimableCount } from '../../game/quests';
import { ATTENDANCE_CYCLE, ATTENDANCE_ITEMS, attendanceGold, attendanceStatus, claimAttendance } from '../../game/attendance';
import { levelFromExp } from '../../game/progression';
import { fmtClock, fmtDuration, todaySeconds, todaySubjects, totalSeconds } from '../../game/study';
import { loadoutPower } from '../../game/bestGear';
import { fmtPower, mainQuestTarget } from '../../game/lobby';
import { act, useGame } from '../../store/store';
import { Bar, Btn, HeroPortrait, PixelIcon, RankBadge, useNow, Win } from '../components';
import { heroAura, heroPalette, heroSprite, heroTitle } from '../heroLook';
import { LobbyScene } from '../LobbyScene';
import { go, setUI } from '../uiStore';
import type { Screen } from '../uiStore';
import { useMemo } from 'react';
import { playSfx } from '../../audio/sfx';
import { cardArtCanvas, type CardArtId } from '../../render/cardArt';
import { pixelImg } from '../../render/draw';
import { goldPrice } from '../../data/economy';

const TIPS = [
  '전투는 언제든 자유롭게! 황금 광산에서 골드를 캐고, 탑을 마음껏 올라라.',
  '과목마다 훈련되는 능력치가 다르다. 국어·화학 → 지능, 물리·지구과학 → 힘, 수학·영어 → 민첩, 생명과학·한국사·사탐 → 행운.',
  '같은 과목을 2시간 공부할 때마다 해당 능력치가 영구히 1 오른다.',
  '공부하면 HP와 MP도 회복된다. (1분 = 1%)',
  '자정이 지나도 하루는 끝나지 않는다. [날짜 넘기기]를 누르면 바로 새 RPG 하루가 시작되고, 18시간 뒤에 다시 넘길 수 있다.',
  '캐릭터는 5명, 공격 유형도 5가지! 몬스터의 약점에 맞는 캐릭터를 출전시키면 피해가 30% 늘어난다.',
  '전투 중 Q·W·E·R 키로 스킬을 바로 쓸 수 있다. 쿨타임과 MP를 잘 관리하자.',
  '몬스터는 HP가 절반이 되면 궁극기를 예고한다. 예고가 뜨면 다음 턴에 방어하라!',
  '아이템을 우클릭하면 잠긴다. 잠긴 아이템은 모두 판매·합성에서 보호된다.',
  '레벨 상한은 없다. 레벨마다 공격력이 10씩 오른다.',
  '4층, 7층, 13층에는 특별한 사건이 기다린다.',
  '연속 달성 일수만큼 공부 EXP 보너스가 붙는다. (하루 +2%, 최대 +20%)',
];

export function innCost(level: number) {
  return goldPrice(5 * level + 10);
}

const MASCOT = ['오늘도 성장하는 중!', '더 강한 내가 될 수 있어요!', '한 걸음씩, 탑의 꼭대기까지!', '공부한 만큼 강해지는 세계예요.'];

type CardDef = { id: Screen; art: CardArtId; title: string; sub: string; hot?: boolean; key: string };

export function Home() {
  const s = useGame();
  const d = deriveStats(s);
  const rank = currentRank(s);
  const rdef = getRank(rank);
  const nextStage = nextRank(unlockStage(s));
  const today = todaySeconds(s);
  const goal = goalSeconds(s);
  const best = s.tower.highestCleared;
  const nextFloor = Math.max(1, best + 1);
  const target = mainQuestTarget(best);
  const dailies = allQuestStatus(s).filter((q) => q.def.kind === 'daily');
  const doneDaily = dailies.filter((q) => q.done).length;
  const claim = claimableCount(s);
  const att = attendanceStatus(s);
  const power = loadoutPower(s);
  const now = useNow(7000);
  const tip = TIPS[(s.day.number + Math.floor(now / 60000)) % TIPS.length];
  const title = heroTitle(s);
  const cost = innCost(d.level);

  const rest = () =>
    act((dd, ctx) => {
      const st = deriveStats(dd);
      if (dd.player.hp >= st.maxHp && dd.player.mp >= st.maxMp) throw new GameError('이미 HP와 MP가 가득 찼습니다.');
      spendGold(dd, cost);
      fullHeal(dd);
      toast(ctx, 'info', '여관에서 휴식', `HP·MP 완전 회복 (−${cost.toLocaleString()} G)`);
      sfx(ctx, 'heal');
    });

  // the mascot talks about what matters right now, then cheers
  const lines: [string, string][] = [];
  if (att.canClaim) lines.push(['출석 보상이 기다려요!', `${att.next}일차 보상 +${att.gold.toLocaleString()} G`]);
  if (claim > 0) lines.push([`받을 퀘스트 보상이 ${claim}개!`, '퀘스트 창에서 받아 가세요.']);
  if (today < goal) lines.push([MASCOT[0], `오늘 목표까지 ${fmtDuration(goal - today)} 남았어요!`]);
  else lines.push(['오늘 목표 달성!', '정말 멋져요. 더 강한 내가 되는 중!']);
  lines.push([MASCOT[0], MASCOT[1]], [MASCOT[2], `시련의 탑 ${nextFloor}층이 기다려요.`], [MASCOT[3], `연속 ${s.streak.current}일째 모험 중!`]);
  const line = lines[Math.floor(now / 7000) % lines.length];

  const cards: CardDef[] = [
    { id: 'study', art: 'study', title: '공부하기', sub: '성장과 지식의 시작', hot: today < goal, key: '2' },
    { id: 'battle', art: 'hunt', title: '사냥터', sub: '몬스터 사냥 · 골드', key: '4' },
    { id: 'tower', art: 'tower', title: '시련의 탑', sub: `${nextFloor}층에 도전`, key: '5' },
    { id: 'inventory', art: 'bag', title: '인벤토리', sub: '아이템 관리', key: '9' },
    { id: 'shop', art: 'shop', title: '상점', sub: '필요한 아이템 구매', key: '6' },
  ];
  const quick: { id: Screen; icon: string; tint: string; label: string; badge?: number }[] = [
    { id: 'gacha', icon: 'orb', tint: '#e599f7', label: '소환' },
    { id: 'pets', icon: 'pet_undine', tint: '#4dabf7', label: '펫' },
    { id: 'quests', icon: 'quest', tint: '#e9c46a', label: '퀘스트', badge: claim },
    { id: 'status', icon: 'person', tint: '#4dabf7', label: '상태' },
    { id: 'settings', icon: 'gear', tint: '#adb5bd', label: '설정' },
  ];

  const todaySub = Object.entries(todaySubjects(s)).sort((a, b) => b[1] - a[1]);
  const maxSub = Math.max(1, ...todaySub.map(([, v]) => v));
  const recent = s.study.slice(-5).reverse();
  return (
    <div className="home">
      <section className="lobby" aria-label="로비">
        <div className="lobby-scene">
          <LobbyScene heroSprite={heroSprite(s)} heroPalette={heroPalette(s)} aura={heroAura(s)} />
        </div>

        <Win className="lobby-stat">
          <div className="power-row">
            <PixelIcon icon="swords" tint="#ff8a6a" size={26} />
            <div className="col0">
              <span className="tiny power-label">전투력</span>
              <b className="power-num num">{fmtPower(power)}</b>
            </div>
          </div>
          <div className="lb-stats">
            <StatLine icon="heart" tint="#ff5a6e" name="체력" kind="hp" value={s.player.hp} max={d.maxHp} />
            <StatLine icon="potion" tint="#4dabf7" name="마나" kind="mp" value={s.player.mp} max={d.maxMp} />
            <StatLine icon="hourglass" tint="#3ddc84" name="오늘 목표" kind="st" value={Math.min(today, goal)} max={goal} text={today >= goal ? '★ 달성' : fmtClock(today)} />
          </div>
          <div className="lobby-rank tiny">
            <RankBadge rank={rank} /> <span style={{ color: rdef.color }}>{rdef.title}</span>
            {title && <span className="hero-title"> · 「{title}」</span>}
          </div>
        </Win>

        <Win className="lobby-quest" title="퀘스트" right={<button className="lb-link tiny" onClick={() => go('quests')}>전체 보기 ›</button>}>
          <button className="main-quest" onClick={() => go('tower')}>
            <span className="mq-tag tiny">메인</span>
            <span className="mq-body">
              <b className="mq-title">더 높은 곳을 향해</b>
              <span className="small">
                시련의 탑 {target}층에 도전하세요 <span className="num gold-t">({best}/{target})</span>
              </span>
              <Bar kind="boss" value={best} max={target} size="thin" />
            </span>
          </button>
          <div className="dq-head tiny">
            <span>일일 퀘스트</span>
            <span className="num">
              {doneDaily}/{dailies.length}
            </span>
          </div>
          <div className="dq-list">
            {dailies.slice(0, 5).map((q) => (
              <button key={q.def.id} className={`dq ${q.done ? 'done' : ''} ${q.done && !q.claimed ? 'claim' : ''}`} onClick={() => go('quests')} title={q.def.title}>
                <span className="dq-box" aria-hidden>
                  {q.done ? '✓' : ''}
                </span>
                <span className="grow small">{q.def.desc}</span>
                <span className="tiny num">
                  {Math.min(q.value, q.def.target)}/{q.def.target}
                </span>
              </button>
            ))}
          </div>
        </Win>

        <div className="lobby-banner" role="status">
          <HeroPortrait s={s} size={52} className="mascot" />
          <div className="banner-text">
            <b>{line[0]}</b>
            <span>{line[1]}</span>
          </div>
        </div>

        <div className="lobby-quick">
          {quick.map((q) => (
            <button key={q.id} className="quick-btn" onClick={() => go(q.id)} title={q.label}>
              <PixelIcon icon={q.icon} tint={q.tint} size={26} />
              <span className="tiny">{q.label}</span>
              {!!q.badge && <span className="badge">{q.badge}</span>}
            </button>
          ))}
        </div>

        <nav className="lobby-cards" aria-label="바로 가기">
          {cards.map((c) => (
            <MenuCard key={c.id} card={c} />
          ))}
        </nav>
      </section>

      <div className="home-more">
        <Win title="TODAY" sub="오늘의 기록">
          <div className="home-res">
            <div>
              <PixelIcon icon="hourglass" tint="#ffd8a8" size={20} />
              <span className="muted small">공부 시간</span>
              <b className="big num">{fmtClock(today)}</b>
              <span className="tiny muted">누적 {fmtDuration(totalSeconds(s))}</span>
            </div>
            <div>
              <PixelIcon icon="coin" tint="#ffcf4a" size={20} />
              <span className="muted small">오늘 번 골드</span>
              <b className="gold-t big">+{s.day.goldEarned.toLocaleString()}</b>
              <span className="tiny muted">연속 {s.streak.current}일 · 최장 {s.streak.longest}일</span>
            </div>
          </div>
          <div className="small muted" style={{ marginTop: 8 }}>
            오늘의 목표 {fmtDuration(goal)}
          </div>
          <Bar kind="st" value={Math.min(today, goal)} max={goal} label={today >= goal ? '★ 목표 달성' : `${Math.floor((today / goal) * 100)}%`} />
          <div className="row wrap" style={{ marginTop: 10 }}>
            <Btn size="sm" variant="ghost" onClick={rest}>
              <PixelIcon icon="heart" tint="#ff5a6e" size={14} /> 여관 휴식 ({cost.toLocaleString()} G)
            </Btn>
            <DayChangeBtn />
          </div>
          {nextStage && (
            <div className="tiny muted" style={{ marginTop: 8 }}>
              다음 해금 ({stageReqText(nextStage.id)}): <span className="gold-t">{nextStage.perks[0]}</span>
            </div>
          )}
        </Win>

        <AttendanceCard />

        <Win title="TODAY'S STUDY" sub="오늘의 과목">
          {todaySub.length === 0 ? (
            <div className="empty-state small">
              아직 오늘의 공부 기록이 없어요.
              <br />
              <Btn size="sm" variant="gold" onClick={() => go('study')} className="mt8">
                첫 기록 남기기
              </Btn>
            </div>
          ) : (
            <div className="subj-bars">
              {todaySub.map(([name, sec]) => (
                <div key={name} className="subj-bar">
                  <span className="nm">{name}</span>
                  <span className="track">
                    <span style={{ width: (sec / maxSub) * 100 + '%', background: s.subjects.find((x) => x.name === name)?.color }} />
                  </span>
                  <span className="tm num">{fmtDuration(sec)}</span>
                </div>
              ))}
            </div>
          )}
        </Win>

        <Win title="ADVENTURE LOG" sub="최근 기록">
          {recent.length === 0 ? (
            <div className="empty-state small">공부를 기록하면 모험 일지가 채워집니다.</div>
          ) : (
            <div className="col" style={{ gap: 4 }}>
              {recent.map((r) => (
                <div key={r.id} className="log-entry small">
                  <span className="dot" style={{ background: s.subjects.find((x) => x.name === r.subject)?.color }} />
                  <span className="grow">
                    <b>{r.subject}</b> {fmtDuration(r.seconds)}
                  </span>
                  <span className="tiny dim">
                    DAY {r.day} · +{r.exp} EXP
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="tiny muted" style={{ marginTop: 8 }}>
            처치 {s.stats.monstersDefeated} · 보스 {s.stats.bossesDefeated.length}종 · 최고 {best}F · 최장 연속 {s.streak.longest}일
          </div>
        </Win>

        <div className="tip-line small">
          <PixelIcon icon="star" tint="#ffd43b" size={14} /> TIP · {tip}
        </div>
      </div>
    </div>
  );
}

function StatLine(props: { icon: string; tint: string; name: string; kind: 'hp' | 'mp' | 'st'; value: number; max: number; text?: string }) {
  return (
    <div className="lb-stat">
      <PixelIcon icon={props.icon} tint={props.tint} size={18} />
      <span className="tiny lb-stat-name">{props.name}</span>
      <Bar kind={props.kind} value={props.value} max={props.max} label={props.text ?? `${Math.round(Math.min(props.value, props.max)).toLocaleString()} / ${props.max.toLocaleString()}`} />
    </div>
  );
}

function MenuCard({ card }: { card: CardDef }) {
  const img = useMemo(() => pixelImg(cardArtCanvas(card.art), 2), [card.art]);
  return (
    <button
      className={`lobby-card ${card.hot ? 'hot' : ''}`}
      onClick={() => {
        playSfx('select');
        go(card.id);
      }}
    >
      <span className="card-art">
        <img className="pixel" {...img} alt="" draggable={false} />
      </span>
      <span className="card-text">
        <b>{card.title}</b>
        <span className="tiny">{card.sub}</span>
      </span>
      <span className="card-key tiny" aria-hidden>
        {card.key}
      </span>
    </button>
  );
}

function fmtGold(n: number) {
  return n >= 1_000_000 ? (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1) + 'M' : n >= 10_000 ? Math.round(n / 1000) + 'K' : n.toLocaleString();
}

/** Daily attendance: a 7-day cycle of growing gold rewards (+ chests on days 3·5·7). */
function AttendanceCard() {
  const s = useGame();
  const st = attendanceStatus(s);
  const level = levelFromExp(s.player.totalExp);
  return (
    <Win title="ATTENDANCE" sub="출석 보상" color={st.canClaim ? 'gold' : undefined} right={<span className="chip">누적 {s.attendance.total}일</span>}>
      <div className="attend-row">
        {ATTENDANCE_CYCLE.map((_, i) => {
          const k = i + 1;
          const done = k <= st.done || (st.claimedToday && k <= st.next);
          const next = st.canClaim && k === st.next;
          return (
            <div key={k} className={`attend-cell ${done ? 'done' : ''} ${next ? 'next' : ''} ${k === 7 ? 'big' : ''}`}>
              <span className="attend-day">{k}일</span>
              <PixelIcon icon={ATTENDANCE_ITEMS[k] ? 'chest' : 'coin'} tint={ATTENDANCE_ITEMS[k] === 'chest_gold' ? '#ffd43b' : ATTENDANCE_ITEMS[k] === 'chest_silver' ? '#dee2e6' : ATTENDANCE_ITEMS[k] ? '#e8590c' : '#ffcf4a'} size={18} />
              <span className="attend-g">{fmtGold(attendanceGold(level, k))}</span>
              {done && <span className="attend-check">✓</span>}
            </div>
          );
        })}
      </div>
      <Btn block variant={st.canClaim ? 'gold' : 'ghost'} disabled={!st.canClaim} onClick={() => act((d, c) => claimAttendance(d, c))} sfx={null}>
        {st.canClaim ? `${st.next}일차 출석 보상 받기 · +${st.gold.toLocaleString()} G` : '오늘 출석 완료 — 새 RPG 하루에 다시 받아요'}
      </Btn>
      <div className="tiny dim" style={{ marginTop: 4 }}>
        RPG 하루마다 1번. 이어서 받으면 보상이 커지고, 3·5·7일차엔 보물상자! 하루를 건너뛰면 1일차부터 다시 시작해요.
      </div>
    </Win>
  );
}

/** "날짜 넘기기" with the remaining cooldown (the date changes right away, then 18h). */
function DayChangeBtn() {
  const s = useGame();
  useNow(30000); // re-render every 30 s for the countdown
  const wait = msUntilNextDay(s, Date.now());
  const m = Math.ceil(wait / 60000);
  return (
    <Btn size="sm" variant={wait > 0 ? 'ghost' : 'purple'} onClick={() => setUI({ dayFlow: 'summary' })} title="오늘의 결산 · 날짜 넘기기">
      <PixelIcon icon="sun" tint="#ffcf4a" size={14} /> {wait > 0 ? `날짜 넘기기 (${Math.floor(m / 60)}시간 ${m % 60}분 후)` : '날짜 넘기기'}
    </Btn>
  );
}
