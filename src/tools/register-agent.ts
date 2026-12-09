import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { db } from '../db';
import { workspaces, projects, agents, flowNodes } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolvePrincipal } from '../auth/principal';
import { REGISTER_WINDOW_MS, takeRegister } from '../auth/register-limit';
import { parentProblem } from '../agents/lineage';
import {
  registerIdentityRefusal,
  registerIdentityViolations,
  type ExistingAgentLite,
  type ParentProblem,
  type RegisterIdentityViolation,
} from '../agents/register-identity';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

/** 핸들러의 두 번째 인자 — SDK 가 세션 id 를 싣는다(시험 하네스는 안 줄 수 있다 → 속도 제한 대상 아님). */
type Extra = { sessionId?: string } | undefined;

/** 역할 이름을 로그에 실을 때 — 짧게(에이전트가 고른 이름이라 길 수 있다) · JSON 따옴표로 빈칸을 감싼다. */
const roleLabel = (s: string) => JSON.stringify(s.length > 40 ? `${s.slice(0, 40)}...` : s);

/**
 * 신원 규칙 거절(#2211 M3 2단계 · 11-20) — 부모 규칙은 update_agent 와 같은 코드 · 글 · 나머지 둘은 이 툴의 코드(caller-check 의
 * identity_mismatch = 세션 신원과 뜻이 달라 이름을 따로 · 규칙 이름은 rule 칸). ⛔ 다른 워크스페이스 이름은 싣지 않는다(칸 이름만).
 */
function identityRefusal(
  v: RegisterIdentityViolation,
  agentId: string,
  existing: ExistingAgentLite | undefined,
  role: string,
  parent: ParentProblem | null,
) {
  if (v.rule === 'identity_mismatch') {
    const fields = v.fields ?? [];
    return err(
      'agent_id_conflict',
      tr`에이전트 ID ${agentId}는 이미 다른 에이전트가 씁니다(${fields.join(', ')} 가 다름) — ID 는 workspace · project · laptop 을 하이픈으로 이어 만들어 서로 다른 셋이 같은 ID 가 될 수 있습니다. laptop 값을 바꿔 등록하세요.`,
      { agent_id: agentId, rule: v.rule, fields },
    );
  }
  if (v.rule === 'role_changed') {
    const old = existing?.role ?? 'default';
    return err(
      'role_change_not_allowed',
      tr`에이전트 ID ${agentId}는 이미 role ${roleLabel(old)}로 등록돼 있어 role 을 바꿀 수 없습니다 — 파생 역할이면 parent_agent_id 를 함께 주세요(ID 에 역할이 붙습니다). 같은 에이전트를 다시 등록하는 것이면 role 을 그대로 주거나 빼세요.`,
      { agent_id: agentId, rule: v.rule, role: old, requested_role: role },
    );
  }
  // 부모 규칙 — 판정한 그 결과 그대로(update_agent 와 같은 코드 · 글)
  return err(parent?.code ?? v.rule, parent?.message ?? v.rule);
}

/** 신원 규칙 로그 줄의 꼬리(#2211 M3) — 값은 에이전트 ID · 워크스페이스 · 역할 이름까지(본문 · 설명은 싣지 않는다). */
function violationDetail(
  v: RegisterIdentityViolation,
  existing: ExistingAgentLite | undefined,
  role: string,
  parentId: string | undefined,
): string {
  if (v.rule === 'identity_mismatch') return `fields=${(v.fields ?? []).join(',')} row_ws=${existing?.workspaceId ?? '-'}`;
  if (v.rule === 'role_changed') return `role=${roleLabel(existing?.role ?? 'default')}->${roleLabel(role)} parent=${parentId ?? '-'}`;
  return `parent=${parentId ?? '-'}`;
}

export const registerAgentInputSchema = {
  workspace: z.string().describe('워크스페이스 ID (예: calc-app)'),
  project: z.string().describe('프로젝트 ID (예: calc-server)'),
  laptop: z.string().describe('노트북 식별자 (예: a, b)'),
  name: z.string().optional().describe('에이전트 표시명'),
  role: z.string().default('default').describe('역할 (예: api-design, code-review)'),
  role_desc: z.string().optional().describe('역할 설명'),
  parent_agent_id: z.string().optional().describe('파생 역할 시 원본 에이전트 ID'),
};

export function registerRegisterAgent(server: McpServer) {
  server.registerTool(
    'register_agent',
    {
      title: 'Register Agent',
      description:
        '에이전트를 등록하고 agent_id · session_id 를 돌려줍니다(이후 툴에는 이 agent_id). agent_id = {workspace}-{project}-{laptop} — ' +
        'parent_agent_id 와 default 가 아닌 role 을 함께 주면 끝에 -{role}(소문자 · 빈칸은 하이픈)이 붙습니다. 워크스페이스 · 프로젝트 · flow 노드가 없으면 만듭니다. ' +
        '같은 ID 로 다시 부르면 새 session_id · 메시지 기록은 그대로 · role 을 빼면 저장된 role 이 default 로 바뀝니다 · name 은 처음 등록 때만 쓰입니다(바꾸기 = update_agent). ' +
        '거절(쓰기 0): agent_deleted · agent_id_conflict · role_change_not_allowed · 부모 오류(없음 · 삭제 · 다른 워크스페이스 · 사이클) · ' +
        'register_rate_limited(기기 · 세션 주소마다 1시간 새 ID 10 · 다시 등록 30 · retry_after_s).',
      inputSchema: registerAgentInputSchema,
    },
    async ({ workspace, project, laptop, name, role, role_desc, parent_agent_id }, extra: Extra) => {
      // 1. agent_id 생성
      const baseId = `${workspace}-${project}-${laptop}`;
      const agentId = (role && role !== 'default' && parent_agent_id)
        ? `${baseId}-${role.replace(/\s+/g, '-').toLowerCase()}`
        : baseId;

      // 1-1. 속도 제한(2a-2 ④ · src/auth/register-limit.ts) — **쓰기 전에**(워크스페이스 · 프로젝트도) · 기기 키 › 세션 주소마다 1시간
      //      새 ID 10 · 다시 등록 30 · 넘으면 툴 오류(⛔ 401 아님) · 지운 ID 는 아래에서 거절되니 세지 않는다
      const existingAgent = db.select().from(agents).where(eq(agents.id, agentId)).get();
      if (existingAgent?.status !== 'deleted') {
        const login = resolvePrincipal({ sessionId: extra?.sessionId }).login;
        const limited = takeRegister(login, existingAgent ? 'again' : 'new', agentId);
        if (!limited.ok) {
          const what = limited.kind === 'new' ? tr`새 에이전트 ID ${limited.limit}개` : tr`다시 등록 ${limited.limit}번`;
          return err(
            'register_rate_limited',
            tr`등록이 너무 잦습니다 — 이 기기(로그인이 없으면 이 주소)에서 1시간에 ${what}까지입니다. ${limited.retryAfterS}초 뒤에 다시 부르세요. ` +
              tr`이미 받은 에이전트 ID 는 그대로 쓸 수 있습니다 — register_agent 를 되풀이해 부르는 루프가 있으면 멈추세요.`,
            {
              retry_after_s: limited.retryAfterS,
              limit: limited.limit,
              window_s: REGISTER_WINDOW_MS / 1000,
              limit_kind: limited.kind === 'new' ? 'new_id' : 're_register',
            },
          );
        }
      }

      // 1-2. Soft-deleted 에이전트는 자동 부활시키지 않음 — 명시적 처리 요구.
      //      아무것도 쓰기 전에 거절한다(2026-11-12 #2211 M3 — 옛 길은 워크스페이스 · 프로젝트 행을 먼저 만들고 거절했다).
      if (existingAgent?.status === 'deleted') {
        return err(
          'agent_deleted',
          tr`에이전트 ${agentId}는 삭제된 상태입니다. 동일 ID 재사용은 허용되지 않습니다. 다른 role/laptop으로 등록하거나, 관리자에게 복구를 요청하세요.`,
          { agent_id: agentId, status: 'deleted' },
        );
      }

      // 1-3. 신원 규칙(리포트 #2211 M3 · src/agents/register-identity.ts) — 부모 검사는 update_agent 와 같은 함수다.
      //      없는 부모는 1단계(11-12)부터 거절 — 옛 길도 FK 원문 오류로 실패하던 호출이다(그때 워크스페이스 · 프로젝트 행만 남았다).
      //      **2단계(11-20) = 거절** — 하이픈 겹침 · 역할 바꿈(새 role 이 기본값이 아닐 때) · 부모 규칙(없는 부모 포함 — 1단계의 따로 둔
      //      거절 줄은 여기로 합쳤다 · 코드 · 글 그대로)을 아무것도 쓰기 전에 거절한다.
      //      세기만 남는 것 = role 을 빼고 다시 등록한 꼴(→ default) — 등록 뒤 로그 한 줄(6.).
      const parent = parent_agent_id !== undefined ? parentProblem(agentId, workspace, parent_agent_id) : null;
      const identity = { workspace, project, laptop, role: role ?? 'default' };
      const violations = registerIdentityViolations(identity, existingAgent, parent);
      const refused = registerIdentityRefusal(identity, violations);
      if (refused) return identityRefusal(refused, agentId, existingAgent, identity.role, parent);

      const sessionId = randomUUID();
      const now = new Date().toISOString();
      const projectId = project;

      // 2 ~ 5. 쓰기 넷(워크스페이스 · 프로젝트 · 에이전트 · flow_node) = immediate 트랜잭션 하나(#2211 M3 ④ — 옛 길은 각각 auto-commit 이라
      //        중간에 실패하면 앞의 행이 남았다). immediate 는 읽기로 시작하는 쓰기의 규칙이다(test/tx-immediate-gate.test.ts).
      db.transaction((tx) => {
        // 2. workspace upsert
        const existingWs = tx.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
        if (!existingWs) {
          tx.insert(workspaces).values({
            id: workspace,
            name: name ? `${workspace}` : workspace,
            createdAt: now,
          }).run();
        }

        // 3. project upsert
        const existingProj = tx.select().from(projects).where(eq(projects.id, projectId)).get();
        if (!existingProj) {
          tx.insert(projects).values({
            id: projectId,
            workspaceId: workspace,
            name: project,
            role: role !== 'default' ? role : undefined,
            laptop,
          }).run();
        }

        // 4. agent upsert(있나는 1-1 에서 읽었다 — 그 사이 2 · 3 은 agents 를 안 바꾼다)
        if (existingAgent) {
          // 재등록: session_id 갱신 (컨텍스트 리셋 시나리오)
          tx.update(agents).set({
            sessionId,
            status: 'online',
            lastSeen: now,
            role,
            roleDesc: role_desc,
            parentAgentId: parent_agent_id,
          }).where(eq(agents.id, agentId)).run();
        } else {
          tx.insert(agents).values({
            id: agentId,
            projectId,
            workspaceId: workspace,
            laptop,
            status: 'online',
            lastSeen: now,
            registeredAt: now,
            sessionId,
            role,
            roleDesc: role_desc,
            parentAgentId: parent_agent_id,
          }).run();
        }

        // 5. flow_node 자동 생성 (없으면)
        const existingNode = tx.select().from(flowNodes)
          .where(and(eq(flowNodes.agentId, agentId), eq(flowNodes.workspaceId, workspace)))
          .get();
        if (!existingNode) {
          tx.insert(flowNodes).values({
            workspaceId: workspace,
            agentId: agentId,
            label: name || agentId,
            posX: 100 + Math.random() * 400,
            posY: 100 + Math.random() * 300,
          }).run();
        }
      }, { behavior: 'immediate' });

      // 6. 거절하지 않은 어김마다 한 줄(세기만 — 2단계 뒤엔 role_changed 의 → default 꼴뿐) — 등록이 실제로 된 뒤에만 센다
      //    (트랜잭션이 던지면 여기까지 안 온다)
      for (const v of violations) {
        log(
          EV.agents.registerIdentity,
          { rule: v.rule, agent: agentId, ws: workspace, detail: violationDetail(v, existingAgent, role ?? 'default', parent_agent_id) },
          { group: v.rule },
        );
      }

      return ok({
        agent_id: agentId,
        session_id: sessionId,
        workspace,
        project: projectId,
        role,
        registered_at: now,
      });
    },
  );
}
