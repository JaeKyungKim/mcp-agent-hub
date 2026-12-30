// 접속 기기 탭 그려 보기 — 2a-1 ⑤ · 2a-2 ⑥ · 11-07 F2 · 11-09 Claude Design 2차 시안 개편
// (src/components/devices/{DevicesPage,AuthPanels}.tsx · src/auth/{LoginSessions,AuthWaitingBand}.tsx).
// 지키는 것: 탭 순서(머리 → 할 일 → 주소별 접속 → 로그인 · 자격 → 지표) · 할 일은 있을 때만 · 허용 단추(두 자리 · 승인된 기기) · 경고판(실제 종류 ·
//   high 빨강 · 닫힘 흐리게) · MCP 로그인 줄(주소 + 로그인 시각 · 에이전트 안 실음 · 흐르는 숫자 · 상한 · [연장] · [끊기]) · 짝지은 머신(끝남 빨강 ·
//   곧 노랑) · 승인된 브라우저(브라우저 이름 · 승인 방식) · 대시보드 로그인(쉬면 끝 · 상한 · 허브 값만) · 지표(사흘 0 · 하루 셈 풀이) · 주소 카드 인증 배지.
// 규칙 · 키 대조 · 구독 effect = test/auth-view.test.ts(JSX 없음 — 돌연변이 실행기가 돌린다) · 이 파일은 JSX 라 실행기 밖(돌연변이는 손으로).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { BrowsersCard, FamilyCard, MetricsSection, PairedMachinesCard, TodoSection, type AuthPartProps } from '../src/components/devices/AuthPanels';
import { AuthWaitingBandView } from '../src/auth/AuthWaitingBand';
import { LoginSessionList, type SessionList } from '../src/auth/LoginSessions';
import { ClientRow, DevicesTabView, type DevicesTabViewProps } from '../src/components/devices/DevicesPage';
import type { AuthOverview, NoticeView } from '../src/components/devices/authView';
import type { AuthActions } from '../src/components/devices/useAuthOverview';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const html = (el: ReactElement) => renderToStaticMarkup(el);

const NOW = Date.parse('2026-11-05T03:00:00Z');
/** 흐르는 숫자는 브라우저 시계 + 시계 차로 센다 — 시계 차를 NOW − 30초에 맞춰 그 시각의 숫자를 본다(그리는 사이 몇 ms 가 흘러도 같은 분) */
const skewAt = (t: number) => t - Date.now();
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';

const notice = (o: Partial<NoticeView>): NoticeView => ({
  id: 'ntc_aaaaaaaaaaaa',
  kind: 'login_ended',
  targetKind: 'client',
  targetRef: 'cli_x',
  severity: 'high',
  text: '허브 PC 의 허브 로그인이 끝났습니다',
  createdAt: '2026-11-05T02:00:00Z',
  resolvedAt: null,
  ackedAt: null,
  ackedBy: null,
  open: true,
  toAgents: false,
  ...o,
});

const overview = (o: Partial<AuthOverview> = {}): AuthOverview => ({
  now: new Date(NOW).toISOString(),
  thisBrowserApproved: true,
  notices: [],
  waiting: [
    { id: 'br_1', kind: 'browser', ip: '192.168.0.200', ua: CHROME_WIN, name: null, owner: null, createdAt: '2026-11-05T02:58:00Z', expiresAt: '2026-11-05T03:08:00Z' },
    { id: 'pr_1', kind: 'pair', ip: '192.168.0.115', ua: 'curl/8.5', name: 'ubuntu-box', owner: 'jk@box', createdAt: '2026-11-05T02:59:00Z', expiresAt: '2026-11-05T03:09:00Z' },
  ],
  families: [
    {
      id: 'fam_a',
      clientName: 'claude-code (mcp-agent-hub)',
      clientKind: 'cli',
      startedAt: '2026-11-04T03:30:00Z',
      endsAt: '2026-11-05T03:30:00Z',
      capAt: '2026-11-17T19:00:00Z',
      atCap: false,
      lastCallAt: '2026-11-05T02:59:00Z',
      extendedAt: null,
      lastRefreshAt: null,
      startIp: '192.168.0.110',
      lastIp: '192.168.0.110',
      openSessions: 2,
      endingSoon: true,
      scriptTokens: [
        {
          id: 'st_0123456789abcdef',
          note: 'run-on-machine.sh',
          issuedAgent: 'team_a-sims-b',
          issuedIp: '192.168.0.110',
          createdAt: '2026-11-05T01:00:00Z',
          lastUsedAt: '2026-11-05T02:50:00Z',
          lastIp: '192.168.0.110',
          openSessions: 1,
        },
      ],
    },
  ],
  deviceTokens: [
    {
      id: 'dvt_1',
      name: 'ubuntu-box',
      ownerLabel: 'jk@box',
      boundIp: '192.168.0.115',
      createdAt: '2026-10-10T00:00:00Z',
      expiresAt: '2026-11-08T00:00:00Z',
      lastUsedAt: null,
      lastIp: null,
      expired: false,
      endingSoon: true,
      openSessions: 0,
    },
  ],
  browsers: [{ ref: 'abcd1234', label: SAFARI_MAC, approvedVia: 'code', approvedAt: '2026-11-04T00:00:00Z', lastSeenAt: null, ip: '192.168.0.110', current: true }],
  days: ['2026-11-05', '2026-11-04', '2026-11-03'],
  daily: [{ day: '2026-11-05', kind: 'none', ip: '192.168.0.115', client: 'claude-code', sessions: 3 }],
  shellDaily: [
    { day: '2026-11-05', route: 'claims', kind: 'none', ip: '192.168.0.115', requests: 4 },
    { day: '2026-11-05', route: 'wait', kind: 'script', ip: '192.168.0.110', requests: 9 },
  ],
  ...o,
});
const noop = () => {};
const actions: AuthActions = {
  onNumber: noop,
  onDecide: noop,
  onRevokeFamily: noop,
  onExtendFamily: noop,
  onExtendToken: noop,
  onRevokeToken: noop,
  onRevokeBrowser: noop,
  onRevokeScript: noop,
  onAckNotice: noop,
};
const parts = (o: Partial<AuthPartProps> = {}): AuthPartProps => ({ data: overview(), skewMs: skewAt(NOW - 30_000), numbers: {}, actions, ...o });
const buttonOf = (h: string, label: string) => h.match(new RegExp(`<button[^>]*>(?:<svg.*?</svg>)?${label}</button>`))?.[0] ?? assert.fail(`단추 없음: ${label}`);

describe('할 일', () => {
  test('⭐ 있을 때만 — 기다리는 요청도 알림도 없으면 칸이 없다 · 수 = 기다리는 요청 + 열린 high 알림', () => {
    assert.equal(html(createElement(TodoSection, parts({ data: overview({ waiting: [], notices: [] }) }))), '');
    const h = html(createElement(TodoSection, parts({ data: overview({ notices: [notice({}), notice({ id: 'ntc_b', severity: 'info', kind: 'ending_soon' })] }) })));
    assert.match(h, /<h2[^>]*>할 일<\/h2><span[^>]*>3<\/span>/, '기다리는 둘 + 열린 high 하나(info 는 안 센다)');
    assert.ok(h.indexOf('기다리는 요청') < h.indexOf('경고판'), '기다리는 요청 → 경고판');
  });

  test('⭐ 기다리는 요청 — 새 브라우저 = 브라우저 이름 · 짝짓기 = 머신 이름 · 주인(자기신고) · 남은 시간 · 두 자리를 넣어야 허용 · 기기가 아니면 둘 다 꺼짐', () => {
    const h = html(createElement(TodoSection, parts()));
    // 남은 시간은 첫 줄(둘째 줄은 좁으면 잘린다 — 폰)
    assert.match(h, /새 브라우저<\/span><span[^>]*>192\.168\.0\.200<\/span><span[^>]*>8분 남음<\/span>/);
    assert.match(h, />Chrome 130 · Windows · 요청 \d\d-\d\d \d\d:\d\d</);
    assert.match(h, /짝짓기<\/span><span[^>]*>192\.168\.0\.115<\/span><span[^>]*>9분 남음<\/span>/);
    assert.match(h, />ubuntu-box · jk@box\(자기신고\) · 요청 \d\d-\d\d \d\d:\d\d</);
    assert.doesNotMatch(h, /노트북 이름/, '짝짓기는 머신이 밝힌 이름 · 주인이지 노트북 이름이 아니다');
    assert.match(h, /두 자리 번호/);
    assert.match(buttonOf(h, '허용'), /disabled=""/);
    const one = overview({ waiting: overview().waiting.slice(0, 1) });
    assert.doesNotMatch(buttonOf(html(createElement(TodoSection, parts({ data: one, numbers: { br_1: '47' } }))), '허용'), /disabled=""/);
    const notDevice = html(createElement(TodoSection, parts({ data: { ...one, thisBrowserApproved: false }, numbers: { br_1: '47' } })));
    assert.match(notDevice, /이 브라우저는 승인된 기기가 아니라 허용할 수 없습니다/);
    assert.match(buttonOf(notDevice, '허용'), /disabled=""/);
    assert.match(buttonOf(notDevice, '거절'), /disabled=""/);
    assert.match(h, /틀리면 그 요청은 끝납니다 · 허용 · 거절은 6자리를 다시 묻습니다/);
  });

  test('⭐ 경고판 — 실제 종류 글 · high 빨강 · 줄마다 생김 시각 + 에이전트에게 싣는지 · 열린 것만 [확인] · 닫힌 것은 흐리게 · 기다리는 요청이 없어도 칸', () => {
    const notices = [notice({}), notice({ id: 'ntc_c', kind: 'other_ip', severity: 'info', text: '다른 주소 글', toAgents: true }), notice({ id: 'ntc_b', kind: 'reuse', text: '재사용 글', ackedAt: '2026-11-05T02:30:00Z', ackedBy: 'abcdefghijkl', open: false })];
    const h = html(createElement(TodoSection, parts({ data: overview({ waiting: [], notices }) })));
    assert.doesNotMatch(h, /기다리는 요청/);
    assert.match(h, /열린 알림 2/);
    assert.match(h, /bg-red-900\/20[^>]*><div[^>]*><div[^>]*><span[^>]*red[^>]*>로그인 끝<\/span> <span[^>]*>허브 PC 의 허브 로그인이 끝났습니다/);
    assert.match(h, /<span[^>]*amber[^>]*>다른 주소<\/span>/, 'high 아닌 것은 노랑');
    assert.match(h, /로그인이 끝났습니다.*?생김 \d\d-\d\d \d\d:\d\d · 에이전트에게는 싣지 않습니다.*?다른 주소 글.*?생김 \d\d-\d\d \d\d:\d\d · 인증된 에이전트의 다음 툴 응답에 한 번 실립니다/s);
    assert.equal((h.match(/>확인<\/button>/g) ?? []).length, 2, '열린 것에만 단추');
    assert.match(h, /opacity-70[^>]*><div[^>]*>확인 [^<]* · 토큰 재사용 · 재사용 글/);
    assert.doesNotMatch(h, /토큰 없는 셸 쓰기 \d+건/, '시안의 샘플 알림은 없다');
    const onlyClosed = html(createElement(TodoSection, parts({ data: overview({ waiting: [], notices: [notices[2]] }) })));
    assert.match(onlyClosed, /열린 알림 없음/);
    assert.doesNotMatch(onlyClosed, /<h2[^>]*>할 일<\/h2><span/, '셀 것이 없으면 수 배지 없음');
  });
});

describe('로그인 · 자격', () => {
  test('⭐ MCP 로그인 줄 — 주소 + 로그인 시각으로 가른다(클라이언트 이름은 작은 글 · 에이전트 안 실음) · 종류 · 열린 세션 · 마지막 툴 호출', () => {
    const h = html(createElement(FamilyCard, parts()));
    assert.match(h, /<div class="font-mono text-sm text-white">192\.168\.0\.110<\/div><div[^>]*>로그인 \d\d-\d\d \d\d:\d\d<span class="text-gray-500"> · claude-code \(mcp-agent-hub\)<\/span>/);
    // 11-14 후속 ① — 종류 칸 = 사전 라벨(옛 'CLI' 는 사전 밖) + 툴팁(무엇이 이 꼴인가 — 칸이 좁다)
    assert.match(h, /<span class="text-xs text-gray-300" title="터미널 claude · 데스크톱 앱의 mcp-remote 다리 등 — [^"]+">로컬 앱<\/span>/);
    assert.doesNotMatch(h, />CLI</, '옛 글(사전 밖)');
    assert.match(h, /연장은 6자리 확인 · 상한은 넘을 수 없음/);
    assert.doesNotMatch(h.replace(/받은 에이전트/g, ''), /에이전트/, '에이전트 이름을 싣지 않는다(소유자 11-07)');
  });

  test('⭐ 알려진 다리 이름(11-14 · "MCP CLI Proxy" = mcp-remote) — 알아볼 이름 + 자기신고 이름 작은 글 + 툴팁 · 모르는 이름은 예전 줄 그대로', () => {
    const fam = { ...overview().families[0], clientName: 'MCP CLI Proxy', clientNameMatch: 'mcp-remote' };
    const h = html(createElement(FamilyCard, parts({ data: overview({ families: [fam] }) })));
    assert.match(
      h,
      /로그인 \d\d-\d\d \d\d:\d\d<span class="text-gray-500" title="클라이언트가 &quot;MCP CLI Proxy&quot; 로 등록했습니다 — [^"]*허브가 확인한 것은 아닙니다"> · mcp-remote 다리\(데스크톱 앱 등\)<span class="text-gray-600"> · 자기신고 이름 MCP CLI Proxy<\/span><\/span>/,
    );
    const plain = html(createElement(FamilyCard, parts({ data: overview({ families: [{ ...overview().families[0], clientName: 'MCP CLI Proxy' }] }) })));
    assert.match(plain, /로그인 \d\d-\d\d \d\d:\d\d<span class="text-gray-500"> · MCP CLI Proxy<\/span><\/div>/, '서버가 알려진 이름이라 하지 않으면(칸 없음) 등록한 이름 그대로(title 없음)');
  });

  test('⭐ MCP 로그인 줄(11-07 F2) — 흐르는 남은 시간(허브 시계) · 상한 · [연장] · [끊기] · 끝 1시간 안 풀이', () => {
    const h = html(createElement(FamilyCard, parts({ skewMs: skewAt(NOW) })));
    assert.match(h, /남은 시간 <\/span><span[^>]*amber[^>]*>(29:5\d|30:00)<\/span>/, '끝 03:30 − NOW 03:00 = 30분 · 곧 끝 = 노랑');
    assert.match(h, /상한 \d\d-\d\d \d\d:\d\d/);
    assert.doesNotMatch(buttonOf(h, '연장'), /disabled=""/, '상한 전이면 켜진다');
    assert.ok(buttonOf(h, '끊기'), '[끊기] = 회수');
    assert.match(h, /툴 호출이 24시간 없어 1시간 안에 끝납니다 — \[연장\]하거나/);
    assert.equal((h.match(/>끊기<\/button>/g) ?? []).length, 1, 'MCP 로그인 줄마다 끊기');
    assert.match(h, /쓰는 동안 이어집니다 — 툴 호출이 24시간 없으면 끝/);
  });

  test('⭐ 상한에 닿은 로그인 — [연장] 꺼짐 + 까닭 글 · 끝 1시간 안이면 다시 로그인 풀이 · 마지막 연장 시각', () => {
    const fam = { ...overview().families[0], atCap: true, capAt: '2026-11-05T03:30:00Z', extendedAt: '2026-11-05T02:00:00Z' };
    const soon = html(createElement(FamilyCard, parts({ data: overview({ families: [fam] }) })));
    const ext = buttonOf(soon, '연장');
    assert.match(ext, /disabled=""/);
    assert.match(ext, /title="상한에 닿아 연장할 수 없습니다/);
    assert.match(soon, /상한\(로그인 14일째 새벽 · 옛 로그인은 로그인 \+ 24시간\)이라 1시간 안에 끝납니다/);
    assert.match(soon, /\(지금 끝 = 상한\)/);
    assert.match(soon, / · 연장 \d\d-\d\d \d\d:\d\d/);
    const later = html(createElement(FamilyCard, parts({ data: overview({ families: [{ ...fam, endingSoon: false }] }) })));
    assert.match(later, /<div class="mt-2 text-xs text-amber-300">상한에 닿아 연장할 수 없습니다 — 끝나면 그 머신에서 \/mcp 로 다시 로그인<\/div>/, '1시간 밖이어도 까닭 글');
  });

  test('⭐ MCP 로그인 줄 아래 스크립트 토큰 — 무슨 스크립트(자기신고) · 받은 에이전트 · 열린 세션 · 끝 = 로그인과 함께 · [회수]', () => {
    const h = html(createElement(FamilyCard, parts()));
    assert.match(h, /스크립트 토큰 · run-on-machine\.sh\(자기신고\) · 받은 에이전트 team_a-sims-b · 열린 세션 1/);
    assert.match(h, /마지막 주소 192\.168\.0\.110 · 끝 = 이 로그인과 함께/);
    assert.equal((h.match(/>회수<\/button>/g) ?? []).length, 1);
    const none = html(createElement(FamilyCard, parts({ data: overview({ families: [] }) })));
    assert.match(none, />없음</);
  });

  test('⭐ 짝지은 머신 — 묶인 주소 · 주인(자기신고) · 열린 세션 · 곧 끝 = 노랑 · 끝남 = 빨강 · [연장 30일] · [회수]', () => {
    const h = html(createElement(PairedMachinesCard, parts()));
    assert.match(h, /ubuntu-box<\/span><span[^>]*>묶인 주소 192\.168\.0\.115/);
    assert.match(h, />주인<\/span><span[^>]*>jk@box\(자기신고\)/);
    assert.match(h, />열린 세션<\/span><span[^>]*>0</);
    assert.match(h, />끝<\/span><span class="min-w-0 text-amber-300">/);
    assert.match(h, />연장 30일</);
    const t = overview().deviceTokens[0];
    const gone = html(createElement(PairedMachinesCard, parts({ data: overview({ deviceTokens: [{ ...t, expired: true, endingSoon: false }] }) })));
    assert.match(gone, />끝<\/span><span class="min-w-0 text-red-300">/);
    assert.match(gone, />끝남</);
    assert.match(html(createElement(PairedMachinesCard, parts({ data: overview({ deviceTokens: [] }) }))), /없음 — 화면 없는 머신에서 bash setup-hub-tls\.sh --pair/);
  });

  test('⭐ 승인된 브라우저 — 브라우저 이름(User-Agent 풀이) · 이 브라우저 · 승인 방식(첫 기기 코드 · 번호 맞추기) · 승인 · 마지막', () => {
    const h = html(createElement(BrowsersCard, parts()));
    assert.match(h, /Safari 27\.2 · Mac<\/span><span[^>]*>이 브라우저<\/span>/);
    assert.match(h, /승인 방식 · 첫 기기 코드/);
    assert.match(h, /승인 \d\d-\d\d \d\d:\d\d · 마지막 없음/);
    const b = overview().browsers[0];
    assert.match(html(createElement(BrowsersCard, parts({ data: overview({ browsers: [{ ...b, approvedVia: 'number', current: false }] }) }))), /승인 방식 · 번호 맞추기/);
    assert.match(html(createElement(BrowsersCard, parts({ data: overview({ browsers: [] }) }))), /첫 기기는 MCP 로그인 승인 화면에서 허브 PC 키 폴더의 코드로/);
  });

  test('⭐ 대시보드 로그인 — 남은 시간 = min(쉬면 끝, 상한) − 시계 차(허브 값만) · 먼저 닿는 끝 풀이 · 1시간 · 24시간을 다시 적지 않는다 · 옛 허브면 숫자 없음', () => {
    const t = Date.now();
    const row = {
      ref: 'abcdef012345',
      createdAt: new Date(t - 3 * 3600_000).toISOString(),
      lastUsedAt: new Date(t - 10 * 60_000).toISOString(),
      idleEndsAt: new Date(t + 50 * 60_000).toISOString(),
      expiresAt: new Date(t + 21 * 3600_000).toISOString(),
      ip: '192.168.0.110',
      ua: SAFARI_MAC,
      current: true,
    };
    const list: SessionList = { sessions: [row], now: new Date(t).toISOString(), receivedAt: t };
    const h = html(createElement(LoginSessionList, { list, err: null, onRevoke: noop }));
    assert.match(h, /Safari 27\.2 · Mac/);
    assert.match(h, />이 브라우저</);
    assert.match(h, /남은 시간<\/div><div[^>]*>쉬면 끝 \d\d-\d\d \d\d:\d\d 에 먼저 닿음/);
    assert.match(h, />(49:5\d|50:00)<\/span>/, '쉬면 끝이 먼저');
    assert.match(h, />쉬면 끝<\/span>/);
    assert.match(h, />상한<\/span>/);
    assert.doesNotMatch(h, /1시간|24시간/, '규칙 수를 화면에 다시 적지 않는다');
    assert.match(h, />회수<\/button>/);
    // 시계가 2분 빠른 PC — 허브 시각으로 센다(시계 차를 뺀다)
    const fast = html(createElement(LoginSessionList, { list: { ...list, now: new Date(t - 120_000).toISOString() }, err: null, onRevoke: noop }));
    assert.match(fast, />(51:5\d|52:00)<\/span>/);
    // 상한이 먼저
    const cap = html(createElement(LoginSessionList, { list: { ...list, sessions: [{ ...row, expiresAt: new Date(t + 20 * 60_000).toISOString() }] }, err: null, onRevoke: noop }));
    assert.match(cap, /상한 \d\d-\d\d \d\d:\d\d 에 먼저 닿음 — 끝나면 다시 로그인/);
    const old = html(createElement(LoginSessionList, { list: { sessions: [{ ...row, idleEndsAt: undefined }], receivedAt: t }, err: null, onRevoke: noop }));
    assert.doesNotMatch(old, /남은 시간/, '옛 허브(쉬는 끝 없음) = 숫자 없음');
  });
});

describe('지표', () => {
  test('⭐ 로그인 없는 연결(2a-3 강제 · 11-17) — 0 아님(노랑) · 날마다 칸 · 하루 셈 풀이(주소 카드 배지와 다른 값) · 셸 · 세션 표 · 출처', () => {
    const h = html(createElement(MetricsSection, { data: overview() }));
    assert.match(h, /로그인 없는 연결\(2a-3 강제\)<\/h3><span[^>]*amber[^>]*>0 아님/);
    assert.equal((h.match(/사흘 0 아님/g) ?? []).length, 2, 'MCP 인증 없음 · 셸 토큰 없음');
    assert.match(h, /하루에 시작한 세션 수\(mcp_auth_daily\) — 주소 카드의 인증 배지는 지금 열린 세션이라 값이 다릅니다/);
    assert.match(h, /토큰 없는 셸 쓰기의 출처/);
    assert.match(h, /192\.168\.0\.115<\/span><span[^>]*>claims<\/span><span[^>]*>4</);
    assert.match(h, /인증 없는 세션의 출처/);
    assert.match(h, /192\.168\.0\.115<\/span><span[^>]*>claude-code<\/span><span[^>]*>3</);
    assert.match(h, /강제 중\(2a-3\) — 로그인 없는 MCP 연결 · 토큰 없는 셸 쓰기는 401 로 거절합니다/);
    for (const label of ['토큰 없음', '틀린 토큰', '그 밖', '인증 없음', 'MCP 로그인', '운영 토큰']) assert.ok(h.includes(`>${label}</td>`), label);
    assert.equal((h.match(/>스크립트 토큰<\/td>/g) ?? []).length, 2, '셸 쓰기 표 · 세션 표');
  });

  test('읽기 셋 카드(3단계 ① 세기) — 갈래 여덟 줄 · 토큰 없는 출처는 경로 이름으로 · 옛 서버(readDaily 없음)엔 카드 없음', () => {
    const h = html(
      createElement(MetricsSection, {
        data: overview({
          readDaily: [
            { day: '2026-11-05', route: 'inbox', kind: 'none', ip: '192.168.0.200', requests: 12 },
            { day: '2026-11-05', route: 'machines', kind: 'hub_pc', ip: '127.0.0.1', requests: 2 },
          ],
        }),
      }),
    );
    assert.match(h, /읽기 셋 · 머리 갈래별\(3단계 ① 세기\)/);
    assert.match(h, /막지 않고 셉니다/);
    for (const label of ['대시보드 세션', '허브 PC 직접(운영 예외)']) assert.ok(h.includes(`>${label}</td>`), label);
    assert.match(h, /토큰 없는 읽기의 출처/);
    assert.match(h, /192\.168\.0\.200<\/span><span[^>]*>메시지 기다리기<\/span><span[^>]*>12</);
    assert.equal((h.match(/>스크립트 토큰<\/td>/g) ?? []).length, 3, '셸 쓰기 표 · 세션 표 · 읽기 셋 표');
    assert.doesNotMatch(html(createElement(MetricsSection, { data: overview() })), /읽기 셋/);
  });

  test('사흘 0 이면 0 유지(초록) · 출처 칸 없음', () => {
    const h = html(createElement(MetricsSection, { data: overview({ daily: [], shellDaily: [] }) }));
    assert.match(h, /로그인 없는 연결\(2a-3 강제\)<\/h3><span[^>]*green[^>]*>0 유지/);
    assert.equal((h.match(/>사흘 0</g) ?? []).length, 2);
    assert.doesNotMatch(h, /의 출처/);
  });
});

describe('머리 띠 · 주소 카드 · 탭 순서', () => {
  test('머리 띠 — 0 이면 없음 · 있으면 글 + 열기 단추', () => {
    assert.equal(renderToStaticMarkup(createElement(AuthWaitingBandView, { count: { waiting: 0, notices: 0 }, onOpen: noop })), '');
    const h = renderToStaticMarkup(createElement(AuthWaitingBandView, { count: { waiting: 1, notices: 0 }, onOpen: noop }));
    assert.match(h, /승인을 기다리는 요청 1건/);
    assert.match(h, /접속 기기 열기/);
    assert.doesNotMatch(h, /허브 알림/);
    const n = renderToStaticMarkup(createElement(AuthWaitingBandView, { count: { waiting: 0, notices: 2 }, onOpen: noop }));
    assert.match(n, /허브 알림 2건 — 접속 기기 탭 맨 위 경고판/);
    assert.doesNotMatch(n, /승인을 기다리는/);
    const both = renderToStaticMarkup(createElement(AuthWaitingBandView, { count: { waiting: 1, notices: 1 }, onOpen: noop }));
    assert.ok(both.includes('승인을 기다리는 요청 1건') && both.includes('허브 알림 1건'));
  });

  test('⭐ 주소 카드 클라이언트 줄 — 인증 배지(열린 세션 묶음 · 인증 없음 노랑 · 섞이면 같이) · 열림 · 듣기 · 두 줄 이름', () => {
    const sess = (ref: string, auth: string) => ({ ref, startedAt: '2026-11-05T02:00:00Z', lastReqAt: '2026-11-05T03:00:00Z', reqCount: 3, openStreams: 1, agentId: null, auth });
    const c = {
      kind: 'code_tab' as const,
      name: 'claude-code',
      versions: ['2.1.317'],
      open: 3,
      streams: 2,
      sessionsSinceBoot: 10,
      lastSeenAt: '2026-11-05T03:00:00Z',
      agents: ['team_a-proj_x-mac', 'b', 'c'],
      sessions: [sess('aaaa1111', 'none'), sess('bbbb2222', 'oauth'), sess('cccc3333', 'none')],
    };
    const h = renderToStaticMarkup(createElement(ClientRow, { c }));
    assert.match(h, /Code 탭<\/span><span[^>]*>2\.1\.317</);
    assert.match(h, /<span[^>]*amber[^>]*>⚠ 인증 없음 2<\/span>/);
    assert.match(h, /<span[^>]*green[^>]*>✓ MCP 로그인 1<\/span>/);
    assert.match(h, />열림 3<\/span>/);
    assert.match(h, />듣기 2<\/span>/);
    assert.match(h, /team_a-proj_x-mac 외 2/);
    const none = renderToStaticMarkup(createElement(ClientRow, { c: { ...c, kind: 'script' as const, name: 'hub_mcp.py', open: 0, streams: 0, sessions: [], agents: [] } }));
    assert.match(none, /hub_mcp\.py<\/span><span[^>]*>스크립트</);
    assert.match(none, /text-gray-500">—<\/span>/, '열린 세션이 없으면 배지 대신 —');
    // 펼친 줄은 상태에 기대므로 소스로 본다 — 배지 글은 authBadge 한 곳
    assert.match(read('../src/components/devices/DevicesPage.tsx'), /L\.sessionLine\(s\.ref, authBadge\(s\.auth\),/);
  });

  const tabProps = (o: Partial<DevicesTabViewProps> = {}): DevicesTabViewProps => ({
    devices: {
      bootedAt: '2026-11-05T00:00:00Z',
      totals: { openSessions: 1, liveAddresses: 1, seenAddresses: 2 },
      devices: [
        {
          ip: '192.168.0.110',
          hubPc: false,
          loopback: false,
          laptops: [],
          open: 1,
          streams: 0,
          lastSeenAt: '2026-11-05T03:00:00Z',
          clients: [{ kind: 'cli', name: 'claude-code', versions: [], open: 1, streams: 0, sessionsSinceBoot: 1, lastSeenAt: '2026-11-05T03:00:00Z', agents: [], sessions: [] }],
        },
      ],
    },
    devicesErr: null,
    loadedAt: NOW,
    auth: { data: overview({ notices: [notice({})] }), err: null, msg: null, clearMsg: noop, skewMs: 0, numbers: {}, actions },
    notifyPermission: 'granted',
    onReload: noop,
    onAskPermission: noop,
    loginSessions: createElement('div', null, '대시보드 로그인 자리'),
    ...o,
  });

  test('⭐ 탭 순서 — 머리 → 할 일 → 주소별 접속 → 로그인 · 자격(MCP 로그인 → 짝지은 머신 · 승인된 브라우저 · 대시보드 로그인) → 지표', () => {
    const h = html(createElement(DevicesTabView, tabProps()));
    const at = (s: string) => {
      const i = h.indexOf(s);
      assert.ok(i >= 0, `없음: ${s}`);
      return i;
    };
    const order = ['접속 기기</h1>', '>할 일</h2>', '>주소별 접속</h2>', '>로그인 · 자격</h2>', '>MCP 로그인</h3>', '>짝지은 머신</h3>', '>승인된 브라우저</h3>', '대시보드 로그인 자리', '>지표</h2>'];
    for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} → ${order[i]}`);
    for (const n of ['기록은 허브 기동 뒤부터(메모리)', '에이전트 ID · 노트북 이름은 자기신고', '주소는 기기와 같지 않을 수 있음']) assert.ok(h.includes(`>${n}</li>`), n);
    assert.match(h, /갱신 <span[^>]*>\d\d-\d\d \d\d:\d\d<\/span>/);
    assert.ok(buttonOf(h, '새로고침'));
    // 숫자 카드 칸(지금 열린 세션 · 주소 · 허브 기동)만 집는다 — 지표의 날짜 상자도 grid-cols-3 이다
    assert.match(h, /<div class="grid grid-cols-3 gap-2 md:gap-3"><div[^>]*>(?:(?!<\/section>).)*지금 열린 세션/s, '숫자 카드 셋은 폰에서도 한 줄 세 칸');
  });

  test('⭐ 알림 켜기 — 권한을 아직 안 물었을 때만 · 보조 단추 · 로그인이 꺼진 허브 = MCP 로그인 칸들이 없다 · 결과 글은 위에', () => {
    assert.doesNotMatch(html(createElement(DevicesTabView, tabProps())), /브라우저 알림 켜기/);
    const ask = html(createElement(DevicesTabView, tabProps({ notifyPermission: 'default' })));
    assert.match(buttonOf(ask, '브라우저 알림 켜기'), /border-gray-600 bg-gray-800/, '보조 단추 모양');
    const off = html(createElement(DevicesTabView, tabProps({ auth: null, notifyPermission: 'default' })));
    for (const s of ['>할 일</h2>', '>로그인 · 자격</h2>', '>지표</h2>', '브라우저 알림 켜기', '대시보드 로그인 자리']) assert.ok(!off.includes(s), `없어야: ${s}`);
    assert.ok(off.includes('>주소별 접속</h2>'));
    const msg = html(createElement(DevicesTabView, tabProps({ auth: { ...tabProps().auth!, msg: '확인했습니다' } })));
    assert.ok(msg.indexOf('확인했습니다') < msg.indexOf('접속 기기</h1>'), '결과 글은 맨 위(스크롤해도 보이는 띠)');
  });
});
