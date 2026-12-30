// 메뉴 아이콘 — 의존성 없이 직접 그린 선 아이콘(11-06 · 24 칸 · 색 = 글자색). 이름 없이 혼자 쓰지 않는다 —
// Guides · Tech 처럼 추상적인 메뉴는 아이콘만으로 안 갈린다(레일 · 막대는 늘 이름을 아래에).
import type { ReactNode } from 'react';
import type { IconName } from './menu';

export type GlyphName = IconName | 'refresh' | 'more' | 'start';

const GLYPHS: Record<GlyphName, ReactNode> = {
  kanban: (
    <>
      <rect x="3" y="4" width="5" height="16" rx="1" />
      <rect x="9.5" y="4" width="5" height="11" rx="1" />
      <rect x="16" y="4" width="5" height="14" rx="1" />
    </>
  ),
  flow: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="12" cy="18" r="2.5" />
      <path d="M8.5 6h7M7.1 8.2l3.8 7.6M16.9 8.2l-3.8 7.6" />
    </>
  ),
  // Scenarios — a screen that plays
  scenarios: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="m10 9 5 3-5 3z" />
    </>
  ),
  explorer: (
    <>
      <rect x="3" y="3" width="7" height="4" rx="1" />
      <path d="M6.5 7v10M6.5 11H10M6.5 17H10" />
      <rect x="10" y="9" width="10" height="4" rx="1" />
      <rect x="10" y="15" width="10" height="4" rx="1" />
    </>
  ),
  reports: (
    <>
      <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </>
  ),
  files: <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
  guides: <path d="M12 3v18M12 5h6l2 2.5-2 2.5h-6M12 12H6l-2 2.5 2 2.5h6" />,
  machines: (
    <>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M8 7.5h.01M8 16.5h.01" />
    </>
  ),
  tech: <path d="M12 4 4 8l8 4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  tools: <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />,
  // 관리 — 계기판(눈금 · 바늘)
  admin: (
    <>
      <path d="M4.5 17a8 8 0 1 1 15 0" />
      <path d="M12 13l3.5-3.5M7 13.5h.01M17 13.5h.01M12 8h.01" />
    </>
  ),
  // News — a megaphone
  news: (
    <>
      <path d="M4 9.5v5h3.2l8.3 4.3V5.2L7.2 9.5z" />
      <path d="M18.5 9.2a4 4 0 0 1 0 5.6M7.5 14.8l1.3 4.7h2.3l-1.2-3.6" />
    </>
  ),
  devices: (
    <>
      <rect x="2" y="5" width="13" height="9" rx="1" />
      <path d="M6 18h5M8.5 14v4" />
      <rect x="17" y="8" width="5" height="11" rx="1" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.3-4.3" />
    </>
  ),
  refresh: <path d="M19 12a7 7 0 1 1-2.05-4.95M17 3v4h-4" />,
  // 시작하기 체크리스트(위 막대 단추 · start/GettingStarted.tsx) — 체크 셋 + 줄 셋
  start: <path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </>
  ),
};

export function NavIcon({ name, className = 'w-5 h-5' }: { name: GlyphName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {GLYPHS[name]}
    </svg>
  );
}
