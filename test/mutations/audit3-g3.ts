// 3차 코드 점검 묶음 G3 "중복 함수 · 조각을 하나로"(리포트 #2211 §05 · 11-13) — 합친 정본을 하나씩 망가뜨리고(쓰는 곳마다 시험이 보나) ·
// 쓰는 곳을 하나씩 손 베낌 · 엉뚱한 배선으로 되돌린다(소스 게이트 · 그 입구의 동작 시험이 보나). 시험 = test/one-source-g3.test.ts
//   G = 기능 가이드 목록 파이프라인(guide-view.ts listFreshnessById) · C = from_agent_id 감싸기(tools/caller-check.ts) ·
//   L = related 링크(nodes.ts nextLinkIds) · V = 파일 판 칸(files/store.ts versionView) · D = 현지 날짜 · N = SQLite 시각(util/local-time.ts) ·
//   S = 서로게이트(util/surrogate.ts) · J = 쇼케이스 JSON 배열 · P = 경로 조각 · JSON 같다 · K = 번호 맞추기 · Bearer
//   동작이 바뀌는 셋(sliceText · 시험 DB · lang)은 따로 묶음 — audit3-g3-slice · audit3-g3-testdb · audit3-g3-lang(그 커밋을 빼도 이 묶음은 선다).
// 돌리기 = npm run mutate -- audit3-g3(git 임시 저장소를 만드는 시험 — 배경으로 · npm test 와 함께 돌리지 않는다)
import type { MutationBundle } from './types';

const T = ['test/one-source-g3.test.ts'];
const VIEW = 'src/feature-guides/guide-view.ts';
const CALLER = 'src/tools/caller-check.ts';
const NODES = 'src/feature-guides/nodes.ts';
const LT = 'src/util/local-time.ts';
const SUR = 'src/util/surrogate.ts';
const NUM = 'src/auth/oauth/number-match.ts';

export default {
  about:
    '3차 점검 묶음 G3 — 합친 정본(가이드 목록 · 신원 감싸기 · 링크 · 판 칸 · 날짜 · 시각 · 서로게이트 · JSON · 경로 · 번호 · Bearer)을 쓰는 곳마다 시험이 보고, 손 베낌이 다시 생기면 빨강',
  tests: T,
  mutations: [
    // ── G: 기능 가이드 목록 파이프라인 ──
    {
      id: 'G1',
      name: '프로젝트마다 한 번 해석(메모) 빼기 — 가이드마다 저장소를 다시 묻는다',
      edits: [{ file: VIEW, from: '    if (!p) {', to: '    if (true) {' }],
      expect: [/^B1 /],
    },
    {
      id: 'G2',
      name: '묶음 결과를 첫 자리로 — 가이드가 남의 freshness 를 받는다',
      edits: [
        {
          file: VIEW,
          from: '      gs.forEach((g, i) => freshById.set(g.id, batch[i]));',
          to: '      gs.forEach((g) => freshById.set(g.id, batch[0]));',
        },
      ],
      expect: [/^B1 /],
    },
    {
      id: 'G3',
      name: '묶음 열쇠에서 ref 빼기 — 다른 가지를 같은 묶음으로 잰다',
      edits: [
        {
          file: VIEW,
          from: '    const gkey = JSON.stringify([repoPath, ref]);',
          to: '    const gkey = JSON.stringify([repoPath]);',
        },
      ],
      expect: [/^B1 /],
    },
    {
      id: 'G4',
      name: 'MCP 목록이 파이프라인을 안 부른다(freshness 없음)',
      edits: [
        {
          file: 'src/tools/feature-guide/read.ts',
          from: '      const freshById = await listFreshnessById(rows.filter(isGuideNode), (project) => resolveWorkspaceRepoRef(workspace, project));',
          to: '      const freshById = new Map<string, never>();',
        },
      ],
      expect: [/^A1 /, /^B1 /],
    },
    {
      id: 'G5',
      name: 'REST 목록이 파이프라인을 안 부른다(freshness 없음)',
      edits: [
        {
          file: 'src/api/routes/feature-guides.ts',
          from: '    const freshById = await listFreshnessById(guideRows, (project) => resolveWorkspaceRepoRef(ws, project));',
          to: '    const freshById = new Map<string, never>();',
        },
      ],
      expect: [/^A1 /, /^B1 /],
    },

    // ── C: from_agent_id 감싸기 ──
    {
      id: 'C1',
      name: '리포트도 빈 ID 를 from_agent_id_required 로(옛 = 소속 확인이 거절)',
      edits: [{ file: CALLER, from: '    requireId: false,', to: '    requireId: true,' }],
      expect: [/^B2 /],
    },
    {
      id: 'C2',
      name: '파일 소속 거절 문구의 보관소 꼬리 빼기',
      edits: [
        {
          file: CALLER,
          from: '    notMemberTail: () => tr`(보관소는 자기 워크스페이스 것만 씁니다)`,',
          to: "    notMemberTail: () => '',",
        },
      ],
      expect: [/^B2 /],
    },
    {
      id: 'C3',
      name: '파일 신원 대조 거절 문구의 접근 안내 빼기',
      edits: [
        {
          file: CALLER,
          from: '    mismatchTail: () => tr` 다른 에이전트의 ID 로 파일에 접근하지 마세요.`,',
          to: "    mismatchTail: () => '',",
        },
      ],
      expect: [/^B2 /],
    },
    {
      id: 'C4',
      name: '순서 — 빈 ID 를 워크스페이스보다 먼저 본다',
      edits: [
        {
          file: CALLER,
          from: "  if (ws !== undefined && !workspaceExists(ws))\n    return { code: 'workspace_not_found', message: () => tr`워크스페이스 ${ws}가 존재하지 않습니다.` };\n  if (rule.requireId && !agentId)\n    return { code: 'from_agent_id_required', message: () => tr`from_agent_id 에 자기 에이전트 ID 를 넣으세요.` };",
          to: "  if (rule.requireId && !agentId)\n    return { code: 'from_agent_id_required', message: () => tr`from_agent_id 에 자기 에이전트 ID 를 넣으세요.` };\n  if (ws !== undefined && !workspaceExists(ws))\n    return { code: 'workspace_not_found', message: () => tr`워크스페이스 ${ws}가 존재하지 않습니다.` };",
        },
      ],
      expect: [/^B2 /],
    },
    {
      id: 'C5',
      name: '머신 — 지운 · 없는 에이전트를 받는다',
      edits: [
        {
          file: CALLER,
          from: '  } else if (!agentId || !agentExists(agentId)) {',
          to: '  } else if (!agentId) {',
        },
      ],
      expect: [/^B2 /],
    },
    {
      id: 'C6',
      name: '머신 신원 대조 기록을 파일 사건으로',
      edits: [
        {
          file: CALLER,
          from: '    mismatchEvent: EV.machines.identityMismatch as LogDef<MismatchFields>,',
          to: '    mismatchEvent: EV.files.identityMismatch as LogDef<MismatchFields>,',
        },
      ],
      expect: [/^B2 /],
    },
    {
      id: 'C7',
      name: '파일 툴이 리포트 규칙으로(엉뚱한 배선 — 문구 꼬리 · 빈 ID 가 갈린다)',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: "  return callerRefusal('files', { tool, agentId, extra, ws });",
          to: "  return callerRefusal('reports', { tool, agentId, extra, ws });",
        },
      ],
      expect: [/^A2 /, /^B2 /],
    },
    {
      id: 'C8',
      name: 'update_report_blocks 가 거절을 버린다',
      edits: [{ file: 'src/tools/report-update.ts', from: '      if (bad) return bad;\n', to: '' }],
      expect: [/^B2 /],
    },

    // ── L: related 링크 ──
    {
      id: 'L1',
      name: 'add 가 지금 링크를 버린다',
      edits: [
        {
          file: NODES,
          from: "  if (mode === 'add') return [...new Set([...current, ...resolvedIds])];",
          to: "  if (mode === 'add') return [...new Set([...resolvedIds])];",
        },
      ],
      expect: [/^B3 /],
    },
    {
      id: 'L2',
      name: 'remove 가 거꾸로(준 것만 남긴다)',
      edits: [
        {
          file: NODES,
          from: '    return current.filter((id) => !drop.has(id));',
          to: '    return current.filter((id) => drop.has(id));',
        },
      ],
      expect: [/^B3 /],
    },
    {
      id: 'L3',
      name: 'replace 가 겹침을 안 지운다',
      edits: [
        {
          file: NODES,
          from: '  return [...new Set(resolvedIds)]; // replace',
          to: '  return [...resolvedIds]; // replace',
        },
      ],
      expect: [/^B3 /],
    },
    {
      id: 'L4',
      name: 'link_tech 가 mode 를 안 넘긴다(늘 replace)',
      edits: [
        {
          file: 'src/tools/tech/curate.ts',
          from: '      const nextIds = nextLinkIds(current, resolvedIds, m);',
          to: "      const nextIds = nextLinkIds(current, resolvedIds, 'replace');",
        },
      ],
      expect: [/^A3 /, /^B3 /],
    },
    {
      id: 'L5',
      name: 'link_feature_guide 가 mode 를 안 넘긴다(늘 replace)',
      edits: [
        {
          file: 'src/tools/feature-guide/patch.ts',
          from: '      const nextIds = nextLinkIds(current, resolvedIds, m);',
          to: "      const nextIds = nextLinkIds(current, resolvedIds, 'replace');",
        },
      ],
      expect: [/^A3 /, /^B3 /],
    },

    // ── V: 파일 판 칸 ──
    {
      id: 'V1',
      name: '판 칸 순서 바꿈(size ↔ sha256) — 두 입구 응답 바이트가 바뀐다',
      edits: [
        {
          file: 'src/files/store.ts',
          from: '    size: v.size,\n    sha256: v.sha256,\n    uploadedBy: v.uploadedBy,',
          to: '    sha256: v.sha256,\n    size: v.size,\n    uploadedBy: v.uploadedBy,',
        },
      ],
      expect: [/^B4 /],
    },
    {
      id: 'V2',
      name: 'MCP 가 snakeKeys 없이 camelCase 를 낸다',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: '.map((v) => snakeKeys(versionView(v))),',
          to: '.map((v) => versionView(v)),',
        },
      ],
      expect: [/^A4 /, /^B4 /],
    },

    // ── D: 허브 현지 날짜 ──
    {
      id: 'D1',
      name: '달을 0 부터(getMonth + 1 빠짐)',
      edits: [
        {
          file: LT,
          from: '  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;',
          to: '  return `${d.getFullYear()}-${pad(d.getMonth())}-${pad(d.getDate())}`;',
        },
      ],
      expect: [/^B5 /],
    },
    {
      id: 'D2',
      name: '현지 대신 UTC 날짜',
      edits: [
        {
          file: LT,
          from: '  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;',
          to: '  return d.toISOString().slice(0, 10);',
        },
      ],
      expect: [/^B5 /],
    },
    {
      id: 'D3',
      name: '리포트 다시 볼 날 비교가 UTC 날짜로(정본을 안 씀)',
      edits: [
        {
          file: 'src/reports/status-sql.ts',
          from: 'todayLocal = localDate(nowMs)',
          to: 'todayLocal = new Date(nowMs).toISOString().slice(0, 10)',
        },
      ],
      expect: [/^B5 /],
    },
    {
      id: 'D4',
      name: '인증 갈래별 세션 수의 날이 UTC 로(정본을 안 씀)',
      edits: [
        {
          file: 'src/auth/oauth/store.ts',
          from: '.values({ day: localDate(now), kind: k.kind,',
          to: '.values({ day: now.toISOString().slice(0, 10), kind: k.kind,',
        },
      ],
      expect: [/^B5 /],
    },
    {
      id: 'D5',
      name: '엔트리 접기가 날짜 꼴을 다시 손으로(동작 같음 — 소스 게이트만)',
      edits: [
        {
          file: 'src/entries/fold.ts',
          from: '  return { openIds: open, months, since: localDate(start) };',
          to: '  const sd = new Date(start);\n  return { openIds: open, months, since: `${sd.getFullYear()}-${pad(sd.getMonth() + 1)}-${pad(sd.getDate())}` };',
        },
      ],
      expect: [/^A5 /],
    },

    // ── N: SQLite 시각 ──
    {
      id: 'N1',
      name: '소수 초를 못 읽는 정규식',
      edits: [{ file: LT, from: '(\\.\\d+)?$/;', to: '$/;' }],
      expect: [/^B6 /],
    },
    {
      id: 'N2',
      name: 'REST 전역 훅이 글을 안 바꾼다',
      edits: [
        {
          file: 'src/api/helpers.ts',
          from: "  if (typeof value === 'string') return normalizeTs(value);",
          to: "  if (typeof value === 'string') return value;",
        },
      ],
      expect: [/^A6 /, /^B6 /],
    },
    {
      id: 'N3',
      name: '엔트리 시각이 SQLite 꼴을 현지로 읽는다',
      edits: [
        {
          file: 'src/entries/fold.ts',
          from: '  const t = Date.parse(normalizeTs(createdAt));',
          to: '  const t = Date.parse(createdAt);',
        },
      ],
      expect: [/^A6 /, /^B6 /],
    },

    // ── S: 서로게이트 ──
    {
      id: 'S1',
      name: '쌍 판정이 뒤쪽 반을 안 본다(짝 없는 앞쪽 반도 쌍)',
      edits: [{ file: SUR, from: ' && isLowSurrogate(s.charCodeAt(p))', to: '' }],
      expect: [/^B7 /],
    },
    {
      id: 'S2',
      name: '앞쪽 반 범위가 뒤쪽 반까지',
      edits: [
        { file: SUR, from: 'c >= 0xd800 && c <= 0xdbff;', to: 'c >= 0xd800 && c <= 0xdfff;' },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S3',
      name: '뒤쪽 반 범위가 앞쪽 반까지',
      edits: [
        { file: SUR, from: 'c >= 0xdc00 && c <= 0xdfff;', to: 'c >= 0xd800 && c <= 0xdfff;' },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S4',
      name: '검색 청크가 끝 다음 글자를 본다',
      edits: [
        {
          file: 'src/search/chunk.ts',
          from: '    if (end < s.length && isHighSurrogate(s.charCodeAt(end - 1))) end--;',
          to: '    if (end < s.length && isHighSurrogate(s.charCodeAt(end))) end--;',
        },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S5',
      name: '응답 예산 글 창이 한 칸 앞을 본다',
      edits: [
        {
          file: 'src/tools/response-budget.ts',
          from: '  if (end > offset && splitsPair(full, end)) end -= 1;',
          to: '  if (end > offset && splitsPair(full, end - 1)) end -= 1;',
        },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S6',
      name: '리포트 글 창이 끝 다음 글자를 본다',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: 'isHighSurrogate((v as string).charCodeAt(offset + n - 1))',
          to: 'isHighSurrogate((v as string).charCodeAt(offset + n))',
        },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S7',
      name: '칸 고치기 머리가 쌍을 가른다',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 's.slice(0, splitsPair(s, n) ? n - 1 : n)',
          to: 's.slice(0, n)',
        },
      ],
      expect: [/^B7 /],
    },
    {
      id: 'S8',
      name: '비슷한 자리 후보 조각이 쌍을 가른다(밀지 않음)',
      edits: [
        {
          file: 'src/context/near-miss.ts',
          from: '  if (splitsPair(s, from)) from--;\n  if (splitsPair(s, to)) to++;\n',
          to: '',
        },
      ],
      tests: ['test/context-patch-near-miss.test.ts'],
      expect: [/창은 서로게이트 쌍을 가르지 않는다/],
    },
    {
      id: 'S9',
      name: '검색 청크가 범위를 다시 손으로(동작 같음 — 소스 게이트만)',
      edits: [
        {
          file: 'src/search/chunk.ts',
          from: 'isHighSurrogate(s.charCodeAt(end - 1))',
          to: '((c: number) => c >= 0xd800 && c <= 0xdbff)(s.charCodeAt(end - 1))',
        },
      ],
      expect: [/^A7 /],
    },

    // ── J: 쇼케이스 JSON 배열 ──
    {
      id: 'J1',
      name: '항목을 글자로 안 바꾼다',
      edits: [
        {
          file: 'src/api/routes/showcase.ts',
          from: 'parseJsonArray<unknown>(v).map(String)',
          to: 'parseJsonArray<string>(v)',
        },
      ],
      expect: [/^A8 /, /^B8 /],
    },

    // ── P: 경로 조각 · JSON 같다 ──
    {
      id: 'P1',
      name: '경로 조각을 안 다듬는다(앞뒤 공백)',
      edits: [{ file: NODES, from: '    .map((s) => s.trim())', to: '    .map((s) => s)' }],
      expect: [/^B9 /],
    },
    {
      id: 'P2',
      name: 'tech 카테고리 정규화를 다시 손으로(다듬기 빠짐)',
      edits: [
        {
          file: 'src/tech/nodes.ts',
          from: '  return normalizeCategoryPath(cat);',
          to: "  return String(cat ?? '').split('/').filter((s) => s.length > 0).join('/');",
        },
      ],
      expect: [/^A9 /, /^B9 /],
    },
    {
      id: 'P3',
      name: 'patch_context 사후 조건의 JSON 판정이 { 만',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'const isJson = (v: string): boolean => parseValue(v).isJson;',
          to: "const isJson = (v: string): boolean => v.startsWith('{');",
        },
      ],
      expect: [/^A9 /, /^B9 /],
    },
    {
      id: 'P4',
      name: '비슷한 자리 후보의 JSON 판정이 { 만',
      edits: [
        {
          file: 'src/context/near-miss.ts',
          from: 'parseValue(value).isJson',
          to: "value.startsWith('{')",
        },
      ],
      expect: [/^A9 /, /^B9 /],
    },
    {
      id: 'P5',
      name: '컨텍스트 값 판정이 앞뒤 공백을 안 걷는다',
      edits: [
        {
          file: 'src/context/json-view.ts',
          from: '  const t = raw.trim();',
          to: '  const t = raw;',
        },
      ],
      expect: [/^B9 /],
    },

    // ── K: 번호 맞추기 · Bearer ──
    {
      id: 'K1',
      name: '넣은 번호를 안 다듬는다(앞뒤 공백 · 줄바꿈이면 틀림)',
      edits: [{ file: NUM, from: 'd.number.trim() !== r.number', to: 'd.number !== r.number' }],
      expect: [/^B10 /],
    },
    {
      id: 'K2',
      name: '정해진 요청을 다시 정한다',
      edits: [{ file: NUM, from: "  if (r.state !== 'waiting') return 'decided';\n", to: '' }],
      expect: [/^B10 /],
    },
    {
      id: 'K3',
      name: '빈 번호가 끝난 요청의 번호를 피한다(기다리는 것은 안 피함)',
      edits: [
        {
          file: NUM,
          from: "if (r.state === 'waiting') used.add(r.number);",
          to: "if (r.state !== 'waiting') used.add(r.number);",
        },
      ],
      expect: [/^B10 /],
    },
    {
      id: 'K4',
      name: '짝짓기가 허용한 사람을 안 적는다',
      edits: [
        {
          file: 'src/auth/oauth/pairing.ts',
          from: "  if (decided === 'approved') r.approvedUserId = d.userId;\n",
          to: '',
        },
      ],
      expect: [/^B10 /],
    },
    {
      id: 'K5',
      name: 'Bearer 머리를 대소문자 가려 읽는다',
      edits: [{ file: 'src/auth/bearer.ts', from: '*$/i.exec(h)', to: '*$/.exec(h)' }],
      expect: [/^B10 /],
    },
    {
      id: 'K6',
      name: '/mcp 문이 머리를 손으로 자른다(Basic 도 토큰으로)',
      edits: [
        {
          file: 'src/auth/mcp-gate.ts',
          from: '    const token = bearerOf(raw);',
          to: "    const token = typeof raw === 'string' ? raw.slice(7) : null;",
        },
      ],
      expect: [/^A10 /, /^B10 /],
    },
    {
      id: 'K7',
      name: '짝짓기 확인이 머리를 안 읽는다',
      edits: [
        {
          file: 'src/auth/oauth/pair-api.ts',
          from: 'bearerOf(req.headers.authorization)',
          to: 'null',
        },
      ],
      expect: [/^A10 /, /^B10 /],
    },
  ],
} satisfies MutationBundle;
