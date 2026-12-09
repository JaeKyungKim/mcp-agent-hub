// 브랜드 배너를 그리나 · 접기 상태 — 판정은 frameOptions.ts(bannerShown · firstOfDayVisit) · 여기는 기억(localStorage)과 React 상태만.
// first(그날 처음 · 소유자 11-14): Flow 를 열 때 그날 아직 안 보였으면 보이고, 실제로 그렸을 때 그날을 적는다(다른 탭으로 들어온 방문은 세지 않는다).
// collapse: 접기 상태를 기억한다(위 막대의 BannerToggle).
import { useEffect, useState } from 'react';
import type { Tab } from '../nav/menu';
import {
  BANNER_COLLAPSED_KEY,
  BANNER_TABS,
  bannerShown,
  FRAME_OPTIONS,
  firstOfDayVisit,
  markBannerShown,
  readFlag,
  writeFlag,
} from './frameOptions';

export interface BrandBannerState {
  shown: boolean;
  /** 위 막대에 접기 단추를 다나(collapse · 배너가 있는 탭) */
  collapsible: boolean;
  collapsed: boolean;
  toggle: () => void;
}

export function useBrandBanner(tab: Tab): BrandBannerState {
  const mode = FRAME_OPTIONS.banner;
  const [collapsed, setCollapsed] = useState(
    () => mode === 'collapse' && readFlag(BANNER_COLLAPSED_KEY),
  );
  // 그릴 때마다 부른다 — Flow 를 떠나는 것도 여기서 안다(방문 끝)
  const firstOfDay = mode === 'first' && firstOfDayVisit(tab);
  const shown = bannerShown({ mode, tab, firstOfDay, collapsed });
  useEffect(() => {
    if (shown && mode === 'first') markBannerShown();
  }, [shown, mode]);
  return {
    shown,
    collapsible: mode === 'collapse' && BANNER_TABS.includes(tab),
    collapsed,
    toggle: () => {
      const next = !collapsed;
      writeFlag(BANNER_COLLAPSED_KEY, next);
      setCollapsed(next);
    },
  };
}
