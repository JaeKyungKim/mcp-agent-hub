// News tab — what the page shows, without drawing it (tests: hub-ui/test/news-view.test.ts). The entries are in entries.ts.
import { hashForTab, tabFromHash } from '../nav/menu';
import { NEWS, type NewsEntry, type ReleaseNews, type Shot } from './entries';

/** What the chips of the list narrow it to */
export const NEWS_PICKS = ['all', 'release', 'milestone', 'outside'] as const;
export type NewsPick = (typeof NEWS_PICKS)[number];

export const isRelease = (e: NewsEntry): e is ReleaseNews => e.kind === 'release';

export function pickCount(pick: NewsPick, entries: readonly NewsEntry[] = NEWS): number {
  return pick === 'all' ? entries.length : entries.filter((e) => e.kind === pick).length;
}

/** `#/news/<id>` = one item · `#/news` = the list */
export function hashForNews(id?: string): string {
  return id ? `${hashForTab('news')}/${encodeURIComponent(id)}` : hashForTab('news');
}

/** The address → the item · the list, an unknown id or another tab = null */
export function newsFromHash(hash: string, entries: readonly NewsEntry[] = NEWS): NewsEntry | null {
  if (tabFromHash(hash) !== 'news') return null;
  const seg = /^#\/news\/([^/?#]+)/.exec(hash)?.[1];
  if (!seg) return null;
  let id: string;
  try {
    id = decodeURIComponent(seg);
  } catch {
    return null;
  }
  return entries.find((e) => e.id === id) ?? null;
}

export interface NewsGroup {
  /** `fresh` = since the last visit · `before` = the rest, when something is fresh · otherwise a month, YYYY-MM */
  key: 'fresh' | 'before' | string;
  entries: NewsEntry[];
}

export interface NewsListing {
  /** The newest item with a picture, drawn large on top — none when something is fresh (that comes first, in order) */
  lead: NewsEntry | null;
  groups: NewsGroup[];
}

/** The list: narrowed by kind, then either "since your last visit" and the rest, or a large item and the months. */
export function newsListing(pick: NewsPick, seen: ReadonlySet<string> | null, entries: readonly NewsEntry[] = NEWS): NewsListing {
  const shown = entries.filter((e) => pick === 'all' || e.kind === pick);
  const fresh = freshNews(seen, shown);
  if (fresh.length > 0) {
    const before = shown.filter((e) => !fresh.includes(e));
    return { lead: null, groups: [{ key: 'fresh', entries: fresh }, ...(before.length > 0 ? [{ key: 'before', entries: before }] : [])] };
  }
  const lead = shown.find((e) => e.shots?.length) ?? null;
  const groups: NewsGroup[] = [];
  for (const e of shown) {
    if (e === lead) continue;
    const month = e.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.key === month) last.entries.push(e);
    else groups.push({ key: month, entries: [e] });
  }
  return { lead, groups };
}

/** The items next to one in the list (newest first): `newer` above it, `older` below */
export function neighbours(e: NewsEntry, entries: readonly NewsEntry[] = NEWS): { newer: NewsEntry | null; older: NewsEntry | null } {
  const at = entries.indexOf(e);
  return { newer: entries[at - 1] ?? null, older: at < 0 ? null : (entries[at + 1] ?? null) };
}

// ── what this browser has seen ───────────────────────────────────
// After an upgrade the dashboard has items this browser has not seen: the menu shows a dot until the News tab is opened, and the
// list puts them first. The ids are remembered, not the newest date — an item can be added later with an older day.

export const SEEN_KEY = 'mcphub.dashboard.newsSeen';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** null when the browser has no storage or blocks it (some throw on access) */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The ids this browser has seen · null = it never opened the News tab (or cannot remember) */
export function loadSeen(store: Store | null = browserStore()): ReadonlySet<string> | null {
  try {
    const saved = store?.getItem(SEEN_KEY);
    return saved ? new Set(saved.split(' ')) : null;
  } catch {
    return null;
  }
}

export function saveSeen(store: Store | null = browserStore(), entries: readonly NewsEntry[] = NEWS): void {
  try {
    store?.setItem(SEEN_KEY, entries.map((e) => e.id).join(' '));
  } catch {
    /* the dot comes back after a reload */
  }
}

/** Items added since the last visit — none on the first visit: everything is new then, and nothing stands out */
export function freshNews(seen: ReadonlySet<string> | null, entries: readonly NewsEntry[] = NEWS): NewsEntry[] {
  return seen ? entries.filter((e) => !seen.has(e.id)) : [];
}

/** Whether the menu shows the dot — also before the first visit, so that people find the tab */
export function hasUnseen(seen: ReadonlySet<string> | null, entries: readonly NewsEntry[] = NEWS): boolean {
  return entries.some((e) => !seen?.has(e.id));
}

/** A picture's position in its small frame in the list */
export function cropStyle(shot: Shot): { width: string; left: string; top: string } {
  const c = shot.crop ?? { zoom: 1, left: 0, top: 0 };
  const share = (n: number) => `${Math.round(n * 100)}%`;
  return { width: share(c.zoom), left: share(-c.left), top: share(-c.top) };
}
