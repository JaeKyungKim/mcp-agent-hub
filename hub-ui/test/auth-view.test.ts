// 2a-1 ⑤ 접속 기기 탭 MCP 로그인 칸 — 서버 뷰와 키 · 표시 규칙 · 구독 effect(JSX 없음 — 돌연변이 실행기 auth-overview 가 돌린다).
// ⑥ = 11-09 개편(Claude Design 2차 시안)의 새 규칙 — authView.ts · devicesView.ts 의 순수 함수(주소 카드 인증 배지 · 브라우저 이름 · 할 일 수 ·
//   경고판 꼴 · 2a-3 준비 · 출처 막대 · 대시보드 로그인 끝 풀이 · 클라이언트 칸)를 여기서 본다(devices-view.test.tsx 는 JSX 라 실행기 밖).
// 그려 보기(JSX)는 test/auth-panels.test.tsx.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  AUTH_CHANGE_LABEL,
  DAILY_COUNT_NOTE,
  approvedViaText,
  authBadge,
  authBadgeCounts,
  browserName,
  clientKindText,
  clientKindTitle,
  clientNameView,
  dailyTotals,
  decidePath,
  familyEndNote,
  familyExtendBlocked,
  leftText,
  loginEndNote,
  noticeBandText,
  noticeKindText,
  noticeTone,
  openNoticeCount,
  readiness,
  shareBar,
  readTotals,
  shellTotals,
  shouldNotify,
  threeDaysZero,
  todoCount,
  unauthenticatedSources,
  untokenedReadSources,
  untokenedShellSources,
  waitingBandText,
  waitingSub,
  waitingTitle,
} from '../src/components/devices/authView';
import { clientParts } from '../src/components/devices/devicesView';
import { setLang } from '../src/i18n';
import { ko } from '../src/i18n/ko';
import { en } from '../src/i18n/en';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function keysOf(src: string, start: string, min: number): string[] {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `블록을 못 찾음: ${start}`);
  const rest = src.slice(at + start.length);
  const stop = rest.search(/^}/m);
  assert.ok(stop > 0, `블록 끝을 못 찾음: ${start}`);
  const keys = [...rest.slice(0, stop).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
  assert.ok(keys.length >= min, `키가 너무 적다(${keys.length}) — 파싱이 헛돈다: ${start}`);
  return keys.sort();
}

describe('① 서버 뷰와 UI 의 키가 같다', () => {
  const server = read('../../src/auth/oauth/dashboard.ts');
  const ui = read('../src/components/devices/authView.ts');
  for (const [name, min] of [
    ['WaitingView', 8],
    ['FamilyView', 12],
    ['ScriptTokenView', 8],
    ['ShellDailyView', 5],
    ['DeviceTokenView', 11],
    ['BrowserView', 7],
    ['DailyView', 5],
    ['NoticeView', 11],
    ['AuthOverview', 10],
  ] as const) {
    test(`⭐ ${name}`, () => {
      assert.deepEqual(keysOf(ui, `export interface ${name} {`, min), keysOf(server, `export interface ${name} {`, min));
    });
  }
  test('구독 라벨이 서버가 보내는 것과 같다(auth-changes.ts)', () => {
    const src = read('../../src/auth/auth-changes.ts');
    assert.equal(src.match(/export const AUTH_CHANGE_LABEL = '([^']+)';/)?.[1], AUTH_CHANGE_LABEL);
  });
  test('⭐ 대시보드 로그인 줄(GET /auth/sessions · 11-09) — 서버가 싣는 칸 = 화면 SessionRow 의 칸 · 본문에 허브 시각', () => {
    const login = read('../../src/auth/login.ts');
    const body = login.slice(login.indexOf('export function sessionsRequest'));
    const literal = body.slice(body.indexOf('.map((s) => ({'), body.indexOf('}));'));
    const serverKeys = [...literal.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).sort();
    assert.ok(serverKeys.length >= 8, `칸이 너무 적다 — 파싱이 헛돈다(${serverKeys.length})`);
    assert.deepEqual(keysOf(read('../src/auth/LoginSessions.tsx'), 'export interface SessionRow {', 8), serverKeys);
    assert.match(body, /body: \{ sessions: rows, now: new Date\(now\)\.toISOString\(\) \}/);
  });
});

describe('② 표시 규칙', () => {
  test('세션 배지 · 클라이언트 종류', () => {
    assert.deepEqual(['oauth', 'device', 'script', 'ops', 'none', 'weird'].map(authBadge), ['MCP 로그인', '기기 토큰', '스크립트 토큰', '운영 토큰', '인증 없음', '인증 없음']);
    assert.deepEqual(['app', 'cli', 'other', 'weird'].map(clientKindText), ['앱(Code 탭)', '로컬 앱', '그 밖', '그 밖']);
  });

  // 11-14 작은 고침 후속 ① — 종류 칸이 cli 를 사전 없이 'CLI' 로 박았다(영어 화면에도 · 데스크톱 앱의 mcp-remote 다리 "MCP CLI Proxy" 도
  //   돌아갈 곳이 루프백 http(0.16.5 = http://127.0.0.1:<포트>/oauth/callback · 윈도 밖은 localhost)라 cli — 터미널로만 읽혔다)
  test('⭐ 종류 칸(11-14 후속 ①) — cli = 사전 라벨 "로컬 앱" + 툴팁(터미널 · 데스크톱 다리) · 허용 화면(approve.ts)과 같은 말 · en · 다른 갈래는 툴팁 없음', async () => {
    const approve = read('../../src/auth/oauth/approve.ts');
    const koCli = approve.match(/kind: \(k: string\): string => \(k === 'app' \? '[^']+' : k === 'cli' \? '([^']+)'/)?.[1];
    const enCli = approve.match(/kind: \(k\) => \(k === 'app' \? '[^']+' : k === 'cli' \? '([^']+)'/)?.[1];
    assert.ok(koCli && enCli, '허용 화면의 종류 글을 못 읽었다 — 꼴이 바뀌었나');
    // 칸이 좁아(md 5.5rem) 라벨은 허용 화면 글의 머리 · 괄호 안(무엇이 이 꼴인가)은 툴팁
    assert.equal(koCli, `${ko.devices.view.kindCli}(터미널 · 데스크톱 다리)`, '허용 화면 ko = 라벨 + (터미널 · 데스크톱 다리)');
    assert.equal(enCli, `${en.devices.view.kindCli.toLowerCase()} (terminal · desktop bridge)`, '허용 화면 en = 라벨(소문자) + (terminal · desktop bridge)');
    assert.equal(clientKindText('cli'), '로컬 앱');
    assert.match(clientKindTitle('cli') ?? '', /^터미널 claude · 데스크톱 앱의 mcp-remote 다리 등 — 돌아갈 곳이 그 머신\(루프백 http\)이라 허브가 둘을 가르지 못합니다/);
    for (const k of ['app', 'other', 'weird']) assert.equal(clientKindTitle(k), undefined, `${k} — 툴팁 없음`);
    await setLang('en');
    try {
      assert.deepEqual(['app', 'cli', 'other'].map(clientKindText), ['App (Code tab)', 'Local app', 'Other']);
      assert.match(clientKindTitle('cli') ?? '', /^Terminal claude · the desktop app's mcp-remote bridge etc\. — /);
    } finally {
      await setLang('ko');
    }
  });

  test('남은 시간', () => {
    const now = Date.parse('2026-11-05T00:00:00Z');
    assert.equal(leftText('2026-11-05T03:12:30Z', now), '3시간 12분 남음');
    assert.equal(leftText('2026-11-05T00:00:20Z', now), '1분 남음');
    assert.equal(leftText('2026-11-07T05:00:00Z', now), '2일 5시간 남음');
    assert.equal(leftText('2026-11-04T23:00:00Z', now), '끝남');
  });

  // 11-14 작은 고침 ② — 데스크톱 앱(mcp-remote 다리)이 "MCP CLI Proxy" 로 보이던 것(리포트 hub-auth-k6 #2276 R7)
  test('⭐ 클라이언트 이름(11-14) — 알려진 다리 이름 = 알아볼 이름 + 자기신고 이름 · 툴팁 · 아니면 등록한 이름 그대로 · 사전에 없는 키 · 이름 없음', async () => {
    assert.deepEqual(clientNameView({ clientName: 'MCP CLI Proxy', clientNameMatch: 'mcp-remote' }), {
      text: 'mcp-remote 다리(데스크톱 앱 등)',
      self: '자기신고 이름 MCP CLI Proxy',
      title: '클라이언트가 "MCP CLI Proxy" 로 등록했습니다 — 알려진 다리가 쓰는 이름이라 알아볼 이름을 함께 보입니다 · 이름은 자기신고라 허브가 확인한 것은 아닙니다',
    });
    assert.deepEqual(clientNameView({ clientName: 'claude-code (mcp-agent-hub)' }), { text: 'claude-code (mcp-agent-hub)', self: null, title: undefined }, '모르는 이름(서버가 칸을 안 싣는다) = 그대로');
    assert.deepEqual(clientNameView({ clientName: 'MCP CLI Proxy', clientNameMatch: 'someday-bridge' }), { text: 'MCP CLI Proxy', self: null, title: undefined }, '사전에 없는 키 = 등록한 이름 그대로');
    assert.equal(clientNameView({ clientName: null }), null);
    await setLang('en');
    try {
      assert.deepEqual(clientNameView({ clientName: 'MCP CLI Proxy', clientNameMatch: 'mcp-remote' })?.text, 'mcp-remote bridge (desktop app etc.)');
      assert.equal(clientNameView({ clientName: 'MCP CLI Proxy', clientNameMatch: 'mcp-remote' })?.self, 'self-reported name MCP CLI Proxy');
    } finally {
      await setLang('ko');
    }
  });

  test('⭐ 알려진 다리 표는 서버 한 곳(src/auth/oauth/client-names.ts) — 그 키 = 사전 knownClient 키(ko · en) · 사전 글 = 서버 표의 ko · en(경고판 · 허용 화면)', () => {
    const src = read('../../src/auth/oauth/client-names.ts');
    const rows = [...src.matchAll(/name: '([^']+)',\s*key: '([^']+)',\s*ko: '([^']+)',\s*en: '([^']+)'/g)].map((m) => ({ name: m[1], key: m[2], ko: m[3], en: m[4] }));
    assert.ok(rows.length >= 1, '서버 표를 못 읽었다 — 꼴이 바뀌었나');
    assert.ok(rows.some((r) => r.name === 'MCP CLI Proxy' && r.key === 'mcp-remote'), 'mcp-remote 가 등록하는 이름');
    assert.deepEqual(Object.keys(ko.devices.view.knownClient).sort(), rows.map((r) => r.key).sort(), '사전 키 = 서버 표의 키');
    assert.deepEqual(Object.keys(en.devices.view.knownClient).sort(), rows.map((r) => r.key).sort());
    const koTable: Record<string, string> = ko.devices.view.knownClient;
    const enTable: Record<string, string> = en.devices.view.knownClient;
    for (const r of rows) {
      assert.equal(koTable[r.key], r.ko, `${r.key} 의 한국어 글이 서버 글(경고판 · 허용 화면)과 같다`);
      assert.equal(enTable[r.key], r.en, `${r.key} 의 영어 글이 서버 허용 화면 글과 같다`);
    }
  });

  test('⭐ MCP 로그인 줄(11-07 F2) — 끝 1시간 안 풀이: 쉬어서 끝 = [연장] 안내 · 상한 = 다시 로그인 · 1시간 밖 = 없음 · [연장] 단추는 상한이면 꺼진다', () => {
    assert.equal(familyEndNote({ endingSoon: false, atCap: false }), null);
    assert.equal(familyEndNote({ endingSoon: false, atCap: true }), null);
    assert.match(familyEndNote({ endingSoon: true, atCap: false }) ?? '', /툴 호출이 24시간 없어 1시간 안에 끝납니다 — \[연장\]하거나/);
    assert.match(familyEndNote({ endingSoon: true, atCap: true }) ?? '', /상한.*연장할 수 없습니다 · 끝나면 그 머신에서 \/mcp 로 다시 로그인/);
    assert.equal(familyExtendBlocked({ atCap: false }), null);
    assert.match(familyExtendBlocked({ atCap: true }) ?? '', /상한에 닿아 연장할 수 없습니다/);
  });

  test('⭐ 띠는 기다리는 요청이 있을 때만 · 알림은 수가 늘 때만(처음 읽은 값은 안 알림)', () => {
    assert.equal(waitingBandText(0), null);
    assert.match(waitingBandText(2) ?? '', /MCP 로그인 승인을 기다리는 요청 2건\(새 브라우저 · 짝짓기\)/);
    assert.equal(shouldNotify(null, 3), false, '처음 읽은 값');
    assert.equal(shouldNotify(0, 1), true);
    assert.equal(shouldNotify(2, 2), false);
    assert.equal(shouldNotify(2, 1), false);
  });

  test('⭐ 기다리는 요청 머리 · 보낼 곳 — 짝짓기는 이름 · 주인 자기신고 · /auth/pairings', () => {
    assert.equal(waitingTitle({ kind: 'browser', ip: '192.168.0.200', name: null, owner: null }), '새 브라우저 · 192.168.0.200');
    assert.equal(waitingTitle({ kind: 'pair', ip: '192.168.0.115', name: 'ubuntu-box', owner: 'jk@box' }), '짝짓기 · ubuntu-box · jk@box(자기신고) · 192.168.0.115');
    assert.equal(waitingTitle({ kind: 'pair', ip: '192.168.0.115', name: 'srv', owner: null }), '짝짓기 · srv(자기신고) · 192.168.0.115');
    assert.equal(decidePath({ kind: 'pair', id: 'pr_1' }), '/auth/pairings/pr_1');
    assert.equal(decidePath({ kind: 'browser', id: 'br_1' }), '/auth/approvals/br_1');
  });

  test('하루 합(오늘 먼저 · 모르는 갈래는 뺀다) · 인증 없는 출처(합 · 많은 순)', () => {
    const daily = [
      { day: '2026-11-05', kind: 'none', ip: '192.168.0.115', client: 'claude-code', sessions: 3 },
      { day: '2026-11-04', kind: 'none', ip: '192.168.0.115', client: 'claude-code', sessions: 2 },
      { day: '2026-11-05', kind: 'oauth', ip: '192.168.0.110', client: 'claude-code', sessions: 4 },
      { day: '2026-11-05', kind: 'none', ip: '192.168.0.200', client: 'mcp-remote', sessions: 1 },
      { day: '2026-11-05', kind: 'mystery', ip: 'x', client: 'y', sessions: 9 },
      { day: '2026-11-04', kind: 'script', ip: '192.168.0.110', client: 'node', sessions: 7 },
    ];
    assert.deepEqual(dailyTotals(['2026-11-05', '2026-11-04', '2026-11-03'], daily), [
      { day: '2026-11-05', none: 4, oauth: 4, device: 0, ops: 0, script: 0 },
      { day: '2026-11-04', none: 2, oauth: 0, device: 0, ops: 0, script: 7 },
      { day: '2026-11-03', none: 0, oauth: 0, device: 0, ops: 0, script: 0 },
    ]);
    assert.deepEqual(unauthenticatedSources(daily), [
      { ip: '192.168.0.115', client: 'claude-code', sessions: 5 },
      { ip: '192.168.0.200', client: 'mcp-remote', sessions: 1 },
    ]);
  });
});

describe('⑤ 2a-2 ⑥ — 셸 쓰기 합 · 경고판 글', () => {
  test('셸 쓰기 합(오늘 먼저 · 모르는 갈래는 뺀다) · 토큰 없는 출처(주소 × 경로 · 많은 순)', () => {
    const rows = [
      { day: '2026-11-05', route: 'claims', kind: 'none', ip: '192.168.0.115', requests: 3 },
      { day: '2026-11-05', route: 'wait', kind: 'none', ip: '192.168.0.115', requests: 5 },
      { day: '2026-11-04', route: 'claims', kind: 'none', ip: '192.168.0.115', requests: 2 },
      { day: '2026-11-05', route: 'images', kind: 'script', ip: '192.168.0.110', requests: 4 },
      { day: '2026-11-05', route: 'wait', kind: 'invalid', ip: '192.168.0.200', requests: 1 },
      { day: '2026-11-05', route: 'wait', kind: 'mystery', ip: 'x', requests: 9 },
      { day: '2026-11-05', route: 'images', kind: 'ops', ip: '127.0.0.1', requests: 2 }, // 2a-3 허브 PC 운영 토큰
    ];
    assert.deepEqual(shellTotals(['2026-11-05', '2026-11-04'], rows), [
      { day: '2026-11-05', none: 8, script: 4, device: 0, invalid: 1, other: 0, ops: 2 },
      { day: '2026-11-04', none: 2, script: 0, device: 0, invalid: 0, other: 0, ops: 0 },
    ]);
    assert.deepEqual(untokenedShellSources(rows), [
      { ip: '192.168.0.115', route: 'claims', requests: 5 },
      { ip: '192.168.0.115', route: 'wait', requests: 5 },
    ]);
  });

  test('읽기 셋 합(3단계 ① · 오늘 먼저 · 갈래 여덟 · 모르는 갈래는 뺀다) · 토큰 없는 출처(주소 × 경로 · 많은 순)', () => {
    const rows = [
      { day: '2026-11-20', route: 'inbox', kind: 'none', ip: '192.168.0.200', requests: 40 },
      { day: '2026-11-20', route: 'inbox', kind: 'script', ip: '192.168.0.115', requests: 7 },
      { day: '2026-11-20', route: 'machines', kind: 'session', ip: '192.168.0.110', requests: 3 },
      { day: '2026-11-20', route: 'machines', kind: 'hub_pc', ip: '127.0.0.1', requests: 5 },
      { day: '2026-11-20', route: 'machine', kind: 'none', ip: '192.168.0.115', requests: 2 },
      { day: '2026-11-19', route: 'inbox', kind: 'none', ip: '192.168.0.200', requests: 60 },
      { day: '2026-11-20', route: 'inbox', kind: 'mystery', ip: 'x', requests: 9 },
    ];
    assert.deepEqual(readTotals(['2026-11-20', '2026-11-19'], rows), [
      { day: '2026-11-20', none: 42, script: 7, device: 0, session: 3, hub_pc: 5, ops: 0, invalid: 0, other: 0 },
      { day: '2026-11-19', none: 60, script: 0, device: 0, session: 0, hub_pc: 0, ops: 0, invalid: 0, other: 0 },
    ]);
    assert.deepEqual(untokenedReadSources(rows), [
      { ip: '192.168.0.200', route: 'inbox', requests: 100 },
      { ip: '192.168.0.115', route: 'machine', requests: 2 },
    ]);
  });

  // 11-13 리포트 #2211 §06 · 묶음 G2 — 화면 이름은 이 한 곳(noticeKindText · authClient · AuthGate 는 로그인 모드 코드만 쓰고 이름 사본이 없다)
  //   남은 빈자리 = 서버 종류와의 대조(화면 쪽만 지켰다) → 서버 글을 읽어 대조한다(BE 를 import 하면 DB 가 열린다)
  test('⭐ 경고판 종류 이름 = 서버 NoticeKind 전부(src/auth/notices.ts) — 새 종류가 원문으로 보이지 않는다 · 이름 사본 없음', () => {
    const m = /export type NoticeKind = ([^;]+);/.exec(read('../../src/auth/notices.ts'));
    assert.ok(m, 'notices.ts 의 NoticeKind 를 못 찾았다 — 시험을 고칠 것');
    const kinds = [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    assert.ok(kinds.length >= 7, `서버 종류를 덜 읽었다: ${kinds}`);
    for (const k of kinds) assert.notEqual(noticeKindText(k), k, `서버 종류 ${k} 에 화면 이름이 없다`);
    for (const f of ['../src/auth/authClient.ts', '../src/auth/AuthGate.tsx', '../src/components/devices/AuthPanels.tsx'])
      assert.doesNotMatch(read(f), /'(로그인 끝|끝 임박|새 기기 요청|토큰 재사용|다른 주소|한 ID 두 기기|기동 뒤 안 돌아옴)'/, `${f} 에 경고판 이름 사본 — noticeKindText 로`);
  });

  test('경고판 — 종류 글 · 열린 high 만 센다 · 띠 글은 0 이면 없음', () => {
    assert.deepEqual(
      ['login_ended', 'ending_soon', 'new_device', 'reuse', 'other_ip', 'agent_two_devices', 'not_returned', 'weird'].map(noticeKindText),
      ['로그인 끝', '끝 임박', '새 기기 요청', '토큰 재사용', '다른 주소', '한 ID 두 기기', '기동 뒤 안 돌아옴', 'weird'],
    );
    assert.equal(
      openNoticeCount([
        { open: true, severity: 'high' },
        { open: true, severity: 'info' },
        { open: false, severity: 'high' },
        { open: true, severity: 'high' },
      ]),
      2,
    );
    assert.equal(noticeBandText(0), null);
    assert.match(noticeBandText(3) ?? '', /허브 알림 3건 — 접속 기기 탭 맨 위 경고판/);
  });
});

describe('⑥ 11-09 개편 — 새 규칙', () => {
  test('⭐ 주소 카드 인증 배지 — 열린 세션의 갈래를 묶어 센다 · 인증 없음 먼저(노랑) · 섞이면 같이 · 모르는 갈래 = 인증 없음 · 없으면 빈 목록', () => {
    const s = (auth: string) => ({ auth });
    assert.deepEqual(authBadgeCounts([]), []);
    assert.deepEqual(authBadgeCounts([s('oauth'), s('none'), s('none'), s('ops'), s('weird'), s('device'), s('script'), s('oauth')]), [
      { kind: 'none', label: '인증 없음', n: 3, warn: true },
      { kind: 'oauth', label: 'MCP 로그인', n: 2, warn: false },
      { kind: 'device', label: '기기 토큰', n: 1, warn: false },
      { kind: 'script', label: '스크립트 토큰', n: 1, warn: false },
      { kind: 'ops', label: '운영 토큰', n: 1, warn: false },
    ]);
    assert.deepEqual(authBadgeCounts([s('oauth')]), [{ kind: 'oauth', label: 'MCP 로그인', n: 1, warn: false }], '인증 없음이 없으면 노랑 없음');
  });

  test('⭐ 브라우저 이름 — Edge · Opera 는 Chrome 꼴을, Chrome 은 Safari 꼴을 같이 싣는다 · Android · iPhone 이 Linux · Mac 보다 먼저 · 모르면 null', () => {
    const chromeWin = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    assert.equal(browserName(chromeWin), 'Chrome 130 · Windows');
    assert.equal(browserName(`${chromeWin} Edg/131.0.2903.70`), 'Edge 131 · Windows');
    assert.equal(browserName(`${chromeWin} OPR/115.0.0.0`), 'Opera 115 · Windows');
    assert.equal(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15'), 'Safari 27.2 · Mac');
    assert.equal(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'Firefox 140 · Linux');
    assert.equal(browserName('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'), 'Chrome 130 · Android');
    assert.equal(
      browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'),
      'Safari 18.1 · iPhone',
    );
    assert.equal(browserName('curl/8.5.0'), null);
    assert.equal(browserName(null), null);
    assert.equal(browserName(''), null);
  });

  test('⭐ 기다리는 요청 둘째 줄 — 새 브라우저 = 브라우저 이름 · 짝짓기 = 머신 이름 · 주인(자기신고 · User-Agent 를 안 본다)', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    assert.equal(waitingSub({ kind: 'browser', ua, name: null, owner: null }), 'Chrome 130 · Windows');
    assert.equal(waitingSub({ kind: 'browser', ua: 'odd-agent/1', name: null, owner: null }), 'odd-agent/1');
    assert.equal(waitingSub({ kind: 'browser', ua: null, name: null, owner: null }), '(브라우저 모름)');
    assert.equal(waitingSub({ kind: 'pair', ua: 'curl/8.5.0', name: 'ubuntu-box', owner: 'jk@box' }), 'ubuntu-box · jk@box(자기신고)');
    assert.equal(waitingSub({ kind: 'pair', ua, name: 'srv', owner: null }), 'srv(자기신고)');
  });

  test('⭐ 할 일 수 = 기다리는 요청 + 열린 high 알림(띠 · 배지와 같은 기준) · 경고판 꼴 = high 빨강 · 닫힘 흐리게', () => {
    const notices = [
      { open: true, severity: 'high' },
      { open: true, severity: 'info' },
      { open: false, severity: 'high' },
    ];
    assert.equal(todoCount([{}, {}], notices), 3);
    assert.equal(todoCount([], []), 0);
    assert.deepEqual(notices.map(noticeTone), ['high', 'normal', 'closed']);
  });

  test('⭐ 2a-3 준비 — 사흘 0 = 오늘 · 어제 · 그제 모두 0(날이 셋에 못 미치면 아니다) · 준비 = MCP · 셸 둘 다', () => {
    assert.equal(threeDaysZero([0, 0, 0]), true);
    assert.equal(threeDaysZero([0, 0, 1]), false);
    assert.equal(threeDaysZero([0, 0]), false);
    assert.equal(threeDaysZero([]), false);
    const z = [{ none: 0 }, { none: 0 }, { none: 0 }];
    assert.deepEqual(readiness(z, z), { mcp: true, shell: true, ready: true });
    assert.deepEqual(readiness([{ none: 3 }, { none: 0 }, { none: 0 }], z), { mcp: false, shell: true, ready: false });
    assert.deepEqual(readiness(z, [{ none: 0 }, { none: 22 }, { none: 0 }]), { mcp: true, shell: false, ready: false });
    assert.match(DAILY_COUNT_NOTE(), /하루에 시작한 세션 수.*주소 카드의 인증 배지는 지금 열린 세션/);
  });

  test('출처 막대 — 앞 넷은 저마다 · 나머지는 하나로 · 합 1 · 비면 빈 목록', () => {
    assert.deepEqual(shareBar([]), []);
    assert.deepEqual(shareBar([0, 0]), []);
    assert.deepEqual(shareBar([3, 1]), [0.75, 0.25]);
    const s = shareBar([4, 2, 1, 1, 1, 1]);
    assert.equal(s.length, 5);
    assert.deepEqual(s.slice(0, 4), [0.4, 0.2, 0.1, 0.1]);
    assert.ok(Math.abs(s[4] - 0.2) < 1e-9, '나머지 둘을 하나로');
  });

  test('⭐ 대시보드 로그인 — 먼저 닿는 끝의 풀이 · 승인 방식', () => {
    assert.match(loginEndNote('idle', '11-07 22:10'), /^쉬면 끝 11-07 22:10 에 먼저 닿음/);
    assert.match(loginEndNote('absolute', '11-08 17:48'), /^상한 11-08 17:48 에 먼저 닿음 — 끝나면 다시 로그인/);
    assert.deepEqual(['code', 'number', 'other'].map(approvedViaText), ['첫 기기 코드', '번호 맞추기', '번호 맞추기']);
  });

  test('⭐ 클라이언트 칸 두 줄(devicesView) — Code 탭 · CLI = 판 · mcp-remote · 스크립트 = 갈래', () => {
    assert.deepEqual(clientParts({ kind: 'code_tab', name: 'claude-code', versions: ['2.1.317'] }), { title: 'Code 탭', sub: '2.1.317' });
    assert.deepEqual(clientParts({ kind: 'cli', name: 'claude-code', versions: [] }), { title: 'CLI', sub: null });
    assert.deepEqual(clientParts({ kind: 'mcp_remote', name: 'claude-ai', versions: [] }), { title: '데스크톱 채팅', sub: 'mcp-remote' });
    assert.deepEqual(clientParts({ kind: 'mcp_remote', name: 'local-agent', versions: [] }), { title: 'local-agent', sub: 'mcp-remote' });
    assert.deepEqual(clientParts({ kind: 'script', name: 'hub_mcp.py', versions: [] }), { title: 'hub_mcp.py', sub: '스크립트' });
  });
});

describe('④ 구독 effect 는 로그인 상태에만 기댄다(사용자 동작 뒤 다시 읽기는 ref 로)', () => {
  for (const rel of ['../src/components/devices/useAuthOverview.ts', '../src/auth/useAuthWaiting.ts']) {
    test(rel, () => {
      const src = read(rel);
      // 라벨 없이(null) auth 표를 듣는다 — 옛 'auth' 라벨은 같은 이벤트를 받는 연결을 하나 더 열었다(11-14 #2211 대시보드-8)
      assert.match(src, /subscribeChanges\(null, \[AUTH_CHANGE_LABEL\], \(\) => void load\(\)\)/);
      assert.ok(!/subscribeChanges\(AUTH_CHANGE_LABEL,/.test(src), '인증 구독을 라벨로 걸면 연결이 하나 더 열린다');
      assert.match(src, /\}, \[s\.authenticated\]\);?\n/);
      assert.equal((src.match(/subscribeChanges\(/g) ?? []).length, 1);
    });
  }
  // 11-14 리포트 #2211 인증-6 — 수 둘(기다리는 요청 · 열린 high 알림 = openNoticeCount 와 같은 셈)은 서버가 센다(GET /auth/attention ·
  //   같은 셈인지는 서버 시험 test/auth-attention.test.ts 가 overview 와 대조) · 띠가 다시 목록 전체를 받지 않는다
  test('띠 · 배지의 수 = GET /auth/attention 의 두 수(열린 high 알림 · 2a-2 ⑥) — /auth/overview 전체를 받지 않는다', () => {
    const src = read('../src/auth/useAuthWaiting.ts');
    assert.match(src, /\.get<AuthAttention>\(`\$\{API\}\/auth\/attention`\)/);
    assert.match(src, /const next: AuthAttention = \{ waiting: r\.data\.waiting, notices: r\.data\.notices \}/);
    assert.ok(!/\/auth\/overview/.test(src.replace(/^\s*\/\/.*$/gm, '')), '띠가 다시 /auth/overview 전체를 받는다');
  });
  test('App 이 띠 · 배지를 건다', () => {
    const app = read('../src/App.tsx');
    assert.match(app, /const authWaiting = useAuthWaiting\(\);/);
    assert.match(app, /<AuthWaitingBandView count=\{authWaiting\} onOpen=\{\(\) => setTab\('devices'\)\} \/>/);
    // 배지 = 레일 · 폰 막대의 접속 기기 칸(11-06 내비 개편 — 그려 보기는 nav-view.test.tsx)
    // 배지 수 = 기다리는 요청 + 열린 경고판 알림(2a-2 ⑥)
    assert.match(app, /<NavRail tab=\{tab\} waiting=\{authWaiting\.waiting \+ authWaiting\.notices\} \/>/);
    assert.match(app, /<MobileBar tab=\{tab\} waiting=\{authWaiting\.waiting \+ authWaiting\.notices\} account=\{account\} \/>/);
  });
});
