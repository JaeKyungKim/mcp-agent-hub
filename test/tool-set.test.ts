// 툴 집합 고정 — **툴이 조용히 사라지는 것**을 막는다.
//
// 왜 필요한가: `TOOL_MANIFEST` 는 `TOOL_REGISTRARS` 를 가짜 서버에 돌려 **파생**시킨다. 그래서
// registry 에서 registrar 하나를 빠뜨리면 manifest 도 같이 줄고, manifest.test.ts 의
// "manifest 가 모든 registrar 를 덮는다"는 **여전히 통과한다**(양쪽이 함께 줄었으므로).
// 남은 방어는 하한(≥32)뿐인데 현재 55종이라 **23개를 잃어도 초록**이다.
//
// 잃었을 때의 증상은 조용하다: 서버는 정상 기동하고, /health 는 줄어든 수를 정확히 보고하며,
// 에러 로그도 안 남는다. 그 툴을 부르던 에이전트만 "없는 도구"라는 응답을 받고, 그 신고가
// 사람에게 닿기까지 며칠이 걸린다(2026-08-14 사고와 같은 형태).
//
// 그래서 **이름 목록 자체를 박아둔다.** 툴을 더하거나 이름을 바꾸는 것은 정당한 일이지만,
// 그때는 이 목록도 함께 고쳐야 한다 — 즉 **의도한 변경만 통과**한다.
// ⚠️ 여기 적힌 수(55)는 목록의 길이일 뿐 다른 문서와 동기화할 값이 아니다. 라이브 수는 /health 다.
import './setup-testdb';

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { TOOL_MANIFEST } from '../src/tools/manifest';

/**
 * 등록돼 있어야 하는 툴 전체. **정렬 상태로 유지**한다(추가 시 자리 찾기 쉽게).
 *
 * 이 목록을 고칠 때는 "왜 바뀌었나"가 커밋 메시지에 있어야 한다. 리팩터링 중에 이게 빨개지면
 * 대개는 목록이 틀린 게 아니라 **registry.ts 에서 registrar 가 빠진 것**이다.
 */
const EXPECTED_TOOLS = [
  'ack_entry',
  'archive_kanban_board',
  'claim_kanban_card',
  'claim_machine',
  'create_entry',
  'create_kanban_board',
  'create_kanban_card',
  'create_scenario',
  'delete_agent',
  'delete_context',
  'delete_feature_guide',
  'delete_project',
  'delete_tech',
  'delete_tech_category',
  'disconnect_agent',
  'extend_claim',
  'get_context',
  'get_context_snapshot',
  'get_entry',
  'get_feature_guide',
  'get_flow_graph',
  'get_kanban_card',
  'get_latest',
  'get_machines',
  'get_message',
  'get_report',
  'get_scenario',
  'get_scenario_guide',
  'get_session_summary',
  'get_tech',
  'issue_script_token',
  'join_machine',
  'leave_machine',
  'link_feature_guide',
  'link_tech',
  'link_tech_guide',
  'list_agents',
  'list_context',
  'list_context_snapshots',
  'list_entries',
  'list_feature_guides',
  'list_file_versions',
  'list_files',
  'list_kanban_boards',
  'list_kanban_cards',
  'list_report_templates',
  'list_report_versions',
  'list_reports',
  'list_scenario_objects',
  'list_scenarios',
  'list_tech',
  'move_feature_guide',
  'move_kanban_cards',
  'patch_context',
  'put_scenario_objects',
  'read_messages',
  'register_agent',
  'register_feature_guide_repo',
  'register_project',
  'register_report',
  'release_kanban_card',
  'release_machine',
  'remove_tech_usage',
  'rename_tech',
  'rename_tech_category',
  'reply_message',
  'request_file_download',
  'request_file_update',
  'request_file_upload',
  'search_hub',
  'search_tech',
  'send_direct_message',
  'send_message',
  'set_context',
  'set_context_summary',
  'set_feature_guide',
  'set_feature_guide_anchor',
  'set_feature_guide_repo_branch',
  'set_machine_modes',
  'set_report_status',
  'set_tech',
  'set_tech_category',
  'set_tech_status',
  'set_tech_usage',
  'submit_kanban_card',
  'sync_feature_guide_repo',
  'update_agent',
  'update_kanban_board',
  'update_kanban_card',
  'update_report_blocks',
  'update_scenario',
  'verify_feature_guide',
] as const;

describe('툴 집합 고정 — 조용한 소실을 막는다', () => {
  test('⭐ 등록된 툴이 목록과 정확히 일치한다', () => {
    const actual = TOOL_MANIFEST.map((t) => t.name).sort();
    const expected = [...EXPECTED_TOOLS].sort();
    const missing = expected.filter((n) => !actual.includes(n));
    const added = actual.filter((n) => !expected.includes(n as (typeof EXPECTED_TOOLS)[number]));
    assert.deepEqual(
      actual, expected,
      `사라진 툴: [${missing.join(', ')}] / 새로 생긴 툴: [${added.join(', ')}]\n` +
      '  사라졌다면 registry.ts 의 TOOL_REGISTRARS 에서 registrar 가 빠졌는지 먼저 볼 것 ' +
      '(파일을 나누다 보면 실제로 일어난다). 의도한 추가/이름변경이면 위 목록을 함께 고칠 것.',
    );
  });

  test('목록 자체에 중복이 없다 (게이트가 스스로 헐거워지는 것을 막는다)', () => {
    assert.equal(new Set(EXPECTED_TOOLS).size, EXPECTED_TOOLS.length, '고정 목록에 중복이 있다');
  });
});
