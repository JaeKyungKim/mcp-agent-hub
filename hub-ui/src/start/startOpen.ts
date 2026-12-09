// 시작하기 창이 열려 있나 — React 밖(모듈)에 둔다: 언어를 바꾸면 LangRoot 가 화면 전체를 새로 그리는데(key) 창이 그때 닫히지 않게.
// 자동으로 뜰지는 페이지를 연 뒤 한 번만 정한다(autoDecided — 닫은 뒤 다시 그려도 다시 뜨지 않는다).
import { useSyncExternalStore } from 'react';

let open = false;
let autoDecided = false;
const listeners = new Set<() => void>();

function set(v: boolean) {
  if (open === v) return;
  open = v;
  for (const l of listeners) l();
}

export const openGettingStarted = (): void => set(true);
export const closeGettingStarted = (): void => set(false);
export const isGettingStartedOpen = (): boolean => open;

/** 이 페이지에서 자동으로 뜰지 정했나 — 정했으면 다시 묻지 않는다 */
export const autoOpenDecided = (): boolean => autoDecided;
export function markAutoOpenDecided(): void {
  autoDecided = true;
}

export function useStartOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => open,
    () => open,
  );
}
