// 변경 구독 배선 — 2026-09-18 폴링 비용 2순위(Explorer → SSE 모니터)를 고정한다.
//
// ── 무엇을 지키나 ────────────────────────────────────────────────────────
// 화면은 "어느 표가 바뀌면 다시 가져올지"를 선언하고(`LIVE_DEPS`), 서버 라우트는 "이 응답이
// 어느 표에 의존하는지"를 `notModified(...)` 에 선언한다. **둘이 갈라지면 조용히 실패한다** —
// 클라이언트 목록이 부족하면 그 축의 변화를 놓쳐 60초 백스톱 전엔 화면이 안 바뀌고,
// 모르는 표 이름을 적으면 영원히 안 깨어난다. 어느 쪽도 예외를 내지 않는다.
// 그래서 서버 소스를 **텍스트로 읽어** 대조한다(tech-scope.test.ts 선례: FE 는 import, BE 는
// 파싱 — BE 모듈은 db 를 끌어와 import 할 수 없다).
//
// ── 왜 정적 게이트인가 ──────────────────────────────────────────────────
// 구독은 `useEffect` 안에 있고 hub-ui 테스트는 SSR 이라 효과를 실행하지 않는다. 1단계에서
// 실제로 "의존성에서 tab 을 빼는 주입이 어떤 테스트도 안 깼다"를 겪었다(poll-policy.test.ts).
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { WATCHED_TABLES, LIVE_DEPS, unionTables } from '../src/live/changes';
import { startLiveResource } from '../src/hooks/liveResource';
import { MACHINES_POLL_MS, SAFETY_NET_MS } from '../src/pollPolicy';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

/** 서버 `WATCHED_TABLES` — `as const` 배열 리터럴을 텍스트에서 뽑는다. */
function serverWatchedTables(): string[] {
  const src = read('../../src/api/change-token.ts');
  const m = /export const WATCHED_TABLES = \[([^\]]*)\] as const/.exec(src);
  assert.ok(m, '서버 change-token.ts 에서 WATCHED_TABLES 를 못 찾았다 — 게이트를 고칠 것');
  return [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]); // 숫자도(0047 log_issues_5m)
}

/** 서버 라우트의 `notModified(req, reply, <identity>, [tables])` 선언 전부 → { key: tables }. */
function serverRouteDeps(): Record<string, string[]> {
  // tech · files = drizzle/0035(2026-10-23) — `/tech/categories` · `/files` 가 싼 토큰을 건다.
  // admin = 관리 탭 2단계(11-21 · drizzle/0047) — `/admin/usage` · `/admin/issues` 가 싼 토큰을 건다.
  const files = ['agents', 'context', 'flow', 'messages', 'workspaces', 'tech', 'files', 'admin'];
  const out: Record<string, string[]> = {};
  for (const f of files) {
    const src = read(`../../src/api/routes/${f}.ts`);
    const re = /notModified\(\s*req,\s*reply,\s*(?:`([\w/-]+)(?::[^`]*)?`|'([\w/-]+)'),\s*\[([^\]]*)\]/g;
    for (const m of src.matchAll(re)) {
      const key = m[1] ?? m[2];
      const tables = [...m[3].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      out[key] = tables;
    }
  }
  return out;
}

describe('⭐ 클라이언트 표 목록 = 서버 표 목록', () => {
  test('WATCHED_TABLES 가 서버와 같다 — 모르는 이름은 영원히 안 깨어난다', () => {
    const server = serverWatchedTables();
    assert.ok(server.length > 0, '서버 목록을 빈손으로 읽었다(파서가 헛돌면 아래가 공허해진다)');
    // The scenarios table comes with the hub's half of the Scenarios tab, on a branch of its own. Once both are together this line does
    // nothing any more and can go.
    const onItsWay = ['scenarios'].filter((x) => !server.includes(x));
    assert.deepEqual([...WATCHED_TABLES].sort(), [...server, ...onItsWay].sort());
  });
});

/**
 * 서버는 선언하지만 대시보드가 **부르지 않는** 자원 — 11-07 메인 화면 개편(b243b0a)이 옛 그래프 · 메시지 목록을 뺐다
 * (서버 `/flow-graph` · `/messages?…` 는 MCP 와 같은 서비스 · 스크립트용으로 남는다). 듣는 화면이 없으니 LIVE_DEPS 에 두지 않는다
 * (11-13 리포트 #2211 하 4.9) — 다시 부르는 화면이 생기면 여기서 빼고 LIVE_DEPS 에 되살린다(아래 시험이 빈자리를 잡는다).
 */
const NOT_ON_DASHBOARD: Record<string, RegExp> = {
  'flow-graph': /(?:\/api|\$\{API\})\/flow-graph\b/,
  messages: /(?:\/api|\$\{API\})\/messages(?:\?|`|'|"|\$\{qs)/,
};

/** hub-ui/src 의 .ts · .tsx 전부(주석은 걷고) — 대시보드가 그 주소를 부르는지 본다. */
function dashboardSources(): { file: string; code: string }[] {
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const out: { file: string; code: string }[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}${dir.endsWith('/') || dir.endsWith('\\') ? '' : '/'}${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) {
        const code = readFileSync(p, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|[^:])\/\/.*$/gm, '$1');
        out.push({ file: p, code });
      }
    }
  };
  walk(root);
  return out;
}

describe('⭐ LIVE_DEPS ⊇ 서버 라우트 선언 — 부족하면 그 축의 변화를 놓친다', () => {
  const deps = serverRouteDeps();

  test('서버 선언을 실제로 읽었다 (빈손 금지)', () => {
    assert.ok(Object.keys(deps).length >= 10, `notModified 선언을 ${Object.keys(deps).length}개만 찾았다 — 파서가 낡았다`);
    // 0035 의 두 선언을 실제로 읽었나 — 파일 목록에서 빠지면 아래 대조가 그 둘을 조용히 건너뛴다.
    assert.ok(deps['files'] && deps['tech/categories'], `0035 선언을 못 읽었다: ${Object.keys(deps).join(', ')}`);
    for (const key of Object.keys(NOT_ON_DASHBOARD)) assert.ok(deps[key], `서버가 '${key}' 를 더는 선언하지 않는다 — NOT_ON_DASHBOARD 에서 뺀다`);
  });

  test('대시보드가 부르지 않는 자원(NOT_ON_DASHBOARD) — 부르는 곳이 정말 없고 · LIVE_DEPS 에도 없다(듣는 화면 없는 선언)', () => {
    const src = dashboardSources();
    assert.ok(src.length >= 50, `대시보드 소스를 ${src.length}개만 읽었다 — 탐색기가 낡았다`);
    assert.ok(
      src.some((s) => /(?:\/api|\$\{API\})\/workspaces/.test(s.code)),
      '대시보드가 부르는 주소(/workspaces)도 못 찾았다 — 아래 "부르는 곳 없음"이 공허해진다',
    );
    for (const [key, re] of Object.entries(NOT_ON_DASHBOARD)) {
      const callers = src.filter((s) => re.test(s.code)).map((s) => s.file);
      assert.deepEqual(callers, [], `'${key}' 를 부르는 화면이 있다 — NOT_ON_DASHBOARD 에서 빼고 LIVE_DEPS 에 그 표를 둔다`);
      assert.ok(!(key in LIVE_DEPS), `LIVE_DEPS 에 듣는 화면이 없는 '${key}' 가 남았다`);
    }
  });

  for (const [key, tables] of Object.entries(deps)) {
    if (key in NOT_ON_DASHBOARD) continue;
    test(`${key}: 클라이언트가 [${tables.join(', ')}] 를 전부 듣는다`, () => {
      const client = (LIVE_DEPS as Record<string, readonly string[]>)[key];
      assert.ok(client, `LIVE_DEPS 에 '${key}' 가 없다 — 서버는 그 이름으로 응답 의존을 선언한다`);
      const missing = tables.filter((t) => !client.includes(t));
      assert.deepEqual(missing, [], `'${key}' 가 안 듣는 표: ${missing.join(', ')} — 그 표가 바뀌어도 화면이 60초 전엔 안 바뀐다`);
    });
  }

  // 11-14 리포트 #2211 뼈대-3 ⓑ(소유자 결정 ⑩) — touchAgent 가 MCP 호출마다 agents 를 써서 이 셋의 304 가 늘 깨졌다(서버 시험 test/change-token-agents.test.ts)
  test('⭐ agents 표(touchAgent — MCP 호출마다)로 깨우지 않는 셋 — conversations · entries · threads(서버 선언 · 화면 둘 다)', () => {
    for (const k of ['conversations', 'entries', 'threads'] as const) {
      assert.ok(!(LIVE_DEPS[k] as readonly string[]).includes('agents'), `화면 ${k} 가 agents 를 듣는다 — MCP 호출마다 다시 가져온다`);
      assert.ok(deps[k] && !deps[k].includes('agents'), `서버 ${k} 가 agents 를 토큰에 넣는다 — 304 가 늘 깨진다: ${deps[k]}`);
    }
  });

  test('LIVE_DEPS 의 모든 표는 WATCHED_TABLES 안에 있다', () => {
    for (const [key, tables] of Object.entries(LIVE_DEPS)) {
      for (const t of tables) {
        assert.ok((WATCHED_TABLES as readonly string[]).includes(t), `'${key}' 가 감시 대상이 아닌 표 '${t}' 를 듣는다`);
      }
    }
  });

  test('unionTables 는 중복을 없애고 순서를 보존한다', () => {
    assert.deepEqual(unionTables(['agents', 'messages'], ['messages', 'entries']), ['agents', 'messages', 'entries']);
  });
});

describe('⛔ 배선 게이트 — 화면이 실제로 구독하는가 (5초 폴링으로 되돌아가지 않았나)', () => {
  const FILES: Record<string, string> = {
    'explorer/AgentCardList.tsx': '../src/components/explorer/AgentCardList.tsx',
    'explorer/WorkspaceCardList.tsx': '../src/components/explorer/WorkspaceCardList.tsx',
    'explorer/AgentDetail.tsx': '../src/components/explorer/AgentDetail.tsx',
    // 11-07 메인 화면 개편 — Flow 탭의 구독은 App.tsx 가 부르는 mainData.ts 에 있다(App 배선은 아래 시험)
    'main/mainData.ts': '../src/components/main/mainData.ts',
    // 0035(2026-10-23) — 그 전엔 Reports · Tech 5초 · Files 15초 고정 폴링
    'reports/ReportCardList.tsx': '../src/components/reports/ReportCardList.tsx',
    'tech/TechPage.tsx': '../src/components/tech/TechPage.tsx',
    'files/FilesPage.tsx': '../src/components/files/FilesPage.tsx',
    'scenarios/ScenariosPage.tsx': '../src/components/scenarios/ScenariosPage.tsx',
    'scenarios/ScenarioScreen.tsx': '../src/components/scenarios/ScenarioScreen.tsx',
  };

  for (const [name, rel] of Object.entries(FILES)) {
    test(`${name}: LIVE_DEPS 로 구독하고, 5초 폴링 상수가 없다`, () => {
      const src = read(rel);
      assert.ok(src.includes('LIVE_DEPS'), `${name} 이 LIVE_DEPS 를 안 쓴다 — 무엇을 들을지 선언이 없다`);
      assert.ok(
        src.includes('subscribeChanges(') || /live:\s*\{/.test(src),
        `${name} 이 구독을 안 건다(subscribeChanges 도 live: 옵션도 없다)`,
      );
      assert.ok(!/POLL_INTERVAL\s*=\s*5000/.test(src), `${name} 에 5초 폴링 상수가 되살아났다`);
      assert.ok(!/setInterval\([^;]*,\s*5000\s*\)/.test(src), `${name} 에 5초 setInterval 이 있다`);
    });
  }

  test('⭐ Flow 탭(메인 화면) — App 이 두 묶음을 부르고 · 여섯 자원이 제 표를 듣고 · 안전망 60초 · 머신만 15초', () => {
    const app = read('../src/App.tsx');
    assert.ok(app.includes('startMainData(') && app.includes('startDayData('), 'App.tsx 가 메인 화면 자료를 안 건다');
    const src = read(FILES['main/mainData.ts']);
    for (const k of ['agents', 'now', 'waiting', 'threads', 'history'])
      assert.match(src, new RegExp(`tables:\\s*LIVE_DEPS\\.${k}\\s*\\}`), `${k} 자원이 자기 표를 안 듣는다`);
    // 주기 둘의 정본 = pollPolicy.ts(11-13 #2211 G2 — 옛 MAIN_SAFETY_MS · MACHINES_POLL_MS = 숫자 · 머신은 주석으로만 Machines 탭과 맞췄다)
    assert.ok(SAFETY_NET_MS >= 60_000, `안전망이 ${SAFETY_NET_MS}ms — 60초 미만이면 안전망이 아니라 폴링이다`);
    assert.equal(MACHINES_POLL_MS, 15_000, '머신 잠금은 15초(machine_* 는 감시 표가 아니다 · Machines 탭과 같은 상수)');
    assert.match(src, /url: u\.machines, intervalMs: MACHINES_POLL_MS, live: null/);
    assert.equal((src.match(/intervalMs: SAFETY_NET_MS/g) ?? []).length, 5, '머신 밖 다섯은 안전망(60초)');
    assert.doesNotMatch(src, /intervalMs:\s*[\d_]+/, '주기를 숫자로 다시 적었다 — pollPolicy.ts 로');
  });

  test('⭐ Reports · Tech · Files — 갱신 주기 상수 · intervalMs 가 전부 60초 이상이다 (5초 · 15초로 돌아가지 않았나)', () => {
    // 위 공통 검사는 `5000` 만 본다 — Files 의 옛 값은 `REFRESH_MS = 15_000` 이었다. 이름에 기대지 않고 숫자를 본다.
    for (const name of ['reports/ReportCardList.tsx', 'tech/TechPage.tsx', 'files/FilesPage.tsx']) {
      const src = read(FILES[name]);
      const found = [
        ...src.matchAll(/(?:const\s+[A-Z_]*(?:INTERVAL|REFRESH|POLL)[A-Z_]*\s*=|intervalMs:)\s*([\d_]+)/g),
        ...src.matchAll(/setInterval\([^;]*?,\s*([\d_]+)\s*\)/g),
      ].map((m) => Number(m[1].replace(/_/g, '')));
      for (const ms of found) assert.ok(ms >= 60_000, `${name} 에 ${ms}ms 주기가 있다 — 60초 미만이면 안전망이 아니라 폴링이다`);
    }
    // Files 는 usePolledResource 의 live 로 간다 — 안전망 주기는 그 훅의 기본값(아래 시험이 60초 이상을 지킨다).
    const files = read(FILES['files/FilesPage.tsx']);
    assert.match(
      files,
      /live:\s*\{\s*workspace:\s*workspaceId,\s*tables:\s*LIVE_DEPS\.files\s*\}/,
      'FilesPage 목록이 live 로 files 자원의 표를 안 듣는다',
    );
    const tech = read(FILES['tech/TechPage.tsx']);
    assert.match(tech, /tables:\s*LIVE_DEPS\.tech\s*\}/, '기술 목록(/tech)이 자기 표를 안 듣는다');
    assert.ok(tech.includes("LIVE_DEPS['tech/categories']"), '카테고리 목록이 자기 표를 안 듣는다');
    assert.ok(read(FILES['reports/ReportCardList.tsx']).includes('LIVE_DEPS.reports'), '리포트 목록이 자기 표를 안 듣는다');
  });

  test('⛔ 사용자 동작 뒤 다시 읽기가 URL · effect 의존성을 바꾸지 않는다 — 바꾸면 EventSource 가 다시 열린다', () => {
    // URL 에 키(`_k=${n}`)를 싣거나 effect 의존성에 수를 넣으면 effect 가 다시 돌아 구독을 풀었다 다시 걸고,
    // 그 라벨의 유일한 EventSource 가 닫혔다 다시 열린다 — 서버 감시가 멈췄다 다시 서며 그 틈의 변경을 놓쳤다
    // (2026-10-23 검토 지적). 다시 읽기는 usePolledResource 의 reload() 로만 한다.
    for (const name of ['reports/ReportCardList.tsx', 'tech/TechPage.tsx', 'files/FilesPage.tsx']) {
      const src = read(FILES[name]);
      assert.ok(!/_k=/.test(src), `${name} 이 URL 에 캐시 키를 싣는다 — reload() 를 써라`);
      assert.ok(!/\brefreshKey\b/.test(src), `${name} 에 refreshKey 가 되살아났다 — reload() 를 써라`);
      assert.ok(!/subscribeChanges\(/.test(src), `${name} 이 구독을 손으로 건다 — usePolledResource 의 live 로`);
      // 돌려받은 reload 마다 실제로 부르는가 — 주석은 빼고 본다(주석의 "reload()" 가 이 검사를 속였다: 돌연변이 U9).
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const names = [...code.matchAll(/\{[^}]*?\breload(?:\s*:\s*(\w+))?[^}]*\}\s*=\s*usePolledResource/g)].map(
        (m) => m[1] ?? 'reload',
      );
      assert.ok(names.length > 0, `${name} 이 usePolledResource 의 reload 를 안 받는다 — 동작 뒤 다시 읽기가 사라졌다`);
      for (const n of names) {
        assert.match(code, new RegExp(`\\b${n}\\(\\)`), `${name}: ${n} 를 돌려받고 안 부른다 — 동작 뒤 다시 읽기가 사라졌다`);
      }
    }
    // 훅 자체: effect 의존성은 자원을 가르는 것뿐이고, reload 는 그 effect 밖에서 핸들을 부른다.
    const hook = read('../src/hooks/usePolledResource.ts');
    const deps = /\}, \[([^\]]*)\]\);\n\n {2}const reload/.exec(hook);
    assert.ok(deps, 'usePolledResource 의 effect 의존성 배열을 못 찾았다 — 게이트를 고칠 것');
    assert.deepEqual(
      deps[1].split(',').map((x) => x.trim()),
      ['url', 'intervalMs', 'errorMessage', 'liveWorkspace', 'liveTablesKey'],
    );
  });

  test('AgentDetail 의 백스톱은 60초 이상이다 — 그 아래면 폴링이 주 경로가 된다', () => {
    const src = read(FILES['explorer/AgentDetail.tsx']);
    assert.match(src, /const BACKSTOP_INTERVAL = SAFETY_NET_MS;/, 'AgentDetail 의 백스톱 = pollPolicy.ts 의 안전망(11-13 #2211 G2)');
    assert.match(src, /setInterval\(\(\) => fetchData\(true\), BACKSTOP_INTERVAL\)/);
    assert.ok(SAFETY_NET_MS >= 60_000, `백스톱이 ${SAFETY_NET_MS}ms — 60초 미만이면 안전망이 아니라 폴링이다`);
  });

  test('usePolledResource 의 기본 백스톱은 60초 이상이다 · live 하나(옛 polled 모드 = live 없이 5초 폴링 · 11-13 걷음 · 리포트 #2211 하 4.9)', () => {
    const src = read('../src/hooks/usePolledResource.ts');
    assert.match(src, /opts\.intervalMs \?\? SAFETY_NET_MS;/, '기본 주기 = pollPolicy.ts 의 안전망(11-13 #2211 G2)');
    assert.ok(SAFETY_NET_MS >= 60_000, `기본 주기가 ${SAFETY_NET_MS}ms`);
    assert.match(src, /\n {4}live: \{ workspace: string \| null; tables: readonly WatchedTable\[\] \};/, 'live 가 필수 칸이 아니다(polled 모드가 되살아났다)');
    assert.doesNotMatch(src, /\b5000\b|\b5_000\b/, '5초 기본이 남았다');
  });

  test('App.tsx · 메인 화면은 이름 있는 이벤트(new_message 등)를 더는 듣지 않는다 — 그쪽엔 읽음 전이 훅이 없다', () => {
    for (const rel of ['../src/App.tsx', FILES['main/mainData.ts'], '../src/components/main/MainPage.tsx']) {
      const src = read(rel);
      assert.ok(!src.includes("'new_message'"), `${rel} 가 new_message 를 듣는다 — changed 하나로 통일했다`);
      assert.ok(!src.includes('new EventSource('), `${rel} 가 EventSource 를 직접 연다 — 연결은 live/changes.ts 가 소유한다`);
    }
  });
});

// ─── ⭐ reload() 는 EventSource 를 다시 열지 않는다 — 행동으로 본다 (2026-10-23 · 검토 지적) ─────────────
// hub-ui 시험은 SSR 이라 effect 를 안 돌린다. 그래서 effect 몸통(`startLiveResource`)을 가짜 EventSource 로 직접 밟는다.
class FakeEventSource {
  static made: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(ev: { data: string }) => void>>();
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.made.push(this);
  }
  addEventListener(type: string, fn: (ev: { data: string }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.closed = true;
  }
  emit(type: string, data: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: JSON.stringify(data) });
  }
}

describe('⭐ startLiveResource — 다시 읽기는 구독을 건드리지 않는다', () => {
  const g = globalThis as unknown as { EventSource?: unknown };
  const saved = g.EventSource;
  g.EventSource = FakeEventSource;
  const stops: Array<() => void> = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    FakeEventSource.made = [];
  });

  const start = (fetched: string[], tables: readonly string[] = ['reports']) => {
    const h = startLiveResource<number>({
      url: '/api/x',
      intervalMs: 60_000,
      live: { workspace: 'w-live', tables },
      onData: () => {},
      onError: () => {},
      fetch: async (u) => {
        fetched.push(u);
        return 1;
      },
    });
    stops.push(() => h.stop());
    return h;
  };

  test('⭐ reload() 를 여러 번 불러도 EventSource 는 하나 그대로 · 닫히지 않는다', () => {
    const fetched: string[] = [];
    const h = start(fetched);
    assert.equal(FakeEventSource.made.length, 1, '셋업: 시작이 구독을 하나 열어야 한다');
    h.reload();
    h.reload();
    h.reload();
    assert.equal(FakeEventSource.made.length, 1, 'reload 가 EventSource 를 다시 열었다 — 그 틈의 변경을 놓친다');
    assert.equal(FakeEventSource.made[0].closed, false, 'reload 가 구독을 닫았다');
    assert.equal(fetched.length, 4, '시작 1 + reload 3 = 4 번 가져와야 한다');
  });

  test('구독한 표의 changed 에만 다시 가져온다 · stop() 이 닫는다', () => {
    const fetched: string[] = [];
    const h = start(fetched, ['hub_files', 'hub_file_versions']);
    const es = FakeEventSource.made[0];
    es.emit('changed', { tables: ['reports'] });
    assert.equal(fetched.length, 1, '남의 표 변경에 다시 가져왔다');
    es.emit('changed', { tables: ['hub_file_versions'] });
    assert.equal(fetched.length, 2);
    h.stop();
    assert.equal(es.closed, true, '마지막 구독자가 떠났는데 EventSource 가 열려 있다');
    stops.length = 0;
  });

  test('대조 — 옛 방식(키가 바뀌어 effect 가 다시 돈다 = stop 뒤 새로 시작)은 EventSource 를 닫고 다시 연다', () => {
    // 이게 고친 결함의 모양이다. 서버 모니터가 0 → 1 이 되고 감시가 다시 서는 틈이 매 동작마다 생겼다.
    const fetched: string[] = [];
    start(fetched).stop();
    stops.length = 0;
    start(fetched);
    assert.equal(FakeEventSource.made.length, 2);
    assert.equal(FakeEventSource.made[0].closed, true);
  });

  test('정리 — 전역 EventSource 를 되돌린다', () => {
    g.EventSource = saved;
    assert.equal(g.EventSource, saved);
  });
});

// ── 주소 — 워크스페이스 id 는 늘 인코딩한다(11-14 리포트 #2211 대시보드-3 · 돌연변이 audit3-i-urls) ──
// 옛 화면 열한 곳(Reports 목록 · ★ · Guides 목록 · 프로젝트 · repo 상태 · 동기화 · 가이드 본문 · repo 관리 넷)이 `/api/workspaces/${workspaceId}/…` 에
// 날것을 넣었다 — id 에 / ? # % 공백이 있으면 다른 길 · 다른 질의가 된다(라이브 특수 글자 0 · 잠복). 메인 화면 · 판 목록 · 상태 · 실시간 구독은 이미 인코딩했다.
// 지키는 것: hub-ui/src 의 모든 `/api/workspaces/${…}` · `?workspace=${…}` 자리가 encodeURIComponent(…) 이거나, 같은 파일에서 그것을 담은 이름(const w = …)이다.
describe('주소 — 워크스페이스 id 를 넣는 자리는 모두 인코딩한다', () => {
  const SRC = fileURLToPath(new URL('../src/', import.meta.url));
  const files = (readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .map((f) => ({ f: f.replace(/\\/g, '/'), s: readFileSync(SRC + f, 'utf8') }));
  /** 주소 자리 — `/api/workspaces/${X}` · `?workspace=${X}` · `&workspace=${X}` 의 X */
  const slots = (s: string): string[] => [...s.matchAll(/(?:\/api\/workspaces\/|[?&]workspace=)\$\{([^}]*)\}/g)].map((m) => m[1]);
  /** 같은 파일에서 인코딩한 값을 담은 이름 — `const w = encodeURIComponent(…)` */
  const encodedNames = (s: string) => new Set([...s.matchAll(/const (\w+) = encodeURIComponent\(/g)].map((m) => m[1]));

  test('빈손 금지 — 주소 자리를 실제로 찾았다(정규식이 헛돌면 아래가 늘 초록)', () => {
    assert.ok(files.length > 50, `src 파일 ${files.length}개`);
    const n = files.reduce((a, x) => a + slots(x.s).length, 0);
    assert.ok(n >= 15, `찾은 자리 ${n}`);
    assert.deepEqual(slots('`/api/workspaces/${workspaceId}/reports` · `?workspace=${w}`'), ['workspaceId', 'w'], '자리 읽기');
  });
  test('⭐ 워크스페이스 id 를 넣는 주소 자리는 모두 인코딩한다', () => {
    const bad: string[] = [];
    for (const { f, s } of files) {
      const ok = encodedNames(s);
      for (const x of slots(s)) if (!x.startsWith('encodeURIComponent(') && !ok.has(x)) bad.push(`${f}: \${${x}}`);
    }
    assert.deepEqual(bad, [], '날것으로 넣은 자리 — encodeURIComponent 로 감싼다');
  });
  test('옛 날것 열한 곳 — Reports 목록 · ★ · Guides · 가이드 본문 · repo 관리가 인코딩한다', () => {
    const want: Record<string, number> = {
      'components/reports/ReportCardList.tsx': 2,
      'components/guides/GuidesPage.tsx': 4,
      'components/guides/GuideView.tsx': 1,
      'components/guides/RepoManager.tsx': 4,
    };
    for (const [f, n] of Object.entries(want)) {
      const s = files.find((x) => x.f === f)?.s ?? '';
      assert.equal((s.match(/\/api\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\//g) ?? []).length, n, f);
    }
  });
});
