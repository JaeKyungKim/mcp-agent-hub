// 사람 로그인 2a-3 ④ — 막힌 연결 알림(src/auth/blocked-notice.ts · notices.ts · mcp-gate.ts · shell-auth.ts · index.ts · 리포트 #2484 05b ② · Q3 · Q9 · 메인 ① ②).
// 지키는 것: 머리 없는 401 에만 · (주소 · 클라이언트) 하루 첫 번(DB 쓰기 한 번) · 주소마다 상한 · high(띠 · 배지의 셈) · 에이전트에겐 안 싣는다(11-24 · BN14) ·
//   글 = 주소 끝자리 · 300자 · 싣는 글은 주소마다 묶음 · 풀림(열린 줄이 있을 때만) · 셸 경로도 · 배선.
// 시험 = test/auth-blocked-notice.test.ts. 돌리기 = npm run mutate -- auth-2a3-notice
import type { MutationBundle } from './types';

const BN = 'src/auth/blocked-notice.ts';
const NT = 'src/auth/notices.ts';
const GATE = 'src/auth/mcp-gate.ts';
const SHELL = 'src/auth/shell-auth.ts';
const IDX = 'src/index.ts';
const T = ['test/auth-blocked-notice.test.ts'];

export default {
  about: '2a-3 막힌 연결 알림 — 언제 · 하루 첫 번 · 상한 · high · 싣는 곳 · 글 · 묶음 · 풀림 · 셸 · 배선(리포트 #2484)',
  tests: T,
  mutations: [
    {
      id: 'BN1',
      name: '메모리 거름이 없다(401 마다 raiseNotice — DB 쓰기가 쏟아진다)',
      edits: [{ file: BN, from: '    if (seen.has(key)) return false;\n', to: '' }],
      expect: [/DB 쓰기 한 번/],
    },
    {
      id: 'BN2',
      name: '거름 키에 클라이언트가 없다(한 주소의 다른 스크립트가 묻힌다)',
      edits: [{ file: BN, from: '    const key = `${ip}\\t${client}`;', to: '    const key = ip;' }],
      expect: [/다른 클라이언트 = 따로/],
    },
    {
      id: 'BN3',
      name: '주소마다 상한이 없다',
      edits: [{ file: BN, from: '    if (n >= BLOCKED_PER_IP_DAY || total >= BLOCKED_PER_DAY) {', to: '    if (total >= BLOCKED_PER_DAY) {' }],
      expect: [/하루 상한/],
    },
    {
      id: 'BN4',
      // 11-24 부터 막힌 연결은 에이전트에게 안 싣는다(DELIVER_RULE none) — high 는 머리 띠 · 탭 배지의 셈(/auth/attention)이라 남는다
      name: 'severity info(머리 띠 · 배지에서 빠진다)',
      edits: [{ file: NT, from: "  blocked_conn: 'high',", to: "  blocked_conn: 'info'," }],
      expect: [/high/],
    },
    {
      id: 'BN5',
      name: 'X-Hub-Auth · 틀린 토큰 401 에도 알린다',
      edits: [{ file: GATE, from: '  if (v.headless) noteBlockedConnection(', to: '  if (v.status === 401) noteBlockedConnection(' }],
      expect: [/X-Hub-Auth: oauth 401 · 틀린 토큰 401 은 알림이 아니다/, /배선/],
    },
    {
      id: 'BN6',
      name: '글에 전체 주소',
      edits: [{ file: NT, from: '    tr`${ipTail(ip)} 에서 ${whoText(who)} 가 로그인 없이', to: '    tr`${ip} 에서 ${whoText(who)} 가 로그인 없이' }],
      expect: [/주소 끝자리만/],
    },
    {
      id: 'BN7',
      name: '싣는 글을 묶지 않는다(같은 주소 여러 줄)',
      edits: [{ file: NT, from: '      if (!ip || whos.length < 2) lines.push(`- ${r.text}`);', to: '      if (true) lines.push(`- ${r.text}`);' }],
      expect: [/싣는 글 묶음/],
    },
    {
      id: 'BN8',
      name: '풀 때 열린 줄을 안 본다(로그인 세션마다 UPDATE)',
      edits: [{ file: BN, from: '    return open ? resolveNotices([\'blocked_conn\'], t, now) : 0;', to: "    void open;\n    resolveNotices(['blocked_conn'], t, now);\n    return 1;" }],
      expect: [/열린 줄이 있을 때만 쓴다/],
    },
    {
      id: 'BN9',
      name: '셸 쓰기 거절은 알리지 않는다',
      edits: [{ file: SHELL, from: "  if (a.kind === 'none' && r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection(", to: '  if (false) noteBlockedConnection(' }],
      expect: [/셸 쓰기 — 토큰 없음 = 알림/],
    },
    {
      id: 'BN10',
      name: '셸이 로그인한 갈래로 와도 풀지 않는다',
      edits: [{ file: SHELL, from: "    if (mode === 'session' && (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops')) resolveBlockedConnection(", to: '    if (false) resolveBlockedConnection(' }],
      expect: [/셸 쓰기 — 토큰 없음 = 알림/],
    },
    {
      id: 'BN11',
      name: 'initialize 가 로그인한 갈래여도 풀지 않는다(배선 빠짐)',
      edits: [{ file: IDX, from: "        if (auth.kind !== 'none') resolveBlockedConnection(ip, blockedClientOf(req.body, req.headers['user-agent']));\n", to: '' }],
      expect: [/배선/],
    },
    {
      id: 'BN12',
      name: '셸 경로 글을 요청 언어로(허브 언어 범위 밖에서 만든다)',
      // 11-23 3단계 ②: 경로 칸이 via(셸 쓰기 · 읽기)로 바뀌어 그 자리로(뜻 그대로)
      edits: [{ file: NT, from: "(via.kind === 'shell' ? tr`셸 쓰기 ${via.route}` :", to: "(via.kind === 'shell' ? `셸 쓰기 ${via.route}` :" }],
      expect: [/허브 언어/],
    },
    {
      id: 'BN13',
      name: '알림의 할 일이 옛 "설정 스크립트 --oauth 뒤 /mcp" 로(11-18 08)',
      edits: [{ file: NT, from: '같은 주소 · 클라이언트는 하루 한 번만 알림). 할 일은 사람이 그 기기에서 — Claude Code = /mcp → 인증(Code 탭은 [연결]) → 브라우저 허용', to: '같은 주소 · 클라이언트는 하루 한 번만 알림). 할 일은 사람이 그 기기에서 — Claude Code = 설정 스크립트 --oauth 뒤 /mcp 로그인' }],
      expect: [/글 = 300자 안/],
    },
    {
      id: 'BN14',
      name: '막힌 연결을 로그인한 세션에 싣는다(11-24 전 동작 — DELIVER_RULE all)',
      edits: [{ file: NT, from: "  blocked_conn: 'none',", to: "  blocked_conn: 'all'," }],
      expect: [/싣는 곳 = 없음/, /나중에 로그인 세션이 붙어도 안 실린다/],
    },
  ],
} satisfies MutationBundle;
