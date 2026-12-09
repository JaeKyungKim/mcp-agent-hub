// 대시보드 시작하기 체크리스트(12-01 · 소유자 O1 ~ O5 "권고대로" · hub-ui/src/start/startView.ts · startData.ts) — 시험 hub-ui/test/start-view.test.ts.
// 지키는 것: 다섯 단계 판정(계정 · 이 PC · 다른 PC · 에이전트 · 첫 메시지/리포트 — REST 응답 꼴 그대로) · 한 번 끝난 단계 기억(seen) ·
//   자동으로 뜨는 조건(에이전트 0 · 닫음 · 끝냄 · 수를 모르면 안 뜸 · 막혔으면 묻지 않음) · 기억(허브 주소마다 · 막힌 저장소 · 아는 칸만) ·
//   다른 PC 명령(README 꼴 · 옵션 · 허브 주소 · 포트) · 자료 배선(주소 · 주기 · 구독 · 로그인했을 때만 overview · 메시지 없을 때만 리포트 · stop).
// 그려 보기(hub-ui/test/start-dialog.test.tsx)는 JSX 라 이 실행기 밖 — 12-01 손으로(단계 차례 · 복사 칸 주소 · 루프백 전용 · 준비 끝 · 위 막대 단추 · 영어).
// 돌리기 = npm run mutate -- getting-started
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/start/startView.ts';
const DATA = 'hub-ui/src/start/startData.ts';

export default {
  about: '시작하기 체크리스트 — 단계 판정 · seen · 자동으로 뜨는 조건 · 기억(허브 주소마다 · 막힘) · 명령 꼴 · 자료 배선',
  tests: ['hub-ui/test/start-view.test.ts'],
  mutations: [
    // ── 자동으로 뜨는 조건(O2) ──
    {
      id: 'G1',
      name: '닫았는데도 자동으로 뜬다',
      edits: [{ file: VIEW, from: 'return agents === 0 && !memo.dismissed && !memo.completed;', to: 'return agents === 0 && !memo.completed;' }],
      expect: [/에이전트 0 \+ 닫지 않음/],
    },
    {
      id: 'G2',
      name: '다 끝냈는데도 자동으로 뜬다',
      edits: [{ file: VIEW, from: 'return agents === 0 && !memo.dismissed && !memo.completed;', to: 'return agents === 0 && !memo.dismissed;' }],
      expect: [/에이전트 0 \+ 닫지 않음/],
    },
    {
      id: 'G3',
      name: '에이전트 수를 모르면(못 닿음) 뜬다',
      edits: [{ file: VIEW, from: 'return agents === 0 && !memo.dismissed && !memo.completed;', to: 'return !agents && !memo.dismissed && !memo.completed;' }],
      expect: [/에이전트 0 \+ 닫지 않음/],
    },
    {
      id: 'G4',
      name: '에이전트가 있어도 뜬다',
      edits: [{ file: VIEW, from: 'return agents === 0 && !memo.dismissed && !memo.completed;', to: 'return (agents ?? 0) >= 0 && !memo.dismissed && !memo.completed;' }],
      expect: [/에이전트 0 \+ 닫지 않음/],
    },
    {
      id: 'G5',
      name: '기억이 막아도 허브에 에이전트 수를 묻는다',
      edits: [{ file: DATA, from: '  if (!autoOpenPossible(memo)) return false;\n', to: '' }],
      expect: [/decideAutoOpen/],
    },
    {
      id: 'G6',
      name: '못 닿았는데 "안 연다"로 정해 버린다(다음에 다시 안 본다)',
      edits: [{ file: DATA, from: '  if (n === null) return null;\n', to: '  if (n === null) return false;\n' }],
      expect: [/decideAutoOpen/],
    },
    {
      id: 'G7',
      name: '에이전트 수 = 워크스페이스 수',
      edits: [{ file: VIEW, from: 'agents += Number.isFinite(r.agentCount) ? r.agentCount : 0;', to: 'agents += 1;' }],
      expect: [/④ 에이전트/, /probeAgents/],
    },
    // ── 단계 판정 ──
    {
      id: 'G8',
      name: '① 로그인이 꺼진 허브를 "계정 만들기"로 보낸다',
      edits: [{ file: VIEW, from: "  if (a.mode === 'off') return v('account', 'skipped', 'off');\n", to: '' }],
      expect: [/① 계정/],
    },
    {
      id: 'G9',
      name: '① 계정 0개를 끝으로 본다',
      edits: [{ file: VIEW, from: "if (a.accounts === false) return v('account', 'todo', 'setup');", to: "if (a.accounts === false) return v('account', 'done', 'setup');" }],
      expect: [/① 계정/],
    },
    {
      id: 'G10',
      name: '① 계정은 있는데 로그인 안 함을 끝으로 본다',
      edits: [{ file: VIEW, from: "  return v('account', 'unknown');\n}", to: "  return v('account', 'done', 'login');\n}" }],
      expect: [/① 계정/],
    },
    {
      id: 'G11',
      name: '② MCP 로그인을 안 본다',
      edits: [{ file: VIEW, from: 'if ((f.logins ?? 0) > 0 || claudeHere || ', to: 'if (claudeHere || ' }],
      expect: [/② 이 PC — MCP 로그인/],
    },
    {
      id: 'G12',
      name: '② 허브 PC 의 운영 스크립트를 Claude 로 센다',
      edits: [{ file: VIEW, from: "claude: d.clients.some((c) => c.kind !== 'script')", to: 'claude: d.clients.length > 0' }],
      expect: [/② 이 PC — MCP 로그인/],
    },
    {
      id: 'G13',
      name: '② 다른 PC 의 클라이언트로 이 PC 를 끝낸다',
      edits: [{ file: VIEW, from: 'const claudeHere = f.devices?.some((d) => d.hubPc && d.claude) ?? false;', to: 'const claudeHere = f.devices?.some((d) => d.claude) ?? false;' }],
      expect: [/② 이 PC — MCP 로그인/],
    },
    {
      id: 'G14',
      name: '② LAN 허브에서도 에이전트가 있으면 이 PC 를 끝낸다',
      edits: [{ file: VIEW, from: '(loopbackOnly(a) && (f.agents ?? 0) > 0)', to: '(f.agents ?? 0) > 0' }],
      expect: [/② 이 PC — 로그인이 꺼진/],
    },
    {
      id: 'G15',
      name: '② 만료된 기기 토큰을 센다',
      edits: [{ file: VIEW, from: 'const paired = body.deviceTokens.filter((d) => !d.expired).length;', to: 'const paired = body.deviceTokens.length;' }],
      expect: [/② 이 PC — MCP 로그인/],
    },
    {
      id: 'G16',
      name: '③ 허브 PC 에서 붙은 것으로 다른 PC 를 끝낸다',
      edits: [{ file: VIEW, from: 'const elsewhere = f.devices?.some((d) => !d.hubPc) ?? false;', to: 'const elsewhere = f.devices?.some((d) => d.claude) ?? false;' }],
      expect: [/③ 다른 PC/],
    },
    {
      id: 'G17',
      name: '③ 로그인이 꺼진 허브(이 PC 만)에도 다른 PC 를 하라고 한다',
      edits: [{ file: VIEW, from: "  if (loopbackOnly(a)) return v('otherPc', 'skipped', 'off');\n", to: '' }],
      expect: [/③ 다른 PC/],
    },
    {
      id: 'G18',
      name: '③ "이 PC 만 쓰기"를 잊는다',
      edits: [{ file: VIEW, from: "  if (memo.skipOtherPc) return v('otherPc', 'skipped', 'user');\n", to: '' }],
      expect: [/③ 다른 PC/],
    },
    {
      id: 'G19',
      name: '③ 건너뜀이 실제 연결보다 앞선다',
      edits: [
        {
          file: VIEW,
          from: "  if (elsewhere || (f.paired ?? 0) > 0) return v('otherPc', 'done');\n  if (memo.skipOtherPc) return v('otherPc', 'skipped', 'user');\n",
          to: "  if (memo.skipOtherPc) return v('otherPc', 'skipped', 'user');\n  if (elsewhere || (f.paired ?? 0) > 0) return v('otherPc', 'done');\n",
        },
      ],
      expect: [/③ 다른 PC/],
    },
    {
      id: 'G20',
      name: '③ 짝지은 기기를 안 본다',
      edits: [{ file: VIEW, from: "if (elsewhere || (f.paired ?? 0) > 0) return v('otherPc', 'done');", to: "if (elsewhere) return v('otherPc', 'done');" }],
      expect: [/③ 다른 PC/],
    },
    {
      id: 'G21',
      name: '④ 에이전트 0 을 끝으로 본다',
      edits: [{ file: VIEW, from: "return v('agent', f.agents > 0 ? 'done' : 'todo');", to: "return v('agent', f.agents >= 0 ? 'done' : 'todo');" }],
      expect: [/④ 에이전트/],
    },
    {
      id: 'G22',
      name: '⑤ 리포트를 안 본다(메시지만)',
      edits: [{ file: VIEW, from: "if (f.messages === true || f.reports === true) return v('first', 'done');", to: "if (f.messages === true) return v('first', 'done');" }],
      expect: [/⑤ 첫 메시지/],
    },
    {
      id: 'G23',
      name: '⑤ 리포트를 아직 못 물었는데 "없음"으로 본다',
      edits: [{ file: VIEW, from: "if (f.messages === false && f.reports === false) return v('first', 'todo');", to: "if (f.messages === false && f.reports !== true) return v('first', 'todo');" }],
      expect: [/⑤ 첫 메시지/],
    },
    {
      id: 'G24',
      name: '⑤ 메시지 칸을 lastMessageAt 이 아닌 에이전트 수로 본다',
      edits: [{ file: VIEW, from: 'messages: rows.some((r) => !!r.lastMessageAt)', to: 'messages: rows.some((r) => r.agentCount > 0)' }],
      expect: [/⑤ 첫 메시지/],
    },
    {
      id: 'G25',
      name: '건너뜀을 끝낸 셈으로 안 친다',
      edits: [{ file: VIEW, from: "export const countsAsFinished = (s: StepVerdict) => s.state === 'done' || s.state === 'skipped';", to: "export const countsAsFinished = (s: StepVerdict) => s.state === 'done';" }],
      expect: [/다 끝남/],
    },
    // ── 한 번 끝난 단계(seen) · 기억에 적기 ──
    {
      id: 'G26',
      name: 'seen 을 판정에 안 쓴다(허브를 다시 띄우면 ② ③ 이 풀린다)',
      edits: [{ file: VIEW, from: "s.state !== 'done' && seen.has(s.id) && s.variant !== 'off'", to: 'false' }],
      expect: [/seen/],
    },
    {
      id: 'G27',
      name: 'seen 이 "이 설치엔 없는 단계"를 끝으로 바꾼다',
      edits: [{ file: VIEW, from: "s.state !== 'done' && seen.has(s.id) && s.variant !== 'off'", to: "s.state !== 'done' && seen.has(s.id)" }],
      expect: [/seen/],
    },
    {
      id: 'G28',
      name: '다 끝나도 completed 를 안 적는다(다시 자동으로 뜬다)',
      edits: [{ file: VIEW, from: '  if (complete) next.completed = true;\n', to: '' }],
      expect: [/memoAfter/],
    },
    {
      id: 'G29',
      name: '바뀐 것이 없어도 늘 기억을 다시 쓴다',
      edits: [{ file: VIEW, from: '  if (seen.size === before && (!complete || memo.completed)) return null;\n', to: '' }],
      expect: [/memoAfter/],
    },
    // ── 기억(localStorage · 허브 주소마다 · O3) ──
    {
      id: 'G30',
      name: '허브 주소마다 키가 아니다(한 자리)',
      edits: [{ file: VIEW, from: 'return `${START_MEMO_PREFIX}${host}`;', to: 'return START_MEMO_PREFIX;' }],
      expect: [/허브 주소마다 키/],
    },
    {
      id: 'G31',
      name: '막힌 저장소 읽기가 던진다',
      edits: [{ file: VIEW, from: '  try {\n    raw = store?.getItem(memoKey(host)) ?? null;\n  } catch {\n    return {};\n  }\n', to: '  raw = store?.getItem(memoKey(host)) ?? null;\n' }],
      expect: [/저장소가 막혀도/],
    },
    {
      id: 'G32',
      name: '막힌 저장소 쓰기가 던진다',
      edits: [{ file: VIEW, from: '  try {\n    store?.setItem(memoKey(host), JSON.stringify(memo));\n  } catch {\n    /* 사생활 모드 · 저장소 가득 · 막힘 */\n  }\n', to: '  store?.setItem(memoKey(host), JSON.stringify(memo));\n' }],
      expect: [/저장소가 막혀도/],
    },
    {
      id: 'G33',
      name: '아무 값이나 "닫음"으로 읽는다',
      edits: [{ file: VIEW, from: 'if (r.dismissed === true) memo.dismissed = true;', to: 'if (r.dismissed) memo.dismissed = true;' }],
      expect: [/깨진 값/],
    },
    // ── 다른 PC 명령 · 허브 주소 ──
    {
      id: 'G34',
      name: 'PowerShell 명령에서 옵션을 뺀다',
      edits: [{ file: VIEW, from: '.\\\\setup-hub-tls.ps1 -OAuth -TrustBrowser`', to: '.\\\\setup-hub-tls.ps1`' }],
      expect: [/README/],
    },
    {
      id: 'G35',
      name: 'sh 명령에서 옵션을 뺀다',
      edits: [{ file: VIEW, from: 'bash setup-hub-tls.sh --oauth --trust-browser`', to: 'bash setup-hub-tls.sh`' }],
      expect: [/README/],
    },
    {
      id: 'G36',
      name: 'localhost 를 다른 PC 가 쓸 주소로 넣는다',
      edits: [{ file: VIEW, from: "  if (h === 'localhost' || h.endsWith('.localhost')) return null;\n", to: '' }],
      expect: [/루프백 이름/],
    },
    {
      id: 'G37',
      name: '127.x 를 다른 PC 가 쓸 주소로 넣는다',
      edits: [{ file: VIEW, from: '  if (/^127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}$/.test(h)) return null;\n', to: '' }],
      expect: [/루프백 이름/],
    },
    {
      id: 'G38',
      name: '기본 REST 포트가 서버와 갈라진다',
      edits: [{ file: VIEW, from: 'export const DEFAULT_REST_PORT = 4001;', to: 'export const DEFAULT_REST_PORT = 4000;' }],
      expect: [/기본 REST 포트/],
    },
    {
      id: 'G39',
      name: '/health 의 포트를 따지지 않고 받는다',
      edits: [{ file: VIEW, from: "return typeof p === 'number' && Number.isInteger(p) && p > 0 && p < 65536 ? p : null;", to: "return typeof p === 'number' ? p : null;" }],
      expect: [/포트가 채워진다/],
    },
    // ── 자료 배선 ──
    {
      id: 'G40',
      name: '로그인 안 했는데 overview 를 부른다',
      edits: [{ file: DATA, from: '  if (o.authenticated)\n    handles.push(', to: '  if (o.authenticated || !o.authenticated)\n    handles.push(' }],
      expect: [/로그인 안 함/],
    },
    {
      id: 'G41',
      name: '기기(허브 메모리)를 60초로 묻는다',
      edits: [{ file: DATA, from: '      intervalMs: DEVICES_POLL_MS,\n', to: '      intervalMs: SAFETY_NET_MS,\n' }],
      expect: [/열 때 셋/],
    },
    {
      id: 'G42',
      name: '요약이 변경 이벤트를 안 듣는다',
      edits: [{ file: DATA, from: "      live: { workspace: null, tables: LIVE_DEPS['workspaces/summary'] },\n", to: '      live: null,\n' }],
      expect: [/열 때 셋/],
    },
    {
      id: 'G43',
      name: 'overview 가 인증 바뀜을 안 듣는다',
      edits: [{ file: DATA, from: '        live: { workspace: null, tables: [AUTH_CHANGE_LABEL] },\n', to: '        live: null,\n' }],
      expect: [/열 때 셋/],
    },
    {
      id: 'G44',
      name: '메시지가 있어도 리포트를 묻는다',
      edits: [
        {
          file: DATA,
          from: '        if (s.messages) {\n          // 메시지가 있으면 ⑤ 는 끝 — 리포트는 더 묻지 않는다\n          reportsH?.stop();\n          reportsH = null;\n          return;\n        }\n',
          to: '',
        },
      ],
      expect: [/메시지가 없을 때만/],
    },
    {
      id: 'G45',
      name: '리포트를 찾고도 남은 워크스페이스를 다 묻는다',
      edits: [{ file: DATA, from: 'if (Array.isArray(body?.data) && body.data.length > 0) return true;', to: 'if (Array.isArray(body?.data) && body.data.length > 0) continue;' }],
      expect: [/메시지가 없을 때만/],
    },
    {
      id: 'G46',
      name: '워크스페이스 이름을 주소에 날것으로 넣는다',
      edits: [{ file: DATA, from: '`${API}/workspaces/${encodeURIComponent(ws)}/reports?hidden=include&limit=1`', to: '`${API}/workspaces/${ws}/reports?hidden=include&limit=1`' }],
      expect: [/주소 — 이미 있는 REST/],
    },
    {
      id: 'G47',
      name: '창을 닫아도(stop) 구독 · 타이머가 남는다',
      edits: [{ file: DATA, from: '      for (const h of handles) h.stop();\n', to: '' }],
      expect: [/열 때 셋/],
    },
    {
      id: 'G48',
      name: '창을 닫은 뒤의 늦은 답을 판정에 넣는다',
      edits: [{ file: DATA, from: '    if (alive) o.onFacts(p);', to: '    o.onFacts(p);' }],
      expect: [/늦은 답은 버린다/],
    },
  ],
} satisfies MutationBundle;
