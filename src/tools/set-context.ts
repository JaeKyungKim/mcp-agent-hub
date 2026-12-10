import { z } from 'zod';
import { db } from '../db';
import { sharedContext, workspaces } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { SAFE_TEXT_CHARS } from '../util/limit';
import { SNAPSHOT_KEEP, captureSnapshot } from '../context/snapshots';
import { valueContractViolation } from '../context/value-contract';
import { indexContextKey } from '../search/store';
import { CONTEXT_SPLIT_RULE, CONTEXT_VALUE_MAX_CHARS, valueTooLarge } from '../context/value-limit';
import { nextRowTime } from '../context/summary-axis';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets, safeName, secretWarningsField } from '../util/secret-shapes';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

export function registerSetContext(server: McpServer) {
  server.registerTool(
    'set_context',
    {
      title: 'Set Context',
      description:
        '공유 컨텍스트(재사용 자료: 스펙/타입/설계)를 저장합니다. workspace+key 기준 upsert, 최신 값이 진실. 워크스페이스 격리 적용. (인계/보고처럼 상태·계보·수령확인이 필요하면 create_entry 사용 — "자료는 덮어쓰고, 사건은 쌓는다") ' +
        '워크스페이스가 없으면 workspace_not_found(register_agent 가 만듭니다). 앞뒤 공백을 뺀 값이 { 로 시작하면 유효한 JSON 이어야 합니다' +
        '(아니면 value_contract_violation · 쓰기 0 · [ 로 시작하는 값은 검사하지 않음). 덮어쓸 때 summary 를 빼면 옛 요약이 그대로 남습니다. ' +
        `값은 ${CONTEXT_VALUE_MAX_CHARS.toLocaleString()}자까지입니다 — 넘으면 아무것도 쓰지 않고 value_too_large 로 거절합니다. 그보다 큰 내용은 ` +
        CONTEXT_SPLIT_RULE +
        ' ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: {
        key: z.string().describe('컨텍스트 키 (예: api-spec, session-summary/agent-a)'),
        value: z.string().describe('컨텍스트 값 (JSON 문자열 권장)'),
        workspace: z.string().describe('워크스페이스 ID'),
        owner_id: z.string().optional().describe('소유자 에이전트 ID'),
        summary: z.string().optional().describe('value 요약 (1-2줄). list_context에서 전체 value 대신 표시되어 토큰 절약'),
      },
    },
    async ({ key, value, workspace, owner_id, summary }) => {
      if (owner_id) touchAgent(owner_id);
      // 크기 상한 — 아무것도 읽거나 쓰기 전에(src/context/value-limit.ts · 값 계약의 JSON.parse 보다도 먼저 — 큰 값을 파싱하지 않게).
      // 색인이 값과 한 쓰기 트랜잭션이라 큰 값 한 번이 허브 전체를 멈춘다(16MB 근처 최악 약 10초 → 이 상한으로 1초 안팎).
      const tooLarge = valueTooLarge(value.length, '값이');
      if (tooLarge) {
        log(EV.context.valueTooLarge, { tool: 'set_context', workspace, key, size: value.length, by: owner_id });
        return err('value_too_large', tooLarge.message, tooLarge.extra);
      }
      // 워크스페이스 존재 확인
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) {
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      }

      // 값 계약 — 쓰기 **전에** 막는다. 깨진 JSON은 저장된 뒤에야 읽는 쪽에서 터지고,
      // 그때는 원본을 쓴 에이전트가 이미 떠난 뒤라 고칠 사람이 없다.
      const violation = valueContractViolation(value);
      if (violation) {
        return err(
          'value_contract_violation',
          tr`값이 '{'로 시작하는데 유효한 JSON이 아닙니다: ${violation}\n` +
            tr`JSON으로 저장할 생각이었다면 고쳐서 다시 쓰고, 산문이라면 '{'로 시작하지 않게 하세요.`,
        );
      }

      const now = new Date().toISOString();

      // 존재 확인 → 스냅샷 → 쓰기를 **한 트랜잭션**으로 묶는다.
      // 셋이 별개 구문이면 스냅샷만 남고 쓰기가 실패한 상태가 가능하고, 그 사이 남의 쓰기가
      // 끼어들면 "직전 값"이 실제 직전 값이 아니게 된다. 임계구역에 await이 없어 in-process
      // 에서는 원자적이지만 (1) 나중에 await 한 줄이 들어가면 조용히 깨지고
      // (2) scripts/apply-sql.ts·백필이 같은 DB에 쓰는 별도 프로세스다.
      // captureSnapshot은 tx 핸들을 받지 않지만 같은 연결을 쓰므로 이 트랜잭션에 참여한다.
      // ⚠️ **behavior: 'immediate' 필수.** drizzle 기본은 BEGIN DEFERRED 인데, deferred 는
      // 읽기로 시작해 쓰기로 승격할 때 SQLite 가 **busy handler 를 부르지 않고 즉시 BUSY** 를 낸다
      // (읽기 스냅샷이 낡았을 수 있어 안전하게 재시도할 수 없기 때문). 실측(2026-08-12, 경쟁
      // 프로세스가 700ms 락 보유 · busy_timeout=5000):
      //   auto-commit(트랜잭션 도입 전)  560ms 대기 후 성공
      //   deferred 트랜잭션                7ms 만에 'database is locked' 실패
      //   immediate 트랜잭션             641ms 대기 후 성공
      // 즉 트랜잭션을 씌우면서 "기다렸다 성공하던 쓰기"를 "즉시 실패"로 바꿀 뻔했다.
      // 트리거는 두 번째 프로세스(scripts/apply-sql.ts·백필)가 도는 배포 창이다.
      let writtenAt = now; // a new key is written at `now`; an update moves past the row's last time
      const created = db.transaction(() => {
        const existing = db.select().from(sharedContext)
          .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
          .get();

        let isNew: boolean;
        if (existing) {
          // 덮어쓰기 = 파괴적. 이전 값을 먼저 보관해야 "압축하다 살아있는 항목 유실" 같은 사고가 복구된다.
          captureSnapshot(workspace, key, 'set_context');
          const nextSummary = summary ?? existing.summary;
          // 요약 축은 **실제로 달라질 때만** 올린다(0024). 값만 고치는 흔한 호출에서 축이 같이
          // 오르면 "요약이 최신"이라는 거짓 신호가 되고, 그건 이 컬럼이 고치려는 문제 그 자체다.
          const summaryChanged = nextSummary !== existing.summary;
          // The time rises even within one ms (summary-axis.ts): both axes when the summary changes, else the value axis only
          writtenAt = nextRowTime(existing.updatedAt, existing.summaryUpdatedAt, now);
          db.update(sharedContext).set({
            value,
            summary: nextSummary,
            ...(summaryChanged ? { summaryUpdatedAt: writtenAt } : {}),
            ownerId: owner_id,
            updatedAt: writtenAt,
          }).where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace))).run();
          isNew = false;
        } else {
          db.insert(sharedContext).values({
            key,
            workspaceId: workspace,
            value,
            summary: summary ?? null,
            summaryUpdatedAt: summary == null ? null : now,
            ownerId: owner_id,
            updatedAt: now,
          }).run();
          isNew = true;
        }

        // 검색 색인 — **같은 트랜잭션 안**이라 본문과 함께 커밋되거나 함께 롤백된다.
        // 밖으로 빼면 "값은 바뀌었는데 색인은 옛것"인 창이 생기고, 그 불일치는 조용하다.
        indexContextKey(workspace, key, value);
        return isNew;
      }, { behavior: 'immediate' });

      // 쓰기에는 한도가 없지만 **읽기(get_context)에는 MCP 툴 결과 한도가 있다**. 저장은 됐는데
      // 나중에 한 번에 못 읽는 상황을 쓰는 시점에 알려준다(예전엔 조용히 저장돼 읽을 때 터졌음).
      const size = value.length;
      const tooBigToRead = size > SAFE_TEXT_CHARS;
      // 키 모양 글 — 막지 않고 알린다(쓰기 뒤 · src/util/secret-shapes.ts · 없으면 칸도 없다 · 크기 warning 과는 따로)
      //   키도 사용자가 정한 글이라 훑고, 로그의 ref 에는 비밀 모양이면 가린 이름으로 싣는다
      const secrets = checkSecrets(
        'set_context',
        [{ path: 'key', value: key }, { path: 'value', value }, ...(summary == null ? [] : [{ path: 'summary', value: summary }])],
        SECRET_REMEDY.context(SNAPSHOT_KEEP),
        `${workspace}/${safeName(key)}`,
        owner_id,
      );

      return ok({
        key,
        workspace,
        updated_at: writtenAt,
        action: created ? 'created' : 'updated',
        size,
        ...(tooBigToRead
          ? {
              warning:
                tr`값이 ${size.toLocaleString()}자로 커서 get_context 한 번에 다 읽을 수 없습니다` +
                tr`(한 번에 ${SAFE_TEXT_CHARS.toLocaleString()}자). keys_only=true로 항목을 보고 paths로 골라 받거나, ` +
                tr`offset으로 나눠 읽으세요. 키를 쪼개 두는 것도 방법입니다.`,
            }
          : {}),
        ...secretWarningsField(secrets),
      });
    },
  );
}
