// 접속 기기 탭(../src/components/devices · 11-03 · 설계 docs/DESIGN-devices-page.md)
// 지키는 것: ① 서버 응답 뷰(src/mcp/live-devices.ts)와 UI 의 키가 같다(서버 소스를 텍스트로 읽는다 — BE 를 import 하면 DB 가 열린다)
//   ② 표시 규칙(클라이언트 이름 · 판 · 에이전트 · 열림 · 주소 경고 · 루프백 접기) ③ 그려 보기(허브 PC · 노트북 이름 · 자기신고 안내 · 빈 화면)
//   ④ 로그인 목록은 이 탭 · 계정 메뉴는 이 탭으로 보낸다 · 탭은 열려 있을 때만 그린다(= 그때만 폴링)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DeviceCard, DevicesView } from '../src/components/devices/DevicesPage';
import { LoginSessionList } from '../src/auth/LoginSessions';
import {
  NOTE,
  NOTES,
  addressWarning,
  agentsText,
  clientLabel,
  openText,
  splitLoopback,
  versionsText,
  type ClientView,
  type DeviceView,
  type DevicesResponse,
} from '../src/components/devices/devicesView';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** `start` 뒤 첫 줄머리 `}` 까지의 블록에서 `키:` 이름들. 못 찾으면 던진다(빈손 초록 금지). */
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

describe('접속 기기 — 서버 뷰와 UI 의 키가 같다', () => {
  const server = read('../../src/mcp/live-devices.ts');
  const ui = read('../src/components/devices/devicesView.ts');
  for (const [name, min] of [['SessionView', 6], ['ClientView', 9], ['DeviceView', 8], ['DevicesResponse', 3]] as const) {
    test(`⭐ ${name}`, () => {
      assert.deepEqual(keysOf(ui, `export interface ${name} {`, min), keysOf(server, `export interface ${name} {`, min));
    });
  }
  test('⭐ totals 칸 · 클라이언트 종류', () => {
    const line = (src: string, re: RegExp) => src.match(re)?.[0] ?? assert.fail(`못 찾음: ${re}`);
    assert.equal(line(ui, /totals: \{[^}]*\}/), line(server, /totals: \{[^}]*\}/));
    assert.equal(line(ui, /export type ClientKind = [^;]*;/), line(server, /export type ClientKind = [^;]*;/));
  });
});

const client = (o: Partial<ClientView> = {}): ClientView => ({
  kind: 'code_tab',
  name: 'claude-code',
  versions: ['2.1.309'],
  open: 1,
  streams: 1,
  sessionsSinceBoot: 2,
  lastSeenAt: '2026-11-02T06:00:00.000Z',
  agents: [],
  sessions: [],
  ...o,
});
const device = (o: Partial<DeviceView> = {}): DeviceView => ({
  ip: '192.0.2.110',
  hubPc: false,
  loopback: false,
  laptops: [],
  open: 1,
  streams: 1,
  lastSeenAt: '2026-11-02T06:00:00.000Z',
  clients: [client()],
  ...o,
});

describe('표시 규칙', () => {
  test('클라이언트 이름', () => {
    assert.equal(clientLabel(client()), 'Code 탭 2.1.309');
    assert.equal(clientLabel(client({ kind: 'cli', versions: [] })), 'CLI');
    assert.equal(clientLabel(client({ kind: 'mcp_remote', name: 'claude-ai' })), '데스크톱 채팅(mcp-remote)');
    assert.equal(clientLabel(client({ kind: 'mcp_remote', name: 'antigravity-client' })), 'mcp-remote · antigravity-client');
    assert.equal(clientLabel(client({ kind: 'script', name: 'hub_mcp.py' })), '스크립트 hub_mcp.py');
  });
  test('판 — 여럿이면 가장 높은 판(숫자 순) + 외 N', () => {
    assert.equal(versionsText(['2.1.309']), '2.1.309');
    assert.equal(versionsText(['2.1.99', '2.1.309', '2.1.296']), '2.1.309 외 2');
    assert.equal(versionsText([]), '');
  });
  test('에이전트 · 열림', () => {
    assert.equal(agentsText([], 2), '아직 모름');
    assert.equal(agentsText([], 0), '—');
    assert.equal(agentsText(['a', 'b', 'c'], 3), 'a 외 2');
    assert.equal(openText({ open: 3, streams: 2 }), '열림 3 · 듣기 2');
    assert.equal(openText({ open: 0, streams: 0 }), '열림 0');
  });
  test('주소 경고 · 루프백 접기', () => {
    assert.equal(addressWarning({ laptops: ['mac'] }), null);
    assert.match(addressWarning({ laptops: ['mac', 'ubuntu_22'] }) ?? '', /기기가 여럿일 수 있음/);
    const { main, loopback } = splitLoopback([device(), device({ ip: '127.0.0.1', loopback: true, hubPc: true })]);
    assert.deepEqual(main.map((d) => d.ip), ['192.0.2.110']);
    assert.deepEqual(loopback.map((d) => d.ip), ['127.0.0.1']);
  });
});

describe('그려 보기', () => {
  const data: DevicesResponse = {
    bootedAt: '2026-11-02T19:09:16.000Z',
    totals: { openSessions: 3, liveAddresses: 2, seenAddresses: 3 },
    devices: [
      device({ laptops: ['mac'], clients: [client({ agents: ['team_a-proj_x-mac'] }), client({ kind: 'script', name: 'hub_mcp', open: 0, streams: 0, sessionsSinceBoot: 62 })] }),
      device({ ip: '192.0.2.210', hubPc: true }),
      device({ ip: '127.0.0.1', loopback: true, hubPc: true, open: 0, clients: [client({ kind: 'script', name: 'mcp-call-script', open: 0, streams: 0, sessionsSinceBoot: 5 })] }),
    ],
  };
  test('카드 · 허브 PC · 노트북 이름 · 루프백은 접는 칸(자기신고 안내는 탭 머리 칩 — auth-panels.test.tsx 탭 순서)', () => {
    const html = renderToStaticMarkup(createElement(DevicesView, { data }));
    assert.equal(NOTE(), NOTES.join(' · '), '안내 셋');
    assert.match(html, /192\.0\.2\.110/);
    assert.match(html, /노트북 이름<span[^>]*>mac<\/span>/);
    assert.match(html, /Code 탭<\/span><span[^>]*>2\.1\.309/);
    assert.match(html, /team_a-proj_x-mac/);
    assert.match(html, /hub_mcp<\/span><span[^>]*>스크립트/);
    assert.match(html, /기동 뒤 <\/span>62/);
    assert.match(html, />허브 PC<\/span>/);
    assert.match(html, /<details[^>]*>.*허브 PC 운영 스크립트<\/span><span[^>]*>127\.0\.0\.1<\/span>.*mcp-call-script/s);
    assert.ok(html.indexOf('192.0.2.110') < html.indexOf('192.0.2.210'), '서버가 준 순서 그대로');
  });
  test('빈 화면 · 주소 경고', () => {
    const html = renderToStaticMarkup(createElement(DevicesView, { data: { ...data, devices: [], totals: { openSessions: 0, liveAddresses: 0, seenAddresses: 0 } } }));
    assert.match(html, /뒤 붙은 기기가 없습니다/);
    const card = renderToStaticMarkup(createElement(DeviceCard, { d: device({ laptops: ['mac', 'ubuntu_22'] }) }));
    assert.match(card, /기기가 여럿일 수 있음/);
  });
  test('로그인 목록 — 이 브라우저 표시 · 회수 단추(남은 시간 · 끝 풀이는 auth-panels.test.tsx)', () => {
    const html = renderToStaticMarkup(
      createElement(LoginSessionList, {
        list: {
          sessions: [{ ref: 'abcdef012345', createdAt: '2026-11-03T00:00:00Z', lastUsedAt: '2026-11-03T01:00:00Z', idleEndsAt: '2026-11-03T02:00:00Z', expiresAt: '2026-11-04T00:00:00Z', ip: '192.0.2.210', ua: 'Chrome', current: true }],
          now: '2026-11-03T01:00:00Z',
          receivedAt: Date.parse('2026-11-03T01:00:00Z'),
        },
        err: null,
        onRevoke: () => {},
      }),
    );
    assert.match(html, /대시보드 로그인\(이 계정\)/);
    assert.match(html, />이 브라우저</);
    assert.match(html, />회수<\/button>/);
  });
});

describe('자리', () => {
  test('⭐ 로그인 목록은 접속 기기 탭 · 계정 메뉴는 그 탭으로 보낸다(세션 목록을 따로 안 읽는다)', () => {
    const page = read('../src/components/devices/DevicesPage.tsx');
    const gate = read('../src/auth/AuthGate.tsx');
    const app = read('../src/App.tsx');
    assert.match(page, /<LoginSessions tick=\{tick\} \/>/);
    assert.ok(!gate.includes('/auth/sessions'), '계정 메뉴가 세션 목록을 따로 읽지 않는다');
    assert.match(gate, /onClick=\{\(\) => onOpenDevices\?\.\(\)\}/, '계정 단추 = 접속 기기 탭으로');
    assert.match(app, /<AccountMenu onOpenDevices=\{\(\) => setTab\('devices'\)\} \/>/);
  });
  test('⭐ 탭이 열려 있을 때만 그린다(= 그때만 15초 폴링)', () => {
    const app = read('../src/App.tsx');
    // 탭 → 화면 표(11-14 #2211 대시보드-5) — 그리는 것은 지금 탭의 한 줄뿐
    assert.match(app, /\n\s+devices: \(\) => <Screen><DevicesPage \/><\/Screen>,\n/);
    assert.match(app, /\{screens\[tab\]\(\)\}/);
    assert.equal(app.split('<DevicesPage').length - 1, 1, 'DevicesPage 는 한 곳에서만');
  });
});
