// 관리 탭(11-18 · 기획 #2411 1단계) — 화면 규칙 · 자료 배선(src/components/admin/adminView.ts · adminData.ts) · 돌연변이 = npm run mutate -- admin-view
// 지키는 것: ① 서버 응답 꼴(src/admin/ops.ts · storage.ts · src/flow/history.ts)과 화면 꼴의 칸이 같다(서버 소스를 글로 읽는다 — import 하면 DB 가 열린다)
//   ② 판정은 서버 값 그대로 그린다(문턱을 다시 짜지 않는다) ③ 세션 목록 = 접속 기기와 같은 자료를 한 줄씩(늦은 것부터 · 상한에 걸린 수)
//   ④ 허브 전체 히스토리 거르개(워크스페이스 · 허브 줄 · 종류) ⑤ 자료 배선 — 운영 · 저장 공간 60초 · 세션 15초 · 히스토리 = changed + 60초 · 고아 셈은 단추로만 · stop
//   ⑥ 2단계(11-21 · 돌연변이 admin-stats-view) — 이용 · 오류 꼴 대조 · 오늘 칸 · 흐름 줄(줄마다 제 척도) · 위 열 글 · 기간 주소 · 감시 표 이벤트 + 60초
//   ⑦ 3단계(11-21 · 돌연변이 admin-backups-view) — 백업 정리 꼴 대조 · 지우기 본문 = 미리 보기의 후보 그대로 · 까닭 · 결과 글 · 바꾸는 요청은 backupsData.ts 의 POST 하나
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  HUB_WS,
  STATS_PERIODS,
  adminUrls,
  agentText,
  barHeights,
  barPct,
  bootKindText,
  clientText,
  commitText,
  dayShort,
  depsText,
  downText,
  envRowText,
  filterHubLines,
  flowRows,
  groupText,
  idleText,
  moreText,
  sessionRows,
  statsUrls,
  backupsUrls,
  keepWhyText,
  machineText,
  pkgNodeText,
  pruneBody,
  pruneResultText,
  tlsText,
  todayCells,
  tonePill,
  toneText,
  workspaceOptions,
  type BackupsView,
  type HubHistoryLine,
  type IssuesView,
  type PruneResult,
  type UsageView,
} from '../src/components/admin/adminView';
import { startAdminData, startAdminHistory, startAdminStats } from '../src/components/admin/adminData';
import { fetchBackups, pruneBackupsNow } from '../src/components/admin/backupsData';
import type { DevicesResponse } from '../src/components/devices/devicesView';
import { ADMIN_POLL_MS, DEVICES_POLL_MS, SAFETY_NET_MS } from '../src/pollPolicy';
import { LIVE_DEPS } from '../src/live/changes';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** `export interface X {` … 의 맨 위 칸 이름(중첩 칸은 그 줄의 이름만) */
function fieldsOf(src: string, name: string): string[] {
  const at = src.indexOf(`export interface ${name} `);
  assert.ok(at >= 0, `${name} 이 없다`);
  const open = src.indexOf('{', at);
  let depth = 0;
  let i = open;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  const body = src.slice(open + 1, i);
  const out: string[] = [];
  let d = 0;
  for (const line of body.split('\n')) {
    if (d === 0) {
      const m = /^\s+(\w+)\??:/.exec(line);
      if (m) out.push(m[1]);
    }
    for (const c of line) d += c === '{' ? 1 : c === '}' ? -1 : 0;
  }
  return out.sort();
}

describe('① 서버 꼴 = 화면 꼴(칸 이름)', () => {
  const ui = read('../src/components/admin/adminView.ts');
  const ops = read('../../src/admin/ops.ts');
  const storage = read('../../src/admin/storage.ts');
  const history = read('../../src/flow/history.ts');
  const stats = read('../../src/admin/stats-view.ts');
  const backups = read('../../src/admin/backups.ts');
  for (const [name, server, min] of [
    ['OpsView', ops],
    ['BootView', ops],
    ['EnvRow', ops],
    ['DepsView', ops],
    ['PackageView', ops],
    ['StorageView', storage],
    ['ImageScan', storage],
    ['FileGroup', storage],
    ['HubHistoryView', history],
    ['UsageView', stats],
    ['UsageDay', stats],
    ['NameCount', stats, 2],
    ['AgentCount', stats, 2],
    ['ClientCount', stats],
    ['IssuesView', stats],
    ['IssueDay', stats],
    ['IssueKey', stats],
    ['BackupItem', backups],
    ['PruneResult', backups],
  ] as ReadonlyArray<readonly [string, string, number?]>)
    test(`${name}`, () => {
      const s = fieldsOf(server, name);
      // 칸 둘짜리(이름 · 수)는 둘 — 그 밖은 셋 이상(파서가 빈손이면 공허한 초록이 된다)
      assert.ok(s.length >= (min ?? 3), `${name} 서버 칸을 ${s.length}개만 읽었다`);
      assert.deepEqual(fieldsOf(ui, name), s);
    });
  test('운영 카드 안 칸 — build · tls · boots · env', () => {
    for (const k of ['commit', 'dirty', 'startedAt', 'boot', 'version', 'node', 'tone', 'expiry', 'warnDays', 'recent', 'inWindow', 'windowDays', 'current', 'skipped', 'file', 'rows', 'places'])
      assert.ok(new RegExp(`\\b${k}\\??:`).test(ops) && new RegExp(`\\b${k}\\??:`).test(ui), k);
  });
});

describe('② 판정 = 서버 값 그대로', () => {
  test('tone → 알약 색 · 글(모르는 값 = 회색 "모름")', () => {
    assert.deepEqual(['ok', 'warn', 'bad', 'unknown'].map((x) => tonePill(x as never)), ['green', 'amber', 'red', 'gray']);
    assert.deepEqual(['ok', 'warn', 'bad', 'unknown'].map((x) => toneText(x as never)), ['정상', '주의', '문제', '모름']);
    assert.equal(tonePill(undefined), 'gray');
    assert.equal(tonePill('weird' as never), 'gray');
  });
  test('⛔ 화면에 문턱이 없다 — 판정 글자(남은 날 · 비율)를 화면이 다시 짜지 않는다', () => {
    const src = read('../src/components/admin/adminView.ts') + read('../src/components/admin/AdminPage.tsx');
    assert.ok(!/daysLeft\s*[<>]=?|warnDays\s*[<>]|0\.8\b|STORAGE_WARN|DISK_WARN|TLS_EXPIRY_WARN/.test(src), '화면이 판정 문턱을 다시 짰다');
  });
  test('운영 글 — 커밋 · dirty · 기동 갈래 · 인증서 · 부재 · .env 줄 · 의존성', () => {
    assert.equal(commitText({ commit: 'abc1234', dirty: false }), 'abc1234 · 깨끗');
    assert.match(commitText({ commit: 'abc1234', dirty: true }), /dirty/);
    assert.equal(commitText({ commit: null, dirty: null }), '모름');
    assert.deepEqual([bootKindText('bundle'), bootKindText('tsx'), bootKindText('x')], ['묶은 판', 'tsx(묶은 판 실패 뒤 예전 길)', 'x']);
    assert.equal(tlsText({ on: false, expiry: null, warnDays: 60, tone: 'warn' }), 'HTTPS 아님');
    assert.match(tlsText({ on: true, expiry: { what: 'server', at: '2027-01-01T00:00:00Z', daysLeft: 44 }, warnDays: 60, tone: 'warn' }), /^서버 인증서 44일 남음 · /);
    assert.equal(downText({ prevAliveAt: '2026-10-01T00:00:00Z', startedAt: '2026-10-01T00:10:00Z', downMs: 600_000 }), '그 전 부재 10분(5분 단위)');
    assert.equal(downText({ prevAliveAt: null, startedAt: '2026-10-01T00:10:00Z', downMs: null }), '그 전 살아 있음 기록 없음');
    assert.equal(envRowText({ key: 'HUB_TOKEN', want: 'absent', present: true, tone: 'bad' }), '있음 · 없어야');
    assert.equal(depsText({ dir: '.', state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' }), '같음');
    assert.equal(depsText({ dir: 'hub-ui', state: 'drift', missing: 0, mismatched: 0, extra: 2, sample: ['@xy/a', '@xy/b'], tone: 'warn' }), '설치에만 있는 꾸러미(npm ci 면 사라진다) · 빠짐 0 · 판 다름 0 · 설치에만 2 · @xy/a, @xy/b');
  });
  test('⭐ 운영 글 — 설치 꾸러미(서버 mode · dir package 일 때만 글이 바뀐다 · 판정은 서버 값)', () => {
    assert.equal(bootKindText('package'), '설치 꾸러미');
    assert.equal(commitText({ commit: 'abc1234', dirty: true }, 'package'), 'abc1234 · 개발 확인용(커밋 안 한 수정으로 만든 꾸러미)');
    assert.equal(commitText({ commit: 'abc1234', dirty: false }, 'package'), 'abc1234 · 깨끗');
    assert.match(commitText({ commit: 'abc1234', dirty: true }), /배포가 멈춘다/, '실행 폴더 갈래 글 그대로');
    assert.deepEqual([machineText(true), machineText(false), machineText(null)], ['맞음(Node ABI · OS)', '안 맞음 — 다음 기동이 멈춘다(같은 큰 판의 Node · 이 PC 용 꾸러미)', '모름(도장 없음)']);
    const P = { stamp: true, commitDate: null, os: 'win32-x64', node: 'v24.11.0', abi: '137', machine: true };
    assert.deepEqual([pkgNodeText(P), pkgNodeText({ ...P, node: null })], ['v24.11.0(ABI 137)', '—']);
    const d = { dir: 'package', state: 'mismatch', missing: 1, mismatched: 2, extra: 3, sample: ['hub.cjs'], tone: 'bad' as const };
    assert.equal(depsText(d), '빠지거나 내용이 도장과 다름 — 받은 압축을 새 폴더에 다시 풀 것 · 빠짐 1 · 내용 다름 2 · 꾸러미에만 3 · hub.cjs');
    assert.equal(depsText({ ...d, state: 'drift', missing: 0, mismatched: 0, sample: [] }), '꾸러미에만 있는 파일(.env 빼고 · 이름은 싣지 않는다) · 빠짐 0 · 내용 다름 0 · 꾸러미에만 3');
    assert.deepEqual(
      ['match', 'no_stamp', 'error'].map((state) => depsText({ ...d, state })),
      ['같음', '도장 · 시작 파일을 못 읽음 — 꾸러미가 온전하지 않다', '못 읽음'],
    );
    assert.match(depsText({ ...d, dir: '.', state: 'mismatch' }), /^판이 다르거나 빠짐 · 빠짐 1 · 판 다름 2 · 설치에만 3/, '실행 폴더 dir 은 lock 글 그대로');
  });
  test('저장 공간 글 — 묶음(없으면 "없음") · 막대(상한 0 = 찬 것)', () => {
    assert.equal(groupText(null, (n) => `${n}`, '없음'), '없음');
    assert.equal(groupText({ count: 0, bytes: 0, oldestAt: null, newestAt: null }, (n) => `${n}`, '없음'), '없음');
    assert.equal(groupText({ count: 2, bytes: 2048, oldestAt: null, newestAt: null }, (n, s, o) => `${n}|${s}|${o}`, '없음'), '2|2.00 KB|—');
    assert.deepEqual([barPct(0, 10), barPct(5, 10), barPct(20, 10), barPct(1, 0)], [0, 50, 100, 100]);
  });
});

const dev = (sessions: Array<{ ref: string; last: string; auth?: string }>, open = sessions.length, ip = '192.0.2.10'): DevicesResponse['devices'][number] => ({
  ip,
  hubPc: false,
  loopback: false,
  laptops: [],
  open,
  streams: 0,
  lastSeenAt: sessions[0]?.last ?? '2026-10-01T00:00:00Z',
  clients: [
    {
      kind: 'cli',
      name: 'claude-code',
      versions: [],
      open,
      streams: 0,
      sessionsSinceBoot: open,
      lastSeenAt: sessions[0]?.last ?? '2026-10-01T00:00:00Z',
      agents: [],
      sessions: sessions.map((s) => ({ ref: s.ref, startedAt: '2026-10-01T00:00:00Z', lastReqAt: s.last, reqCount: 3, openStreams: 1, agentId: null, auth: s.auth ?? 'none' })),
    },
  ],
});

describe('③ 세션 목록 — 접속 기기와 같은 자료를 한 줄씩', () => {
  test('⭐ 주소 × 클라이언트를 풀어 마지막 요청이 늦은 것부터 · 상한에 걸려 안 실린 수 · 열린 수 = 서버 합', () => {
    const d: DevicesResponse = {
      bootedAt: '2026-10-01T00:00:00Z',
      totals: { openSessions: 5, liveAddresses: 2, seenAddresses: 2 },
      devices: [dev([{ ref: 'aaaa', last: '2026-10-01T01:00:00Z' }], 1, '192.0.2.10'), dev([{ ref: 'bbbb', last: '2026-10-01T03:00:00Z', auth: 'oauth' }, { ref: 'cccc', last: '2026-10-01T02:00:00Z' }], 4, '192.0.2.11')],
    };
    const r = sessionRows(d);
    assert.deepEqual(r.rows.map((x) => [x.ip, x.auth, x.lastReqAt.slice(11, 13)]), [
      ['192.0.2.11', 'oauth', '03'],
      ['192.0.2.11', 'none', '02'],
      ['192.0.2.10', 'none', '01'],
    ]);
    assert.equal(r.hidden, 2, '클라이언트 open 4 · 실린 2');
    assert.equal(r.open, 5);
    assert.deepEqual(sessionRows(null), { rows: [], hidden: 0, open: 0 });
  });
  test('쉰 시간 — 마지막 요청부터 지금까지(앞선 시계는 0)', () => {
    assert.equal(idleText('2026-10-01T00:00:00Z', Date.parse('2026-10-01T00:45:00Z')), '45분');
    assert.equal(idleText('2026-10-01T00:00:00Z', Date.parse('2026-09-30T00:00:00Z')), '1분 미만');
  });
  test('⛔ 끊는 단추 · 회수가 없다(3단계 F = 만들지 않는다 · 접속 기기 [끊기]로 가는 길만) · 바꾸는 요청은 backupsData.ts 의 POST 하나', () => {
    const page = read('../src/components/admin/AdminPage.tsx');
    const src = page + read('../src/components/admin/adminData.ts');
    const CHANGE = /axios\.(post|put|patch|delete)\b|method:\s*'(POST|PUT|PATCH|DELETE)'/gi;
    assert.ok(!CHANGE.test(src), 'AdminPage · adminData 가 바꾸는 요청을 보낸다');
    assert.ok(!/revoke|\/auth\/|families|disconnect_agent|\/disconnect/.test(page), '끊기 · 회수 요청');
    assert.equal((page.match(/className=\{btnDanger\}/g) ?? []).length, 1, '빨간 단추는 백업 지우기 하나');
    assert.match(page, /data-disconnect-link onClick=\{\(\) => onOpenTab\('devices'\)\}/, '끊기 = 접속 기기 탭으로 가는 길');
    const data = read('../src/components/admin/backupsData.ts');
    assert.deepEqual(data.match(/axios\.(post|put|patch|delete)\b/g), ['axios.post'], 'backupsData 의 바꾸는 요청 = POST 하나');
    assert.match(data, /post\(backupsUrls\(\)\.prune, pruneBody\(plan\)\)/);
  });
});

const L = (o: Partial<HubHistoryLine> & Pick<HubHistoryLine, 'kind'>): HubHistoryLine => ({ at: '2026-10-01T00:00:00Z', workspace: null, ...o }) as HubHistoryLine;

describe('④ 허브 전체 히스토리 거르개', () => {
  const lines = [
    L({ kind: 'message', workspace: 'wa', id: 1, from: 'wa-a', to: ['wa-b'], type: 'notify', ref: null, cross: false, fromWorkspace: null, threadId: 1 } as never),
    L({ kind: 'report', workspace: 'wb', id: 2, agentId: 'wb-a', name: 'n', title: 't', version: 1 } as never),
    L({ kind: 'notice', workspace: null, sender: 'hub:tools', to: ['wa-a'], ids: [3] } as never),
    L({ kind: 'hub_boot', workspace: null, commit: 'abc', dirty: false, boot: 'bundle', version: null, prevAliveAt: null } as never),
  ];
  test('워크스페이스 · 허브 줄 · 종류 · 전부', () => {
    assert.equal(filterHubLines(lines, { kind: '', workspace: '' }).length, 4);
    assert.deepEqual(filterHubLines(lines, { kind: '', workspace: 'wa' }).map((l) => l.kind), ['message']);
    assert.deepEqual(filterHubLines(lines, { kind: '', workspace: HUB_WS }).map((l) => l.kind), ['notice', 'hub_boot']);
    assert.deepEqual(filterHubLines(lines, { kind: 'report', workspace: '' }).map((l) => l.workspace), ['wb']);
    assert.deepEqual(filterHubLines(lines, { kind: 'report', workspace: 'wa' }), []);
  });
  test('고를 것 = 그날 줄이 있는 워크스페이스(이름 차례 · 수) + 허브 줄 맨 뒤', () => {
    assert.deepEqual(workspaceOptions(lines), [
      { value: 'wa', label: 'wa', n: 1 },
      { value: 'wb', label: 'wb', n: 1 },
      { value: HUB_WS, label: '허브', n: 2 },
    ]);
    assert.ok(!['wa', 'wb', ''].includes(HUB_WS), '허브 값이 워크스페이스 이름 · 전부와 겹치지 않는다');
  });
});

class FakeEventSource {
  static made: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  closed = false;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.made.push(this);
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
}

describe('⑤ 자료 배선 — 주소 · 주기 · 구독', () => {
  test('주소 — 날짜(null = 오늘) · 고아 셈은 따로', () => {
    assert.deepEqual(adminUrls('2026-10-01'), {
      ops: '/api/admin/ops',
      storage: '/api/admin/storage',
      scan: '/api/admin/storage?images=scan',
      devices: '/api/devices',
      history: '/api/admin/history?date=2026-10-01',
    });
    assert.equal(adminUrls(null).history, '/api/admin/history');
  });

  test('⭐ 곧바로 넷 · 세션은 15초 · 운영 · 저장 공간 · 히스토리는 60초 · 고아 셈은 주기에 없다 · stop 뒤엔 없음', async () => {
    const g = globalThis as unknown as { EventSource?: unknown };
    const prev = g.EventSource;
    g.EventSource = FakeEventSource;
    FakeEventSource.made = [];
    mock.timers.enable({ apis: ['setInterval'] });
    const calls: string[] = [];
    const fetch = async (u: string) => {
      calls.push(u);
      return {};
    };
    const patches: string[] = [];
    try {
      assert.equal(DEVICES_POLL_MS, 15_000, '접속 기기와 같은 15초');
      assert.equal(ADMIN_POLL_MS, 60_000);
      const a = startAdminData({ data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch });
      const h = startAdminHistory('2026-10-01', { data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch });
      await new Promise((r) => setImmediate(r));
      assert.deepEqual([...calls].sort(), ['/api/admin/history?date=2026-10-01', '/api/admin/ops', '/api/admin/storage', '/api/devices']);
      assert.deepEqual([...patches].sort(), ['devices', 'history', 'ops', 'storage']);
      calls.length = 0;
      mock.timers.tick(DEVICES_POLL_MS);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, ['/api/devices'], '15초엔 세션만');
      calls.length = 0;
      mock.timers.tick(ADMIN_POLL_MS - DEVICES_POLL_MS);
      await new Promise((r) => setImmediate(r));
      assert.equal(calls.filter((c) => c === '/api/devices').length, 3);
      assert.deepEqual(calls.filter((c) => c !== '/api/devices').sort(), ['/api/admin/history?date=2026-10-01', '/api/admin/ops', '/api/admin/storage'], '60초엔 셋이 한 번씩');
      assert.ok(!calls.some((c) => c.includes('images=scan')), '고아 셈이 주기에 실렸다');
      assert.equal(SAFETY_NET_MS, 60_000);
      assert.equal(FakeEventSource.made.length, 1, '히스토리만 변경 이벤트를 듣는다(운영 · 저장 공간 · 세션은 이벤트가 없다)');
      calls.length = 0;
      assert.equal(await a.scanImages(), true);
      assert.deepEqual(calls, ['/api/admin/storage?images=scan'], '단추 = 한 번');
      a.stop();
      h.stop();
      calls.length = 0;
      mock.timers.tick(ADMIN_POLL_MS);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, [], 'stop 뒤엔 안 부른다');
      assert.ok(FakeEventSource.made.every((e) => e.closed), '구독도 닫혔다');
    } finally {
      mock.timers.reset();
      g.EventSource = prev;
    }
  });

  test('히스토리가 듣는 표 = Flow 히스토리의 표 − agents · message_targets(MCP 호출 · 읽음마다 허브 전체를 다시 만들지 않는다)', () => {
    assert.match(read('../src/components/admin/adminData.ts'), /live: \{ workspace: null, tables: LIVE_DEPS\['admin\/history'\] \}/);
    const hub = [...LIVE_DEPS['admin/history']] as string[];
    assert.deepEqual(hub, (LIVE_DEPS.history as readonly string[]).filter((t) => t !== 'agents' && t !== 'message_targets'), 'Flow 히스토리 표에서 둘만 뺀다');
  });

  test('고아 셈 실패는 저장 공간 칸의 오류 · stop 뒤 늦은 답은 버린다', async () => {
    const errs: string[] = [];
    const patches: string[] = [];
    const bad = startAdminData({ data: (p) => patches.push(...Object.keys(p)), error: (p) => errs.push(p), fetch: async (u) => (u.includes('scan') ? Promise.reject(new Error('x')) : {}) });
    assert.equal(await bad.scanImages(), false);
    assert.ok(errs.includes('storage'));
    bad.stop();
    let release: (v: unknown) => void = () => {};
    const late = startAdminData({ data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch: (u) => (u.includes('scan') ? new Promise((r) => (release = r)) : Promise.resolve({})) });
    const pending = late.scanImages();
    late.stop();
    patches.length = 0;
    release({});
    await pending;
    assert.deepEqual(patches, [], 'stop 뒤 늦게 온 고아 셈을 그렸다');
  });

  test('⭐ App 배선 — 관리 탭 화면은 그 탭일 때만 그린다(자료는 AdminPage 가 그려질 때만)', () => {
    const app = read('../src/App.tsx');
    assert.match(app, /^ {4}admin: \(\) => <Screen><AdminPage onOpenTab=\{\(t\) => setTab\(t\)\} \/><\/Screen>,$/m);
    const page = read('../src/components/admin/AdminPage.tsx');
    assert.match(page, /const h = startAdminData\(handlers\);[\s\S]*?return \(\) => \{\n\s+h\.stop\(\);/, '떠나면 멈춘다');
    assert.match(page, /const h = startAdminHistory\(date, handlers\);[\s\S]*?return \(\) => \{\n\s+h\.stop\(\);/, '날짜를 바꾸거나 떠나면 멈춘다');
  });
});

// ── ⑥ 2단계 — 이용 통계 · 오류 · 경고 ─────────────────────────────────────────────
const U: UsageView = {
  date: '2026-10-03',
  days: 3,
  since: '2026-10-01',
  today: { mcp: 5, rest: 900 },
  series: [
    { date: '2026-10-01', mcp: 10, rest: 100 },
    { date: '2026-10-02', mcp: 0, rest: 1000 },
    { date: '2026-10-03', mcp: 5, rest: 900 },
  ],
  tools: [],
  agents: [],
  routes: [],
  clients: [],
  more: { tools: 0, agents: 0, routes: 0, clients: 0 },
  top: 10,
  retentionDays: 90,
};
const I: IssuesView = {
  date: '2026-10-03',
  days: 3,
  since: '2026-10-01',
  today: { warn: 2, error: 1, critical: 1, tone: 'bad' },
  series: [
    { date: '2026-10-01', warn: 0, error: 0, critical: 0 },
    { date: '2026-10-02', warn: 1, error: 0, critical: 0 },
    { date: '2026-10-03', warn: 2, error: 1, critical: 1 },
  ],
  keys: [],
  more: 0,
  top: 10,
  retentionDays: 30,
};

class ChangeES {
  static made: ChangeES[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  closed = false;
  readonly listeners = new Map<string, (ev: { data: string }) => void>();
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    ChangeES.made.push(this);
  }
  addEventListener(name: string, fn: (ev: { data: string }) => void) {
    this.listeners.set(name, fn);
  }
  emit(tables: string[]) {
    this.listeners.get('changed')?.({ data: JSON.stringify({ tables }) });
  }
  close() {
    this.closed = true;
  }
}

describe('⑥ 2단계 — 이용 통계 · 오류 · 경고', () => {
  test('오늘 칸 넷 — MCP · REST = usage.today · 오류 = error + critical · 경고 · 자료 없으면 null', () => {
    assert.deepEqual(
      todayCells(U, I).map((c) => [c.key, c.label, c.value]),
      [
        ['mcp', 'MCP 호출', 5],
        ['rest', 'REST 요청', 900],
        ['errors', '오류', 2],
        ['warns', '경고', 2],
      ],
    );
    assert.deepEqual(todayCells(null, null).map((c) => c.value), [null, null, null, null]);
    assert.deepEqual(todayCells(U, null).map((c) => c.value), [5, 900, null, null]);
  });

  test('⭐ 막대 높이 = 그 줄의 가장 큰 날 대비 · 0 은 0 · 작은 수도 보이게(4) · 다 0 이면 다 0', () => {
    assert.deepEqual(barHeights([10, 0, 5]), [100, 0, 50]);
    assert.deepEqual(barHeights([1000, 1]), [100, 4]);
    assert.deepEqual(barHeights([0, 0]), [0, 0]);
    assert.deepEqual(barHeights([]), []);
  });

  test('⭐ 흐름 줄 넷 — 이용 둘 · 오류(error + critical) · 경고 · 줄마다 제 척도(REST 1000 이 MCP 를 누르지 않는다) · 합 · 가장 큰 날', () => {
    const rows = flowRows(U, I);
    assert.deepEqual(rows.map((r) => r.key), ['mcp', 'rest', 'errors', 'warns']);
    const [mcp, rest, errs, warns] = rows;
    assert.deepEqual(mcp.days.map((d) => d.pct), [100, 0, 50]);
    assert.deepEqual(rest.days.map((d) => d.pct), [10, 100, 90]);
    assert.deepEqual([mcp.total, mcp.max, rest.total, rest.max], [15, 10, 2000, 1000]);
    assert.deepEqual(errs.days.map((d) => d.n), [0, 0, 2]);
    assert.deepEqual(warns.days.map((d) => [d.date, d.n]), [['2026-10-01', 0], ['2026-10-02', 1], ['2026-10-03', 2]]);
    assert.deepEqual(flowRows(null, I)[0].days.map((d) => d.n), [0, 0, 0], '이용 자료가 없으면 오류 쪽 날짜로 0');
    assert.deepEqual(flowRows(U, null)[2].days.map((d) => d.n), [0, 0, 0]);
  });

  test('위 열 글 — 에이전트 모름 · 주소 끝자리 + 허브 PC · 외 N · 날짜 짧게', () => {
    assert.equal(agentText(null), '(모름)');
    assert.equal(agentText('ws-p-a'), 'ws-p-a');
    assert.equal(clientText({ tail: '*.1', loopback: true, mcp: 0, rest: 1 }), '*.1 · 허브 PC');
    assert.equal(clientText({ tail: '*.115', loopback: false, mcp: 1, rest: 0 }), '*.115');
    assert.equal(moreText(0), null);
    assert.equal(moreText(3), '외 3');
    assert.equal(dayShort('2026-10-03'), '10-03');
  });

  test('주소 · 기간 — 7일이 기본(첫 값) · 30일 · 서버가 받는 값 안', () => {
    assert.deepEqual([...STATS_PERIODS], [7, 30]);
    assert.deepEqual(statsUrls(7), { usage: '/api/admin/usage?days=7', issues: '/api/admin/issues?days=7' });
    assert.deepEqual(statsUrls(30), { usage: '/api/admin/usage?days=30', issues: '/api/admin/issues?days=30' });
    const server = read('../../src/admin/stats-view.ts');
    const usageDays = /USAGE_DAYS: readonly number\[\] = \[([^\]]*)\]/.exec(server)?.[1].split(',').map(Number) ?? [];
    const issueDays = /ISSUE_DAYS: readonly number\[\] = \[([^\]]*)\]/.exec(server)?.[1].split(',').map(Number) ?? [];
    for (const d of STATS_PERIODS) assert.ok(usageDays.includes(d) && issueDays.includes(d), `${d}일을 서버가 400 으로 거절한다`);
  });

  test('⛔ 화면에 오류 · 경고 판정 문턱이 없다 — 칸 머리 알약 = 서버 issues.today.tone 하나', () => {
    const page = read('../src/components/admin/AdminPage.tsx');
    assert.match(page, /badge=\{p\.data\.issues \? <ToneBadge tone=\{p\.data\.issues\.today\.tone\} \/> : undefined\}/);
    const view = read('../src/components/admin/adminView.ts');
    const today = view.slice(view.indexOf('export function todayCells'), view.indexOf('export interface FlowRow'));
    assert.ok(!/tone|> 0|>= 1/.test(today), '오늘 칸이 판정을 다시 짰다');
  });

  test('⭐ 배선 — 곧바로 둘 · 감시 표(usage_daily · log_issues_5m)가 바뀌면 그것만 다시 · 60초 안전망 · stop 뒤엔 없음', async () => {
    const g = globalThis as unknown as { EventSource?: unknown };
    const prev = g.EventSource;
    g.EventSource = ChangeES;
    ChangeES.made = [];
    mock.timers.enable({ apis: ['setInterval'] });
    const calls: string[] = [];
    const fetch = async (u: string) => {
      calls.push(u);
      return {};
    };
    const patches: string[] = [];
    try {
      const h = startAdminStats(30, { data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch });
      await new Promise((r) => setImmediate(r));
      assert.deepEqual([...calls].sort(), ['/api/admin/issues?days=30', '/api/admin/usage?days=30']);
      assert.deepEqual([...patches].sort(), ['issues', 'usage']);
      assert.equal(ChangeES.made.length, 1);
      calls.length = 0;
      ChangeES.made[0].emit(['usage_daily']);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, ['/api/admin/usage?days=30'], '이용 표가 바뀌면 이용만');
      calls.length = 0;
      ChangeES.made[0].emit(['log_issues_5m']);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, ['/api/admin/issues?days=30']);
      calls.length = 0;
      ChangeES.made[0].emit(['agents', 'messages']);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, [], 'MCP 호출(agents) · 메시지마다 다시 읽지 않는다');
      mock.timers.tick(SAFETY_NET_MS);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual([...calls].sort(), ['/api/admin/issues?days=30', '/api/admin/usage?days=30'], '60초 안전망');
      h.stop();
      calls.length = 0;
      mock.timers.tick(SAFETY_NET_MS);
      ChangeES.made[0].emit(['usage_daily']);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, [], 'stop 뒤엔 안 부른다');
    } finally {
      mock.timers.reset();
      g.EventSource = prev;
    }
    assert.deepEqual([...LIVE_DEPS['admin/usage']], ['usage_daily']);
    assert.deepEqual([...LIVE_DEPS['admin/issues']], ['log_issues_5m']);
  });

  test('⭐ App 배선 — 기간을 바꾸거나 떠나면 멈춘다 · 새로고침이 이 둘도', () => {
    const page = read('../src/components/admin/AdminPage.tsx');
    assert.match(page, /const h = startAdminStats\(days, handlers\);[\s\S]*?return \(\) => \{\n\s+h\.stop\(\);[\s\S]*?\}, \[days\]\);/);
    assert.match(page, /onReload=\{\(\) => \{[\s\S]*?stats\.current\?\.reload\(\);/);
  });
});

// ── ⑦ 3단계 — 백업 정리(11-21 · D5) ──────────────────────────────────────────
const PLAN: BackupsView = {
  keepRecent: 10,
  kept: [
    { label: 'c82538f', bytes: 300, at: '2026-11-20T03:50:00.000Z', kind: 'regular', why: 'recent' },
    { label: '0045-2a8e025', bytes: 200, at: '2026-11-19T21:15:00.000Z', kind: 'migration', why: 'migration' },
  ],
  targets: [
    { label: '81c3753', bytes: 100, at: '2026-10-26T07:09:00.000Z', kind: 'regular' },
    { label: '893428f', bytes: 50, at: '2026-10-27T22:47:00.000Z', kind: 'regular' },
  ],
  count: 4,
  bytes: 650,
  keptBytes: 500,
  targetBytes: 150,
  unreadable: false,
};
describe('⑦ 3단계 — 백업 정리', () => {
  test('BackupsView = 서버 BackupPlan 칸 + unreadable(BackupsView extends BackupPlan)', () => {
    const server = read('../../src/admin/backups.ts');
    const plan = fieldsOf(server, 'BackupPlan');
    assert.ok(plan.length >= 6, plan.join(','));
    assert.deepEqual(fieldsOf(read('../src/components/admin/adminView.ts'), 'BackupsView'), [...plan, 'unreadable'].sort());
    assert.match(server, /export interface BackupsView extends BackupPlan \{\n {2}\/\*\*[^\n]*\*\/\n {2}unreadable: boolean;\n\}/);
  });
  test('⭐ 지우기 본문 = 미리 보기의 지울 후보 꼬리 그대로(남길 것은 싣지 않는다 · 화면이 고르거나 더하지 않는다)', () => {
    assert.deepEqual(pruneBody(PLAN), { labels: ['81c3753', '893428f'] });
    assert.deepEqual(pruneBody({ ...PLAN, targets: [] }), { labels: [] });
    assert.deepEqual(backupsUrls(), { preview: '/api/admin/backups', prune: '/api/admin/backups/prune' });
  });
  test('까닭 · 결과 글', () => {
    assert.deepEqual((['recent', 'migration', 'companion'] as const).map(keepWhyText), ['최근', '마이그레이션 앞', '곁 파일(-wal · -shm)']);
    const r: PruneResult = { deleted: [{ label: 'a', bytes: 2048 }], skipped: [{ label: 'b', why: 'kept' }, { label: 'c', why: 'gone' }, { label: 'd', why: 'gone' }], failed: [], deletedBytes: 2048, after: PLAN };
    assert.equal(pruneResultText(r), '1개 지움 · 2.00 KB · 남길 것이 돼 건너뜀 1 · 이미 없음 2');
    assert.equal(pruneResultText({ ...r, skipped: [], failed: [{ label: 'x', code: 'EBUSY' }] }), '1개 지움 · 2.00 KB · 못 지움 1');
  });
  test('⭐ 자료 — 미리 보기 = GET 한 번 · 지우기 = POST(미리 보기 주소 · 본문 = pruneBody)', async () => {
    const seen: string[] = [];
    assert.deepEqual(await fetchBackups({ get: async (u) => (seen.push(`GET ${u}`), PLAN) }), PLAN);
    const res: PruneResult = { deleted: [], skipped: [], failed: [], deletedBytes: 0, after: PLAN };
    assert.deepEqual(await pruneBackupsNow(PLAN, { post: async (u, b) => (seen.push(`POST ${u} ${JSON.stringify(b)}`), res) }), res);
    assert.deepEqual(seen, ['GET /api/admin/backups', 'POST /api/admin/backups/prune {"labels":["81c3753","893428f"]}']);
  });
  test('⛔ 화면에 남길 것 판정이 없다 — 10 · 00NN 꼴 · 시각 비교를 화면이 다시 짜지 않는다', () => {
    const src = read('../src/components/admin/adminView.ts') + read('../src/components/admin/AdminPage.tsx') + read('../src/components/admin/backupsData.ts');
    assert.ok(!/keepRecent\s*[<>=]|\\d\{4\}|BACKUP_KEEP|mtime|birthtime|slice\(\s*10/.test(src), '화면이 판정을 다시 짰다');
  });
});
