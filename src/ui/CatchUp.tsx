import { CATCHUP_END, CATCHUP_END_DEPTH, catchUpStatus } from '../game/catchup';
import type { CatchUpStatus } from '../game/catchup';
import { useGame } from '../store/store';
import { go } from './uiStore';

const x = (n: number) => `×${n.toLocaleString()}`;

/** What the bonus covers, what decides it and what lowers it next — for tooltips. */
export function catchUpText(st: CatchUpStatus) {
  const lines = [
    `초보 성장 보너스 ${x(st.mult)} — 전투·탑·황금 광산·공부·퀘스트·출석·자동사냥·레벨업으로 버는 골드에 붙어요. (판매·환불·보물상자는 제외)`,
    `탑 최고 ${st.floor}층 → ${x(st.towerMult)} · 황금 광산 최심 지하 ${st.depth}층 → ${x(st.mineMult)} — 둘 중 더 많이 진행한 쪽(작은 배율)으로 정해져요.`,
    `진행할수록 조금씩 줄어들어요(수입이 느는 것보다 빨리 줄지 않아서, 더 올라가도 버는 골드가 줄지 않아요).`,
  ];
  const next: string[] = [];
  if (st.nextTower && st.nextTower.mult < st.mult) next.push(`탑 ${st.nextTower.at}층 ${x(st.nextTower.mult)}`);
  if (st.nextMine && st.nextMine.mult < st.mult) next.push(`광산 지하 ${st.nextMine.at}층 클리어 ${x(st.nextMine.mult)}`);
  if (next.length) lines.push(`다음: ${next.join(' 또는 ')} (탑 ${CATCHUP_END}층 또는 광산 지하 ${CATCHUP_END_DEPTH}층부터는 보너스 없음)`);
  return lines.join('\n');
}

/** HUD pill shown while the beginner catch-up bonus is active. */
export function CatchUpPill() {
  const s = useGame();
  const st = catchUpStatus(s);
  if (st.mult <= 1) return null;
  return (
    <button className="hud-pill catchup" title={catchUpText(st)} onClick={() => go('status')}>
      초보 {x(st.mult)}
    </button>
  );
}

/** One line for the status screen. */
export function CatchUpLine() {
  const s = useGame();
  const st = catchUpStatus(s);
  return (
    <span title={catchUpText(st)}>
      초보 성장 보너스{' '}
      {st.mult > 1 ? (
        <>
          <b className="green-t">골드 {x(st.mult)}</b> <span className="muted">(탑 {st.floor}층 · 광산 지하 {st.depth}층 기준)</span>
        </>
      ) : (
        <span className="muted">
          없음 (탑 {CATCHUP_END}층 또는 광산 지하 {CATCHUP_END_DEPTH}층 달성)
        </span>
      )}
    </span>
  );
}
