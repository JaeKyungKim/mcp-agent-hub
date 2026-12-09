// 사람 로그인 3단계 ② D — 에이전트 열람 기록(계획 리포트 #2584 06 절 Q4 · drizzle/0046 · src/auth/agent-reads.ts · src/tools/read-log-layer.ts):
//   등록 사슬의 층 · 성공에만 · 같은 대상 10분에 한 번 · 적은 뒤에 기억 · 던지지 않음 · 고르는 칸만 · 검색어 60자 · 누구(세션 첫 신원) ·
//   접근 표 ↔ 대상 표 · 30일 트리거 ↔ 상수 · 정리(DB 시계로 한 번 더 · 정리 자체) · 1회용 받기.
// 돌리기 = npm run mutate -- agent-reads
import type { MutationBundle } from './types';

const AR = 'src/auth/agent-reads.ts';
const LAYER = 'src/tools/read-log-layer.ts';
const REG = 'src/tools/registry.ts';
const RET = 'src/auth/retention.ts';
const FILES = 'src/api/routes/files.ts';
const SQL = 'drizzle/0046_agent_reads.sql';
const ACC = 'src/auth/access.ts';
const P = 'src/auth/principal.ts';
const T = ['test/agent-reads.test.ts'];

export default {
  about: '3단계 ② D 에이전트 열람 기록 — 사슬의 층 · 성공에만 · 10분 · 적은 뒤 기억 · 안 던짐 · 고르는 칸 · 누구 · 표 대조 · 30일 트리거 · 정리 · 받기',
  tests: T,
  mutations: [
    {
      id: 'R1',
      name: '등록 사슬에서 열람 층이 빠진다',
      edits: [{ file: REG, from: 'withHubNotices(withAgentReads(capture))', to: 'withHubNotices(capture)' }],
      expect: [/본문 읽기 툴이 성공하면 한 줄/],
    },
    {
      id: 'R2',
      name: '실패한 호출도 적는다(성공 판정을 안 본다)',
      edits: [{ file: LAYER, from: '    if (readSucceeded(res)) {', to: '    if (res) {' }],
      expect: [/안 적는 것/],
    },
    {
      id: 'R3',
      name: '같은 대상을 10분 안에 또 적는다',
      edits: [{ file: AR, from: '  if (last !== undefined && now - last < AGENT_READ_DEDUPE_MS) return false;', to: '  void last;' }],
      expect: [/10분에 한 번/, /10분 경계/],
    },
    {
      id: 'R4',
      name: '적기 전에 기억한다(쓰기가 실패하면 10분 동안 안 적는다)',
      edits: [{ file: AR, from: '  db.insert(agentReads)', to: '  seen.set(key, now);\n  db.insert(agentReads)' }],
      expect: [/다시 적어 본다/],
    },
    {
      id: 'R5',
      name: '기록 실패가 툴 응답을 깨뜨린다(삼키지 않음)',
      edits: [
        {
          file: AR,
          from: '    log(EV.auth.agentReadFailed, { what: tool, message: errorMessage(e) }, { err: e });',
          to: '    throw e;',
        },
      ],
      expect: [/응답은 그대로/],
    },
    {
      id: 'R6',
      name: '대상에 모든 인자를 싣는다(고르는 칸만이 아니다)',
      edits: [{ file: AR, from: '  for (const k of keys) {', to: '  for (const k of Object.keys(a)) {' }],
      expect: [/대상 글/],
    },
    {
      id: 'R7',
      name: '검색어를 60자로 줄이지 않는다',
      edits: [{ file: AR, from: 'SHORT_ARGS.has(k) ? 60 : 120', to: '120' }],
      expect: [/대상 글/],
    },
    {
      id: 'R8',
      name: '누구 칸에 세션 첫 신원을 안 싣는다',
      edits: [
        {
          file: P,
          from: '  return { agentId: sessionAgent(sessionId) ?? null, login: sessionAuthOf(sessionId) ?? null };',
          to: '  return { agentId: null, login: sessionAuthOf(sessionId) ?? null };',
        },
      ],
      expect: [/본문 읽기 툴이 성공하면 한 줄/],
    },
    {
      id: 'R9',
      name: '접근 표에서 get_report 의 열람 표시가 빠진다(대상 표와 갈라짐)',
      edits: [{ file: ACC, from: '  get_report: { ...tm, read: true },', to: '  get_report: tm,' }],
      expect: [/접근 표의 툴 줄/],
    },
    {
      id: 'R10',
      name: '트리거의 보관 날 수가 상수와 갈라진다(30 → 1)',
      edits: [{ file: SQL, from: "'now', '-30 days')", to: "'now', '-1 days')" }],
      expect: [/보관 기간/, /30일 안 된 줄은 지울 수 없다/],
    },
    {
      id: 'R11',
      name: '정리가 DB 시계로 다시 거르지 않는다(가짜 시계면 트리거에 걸려 정리 전체가 되돌려진다)',
      edits: [{ file: RET, from: "\n             AND at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', @readWindow)`,", to: '`,' }],
      expect: [/가짜 시계/],
    },
    {
      id: 'R12',
      name: '정리가 에이전트 열람을 안 지운다',
      edits: [{ file: RET, from: '      reads: sqlite.prepare(PRUNE_SQL.reads).run({ readCut, readWindow }).changes,\n', to: '      reads: 0,\n' }],
      expect: [/정리 = 읽은 지 30일/],
    },
    {
      id: 'R13',
      name: '1회용 받기를 안 적는다',
      edits: [
        {
          file: FILES,
          from: '    if (t.issued) noteDownloadRead({ fileId: t.file.id, version: t.version.version ?? null, ...t.issued, ip });\n',
          to: '',
        },
      ],
      expect: [/첫 시도에 한 줄/],
    },
  ],
} satisfies MutationBundle;
