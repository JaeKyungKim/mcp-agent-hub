import { z } from 'zod';
import { db } from '../db';
import { sharedContext, workspaces } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { captureSnapshot } from '../context/snapshots';
import { indexContextKey } from '../search/store';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

// 공유 컨텍스트 키 삭제 — shared_context는 PK=(key, workspace_id)인 **leaf 테이블**이고 이를 참조하는
// FK가 하나도 없어 단일 행 DELETE로 끝난다(delete_tech의 M:N 스크럽·자기참조 포인터 정리 같은 게 불필요).
//
// 게이트 없음 = set_context와 대칭. set_context가 이미 upsert라 누구든 키 값을 통째로 덮어쓸 수 있으므로,
// 빈 껍데기를 지우는 delete가 더 큰 권한이 아니다. 격리는 workspace 경계에서만(다른 툴과 동일).
//
// 이게 없던 동안 에이전트들은 "잘못 만든 키를 못 지워서" 이름 규칙·묘비 값으로 우회해야 했다
// (키 생성이 사실상 일방향). 자료(context)는 덮어쓰고 지울 수 있어야 하고, 남겨야 할 사건은 entries다.
export function registerDeleteContext(server: McpServer) {
  server.registerTool(
    'delete_context',
    {
      title: 'Delete Context',
      description:
        '공유 컨텍스트 키를 삭제합니다(workspace+key 기준). 잘못 만든/더 이상 쓰지 않는 키를 정리하는 용도 — ' +
        'set_context가 upsert라 값은 덮어쓸 수 있지만 키 자체는 이 툴로만 제거됩니다. 워크스페이스 격리 적용. ' +
        'shared_context는 참조되지 않는 leaf라 단일 행 삭제이며 다른 데이터에 영향이 없습니다. ' +
        '⚠️ key를 확인하세요 — 키는 즉시 사라집니다. 다만 **직전 값은 자동 스냅샷되므로 복구는 가능합니다**: ' +
        'list_context_snapshots로 찾아 get_context_snapshot으로 내용을 확인한 뒤 set_context로 되쓰세요(자동 롤백 툴은 없습니다). ' +
        '상태·계보·수령확인이 필요한 "사건"은 애초에 create_entry를 쓰세요(자료는 지우고, 사건은 쌓는다).',
      inputSchema: {
        key: z.string().describe('삭제할 컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
        owner_id: z.string().optional().describe('수행 에이전트 ID(선택, liveness 갱신용)'),
      },
    },
    async ({ key, workspace, owner_id }) => {
      if (owner_id) touchAgent(owner_id);

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) {
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      }

      // 존재 확인 → 스냅샷 → 삭제를 **한 트랜잭션**으로 묶는다(set_context와 동일한 이유).
      // 스냅샷만 남고 삭제가 실패하거나, 그 사이 남이 값을 바꿔 "직전 값"이 어긋나는 것을 막는다.
      // captureSnapshot은 tx 핸들을 받지 않지만 같은 연결을 쓰므로 이 트랜잭션에 참여한다.
      const existing = db.transaction(() => {
        const row = db
          .select()
          .from(sharedContext)
          .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
          .get();
        if (!row) return null;

        // 삭제는 가장 파괴적 — 되돌릴 수 있게 직전 값을 먼저 보관한다(list_context_snapshots로 복구).
        captureSnapshot(workspace, key, 'delete_context');

        db.delete(sharedContext)
          .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
          .run();

        // 색인에서도 뺀다(같은 트랜잭션). 안 빼면 지운 키가 검색에 계속 나오고,
        // 열려고 하면 없다 — "찾았는데 못 여는" 상태가 가장 나쁜 실패다.
        indexContextKey(workspace, key, null);
        return row;
      }, { behavior: 'immediate' });

      if (!existing) {
        return err('context_not_found', tr`컨텍스트 키 "${key}"가 워크스페이스 ${workspace}에 없습니다.`);
      }

      const deletedAt = new Date().toISOString();
      log(EV.context.deleted, { workspace, key, by: owner_id });
      return ok({
        key,
        workspace,
        action: 'deleted',
        deleted_at: deletedAt,
        previous_owner_id: existing.ownerId ?? null,
      });
    },
  );
}
