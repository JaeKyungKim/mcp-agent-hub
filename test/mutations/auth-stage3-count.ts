// 사람 로그인 3단계 ① 읽기 셋 세기(src/auth/read-auth.ts · drizzle/0045 · 계획 리포트 #2584 Q1) — 갈래 판정(hub_pc · session · invalid ≠ none) ·
//   세션 판정이 마지막 사용을 안 고침 · 메모리에 모아 flush 때 한 번(두 번 세지 않음 · 실패하면 다시 모음) · 세 경로가 셈(② 문이 막은 것도) ·
//   접근 표 today read_token ↔ 핸들러 · 대시보드 readDaily · wait-inbox.sh 로그인 머리 · 401 = 5 LOGIN_REQUIRED(세지 않고 바로).
// 11-23 ②: 세 경로가 gateRead(세기 + 문)를 부르게 되어 P1 · P2 · T1 을 그 자리로(뜻 그대로) · P3 걷음(아래 주석) · 막는 판정 = auth-stage3-gate 묶음.
// 돌리기 = npm run mutate -- auth-stage3-count
import type { MutationBundle } from './types';

const READ = 'src/auth/read-auth.ts';
const AGENTS = 'src/api/routes/agents.ts';
const MACH = 'src/api/routes/machines.ts';
const ACCESS = 'src/auth/access.ts';
const DASH = 'src/auth/oauth/dashboard.ts';
const STORE = 'src/auth/oauth/store.ts';
const WAIT = 'src/agent-scripts/wait-inbox.sh';
const C = ['test/auth-read-count.test.ts'];
const G = ['test/access-gate.test.ts'];
const S = ['test/agent-scripts.test.ts'];

export default {
  about: '3단계 ① 읽기 셋 세기 — 갈래 판정(hub_pc · session · invalid ≠ none) · 세션 안 늘림 · 모아 쓰기(두 번 안 셈 · 실패 다시) · 세 경로(막힌 것도) · 표 read_token ↔ 핸들러 · readDaily · wait-inbox 머리 · 401 = 5',
  tests: [...C, ...G, ...S],
  mutations: [
    {
      id: 'K1',
      name: '프록시 표시가 있어도 루프백이면 hub_pc 로',
      edits: [{ file: READ, from: "  if (hubPcDirect(req)) return 'hub_pc';", to: "  if (req.socket.remoteAddress === '127.0.0.1') return 'hub_pc';" }],
      tests: C,
      expect: [/허브 PC 직접만 hub_pc/],
    },
    {
      id: 'K2',
      name: '세션 판정이 마지막 사용을 고친다',
      edits: [{ file: READ, from: 'liveSession(token, now, { touch: false })', to: 'liveSession(token, now, { touch: true })' }],
      tests: C,
      expect: [/마지막 사용을 고치지 않는다/],
    },
    {
      id: 'K3',
      name: '틀린 토큰을 none 으로 섞는다',
      edits: [{ file: READ, from: "  if (a.kind !== 'none') return a.kind;", to: "  if (a.kind !== 'none') return a.kind === 'invalid' ? 'none' : a.kind;" }],
      tests: C,
      expect: [/invalid 는 none 과 섞지 않는다/],
    },
    {
      id: 'K4',
      name: '세션 쿠키를 안 본다(대시보드 읽기가 none 으로)',
      edits: [{ file: READ, from: "  if (token && liveSession(token, now, { touch: false })) return 'session';\n", to: '' }],
      tests: C,
      expect: [/여덟 갈래/],
    },
    {
      id: 'W1',
      name: '요청마다 DB 에 바로 쓴다(모으지 않는다)',
      edits: [
        {
          file: READ,
          from: '  else pending.set(k, { day, route, kind, ip, requests: 1 });\n  return { kind, failed };',
          to: '  else pending.set(k, { day, route, kind, ip, requests: 1 });\n  flushReadAuth();\n  return { kind, failed };',
        },
      ],
      tests: C,
      expect: [/메모리에 모으고 flush 때 한 번/],
    },
    {
      id: 'W2',
      name: 'readDaily 가 모으는 중인 수를 안 본다',
      edits: [{ file: READ, from: '  for (const r of pending.values()) add(r);\n', to: '' }],
      tests: C,
      expect: [/메모리에 모으고 flush 때 한 번/],
    },
    {
      id: 'W3',
      name: 'flush 가 모은 것을 안 비운다(두 번 센다)',
      edits: [{ file: READ, from: '  const rows = [...pending.values()];\n  pending.clear();\n', to: '  const rows = [...pending.values()].map((r) => ({ ...r }));\n' }],
      tests: C,
      expect: [/두 번 세지 않는다/],
    },
    {
      id: 'W4',
      name: '쓰기 실패면 그 수를 버린다',
      edits: [
        {
          file: READ,
          from: "    for (const r of rows) {\n      const k = `${r.day}\\t${r.route}\\t${r.kind}\\t${r.ip}`;\n      const cur = pending.get(k);\n      if (cur) cur.requests += r.requests;\n      else pending.set(k, { ...r });\n    }\n",
          to: '',
        },
      ],
      tests: C,
      expect: [/쓰기가 실패하면 그 수를 다시 모아/],
    },
    {
      id: 'W5',
      name: '같은 줄에 더하지 않고 1 로 덮는다',
      edits: [{ file: STORE, from: 'set: { requests: sql`${readAuthDaily.requests} + ${r.requests}` },', to: 'set: { requests: r.requests },' }],
      tests: C,
      expect: [/메모리에 모으고 flush 때 한 번/],
    },
    {
      id: 'P1',
      name: 'inbox 가 세지 않는다(문을 안 부른다)',
      edits: [{ file: AGENTS, from: "    const refused = gateRead(req, reply, 'inbox', mode);", to: '    const refused = null;' }],
      tests: [...C, ...G],
      expect: [/갈래마다 센다/, /부풀리지도 줄이지도/],
    },
    {
      id: 'P2',
      name: '머신 상세가 목록 이름으로 센다',
      edits: [{ file: MACH, from: "    const refused = gateRead(req, reply, 'machine', mode);", to: "    const refused = gateRead(req, reply, 'machines', mode);" }],
      tests: C,
      expect: [/갈래마다 센다/],
    },
    // 옛 P3(토큰 없는 inbox 를 401 로 막으면 빨강 — ① 은 막지 않는다)는 11-23 3단계 ② 가 일부러 바꾼 동작이라 걷었다 → 막는 판정은 auth-stage3-gate 묶음
    {
      id: 'T1',
      name: '표가 문을 거는 경로를 하나 빠뜨린다',
      edits: [{ file: ACCESS, from: "  'GET /machines/:name': { ...m, today: ['read_token'], note: '3단계 ② 로그인한 갈래 + 허브 PC 직접(운영 예외)' },", to: "  'GET /machines/:name': m," }],
      tests: G,
      expect: [/부풀리지도 줄이지도/, /읽기 셋 문/],
    },
    {
      id: 'D1',
      name: '대시보드 overview 에 readDaily 가 없다',
      edits: [{ file: DASH, from: '    readDaily: readDaily(days[days.length - 1])', to: '    readDailyX: readDaily(days[days.length - 1])' }],
      tests: C,
      expect: [/readDaily/],
    },
    {
      id: 'S1',
      name: 'wait-inbox.sh 가 로그인 머리를 안 싣는다',
      edits: [{ file: WAIT, from: '${CA:+--cacert "$CA"} ${AUTH_HDR:+-H "@$AUTH_HDR"} -w', to: '${CA:+--cacert "$CA"} -w' }],
      tests: S,
      expect: [/로그인 머리/],
    },
    {
      id: 'S2',
      name: 'wait-inbox.sh 가 401 을 일반 실패로 센다(옛 꼴 — 20번 뒤 3 "허브 상태 확인")',
      edits: [{ file: WAIT, from: "    401)\n      echo \"LOGIN_REQUIRED $(date '+%H:%M:%S') $body\"\n      exit 5\n      ;;\n", to: '' }],
      tests: S,
      expect: [/401 은 5 LOGIN_REQUIRED/],
    },
  ],
} satisfies MutationBundle;
