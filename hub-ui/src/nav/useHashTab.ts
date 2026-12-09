// 지금 탭 = 주소의 해시(`#/<탭>` — menu.ts ③). 새로고침 · 뒤로 가기 · 새 탭 열기가 탭을 지킨다.
// 바꾸기 = 해시를 쓴다 → hashchange 가 상태를 바꾼다(링크 `<a href="#/reports">` 와 같은 길).
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TAB, hashForTab, tabFromHash, type Tab } from './menu';

export function useHashTab(): [Tab, (tab: Tab) => void] {
  const [tab, setState] = useState<Tab>(() => tabFromHash(window.location.hash) ?? DEFAULT_TAB);

  useEffect(() => {
    const onHash = () => {
      const next = tabFromHash(window.location.hash);
      if (next) setState(next); // null = 화면 안 닻 — 탭 그대로
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const setTab = useCallback((next: Tab) => {
    const h = hashForTab(next);
    if (window.location.hash === h) setState(next);
    else window.location.hash = h;
  }, []);

  return [tab, setTab];
}
