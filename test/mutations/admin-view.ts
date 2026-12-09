// 관리 탭 화면 규칙 · 자료 배선(11-18 · 기획 #2411 1단계 · hub-ui/src/components/admin/adminView.ts · adminData.ts) — 시험 hub-ui/test/admin-view.test.ts.
// 지키는 것: 서버 꼴 = 화면 꼴 · 판정 = 서버 값 그대로 · 세션 한 줄씩(늦은 것부터 · 안 실린 수 · 열린 수) · 거르개(워크스페이스 · 허브 줄 · 종류) ·
//   주기(세션 15초 · 운영 · 저장 공간 60초) · 히스토리 구독 · 고아 셈은 단추로만 · stop 뒤 늦은 답 버림 · 글.
// 그려 보기(hub-ui/test/admin-page.test.tsx)는 JSX 라 이 실행기 밖 — 11-18 손으로(칸 차례 바꾸기 · 끊기 단추 넣기 · 판정 덮기 · 영어 글 빼기).
// 돌리기 = npm run mutate -- admin-view
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/admin/adminView.ts';
const DATA = 'hub-ui/src/components/admin/adminData.ts';

export default {
  about: '관리 탭 화면 — 꼴 대조 · 판정 그대로 · 세션 · 거르개 · 주기 · 구독 · 고아 셈 단추 · 글',
  tests: ['hub-ui/test/admin-view.test.ts'],
  mutations: [
    {
      id: 'AV1',
      name: '빨강(bad)을 호박색으로 그린다',
      edits: [{ file: VIEW, from: "{ ok: 'green', warn: 'amber', bad: 'red', unknown: 'gray' }", to: "{ ok: 'green', warn: 'amber', bad: 'amber', unknown: 'gray' }" }],
      expect: [/tone → 알약/],
    },
    {
      id: 'AV2',
      name: '세션을 옛것부터 놓는다',
      edits: [{ file: VIEW, from: 'rows.sort((a, b) => b.lastReqAt.localeCompare(a.lastReqAt) || a.key.localeCompare(b.key));', to: 'rows.sort((a, b) => a.lastReqAt.localeCompare(b.lastReqAt) || a.key.localeCompare(b.key));' }],
      expect: [/주소 × 클라이언트를 풀어/],
    },
    {
      id: 'AV3',
      name: '상한에 걸려 안 실린 세션 수를 안 센다',
      edits: [{ file: VIEW, from: '      hidden += Math.max(0, c.open - c.sessions.length);\n', to: '' }],
      expect: [/주소 × 클라이언트를 풀어/],
    },
    {
      id: 'AV4',
      name: '열린 수를 실린 줄 수로(서버 합이 아니다)',
      edits: [{ file: VIEW, from: 'return { rows, hidden, open: d.totals.openSessions };', to: 'return { rows, hidden, open: rows.length };' }],
      expect: [/주소 × 클라이언트를 풀어/],
    },
    {
      id: 'AV5',
      name: '"허브" 거르개가 워크스페이스 없는 줄을 못 고른다',
      edits: [{ file: VIEW, from: '(f.workspace === HUB_WS ? l.workspace === null : l.workspace === f.workspace)', to: '(l.workspace === f.workspace)' }],
      expect: [/워크스페이스 · 허브 줄/],
    },
    {
      id: 'AV6',
      name: '종류 거르개를 무시한다',
      edits: [{ file: VIEW, from: '  const byKind = filterLines(lines, { kind: f.kind }) as HubHistoryLine[];', to: '  const byKind = [...lines];' }],
      expect: [/워크스페이스 · 허브 줄/],
    },
    {
      id: 'AV7',
      name: '허브 줄 고를 것을 안 단다',
      edits: [{ file: VIEW, from: '  if (hub > 0) out.push(', to: '  if (hub < 0) out.push(' }],
      expect: [/고를 것/],
    },
    {
      id: 'AV8',
      name: '세션을 60초마다(접속 기기와 다른 주기)',
      edits: [{ file: DATA, from: 'url: u.devices, intervalMs: DEVICES_POLL_MS,', to: 'url: u.devices, intervalMs: ADMIN_POLL_MS,' }],
      expect: [/곧바로 넷/],
    },
    {
      id: 'AV9',
      name: '히스토리가 변경 이벤트를 안 듣는다',
      edits: [{ file: DATA, from: "    live: { workspace: null, tables: LIVE_DEPS['admin/history'] },", to: '    live: null,' }],
      expect: [/히스토리가 듣는 표/],
    },
    {
      id: 'AV16',
      name: '허브 전체 히스토리가 agents 를 듣는다(MCP 호출마다 다시 만든다)',
      edits: [{ file: 'hub-ui/src/live/changes.ts', from: "  'admin/history': ['messages', 'entries',", to: "  'admin/history': ['messages', 'agents', 'entries'," }],
      expect: [/히스토리가 듣는 표/],
    },
    {
      id: 'AV10',
      name: '고아 셈을 60초 주기에 싣는다',
      edits: [{ file: DATA, from: 'startLiveResource<StorageView>({ url: u.storage,', to: 'startLiveResource<StorageView>({ url: u.scan,' }],
      expect: [/곧바로 넷/],
    },
    {
      id: 'AV11',
      name: 'stop 뒤 늦게 온 고아 셈을 그린다',
      edits: [{ file: DATA, from: '        if (alive) h.data({ storage: d });', to: '        h.data({ storage: d });' }],
      expect: [/stop 뒤 늦은 답/],
    },
    {
      id: 'AV12',
      name: '상한 0 을 빈 막대로(찬 것이 아니다)',
      edits: [{ file: VIEW, from: '  if (!(limit > 0)) return 100;', to: '  if (!(limit > 0)) return 0;' }],
      expect: [/저장 공간 글/],
    },
    {
      id: 'AV13',
      name: '0개 묶음을 "0개"로(없음이 아니다)',
      edits: [{ file: VIEW, from: '  if (!g || g.count === 0) return none;', to: '  if (!g) return none;' }],
      expect: [/저장 공간 글/],
    },
    {
      id: 'AV14',
      name: 'dirty 와 깨끗을 뒤바꾼다',
      edits: [{ file: VIEW, from: 'b.dirty ? `${b.commit} · ${L.dirty}` : `${b.commit} · ${L.clean}`', to: 'b.dirty ? `${b.commit} · ${L.clean}` : `${b.commit} · ${L.dirty}`' }],
      expect: [/운영 글/],
    },
    // ─── 설치 꾸러미 글(11-28) ───
    {
      id: 'AV17',
      name: "기동 갈래 'package' 를 글자 그대로",
      edits: [{ file: VIEW, from: " : boot === 'package' ? L.package : boot;", to: ' : boot;' }],
      expect: [/설치 꾸러미/],
    },
    {
      id: 'AV18',
      name: '꾸러미 dirty 를 실행 폴더 글(배포가 멈춘다)로',
      edits: [{ file: VIEW, from: "  if (mode === 'package' && b.dirty) return `${b.commit} · ${L.pkgDirty}`;\n", to: '' }],
      expect: [/설치 꾸러미/],
    },
    {
      id: 'AV19',
      name: '꾸러미 파일 대조를 lock 글로',
      edits: [{ file: VIEW, from: 'const state = (pkg ? L.pkgFilesState : L.depsState)[d.state] ?? d.state;', to: 'const state = L.depsState[d.state] ?? d.state;' }],
      expect: [/설치 꾸러미/],
    },
    {
      id: 'AV20',
      name: '꾸러미 파일 수를 lock 수 글로',
      edits: [{ file: VIEW, from: 'const counts = pkg ? L.pkgFilesCounts(d.missing, d.mismatched, d.extra) : L.depsCounts(', to: 'const counts = L.depsCounts(' }],
      expect: [/설치 꾸러미/],
    },
    {
      id: 'AV21',
      name: '이 PC 와 모름(도장 없음)을 안 맞음으로',
      edits: [{ file: VIEW, from: 'return m === null ? L.unknown : m ? L.ok : L.bad;', to: 'return m ? L.ok : L.bad;' }],
      expect: [/설치 꾸러미/],
    },
    {
      id: 'AV22',
      name: '화면 꼴에서 꾸러미 칸(machine)이 빠진다',
      edits: [{ file: VIEW, from: '  machine: boolean | null;\n}', to: '}' }],
      expect: [/PackageView/],
    },
    {
      id: 'AV15',
      name: '화면 꼴 칸 이름이 서버와 갈라진다(toolCount → tools)',
      edits: [{ file: VIEW, from: '  toolCount: number;', to: '  tools: number;' }],
      expect: [/OpsView/],
    },
  ],
} satisfies MutationBundle;
