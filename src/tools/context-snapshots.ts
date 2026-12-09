import { z } from 'zod';
import { db } from '../db';
import { workspaces } from '../db/schema';
import { eq } from 'drizzle-orm';
import { listSnapshots, getSnapshot, SNAPSHOT_KEEP } from '../context/snapshots';
import { sliceText, SAFE_TEXT_CHARS, MAX_TEXT_CHARS } from '../util/limit';
import { ok, err } from './_response';
import { fitWindow, RESPONSE_SAFE_CHARS, shapeWindow } from './response-budget';
import { contextSummaryRest } from '../context/read-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

// 스냅샷 열람/복구 — 보관만 하고 꺼낼 수단이 없으면 스냅샷은 무의미하다.
//
// 복구는 "덮어쓰기"가 아니라 **읽어서 확인 후 직접 set_context**로 하게 둔다: 자동 롤백 툴을 두면
// 그 자체가 또 하나의 파괴적 쓰기가 되고(현재 값을 날림), 사고 직후 당황한 호출자가 잘못 되돌릴 위험이
// 있다. 읽기 → 판단 → 명시적 쓰기가 안전하다(그 쓰기도 다시 스냅샷된다).

export function registerListContextSnapshots(server: McpServer) {
  server.registerTool(
    'list_context_snapshots',
    {
      title: 'List Context Snapshots',
      description:
        `컨텍스트 키의 직전 값 스냅샷 목록을 반환합니다(최신순, 키당 최대 ${SNAPSHOT_KEEP}개 보관). ` +
        'set_context 덮어쓰기 · patch_context 치환 · delete_context 직전 값이 자동 보관되므로, ' +
        '잘못 덮어쓰거나 지운 내용을 되찾을 때 씁니다. 값 자체는 크기만 표시하고, 내용은 get_context_snapshot으로 조회하세요.',
      inputSchema: {
        key: z.string().describe('컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
      },
    },
    async ({ key, workspace }) => {
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      const rows = listSnapshots(workspace, key);
      return ok({
        workspace,
        key,
        count: rows.length,
        keep: SNAPSHOT_KEEP,
        snapshots: rows,
        ...(rows.length === 0
          ? { note: tr`보관된 스냅샷이 없습니다(이 키를 덮어쓰거나 지운 적이 없거나, 최초 생성만 있었습니다).` }
          : {}),
      });
    },
  );
}

export function registerGetContextSnapshot(server: McpServer) {
  server.registerTool(
    'get_context_snapshot',
    {
      title: 'Get Context Snapshot',
      description:
        '스냅샷 1건의 값을 조회합니다(list_context_snapshots의 id 사용). 되돌리려면 이 값을 확인한 뒤 ' +
        'set_context로 직접 쓰세요(자동 롤백은 그 자체가 또 하나의 파괴적 쓰기라 두지 않았습니다). ' +
        `큰 값은 get_context와 같이 창으로 잘라 반환합니다(기본 ${SAFE_TEXT_CHARS.toLocaleString()}자, offset으로 이어 읽기).`,
      inputSchema: {
        key: z.string().describe('컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
        id: z.number().describe('스냅샷 id (list_context_snapshots에서 확인)'),
        offset: z.number().optional().describe('읽기 시작 문자 위치(기본 0)'),
        max_chars: z.number().optional().describe(`최대 문자 수 (기본 ${SAFE_TEXT_CHARS}, 상한 ${MAX_TEXT_CHARS}) — 응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 들어가는 만큼만 싣고 too_large · next_offset 을 줍니다`),
      },
    },
    async ({ key, workspace, id, offset, max_chars }) => {
      const snap = getSnapshot(workspace, key, id);
      if (!snap) return err('snapshot_not_found', tr`스냅샷 ${id}(${workspace}/${key})를 찾을 수 없습니다.`);

      // 넘을 때만 같은 offset 에서 실을 수 있는 만큼(get_context 의 기본 창과 같은 길 · response-budget.ts fitWindow)
      const full = snap.value ?? '';
      const win = sliceText(full, offset, max_chars);
      const build = (w: typeof win, fullSize: number | null) => {
        const legacy = {
          workspace,
          key,
          id: snap.id,
          value: w.text,
          summary: snap.summary,
          owner_id: snap.ownerId,
          updated_at: snap.updatedAt,
          snapshot_at: snap.snapshotAt,
          reason: snap.reason,
          total_size: w.totalSize,
          offset: w.offset,
          returned: w.returned,
          truncated: w.truncated,
          ...(w.truncated
            ? {
                next_offset: w.nextOffset,
                note: tr`${w.totalSize.toLocaleString()}자 중 ${w.returned.toLocaleString()}자만 반환했습니다. offset=${w.nextOffset}로 이어 읽으세요.`,
              }
            : {}),
        };
        return fullSize === null ? legacy : shapeWindow({ legacy, field: 'value', requested: win, w, fullSize, summaryRest: contextSummaryRest() });
      };
      return ok(fitWindow(full, win, build).payload);
    },
  );
}
