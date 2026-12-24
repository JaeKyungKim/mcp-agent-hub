// 폰(좁은 화면 · md 아래) — 아래 막대(Flow · Kanban · Reports · 접속 기기) + 더보기(모든 메뉴 · 계정).
// 폰에서 쓰는 길이 이미 있다: 설정 스크립트 · 로그인 도움말 "승인된 기기(폰 포함) → 접속 기기 → [허용]".
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GROUP_CAPTION, NAV, navGroup, type NavItem, type Tab } from './menu';
import { NavIcon } from './icons';
import { NavLink, NewsDot } from './NavRail';
import { t } from '../i18n';
import { useHubStore } from '../store/useHubStore';

const SHEET_ID = 'hub-more-menu';

export function MobileBar({ tab, waiting, account }: { tab: Tab; waiting: number; account?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const unseen = useHubStore((s) => s.newsUnseen);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const L = t().nav;
  const close = () => setOpen(false);
  const inBar = NAV.filter((i) => i.mobile);
  const sections: [string, NavItem[]][] = [
    [GROUP_CAPTION.workspace, navGroup('workspace')],
    [GROUP_CAPTION.hub, navGroup('hub')],
    [L.other, [...navGroup('pinned'), ...navGroup('top')]],
  ];

  return (
    <>
      {open && (
        <div className="md:hidden fixed inset-0 z-40 flex flex-col justify-end bg-black/50" onClick={close}>
          <div
            ref={panel}
            id={SHEET_ID}
            role="dialog"
            aria-modal="true"
            aria-label={L.allMenus}
            tabIndex={-1}
            className="max-h-[80vh] overflow-y-auto bg-gray-950 border-t border-gray-700 pb-3 outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            {sections.map(([caption, items]) => (
              <section key={caption}>
                <div className="px-4 pt-3 pb-1 text-[11px] text-gray-500">{caption}</div>
                <ul>
                  {items.map((i) => (
                    <li key={i.tab}>
                      <NavLink item={i} active={i.tab === tab} waiting={waiting} layout="sheet" onSelect={close} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {account && <div className="mx-4 mt-2 pt-3 border-t border-gray-800">{account}</div>}
          </div>
        </div>
      )}
      <nav aria-label={L.menu} className="md:hidden grid grid-cols-5 flex-shrink-0 bg-gray-950 border-t border-gray-700">
        {inBar.map((i) => (
          <NavLink key={i.tab} item={i} active={i.tab === tab} waiting={waiting} layout="bar" />
        ))}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? SHEET_ID : undefined}
          onClick={() => setOpen((v) => !v)}
          className={`relative flex flex-col items-center gap-0.5 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
            inBar.some((i) => i.tab === tab) ? 'text-gray-400 hover:text-white' : 'text-white bg-gray-800'
          }`}
        >
          <NavIcon name="more" />
          <span className="text-[11px] leading-tight">{L.more}</span>
          {/* the News tab is behind this button on a phone */}
          {unseen && <NewsDot className="absolute top-1.5 right-[calc(50%-18px)]" />}
        </button>
      </nav>
    </>
  );
}
