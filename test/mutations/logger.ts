// 허브 로거(10-28) — 시험이 수준 → 흐름 · code= · 창마다 세기 · 던지지 않음 · 주기 작업 감싸기 · 툴 오류 · 예외 · REST 5xx · 4xx ·
// 죽는 예외 처리기 · (10-29) 정보 줄 게이트 · 옮긴 줄의 바이트를 정말 가르는가. 돌리기 = npm run mutate -- logger
import type { MutationBundle } from './types';

const LOG = 'src/util/log.ts';

export default {
  about: '허브 로거 — 수준 · code= · 셈 · 던지지 않음 · 주기 작업 · 툴 오류/예외 · REST 5xx/4xx · 죽는 예외',
  tests: ['test/log.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: '경고가 error 로그(stderr)로 간다',
      edits: [{ file: LOG, from: '    const sink = rank >= RANK.error ? sinks.err : sinks.out;', to: '    const sink = rank >= RANK.warn ? sinks.err : sinks.out;' }],
      expect: [/수준 → 흐름/],
    },
    {
      id: 'G2',
      name: '경고 이상에 code= 가 없다',
      edits: [{ file: LOG, from: '    if (rank >= RANK.warn) line += ` · code=${d.key}`;\n', to: '' }],
      expect: [/수준 → 흐름/],
    },
    {
      id: 'G3',
      name: 'perWindow 를 무시하고 다 찍는다',
      edits: [{ file: LOG, from: '    if (d.perWindow !== undefined && inGroup > d.perWindow) {', to: '    if (false) {' }],
      expect: [/창마다 그룹당 perWindow/],
    },
    {
      id: 'G4',
      name: '로거가 던진다(문구 함수 실패가 부르는 쪽까지)',
      edits: [{ file: LOG, from: "  } catch (e) {\n    try {\n      console.error(`[Log] 로그를 못 찍었다:", to: "  } catch (e) {\n    throw e;\n    try {\n      console.error(`[Log] 로그를 못 찍었다:" }],
      expect: [/던지지 않는다/],
    },
    {
      id: 'G5',
      name: '주기 작업이 실패를 안 잡는다',
      edits: [{ file: LOG, from: '    } catch (e) {\n      log(failed, { job: name, message: errorMessage(e) }, { err: e, group: name });', to: '    } catch (e) {\n      throw e;' }],
      expect: [/던져도 프로세스를 안 내리고/],
    },
    {
      id: 'G6',
      name: '툴 오류 봉투를 안 남긴다',
      edits: [{ file: 'src/tools/response-budget.ts', from: '    if (code) log(EV.mcp.toolError, { tool, code, agent: agentOf(a) }, { group: `${tool} ${code}` });\n', to: '' }],
      expect: [/툴 오류 봉투 = 경고 한 줄/],
    },
    {
      id: 'G7',
      name: '툴 안의 예외를 삼킨다(다시 던지지 않음)',
      edits: [{ file: 'src/tools/response-budget.ts', from: '      throw e;\n', to: '      return undefined;\n' }],
      expect: [/툴 안의 예외 = error 줄/],
    },
    {
      id: 'G8',
      name: 'REST 오류 처리기가 5xx 를 안 남긴다',
      edits: [
        {
          file: 'src/api/index.ts',
          from: '      log(EV.rest.serverError, { method: req.method, route, status, ip: req.ip, message: errorMessage(err) }, { err, group: `${req.method} ${route}` });\n',
          to: '',
        },
      ],
      expect: [/던진 5xx = error 줄/],
    },
    {
      id: 'G9',
      name: '4xx 를 안 센다',
      edits: [
        {
          file: 'src/api/index.ts',
          from: '    if (st < 500) log(EV.rest.clientError, { method: req.method, route, status: st }, { group: `${req.method} ${route} ${st}` });\n    else if',
          to: '    if (st < 500) void 0;\n    else if',
        },
      ],
      expect: [/4xx 는 줄 없이 센다/],
    },
    {
      id: 'G10',
      name: '죽는 예외 처리기가 없다',
      edits: [{ file: 'src/index.ts', from: "process.on('uncaughtException', (e) => {", to: "process.on('beforeExit', (e) => {" }],
      expect: [/죽는 예외 처리기/],
    },
    // 10-29 로거 2차 — 정보 줄도 게이트 · 옮긴 줄의 바이트
    {
      id: 'G11',
      name: 'src 에 console.log 를 다시 쓴다',
      edits: [
        {
          file: 'src/agents/liveness.ts',
          from: '  log(EV.liveness.sweeperStarted, { intervalS: SWEEP_INTERVAL_MS / 1000 });',
          to: '  console.log(`[Liveness] Sweeper started (threshold=1h, interval=${SWEEP_INTERVAL_MS / 1000}s)`);\n  log(EV.liveness.sweeperStarted, { intervalS: SWEEP_INTERVAL_MS / 1000 });',
        },
      ],
      expect: [/로거\(src\/util\/log\.ts\)에서만/],
    },
    {
      id: 'G12',
      name: '옮긴 정보 줄의 문구가 바뀐다',
      edits: [{ file: 'src/util/log-events.ts', from: '(f) => `Session ended: ${f.sid}', to: '(f) => `Session closed: ${f.sid}' }],
      expect: [/옮긴 정보 줄/],
    },
    // 10-29 소유자 "여섯 다 올리기"
    {
      id: 'G13',
      name: '올린 줄이 정보로 돌아간다',
      edits: [{ file: 'src/util/log-events.ts', from: "      'reads.too_large',\n      'warn',", to: "      'reads.too_large',\n      'info'," }],
      expect: [/올린 여섯/],
    },
    {
      id: 'G14',
      name: 'half_open 수거도 정보 사건으로 찍는다',
      edits: [{ file: 'src/index.ts', from: "log(reason === 'half_open' ? EV.mcp.closingHalfOpen : EV.mcp.closingStale, {", to: 'log(EV.mcp.closingStale, {' }],
      expect: [/문제인 경우만 경고 사건으로/],
    },
    {
      id: 'G15',
      name: '동기화 실패를 정보 사건으로 찍는다',
      edits: [{ file: 'src/tools/feature-guide-repos.ts', from: 'log(sync.ok ? EV.guides.repoSynced : EV.guides.repoSyncFailed, {', to: 'log(EV.guides.repoSynced, {' }],
      expect: [/문제인 경우만 경고 사건으로/],
    },
  ],
} satisfies MutationBundle;
