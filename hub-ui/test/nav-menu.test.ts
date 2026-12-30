// 대시보드 메뉴(../src/nav/menu.ts · 11-06 내비 개편 1단계 · 소유자 "고친 1b로 가요") — 돌연변이 = npm run mutate -- dashboard-nav
// 지키는 것: ① 탭마다 메뉴 한 줄 · 묶음 = 화면 범위(Reports 는 작업공간에 따로) ② 이름 = 바깥 글이 부르는 이름(../../src 를 훑어 대조)
//   ③ 주소 `#/<탭>`(뒤 단계는 앞 칸만 · 화면 안 닻은 탭 그대로) ④ Ctrl K(한글 자판 · 조합 중) ⑤ App 배선(주소 훅 · 배지 수 · 제목 · Ctrl K · Search 칸)
// 그려 보기(레일 · 위 막대 · 폰 막대)는 nav-view.test.tsx — JSX 라 돌연변이 실행기 밖.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_TAB,
  NAV,
  TABS,
  hashForReport,
  hashForTab,
  isHubWide,
  isOpenSearchKey,
  navGroup,
  pageTitle,
  hashForKanbanReport,
  kanbanReportFromHash,
  reportIdFromHash,
  tabFromHash,
} from '../src/nav/menu';
import { hitHref, type SearchHit } from '../src/components/search/searchFormat';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const tabsOf = (items: { tab: string }[]) => items.map((i) => i.tab);

describe('메뉴 — 탭마다 한 줄 · 묶음 = 화면 범위', () => {
  test('탭마다 메뉴가 정확히 한 줄', () => {
    const tabs = tabsOf([...NAV]);
    assert.deepEqual([...tabs].sort(), [...TABS].sort());
    assert.equal(new Set(tabs).size, tabs.length, '같은 탭이 두 줄');
  });
  test('⭐ 작업공간 = 워크스페이스 화면 — Reports 는 여기 따로(Docs 로 묶지 않는다 · 두 번째로 많이 쓴다)', () => {
    assert.deepEqual(tabsOf(navGroup('workspace')), ['flow', 'kanban', 'scenarios', 'explorer', 'reports', 'files', 'guides']);
  });
  test('허브 전체 · 아래 고정 · 위 막대', () => {
    assert.deepEqual(tabsOf(navGroup('hub')), ['machines', 'tech', 'tools', 'admin']);
    assert.deepEqual(tabsOf(navGroup('pinned')), ['news', 'devices']);
    assert.deepEqual(tabsOf(navGroup('top')), ['search']);
  });
  test('⭐ 허브 전체 화면 = Machines · Tech · Tools · 관리 · 소식 · 접속 기기 — 위 막대에 워크스페이스 대신 "허브 전체"', () => {
    assert.deepEqual(TABS.filter(isHubWide), ['machines', 'tech', 'tools', 'admin', 'news', 'devices']);
  });
  test('폰 아래 막대 = Flow · Kanban · Reports · 접속 기기(나머지는 더보기)', () => {
    assert.deepEqual(tabsOf(NAV.filter((i) => i.mobile)), ['flow', 'kanban', 'reports', 'devices']);
  });
});

describe('⭐ 이름 — 바깥 글이 부르는 이름 그대로', () => {
  // 툴 설명 · 툴 응답 · 설정 스크립트 · 로그인 도움말 · 승인 화면이 "대시보드 Reports 탭" · "대시보드 → 접속 기기" 로 부른다.
  // 메뉴 이름을 바꾸면 그 글이 없는 메뉴를 가리킨다 — 바꾸려면 그 글들을 같이(허브 재기동 배포 · hub:tools 알림).
  const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
  const texts = (readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => /\.(ts|sh|ps1)$/.test(f))
    .map((f) => readFileSync(join(SRC, f), 'utf8'));
  const english = new Set<string>();
  let devicesRefs = 0;
  for (const s of texts) {
    for (const m of s.matchAll(/대시보드 ([A-Z][A-Za-z]+) 탭/g)) english.add(m[1]);
    devicesRefs += (s.match(/대시보드[^\n]{0,40}?접속 기기/g) ?? []).length;
  }
  const labels = new Set(NAV.map((i) => i.label));

  test('빈손 금지 — 바깥 글을 실제로 읽었다', () => {
    assert.ok(texts.length > 50, `src 글 ${texts.length}개`);
    assert.ok(english.size >= 4, `찾은 "대시보드 X 탭": ${[...english].join(', ')}`);
    assert.ok(devicesRefs >= 3, `"대시보드 … 접속 기기" ${devicesRefs}곳`);
  });
  test('⭐ 바깥 글의 "대시보드 X 탭" 이 모두 메뉴 이름이다', () => {
    const missing = [...english].filter((n) => !labels.has(n));
    assert.deepEqual(missing, [], `바깥 글이 부르는데 메뉴에 없는 이름: ${missing.join(', ')}`);
  });
  test('⭐ 바깥 글의 "대시보드 → 접속 기기" 가 메뉴 이름이다', () => {
    assert.ok(labels.has('접속 기기'), '접속 기기 메뉴가 없다 — 설정 스크립트 · 승인 화면이 그 이름으로 보낸다');
  });
});

describe('주소 — #/<탭>', () => {
  test('빈 해시 = 처음 화면(Flow) — 옛 즐겨찾기(루트 주소)가 그대로 열린다', () => {
    for (const h of ['', '#', '#/']) assert.equal(tabFromHash(h), DEFAULT_TAB);
    assert.equal(DEFAULT_TAB, 'flow');
  });
  test('탭마다 왕복', () => {
    for (const t of TABS) assert.equal(tabFromHash(hashForTab(t)), t);
  });
  test('⭐ 뒤 단계 주소(#/reports/1964 · ?q=)도 앞 칸만 읽는다', () => {
    assert.equal(tabFromHash('#/reports/1964'), 'reports');
    assert.equal(tabFromHash('#/machines/ros2-mac'), 'machines');
    assert.equal(tabFromHash('#/search?q=%EB%A1%9C%EA%B7%B8%EC%9D%B8'), 'search');
  });
  test('⭐ 화면 안 닻(#sec-3 · #목차)은 탭을 바꾸지 않는다 — null', () => {
    assert.equal(tabFromHash('#sec-3'), null);
    assert.equal(tabFromHash('#목차'), null);
  });
  test('모르는 탭 · 깨진 글자 = 처음 화면', () => {
    assert.equal(tabFromHash('#/docs'), DEFAULT_TAB);
    assert.equal(tabFromHash('#/%E0%A4%A'), DEFAULT_TAB);
  });
  // 11-14 리포트 #2211 대시보드-1 — Search "열기"가 리포트 대신 Flow 를 열었다(옛 주소 '/reports/<id>' = 대시보드 출처 상대 · 프록시는 /api 만)
  test('⭐ 리포트 한 판 = #/reports/<id> — 탭은 Reports · 뒤 칸 = 판 번호', () => {
    assert.equal(hashForReport(484), '#/reports/484');
    assert.equal(tabFromHash(hashForReport(484)), 'reports');
    assert.equal(reportIdFromHash(hashForReport(484)), 484);
    for (const h of ['#/reports/1964/', '#/reports/1964?x=1', '#/reports/1964#sec-2']) assert.equal(reportIdFromHash(h), 1964, h);
  });
  test('⭐ 판 번호가 아닌 해시 = null — 목록 · 화면 안 닻 · 다른 탭 · 깨진 번호(Reports 탭은 보던 화면 그대로)', () => {
    for (const h of ['', '#', '#/reports', '#/reports/', '#sec-3', '#/search/484', '#/reports/0', '#/reports/12abc', '#/reports/-3', '#/reports/99999999999999999999', ' #/reports/1'])
      assert.equal(reportIdFromHash(h), null, JSON.stringify(h));
  });
  test('⭐ Search "열기" = 이 주소(출처 상대 /reports/<id> 아님) · 번호가 없거나 리포트가 아니면 링크 없음', () => {
    const hit = (o: Partial<SearchHit>): SearchHit => ({ kind: 'report', workspace: 'w', ref: 'plan', item: '', docId: '484', snippet: '', open: '', ...o });
    assert.equal(hitHref(hit({})), '#/reports/484');
    assert.equal(reportIdFromHash(hitHref(hit({ docId: '2211' }))!), 2211);
    for (const o of [{ docId: null }, { docId: 'x1' }, { docId: '0' }, { kind: 'context' as const }, { kind: 'message' as const }, { kind: 'entry' as const }])
      assert.equal(hitHref(hit(o)), null, JSON.stringify(o));
  });
  test('제목 = 화면 이름 · MCP Agent Hub', () => {
    assert.equal(pageTitle('devices'), '접속 기기 · MCP Agent Hub');
  });
});

// The live kanban reports (never stored, so no report number) — a workspace's boards, or the report of one board
describe('the kanban report addresses', () => {
  test('#/reports/kanban/<workspace>[/<board>] — round trip, on the Reports tab, never a report number', () => {
    for (const ws of ['kb', 'mcp_hub', 'a b/c', '한글 ws', '12'])
      for (const board of [null, 7]) {
        const h = hashForKanbanReport(ws, board);
        assert.deepEqual(kanbanReportFromHash(h), { workspace: ws, board });
        assert.equal(tabFromHash(h), 'reports');
        assert.equal(reportIdFromHash(h), null);
      }
    assert.equal(hashForKanbanReport('kb'), '#/reports/kanban/kb');
    assert.equal(hashForKanbanReport('kb', 7), '#/reports/kanban/kb/7');
    assert.deepEqual(kanbanReportFromHash('#/reports/kanban/kb/7?x=1'), { workspace: 'kb', board: 7 });
  });
  test('a broken board number lists the boards; anything else is not a kanban report', () => {
    for (const h of ['#/reports/kanban/kb/', '#/reports/kanban/kb/x', '#/reports/kanban/kb/0', '#/reports/kanban/kb/7x', '#/reports/kanban/kb?x=1'])
      assert.deepEqual(kanbanReportFromHash(h), { workspace: 'kb', board: null }, h);
    for (const h of ['#/reports', '#/reports/12', '#/reports/kanban', '#/reports/kanban/', '#/kanban/12', '#/reports/kanban/%E0%A4%A', ''])
      assert.equal(kanbanReportFromHash(h), null, h);
  });
});

// 11-14 리포트 #2211 대시보드-1 — 주소 #/reports/<id> 를 Reports 탭이 그 판으로(그려 보기는 JSX 라 배선 글로)
describe('⭐ Reports 탭 — 주소의 판을 연다', () => {
  const page = read('../src/components/reports/ReportsPage.tsx');
  test('처음 화면 = 주소의 판(Search "열기"의 새 탭 · 새로고침 · 즐겨찾기) · 번호가 없으면 워크스페이스 고르기', () => {
    assert.match(page, /useState<View>\(\(\) => viewFromHash\(window\.location\.hash\)\)/);
    assert.match(page, /const id = reportIdFromHash\(hash\);\n\s+return id === null \? \{ kind: 'workspaces' \} : \{ kind: 'report', workspaceId: null, reportId: id,/);
  });
  test('보는 중에 주소가 다른 판을 가리키면 그 판으로 · 판 번호가 없는 해시(목록 · 목차 닻)는 그대로', () => {
    assert.match(page, /window\.addEventListener\('hashchange', onHash\);/);
    assert.match(page, /const id = reportIdFromHash\(window\.location\.hash\);\n\s+if \(id === null\) return;/);
  });
  test('받은 본문이 빵부스러기(워크스페이스 · 제목)를 채운다 · 모르는 동안 워크스페이스 칸은 안 그린다', () => {
    assert.match(page, /onLoaded=\{\(r\) =>/);
    assert.match(page, /const crumbWs = view\.kind === 'workspaces' \? null : view\.workspaceId;/);
    assert.match(page, /\{crumbWs !== null && \(/);
    assert.match(read('../src/components/reports/ReportView.tsx'), /onLoadedRef\.current\?\.\(\{ id: reportId, workspaceId: report\.workspaceId, title: report\.title \}\);/);
  });
});

describe('Ctrl K → 찾기', () => {
  type Key = Parameters<typeof isOpenSearchKey>[0];
  const key = (o: Partial<Key>): Key => ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: '', code: '', isComposing: false, ...o });
  test('Ctrl K · ⌘K', () => {
    assert.equal(isOpenSearchKey(key({ ctrlKey: true, key: 'k', code: 'KeyK' })), true);
    assert.equal(isOpenSearchKey(key({ metaKey: true, key: 'k', code: 'KeyK' })), true);
  });
  test('⭐ 한글 자판(ㅏ 자리 = KeyK)이어도 연다', () => {
    assert.equal(isOpenSearchKey(key({ ctrlKey: true, key: 'ㅏ', code: 'KeyK' })), true);
  });
  test('⭐ 한글 조합 중이면 입력기에 맡긴다', () => {
    assert.equal(isOpenSearchKey(key({ ctrlKey: true, key: 'k', code: 'KeyK', isComposing: true })), false);
  });
  test('그냥 k · Ctrl Shift K · Ctrl Alt K 는 아니다', () => {
    assert.equal(isOpenSearchKey(key({ key: 'k', code: 'KeyK' })), false);
    assert.equal(isOpenSearchKey(key({ ctrlKey: true, shiftKey: true, key: 'K', code: 'KeyK' })), false);
    assert.equal(isOpenSearchKey(key({ ctrlKey: true, altKey: true, key: 'k', code: 'KeyK' })), false);
  });
});

describe('⭐ App 배선', () => {
  const app = read('../src/App.tsx');
  test('지금 탭 = 주소 훅(새로고침 · 뒤로 가기 · 새 탭에서도 그 화면)', () => {
    assert.match(app, /const \[tab, setTab\] = useHashTab\(\);/);
    assert.ok(!/useState<Tab>/.test(app), '탭을 다시 메모리에만 두면 새로고침 · 뒤로 가기가 탭을 잃는다');
  });
  test('⭐ 접속 기기 배지 수를 레일 · 폰 막대에 넘긴다(기다리는 요청 + 열린 경고판 알림 · 2a-2 ⑥)', () => {
    assert.match(app, /<NavRail tab=\{tab\} waiting=\{authWaiting\.waiting \+ authWaiting\.notices\} \/>/);
    assert.match(app, /<MobileBar tab=\{tab\} waiting=\{authWaiting\.waiting \+ authWaiting\.notices\} account=\{account\} \/>/);
  });
  test('Ctrl K · 화면 제목', () => {
    assert.match(app, /if \(!isOpenSearchKey\(e\)\) return;/);
    assert.match(app, /document\.title = pageTitle\(tab\);/);
  });
  // 11-14 리포트 #2211 대시보드-5 — 옛 분기는 줄줄이 삼항의 마지막 else 가 Tech 라, 탭을 더하고 갈래를 잊으면 조용히 Tech 화면이 떴다
  test('⭐ 탭 → 화면 표 — 탭마다 정확히 한 줄 · 제 화면 · 그리는 것은 지금 탭 하나 · 옛 삼항 갈래 없음', () => {
    const at = app.indexOf('const screens: Record<Tab, () => ReactNode> = {');
    assert.ok(at > 0, '탭 → 화면 표가 없다(Record<Tab, …> — 빠진 탭은 타입 오류)');
    const body = app.slice(at, app.indexOf('\n  };', at));
    const keys = [...body.matchAll(/^ {4}(\w+): \(\) => /gm)].map((m) => m[1]);
    assert.deepEqual([...keys].sort(), [...TABS].sort(), '표의 줄 = 탭(빠지거나 남는 줄 없음)');
    const SCREEN: Record<(typeof TABS)[number], string> = {
      flow: 'MainPage',
      kanban: 'KanbanPage',
      scenarios: 'ScenariosTab',
      explorer: 'ExplorerPage',
      reports: 'ReportsPage',
      files: 'FilesPage',
      guides: 'GuidesPage',
      machines: 'MachinesPage',
      tech: 'TechPage',
      tools: 'ToolsPage',
      admin: 'AdminPage',
      news: 'NewsPage',
      devices: 'DevicesPage',
      search: 'SearchPage',
    };
    for (const tab of TABS) assert.match(body, new RegExp(`^ {4}${tab}: \\(\\) => <(?:Screen><)?${SCREEN[tab]}[ />]`, 'm'), `${tab} → ${SCREEN[tab]}`);
    assert.match(app, /\{screens\[tab\]\(\)\}/, '지금 탭의 줄만 부른다');
    assert.ok(!/tab === '(explorer|tools|reports|guides|search|files|machines|devices|tech)' \?/.test(app), '옛 삼항 갈래가 남았다');
  });
  test('Search 칸 = Ctrl K 가 찾는 칸 · 열 때 초점', () => {
    const page = read('../src/components/search/SearchPage.tsx');
    assert.match(page, /id=\{SEARCH_INPUT_ID\}/);
    assert.match(page, /\n\s+autoFocus\n/);
  });
});
