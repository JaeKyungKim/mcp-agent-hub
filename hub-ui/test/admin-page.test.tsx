// 관리 탭 그려 보기(11-18 · 기획 #2411 1단계 · 11-21 2단계) — JSX 라 돌연변이 실행기 밖(11-18 · 11-21 손으로: 차례 바꾸기 · 끊기 단추 넣기 · 판정 뒤집기 · 영어 글 빼기 ·
//   막대 척도 섞기 · 오늘 칸 빼기).
// 지키는 것: ① 위에서 아래로 운영 → 저장 공간 → 오늘 · 이용 · 오류 · 경고 → 세션 → 허브 전체 히스토리(기획 05 "꼴") ② 칸마다 "자세히 = 그 탭"(Files · 접속 기기 · 히스토리 줄 → Machines 등)
//   ③ 바꾸는 단추 없음(세션 끊기 = 3단계 D6 · 백업 정리 = D5) — 단추는 새로고침 · 고아 세기 · 날짜 넘기기뿐 ④ 판정 = 서버가 준 tone 그대로
//   ⑤ 고아 셈 단추(셈 전 · 뒤 · 세는 중 · 지난 셈) ⑥ 읽는 중 · 실패 ⑦ 영어 화면에 한글 0(자료의 값 빼고)
//   ⑧ 2단계 — 오늘 칸 넷 · 기간 단추(눌린 것) · 흐름 줄 넷(줄마다 제 척도 · 날마다 막대 · 마우스 글) · 표로 보기 · 위 열 · 판정 알약 = 서버 issues.today.tone
//   ⑨ 3단계(11-21) — 백업 정리: 닫힘 = [정리 미리 보기] 만 · 열림 = 서버가 준 지울 목록 · 하나하나 크기 · 합 · 남길 것(까닭) → [N개 지우기] 하나 ·
//      세션 칸 = 접속 기기 [끊기]로 가는 길만(끊는 단추 없음) · ③ 은 "닫힌 상태엔 바꾸는 단추 없음"으로 바뀌었다
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLang } from '../src/i18n';
import { AdminTabView, type AdminTabViewProps } from '../src/components/admin/AdminPage';
import { CLOSED_BACKUPS } from '../src/components/admin/backupsData';
import { EMPTY_ADMIN, type AdminData } from '../src/components/admin/adminData';
import type { BackupsView, HubHistoryLine, IssuesView, OpsView, StorageView, UsageView } from '../src/components/admin/adminView';

const noop = () => {};
const at = (h: number) => new Date(Date.UTC(2026, 9, 1, h)).toISOString();

const OPS: OpsView = {
  mode: 'run',
  build: { commit: 'abc1234', dirty: false, startedAt: at(1), boot: 'bundle', version: '1.0.0', node: 'v24.0.0', tone: 'ok' },
  package: null,
  toolCount: 73,
  tls: { on: true, expiry: { what: 'server', at: at(5), daysLeft: 40 }, warnDays: 60, tone: 'warn' },
  boots: { recent: [{ startedAt: at(1), commit: 'abc1234', dirty: false, boot: 'bundle', version: '1.0.0', prevAliveAt: at(0), downMs: 3_600_000 }], inWindow: 3, windowDays: 30, current: true, skipped: false },
  env: {
    file: true,
    rows: [
      { key: 'DB_PATH', want: 'present', present: true, tone: 'ok' },
      { key: 'HUB_TOKEN', want: 'absent', present: true, tone: 'bad' },
    ],
    places: null,
    tone: 'bad',
  },
  deps: [
    { dir: '.', state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' },
    { dir: 'hub-ui', state: 'drift', missing: 0, mismatched: 0, extra: 1, sample: ['@xy/old'], tone: 'warn' },
  ],
  tone: 'bad',
};
/** 설치 꾸러미 허브의 운영 카드(서버 mode package) — 꾸러미 .env · 자리 규칙 · 꾸러미 파일 ↔ 도장 · 도장의 OS · Node */
const PKG_OPS: OpsView = {
  ...OPS,
  mode: 'package',
  build: { ...OPS.build, boot: 'package', dirty: true, tone: 'warn' },
  package: { stamp: true, commitDate: at(0), os: 'win32-x64', node: 'v24.11.0', abi: '137', machine: true },
  boots: { ...OPS.boots, recent: [{ ...OPS.boots.recent[0], boot: 'package' }] },
  env: {
    file: true,
    rows: [
      { key: 'HUB_DATA_DIR', want: 'present', present: true, tone: 'ok' },
      { key: 'HUB_TOKEN', want: 'absent', present: true, tone: 'warn' },
    ],
    places: 'bad',
    tone: 'bad',
  },
  deps: [{ dir: 'package', state: 'mismatch', missing: 1, mismatched: 1, extra: 2, sample: ['hub.cjs', 'better-sqlite3/build/Release/better_sqlite3.node'], tone: 'bad' }],
};
const STORAGE: StorageView = {
  db: { bytes: 300 * 1024 * 1024, walBytes: 4 * 1024 * 1024, shmBytes: null },
  backups: { count: 50, bytes: 13 * 1024 ** 3, oldestAt: at(0), newestAt: at(2) },
  disk: { freeBytes: 200 * 1024 ** 3, totalBytes: 1000 * 1024 ** 3, tone: 'ok' },
  files: { hubUsed: 2 * 1024 ** 3, hubLimit: 10 * 1024 ** 3, maxFile: 500 * 1024 ** 2, workspaces: [{ workspace: 'ws_one', used: 9 * 1024 ** 3, limit: 10 * 1024 ** 3, remaining: 1, tone: 'warn' }], tone: 'warn' },
  images: { images: 42, totalBytes: 1_500_000, limitBytes: 256 * 1024 * 1024, tone: 'ok', scan: null },
  logs: { count: 58, bytes: 12_000_000, oldestAt: at(0), newestAt: at(3) },
  tone: 'warn',
};
const LINES: HubHistoryLine[] = [
  { kind: 'machine', at: at(4), workspace: 'ws_one', claimId: 'mc_1', machine: 'rig', agentId: 'ws_one-p-a', mode: 'exclusive', status: 'released', endReason: 'released', requestedAt: at(3), grantedAt: at(3), endedAt: at(4), extended: 0, carried: false },
  { kind: 'notice', at: at(3), workspace: null, sender: 'hub:tools', to: ['ws_one-p-a', 'ws_two-p-b'], ids: [7, 8] },
  { kind: 'message', at: at(2), workspace: 'ws_two', id: 5, from: 'ws_two-p-b', to: ['ws_two-p-c'], type: 'question', ref: null, cross: false, fromWorkspace: null, threadId: 5 },
  { kind: 'hub_boot', at: at(1), workspace: null, commit: 'abc1234', dirty: false, boot: 'bundle', version: '1.0.0', prevAliveAt: at(0) },
];
const USAGE: UsageView = {
  date: '2026-10-07',
  days: 7,
  since: '2026-10-01',
  today: { mcp: 120, rest: 3400 },
  series: ['01', '02', '03', '04', '05', '06', '07'].map((d, k) => ({ date: `2026-10-${d}`, mcp: k === 2 ? 0 : 100 + k * 10, rest: k === 6 ? 3400 : 1000 })),
  tools: [
    { name: 'get_report', n: 300 },
    { name: 'send_message', n: 200 },
  ],
  agents: [
    { agent: 'ws_one-p-a', n: 400 },
    { agent: null, n: 7 },
  ],
  routes: [{ name: 'GET /agents/:id/inbox', n: 9000 }],
  clients: [
    { tail: '*.10', loopback: false, mcp: 500, rest: 9000 },
    { tail: '*.1', loopback: true, mcp: 0, rest: 800 },
  ],
  more: { tools: 3, agents: 0, routes: 0, clients: 0 },
  top: 10,
  retentionDays: 90,
};
const ISSUES: IssuesView = {
  date: '2026-10-07',
  days: 7,
  since: '2026-10-01',
  today: { warn: 4, error: 1, critical: 0, tone: 'bad' },
  series: ['01', '02', '03', '04', '05', '06', '07'].map((d, k) => ({ date: `2026-10-${d}`, warn: k, error: k === 6 ? 1 : 0, critical: 0 })),
  keys: [{ key: 'rest.client_error', level: 'warn', n: 21, lastAt: at(4) }],
  more: 0,
  top: 10,
  retentionDays: 30,
};
const DATA: AdminData = {
  usage: USAGE,
  issues: ISSUES,
  ops: OPS,
  storage: STORAGE,
  devices: {
    bootedAt: at(1),
    totals: { openSessions: 1, liveAddresses: 1, seenAddresses: 1 },
    devices: [
      {
        ip: '192.0.2.10',
        hubPc: false,
        loopback: false,
        laptops: [],
        open: 1,
        streams: 1,
        lastSeenAt: at(4),
        clients: [
          {
            kind: 'cli',
            name: 'claude-code',
            versions: ['2.1.300'],
            open: 1,
            streams: 1,
            sessionsSinceBoot: 4,
            lastSeenAt: at(4),
            agents: ['ws_one-p-a'],
            sessions: [{ ref: 'abcd1234', startedAt: at(3), lastReqAt: at(4), reqCount: 12, openStreams: 1, agentId: 'ws_one-p-a', auth: 'none' }],
          },
        ],
      },
    ],
  },
  history: { scope: 'hub', date: '2026-10-01', prevDate: '2026-09-30', nextDate: '2026-10-02', today: false, workspaces: ['ws_one', 'ws_two'], lines: LINES, counts: { machine: 1, notice: 1, message: 1, hub_boot: 1 }, truncated: false, skipped: [] },
};
const props = (o: Partial<AdminTabViewProps> = {}): AdminTabViewProps => ({
  data: DATA,
  errors: {},
  loadedAt: Date.parse(at(4)),
  nowMs: Date.parse(at(5)),
  scanning: false,
  catalog: null,
  days: 7,
  onDays: noop,
  onReload: noop,
  onScan: noop,
  onDate: noop,
  onOpenTab: noop,
  backups: CLOSED_BACKUPS,
  onBackupsPreview: noop,
  onBackupsPrune: noop,
  onBackupsClose: noop,
  ...o,
});
const PLAN: BackupsView = {
  keepRecent: 10,
  kept: [
    { label: 'c82538f', bytes: 300 * 1024 ** 2, at: at(4), kind: 'regular', why: 'recent' },
    { label: '0045-2a8e025', bytes: 200 * 1024 ** 2, at: at(3), kind: 'migration', why: 'migration' },
  ],
  targets: [
    { label: '81c3753', bytes: 250 * 1024 ** 2, at: at(1), kind: 'regular' },
    { label: '893428f', bytes: 260 * 1024 ** 2, at: at(2), kind: 'regular' },
  ],
  count: 4,
  bytes: 1010 * 1024 ** 2,
  keptBytes: 500 * 1024 ** 2,
  targetBytes: 510 * 1024 ** 2,
  unreadable: false,
};
const openPanel = (o: Partial<AdminTabViewProps['backups']> = {}) => html({ backups: { ...CLOSED_BACKUPS, open: true, plan: PLAN, ...o } });
const html = (o: Partial<AdminTabViewProps> = {}) => renderToStaticMarkup(createElement(AdminTabView, props(o)));
const buttons = (h: string) => [...h.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());

describe('관리 탭 그려 보기', () => {
  test('⭐ 위에서 아래로 운영 → 저장 공간 → 오늘 · 이용 · 오류 · 경고 → 세션 → 허브 전체 히스토리', () => {
    const h = html();
    const pos = ['aria-label="운영"', 'aria-label="저장 공간"', 'aria-label="오늘 · 이용 · 오류 · 경고"', 'aria-label="세션"', 'aria-label="허브 전체 히스토리"'].map((s) => h.indexOf(s));
    assert.ok(pos.every((p) => p >= 0), JSON.stringify(pos));
    assert.deepEqual([...pos].sort((a, b) => a - b), pos);
  });

  test('⭐ 칸마다 자세히 = 그 탭 · 히스토리 줄은 그 탭으로(머신 → Machines) · 본문 줄(메시지)은 단추가 아니다', () => {
    const h = html();
    assert.match(h, /data-more="files"[^>]*>자세히 → Files</);
    assert.match(h, /data-more="devices"[^>]*>자세히 → 접속 기기</);
    const opened: string[] = [];
    const h2 = renderToStaticMarkup(createElement(AdminTabView, props({ onOpenTab: (t) => opened.push(t) })));
    assert.match(h2, /<li data-line="machine"><button[^>]*title="자세히 → Machines"/);
    assert.match(h2, /<li data-line="message"><div/);
  });

  test('⭐ 닫힌 상태엔 바꾸는 단추 없음 — 새로고침 · 고아 세기 · 정리 미리 보기 · 날짜 넘기기 · 자세히 · 끊기 → 접속 기기(길만)', () => {
    const h = html();
    assert.ok(!/회수|지우기|삭제|정리하기/.test(buttons(h).join('|')), buttons(h).join(' | '));
    assert.ok(!/border-red-800/.test(h), '빨간 단추(btnDanger)는 미리 보기 뒤에만');
    for (const b of buttons(h)) assert.ok(/^(새로고침|고아 세기|정리 미리 보기|끊기 → 접속 기기|◀|▶|오늘|7일|30일|자세히 → .+|.*\d{2}:\d{2}.*)$/.test(b), `모르는 단추: ${b}`);
  });

  test('⭐ 3단계 F — 세션 칸 = 접속 기기 탭 [끊기]로 가는 길 하나(끊는 단추 · 빨간 꼴 없음 · 줄마다 끊기 칸 없음)', () => {
    const h = html();
    assert.match(h, /<button type="button" class="ml-auto text-xs text-blue-300 hover:underline" title="세션 끊기는 접속 기기 탭의 MCP 로그인 \[끊기\]에서\(6자리 다시\)" data-disconnect-link="true">끊기 → 접속 기기<\/button>/);
    assert.equal((h.match(/data-disconnect-link/g) ?? []).length, 1);
    assert.match(h, /끊기는 접속 기기 탭 MCP 로그인의 \[끊기\]/);
  });

  test('⭐ 3단계 D5 — 닫힘 = [정리 미리 보기] · 열림 = 서버 목록(꼬리 · 크기 · 시각 · 오래된 것부터) · 합 · 규칙 · 남길 것 까닭 · [N개 지우기 · 합] 하나', () => {
    assert.match(html(), /data-backups-preview="true">정리 미리 보기<\/button>/);
    const h = openPanel();
    assert.ok(!/data-backups-preview/.test(h), '열리면 미리 보기 단추는 숨긴다');
    assert.match(h, /남길 것 = 최근 10개 \+ 마이그레이션 앞\(이름 꼬리 00NN-\) 모두/);
    assert.match(h, /data-backups-summary="true">백업 4개 · 1010 MB → 남김 2개 · 500 MB · 지울 것 2개 · 510 MB</);
    const rows = [...h.matchAll(/data-target="([^"]+)"><td[^>]*>([^<]+)<\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => [m[1], m[2], m[3]]);
    assert.deepEqual(rows, [['81c3753', '81c3753', '250 MB'], ['893428f', '893428f', '260 MB']], '서버 차례 그대로(오래된 것부터)');
    assert.match(h, /data-kept="0045-2a8e025"><span[^>]*>0045-2a8e025<\/span><span[^>]*>마이그레이션 앞<\/span>/);
    assert.match(h, /data-kept="c82538f"><span[^>]*>c82538f<\/span><span[^>]*>최근<\/span>/);
    const danger = [...h.matchAll(/<button class="[^"]*border-red-800[^"]*"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    assert.deepEqual(danger, ['2개 지우기 · 510 MB'], '빨간 단추 = 지우기 하나');
    assert.match(h, /data-prune="true"/);
    assert.match(h, /누르면 6자리를 다시 묻는다/);
    assert.ok(buttons(h).includes('닫기'));
  });

  test('3단계 D5 — 읽는 중 · 지울 것 없음(지우기 단추 없음) · 지우는 중(막힘) · 결과 · 오류 · 폴더를 못 읽음', () => {
    assert.match(html({ backups: { ...CLOSED_BACKUPS, open: true, loading: true } }), /data-backups-panel="true"><p[^>]*>읽는 중…/);
    const none = openPanel({ plan: { ...PLAN, targets: [], targetBytes: 0, count: 2, bytes: PLAN.keptBytes } });
    assert.match(none, /지울 것 없음/);
    assert.ok(!/data-prune/.test(none) && !/border-red-800/.test(none));
    assert.match(openPanel({ busy: true }), /<button class="[^"]*border-red-800[^"]*" disabled=""[^>]*>지우는 중…<\/button>/);
    const done = openPanel({ result: { deleted: [{ label: '81c3753', bytes: 250 * 1024 ** 2 }], skipped: [{ label: '893428f', why: 'kept' }], failed: [], deletedBytes: 250 * 1024 ** 2, after: PLAN } });
    assert.match(done, /data-backups-result="true">1개 지움 · 250 MB · 남길 것이 돼 건너뜀 1</);
    assert.match(openPanel({ error: '영향이 큰 동작입니다' }), /text-red-400">영향이 큰 동작입니다</);
    assert.match(openPanel({ plan: { ...PLAN, unreadable: true } }), /백업 폴더를 못 읽었다/);
  });

  test('⭐ 판정 = 서버가 준 tone 그대로 — .env 의 HUB_TOKEN 있음 = 문제 · hub-ui 설치 넘침 = 주의 · 파일 9/10GB = 주의', () => {
    const h = html();
    assert.match(h, /HUB_TOKEN<\/span><span[^>]*>있음 · 없어야<\/span><span[^>]*>문제<\/span>/);
    assert.match(h, /hub-ui<\/span><span[^>]*>주의<\/span>/);
    assert.match(h, /ws_one<\/span>[\s\S]*?9\.00 GB \/ 10\.0 GB<\/span><span[^>]*>주의<\/span>/);
    const flipped = html({ data: { ...DATA, ops: { ...OPS, env: { ...OPS.env, rows: [{ key: 'HUB_TOKEN', want: 'absent', present: true, tone: 'ok' }] } } } });
    assert.match(flipped, /HUB_TOKEN<\/span><span[^>]*>있음 · 없어야<\/span><span[^>]*>정상<\/span>/, '화면이 판정을 다시 짰다(서버 ok 를 덮음)');
  });

  test('세션 표 — 주소 · 클라이언트 · 에이전트 · 인증 · 쉰 시간 · 끊기 칸 없음', () => {
    const h = html();
    assert.match(h, /data-sessions/);
    assert.match(h, /192\.0\.2\.10/);
    assert.match(h, /CLI/);
    assert.match(h, /ws_one-p-a/);
    assert.match(h, /로그인 없음|인증 없음|none/);
    assert.match(h, /1시간/);
    assert.ok(!/<th[^>]*>[^<]*끊기/.test(h));
  });

  test('히스토리 — 워크스페이스 칩(허브 줄 = 허브) · 날짜 넘기기 · 거르개 둘', () => {
    const h = html();
    assert.match(h, /data-line="notice"[\s\S]*?>허브</);
    assert.match(h, /data-line="message"[\s\S]*?>ws_two</);
    assert.match(h, /aria-label="워크스페이스"/);
    assert.match(h, /aria-label="종류"/);
    assert.match(h, /<option value="ws_one">ws_one 1<\/option>/);
    assert.match(h, /2026-10-01/);
  });

  test('⭐ 고아 셈 — 셈 전 "고아 세기" · 뒤 "다시 세기" + 결과 · 세는 중 막힘 · 지난 셈 표시', () => {
    assert.ok(buttons(html()).includes('고아 세기'));
    const scan = { orphans: 3, onlyOldVersions: 1, brokenRefs: 0, unparsedReports: 0, reportsScanned: 2517, countedAt: at(4), tookMs: 1300, upToDate: false };
    const after = html({ data: { ...DATA, storage: { ...STORAGE, images: { ...STORAGE.images, scan } } } });
    assert.ok(buttons(after).includes('다시 세기'));
    assert.match(after, /고아 3 · 옛 판만 1 · 없는 그림 ref 0/);
    assert.match(after, /그 뒤 새 판 · 그림이 있다/);
    assert.match(html({ scanning: true }), /<button[^>]*disabled=""[^>]*data-scan="true"[^>]*>세는 중…<\/button>|<button[^>]*data-scan="true"[^>]*disabled=""[^>]*>세는 중…/);
  });

  test('읽는 중 · 실패(칸마다)', () => {
    const empty = html({ data: EMPTY_ADMIN, loadedAt: null });
    assert.equal((empty.match(/로딩 중…/g) ?? []).length, 5);
    const fail = html({ data: EMPTY_ADMIN, errors: { ops: true, history: true, usage: true } });
    assert.match(fail, /운영 조회 실패/);
    assert.match(fail, /허브 전체 히스토리 조회 실패/);
    assert.match(fail, /오늘 · 이용 · 오류 · 경고 조회 실패/);
    assert.equal((fail.match(/로딩 중…/g) ?? []).length, 2);
  });

  test('⭐ 2단계 오늘 칸 넷 — MCP 호출 · REST 요청 · 오류(error + critical) · 경고 · 판정 알약 = 서버 tone', () => {
    const h = html();
    assert.match(h, /data-cell="mcp"><span[^>]*>MCP 호출<\/span><span[^>]*>120<\/span>/);
    assert.match(h, /data-cell="rest"><span[^>]*>REST 요청<\/span><span[^>]*>3,400<\/span>/);
    assert.match(h, /data-cell="errors"><span[^>]*>오류<\/span><span[^>]*>1<\/span>/);
    assert.match(h, /data-cell="warns"><span[^>]*>경고<\/span><span[^>]*>4<\/span>/);
    assert.match(h, /aria-label="오늘 · 이용 · 오류 · 경고"><div[^>]*><h2[^>]*>오늘 · 이용 · 오류 · 경고<\/h2><span[^>]*>문제<\/span>/);
    const okTone = html({ data: { ...DATA, issues: { ...ISSUES, today: { ...ISSUES.today, tone: 'ok' } } } });
    assert.match(okTone, /<h2[^>]*>오늘 · 이용 · 오류 · 경고<\/h2><span[^>]*>정상<\/span>/, '화면이 판정을 다시 짰다(서버 ok 를 덮음)');
    const half = html({ data: { ...DATA, issues: null } });
    assert.match(half, /data-cell="errors"><span[^>]*>오류<\/span><span[^>]*>—<\/span>/, '오류 자료가 아직 없으면 —');
  });

  test('⭐ 2단계 흐름 — 기간 단추(눌린 것) · 줄 넷 · 줄마다 제 척도(가장 큰 날 = 100%) · 날마다 막대 · 마우스 글 · 표로 보기', () => {
    const h = html();
    assert.match(h, /data-period="7"[^>]*>7일<|aria-pressed="true"[^>]*data-period="7"/);
    assert.match(h, /aria-pressed="true"[^>]*data-period="7"/);
    assert.match(h, /aria-pressed="false"[^>]*data-period="30"/);
    const rows = [...h.matchAll(/data-flow-row="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(rows, ['mcp', 'rest', 'errors', 'warns']);
    const restRow = h.slice(h.indexOf('data-flow-row="rest"'), h.indexOf('data-flow-row="errors"'));
    assert.equal((restRow.match(/data-bar="/g) ?? []).length, 7);
    assert.match(restRow, /title="2026-10-07 · REST 요청 3,400" data-bar="2026-10-07"><div[^>]*style="height:100%"/, 'REST 의 가장 큰 날 = 100%');
    const mcpRow = h.slice(h.indexOf('data-flow-row="mcp"'), h.indexOf('data-flow-row="rest"'));
    assert.match(mcpRow, /data-bar="2026-10-07"><div[^>]*style="height:100%"/, 'MCP 는 제 척도(REST 3,400 에 묶이지 않는다)');
    assert.match(mcpRow, /data-bar="2026-10-03"><div[^>]*style="height:0%"/, '0 인 날은 막대 0');
    assert.match(mcpRow, /합 790 · 가장 많은 날 160/);
    assert.match(h, /<summary[^>]*>표로 보기<\/summary>/);
    assert.match(h, /data-flow-table[\s\S]*?<td[^>]*>2026-10-07<\/td><td[^>]*>160<\/td><td[^>]*>3,400<\/td><td[^>]*>1<\/td><td[^>]*>6<\/td>/);
    assert.match(html({ days: 30 }), /aria-pressed="true"[^>]*data-period="30"/);
  });

  test('⭐ 2단계 위 열 — 툴(외 N) · 에이전트(모름) · 경로 · 주소(끝자리 · 허브 PC) · 많은 오류 · 경고(수준 · 마지막)', () => {
    const h = html();
    assert.match(h, /get_report<\/span><span[^>]*>300<\/span>/);
    assert.match(h, /외 3/);
    assert.match(h, /\(모름\)<\/span><span[^>]*>7<\/span>/);
    assert.match(h, /GET \/agents\/:id\/inbox<\/span><span[^>]*>9,000<\/span>/);
    assert.match(h, /\*\.10<\/span><span[^>]*>MCP 500 · REST 9,000<\/span>/);
    assert.match(h, /\*\.1 · 허브 PC<\/span>/);
    assert.match(h, /rest\.client_error<\/span><span[^>]*>경고 21 · 마지막 /);
    assert.match(h, /보관 — 이용 90일 · 오류 · 경고 30일/);
    const empty = html({ data: { ...DATA, usage: { ...USAGE, tools: [], more: { ...USAGE.more, tools: 0 } } } });
    assert.match(empty, /<h3[^>]*>툴<\/h3><\/div><p[^>]*>없음<\/p>/);
  });

  test('.env 없음 · 기동 기록 없음 · 이 프로세스 줄 없음 · 로그 자리 모름', () => {
    const h = html({
      data: {
        ...DATA,
        ops: { ...OPS, env: { ...OPS.env, file: false }, boots: { ...OPS.boots, current: false } },
        storage: { ...STORAGE, logs: null },
      },
    });
    assert.match(h, /\.env 없음/);
    assert.match(h, /이 프로세스의 기동 줄이 없다/);
    assert.match(h, /로그 자리를 모른다/);
    assert.match(html({ data: { ...DATA, ops: { ...OPS, boots: { ...OPS.boots, skipped: true } } } }), /기동 기록 표 없음/);
  });

  test('⭐ source install (audit #3780 M5) — its own title and note · no .env is not shown as a problem · no run-folder rows', () => {
    const h = html({ data: { ...DATA, ops: { ...OPS, mode: 'source', env: { file: false, rows: [], places: null, tone: 'ok' } } } });
    assert.match(h, /소스 설치 \.env\(선택\)/);
    assert.match(h, /없어도 된다/);
    assert.doesNotMatch(h, /\.env 없음/, 'a missing .env is fine for a source install');
    assert.doesNotMatch(h, /실행 폴더 \.env/);
  });

  test('⭐ 설치 꾸러미 허브 — 꾸러미 커밋 · 개발 확인용 · 커밋 시각 · 설치 꾸러미 · OS · 꾸러미 Node · 이 PC 와 · 꾸러미 .env · 자리 규칙 · 꾸러미 파일 ↔ 도장(판정 = 서버 tone 그대로)', () => {
    const h = html({ data: { ...DATA, ops: PKG_OPS } });
    assert.match(h, /꾸러미 커밋<\/span><span[^>]*><span class="font-mono">abc1234 · 개발 확인용\(커밋 안 한 수정으로 만든 꾸러미\)<\/span>/);
    assert.match(h, /커밋 시각<\/span>/);
    assert.match(h, /기동 갈래<\/span><span[^>]*>설치 꾸러미<\/span>/);
    assert.match(h, /꾸러미 OS<\/span><span[^>]*><span class="font-mono">win32-x64<\/span>/);
    assert.match(h, /꾸러미 Node<\/span><span[^>]*>v24\.11\.0\(ABI 137\)<\/span>/);
    assert.match(h, /이 PC 와<\/span><span[^>]*><span data-machine="true">맞음\(Node ABI · OS\)<\/span>/);
    assert.match(h, /지금 Node<\/span>/);
    assert.match(h, /aria-label="꾸러미 \.env"|>꾸러미 \.env</);
    assert.match(h, /HUB_TOKEN<\/span><span[^>]*>있음 · 없어야<\/span><span[^>]*>주의<\/span>/, '서버가 준 warn 그대로');
    assert.match(h, /data-places="true"><span[^>]*>자리 규칙<\/span><span[^>]*>[^<]*<\/span><span[^>]*>문제<\/span>/);
    assert.match(h, />꾸러미 파일 ↔ 도장\(sha256\)</);
    assert.match(h, /꾸러미<\/span><span[^>]*>문제<\/span><span[^>]*>빠지거나 내용이 도장과 다름[^<]*· 빠짐 1 · 내용 다름 1 · 꾸러미에만 2 · hub\.cjs, better-sqlite3\/build\/Release\/better_sqlite3\.node<\/span>/);
    assert.ok(!/실행 폴더 \.env|node_modules ↔ package-lock|라이브 커밋|배포가 멈춘다/.test(h), '꾸러미 화면에 실행 폴더 글이 남았다');
    assert.match(h, /data-boots[\s\S]*?· 설치 꾸러미<\/li>/);
    const none = html({ data: { ...DATA, ops: { ...PKG_OPS, env: { ...PKG_OPS.env, file: false }, package: { ...PKG_OPS.package!, machine: false } } } });
    assert.match(none, /\.env 없음 — 다음 기동\(pm2 start\)이 멈춘다/);
    assert.match(none, /안 맞음 — 다음 기동이 멈춘다/);
    const run = html();
    assert.ok(!/data-places|data-machine|꾸러미 커밋|꾸러미 \.env|꾸러미 파일|설치 꾸러미/.test(run), '실행 폴더 화면에 꾸러미 칸이 생겼다');
    assert.match(run, /라이브 커밋/);
  });

  describe('영어', () => {
    after(async () => setLang('ko'));
    test('⭐ 영어 화면에 한글 0 · 메뉴 이름 Admin', async () => {
      await setLang('en');
      const scan = { orphans: 3, onlyOldVersions: 1, brokenRefs: 0, unparsedReports: 0, reportsScanned: 2517, countedAt: at(4), tookMs: 1300, upToDate: false };
      const statsOnly = { ...EMPTY_ADMIN, usage: USAGE, issues: { ...ISSUES, keys: [] } };
      const result = { deleted: [{ label: 'x', bytes: 1 }], skipped: [{ label: 'y', why: 'kept' as const }, { label: 'z', why: 'gone' as const }], failed: [{ label: 'w', code: 'EBUSY' }], deletedBytes: 1, after: PLAN };
      for (const h of [html(), html({ data: EMPTY_ADMIN }), html({ data: EMPTY_ADMIN, errors: { ops: true, storage: true, devices: true, history: true, usage: true } }), html({ data: { ...DATA, storage: { ...STORAGE, images: { ...STORAGE.images, scan } } } }), html({ data: statsOnly, errors: { issues: true } }), openPanel({ result }), openPanel({ busy: true, plan: { ...PLAN, unreadable: true } }), openPanel({ plan: { ...PLAN, targets: [] } }), html({ backups: { ...CLOSED_BACKUPS, open: true, loading: true } }), html({ data: { ...DATA, ops: PKG_OPS } }), html({ data: { ...DATA, ops: { ...PKG_OPS, env: { ...PKG_OPS.env, file: false }, package: { ...PKG_OPS.package!, machine: null }, deps: [{ ...PKG_OPS.deps[0], state: 'drift' }, { ...PKG_OPS.deps[0], state: 'no_stamp' }] } } })]) {
        const m = /[가-힣]/.exec(h);
        assert.equal(m, null, `한글 — …${m ? h.slice(Math.max(0, m.index - 80), m.index + 40) : ''}…`);
      }
      assert.match(html(), /<h1[^>]*>Admin<\/h1>/);
      assert.match(html(), /Details → Files/);
    });
  });
});
