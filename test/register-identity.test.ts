// register_agent 신원 규칙(리포트 #2211 M3) — 1단계(11-12) = 세기만 → 2단계(11-20 · 소유자 "권고대로") = 거절.
//
// ID 는 `{workspace}-{project}-{laptop}`(+ 파생 역할 접미)을 하이픈으로 잇기만 하고, 그 ID 가 있으면 등록은 대조 없이 덮었다 · 부모 관문은
// update_agent 에만 있었다 · 쓰기 넷이 각각 auto-commit 이었다. 1단계는 어긴 규칙마다 로그 한 줄(`code=agents.register_identity`)로
// 셌다(8일 · 등록 12번 · 어김 0). 2단계는 같은 판정으로 **아무것도 쓰기 전에 거절**한다 — 세기만 남는 것은 role 을 뺀 다시 등록(→ default).
//   ① 파생 역할 자식이 parent 없이 다시 등록 → 부모 ID 로 떨어진다 → role_change_not_allowed(부모 행 · 세션 그대로) /
//      role 을 뺀 다시 등록(→ default)은 role_changed 한 줄 · 등록은 그대로
//   ② (x-y, z, a) 뒤 (x, y-z, a) → 같은 ID → agent_id_conflict(fields=workspace,project) · 다른 워크스페이스 이름 0 · 아무것도 안 씀
//   ③ 다른 워크스페이스 부모 · 지운 부모 · 자기 자신 · 사이클 → update_agent 와 같은 코드 · 글로 거절 / update_agent 는 예전처럼 422
//   ④ 없는 부모 → parent_not_found(update_agent 와 같은 코드 · 글) · 아무 행도 안 남는다(옛 = FK 원문 오류 + 워크스페이스 · 프로젝트 행) ·
//      지운 ID 의 agent_deleted 도 아무것도 쓰기 전에
//   ⑤ 쓰기 넷 = immediate 트랜잭션 하나 — 마지막 쓰기(flow_node)가 실패하면 앞의 행도 없다(옛 = 워크스페이스 · 프로젝트 · 에이전트가 남았다)
//   ⑥ 대조군 — 새 등록 · 같은 인자 다시 등록 · 부모 있는 파생 역할과 그 다시 등록 · role_desc 만 바꿈은 줄 0
//   ⑦ 판정 함수(순수 · src/agents/register-identity.ts) — 규칙 · 칸 이름 · 부모 순서
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';

import { db, sqlite } from '../src/db';
import { agents, flowNodes, projects, workspaces } from '../src/db/schema';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerUpdateAgent } from '../src/tools/update-agent';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { setLogSinksForTest } from '../src/util/log';
import {
  REGISTER_IDENTITY_RULES,
  judgeParent,
  registerIdentityRefusal,
  registerIdentityViolations,
  type ParentRowLite,
} from '../src/agents/register-identity';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerUpdateAgent, registerDeleteAgent]);

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const RESPONSE_KEYS = [
  'agent_id',
  'session_id',
  'workspace',
  'project',
  'role',
  'registered_at',
].sort();
const rowOf = (id: string) => db.select().from(agents).where(eq(agents.id, id)).get();
const wsRow = (id: string) => db.select().from(workspaces).where(eq(workspaces.id, id)).get();
const projRow = (id: string) => db.select().from(projects).where(eq(projects.id, id)).get();
const nodeCount = (agentId: string) =>
  db.select().from(flowNodes).where(eq(flowNodes.agentId, agentId)).all().length;

/** register_agent 를 부르고 그동안 찍힌 신원 규칙 줄을 함께 돌려준다(다른 줄은 거른다). */
async function reg(
  args: Record<string, unknown>,
): Promise<{ r: Record<string, unknown>; lines: string[] }> {
  const all: string[] = [];
  const restore = setLogSinksForTest({
    out: (l) => void all.push(l),
    err: (l) => void all.push(l),
  });
  try {
    const r = await call('register_agent', { role: 'default', ...args }); // 툴 스키마의 기본값(zod) — 하네스는 스키마를 안 지난다
    return { r, lines: all.filter((l) => l.includes('code=agents.register_identity')) };
  } finally {
    restore();
  }
}
/** 성공 응답이 예전 꼴 그대로인가 — 칸 여섯 · 값은 인자 그대로 */
function assertOldResponse(
  r: Record<string, unknown>,
  want: { agent_id: string; workspace: string; project: string; role: string },
) {
  assert.equal(r.error, undefined, `거절했다: ${JSON.stringify(r)}`);
  assert.deepEqual(Object.keys(r).sort(), RESPONSE_KEYS, `응답 칸: ${JSON.stringify(r)}`);
  for (const [k, v] of Object.entries(want)) assert.equal(r[k], v, `응답 ${k}`);
}
function assertOneLine(lines: string[], rule: string, agent: string, ws: string): string {
  assert.equal(lines.length, 1, `규칙 줄 하나 — ${lines.join(' | ') || '(없음)'}`);
  const l = lines[0];
  assert.ok(l.includes(`rule=${rule} `), `rule=${rule}: ${l}`);
  assert.ok(l.includes(`agent=${agent} `), `agent=${agent}: ${l}`);
  assert.ok(l.includes(`ws=${ws}`), `ws=${ws}: ${l}`);
  assert.ok(l.startsWith('[register_agent] '), l);
  assert.ok(l.endsWith(' · code=agents.register_identity'), `경고 줄(code=): ${l}`);
  return l;
}

describe('① 파생 역할 자식이 parent 를 빠뜨리면 부모 ID 로 떨어진다 — 2단계 = 거절', () => {
  test('⭐ role_changed(→ 비기본 role) = role_change_not_allowed · 부모 행 · 세션 그대로 · 줄 0', async () => {
    const p = await reg({ workspace: 'm3a', project: 'proj', laptop: 'a' });
    assert.equal(p.r.agent_id, 'm3a-proj-a');
    const c = await reg({
      workspace: 'm3a',
      project: 'proj',
      laptop: 'a',
      role: 'reviewer',
      parent_agent_id: 'm3a-proj-a',
    });
    assert.equal(c.r.agent_id, 'm3a-proj-a-reviewer');
    assert.deepEqual(c.lines, [], '정상 파생 역할은 줄 0');
    const before = rowOf('m3a-proj-a')!;

    const fell = await reg({ workspace: 'm3a', project: 'proj', laptop: 'a', role: 'reviewer' }); // parent 를 빠뜨림
    assert.equal(fell.r.error, 'role_change_not_allowed', JSON.stringify(fell.r));
    assert.equal(fell.r.rule, 'role_changed');
    assert.equal(fell.r.agent_id, 'm3a-proj-a');
    assert.equal(fell.r.role, 'default');
    assert.equal(fell.r.requested_role, 'reviewer');
    assert.match(String(fell.r.message), /parent_agent_id 를 함께 주세요/);
    assert.deepEqual(fell.lines, [], '거절한 등록은 세는 줄이 아니라 툴 오류 줄로 센다');
    const after = rowOf('m3a-proj-a')!;
    assert.equal(after.role, 'default', '부모의 역할을 덮지 않는다');
    assert.equal(after.sessionId, before.sessionId, '부모의 세션을 덮지 않는다');

    // 대조 — 안내대로 부모를 주면 ID 에 역할이 붙어 새 ID 다(거절 아님)
    const other = await reg({ workspace: 'm3a', project: 'proj', laptop: 'a', role: 'writer', parent_agent_id: 'm3a-proj-a' });
    assert.equal(other.r.agent_id, 'm3a-proj-a-writer');
    assert.equal(other.r.error, undefined, JSON.stringify(other.r));
  });

  test('⭐ role 을 뺀 다시 등록(→ default)은 세기만 — role_changed 한 줄 · 등록은 그대로', async () => {
    const first = await reg({ workspace: 'm3a', project: 'proj', laptop: 'solo', role: 'rev' }); // 부모 없는 비기본 role(라이브에 흔한 꼴)
    assert.equal(first.r.agent_id, 'm3a-proj-solo');
    assert.deepEqual(first.lines, []);
    // 비기본 → 다른 비기본도 거절(role 은 update_agent 에서도 못 바꾼다)
    const swap = await reg({ workspace: 'm3a', project: 'proj', laptop: 'solo', role: 'writer' });
    assert.equal(swap.r.error, 'role_change_not_allowed', JSON.stringify(swap.r));
    assert.equal(swap.r.role, 'rev');
    assert.equal(rowOf('m3a-proj-solo')!.role, 'rev');
    const again = await reg({ workspace: 'm3a', project: 'proj', laptop: 'solo' }); // role 을 뺐다
    assertOldResponse(again.r, {
      agent_id: 'm3a-proj-solo',
      workspace: 'm3a',
      project: 'proj',
      role: 'default',
    });
    const l = assertOneLine(again.lines, 'role_changed', 'm3a-proj-solo', 'm3a');
    assert.ok(l.includes('role="rev"->"default" parent=-'), l);
    assert.ok(l.includes('세기만 — 등록은 그대로 됐다'), l);
    assert.equal(rowOf('m3a-proj-solo')!.role, 'default');
    // 옛 role 로 다시 돌아가는 것은 default → 비기본 바꿈이라 거절
    const back = await reg({ workspace: 'm3a', project: 'proj', laptop: 'solo', role: 'rev' });
    assert.equal(back.r.error, 'role_change_not_allowed', JSON.stringify(back.r));
  });
});

describe('② 하이픈 겹침 — (x-y, z, a) 뒤 (x, y-z, a)', () => {
  test('⭐ identity_mismatch = agent_id_conflict(fields=workspace,project) · 다른 워크스페이스 이름 0 · 아무것도 안 씀', async () => {
    const first = await reg({ workspace: 'm3w-q', project: 'r', laptop: 'a' });
    assert.equal(first.r.agent_id, 'm3w-q-r-a');
    assert.deepEqual(first.lines, []);
    const before = rowOf('m3w-q-r-a')!;
    const second = await reg({ workspace: 'm3w', project: 'q-r', laptop: 'a' });
    assert.equal(second.r.error, 'agent_id_conflict', JSON.stringify(second.r));
    assert.equal(second.r.rule, 'identity_mismatch');
    assert.deepEqual(second.r.fields, ['workspace', 'project']);
    // 에이전트 ID 자체(m3w-q-r-a)는 처음 워크스페이스 이름을 품는다 — 그것을 뺀 나머지에 이름(m3w-q)이 없어야 한다
    const shown = JSON.stringify(second.r).split('m3w-q-r-a').join('<id>');
    assert.ok(!shown.includes('m3w-q'), `다른 워크스페이스 이름이 실렸다: ${shown}`);
    assert.deepEqual(second.lines, [], '거절한 등록은 세는 줄이 아니라 툴 오류 줄로 센다');
    assert.equal(wsRow('m3w'), undefined, '새 워크스페이스 행이 남았다');
    assert.equal(projRow('q-r'), undefined, '새 프로젝트 행이 남았다');
    const after = rowOf('m3w-q-r-a')!;
    assert.equal(after.workspaceId, 'm3w-q', '행의 워크스페이스는 처음 것 그대로');
    assert.equal(after.sessionId, before.sessionId, '처음 에이전트의 세션을 덮지 않는다');
  });
});

/** 거절 — 코드 · 글이 update_agent 의 부모 검사와 같고 · 줄 0 · 그 ID 의 행이 생기지 않았다(있던 행이면 부모 그대로) */
function assertParentRefused(
  x: { r: Record<string, unknown>; lines: string[] },
  code: string,
  message: RegExp,
  agentId: string,
  parentBefore: string | null | undefined,
) {
  assert.equal(x.r.error, code, JSON.stringify(x.r));
  assert.match(String(x.r.message), message);
  assert.deepEqual(x.lines, [], '거절한 등록은 세는 줄이 아니라 툴 오류 줄로 센다');
  assert.equal(rowOf(agentId)?.parentAgentId, parentBefore, '부모 칸이 바뀌었다(또는 행이 생겼다)');
}

describe('③ 부모 규칙 — 등록도 거절(update_agent 와 같은 코드 · 글) / update_agent 는 예전처럼 422', () => {
  test('⭐ 다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클 — 거절 · 아무것도 안 씀', async () => {
    assert.equal(
      (await reg({ workspace: 'm3p', project: 'm3p-p', laptop: 'root' })).r.agent_id,
      'm3p-m3p-p-root',
    );
    assert.equal(
      (await reg({ workspace: 'm3p-other', project: 'm3po-p', laptop: 'a' })).r.agent_id,
      'm3p-other-m3po-p-a',
    );
    assert.equal(
      (await reg({ workspace: 'm3p', project: 'm3p-p', laptop: 'gone' })).r.agent_id,
      'm3p-m3p-p-gone',
    );
    const d = await call('delete_agent', { agent_id: 'm3p-m3p-p-gone' });
    assert.equal(rowOf('m3p-m3p-p-gone')?.status, 'deleted', JSON.stringify(d));

    const cross = await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'c1',
      role: 'rev',
      parent_agent_id: 'm3p-other-m3po-p-a',
    });
    assertParentRefused(cross, 'parent_workspace_mismatch', /다른 워크스페이스\(m3p-other\)에 속합니다/, 'm3p-m3p-p-c1-rev', undefined);

    const gone = await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'c2',
      role: 'rev',
      parent_agent_id: 'm3p-m3p-p-gone',
    });
    assertParentRefused(gone, 'parent_deleted', /삭제된 상태입니다/, 'm3p-m3p-p-c2-rev', undefined);

    // 기본 역할 + 부모 = ID 에 접미가 없다 → 자기 ID 를 부모로(아직 없는 ID — "없음"이 아니라 자기 자신 · 옛 등록은 FK 를 지나 받았다)
    const self = await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'c3',
      parent_agent_id: 'm3p-m3p-p-c3',
    });
    assertParentRefused(self, 'parent_cycle_detected', /자기 자신을 parent로/, 'm3p-m3p-p-c3', undefined);

    // 사이클: A ← A-kid 인데 A 가 A-kid 를 부모로 다시 등록
    assert.equal(
      (await reg({ workspace: 'm3p', project: 'm3p-p', laptop: 'ca' })).r.agent_id,
      'm3p-m3p-p-ca',
    );
    const kid = await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'ca',
      role: 'kid',
      parent_agent_id: 'm3p-m3p-p-ca',
    });
    assert.deepEqual(kid.lines, [], JSON.stringify(kid.r));
    const cyc = await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'ca',
      parent_agent_id: 'm3p-m3p-p-ca-kid',
    });
    assertParentRefused(cyc, 'parent_cycle_detected', /ancestry cycle/, 'm3p-m3p-p-ca', null);

    // 같은 부모를 update_agent 에 주면 글까지 같다(두 툴이 같은 판정)
    const viaUpdate = await call('update_agent', { agent_id: 'm3p-m3p-p-ca', parent_agent_id: 'm3p-m3p-p-ca-kid' });
    assert.equal(viaUpdate.message, cyc.r.message, JSON.stringify(viaUpdate));
  });

  test('⭐ 같은 부모를 update_agent 는 예전처럼 422 — 두 툴이 같은 판정', async () => {
    const target = 'm3p-m3p-p-root';
    const cases: Array<[string, string]> = [
      ['m3p-other-m3po-p-a', 'parent_workspace_mismatch'],
      ['m3p-m3p-p-gone', 'parent_deleted'],
      [target, 'parent_cycle_detected'],
      ['ghost-parent', 'parent_not_found'],
    ];
    for (const [parent, code] of cases) {
      const r = await call('update_agent', { agent_id: target, parent_agent_id: parent });
      assert.equal(r.error, code, `${parent}: ${JSON.stringify(r)}`);
      assert.equal(r.status, 422);
    }
    // 사슬 사이클: root 의 자식 kid 를 만들고 root 의 부모를 kid 로
    await reg({
      workspace: 'm3p',
      project: 'm3p-p',
      laptop: 'root',
      role: 'kid',
      parent_agent_id: target,
    });
    const r = await call('update_agent', {
      agent_id: target,
      parent_agent_id: 'm3p-m3p-p-root-kid',
    });
    assert.equal(r.error, 'parent_cycle_detected', JSON.stringify(r));
    assert.match(r.message, /ancestry cycle/);
    assert.equal(rowOf(target)!.parentAgentId, null);
  });
});

describe('④ 거절은 아무것도 안 남긴다', () => {
  test('⭐ 없는 부모 → parent_not_found(update_agent 와 같은 코드 · 글) · 워크스페이스 · 프로젝트 · 에이전트 · 노드 0(옛 = FK 원문 오류 + 행 둘)', async () => {
    const { r, lines } = await reg({
      workspace: 'm3n',
      project: 'm3n-p',
      laptop: 'a',
      role: 'rev',
      parent_agent_id: 'ghost-parent',
    });
    assert.equal(r.error, 'parent_not_found', JSON.stringify(r));
    assert.equal(r.message, 'parent_agent_id ghost-parent가 존재하지 않습니다.');
    assert.deepEqual(lines, [], '거절한 등록은 세지 않는다');
    assert.equal(wsRow('m3n'), undefined, '워크스페이스 행이 남았다');
    assert.equal(projRow('m3n-p'), undefined, '프로젝트 행이 남았다');
    assert.equal(rowOf('m3n-m3n-p-a-rev'), undefined);
    assert.equal(nodeCount('m3n-m3n-p-a-rev'), 0);
  });

  test('지운 ID 의 agent_deleted 도 아무것도 쓰기 전에(옛 = 새 이름의 워크스페이스 · 프로젝트를 먼저 만들었다)', async () => {
    assert.equal(
      (await reg({ workspace: 'm3d-y', project: 'z', laptop: 'a' })).r.agent_id,
      'm3d-y-z-a',
    );
    await call('delete_agent', { agent_id: 'm3d-y-z-a' });
    const { r } = await reg({ workspace: 'm3d', project: 'y-z', laptop: 'a' }); // 같은 ID · 새 이름 둘
    assert.equal(r.error, 'agent_deleted', JSON.stringify(r));
    assert.equal(wsRow('m3d'), undefined, '워크스페이스 행이 남았다');
    assert.equal(projRow('y-z'), undefined, '프로젝트 행이 남았다');
  });
});

describe('⑤ 쓰기 넷 = 트랜잭션 하나', () => {
  test('⭐ 마지막 쓰기(flow_node)가 실패하면 앞의 행도 없다', async () => {
    sqlite.exec(
      "CREATE TRIGGER m3_fail_flow BEFORE INSERT ON flow_nodes WHEN NEW.workspace_id = 'm3tx' BEGIN SELECT RAISE(ABORT, 'm3 boom'); END;",
    );
    try {
      await assert.rejects(
        call('register_agent', {
          workspace: 'm3tx',
          project: 'm3tx-p',
          laptop: 'a',
          role: 'default',
        }),
        /m3 boom/,
      );
    } finally {
      sqlite.exec('DROP TRIGGER m3_fail_flow;');
    }
    assert.equal(wsRow('m3tx'), undefined, '워크스페이스 행이 남았다(트랜잭션 밖)');
    assert.equal(projRow('m3tx-p'), undefined, '프로젝트 행이 남았다');
    assert.equal(rowOf('m3tx-m3tx-p-a'), undefined, '에이전트 행이 남았다');
    // 트리거를 걷으면 같은 등록이 된다(트랜잭션이 남긴 것이 없다)
    const ok = await reg({ workspace: 'm3tx', project: 'm3tx-p', laptop: 'a' });
    assertOldResponse(ok.r, {
      agent_id: 'm3tx-m3tx-p-a',
      workspace: 'm3tx',
      project: 'm3tx-p',
      role: 'default',
    });
    assert.equal(nodeCount('m3tx-m3tx-p-a'), 1);
  });
});

describe('⑥ 대조군 — 정상 등록은 줄 0', () => {
  test('새 등록 · 같은 인자 다시 · 파생 역할과 그 다시 · role_desc 만 바꿈', async () => {
    const seq = [
      { workspace: 'm3c', project: 'm3c-p', laptop: 'a' },
      { workspace: 'm3c', project: 'm3c-p', laptop: 'a' },
      { workspace: 'm3c', project: 'm3c-p', laptop: 'a', role_desc: '설명 바꿈' },
      {
        workspace: 'm3c',
        project: 'm3c-p',
        laptop: 'a',
        role: 'rev',
        parent_agent_id: 'm3c-m3c-p-a',
      },
      {
        workspace: 'm3c',
        project: 'm3c-p',
        laptop: 'a',
        role: 'rev',
        parent_agent_id: 'm3c-m3c-p-a',
        role_desc: 'x',
      },
    ];
    for (const args of seq) {
      const { r, lines } = await reg(args);
      assert.equal(r.error, undefined, JSON.stringify(r));
      assert.deepEqual(lines, [], `${JSON.stringify(args)} → ${lines.join(' | ')}`);
    }
  });
});

describe('⑦ 판정 함수(순수)', () => {
  const row = (
    over: Partial<{
      workspaceId: string;
      projectId: string;
      laptop: string | null;
      role: string | null;
    }> = {},
  ) => ({
    workspaceId: 'w',
    projectId: 'p',
    laptop: 'a',
    role: 'default',
    ...over,
  });
  const IN = { workspace: 'w', project: 'p', laptop: 'a', role: 'default' };

  test('규칙 이름 목록 — 부모 규칙은 update_agent 의 코드와 같은 이름', () => {
    assert.deepEqual(
      [...REGISTER_IDENTITY_RULES],
      [
        'identity_mismatch',
        'role_changed',
        'parent_workspace_mismatch',
        'parent_deleted',
        'parent_cycle_detected',
        'parent_not_found',
      ],
    );
  });

  test('⭐ 기존 행 대조 — 칸마다 · 역할 · 새 ID 는 볼 것 없음', () => {
    assert.deepEqual(registerIdentityViolations(IN, undefined, null), []);
    assert.deepEqual(registerIdentityViolations(IN, row(), null), []);
    assert.deepEqual(registerIdentityViolations(IN, row({ workspaceId: 'w2' }), null), [
      { rule: 'identity_mismatch', fields: ['workspace'] },
    ]);
    assert.deepEqual(registerIdentityViolations(IN, row({ projectId: 'p2' }), null), [
      { rule: 'identity_mismatch', fields: ['project'] },
    ]);
    assert.deepEqual(registerIdentityViolations(IN, row({ laptop: 'b' }), null), [
      { rule: 'identity_mismatch', fields: ['laptop'] },
    ]);
    assert.deepEqual(registerIdentityViolations(IN, row({ role: 'rev' }), null), [
      { rule: 'role_changed' },
    ]);
    assert.deepEqual(
      registerIdentityViolations(IN, row({ role: null }), null),
      [],
      'role 이 비어 있으면 기본값으로 본다',
    );
    assert.deepEqual(
      registerIdentityViolations(IN, row({ workspaceId: 'w2', role: 'rev' }), {
        code: 'parent_deleted',
        message: '',
      }).map((v) => v.rule),
      ['identity_mismatch', 'role_changed', 'parent_deleted'],
    );
  });

  test('⭐ 거절할 규칙 — 첫 규칙 · role_changed 는 비기본 role 일 때만(→ default 는 세기만)', () => {
    const rule = (role: string, vs: Parameters<typeof registerIdentityRefusal>[1]) =>
      registerIdentityRefusal({ ...IN, role }, vs)?.rule ?? null;
    assert.equal(rule('default', []), null);
    assert.equal(rule('default', [{ rule: 'role_changed' }]), null, '→ default 꼴은 거절하지 않는다');
    assert.equal(rule('rev', [{ rule: 'role_changed' }]), 'role_changed');
    assert.equal(rule('default', [{ rule: 'identity_mismatch', fields: ['laptop'] }]), 'identity_mismatch');
    for (const p of ['parent_workspace_mismatch', 'parent_deleted', 'parent_cycle_detected', 'parent_not_found'] as const)
      assert.equal(rule('default', [{ rule: p }]), p, p);
    assert.equal(
      rule('default', [{ rule: 'role_changed' }, { rule: 'parent_deleted' }]),
      'parent_deleted',
      '세기만인 것을 건너뛰고 다음 거절 규칙',
    );
    assert.equal(
      rule('rev', [{ rule: 'identity_mismatch', fields: ['workspace'] }, { rule: 'role_changed' }]),
      'identity_mismatch',
      '여럿이면 앞 규칙(REGISTER_IDENTITY_RULES 순서)',
    );
  });

  test('⭐ 부모 순서 — 자기 자신이 먼저(행이 없어도) · 없음 · 다른 워크스페이스 · 지움 · 사슬은 앞이 다 지나야', () => {
    const live: ParentRowLite = { workspaceId: 'w', status: 'online' };
    const never = () => {
      throw new Error('앞에서 정해졌는데 사슬을 걸었다');
    };
    const j = (
      parentId: string,
      parentRow: ParentRowLite | undefined,
      chain: () => boolean = never,
    ) =>
      judgeParent({
        childId: 'c',
        childWorkspaceId: 'w',
        parentId,
        parentRow,
        chainHasChild: chain,
      })?.code ?? null;
    assert.equal(j('c', undefined), 'parent_cycle_detected', '아직 없는 자기 ID');
    assert.equal(j('x', undefined), 'parent_not_found');
    assert.equal(j('x', { workspaceId: 'w2', status: 'deleted' }), 'parent_workspace_mismatch');
    assert.equal(j('x', { workspaceId: 'w', status: 'deleted' }), 'parent_deleted');
    assert.equal(
      j('x', live, () => true),
      'parent_cycle_detected',
    );
    assert.equal(
      j('x', live, () => false),
      null,
    );
  });
});
