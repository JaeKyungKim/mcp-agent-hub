// 옛 고장 주입 매트릭스(scripts/verify-guards.ts · 2026-08 ~ 10-23)를 실행기 묶음으로 옮긴 것 — 리포트 #2211 하 8.2 · 11-13 묶음 G1.
//   옛 실행기는 셸 + 셸 timeout(test/mutations/CLAUDE.md 가 금지한 꼴) · 개발 폴더 절대 경로 · 일지 없음이라 걷고, 주입 31 을 뜻 그대로 옮겼다
//   (id = 옛 F 번호 · 시험 = 옛 tests · 글은 그 파일에서 기계로 읽어 옮겼다 · F1 만 지금 코드의 같은 자리 — 전체 치환이 replaceLiteral 로 옮겨 갔다).
//   ① F1 ~ F16 컨텍스트 쓰기(patch_context · set · delete · 값 계약 · 스냅샷) ② F17 ~ F25 · F31 싼 변경 토큰(write_gen 트리거 · 선검사 · 조기 반환 ·
//   태그 · fail-open) ③ F26 ~ F30 변경 감시(change-watch). 옛 실행기의 "크래시 = 무효" 판정은 expect(그 돌연변이가 깨야 할 시험 이름)로 대신한다.
//   옮겨 처음 돌리자 F6(행수 사후조건)만 놓쳤다 — 옛 실행기는 기준선의 실패 이름 집합이 달라진 것을 "검출"로 셌고, 실은 그 가지를 밟는
//   시험이 없었다 → test/context-patch.test.ts 에 0행 시험(임시 트리거로 UPDATE 를 건너뛰게)을 더해 31/31.
// 돌리기 = npm run mutate -- verify-guards(⛔ npm test 와 함께 돌리지 않는다 — 소스를 고친다)
import type { MutationBundle } from './types';

export default {
  about:
    '옛 verify-guards 31 — 컨텍스트 쓰기 · 싼 변경 토큰 · 변경 감시의 가드(리포트 #2211 하 8.2 · 11-13 옮김)',
  tests: ['test/context-patch.test.ts'],
  mutations: [
    // ── ① 컨텍스트 쓰기(patch_context 재도입 때 만든 원본) ──
    {
      id: 'F1',
      name: '전체 치환(split/join)',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'const after = replaceLiteral(before, old_text, new_text);',
          to: 'const after = before.replace(old_text, new_text);',
        },
      ],
      tests: ['test/context-patch.test.ts'],
      expect: [/3곳이면 3곳 전부 바뀐다/],
    },
    {
      id: 'F2',
      name: 'expected_count 검사',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'if (occurrences !== expected_count) {',
          to: 'if (false) {',
        },
      ],
      tests: ['test/context-patch.test.ts', 'test/context-patch-caller.test.ts'],
      expect: [/창 안의 수로 부르면 거부되고/],
    },
    {
      id: 'F3',
      name: 'patch_noop',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'if (old_text === new_text) {',
          to: 'if (false) {',
        },
      ],
      tests: ['test/context-patch.test.ts', 'test/context-patch-caller.test.ts'],
      expect: [/모든 거부 응답이 다음 행동을 담고 있다/],
    },
    {
      id: 'F4',
      name: '값 계약(patch)',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'const violation = valueContractViolation(after);\n        if (violation) {',
          to: 'const violation = valueContractViolation(after);\n        if (false) {',
        },
      ],
      tests: ['test/context-patch.test.ts', 'test/context-patch-caller.test.ts'],
      expect: [/모든 거부 응답이 다음 행동을 담고 있다/],
    },
    {
      id: 'F5',
      name: 'JSON 보존(json_broken)',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'if (isJson(before) && !isJson(after)) {',
          to: 'if (false) {',
        },
      ],
      tests: ['test/context-patch.test.ts', 'test/context-patch-caller.test.ts'],
      expect: [/모든 거부 응답이 다음 행동을 담고 있다/],
    },
    {
      id: 'F6',
      name: '행수 사후조건',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'if (res.changes !== 1) throw new PostconditionFailed(`rows_affected_${res.changes}`);',
          to: 'void res;',
        },
      ],
      tests: ['test/context-patch.test.ts'],
      expect: [/정확히 한 행에 반영되지 않으면/],
    },
    {
      id: 'F7',
      name: '워크스페이스 필터(읽기)',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: '.where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))\n          .get();',
          to: '.where(eq(sharedContext.key, key))\n          .get();',
        },
      ],
      tests: ['test/context-patch.test.ts'],
      expect: [/V10d 워크스페이스 격리/],
    },
    {
      id: 'F8',
      name: '스냅샷 reason',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: "captureSnapshot(workspace, key, 'patch_context');",
          to: "captureSnapshot(workspace, key, 'set_context');",
        },
      ],
      tests: ['test/context-patch.test.ts'],
      expect: [/V8 {2}치환에 성공하면 직전 값이 스냅샷되고/],
    },
    {
      id: 'F9',
      name: 'owner_id 보존(patch)',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: '.set({ value: after, updatedAt: now })',
          to: '.set({ value: after, updatedAt: now, ownerId: owner_id })',
        },
      ],
      tests: ['test/context-patch.test.ts'],
      expect: [/summary와 owner_id는 보존된다/],
    },
    {
      id: 'F10',
      name: 'immediate 트랜잭션(patch)',
      edits: [
        { file: 'src/tools/patch-context.ts', from: "}, { behavior: 'immediate' });", to: '});' },
      ],
      tests: ['test/context-write-busy.test.ts'],
      expect: [/patch_context — 락이 잡혀 있으면 busy_timeout/],
    },
    {
      id: 'F11',
      name: 'immediate 트랜잭션(set)',
      edits: [
        { file: 'src/tools/set-context.ts', from: "}, { behavior: 'immediate' });", to: '});' },
      ],
      tests: ['test/context-write-busy.test.ts'],
      expect: [/set_context — 락이 잡혀 있으면 busy_timeout/],
    },
    {
      id: 'F12',
      name: 'immediate 트랜잭션(delete)',
      edits: [
        { file: 'src/tools/delete-context.ts', from: "}, { behavior: 'immediate' });", to: '});' },
      ],
      tests: ['test/context-write-busy.test.ts'],
      expect: [/delete_context — 락이 잡혀 있으면 busy_timeout/],
    },
    {
      id: 'F13',
      name: '값 계약 순수함수',
      edits: [
        {
          file: 'src/context/value-contract.ts',
          from: "if (!t.startsWith('{')) return null;",
          to: 'return null;',
        },
      ],
      tests: ['test/context.test.ts', 'test/context-patch.test.ts'],
      expect: [/치환이 JSON 구조를 깨뜨리면 거부된다/],
    },
    {
      id: 'F14',
      name: '스냅샷 보관 자체',
      edits: [
        { file: 'src/context/snapshots.ts', from: 'if (!prev) return false;', to: 'return false;' },
      ],
      tests: ['test/context-views.test.ts', 'test/context-patch.test.ts'],
      expect: [/키 이름과 겹치는 토큰도 선언한 개수대로 바꾼다/],
    },
    {
      id: 'F15',
      name: '스냅샷 키당 상한',
      edits: [
        {
          file: 'src/context/snapshots.ts',
          from: '.run(workspace, key, workspace, key, SNAPSHOT_KEEP);',
          to: '.run(workspace, key, workspace, key, 999);',
        },
      ],
      tests: ['test/context-views.test.ts'],
      expect: [/키당 최근 5개만 유지된다/],
    },
    {
      id: 'F16',
      name: 'summary 보존(set)',
      edits: [
        {
          file: 'src/tools/set-context.ts',
          from: 'const nextSummary = summary ?? existing.summary;',
          to: 'const nextSummary = summary ?? null;',
        },
      ],
      tests: ['test/context.test.ts', 'test/context-views.test.ts', 'test/context-patch.test.ts'],
      expect: [/summary 없이 값만 갱신하면 이전 요약이 유지된다/],
    },
    // ── ② 싼 변경 토큰 — 회귀가 상태 코드로 안 드러난다(선검사를 지워도 본문 해시가 304 를 만든다) · 잡는 것은 test/change-token.test.ts 의 준비된 SQL 기록 ──
    {
      id: 'F17',
      name: '트리거(targets UPDATE)',
      edits: [
        {
          file: 'drizzle/0025_write_gen.sql',
          from: 'AFTER UPDATE ON `message_targets` BEGIN',
          to: 'AFTER UPDATE ON `message_targets` WHEN 0 BEGIN',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/message_targets — INSERT·UPDATE·DELETE 가/],
    },
    {
      id: 'F18',
      name: '선검사 자체(conversations)',
      edits: [
        {
          file: 'src/api/routes/agents.ts',
          // 11-14 #2211 뼈대-3 ⓑ — 표에서 agents 를 빼고 identity 에 워크스페이스(한 줄 꼴) · 같은 자리
          from: "      if (notModified(req, reply, `conversations:${req.params.id}:${agent.workspaceId}:${n}`, ['messages', 'message_targets'])) {\n        return '';\n      }",
          to: '      void 0;',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/\/agents\/ctw-p-a\/conversations — 304 경로에/],
    },
    {
      id: 'F19',
      name: '조기 반환(본문 생략)',
      edits: [
        {
          file: 'src/api/routes/agents.ts',
          from: "`, ['messages', 'message_targets'])) {\n        return '';\n      }",
          to: "`, ['messages', 'message_targets'])) {\n        void 0;\n      }",
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/\/agents\/ctw-p-a\/conversations — 304 경로에/],
    },
    {
      id: 'F20',
      name: '훅의 태그 존중',
      edits: [
        {
          file: 'src/api/index.ts',
          from: "      if (typeof reply.getHeader('etag') !== 'string') {",
          to: '      if (true) {',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/\/workspaces — 304 경로에 \[workspaces\] 조회가 0/],
    },
    {
      id: 'F21',
      name: 'identity 에 limit',
      edits: [
        {
          file: 'src/api/routes/agents.ts',
          from: '`conversations:${req.params.id}:${agent.workspaceId}:${n}`', // 11-14 #2211 뼈대-3 ⓑ — identity 에 워크스페이스가 더해진 같은 자리
          to: '`conversations:${req.params.id}:${agent.workspaceId}`',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/limit 이 identity 에 들어간다/],
    },
    {
      id: 'F22',
      name: 'fail-open(행 부재)',
      edits: [
        {
          file: 'src/api/change-token.ts',
          from: '      return null;\n    }\n    out.push([t, gen]);',
          to: '      out.push([t, 0]);\n      continue;\n    }\n    out.push([t, gen]);',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/write_gen 행이 없으면 readGenerations 가 null/],
    },
    {
      id: 'F23',
      name: '표별 gen(전역 아님)',
      edits: [
        {
          file: 'src/api/change-token.ts',
          from: '  const gens = readGenerations(tables);',
          to: '  const gens = readGenerations(WATCHED_TABLES);',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/무관한 표의 쓰기로는 깨지지 않는다/],
    },
    {
      id: 'F24',
      name: '304 의 content-type 제거',
      edits: [
        {
          file: 'src/api/index.ts',
          from: "    reply.removeHeader('content-type');",
          to: '    void 0;',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/\/workspaces — 200 에 태그가 붙고, 되돌려 보내면 304/],
    },
    {
      id: 'F25',
      name: 'fail-open(표 부재)',
      edits: [
        {
          file: 'src/api/change-token.ts',
          from: '    return null;\n  }\n  return new Map(rows',
          to: '    throw e;\n  }\n  return new Map(rows',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/write_gen 표 \*\*자체가\*\* 없어도 500 이 아니다/],
    },
    {
      id: 'F31',
      name: '0035 트리거(판 UPDATE)',
      edits: [
        {
          file: 'drizzle/0035_write_gen_dashboard_lists.sql',
          from: 'AFTER UPDATE ON `hub_file_versions` BEGIN',
          to: 'AFTER UPDATE ON `hub_file_versions` WHEN 0 BEGIN',
        },
      ],
      tests: ['test/change-token.test.ts'],
      expect: [/hub_file_versions — INSERT·UPDATE·DELETE/],
    },
    // ── ③ 변경 감시 — 안 깨워도 화면은 60초 안전망으로 갱신된다(회귀가 눈에 안 띈다) ──
    {
      id: 'F26',
      name: '변화 감지(diff)',
      edits: [
        {
          file: 'src/sse/change-watch.ts',
          from: '    if (last.get(table) !== gen) changed.push(table);',
          to: '    void table; void gen;',
        },
      ],
      tests: ['test/change-watch.test.ts'],
      expect: [/② 쓰기가 있으면 그 표 이름만/],
    },
    {
      id: 'F27',
      name: '첫 눈금 기준선',
      edits: [
        {
          file: 'src/sse/change-watch.ts',
          from: '  if (last === null) {\n    last = now;\n    return [];\n  }',
          to: '  if (last === null) last = new Map();',
        },
      ],
      tests: ['test/change-watch.test.ts'],
      expect: [/① 첫 눈금은 기준선만 잡고/],
    },
    {
      id: 'F28',
      name: '모니터 0 이면 정지',
      edits: [
        {
          file: 'src/sse/change-watch.ts',
          from: '    stopChangeWatch();\n    return 0;',
          to: '    return 0;',
        },
      ],
      tests: ['test/change-watch.test.ts'],
      expect: [/④ 모니터가 0이면 눈금이 감시를 멈춘다/],
    },
    {
      id: 'F29',
      name: '감시자 부분 읽기',
      edits: [
        {
          file: 'src/api/change-token.ts',
          from: '    if (gen === undefined) warnMissing(t);\n    else out.push([t, gen]);',
          to: '    if (gen === undefined) {\n      warnMissing(t);\n      return null;\n    }\n    out.push([t, gen]);',
        },
      ],
      tests: ['test/change-watch.test.ts'],
      expect: [/⑥ 0035 의 행이 없어도/],
    },
    {
      id: 'F30',
      name: '기준선 = 시작 순간',
      edits: [
        {
          file: 'src/sse/change-watch.ts',
          from: '  last = null;\n  pollChanges();',
          to: '  last = null;',
        },
      ],
      tests: ['test/change-watch.test.ts'],
      expect: [/⑧ 모니터 0 → 1 직후\(첫 눈금 전\)의 쓰기도 이벤트가 나간다/],
    },
  ],
} satisfies MutationBundle;
