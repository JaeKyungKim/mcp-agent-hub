// 3차 코드 점검 묶음 A "판정 더하기"(리포트 #2211 13 절 · 11-12) — 거절만 늘고 응답 모양은 그대로인 판정 여섯.
//   M2 엔트리 격리(test/entries-isolation.test.ts) — ack_entry 는 인수자의 워크스페이스로 연다(readEntry) · 지운 에이전트 거절 ·
//      없는 번호가 먼저(예전 순서) / create_entry 는 작성자 소속 = 인자 workspace · 없는 워크스페이스 = workspace_not_found
//   M5 MCP 세션 표(test/mcp-session-table.test.ts) — 프로토타입 없는 표 · 머리 sid 는 UUID 꼴 + 자기 칸 · index.ts 세 손잡이 배선
//   M7 카테고리 삭제 mode 표(test/tech.test.ts) — 모르는 mode 는 cascade 가 아니라 unknown_mode(REST 400)
//   중-1 이어받기 판정(test/files-range.test.ts) — 라우트가 따르는 범위(parseRange)로 · 거꾸로 된 Range 는 이어받기가 아니다 ·
//      R3 = 리포트의 글자 그대로 안("객체이고 start>0")이 왜 아닌가(끝에서 K 꼴을 받아들이고 416 "이미 다 받음"을 막는다)
//   중-14 원격 주소(test/feature-guide-repo-url.test.ts) — 맨 앞 `-` 거절 · clone 은 `--` 뒤에 주소 · 11-12 좁히기(G3 ~ G9):
//      받는 꼴 = https · ssh · git · scp · 저장된 행 검사 · GIT_ALLOW_PROTOCOL · 시험 스위치는 꺼진 채로
//      시험의 주입 꼴(빈 표식 파일 하나를 만드는 touch)은 겹이 여럿이라 돌연변이 하나로는 실행되지 않는다 — 실행되면 표식 시험이
//      빨갛게 잡고 after 가 지운다 · 시험의 "되면 안 되는" 주소는 `.invalid` 이름이라 돌연변이가 복제를 시도해도 LAN 에 닿지 않는다
//   M6 리포트 목록(test/reports.test.ts · hub-ui/test/report-list-cut.test.ts) — total(같은 거르개) · truncated · 화면 한 줄
// 돌리기 = npm run mutate -- audit3-a
import type { MutationBundle } from './types';

const ENTRIES = 'src/tools/entries.ts';
const TABLE = 'src/mcp/session-table.ts';
const INDEX = 'src/index.ts';
const CATS = 'src/tech/category-nodes.ts';
const STORE = 'src/files/store.ts';
const REPOS = 'src/feature-guides/repo-registry.ts';
const REPORTS = 'src/api/routes/reports.ts';
const UI_LIST = 'hub-ui/src/components/reports/reportList.ts';
const UI_CARDS = 'hub-ui/src/components/reports/ReportCardList.tsx';

const T_ENTRIES = ['test/entries-isolation.test.ts'];
const T_TABLE = ['test/mcp-session-table.test.ts'];
const T_TECH = ['test/tech.test.ts'];
const T_RANGE = ['test/files-range.test.ts'];
const T_REPOS = ['test/feature-guide-repo-url.test.ts'];
const T_REPORTS = ['test/reports.test.ts'];
const T_UI = ['hub-ui/test/report-list-cut.test.ts'];

export default {
  about:
    '3차 점검 묶음 A — 엔트리 격리 · 세션 표 · 카테고리 mode · 이어받기 범위 · 원격 주소 `-` · 리포트 목록 잘림',
  tests: [...T_ENTRIES, ...T_TABLE],
  mutations: [
    // ── M2 엔트리 격리 ──
    {
      id: 'A1',
      name: 'ack_entry 가 엔트리 자신의 워크스페이스로 연다(옛 동작 — 남의 인계 소비)',
      edits: [
        {
          file: ENTRIES,
          from: "const found = readEntry(entry_id, agent?.workspaceId ?? '');",
          to: "const found = readEntry(entry_id, db.select().from(entries).where(eq(entries.id, entry_id)).get()?.workspaceId ?? '');",
        },
      ],
      tests: T_ENTRIES,
      expect: [/다른 워크스페이스 에이전트의 ack/],
    },
    {
      id: 'A2',
      name: 'ack_entry 가 지운 에이전트를 받아들인다',
      edits: [
        {
          file: ENTRIES,
          from: "      if (agent.status === 'deleted') return err('agent_deleted', tr`에이전트 ${by_agent_id}는 삭제됨.`); // create_entry 와 같은 말\n",
          to: '',
        },
      ],
      tests: T_ENTRIES,
      expect: [/지운 에이전트의 ack/],
    },
    {
      id: 'A3',
      name: 'ack_entry 의 예전 순서(없는 번호가 먼저)를 잃는다',
      edits: [
        {
          file: ENTRIES,
          from: "      if (!found.ok && found.code === 'entry_not_found') return err(found.code, found.message); // 예전 순서 — 없는 번호가 먼저\n",
          to: '',
        },
      ],
      tests: T_ENTRIES,
      expect: [/없는 번호는 예전처럼 entry_not_found 가 먼저/],
    },
    {
      id: 'C1',
      name: 'create_entry 가 작성자 소속을 안 본다(남의 워크스페이스에 작성)',
      edits: [
        {
          file: ENTRIES,
          from: 'if (sender.workspaceId !== workspace) {',
          to: 'if (sender.workspaceId !== sender.workspaceId) {',
        },
      ],
      tests: T_ENTRIES,
      expect: [/다른 워크스페이스 에이전트가 wa 에 쓰면/],
    },
    {
      id: 'C2',
      name: 'create_entry 가 없는 워크스페이스를 따로 말하지 않는다',
      edits: [
        {
          file: ENTRIES,
          from: "      if (!db.select().from(workspaces).where(eq(workspaces.id, workspace)).get())\n        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);\n",
          to: '',
        },
      ],
      tests: T_ENTRIES,
      expect: [/없는 워크스페이스 = workspace_not_found/],
    },
    // ── M5 MCP 세션 표 ──
    {
      id: 'S1',
      name: '세션 표가 일반 객체(프로토타입 있음)',
      edits: [
        {
          file: TABLE,
          from: 'return Object.create(null) as Record<string, T>;',
          to: 'return {} as Record<string, T>;',
        },
      ],
      tests: T_TABLE,
      expect: [/프로토타입이 null/],
    },
    {
      id: 'S2',
      name: 'knownSession 이 꼴(UUID)을 안 본다',
      edits: [
        {
          file: TABLE,
          from: "return typeof sid === 'string' && SESSION_ID_SHAPE.test(sid) && Object.hasOwn(table, sid);",
          to: "return typeof sid === 'string' && Object.hasOwn(table, sid);",
        },
      ],
      tests: T_TABLE,
      expect: [/허브가 준 꼴/],
    },
    {
      id: 'S3',
      name: 'knownSession 이 자기 칸 대신 값이 있나만 본다(상속 칸을 세션으로)',
      edits: [
        {
          file: TABLE,
          from: "return typeof sid === 'string' && SESSION_ID_SHAPE.test(sid) && Object.hasOwn(table, sid);",
          to: "return typeof sid === 'string' && SESSION_ID_SHAPE.test(sid) && table[sid] !== undefined;",
        },
      ],
      tests: T_TABLE,
      expect: [/상속된 칸은/],
    },
    {
      id: 'S4',
      name: 'index.ts transports 가 일반 객체로',
      edits: [
        {
          file: INDEX,
          from: 'const transports = sessionTable<StreamableHTTPServerTransport>();',
          to: 'const transports: Record<string, StreamableHTTPServerTransport> = {};',
        },
      ],
      tests: T_TABLE,
      expect: [/두 표 모두 sessionTable/],
    },
    {
      id: 'S5',
      name: 'POST 가 머리 sid 를 참 거짓으로만 찾는다',
      edits: [
        {
          file: INDEX,
          from: '  if (knownSession(transports, sessionId)) {\n    transport = transports[sessionId];',
          to: '  if (sessionId && transports[sessionId]) {\n    transport = transports[sessionId];',
        },
      ],
      tests: T_TABLE,
      expect: [/knownSession 으로만 판정/],
    },
    {
      id: 'S6',
      name: 'GET 이 머리 sid 를 참 거짓으로만 찾는다',
      edits: [
        {
          file: INDEX,
          from: '  if (!knownSession(transports, sessionId)) {',
          to: '  if (!sessionId || !transports[sessionId]) {',
        },
      ],
      tests: T_TABLE,
      expect: [/knownSession 으로만 판정/],
    },
    {
      id: 'S7',
      name: 'DELETE 가 머리 sid 를 참 거짓으로만 찾는다',
      edits: [
        {
          file: INDEX,
          from: '  if (knownSession(transports, sessionId)) {\n    // 지우고 닫는다(리포트 #2211 뼈대-1',
          to: '  if (sessionId && transports[sessionId]) {\n    // 지우고 닫는다(리포트 #2211 뼈대-1',
        },
      ],
      tests: T_TABLE,
      expect: [/knownSession 으로만 판정/],
    },
    {
      id: 'S8',
      name: 'POST 묶인 신원 대조 앞이 옛 참 거짓 판정(우연한 throw 에 기댐)',
      edits: [
        {
          file: INDEX,
          from: '  if (knownSession(transports, sessionId) && knownSession(sessionMeta, sessionId) && bindingMismatch(sessionMeta[sessionId].auth, auth)) {\n    logMismatch(req);\n    const rejection = rejectPost(true);',
          to: '  if (sessionId && transports[sessionId] && sessionMeta[sessionId] && bindingMismatch(sessionMeta[sessionId].auth, auth)) {\n    logMismatch(req);\n    const rejection = rejectPost(true);',
        },
      ],
      tests: T_TABLE,
      expect: [/knownSession 으로만 판정/],
    },
    // ── M7 카테고리 삭제 mode ──
    {
      id: 'T1',
      name: '모르는 mode 를 받아들인다(옛 동작 — cascade 로 실행)',
      edits: [
        {
          file: CATS,
          from: 'const isCategoryDeleteMode = (m: unknown): m is CategoryDeleteMode => (CATEGORY_DELETE_MODES as readonly unknown[]).includes(m);',
          to: 'const isCategoryDeleteMode = (m: unknown): m is CategoryDeleteMode => m !== null;',
        },
      ],
      tests: T_TECH,
      expect: [/모르는 mode/],
    },
    // ── 중-1 이어받기 판정 ──
    {
      id: 'R1',
      name: '이어받기를 Range 시작만으로 판정(옛 동작 — 거꾸로 된 Range 로 전체)',
      edits: [
        {
          file: STORE,
          from: '      : g.size === null || !isResumeRange(range, g.size)',
          to: '      : rangeStartOf(range) === null || rangeStartOf(range) === 0',
        },
      ],
      tests: T_RANGE,
      expect: [/거꾸로 된 Range\(bytes=1-0\)/],
    },
    {
      id: 'R2',
      name: 'isResumeRange 가 parseRange 를 안 본다',
      edits: [
        {
          file: STORE,
          from: '  return start !== null && start > 0 && parseRange(header, size) !== null;',
          to: '  return start !== null && start > 0;',
        },
      ],
      tests: T_RANGE,
      expect: [/이어받기 판정 = 라우트가/, /거꾸로 된 Range\(bytes=1-0\)/],
    },
    {
      id: 'R3',
      name: '"객체이고 start>0" 그대로(끝에서 K 꼴을 받아들이고 416 "이미 다 받음"을 막는다)',
      edits: [
        {
          file: STORE,
          from: '  const start = rangeStartOf(header);\n  return start !== null && start > 0 && parseRange(header, size) !== null;',
          to: "  const r = parseRange(header, size);\n  return typeof r === 'object' && r !== null && r.start > 0;",
        },
      ],
      tests: T_RANGE,
      expect: [/이어받기 판정 = 라우트가/],
    },
    // ── 중-14 원격 주소 ──
    {
      id: 'G1',
      name: '맨 앞 `-` 를 주소로 받아들인다',
      edits: [{ file: REPOS, from: "  if (u.startsWith('-')) return false;\n", to: '' }],
      tests: T_REPOS,
      expect: [/맨 앞 `-` 는 어느 꼴이든 거절/, /MCP register_feature_guide_repo/, /REST POST/],
    },
    {
      id: 'G2',
      name: 'clone argv 에 `--` 가 없다(`-` 로 시작하는 주소가 옵션으로)',
      edits: [
        {
          file: REPOS,
          from: "  return ['clone', '--mirror', '--', url, dir];",
          to: "  return ['clone', '--mirror', url, dir];",
        },
      ],
      tests: T_REPOS,
      // 11-12 좁히기 뒤로 `-` 주소는 앞 겹(검사 · 저장된 행 검사)이 막아 sync 로는 닿지 않는다 — argv 를 git 에 그대로 주는 시험이 본다
      expect: [/mirrorCloneArgs/],
    },
    // ── 중-14 뒤 · 11-12 소유자 "주소 좁히기 먼저" ──
    {
      id: 'G3',
      name: '평문 http:// 를 다시 받는다',
      edits: [
        {
          file: REPOS,
          from: '/^(https|ssh|git):\\/\\/(?!-)\\S+/',
          to: '/^(https?|ssh|git):\\/\\/(?!-)\\S+/',
        },
      ],
      tests: T_REPOS,
      expect: [/거절 꼴 각각/, /MCP register_feature_guide_repo/],
    },
    {
      id: 'G4',
      name: '로컬 · file · UNC 꼴을 운영에서도 받는다(시험 스위치 없이)',
      edits: [
        {
          file: REPOS,
          from: '  return localRemotesForTest && LOCAL_FORMS.some((re) => re.test(u));',
          to: '  return LOCAL_FORMS.some((re) => re.test(u));',
        },
      ],
      tests: T_REPOS,
      expect: [/거절 꼴 각각/, /로컬 경로로 저장된 행/],
    },
    {
      id: 'G5',
      name: '`://` 바로 뒤 `-`(옵션처럼 보이는 user · host)를 받는다',
      edits: [
        {
          file: REPOS,
          from: '/^(https|ssh|git):\\/\\/(?!-)\\S+/',
          to: '/^(https|ssh|git):\\/\\/\\S+/',
        },
      ],
      tests: T_REPOS,
      expect: [/거절 꼴 각각/],
    },
    {
      id: 'G6',
      name: '저장된 행을 clone · fetch 전에 검사하지 않는다',
      edits: [
        {
          file: REPOS,
          from: '  if (!looksLikeGitUrl(row.remoteUrl)) {',
          to: '  if (!looksLikeGitUrl(row.remoteUrl) && false) {',
        },
      ],
      tests: T_REPOS,
      expect: [/로컬 경로로 저장된 행/],
    },
    {
      id: 'G7',
      name: 'clone · fetch 의 git 에 GIT_ALLOW_PROTOCOL 이 없다',
      edits: [
        {
          file: REPOS,
          from: "{ encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: gitNetEnv() }",
          to: "{ encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 }",
        },
      ],
      tests: T_REPOS,
      expect: [/insteadOf/],
    },
    {
      id: 'G8',
      name: 'git 전송에 file 을 늘 더한다',
      edits: [
        {
          file: REPOS,
          from: "  if (localRemotesForTest) allowed.push('file');", // 12-01 #3466 1b ② — 켜진 전송(gitNetEnv)에 시험 스위치일 때만 file
          to: "  allowed.push('file');",
        },
      ],
      tests: T_REPOS,
      expect: [/insteadOf/],
    },
    {
      id: 'G9',
      name: '시험 스위치가 처음부터 켜져 있다',
      edits: [
        {
          file: REPOS,
          from: 'let localRemotesForTest = false;',
          to: 'let localRemotesForTest = true;',
        },
      ],
      tests: T_REPOS,
      expect: [/거절 꼴 각각/, /src 에서 allowLocalRemotesForTest/],
    },
    // ── M6 리포트 목록 ──
    {
      id: 'P1',
      name: 'total 이 거르개를 안 따른다(숨김 · 옛 판까지 센다)',
      edits: [
        {
          file: REPORTS,
          from: '          : (sqlite.prepare(`SELECT COUNT(*) AS c ${from}`).get(req.params.ws) as { c: number }).c;',
          to: "          : (sqlite.prepare('SELECT COUNT(*) AS c FROM reports WHERE workspace_id = ?').get(req.params.ws) as { c: number }).c;",
        },
      ],
      tests: T_REPORTS,
      expect: [/잘리면 total/],
    },
    {
      id: 'P2',
      name: '잘려도 truncated=false(조용한 절단)',
      edits: [
        { file: REPORTS, from: 'truncated: total > rows.length };', to: 'truncated: false };' },
      ],
      tests: T_REPORTS,
      expect: [/잘리면 total/],
    },
    {
      id: 'P3',
      name: '상한과 같은 수를 받았는데 세지 않는다(total = 받은 수)',
      edits: [{ file: REPORTS, from: '        rows.length < n', to: '        rows.length <= n' }],
      tests: T_REPORTS,
      expect: [/잘리면 total/],
    },
    {
      id: 'U1',
      name: '화면이 안 잘린 목록에도 줄을 띄운다',
      edits: [
        {
          file: UI_LIST,
          from: "  if (!res?.truncated || typeof res.total !== 'number') return null;",
          to: "  if (typeof res?.total !== 'number') return null;",
        },
      ],
      tests: T_UI,
      expect: [/안 잘렸으면 줄이 없다/],
    },
    {
      id: 'U2',
      name: '화면이 잘림 줄을 안 그린다',
      edits: [
        {
          file: UI_CARDS,
          from: '  const cut = truncationNote(raw);',
          to: '  const cut = null as string | null;',
        },
      ],
      tests: T_UI,
      expect: [/목록 응답으로 truncationNote/],
    },
  ],
} satisfies MutationBundle;
