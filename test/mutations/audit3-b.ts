// 3차 코드 점검 묶음 B "거짓 초록 · 신원"(리포트 #2211 13 절 · 11-12) — 고친 판정을 하나씩 되돌린다. src/git 은 리포트 08 절의 "돌연변이 근거 0" 폴더였다.
//   M4 freshness 판정 불가(test/freshness-unknown.test.ts) — diff · ls-tree 실패 · merge-base 의 0 · 1 밖 · 모든 시간 초과 = unknown(reason) ·
//      배치는 rev-list 를 못 세면 diff 로 잰다 · 판정 불가는 캐시하지 않는다 · 상세 문구에 기준 브랜치 · 미러 꼬리를 안 붙인다.
//      F2 · F11 은 옛 동작 그대로("모두 있음" · 던질 때만 지움) · 나머지는 그 검사 하나를 뺀다.
//   M3 등록 신원(test/register-identity.test.ts · test/update-agent.test.ts) — 규칙 셋(기존 행 대조 · 역할 · 부모)의 판정 ·
//      없는 부모 거절(1단계) · 2단계(11-20) 거절(R10 ~ R13 — 거절을 안 함 · → default 도 거절 · 쓴 뒤에 거절 · 처음 행의 워크스페이스 이름이 샘) ·
//      → default 꼴만 세는 줄 · 쓰기 넷 = 트랜잭션 하나 · 부모 관문은 update_agent 와 같은 함수(G1 ~ G3 은 두 툴의 시험이 함께 잡는다).
//   대시보드(hub-ui/test/guide-freshness.test.tsx)는 JSX 라 이 실행기 밖 — 11-12 손으로 3/3(GuideProjectList 표에서 unknown 빼기 = 모르는
//      상태가 `?? 0` 초록 · FreshnessBadge 이름표 빼기 = 글자 그대로 · GuideTree 의 unknown 을 0 으로).
// 돌리기 = npm run mutate -- audit3-b
import type { MutationBundle } from './types';

const FRESH = 'src/git/freshness.ts';
const CACHE = 'src/git/freshness-cache.ts';
const VIEW = 'src/feature-guides/guide-view.ts';
const RULES = 'src/agents/register-identity.ts';
const REG = 'src/tools/register-agent.ts';

const T_FRESH = ['test/freshness-unknown.test.ts'];
const T_FRESH_ALL = ['test/freshness-unknown.test.ts', 'test/freshness-batch.test.ts'];
const T_REG = ['test/register-identity.test.ts'];
const T_GATE = ['test/register-identity.test.ts', 'test/update-agent.test.ts'];

export default {
  about:
    '3차 점검 묶음 B — freshness 판정 불가(git 실패 · 시간 초과 · 캐시) · 등록 신원 규칙(2단계 거절 · → default 세기) · 부모 관문 공유 · 등록 트랜잭션',
  tests: T_FRESH,
  mutations: [
    // ── M4 freshness 판정 불가 ──
    {
      id: 'F1',
      name: '단건이 diff 의 실패를 안 본다(옛 = 바뀐 파일 0 → fresh)',
      edits: [
        {
          file: FRESH,
          from: 'failureOf(presence.code, diffRes.code)',
          to: 'failureOf(presence.code)',
        },
      ],
      expect: [/단건 · 배치 모두 판정 불가\(git_failed\)/, /⭐ diff → /],
    },
    {
      id: 'F2',
      name: 'ls-tree 실패를 "모두 있음"으로(옛 동작 그대로)',
      edits: [
        { file: FRESH, from: '    code: r.code,\n', to: '    code: 0,\n' },
        {
          file: FRESH,
          from: '    isPresent: (path: string) => {\n',
          to: '    isPresent: (path: string) => {\n      if (r.code !== 0) return true;\n',
        },
      ],
      expect: [/앵커 = tip/, /앵커 뒤/, /⭐ ls-tree → /],
    },
    {
      id: 'F3',
      name: 'merge-base 의 0 · 1 밖을 이탈로(옛 = diverged)',
      edits: [
        {
          file: FRESH,
          from: '  return r.code === 0 || r.code === 1 ? null : failureOf(r.code);',
          to: '  return null;',
        },
      ],
      // ③ 의 저장소 시험(128)은 Windows git(2.53)에서만 이 갈래를 탄다 — 옛 git(Ubuntu 2.43)은 1 + error 줄이라 F3b 의 갈래 → 두 OS 공통 = ③-b(CI ubuntu 12-07)
      expect: [/③-b 옛 git 의 꼴/, /⭐ merge-base → /],
    },
    {
      id: 'F3b',
      name: '옛 git(2.43)의 1 + error 줄을 이탈로(객체가 빠진 미러 = 빨강)',
      edits: [{ file: FRESH, from: '  if (r.code === 1 && /^(?:error|fatal):/m.test(r.err)) return FRESHNESS_UNKNOWN_REASONS.gitFailed;\n', to: '' }],
      expect: [/옛 git 의 꼴/],
    },
    {
      id: 'F3c',
      name: 'stderr 가 있기만 하면 판정 불가로(warning 줄도 · 진짜 이탈이 회색)',
      edits: [{ file: FRESH, from: '/^(?:error|fatal):/m.test(r.err)', to: 'r.err !== \'\'' }],
      expect: [/옛 git 의 꼴/],
    },
    {
      id: 'F4',
      name: 'merge-base 1(진짜 이탈)까지 판정 불가로',
      edits: [
        {
          file: FRESH,
          from: '  return r.code === 0 || r.code === 1 ? null : failureOf(r.code);',
          to: '  return r.code === 0 ? null : failureOf(r.code);',
        },
      ],
      tests: T_FRESH_ALL,
      expect: [
        /진짜 이탈\(종료 1\)/,
        /drift · fresh · 이탈 · 앵커 없음/,
        /matches every freshness state/,
      ],
    },
    {
      id: 'F5',
      name: '배치가 ls-tree 의 실패를 안 본다',
      edits: [
        {
          file: FRESH,
          from: 'failureOf(pres.code, facts.diffCode)',
          to: 'failureOf(facts.diffCode)',
        },
      ],
      expect: [/앵커 = tip/],
    },
    {
      id: 'F6',
      name: '배치가 전체 diff 의 실패를 안 본다(옛 = fresh)',
      edits: [
        { file: FRESH, from: 'failureOf(pres.code, facts.diffCode)', to: 'failureOf(pres.code)' },
      ],
      expect: [/단건 · 배치 모두 판정 불가\(git_failed\)/, /⭐ diff → /],
    },
    {
      id: 'F7',
      name: '배치가 못 센 수(rev-list 실패)를 0 으로 읽어 diff 를 건너뛴다(옛 = fresh)',
      edits: [
        {
          file: FRESH,
          from: '    if (isAncestor && count !== 0) {',
          to: '    if (isAncestor && count && count > 0) {',
        },
      ],
      expect: [/rev-list 만 넘기면 diff 로 잰다/],
    },
    {
      id: 'F8',
      name: '시간 초과도 까닭이 git_failed',
      edits: [
        {
          file: FRESH,
          from: '  return bad.includes(GIT_TIMEOUT_CODE) ? FRESHNESS_UNKNOWN_REASONS.timeout : FRESHNESS_UNKNOWN_REASONS.gitFailed;',
          to: '  return FRESHNESS_UNKNOWN_REASONS.gitFailed;',
        },
      ],
      expect: [/⭐ diff → /, /⭐ merge-base → /, /시간 초과가 풀리면/],
    },
    {
      id: 'F9',
      name: '앵커 확인(cat-file)의 시간 초과를 "앵커 없음"으로(옛 = bad_anchor)',
      edits: [
        {
          file: FRESH,
          from: "  return r.code === GIT_TIMEOUT_CODE ? 'timeout' : 'absent';",
          to: "  return 'absent';",
        },
      ],
      expect: [/cat-file\(앵커 있나\)/],
    },
    {
      id: 'F10',
      name: '저장소 확인(rev-parse --git-dir)의 시간 초과를 "저장소 아님"으로(옛 = no_repo)',
      edits: [
        {
          file: FRESH,
          from: "  if (r.code === GIT_TIMEOUT_CODE) return { kind: 'timeout' };\n",
          to: '',
        },
      ],
      expect: [/rev-parse --git-dir/],
    },
    {
      id: 'F11',
      name: 'tip(rev-parse --short)의 시간 초과를 안 본다(옛 = 빈 head 로 계속)',
      edits: [
        {
          file: FRESH,
          from: "  if (h.code === GIT_TIMEOUT_CODE) return { kind: 'timeout' };\n",
          to: '',
        },
      ],
      expect: [/rev-parse --short/],
    },
    {
      id: 'F12',
      name: '캐시가 판정 불가를 담아 둔다(옛 = 던질 때만 지움)',
      edits: [
        {
          file: CACHE,
          from: '  p.then((v) => {\n    if (hasUnknown(v)) drop();\n  }, drop);',
          to: '  p.catch(drop);',
        },
      ],
      expect: [/객체를 되돌리면 tip 이 같아도/, /시간 초과가 풀리면/],
    },
    {
      id: 'F13',
      name: '판정 불가 상세에도 기준 브랜치 · 미러 꼬리를 붙인다',
      edits: [{ file: VIEW, from: ' && fresh.state !== FRESHNESS_UNKNOWN;', to: ';' }],
      expect: [/기준 브랜치 · 미러 꼬리를 안 붙인다/],
    },
    // ── M3 등록 신원(1단계 판정 · 2단계 거절) ──
    {
      id: 'R1',
      name: '기존 행과 workspace · project · laptop 이 달라도 안 본다(거절도 없다)',
      edits: [
        {
          file: RULES,
          from: "    if (fields.length) out.push({ rule: 'identity_mismatch', fields });\n",
          to: '',
        },
      ],
      tests: T_REG,
      expect: [/identity_mismatch = agent_id_conflict/, /기존 행 대조/],
    },
    {
      id: 'R2',
      name: 'laptop 만 다른 것을 안 본다',
      edits: [
        {
          file: RULES,
          from: "      existing.laptop !== input.laptop ? 'laptop' : '',\n",
          to: "      '',\n",
        },
      ],
      tests: T_REG,
      expect: [/기존 행 대조/],
    },
    {
      id: 'R3',
      name: '기존 행의 role 을 바꿔도 안 본다(파생 역할 자식이 부모 ID 로 떨어진 꼴 · 거절도 세기도 없다)',
      edits: [
        {
          file: RULES,
          from: "    if ((existing.role ?? 'default') !== input.role) out.push({ rule: 'role_changed' });\n",
          to: '',
        },
      ],
      tests: T_REG,
      expect: [/role_change_not_allowed/, /→ default\)은 세기만/, /기존 행 대조/],
    },
    {
      id: 'R4',
      name: '부모 규칙을 안 본다(등록이 부모 규칙을 거절하지 않는다)',
      edits: [{ file: RULES, from: '  if (parent) out.push({ rule: parent.code });\n', to: '' }],
      tests: T_REG,
      expect: [/다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클/, /기존 행 대조/],
    },
    {
      id: 'R5',
      name: '등록이 부모를 안 본다(옛 = 부모 관문이 update_agent 에만)',
      edits: [
        {
          file: REG,
          from: '      const parent = parent_agent_id !== undefined ? parentProblem(agentId, workspace, parent_agent_id) : null;',
          to: '      const parent = null as ReturnType<typeof parentProblem>;',
        },
      ],
      tests: T_REG,
      expect: [
        /다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클/,
        /없는 부모 → parent_not_found/,
      ],
    },
    {
      id: 'R6',
      name: '없는 부모를 거절하지 않고 쓰기로 간다(옛 = FK 원문 오류 · 11-20 부터 거절은 registerIdentityRefusal 한 길)',
      edits: [
        {
          file: RULES,
          from: "    if (v.rule === 'role_changed' && input.role === 'default') continue;\n",
          to: "    if (v.rule === 'role_changed' && input.role === 'default') continue;\n    if (v.rule === 'parent_not_found') continue;\n",
        },
      ],
      tests: T_REG,
      expect: [/없는 부모 → parent_not_found/],
    },
    {
      id: 'R7',
      name: '쓰기 넷이 각각 auto-commit(옛 — 중간 실패가 앞 행을 남긴다)',
      edits: [
        { file: REG, from: '      db.transaction((tx) => {', to: '      ((tx: typeof db) => {' },
        { file: REG, from: "      }, { behavior: 'immediate' });", to: '      })(db);' },
      ],
      tests: T_REG,
      expect: [/마지막 쓰기\(flow_node\)가 실패하면/],
    },
    {
      id: 'R8',
      name: '어긴 규칙을 로그로 안 찍는다',
      edits: [
        {
          file: REG,
          from: '      for (const v of violations) {',
          to: '      for (const v of [] as typeof violations) {',
        },
      ],
      tests: T_REG,
      expect: [/→ default\)은 세기만/],
    },
    {
      id: 'R9',
      name: '자기 자신 검사가 없다(새 등록의 자기 ID 부모가 "없음"으로 거절된다)',
      edits: [
        {
          file: RULES,
          from: "  if (a.parentId === a.childId)\n    return { code: 'parent_cycle_detected', message: tr`자기 자신을 parent로 지정할 수 없습니다.` };\n",
          to: '',
        },
      ],
      tests: T_REG,
      expect: [/다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클/, /부모 순서/],
    },
    {
      id: 'R10',
      name: '2단계 거절을 안 한다(1단계처럼 세기만 — 덮어쓰기 · 부모 박힘이 돌아온다)',
      edits: [{ file: REG, from: '      if (refused) return identityRefusal(refused, agentId, existingAgent, identity.role, parent);', to: '' }],
      tests: T_REG,
      expect: [/role_change_not_allowed/, /identity_mismatch = agent_id_conflict/, /다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클/],
    },
    {
      id: 'R11',
      name: 'role 을 뺀 다시 등록(→ default)도 거절한다(부모 없는 비기본 role 에이전트의 다시 등록이 깨진다)',
      edits: [{ file: RULES, from: "    if (v.rule === 'role_changed' && input.role === 'default') continue;\n", to: '' }],
      tests: T_REG,
      expect: [/→ default\)은 세기만/, /거절할 규칙/],
    },
    {
      id: 'R12',
      name: '거절을 쓰기 뒤로 미룬다(행을 덮은 다음 오류 — 1단계의 덮어쓰기가 돌아온다)',
      edits: [
        { file: REG, from: '      if (refused) return identityRefusal(refused, agentId, existingAgent, identity.role, parent);', to: '' },
        { file: REG, from: '      return ok({\n        agent_id: agentId,', to: '      if (refused) return identityRefusal(refused, agentId, existingAgent, identity.role, parent);\n      return ok({\n        agent_id: agentId,' },
      ],
      tests: T_REG,
      expect: [/부모 행 · 세션 그대로/, /아무것도 안 씀/],
    },
    {
      id: 'R13',
      name: '하이픈 겹침 거절이 처음 행의 워크스페이스 이름을 싣는다',
      edits: [{ file: REG, from: '      { agent_id: agentId, rule: v.rule, fields },', to: '      { agent_id: agentId, rule: v.rule, fields, row_ws: existing?.workspaceId },' }],
      tests: T_REG,
      expect: [/identity_mismatch = agent_id_conflict/],
    },
    // ── 부모 관문 = update_agent 와 같은 함수(두 툴의 시험이 함께 잡는다) ──
    {
      id: 'G1',
      name: '부모 관문이 다른 워크스페이스를 안 본다',
      edits: [
        {
          file: RULES,
          from: '  if (a.parentRow.workspaceId !== a.childWorkspaceId) {',
          to: '  if (false) {',
        },
      ],
      tests: T_GATE,
      expect: [
        /다른 워크스페이스의 부모 → parent_workspace_mismatch/,
        /같은 부모를 update_agent 는 예전처럼 422/,
      ],
    },
    {
      id: 'G2',
      name: '부모 관문이 지운 부모를 안 본다',
      edits: [
        {
          file: RULES,
          from: "  if (a.parentRow.status === 'deleted')\n    return {",
          to: '  if (false)\n    return {',
        },
      ],
      tests: T_GATE,
      expect: [
        /삭제된 에이전트를 부모로 → parent_deleted/,
        /같은 부모를 update_agent 는 예전처럼 422/,
      ],
    },
    {
      id: 'G3',
      name: '부모 관문이 사슬 사이클을 안 본다',
      edits: [{ file: RULES, from: '  if (a.chainHasChild()) {', to: '  if (false) {' }],
      tests: T_GATE,
      expect: [/조상 사슬 사이클/, /같은 부모를 update_agent 는 예전처럼 422/],
    },
  ],
} satisfies MutationBundle;
