// 접속 기기(src/mcp/live-devices.ts · src/api/routes/devices.ts · 11-03 · docs/DESIGN-devices-page.md)
// 지키는 것: 클라이언트 가름 · 기동 뒤 집계(열림에만 센다 · 상한) · 허브 PC · 루프백 맨 뒤 · 세션 목록 상한 · 응답 칸(User-Agent 안 실음) ·
//   노트북 이름(DB) · 로그인 관문(접근 표 session) · index.ts 이음매
// 돌리기 = npm run mutate -- devices · 화면(hub-ui/test/devices-view.test.tsx)은 JSX 라 이 실행기 밖 — 11-03 손으로 7/7(docs/DESIGN-devices-page.md 7 절)
import type { MutationBundle } from './types';

const LIB = 'src/mcp/live-devices.ts';

export default {
  about: '접속 기기 — 묶기 · 집계 · 응답 칸 · 관문 · 이음매',
  tests: ['test/devices.test.ts'],
  mutations: [
    {
      id: 'V1',
      name: 'Code 탭을 CLI 로 본다',
      edits: [{ file: LIB, from: "kind: /claude-desktop/.test(ua) ? 'code_tab' : 'cli'", to: "kind: 'cli'" }],
      expect: [/Code 탭 · CLI/],
    },
    {
      id: 'V2',
      name: 'mcp-remote 이름 꼬리를 안 뗀다',
      edits: [{ file: LIB, from: "name.replace(VIA_MCP_REMOTE, '') || 'mcp-remote'", to: "name || 'mcp-remote'" }],
      expect: [/Code 탭 · CLI/],
    },
    {
      id: 'V3',
      name: '닫힐 때도 세션 수를 센다',
      edits: [{ file: LIB, from: '  const t = tallyOf(ip, c, lastReqAt);\n  t.lastSeenAt', to: '  const t = tallyOf(ip, c, lastReqAt);\n  t.sessions++;\n  t.lastSeenAt' }],
      expect: [/주소 × 클라이언트/],
    },
    {
      id: 'V4',
      name: '집계 상한이 없다',
      edits: [{ file: LIB, from: '    if (tally.size >= MAX_TALLY_KEYS) {', to: '    if (false) {' }],
      expect: [/상한을 넘지 않고/],
    },
    {
      id: 'V5',
      name: '허브 자기 주소를 허브 PC 로 안 본다',
      edits: [{ file: LIB, from: '      hubPc: loopback || hubAddrs.has(ip),', to: '      hubPc: loopback,' }],
      expect: [/주소 × 클라이언트/],
    },
    {
      id: 'V6',
      name: '루프백을 맨 뒤로 안 보낸다',
      edits: [{ file: LIB, from: '      Number(a.loopback) - Number(b.loopback) ||\n', to: '' }],
      expect: [/주소 × 클라이언트/],
    },
    {
      id: 'V7',
      name: '세션 목록 상한이 없다',
      edits: [{ file: LIB, from: 'live.slice(0, SESSIONS_PER_CLIENT).map(', to: 'live.map(' }],
      expect: [/상한까지/],
    },
    {
      id: 'V8',
      name: '세션 줄에 User-Agent 를 싣는다',
      edits: [{ file: LIB, from: '        agentId: s.agentId ?? null,\n', to: '        agentId: s.agentId ?? null,\n        ua: s.client?.ua,\n' }],
      expect: [/User-Agent 를 싣지 않는다/],
    },
    {
      id: 'V9',
      name: '노트북 이름을 DB 에서 안 읽는다',
      edits: [{ file: 'src/api/routes/devices.ts', from: '[r.id, r.laptop] as const', to: '[r.id, null] as const' }],
      expect: [/노트북 이름은 DB 에서/],
    },
    {
      id: 'V10',
      name: '로그인 없이 연다(접근 표 public)',
      edits: [{ file: 'src/auth/access.ts', from: "'GET /devices': { ...ms,", to: "'GET /devices': { ...pub," }],
      expect: [/로그인 없이는 401/],
    },
    {
      id: 'V12',
      name: '기동 시각을 부를 때마다 다시 잰다',
      edits: [{ file: LIB, from: '  bootedAt: number = BOOTED_AT,', to: '  bootedAt: number = Date.now() - process.uptime() * 1000,' }],
      expect: [/기동 시각은 부를 때마다 같다/],
    },
    {
      id: 'V11',
      name: '세션이 닫혀도 집계에 시각을 안 남긴다(index.ts)',
      edits: [{ file: 'src/index.ts', from: '  if (meta) noteDeviceSessionEnd(meta.clientIp, meta.client, meta.lastReqAt);\n', to: '' }],
      expect: [/index\.ts 이음매/],
    },
  ],
} satisfies MutationBundle;
