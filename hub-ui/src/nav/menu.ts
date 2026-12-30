// 대시보드 메뉴 — 정본(11-06 내비 개편 1단계 · 소유자 "고친 1b로 가요"). 그리는 곳 = NavRail · MobileBar · TopBar.
// 지키는 것(시험 test/nav-menu.test.ts · 돌연변이 dashboard-nav):
//   ① 탭 id 는 옛 그대로 — pollPolicy · 옛 시험이 이 문자열을 본다.
//   ② 이름(label)은 바깥 글이 부른다 — 툴 설명 · 툴 응답 · 설정 스크립트 · 로그인 도움말 · 승인 화면 · 브라우저 알림의
//      "대시보드 Reports 탭" · "대시보드 → 접속 기기". 시험이 ../src 를 훑어 대조한다 — 이름을 바꾸려면 그 글들을 같이(허브 재기동 배포 · hub:tools).
//   ③ 주소 = `#/<탭>` — 해시라 5173 서버 · CSP 무관 · 뒤 단계(`#/reports/1964`)도 앞 칸만 읽는다(탭).
//      리포트 한 판 = `#/reports/<id>`(hashForReport · 뒤 칸은 Reports 탭이 reportIdFromHash 로 읽는다 — Search "열기").
//      `#/` 로 시작하지 않는 해시(화면 안 닻)는 탭을 바꾸지 않는다.
//   ④ 묶음 = 화면 범위: 작업공간(워크스페이스 화면) · 허브 전체 · 아래 고정 · 위 막대(찾기). Reports 는 작업공간에 따로(묶지 않는다 — 두 번째로 많이 쓴다).

import { liveTable, t } from '../i18n';

export const TABS = ['flow', 'kanban', 'scenarios', 'explorer', 'reports', 'files', 'guides', 'machines', 'tech', 'tools', 'admin', 'news', 'devices', 'search'] as const;
export type Tab = (typeof TABS)[number];
export const DEFAULT_TAB: Tab = 'flow';

export type NavGroup = 'workspace' | 'hub' | 'pinned' | 'top';
export type IconName = 'flow' | 'kanban' | 'scenarios' | 'explorer' | 'reports' | 'files' | 'guides' | 'machines' | 'tech' | 'tools' | 'admin' | 'news' | 'devices' | 'search';

export interface NavItem {
  tab: Tab;
  /** 메뉴 이름 — ⛔ 바깥 글이 부른다(머리 ②) · 지금 언어의 사전(i18n/ko/nav.ts label)에서 읽는다 */
  readonly label: string;
  group: NavGroup;
  icon: IconName;
  /** 폰 아래 막대에 바로 놓는다 — 나머지는 더보기 */
  mobile?: boolean;
}

/** 메뉴 한 줄 — 이름은 읽을 때마다 지금 언어의 사전에서 */
const item = (tab: Tab, group: NavGroup, icon: IconName, mobile?: true): NavItem => ({
  tab,
  get label() {
    return t().nav.label[tab];
  },
  group,
  icon,
  ...(mobile ? { mobile } : {}),
});

export const NAV: readonly NavItem[] = [
  item('flow', 'workspace', 'flow', true),
  // Kanban (kanban plan v3 step 2) — agents work cards, a person decides here · also on the phone bar (decisions on the phone)
  item('kanban', 'workspace', 'kanban', true),
  // Scenarios — games and apps that agents write, run right here (components/scenarios)
  item('scenarios', 'workspace', 'scenarios'),
  item('explorer', 'workspace', 'explorer'),
  item('reports', 'workspace', 'reports', true),
  item('files', 'workspace', 'files'),
  item('guides', 'workspace', 'guides'),
  item('machines', 'hub', 'machines'),
  item('tech', 'hub', 'tech'),
  item('tools', 'hub', 'tools'),
  // 관리(11-18 · 기획 #2411 D1) — 허브 전체를 한 화면에서 · 읽기만 · 있는 탭은 그대로(칸마다 "자세히 = 그 탭")
  item('admin', 'hub', 'admin'),
  // News — what the installed version brought (news/entries.ts · part of the build) · the dot = something this browser has not seen
  item('news', 'pinned', 'news'),
  item('devices', 'pinned', 'devices', true),
  item('search', 'top', 'search'),
];

/** 레일 묶음 머리말 — 아래 고정은 머리말 없이 선만 */
export const GROUP_CAPTION = liveTable((d) => d.nav.group);

export function isTab(s: string): s is Tab {
  return (TABS as readonly string[]).includes(s);
}

export function navItem(tab: Tab): NavItem {
  const item = NAV.find((i) => i.tab === tab);
  if (!item) throw new Error(`메뉴에 없는 탭: ${tab}`);
  return item;
}

export function navGroup(group: NavGroup): NavItem[] {
  return NAV.filter((i) => i.group === group);
}

export function hashForTab(tab: Tab): string {
  return `#/${tab}`;
}

/** 주소의 해시 → 탭. 빈 해시 = 처음 화면 · 모르는 탭 = 처음 화면 · `#/` 아닌 해시(화면 안 닻) = null(탭을 바꾸지 않는다) */
export function tabFromHash(hash: string): Tab | null {
  if (hash === '' || hash === '#' || hash === '#/') return DEFAULT_TAB;
  if (!hash.startsWith('#/')) return null;
  const head = hash.slice(2).split(/[/?#]/, 1)[0];
  let seg: string;
  try {
    seg = decodeURIComponent(head);
  } catch {
    return DEFAULT_TAB;
  }
  return isTab(seg) ? seg : DEFAULT_TAB;
}

/** 리포트 한 판의 화면 주소 `#/reports/<id>` — 해시라 5173 서버 · 프록시 · CSP 무관 · 새 탭으로 열어도 그 판(Reports 탭이 읽는다).
 *  옛 Search "열기"는 대시보드 출처 상대 `/reports/<id>` 였다 — 프록시는 /api 만 넘기고 preview 는 모르는 길에 index.html 을 줘 Flow 가 열렸다(11-14 #2211 대시보드-1) */
export function hashForReport(id: number): string {
  return `${hashForTab('reports')}/${id}`;
}

/** 주소의 해시 → 리포트 판 번호 — `#/reports/<양의 정수>`(뒤에 / ? # 가 와도)만 · 그 밖(목록 `#/reports` · 화면 안 닻 · 깨진 번호) = null */
export function reportIdFromHash(hash: string): number | null {
  const m = /^#\/reports\/(\d+)(?:[/?#]|$)/.exec(hash);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** The live kanban reports of a workspace (the Reports tab reads them · plan K1: never stored, so they have no report number):
 *  `#/reports/kanban/<workspace>` lists its boards · `#/reports/kanban/<workspace>/<board>` is the report of one board (M6) */
export function hashForKanbanReport(ws: string, board?: number | null): string {
  return `${hashForTab('reports')}/kanban/${encodeURIComponent(ws)}${board ? `/${board}` : ''}`;
}

/** The address back into its workspace and board (null = the board list; a broken board number lists the boards too) ·
 *  anything else, or a broken escape = null */
export function kanbanReportFromHash(hash: string): { workspace: string; board: number | null } | null {
  const m = /^#\/reports\/kanban\/([^/?#]+)(?:\/([^/?#]*))?(?:[/?#]|$)/.exec(hash);
  if (!m) return null;
  let workspace: string;
  try {
    workspace = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const board = /^[1-9]\d{0,15}$/.test(m[2] ?? '') ? Number(m[2]) : null;
  return workspace ? { workspace, board: board !== null && Number.isSafeInteger(board) ? board : null } : null;
}

/** 허브 전체 화면 — 위 막대에 워크스페이스 대신 "허브 전체" */
export function isHubWide(tab: Tab): boolean {
  const g = navItem(tab).group;
  return g === 'hub' || g === 'pinned';
}

export function pageTitle(tab: Tab): string {
  return `${navItem(tab).label} · MCP Agent Hub`;
}

/** Search 화면의 검색 칸 — Ctrl K 가 이리로 */
export const SEARCH_INPUT_ID = 'hub-search-q';

type KeyLike = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'key' | 'code' | 'isComposing'>;

/** Ctrl K(맥 ⌘K) → 찾기. 한글 자판이어도 같은 자리(KeyK) · 한글 조합 중이면 입력기에 맡긴다 */
export function isOpenSearchKey(e: KeyLike): boolean {
  if (e.isComposing || e.altKey || e.shiftKey) return false;
  if (!(e.ctrlKey || e.metaKey)) return false;
  return e.code === 'KeyK' || e.key === 'k' || e.key === 'K';
}
