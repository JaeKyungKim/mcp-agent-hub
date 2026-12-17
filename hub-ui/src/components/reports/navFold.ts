// Whether the section menu on the left of a report is folded away — remembered in this browser, for every report.
const KEY = 'mcphub.reports.navFolded';
/** Below this width the menu (240px) takes too much of the report — folded until the user opens it */
export const NARROW_PX = 640;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** null when the browser has no storage or blocks it (some throw on access) */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The user's last choice · without one, folded only on a narrow screen */
export function loadNavFolded(width: number, store: Store | null = browserStore()): boolean {
  let saved: string | null = null;
  try {
    saved = store?.getItem(KEY) ?? null;
  } catch {
    /* blocked — decide by width */
  }
  return saved === '1' || saved === '0' ? saved === '1' : width < NARROW_PX;
}

export function saveNavFolded(folded: boolean, store: Store | null = browserStore()): void {
  try {
    store?.setItem(KEY, folded ? '1' : '0');
  } catch {
    /* blocked or full — the choice lasts until the page is reloaded */
  }
}
