import React, { useEffect, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { currentRank, deriveStats, levelProgress } from '../game/progression';
import { claimableCount } from '../game/quests';
import { fmtClock, todaySeconds } from '../game/study';
import { act, onSaved, useGame } from '../store/store';
import { Bar, HeroPortrait, PixelIcon, RankBadge, Ticker, useNow } from './components';
import { DayFlow } from './DayFlow';
import { askCancelReward, BigOverlays, ConfirmHost, RealRewardWatcher, Toasts } from './overlays';
import { BattleMenu } from './screens/BattleMenu';
import { BattleView } from './screens/BattleView';
import { Pets } from './screens/Pets';
import { Admin } from './screens/Admin';
import { getOnline, isAdmin, useOnline } from '../online/session';
import { Gacha } from './screens/Gacha';
import { Home } from './screens/Home';
import { Inventory } from './screens/Inventory';
import { Quests } from './screens/Quests';
import { Settings } from './screens/Settings';
import { Shop } from './screens/Shop';
import { Status } from './screens/Status';
import { Study } from './screens/Study';
import { Tower } from './screens/Tower';
import type { Screen } from './uiStore';
import { UidChip } from './online/AccountUI';
import { AutoHuntPill } from './AutoHunt';
import { CatchUpPill } from './CatchUp';
import { go, setUI, useUI } from './uiStore';
import { DIAMOND_RATE } from '../data/gems';

export const NAV: { id: Screen; en: string; ko: string; icon: string; tint: string }[] = [
  { id: 'home', en: 'HOME', ko: '홈', icon: 'home', tint: '#ffd43b' },
  { id: 'study', en: 'STUDY', ko: '공부', icon: 'book', tint: '#3ddc84' },
  { id: 'status', en: 'STATUS', ko: '상태', icon: 'person', tint: '#4dabf7' },
  { id: 'battle', en: 'BATTLE', ko: '전투', icon: 'swords', tint: '#ff6b6b' },
  { id: 'tower', en: 'TOWER', ko: '탑', icon: 'tower', tint: '#9b6bff' },
  { id: 'shop', en: 'SHOP', ko: '상점', icon: 'coin', tint: '#ffcf4a' },
  { id: 'gacha', en: 'GACHA', ko: '소환', icon: 'orb', tint: '#e599f7' },
  { id: 'pets', en: 'PETS', ko: '펫', icon: 'pet_undine', tint: '#4dabf7' },
  { id: 'inventory', en: 'INVENTORY', ko: '가방', icon: 'bag', tint: '#c8935a' },
  { id: 'quests', en: 'QUESTS', ko: '퀘스트', icon: 'quest', tint: '#e9c46a' },
  { id: 'settings', en: 'SETTINGS', ko: '설정', icon: 'gear', tint: '#adb5bd' },
  { id: 'admin', en: 'ADMIN', ko: '관리자', icon: 'crown', tint: '#ff4d6d' },
];

/** Nav entries for the current player (ADMIN only for the administrator account). */
function navFor(admin: boolean) {
  return NAV.filter((n) => n.id !== 'admin' || admin);
}

const SCREENS: Record<Screen, () => React.ReactElement> = {
  home: Home,
  study: Study,
  status: Status,
  battle: BattleMenu,
  tower: Tower,
  shop: Shop,
  gacha: Gacha,
  pets: Pets,
  inventory: Inventory,
  quests: Quests,
  settings: Settings,
  admin: Admin,
};

export function Game() {
  const ui = useUI();
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('lifeRPG3.screen') as Screen | null;
      if (saved && SCREENS[saved]) setUI({ screen: saved });
    } catch {
      /* ignore */
    }
  }, []);
  // keyboard shortcuts 1..0
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ui.battle || ui.confirm || ui.dayFlow) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const idx = '1234567890'.indexOf(e.key);
      const nav = navFor(isAdmin(getOnline()));
      if (idx >= 0 && nav[idx]) {
        playSfx('select');
        go(nav[idx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui.battle, ui.confirm, ui.dayFlow]);

  const Cur = SCREENS[ui.screen];
  return (
    <div className={`game ${ui.battle ? 'in-battle' : ''}`}>
      <Hud />
      <Nav />
      <main className="main" key={ui.transition}>
        <div className="screen-anim">
          <Cur />
        </div>
      </main>
      {ui.battle && <BattleView key={ui.battle.waves[0].uid} setup={ui.battle} />}
      <DayFlow />
      <BigOverlays />
      <RealRewardWatcher />
      <ConfirmHost />
      <Toasts />
    </div>
  );
}

function Hud() {
  const s = useGame();
  const d = deriveStats(s);
  const lp = levelProgress(s.player.totalExp);
  const rank = currentRank(s);
  const now = useNow(1000);
  const [saved, setSaved] = useState(0);
  useEffect(() => onSaved((t) => setSaved(t)), []);
  const today = todaySeconds(s);
  const rr = s.realReward && s.realReward.until > now ? s.realReward : null;
  const timerRunning = s.timer?.startedAt;
  return (
    <header className="hud">
      <div className="hud-logo" onClick={() => go('home')} role="button" tabIndex={0}>
        <span className="l1">LIFE</span>
        <span className="l2">RPG</span>
      </div>
      <button className="hud-portrait" onClick={() => go('status')} title="상태 보기">
        <HeroPortrait s={s} size={46} />
        <span className="hud-rank">
          <RankBadge rank={rank} />
        </span>
      </button>
      <div className="hud-char">
        <div className="hud-lvrow">
          <b className="hud-lv">Lv. {lp.level}</b>
          <span className="hud-name">{s.player.name}</span>
        </div>
        <Bar kind="exp" value={lp.into} max={lp.need} size="thin" label={`${Math.floor(lp.pct * 100)}%`} className="hud-exp" />
        <div className="row hud-hpmp">
          <Bar kind="hp" value={s.player.hp} max={d.maxHp} size="thin" className="grow" />
          <Bar kind="mp" value={s.player.mp} max={d.maxMp} size="thin" className="grow" />
        </div>
      </div>
      <button className="hud-day" onClick={() => setUI({ dayFlow: 'summary' })} title="오늘의 결산 · 날짜 넘기기">
        <PixelIcon icon="sun" tint="#ffcf4a" size={20} />
        <span className="col0">
          <b>{s.day.number}일차</b>
          <span className="tiny">오늘 {fmtClock(today)}</span>
        </span>
      </button>
      <div className="hud-res">
        <UidChip />
        <AutoHuntPill />
        <button className="hud-pill gold" title="골드 (상점)" onClick={() => go('shop')}>
          <PixelIcon icon="coin" tint="#ffcf4a" size={18} />
          <Ticker value={s.player.gold} />
          <span className="plus" aria-hidden>+</span>
        </button>
        <CatchUpPill />
        <button className="hud-pill gem" title="에메랄드 (상점 → EMERALD에서 골드로 환전)" onClick={() => go('shop')}>
          <PixelIcon icon="emerald" tint="#34d27b" size={16} />
          <span className="num">{s.player.gems.toLocaleString()}</span>
          <span className="plus" aria-hidden>+</span>
        </button>
        <button className="hud-pill diamond" title={`다이아몬드 (상점 → EMERALD에서 에메랄드 ${DIAMOND_RATE.toLocaleString()}개로 교환 · 사용처는 곧 추가)`} onClick={() => go('shop')}>
          <PixelIcon icon="diamond" tint="#c5f6fa" size={16} />
          <span className="num">{(s.player.diamonds || 0).toLocaleString()}</span>
          <span className="plus" aria-hidden>+</span>
        </button>
        {timerRunning && (
          <button className="hud-pill timer" onClick={() => go('study')} title="공부 타이머 진행 중">
            <span className="rec" /> REC
          </button>
        )}
        {rr && (
          <button
            className="hud-pill reward"
            title="현실 보상 타이머 (클릭해서 일찍 끝내기)"
            onClick={async () => {
              if (await askCancelReward())
                act((d) => {
                  d.realReward = null;
                });
            }}
          >
            <PixelIcon icon="ticket" tint="#ff8787" size={18} />
            {rr.name} {fmtClock((rr.until - now) / 1000).slice(3)}
          </button>
        )}
        <span className={`save-dot ${now - saved < 1500 ? 'on' : ''}`} title="자동 저장">
          SAVED
        </span>
      </div>
    </header>
  );
}

function Nav() {
  const ui = useUI();
  const s = useGame();
  const claim = claimableCount(s);
  const online = useOnline();
  return (
    <nav className="nav win" aria-label="메인 메뉴">
      {navFor(isAdmin(online)).map((n, i) => (
        <button
          key={n.id}
          className={`nav-item ${ui.screen === n.id ? 'on' : ''}`}
          onClick={() => {
            playSfx('select');
            go(n.id);
          }}
          aria-current={ui.screen === n.id ? 'page' : undefined}
        >
          <span className="cursor-slot">{ui.screen === n.id && <span className="cursor-arrow" />}</span>
          <PixelIcon icon={n.icon} tint={n.tint} size={22} />
          <span className="nav-label">
            <b>{n.en}</b>
            <span className="tiny">{n.ko}</span>
          </span>
          {n.id === 'quests' && claim > 0 && <span className="badge">{claim}</span>}
          {i < 10 && <span className="nav-key tiny dim">{(i + 1) % 10}</span>}
        </button>
      ))}
    </nav>
  );
}
