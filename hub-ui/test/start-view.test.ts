// 시작하기 체크리스트 — 규칙 · 기억 · 명령 · 자료 배선(../src/start/startView.ts · startData.ts · 12-01 · 소유자 O1 ~ O5 "권고대로").
// 지키는 것: 다섯 단계 판정(REST 응답 꼴 그대로 넣어서) · 자동으로 뜨는 조건(에이전트 0 · 닫음 · 끝냄) · 기억(허브 주소마다 · 막힌 저장소) ·
//   한 번 끝난 단계 기억(seen) · 다른 PC 명령 = README 꼴 + 허브 주소 · 기본 포트 = 서버 · 자료 주소 · 주기 · 구독 · stop.
// 그려 보기(start-dialog.test.tsx)는 JSX 라 돌연변이 실행기 밖 — 이 파일이 묶음 getting-started 의 시험이다.
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_REST_PORT,
  EMPTY_FACTS,
  START_MEMO_PREFIX,
  STEP_IDS,
  allFinished,
  deviceFacts,
  finishedCount,
  hubHostOf,
  judgeSteps,
  loadMemo,
  loginFacts,
  memoAfter,
  memoKey,
  restPortOf,
  saveMemo,
  setupCommands,
  shouldAutoOpen,
  summaryFacts,
  type StartAuth,
  type StartFacts,
  type StartMemo,
  type StepId,
} from '../src/start/startView';
import { START_URLS, autoOpenPossible, decideAutoOpen, probeAgents, startStartData } from '../src/start/startData';
import { DEVICES_POLL_MS, SAFETY_NET_MS } from '../src/pollPolicy';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

// ── 허브 응답 꼴(서버가 주는 그대로 — 쓰는 칸 밖도 싣는다) ──
const summaryRow = (id: string, agentCount: number, lastMessageAt: string | null = null) => ({
  id,
  name: id,
  description: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  agentCount,
  onlineCount: 0,
  lastSeen: null,
  lastMessageAt,
});
const client = (kind: 'code_tab' | 'cli' | 'mcp_remote' | 'script') => ({
  kind,
  name: kind,
  versions: [],
  open: 1,
  streams: 1,
  sessionsSinceBoot: 1,
  lastSeenAt: '2026-12-01T00:00:00.000Z',
  agents: [],
  sessions: [],
});
const device = (ip: string, hubPc: boolean, kinds: Array<'code_tab' | 'cli' | 'mcp_remote' | 'script'>) => ({
  ip,
  hubPc,
  loopback: ip === '127.0.0.1',
  laptops: [],
  open: 1,
  streams: 1,
  lastSeenAt: '2026-12-01T00:00:00.000Z',
  clients: kinds.map(client),
});
const devicesBody = (...devices: ReturnType<typeof device>[]) => ({
  bootedAt: '2026-12-01T00:00:00.000Z',
  totals: { openSessions: devices.length, liveAddresses: devices.length, seenAddresses: devices.length },
  devices,
});
const family = (id: string) => ({ id, clientName: 'claude-code', clientKind: 'oauth', startedAt: '', endsAt: '', capAt: '', atCap: false, lastCallAt: null, extendedAt: null, lastRefreshAt: null, startIp: null, lastIp: null, openSessions: 0, endingSoon: false, scriptTokens: [] });
const deviceToken = (id: string, expired = false) => ({ id, name: 'headless', ownerLabel: null, boundIp: '192.0.2.30', createdAt: '', expiresAt: '', lastUsedAt: null, lastIp: null, expired, endingSoon: false, openSessions: 0 });
const overviewBody = (families: ReturnType<typeof family>[], deviceTokens: ReturnType<typeof deviceToken>[] = []) => ({
  now: '2026-12-01T00:00:00.000Z',
  thisBrowserApproved: true,
  notices: [],
  waiting: [],
  families,
  deviceTokens,
  browsers: [],
  days: [],
  daily: [],
  shellDaily: [],
});

// ── 로그인 상태(/auth/me → authClient) ──
const AUTH = {
  signedIn: { loading: false, error: null, mode: 'session', accounts: true, authenticated: true, login: 'owner' },
  noAccount: { loading: false, error: null, mode: 'session', accounts: false, authenticated: false, login: null },
  /** 로그인이 꺼진 허브 — 받는 주소가 루프백(127.0.0.1 만 받는 설치) */
  loopbackOnly: { loading: false, error: null, mode: 'off', accounts: false, authenticated: false, login: null },
  lanPlain: { loading: false, error: null, mode: 'https_required', accounts: false, authenticated: false, login: null },
  loading: { loading: true, error: null, mode: null, accounts: null, authenticated: false, login: null },
  unreachable: { loading: false, error: '허브에 닿지 못함', mode: null, accounts: null, authenticated: false, login: null },
} satisfies Record<string, StartAuth>;

const facts = (p: Partial<StartFacts>): StartFacts => ({ ...EMPTY_FACTS, ...p });
const stateOf = (auth: StartAuth, f: StartFacts, memo: StartMemo = {}) =>
  Object.fromEntries(judgeSteps(auth, f, memo).map((s) => [s.id, `${s.state}${s.variant === 'plain' ? '' : `:${s.variant}`}`])) as Record<StepId, string>;

describe('① 판정 — 다섯 단계(REST 응답 꼴로)', () => {
  test('단계는 다섯 · 차례 고정(계정 → 이 PC → 다른 PC → 에이전트 → 첫 메시지)', () => {
    assert.deepEqual([...STEP_IDS], ['account', 'thisPc', 'otherPc', 'agent', 'first']);
    assert.deepEqual(judgeSteps(AUTH.signedIn, EMPTY_FACTS).map((s) => s.id), [...STEP_IDS]);
  });

  test('⭐ ① 계정 — 로그인됨 = 끝 · 계정 0개 = 할 일(등록) · LAN 평문 = HTTPS 먼저 · 루프백 전용 = 건너뜀 · 못 닿음 = 확인 중', () => {
    assert.equal(stateOf(AUTH.signedIn, EMPTY_FACTS).account, 'done:login');
    assert.equal(stateOf(AUTH.noAccount, EMPTY_FACTS).account, 'todo:setup');
    assert.equal(stateOf(AUTH.lanPlain, EMPTY_FACTS).account, 'todo:https');
    assert.equal(stateOf(AUTH.loopbackOnly, EMPTY_FACTS).account, 'skipped:off');
    assert.equal(stateOf(AUTH.loading, EMPTY_FACTS).account, 'unknown');
    assert.equal(stateOf(AUTH.unreachable, EMPTY_FACTS).account, 'unknown');
    // 계정은 있는데 로그인 안 함(로그인 화면이라 창이 안 보인다) · 옛 허브(계정 유무 모름) — 끝으로 치지 않는다
    assert.equal(stateOf({ ...AUTH.noAccount, accounts: true }, EMPTY_FACTS).account, 'unknown');
    assert.equal(stateOf({ ...AUTH.noAccount, accounts: null }, EMPTY_FACTS).account, 'unknown');
  });

  test('⭐ ② 이 PC — MCP 로그인 · 짝지은 기기 · 허브 PC 에서 붙은 Claude 클라이언트 = 끝 · 스크립트만 · 다른 PC 만 = 할 일', () => {
    const login = loginFacts(overviewBody([family('f1')]));
    assert.equal(stateOf(AUTH.signedIn, facts(login)).thisPc, 'done:login');
    const paired = loginFacts(overviewBody([], [deviceToken('d1')]));
    assert.equal(stateOf(AUTH.signedIn, facts(paired)).thisPc, 'done:login', '짝지은 기기도');
    const expired = loginFacts(overviewBody([], [deviceToken('d1', true)]));
    assert.equal(stateOf(AUTH.signedIn, facts({ ...expired, devices: [] })).thisPc, 'todo:login', '만료된 기기 토큰은 세지 않는다');
    const here = deviceFacts(devicesBody(device('192.0.2.10', true, ['cli'])));
    assert.equal(stateOf(AUTH.noAccount, facts({ devices: here })).thisPc, 'done:login', '계정 0개 허브 — 로그인 없이 붙은 것');
    const scriptOnly = deviceFacts(devicesBody(device('127.0.0.1', true, ['script'])));
    assert.equal(stateOf(AUTH.signedIn, facts({ logins: 0, paired: 0, devices: scriptOnly })).thisPc, 'todo:login', '허브 PC 의 운영 스크립트는 Claude 가 아니다');
    const otherOnly = deviceFacts(devicesBody(device('192.0.2.20', false, ['code_tab'])));
    assert.equal(stateOf(AUTH.noAccount, facts({ devices: otherOnly })).thisPc, 'todo:login', '다른 PC 만 붙었다');
    assert.equal(stateOf(AUTH.signedIn, EMPTY_FACTS).thisPc, 'unknown:login', '자료를 못 받음');
  });

  test('⭐ ② 이 PC — 로그인이 꺼진 허브(루프백 전용)는 붙은 Claude 클라이언트나 등록된 에이전트로', () => {
    assert.equal(stateOf(AUTH.loopbackOnly, facts({ devices: [] })).thisPc, 'todo:off');
    const here = deviceFacts(devicesBody(device('127.0.0.1', true, ['code_tab'])));
    assert.equal(stateOf(AUTH.loopbackOnly, facts({ devices: here })).thisPc, 'done:off');
    assert.equal(stateOf(AUTH.loopbackOnly, facts({ devices: [], agents: 1 })).thisPc, 'done:off', '그 허브엔 이 PC 만 붙는다');
    assert.equal(stateOf(AUTH.signedIn, facts({ logins: 0, paired: 0, devices: [], agents: 1 })).thisPc, 'todo:login', 'LAN 허브의 에이전트는 다른 PC 일 수 있다');
  });

  test('⭐ ③ 다른 PC — 허브 PC 아닌 주소 · 짝지은 기기 = 끝 · 루프백 전용 = 건너뜀 · 사람이 건너뜀 · LAN 평문 = https 갈래', () => {
    const other = deviceFacts(devicesBody(device('192.0.2.10', true, ['cli']), device('192.0.2.20', false, ['code_tab'])));
    assert.equal(stateOf(AUTH.signedIn, facts({ devices: other })).otherPc, 'done');
    assert.equal(stateOf(AUTH.signedIn, facts({ devices: [], paired: 1, logins: 1 })).otherPc, 'done', '짝지은 기기 = 화면 없는 다른 머신');
    const hubOnly = deviceFacts(devicesBody(device('192.0.2.10', true, ['cli'])));
    assert.equal(stateOf(AUTH.signedIn, facts({ devices: hubOnly, paired: 0, logins: 1 })).otherPc, 'todo');
    assert.equal(stateOf(AUTH.loopbackOnly, facts({ devices: other })).otherPc, 'skipped:off', '이 설치는 이 PC 만');
    assert.equal(stateOf(AUTH.signedIn, facts({ devices: hubOnly, paired: 0 }), { skipOtherPc: true }).otherPc, 'skipped:user');
    assert.equal(stateOf(AUTH.signedIn, facts({ devices: other }), { skipOtherPc: true }).otherPc, 'done', '실제로 붙으면 건너뜀보다 끝');
    assert.equal(stateOf(AUTH.lanPlain, facts({ devices: hubOnly })).otherPc, 'todo:https');
    assert.equal(stateOf(AUTH.signedIn, EMPTY_FACTS).otherPc, 'unknown');
  });

  test('⭐ ④ 에이전트 — 요약의 agentCount 합 > 0 · 모르면 확인 중', () => {
    assert.equal(stateOf(AUTH.signedIn, facts(summaryFacts([summaryRow('my-team', 0), summaryRow('other', 0)]))).agent, 'todo');
    assert.equal(stateOf(AUTH.signedIn, facts(summaryFacts([summaryRow('my-team', 0), summaryRow('other', 2)]))).agent, 'done');
    assert.equal(stateOf(AUTH.signedIn, facts(summaryFacts([]))).agent, 'todo', '워크스페이스도 없다');
    assert.equal(stateOf(AUTH.signedIn, EMPTY_FACTS).agent, 'unknown');
  });

  test('⭐ ⑤ 첫 메시지나 리포트 — lastMessageAt 하나라도 · 리포트 한 줄 · 둘 다 없으면 할 일 · 모르면 확인 중', () => {
    const quiet = summaryFacts([summaryRow('my-team', 1)]);
    const talked = summaryFacts([summaryRow('my-team', 1), summaryRow('other', 1, '2026-12-01T01:00:00.000Z')]);
    assert.equal(stateOf(AUTH.signedIn, facts({ ...talked, reports: null })).first, 'done', '메시지 하나면 리포트를 몰라도');
    assert.equal(stateOf(AUTH.signedIn, facts({ ...quiet, reports: true })).first, 'done');
    assert.equal(stateOf(AUTH.signedIn, facts({ ...quiet, reports: false })).first, 'todo');
    assert.equal(stateOf(AUTH.signedIn, facts({ ...quiet, reports: null })).first, 'unknown', '리포트를 아직 못 물음');
  });

  test('다 끝남 = 끝 + 건너뜀이 다섯 · 끝낸 셈', () => {
    const done = facts({ agents: 1, messages: true, reports: null, logins: 1, paired: 0, devices: [{ hubPc: false, claude: true }] });
    assert.equal(finishedCount(judgeSteps(AUTH.signedIn, done)), 5);
    assert.ok(allFinished(judgeSteps(AUTH.signedIn, done)));
    const loopback = facts({ agents: 1, messages: false, reports: true, devices: [] });
    assert.ok(allFinished(judgeSteps(AUTH.loopbackOnly, loopback)), '로그인이 꺼진 허브 — ① ③ 은 건너뜀');
    assert.equal(finishedCount(judgeSteps(AUTH.signedIn, facts({ agents: 1 }))), 2, '① 로그인 · ④ 에이전트');
    assert.ok(!allFinished(judgeSteps(AUTH.signedIn, facts({ agents: 1 }))));
    assert.ok(!allFinished([]), '빈 목록은 끝이 아니다');
  });

  test('⭐ 한 번 끝난 단계는 이 브라우저가 기억한다(seen) — 허브를 다시 띄워 /devices 가 비어도 ② ③ 이 도로 풀리지 않는다', () => {
    const restarted = facts({ devices: [], logins: 0, paired: 0 });
    assert.equal(stateOf(AUTH.noAccount, restarted).otherPc, 'todo');
    const s = stateOf(AUTH.noAccount, restarted, { seen: ['thisPc', 'otherPc'] });
    assert.equal(s.thisPc, 'done:login');
    assert.equal(s.otherPc, 'done');
    assert.equal(stateOf(AUTH.loopbackOnly, restarted, { seen: ['otherPc'] }).otherPc, 'skipped:off', '이 설치에 없는 단계는 그대로 건너뜀');
  });
});

describe('② 자동으로 뜨는 조건(O2)', () => {
  test('⭐ 에이전트 0 + 닫지 않음 + 끝내지 않음일 때만 · 수를 모르면 안 뜬다', () => {
    assert.equal(shouldAutoOpen(0, {}), true);
    assert.equal(shouldAutoOpen(1, {}), false, '에이전트가 있다');
    assert.equal(shouldAutoOpen(null, {}), false, '허브에 못 닿았다');
    assert.equal(shouldAutoOpen(0, { dismissed: true }), false, '이 브라우저에서 닫았다');
    assert.equal(shouldAutoOpen(0, { completed: true }), false, '다 끝냈다');
    assert.equal(shouldAutoOpen(0, { seen: ['account'], skipOtherPc: true }), true, '다른 기억은 막지 않는다');
  });

  test('⭐ decideAutoOpen — 기억이 막으면 에이전트 수도 안 묻는다 · 못 닿으면 null(다음에) · 에이전트 0 이면 연다', async () => {
    let asked = 0;
    const probe = (n: number | null) => async () => {
      asked++;
      return n;
    };
    assert.equal(await decideAutoOpen({ dismissed: true }, probe(0)), false);
    assert.equal(await decideAutoOpen({ completed: true }, probe(0)), false);
    assert.equal(asked, 0, '막혔는데 허브에 물었다');
    assert.equal(await decideAutoOpen({}, probe(0)), true);
    assert.equal(await decideAutoOpen({}, probe(3)), false);
    assert.equal(await decideAutoOpen({}, probe(null)), null, '못 정함 — 다음에 다시');
    assert.equal(asked, 3);
    assert.equal(autoOpenPossible({}), true);
  });

  test('probeAgents — /workspaces/summary 의 agentCount 합 · 꼴이 틀리거나 실패면 null', async () => {
    const urls: string[] = [];
    const ok = async (u: string) => {
      urls.push(u);
      return [summaryRow('my-team', 0), summaryRow('other', 0)];
    };
    assert.equal(await probeAgents(ok), 0);
    assert.deepEqual(urls, ['/api/workspaces/summary']);
    assert.equal(await probeAgents(async () => [summaryRow('my-team', 2)]), 2);
    assert.equal(await probeAgents(async () => ({ error: 'login_required' })), null);
    assert.equal(
      await probeAgents(async () => {
        throw new Error('502');
      }),
      null,
    );
  });

  test('⭐ memoAfter — 허브 자료로 끝난 단계를 seen 에 · 다 끝나면 completed · 바뀐 것이 없으면 null(쓰지 않는다)', () => {
    const some = facts({ agents: 1, messages: false, reports: false, logins: 1, paired: 0, devices: [] });
    const m1 = memoAfter({}, AUTH.signedIn, some);
    assert.deepEqual(m1, { seen: ['account', 'thisPc', 'agent'] });
    assert.equal(memoAfter(m1!, AUTH.signedIn, some), null, '같은 자료로 다시 쓰지 않는다');
    const all = facts({ ...some, messages: true, devices: [{ hubPc: false, claude: true }] });
    const m2 = memoAfter(m1!, AUTH.signedIn, all);
    assert.deepEqual(m2, { seen: [...STEP_IDS], completed: true });
    assert.equal(memoAfter(m2!, AUTH.signedIn, all), null);
    assert.deepEqual(memoAfter({ dismissed: true }, AUTH.signedIn, facts({ agents: 0, logins: 0, paired: 0, devices: [] })), { dismissed: true, seen: ['account'] }, '닫은 기억은 그대로');
    const skip = memoAfter({ skipOtherPc: true, seen: ['account', 'thisPc', 'agent'] }, AUTH.signedIn, facts({ ...some, messages: true }));
    assert.deepEqual(skip, { skipOtherPc: true, seen: ['account', 'thisPc', 'agent', 'first'], completed: true }, '건너뛴 ③ 도 끝낸 셈');
  });
});

describe('③ 기억 — localStorage(허브 주소마다 · O3)', () => {
  const fakeStore = () => {
    const m = new Map<string, string>();
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  test('⭐ 허브 주소마다 키 · 쓰고 읽기 · 다른 허브의 기억은 안 섞인다', () => {
    const s = fakeStore();
    assert.equal(memoKey('192.0.2.10:5173'), `${START_MEMO_PREFIX}192.0.2.10:5173`);
    assert.ok(START_MEMO_PREFIX.startsWith('mcphub.dashboard.'), '대시보드 기억 이름 꼴');
    saveMemo('192.0.2.10:5173', { dismissed: true, seen: ['account'] }, s);
    assert.deepEqual(loadMemo('192.0.2.10:5173', s), { dismissed: true, seen: ['account'] });
    assert.deepEqual(loadMemo('192.0.2.11:5173', s), {}, '다른 허브 주소');
    assert.deepEqual([...s.m.keys()], [`${START_MEMO_PREFIX}192.0.2.10:5173`]);
  });

  test('⭐ 저장소가 막혀도(읽기 · 쓰기가 던짐 · 없음) 던지지 않는다 — 빈 기억 · 화면은 돈다', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.deepEqual(loadMemo('192.0.2.10:5173', blocked), {});
    assert.doesNotThrow(() => saveMemo('192.0.2.10:5173', { dismissed: true }, blocked));
    assert.deepEqual(loadMemo('192.0.2.10:5173', null), {});
    assert.doesNotThrow(() => saveMemo('192.0.2.10:5173', { dismissed: true }, null));
    // Node 시험엔 localStorage 가 없다(또는 막혔다) — 기본 저장소로 불러도 던지지 않는다
    assert.doesNotThrow(() => saveMemo('192.0.2.10:5173', { dismissed: true }));
    assert.equal(typeof loadMemo('192.0.2.10:5173'), 'object');
  });

  test('깨진 값 · 모르는 칸 = 아는 칸만(빈 기억)', () => {
    const s = fakeStore();
    s.m.set(memoKey('h'), '{not json');
    assert.deepEqual(loadMemo('h', s), {});
    s.m.set(memoKey('h'), JSON.stringify({ dismissed: 'yes', completed: true, seen: ['agent', 'nope', 3], extra: 1 }));
    assert.deepEqual(loadMemo('h', s), { completed: true, seen: ['agent'] });
    s.m.set(memoKey('h'), 'null');
    assert.deepEqual(loadMemo('h', s), {});
  });
});

describe('④ 다른 PC 명령 · 허브 주소', () => {
  test('⭐ 명령 꼴 = 화면 언어의 README "Connect a client PC"(옵션까지) — 영어 = README.md(?lang=en) · 한국어 = README.ko.md · PowerShell · macOS · Linux', () => {
    for (const [file, l] of [
      ['../../README.md', 'en'],
      ['../../README.ko.md', 'ko'],
    ] as const) {
      const readme = read(file);
      const c = setupCommands('<hub-address>', DEFAULT_REST_PORT, l);
      assert.ok(readme.includes(`\n${c.ps1}\n`), `${file} 에 없는 PowerShell 꼴: ${c.ps1}`);
      assert.ok(readme.includes(`\n${c.sh}\n`), `${file} 에 없는 sh 꼴: ${c.sh}`);
    }
    assert.ok(setupCommands('<hub-address>', DEFAULT_REST_PORT, 'en').sh.includes('"http://<hub-address>:4001/scripts/setup-hub-tls.sh?lang=en"'));
    assert.equal(setupCommands('<hub-address>', DEFAULT_REST_PORT).sh, setupCommands('<hub-address>', DEFAULT_REST_PORT, 'ko').sh, '기본 = 한국어 꼴');
  });

  test('⭐ 배선 — 시작하기 창은 지금 화면 언어로 명령을 만든다(GettingStarted.tsx)', () => {
    assert.match(read('../src/start/GettingStarted.tsx'), /setupCommands\([^;]*, lang\(\)\)\}/);
  });

  test('⭐ 허브 주소 · 포트가 채워진다(포트 = /health 의 port)', () => {
    const c = setupCommands('192.0.2.10', 4101);
    assert.equal(
      c.ps1,
      'curl.exe -fsS http://192.0.2.10:4101/scripts/setup-hub-tls.ps1 -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1 -OAuth -TrustBrowser',
    );
    assert.equal(c.sh, 'curl -fsS http://192.0.2.10:4101/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh --oauth --trust-browser');
    assert.equal(restPortOf({ status: 'ok', port: 4101, tls: true }), 4101);
    assert.equal(restPortOf({ status: 'ok', tls: true }), null, 'LAN 의 줄인 몸 — 포트 없음');
    assert.equal(restPortOf({ port: '4001' }), null);
    assert.equal(restPortOf({ port: 70000 }), null);
    assert.equal(restPortOf(null), null);
  });

  test('⭐ 루프백 이름(localhost · 127.x · [::1])이면 다른 PC 가 쓸 주소를 모른다(null) · LAN 주소 · 이름은 그대로', () => {
    for (const h of ['localhost', 'LOCALHOST', 'hub.localhost', '127.0.0.1', '127.1.2.3', '[::1]', '::1', '', '  '])
      assert.equal(hubHostOf(h), null, h);
    assert.equal(hubHostOf('192.0.2.10'), '192.0.2.10');
    assert.equal(hubHostOf('hub-pc'), 'hub-pc');
    assert.equal(hubHostOf('[2001:db8::10]'), '[2001:db8::10]');
  });

  test('기본 REST 포트 = 서버 src/util/ports.ts 의 DEFAULT_PORT_API(대시보드는 그 파일을 못 부른다 — 글로 대조)', () => {
    const m = /export const DEFAULT_PORT_API = (\d+);/.exec(read('../../src/util/ports.ts'));
    assert.ok(m, 'ports.ts 에서 DEFAULT_PORT_API 를 못 찾았다');
    assert.equal(DEFAULT_REST_PORT, Number(m[1]));
  });
});

// ── 자료 배선 — 가짜 EventSource(구독 · changed 쏘기) ──
class FakeEventSource {
  static made: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  closed = false;
  readonly url: string;
  readonly on = new Map<string, Array<(ev: { data: string }) => void>>();
  constructor(url: string) {
    this.url = url;
    FakeEventSource.made.push(this);
  }
  addEventListener(name: string, fn: (ev: { data: string }) => void) {
    this.on.set(name, [...(this.on.get(name) ?? []), fn]);
  }
  close() {
    this.closed = true;
  }
  changed(...tables: string[]) {
    for (const fn of this.on.get('changed') ?? []) fn({ data: JSON.stringify({ tables }) });
  }
}

const tick = () => new Promise((r) => setImmediate(r));

async function withFakes(run: (o: { calls: string[]; got: Partial<StartFacts>[]; routes: Map<string, unknown> }) => Promise<void>) {
  const g = globalThis as unknown as { EventSource?: unknown };
  const prev = g.EventSource;
  g.EventSource = FakeEventSource;
  FakeEventSource.made = [];
  mock.timers.enable({ apis: ['setInterval'] });
  const calls: string[] = [];
  const got: Partial<StartFacts>[] = [];
  const routes = new Map<string, unknown>();
  try {
    await run({ calls, got, routes });
  } finally {
    mock.timers.reset();
    g.EventSource = prev;
  }
}

const fetchFrom = (calls: string[], routes: Map<string, unknown>) => async (u: string) => {
  calls.push(u);
  if (!routes.has(u)) throw new Error(`404 ${u}`);
  return routes.get(u);
};

describe('⑤ 자료 배선 — 주소 · 주기 · 구독 · stop', () => {
  test('주소 — 이미 있는 REST 만(요약 · overview · 기기 · health · 리포트 한 줄 · 워크스페이스 이름은 인코딩)', () => {
    assert.deepEqual(
      { ...START_URLS, reports: START_URLS.reports('my team/x') },
      {
        summary: '/api/workspaces/summary',
        overview: '/api/auth/overview',
        devices: '/api/devices',
        health: '/api/health',
        reports: '/api/workspaces/my%20team%2Fx/reports?hidden=include&limit=1',
      },
    );
  });

  test('⭐ 열 때 셋(요약 · 기기 · health) + 로그인했으면 overview · 기기만 15초 · 나머지는 이벤트 + 60초 · stop 뒤엔 없음', async () => {
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, [summaryRow('my-team', 1, '2026-12-01T01:00:00.000Z')]);
      routes.set(START_URLS.devices, devicesBody(device('192.0.2.10', true, ['cli'])));
      routes.set(START_URLS.overview, overviewBody([family('f1')], [deviceToken('d1')]));
      routes.set(START_URLS.health, { status: 'ok', port: 4101 });
      const h = startStartData({ authenticated: true, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      await tick();
      assert.deepEqual([...calls].sort(), ['/api/auth/overview', '/api/devices', '/api/health', '/api/workspaces/summary']);
      const all = Object.assign({}, ...got) as StartFacts;
      assert.deepEqual(all, { agents: 1, messages: true, devices: [{ hubPc: true, claude: true }], logins: 2, paired: 1, restPort: 4101 });
      calls.length = 0;
      assert.equal(DEVICES_POLL_MS, 15_000);
      mock.timers.tick(DEVICES_POLL_MS);
      await tick();
      assert.deepEqual(calls, ['/api/devices'], '15초엔 기기만(허브 메모리 — 이벤트가 없다)');
      calls.length = 0;
      mock.timers.tick(SAFETY_NET_MS - DEVICES_POLL_MS);
      await tick();
      assert.deepEqual(calls.filter((c) => c !== '/api/devices').sort(), ['/api/auth/overview', '/api/workspaces/summary'], '60초 안전망');
      assert.ok(!calls.includes('/api/health'), 'health 는 한 번');
      calls.length = 0;
      const es = FakeEventSource.made.at(-1)!;
      es.changed('agents');
      await tick();
      assert.deepEqual(calls, ['/api/workspaces/summary'], 'agents 가 바뀌면 요약');
      calls.length = 0;
      es.changed('auth');
      await tick();
      assert.deepEqual(calls, ['/api/auth/overview'], '인증이 바뀌면 overview');
      h.stop();
      calls.length = 0;
      mock.timers.tick(SAFETY_NET_MS);
      es.changed('agents', 'auth', 'reports');
      await tick();
      assert.deepEqual(calls, [], 'stop 뒤엔 안 부른다');
      assert.ok(FakeEventSource.made.every((e) => e.closed), '구독도 닫혔다');
    });
  });

  test('⭐ 로그인 안 함(로그인이 꺼진 허브 · 계정 0개)이면 overview 를 부르지 않는다', async () => {
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, [summaryRow('my-team', 0, '2026-12-01T01:00:00.000Z')]);
      routes.set(START_URLS.devices, devicesBody());
      const h = startStartData({ authenticated: false, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      await tick();
      assert.ok(!calls.includes('/api/auth/overview'), calls.join(','));
      const all = Object.assign({}, ...got) as Partial<StartFacts>;
      assert.equal(all.logins, undefined);
      assert.equal(all.restPort, undefined, 'health 실패 = 포트 없음(기본값을 쓴다)');
      h.stop();
    });
  });

  test('⭐ 메시지가 없을 때만 리포트를 묻는다 — 워크스페이스마다(인코딩) · 하나 찾으면 멈춤 · reports 표가 바뀌면 다시', async () => {
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, [summaryRow('a b', 1), summaryRow('c', 0), summaryRow('d', 0)]);
      routes.set(START_URLS.devices, devicesBody());
      routes.set(START_URLS.reports('a b'), { data: [], total: 0, limit: 1, truncated: false });
      routes.set(START_URLS.reports('c'), { data: [{ id: 7 }], total: 1, limit: 1, truncated: false });
      routes.set(START_URLS.reports('d'), { data: [{ id: 8 }], total: 1, limit: 1, truncated: false });
      const h = startStartData({ authenticated: false, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      await tick();
      await tick();
      const asked = calls.filter((c) => c.includes('/reports'));
      assert.deepEqual(asked, ['/api/workspaces/a%20b/reports?hidden=include&limit=1', '/api/workspaces/c/reports?hidden=include&limit=1'], '하나 찾으면 멈춘다');
      assert.ok(got.some((p) => p.reports === true));
      calls.length = 0;
      FakeEventSource.made.at(-1)!.changed('reports');
      await tick();
      await tick();
      assert.ok(calls.some((c) => c.includes('/reports')), 'reports 가 바뀌면 다시 묻는다');
      h.stop();
    });
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, [summaryRow('a', 1, '2026-12-01T01:00:00.000Z')]);
      routes.set(START_URLS.devices, devicesBody());
      const h = startStartData({ authenticated: false, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      await tick();
      await tick();
      assert.ok(!calls.some((c) => c.includes('/reports')), '메시지가 있으면 리포트는 안 묻는다');
      assert.ok(got.some((p) => p.messages === true));
      h.stop();
    });
  });

  test('⭐ 창을 닫은(stop) 뒤에 온 늦은 답은 버린다 — health 한 번짜리도', async () => {
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, [summaryRow('my-team', 0)]);
      routes.set(START_URLS.devices, devicesBody());
      routes.set(START_URLS.health, { status: 'ok', port: 4101 });
      const h = startStartData({ authenticated: false, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      h.stop();
      await tick();
      await tick();
      assert.ok(calls.includes(START_URLS.health), '물은 뒤에 닫았다');
      assert.deepEqual(got, []);
    });
  });

  test('꼴이 틀린 응답(오류 몸)은 판정 자료로 안 쓴다', async () => {
    await withFakes(async ({ calls, got, routes }) => {
      routes.set(START_URLS.summary, { error: 'login_required' });
      routes.set(START_URLS.devices, { error: 'login_required' });
      routes.set(START_URLS.overview, { error: 'login_required' });
      const h = startStartData({ authenticated: true, onFacts: (p) => got.push(p), fetch: fetchFrom(calls, routes) });
      await tick();
      assert.deepEqual(got, []);
      h.stop();
    });
  });
});
