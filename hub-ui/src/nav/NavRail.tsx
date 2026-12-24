// 왼쪽 레일(넓은 화면 · md 이상) — 묶음 = 화면 범위(menu.ts ④) · 항목은 링크(`#/<탭>`) — 가운데 클릭 = 새 탭(리포트 둘을 나란히).
// 메뉴가 늘면 위 두 묶음만 세로로 넘친다(스크롤) — 아래 고정(접속 기기)은 늘 보인다.
import { GROUP_CAPTION, hashForTab, navGroup, type NavItem, type Tab } from './menu';
import { NavIcon } from './icons';
import { t } from '../i18n';
import { useHubStore } from '../store/useHubStore';

/** 접속 기기 배지 — 승인을 기다리는 새 브라우저 · 짝짓기 요청 수 + 열린 경고판 알림 수(useAuthWaiting · App 이 더해 넘긴다) */
export function WaitingBadge({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null;
  const L = t().nav;
  return (
    <span
      className={`px-1.5 rounded-full bg-amber-500 text-black font-semibold text-[10px] leading-4 ${className}`}
      title={L.waitingTitle}
    >
      <span className="sr-only">{L.waitingSr}</span>
      {count}
    </span>
  );
}

/** Kanban badge — cards in review in the selected workspace (a person's turn) · same pill as the devices badge, its own words */
export function ReviewBadge({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null;
  const L = t().nav;
  return (
    <span className={`px-1.5 rounded-full bg-amber-500 text-black font-semibold text-[10px] leading-4 ${className}`} title={L.reviewTitle}>
      <span className="sr-only">{L.reviewSr}</span>
      {count}
    </span>
  );
}

/** News the browser has not shown yet — a white dot: amber is for what a person has to do, blue for the current place */
export function NewsDot({ className = '' }: { className?: string }) {
  const L = t().nav;
  return (
    <span className={`w-2 h-2 rounded-full bg-frame-strong ring-2 ring-frame-base ${className}`} title={L.newsDot} data-news-dot="">
      <span className="sr-only">{L.newsDot}</span>
    </span>
  );
}

type Layout = 'rail' | 'bar' | 'sheet';

const SHAPE: Record<Layout, string> = {
  rail: 'relative flex flex-col items-center gap-0.5 mx-1 py-1.5 rounded',
  bar: 'relative flex flex-col items-center gap-0.5 py-1.5',
  sheet: 'relative flex items-center gap-3 px-4 py-2.5',
};

export function NavLink({
  item,
  active,
  waiting = 0,
  layout,
  onSelect,
}: {
  item: NavItem;
  active: boolean;
  waiting?: number;
  layout: Layout;
  onSelect?: () => void;
}) {
  const tone = active ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-800/60';
  const review = useHubStore((s) => s.kanbanReview);
  const unseen = useHubStore((s) => s.newsUnseen);
  return (
    <a
      href={hashForTab(item.tab)}
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
      className={`${SHAPE[layout]} ${tone} focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500`}
    >
      <NavIcon name={item.icon} className={`w-5 h-5 flex-shrink-0 ${active ? 'text-blue-400' : ''}`} />
      <span className={layout === 'sheet' ? 'text-sm' : 'text-[11px] leading-tight text-center'}>{item.label}</span>
      <WaitingBadge
        count={item.tab === 'devices' ? waiting : 0}
        className={layout === 'sheet' ? 'ml-auto' : 'absolute top-0.5 right-1'}
      />
      <ReviewBadge count={item.tab === 'kanban' ? review : 0} className={layout === 'sheet' ? 'ml-auto' : 'absolute top-0.5 right-1'} />
      {item.tab === 'news' && unseen && <NewsDot className={layout === 'sheet' ? 'ml-auto' : 'absolute top-1.5 right-3'} />}
    </a>
  );
}

function RailGroup({ caption, label, items, tab, waiting }: { caption?: string; label: string; items: NavItem[]; tab: Tab; waiting: number }) {
  return (
    <div>
      {caption && (
        <div aria-hidden="true" className="pt-2.5 pb-1 text-[10px] text-gray-500 text-center">
          {caption}
        </div>
      )}
      <ul aria-label={label} className="flex flex-col gap-0.5">
        {items.map((i) => (
          <li key={i.tab}>
            <NavLink item={i} active={i.tab === tab} waiting={waiting} layout="rail" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NavRail({ tab, waiting }: { tab: Tab; waiting: number }) {
  const L = t().nav;
  return (
    <nav aria-label={L.menu} className="hidden md:flex w-16 flex-shrink-0 flex-col bg-gray-950 border-r border-gray-700">
      <div className="flex-1 min-h-0 overflow-y-auto pb-2">
        <RailGroup caption={GROUP_CAPTION.workspace} label={GROUP_CAPTION.workspace} items={navGroup('workspace')} tab={tab} waiting={waiting} />
        <div className="mx-3 mt-2 border-t border-gray-800" />
        <RailGroup caption={GROUP_CAPTION.hub} label={GROUP_CAPTION.hub} items={navGroup('hub')} tab={tab} waiting={waiting} />
      </div>
      <div className="border-t border-gray-700 py-1">
        <RailGroup label={L.pinned} items={navGroup('pinned')} tab={tab} waiting={waiting} />
      </div>
    </nav>
  );
}
