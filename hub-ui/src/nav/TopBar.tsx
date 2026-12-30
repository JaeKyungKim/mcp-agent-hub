// 위 막대 — 위치(허브 / 범위 / 화면) · 오류 · 화면 단추 · 찾기(Ctrl K) · 계정.
// 범위: 허브 전체 화면(menu.ts isHubWide)은 "허브 전체" · 워크스페이스 고르기는 Flow · Kanban · Scenarios 만(scope 칸) — 다른 워크스페이스 화면은
// 화면 안에서 고른다(모든 화면 공통 워크스페이스는 다음 단계). 폰에서 계정은 더보기 안(MobileBar).
// 규격(11-14 기획 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md — 구성은 그대로): 높이 44px · 컨트롤 26px(frame/frameStyle.ts) ·
//   브랜드 · 화면 이름만 흰색(화면 이름 = 화면의 유일한 h1) · 960px 이하 = 세션 시간 · 단축키 힌트 숨김(Workspace 글자는 App 의 범위 칸) ·
//   720px 이하 = 계정(사용자 칩 · 로그아웃 — 폰은 더보기 안) 숨김.
import type { ReactNode } from 'react';
import { hashForTab, isHubWide, navItem, type Tab } from './menu';
import { NavIcon } from './icons';
import { LangToggle } from './LangToggle';
import { CONTROL, FRAME_FOCUS } from '../frame/frameStyle';
import { t } from '../i18n';

export function TopBar({
  tab,
  error,
  scope,
  actions,
  account,
  session,
  bannerToggle,
  start,
}: {
  tab: Tab;
  error: string | null;
  /** 범위 칸 — 워크스페이스 고르기(Flow · Kanban · Scenarios) */
  scope?: ReactNode;
  /** 오른쪽 화면 단추 — 지금은 Flow 의 새로고침 */
  actions?: ReactNode;
  account?: ReactNode;
  /** 로그인 남은 시간(11-07 F2) — 960px 이하에서 숨긴다(11-14 기획 · 끝 5분 전 창은 폭과 무관하게 뜬다) */
  session?: ReactNode;
  /** 브랜드 배너 접기 단추(결정 ① "접기" 일 때만 · frame/BrandBanner.tsx) */
  bannerToggle?: ReactNode;
  /** "시작하기" 단추(12-01 · start/GettingStarted.tsx — 탭이 아니라 체크리스트 창 · 폰에서도 보인다) */
  start?: ReactNode;
}) {
  const hubWide = isHubWide(tab);
  const L = t().nav;
  return (
    <header className="flex items-center gap-3 h-11 px-3 md:px-4 bg-frame-base border-b border-frame-line flex-shrink-0 min-w-0">
      <a
        href={hashForTab('flow')}
        className={`hidden md:inline text-[15px] leading-5 font-bold text-frame-strong whitespace-nowrap rounded-sm ${FRAME_FOCUS}`}
      >
        MCP Agent Hub
      </a>
      {bannerToggle}
      <span className="hidden md:inline text-frame-subtle" aria-hidden="true">/</span>
      {hubWide ? (
        <>
          <span className={`${CONTROL} px-2 rounded-sm bg-frame-raised text-frame-secondary`}>{L.group.hub}</span>
          <span className="text-frame-subtle" aria-hidden="true">/</span>
        </>
      ) : scope ? (
        <>
          {scope}
          <span className="text-frame-subtle" aria-hidden="true">/</span>
        </>
      ) : null}
      <h1 className="text-[15px] leading-5 font-semibold text-frame-strong whitespace-nowrap">{navItem(tab).label}</h1>

      <div className="ml-auto flex items-center gap-2 min-w-0">
        {error && <span className="text-xs text-red-400 bg-red-900/40 px-2 py-1 rounded truncate">{error}</span>}
        {actions}
        {session && <span className="hidden over960:inline-flex">{session}</span>}
        {start}
        <LangToggle />
        <a
          href={hashForTab('search')}
          aria-current={tab === 'search' ? 'page' : undefined}
          aria-label={L.searchTitle}
          title={L.searchTitle}
          className={`${CONTROL} gap-2 px-2 sm:px-3 rounded-md border border-control-line ${
            tab === 'search' ? 'text-frame-strong bg-frame-raised' : 'text-frame-secondary hover:text-frame-strong hover:bg-frame-raised'
          }`}
        >
          <NavIcon name="search" className="w-4 h-4 text-frame-muted" />
          <span className="hidden sm:inline">{L.search}</span>
          <kbd className="hidden over960:inline font-sans text-xs text-frame-muted">Ctrl K</kbd>
        </a>
        {account && <div className="hidden over720:flex items-center">{account}</div>}
      </div>
    </header>
  );
}
