import { useEffect, useState } from 'react';
import { getItem } from '../data/items';
import type { IdleClaim } from '../game/idle';
import { claimIdle, IDLE, idleRates, idleStatus, startIdle } from '../game/idle';
import { act, useGame } from '../store/store';
import { Bar, Btn, HeroSprite, ItemIcon, MonsterSprite, PixelIcon, RarityText } from './components';
import { go } from './uiStore';

/** Re-renders every `ms` so the counters tick. */
export function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const hm = (min: number) => `${Math.floor(min / 60)}시간 ${Math.floor(min % 60)}분`;

/** Training ground auto-hunt panel. */
export function AutoHuntPanel() {
  const s = useGame();
  const now = useNow(1000);
  const st = idleStatus(s, now);
  const r = idleRates(s);
  const [last, setLast] = useState<IdleClaim | null>(null);
  const claim = (stop: boolean) => {
    const res = act((d, c) => claimIdle(d, c, stop));
    if (res.ok) setLast(res.value);
  };
  return (
    <div className="autohunt">
      <div className="win-title" style={{ marginBottom: 4 }}>
        AUTO HUNT <span className="sub">자동사냥</span>
      </div>
      <div className={`autohunt-stage ${st.active ? 'on' : ''}`}>
        <span className="ah-hero">
          <HeroSprite state={s} scale={3} />
        </span>
        <span className="ah-slash">{st.active ? '⚔' : ''}</span>
        <span className="ah-mon">
          <MonsterSprite id="slime_green" scale={3} />
        </span>
        {st.active && <span className="ah-float gold-t">+G</span>}
      </div>
      {st.active ? (
        <>
          <div className="row between small">
            <span>
              사냥 시간 <b>{hm(st.minutes)}</b> / {IDLE.maxHours}시간
            </span>
            {st.capped && <span className="red-t tiny">가득 참! 수령하세요</span>}
          </div>
          <Bar kind={st.capped ? 'hp' : 'exp'} size="thin" value={st.minutes} max={IDLE.maxHours * 60} />
          <div className="autohunt-loot">
            <span>
              <PixelIcon icon="coin" tint="#ffcf4a" size={14} /> <b className="gold-t">+{st.gold.toLocaleString()} G</b>
            </span>
            <span>
              EXP <b className="purple-t">+{st.exp}</b>
            </span>
            <span>
              아이템 판정 <b>{st.dropRolls}</b>회
            </span>
          </div>
          <div className="row wrap">
            <Btn variant="gold" disabled={st.minutes < 1} onClick={() => claim(false)}>
              수령하기
            </Btn>
            <Btn variant="ghost" size="sm" onClick={() => claim(true)}>
              수령하고 중지
            </Btn>
          </div>
        </>
      ) : (
        <Btn variant="green" block onClick={() => act((d, c) => startIdle(d, c))}>
          자동사냥 시작
        </Btn>
      )}
      {last && (last.gold > 0 || last.items.length > 0) && (
        <div className="autohunt-last tiny">
          지난 수령: +{last.gold.toLocaleString()} G · EXP +{last.exp}
          {last.items.map((id, i) => (
            <span key={i} className="row" style={{ gap: 3, display: 'inline-flex', marginLeft: 6 }}>
              <ItemIcon item={id} size={14} />
              <RarityText rarity={getItem(id).rarity}>{getItem(id).name}</RarityText>
            </span>
          ))}
        </div>
      )}
      <div className="tiny dim" style={{ marginTop: 4 }}>
        분당 약 {r.goldPerMin.toLocaleString()} G · EXP {r.expPerMin.toFixed(2)} (레벨이 오를수록 증가) · {IDLE.dropEveryMin}분마다 아이템 판정 · 최대 {IDLE.maxHours}시간까지 쌓이고, 게임을 꺼도 계속돼요. (능력치 훈련·연속 기록은 공부로만 얻어요)
      </div>
    </div>
  );
}

/** HUD pill shown while auto-hunting. */
export function AutoHuntPill() {
  const s = useGame();
  const now = useNow(30000);
  const st = idleStatus(s, now);
  if (!st.active) return null;
  return (
    <button className={`hud-pill autohunt-pill ${st.capped ? 'full' : ''}`} onClick={() => go('battle')} title={`자동사냥 ${hm(st.minutes)} — 훈련장에서 수령`}>
      ⚔ +{st.gold.toLocaleString()} G
    </button>
  );
}
