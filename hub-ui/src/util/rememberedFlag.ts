// A yes/no choice this browser remembers — every read and write can fail (no storage, blocked, full), and the screen works without it.
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** null when the browser has no storage or blocks it (some throw on access) */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The last choice, or `fallback` when there is none */
export function loadFlag(key: string, fallback: boolean, store: Store | null = browserStore()): boolean {
  try {
    const saved = store?.getItem(key);
    return saved === '1' || saved === '0' ? saved === '1' : fallback;
  } catch {
    return fallback;
  }
}

export function saveFlag(key: string, value: boolean, store: Store | null = browserStore()): void {
  try {
    store?.setItem(key, value ? '1' : '0');
  } catch {
    /* the choice lasts until the page is reloaded */
  }
}
