// 관리 탭 2단계 서버 — 이용 통계 · 오류 · 경고(11-21 · 기획 #2411 04 · 06 · 08 · D3 · drizzle/0047 · src/admin/stats.ts · stats-view.ts):
//   셈 자리(Calls(5m) · Reqs(5m) · Clients(5m) · Issues(5m) 와 같은 자리) · 에이전트(호출자 → 세션 신원) · 키 상한(하루) · 쓰기(더하기 · 실패해도
//   안 던짐 · 다시 모음 · 보관 지난 날 버림 · 오류 줄 상한) · 요약 창 · 끝날 때 · 정리(90 · 30일) · REST(날 채움 · 주소 끝자리 · 판정 · 변경 토큰 + 날짜) ·
//   접근 표 · 감시 트리거.
// 돌리기 = npm run mutate -- admin-stats
import type { MutationBundle } from './types';

const ST = 'src/admin/stats.ts';
const SV = 'src/admin/stats-view.ts';
const IDX = 'src/index.ts';
const API = 'src/api/index.ts';
const RT = 'src/api/routes/admin.ts';
const P = 'src/auth/principal.ts';
const ACC = 'src/auth/access.ts';
const SQL = 'drizzle/0047_admin_stats.sql';

export default {
  about: '관리 탭 2단계 서버 — 셈 자리 · 에이전트 · 상한 · 쓰기 · 실패 · 정리 · REST · 토큰 · 접근 · 트리거',
  tests: ['test/admin-stats.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: 'MCP 툴 호출을 이용 통계에 안 센다(Calls(5m) 자리에서 빠짐)',
      edits: [{ file: IDX, from: '        if (peek.tool) noteToolCall(peek.tool, usageAgentOf(sessionId, msg), meta.clientIp);\n', to: '' }],
      expect: [/Calls\(5m\) 의 callCounts 바로 다음 줄/],
    },
    {
      id: 'S2',
      name: '요약 창에서 쓰지 않는다(모으기만)',
      edits: [{ file: IDX, from: '  noteIssueWindow(issueCounts);\n  flushStats();\n', to: '  noteIssueWindow(issueCounts);\n' }],
      expect: [/요약 타이머/],
    },
    {
      id: 'S3',
      name: 'Issues(5m) 줄이 따로 꺼낸다(표 쪽이 빈 창을 받는다)',
      edits: [{ file: IDX, from: '  const issues = formatIssueSummary(issueCounts);', to: '  const issues = takeIssueSummary();' }],
      expect: [/요약 타이머/],
    },
    {
      id: 'S4',
      name: '끝날 때 남은 것을 안 쓴다',
      edits: [{ file: IDX, from: '  noteIssueWindow(takeIssueCounts());\n  flushStats();\n', to: '' }],
      expect: [/끝날 때/],
    },
    {
      id: 'S5',
      name: '에이전트 = 세션 첫 신원만(호출자 칸을 안 본다)',
      edits: [{ file: P, from: '  return acceptedCallerOf(sessionId, body) ?? sessionAgent(sessionId);', to: '  return sessionAgent(sessionId);' }],
      expect: [/에이전트 = 호출자 칸/],
    },
    {
      id: 'S6',
      name: '에이전트 = 호출자 칸 그대로(남의 ID 도 센다)',
      edits: [{ file: P, from: '  return acceptedCallerOf(sessionId, body) ?? sessionAgent(sessionId);', to: '  return callerOf(body) ?? sessionAgent(sessionId);' }],
      expect: [/에이전트 = 호출자 칸/],
    },
    {
      id: 'S7',
      name: 'MCP 호출의 주소를 rest 갈래로 센다',
      edits: [{ file: ST, from: "  bump(day, 'ip', ip || '?', 'mcp');", to: "  bump(day, 'ip', ip || '?', 'rest');" }],
      expect: [/툴 호출 = 툴 × 에이전트/, /REST = 경로 키/],
    },
    {
      id: 'S8',
      name: 'REST 경로를 안 센다',
      edits: [{ file: API, from: '    noteRestRequest(requestKey(req.method, req.routeOptions.url)); // 관리 탭 이용 통계 — 같은 키(메모리 · src/admin/stats.ts)\n', to: '' }],
      expect: [/Reqs\(5m\) 의 countRequest 옆/, /진짜 REST 요청/],
    },
    {
      id: 'S9',
      name: 'REST 주소를 믿지 않은 소켓 주소로 센다(Clients(5m) 와 다른 주소)',
      edits: [{ file: API, from: '    noteRestClient(ip); //', to: "    noteRestClient(req.socket.remoteAddress ?? '?'); //" }],
      expect: [/Reqs\(5m\) 의 countRequest 옆/],
    },
    {
      id: 'S10',
      name: '키 상한이 없다',
      edits: [{ file: ST, from: '  if (!s.has(`${name}\\t${sub}`) && s.size >= USAGE_MAX_KEYS_PER_DAY) {', to: '  if (false) {' }],
      expect: [/키 상한/, /상한은 하루 단위/],
    },
    {
      id: 'S11',
      name: '상한이 창마다 풀린다(쓰기 때 날 기억을 비움)',
      edits: [{ file: ST, from: '  forgetOldDays(now);\n', to: '  forgetOldDays(now);\n  seen.clear();\n' }],
      expect: [/상한은 하루 단위/],
    },
    {
      id: 'S12',
      name: '쓰기 = 덮어쓰기(같은 키의 n 을 더하지 않는다)',
      edits: [{ file: ST, from: 'ON CONFLICT(day, kind, name, sub) DO UPDATE SET n = n + excluded.n', to: 'ON CONFLICT(day, kind, name, sub) DO UPDATE SET n = excluded.n' }],
      expect: [/쓰기 = 더하기/],
    },
    {
      id: 'S13',
      name: '쓰기 실패 뒤 이용 수를 다시 모으지 않는다(잃는다)',
      edits: [{ file: ST, from: '      if (cur) cur.n += r.n;\n      else pending.set(k, { ...r });\n', to: '' }],
      expect: [/쓰기 실패 — 던지지 않는다/, /보관\(90일\)이 지난 날은 버린다/],
    },
    {
      id: 'S14',
      name: '쓰기 실패 뒤 오류 · 경고 줄을 다시 모으지 않는다',
      edits: [{ file: ST, from: '    for (const r of iss) addIssue(r);\n', to: '' }],
      expect: [/쓰기 실패 — 던지지 않는다/],
    },
    {
      id: 'S15',
      name: '쓰기 실패가 던진다(요약 타이머 · shutdown 이 깨진다)',
      edits: [{ file: ST, from: "{ group: 'stats-flush' });\n", to: "{ group: 'stats-flush' });\n    throw e;\n" }],
      expect: [/쓰기 실패 — 던지지 않는다/],
    },
    {
      id: 'S16',
      name: '다시 모을 때 보관이 지난 날도 남긴다',
      edits: [{ file: ST, from: '      if (r.day < keepFrom) continue;\n', to: '' }],
      expect: [/보관\(90일\)이 지난 날은 버린다/],
    },
    {
      id: 'S17',
      name: '못 쓴 오류 · 경고 줄에 상한이 없다',
      edits: [{ file: ST, from: '  while (pendingIssues.size > ISSUE_PENDING_MAX)', to: '  while (false)' }],
      expect: [/못 쓴 오류 · 경고 줄 상한/],
    },
    {
      id: 'S18',
      name: '이용 정리가 경계의 날(오늘 − 90일)까지 지운다',
      edits: [{ file: ST, from: "pruneUsage: 'DELETE FROM usage_daily WHERE day < @dayCut',", to: "pruneUsage: 'DELETE FROM usage_daily WHERE day <= @dayCut'," }],
      expect: [/이용 = 오늘 − 90일/],
    },
    {
      id: 'S19',
      name: '오류 · 경고 보관이 31일',
      edits: [{ file: ST, from: 'export const ISSUE_RETENTION_DAYS = 30;', to: 'export const ISSUE_RETENTION_DAYS = 31;' }],
      expect: [/이용 = 오늘 − 90일/, /보관 = D3/],
    },
    {
      id: 'S20',
      name: '날 목록이 오늘을 뺀다',
      edits: [{ file: SV, from: '  for (let i = n - 1; i >= 0; i--)', to: '  for (let i = n; i > 0; i--)' }],
      expect: [/dayList/, /이용 — 날 채움/],
    },
    {
      id: 'S21',
      name: '주소를 통째로 싣는다',
      edits: [{ file: SV, from: '  if (v4) return `*.${v4[1]}`;', to: '  if (v4) return ip;' }],
      expect: [/ipTail/, /이용 — 날 채움/],
    },
    {
      id: 'S22',
      name: '주소 줄의 MCP · REST 갈래를 바꿔 센다',
      edits: [{ file: SV, from: "    if (r.sub === 'mcp') c.mcp += r.n;", to: "    if (r.sub === 'rest') c.mcp += r.n;" }],
      expect: [/이용 — 날 채움/],
    },
    {
      id: 'S23',
      name: '치명(critical)만 있는 날을 문제로 안 본다',
      edits: [{ file: SV, from: '  if (t.error + t.critical > 0) return ', to: '  if (t.error > 0) return ' }],
      expect: [/오류 · 경고 — 날마다 수준별/],
    },
    {
      id: 'S24',
      name: '변경 토큰에 날짜가 없다(날이 바뀌어도 304)',
      edits: [{ file: RT, from: '`admin/usage:${days}:${localDate(now)}`', to: '`admin/usage:${days}`' }],
      expect: [/싼 변경 토큰/],
    },
    {
      id: 'S25',
      name: '이용 토큰이 남의 표를 듣는다(쓴 뒤에도 304)',
      edits: [{ file: RT, from: "`admin/usage:${days}:${localDate(now)}`, ['usage_daily']", to: "`admin/usage:${days}:${localDate(now)}`, ['log_issues_5m']" }],
      expect: [/싼 변경 토큰/],
    },
    {
      id: 'S26',
      name: '접근 표 — 이용 통계에 세션 검사가 없다',
      edits: [{ file: ACC, from: "  'GET /admin/usage': { grade: 'admin', today: ['session'],", to: "  'GET /admin/usage': { grade: 'admin', today: []," }],
      expect: [/접근 표 = 관리 · 로그인 세션/],
    },
    {
      id: 'S27',
      name: '0047 — 이용 표의 UPDATE 세대 트리거가 빠진다(5분마다의 더하기가 이벤트를 안 낸다)',
      edits: [
        {
          file: SQL,
          from: "CREATE TRIGGER IF NOT EXISTS `write_gen_usage_daily_au` AFTER UPDATE ON `usage_daily` BEGIN\n\tINSERT INTO `write_gen` (`name`, `gen`) VALUES ('usage_daily', 1)\n\t\tON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;\nEND;\n",
          to: '',
        },
      ],
      tests: ['test/admin-stats.test.ts', 'test/change-token.test.ts'],
      expect: [/WATCHED_TABLES · 0047 트리거와 짝/],
    },
  ],
} satisfies MutationBundle;
