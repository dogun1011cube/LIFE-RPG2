import { getRank, nextRank, stageReqText } from '../../data/ranks';
import { GameError, spendGold, fullHeal, sfx, toast } from '../../game/core';
import { goalSeconds, msUntilNextDay } from '../../game/day';
import { currentRank, deriveStats, levelProgress, unlockStage } from '../../game/progression';
import { allQuestStatus } from '../../game/quests';
import { ATTENDANCE_CYCLE, ATTENDANCE_ITEMS, attendanceGold, attendanceStatus, claimAttendance } from '../../game/attendance';
import { levelFromExp } from '../../game/progression';
import { fmtClock, fmtDuration, todaySeconds, todaySubjects, totalSeconds } from '../../game/study';
import { floorInfo } from '../../game/tower';
import { act, useGame } from '../../store/store';
import { Bar, Btn, PixelIcon, RankBadge, Ticker, useNow, Win } from '../components';
import { heroAura, heroPalette, heroSprite, heroTitle } from '../heroLook';
import { Stage } from '../Stage';
import { go, setUI } from '../uiStore';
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

export function Home() {
  const s = useGame();
  const d = deriveStats(s);
  const lp = levelProgress(s.player.totalExp);
  const rank = currentRank(s);
  const rdef = getRank(rank);
  const nextStage = nextRank(unlockStage(s));
  const today = todaySeconds(s);
  const goal = goalSeconds(s);
  const nextFloor = Math.max(1, s.tower.highestCleared + 1);
  const nf = floorInfo(nextFloor);
  const dailies = allQuestStatus(s).filter((q) => q.def.kind === 'daily');
  const doneDaily = dailies.filter((q) => q.done).length;
  const tip = TIPS[(s.day.number + Math.floor(Date.now() / 60000)) % TIPS.length];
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

  const todaySub = Object.entries(todaySubjects(s)).sort((a, b) => b[1] - a[1]);
  const maxSub = Math.max(1, ...todaySub.map(([, v]) => v));
  const recent = s.study.slice(-5).reverse();
  return (
    <div className="home">
      <div className="home-left">
      <Win className="home-stage" color="gold">
        <Stage bg="town" heroSprite={heroSprite(s)} heroPalette={heroPalette(s)} aura={heroAura(s)} monster={s.tower.highestCleared < 1 ? 'slime_green' : null} />
        <div className="stage-overlay">
          <div className="stage-name">
            <RankBadge rank={rank} size="lg" />
            <div>
              {title && <div className="hero-title">「{title}」</div>}
              <div className="hero-name">{s.player.name}</div>
              <div className="small">
                <span className="gold-t">Lv {lp.level}</span> · <span style={{ color: rdef.color }}>{rdef.title}</span>
              </div>
            </div>
          </div>
          <div className="stage-day">
            <div className="tiny muted">CURRENT RPG DAY</div>
            <div className="big gold-t shadow-t">DAY {s.day.number}</div>
            <div className="tiny">활동 중 · 연속 {s.streak.current}일</div>
          </div>
        </div>
        <div className="stage-actions">
          <Btn variant="gold" size="lg" onClick={() => go('study')} sfx="confirm">
            <PixelIcon icon="book" tint="#2a1a00" size={20} /> RECORD STUDY
          </Btn>
          <Btn variant="purple" size="lg" onClick={() => go('tower')}>
            <PixelIcon icon="tower" tint="#e5dbff" size={20} /> {nextFloor}층 도전
          </Btn>
          <Btn variant="red" size="lg" onClick={() => go('battle')}>
            <PixelIcon icon="swords" tint="#fff" size={20} /> 사냥
          </Btn>
        </div>
      </Win>
      <div className="home-lower">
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
            처치 {s.stats.monstersDefeated} · 보스 {s.stats.bossesDefeated.length}종 · 최고 {s.tower.highestCleared}F · 최장 연속 {s.streak.longest}일
          </div>
        </Win>
      </div>
      </div>

      <div className="home-side">
        <Win title="STATUS" sub="상태">
          <div className="col">
            <Bar kind="hp" value={s.player.hp} max={d.maxHp} label={`HP ${s.player.hp} / ${d.maxHp}`} size="tall" />
            <Bar kind="mp" value={s.player.mp} max={d.maxMp} label={`MP ${s.player.mp} / ${d.maxMp}`} size="tall" />
            <Bar kind="exp" value={lp.into} max={lp.need} label={`EXP ${lp.into} / ${lp.need} (${Math.floor(lp.pct * 100)}%)`} size="tall" />
          </div>
          <div className="home-res">
            <div>
              <PixelIcon icon="coin" tint="#ffcf4a" size={20} />
              <span className="muted small">GOLD</span>
              <b className="gold-t big">
                <Ticker value={s.player.gold} />
              </b>
              <span className="tiny muted">오늘 +{s.day.goldEarned.toLocaleString()}</span>
            </div>
            <div>
              <PixelIcon icon="hourglass" tint="#ffd8a8" size={20} />
              <span className="muted small">TODAY</span>
              <b className="big num">{fmtClock(today)}</b>
              <span className="tiny muted">누적 {fmtDuration(totalSeconds(s))}</span>
            </div>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            오늘의 목표 {fmtDuration(goal)}
          </div>
          <Bar kind="st" value={Math.min(today, goal)} max={goal} label={today >= goal ? '★ 목표 달성' : `${Math.floor((today / goal) * 100)}%`} />
          <div className="row" style={{ marginTop: 10 }}>
            <Btn size="sm" variant="ghost" onClick={rest}>
              <PixelIcon icon="heart" tint="#ff5a6e" size={14} /> 여관 휴식 ({cost.toLocaleString()} G)
            </Btn>
            <DayChangeBtn />
          </div>
        </Win>

        <AttendanceCard />

        <Win title="TOWER" sub="시련의 탑" right={<span className="chip">최고 {s.tower.highestCleared}F</span>}>
          <div className="row">
            <div className="grow">
              <div className="small muted">다음 목표</div>
              <div className="gold-t">{nf.name}</div>
              <div className="tiny muted">{nf.zone} · 몬스터 Lv {nf.level}</div>
            </div>
            <Btn size="sm" variant="purple" onClick={() => go('tower')}>
              입장
            </Btn>
          </div>
          <Bar kind="boss" value={s.tower.highestCleared} max={100} size="thin" className="mt8" />
          <div className="tiny dim" style={{ marginTop: 4 }}>
            정상까지 {Math.max(0, 100 - s.tower.highestCleared)}층
          </div>
        </Win>

        <Win title="DAILY" sub={`일일 퀘스트 ${doneDaily}/${dailies.length}`} right={<Btn size="sm" variant="ghost" onClick={() => go('quests')}>보기</Btn>}>
          <div className="col" style={{ gap: 6 }}>
            {dailies.slice(0, 4).map((q) => (
              <div key={q.def.id} className={`mini-quest ${q.done ? 'done' : ''}`}>
                <span className="grow small">{q.def.desc}</span>
                <span className="tiny num muted">
                  {Math.min(q.value, q.def.target)}/{q.def.target}
                </span>
              </div>
            ))}
          </div>
          {nextStage && (
            <div className="tiny muted" style={{ marginTop: 8 }}>
              다음 해금 ({stageReqText(nextStage.id)}): <span className="gold-t">{nextStage.perks[0]}</span>
            </div>
          )}
        </Win>
        <div className="tip-line small">
          <PixelIcon icon="star" tint="#ffd43b" size={14} /> TIP · {tip}
        </div>
      </div>
    </div>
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
