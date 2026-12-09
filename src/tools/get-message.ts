import { z } from 'zod';
import { alsoNumbered, readMessage } from '../messaging/read-one';
import { sliceText, SAFE_TEXT_CHARS } from '../util/limit';
import { normalizeTs, localIso } from '../util/local-time';
import { ok, err } from './_response';
import { fitWindow, RESPONSE_SAFE_CHARS, shapeWindow } from './response-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// ─── get_message ───────────────────────────────────────────
//
// 왜(2026-10-10 · team_a 에이전트 요청 ②): 메시지를 **번호로 한 건만** 읽는 길이 없었다. `read_messages` 는 미읽 전부
// 또는 최근 N건뿐이라, 어제 받은 #6213 의 본문이 필요했던 에이전트는 자기 로컬 대화 기록을 뒤지는 스크립트를 짰다.
// 그런데 메시지는 서로를 번호로 인용한다(실측 10-10: team_a 메시지 61건 중 59건이 `#번호` 인용). `get_entry` 와 같은 결.
//
// 계약: **읽기 전용** — 읽음 처리도 touchAgent 도 하지 않는다(상태를 바꾸는 받기는 read_messages 몫).
// 격리: `get_entry` 처럼 workspace 를 받는다 — 그 워크스페이스의 메시지이거나, 그 워크스페이스 에이전트가 받은 DM 이면 연다.
//       ⚠️ 신원이 자기신고라 이 격리는 실수 방지이지 보안 경계가 아니다(REST `/messages` 도 인증이 없다).
// 크기: 실측 메시지 최대 27,313자(6,270건) — 기본 창(get_context 와 같은 20,000자)을 넘는 건 드물지만 쓰기 한도는 16MB 라
//       창을 둔다. `content_size`·`next_offset` 은 **항상** 싣는다(잘림을 조용히 결과로 바꾸지 않는다).
//       max_chars 상한(100,000)이 응답 한도보다 커서 창 하나가 넘을 수 있다 — 넘을 때만 같은 offset 에서 실을 수 있는 만큼
//       + too_large(2026-10-23 · response-budget.ts fitWindow · 한도 안이면 예전 응답 그대로).
// ⛔ 답장 목록(이 메시지를 ref_msg_id 로 가리키는 것들)은 일부러 안 준다 — ref_msg_id 로 시작하는 색인이 없어(0041 의 덮는
//    색인 idx_messages_ws_meta 에 칸은 있지만 맨 앞이 아니다) 찾으려면 그 워크스페이스 메시지를 전량 훑는다(CLAUDE.md "messages 를
//    전량 훑으며 content 뒤 칸을 읽지 마라").
// 번호 겹침(11-13 리포트 #2211 중-10): "#번호" 는 리포트 · 엔트리 번호이기도 해서 그것을 넣으면 관계없는 옛 메시지가 조용히 왔다 →
//    그 번호가 **이 워크스페이스**의 리포트 · 엔트리이기도 하면 also_numbered(무엇 · 여는 호출)를 싣는다 — 성공 · 거절(mismatch · 없음) 모두 ·
//    해당 없으면 칸이 없다(옛 응답과 바이트 같음) · 남의 워크스페이스 것은 보지 않는다(read-one.ts alsoNumbered).
export function registerGetMessage(server: McpServer) {
  server.registerTool(
    'get_message',
    {
      title: 'Get Message (번호로 한 건)',
      description:
        '메시지 번호(msg_id)로 한 건을 읽습니다 — 다른 메시지가 "#번호"로 인용한 본문을 다시 볼 때 씁니다. ' +
        '**읽기 전용**이라 읽음 처리하지 않습니다(받기는 read_messages). ' +
        '그 워크스페이스의 메시지이거나 그 워크스페이스 에이전트가 받은 DM 이면 열리고, 아니면 message_workspace_mismatch 입니다. ' +
        `본문이 ${SAFE_TEXT_CHARS.toLocaleString()}자를 넘으면 창으로 자르고 next_offset 을 줍니다(offset 으로 이어 읽기). ` +
        'targets 에 받는 쪽마다 읽음 상태(pending/read)가 실립니다. ' +
        '번호는 메시지 · 리포트 · 엔트리가 따로 매깁니다 — 같은 번호가 이 워크스페이스의 리포트 · 엔트리이기도 하면 also_numbered 에 그것을 여는 호출이 실립니다.',
      inputSchema: {
        msg_id: z.number().describe('메시지 번호'),
        workspace: z.string().describe('워크스페이스 ID (격리 확인용)'),
        offset: z.number().optional().describe('본문 시작 위치(이어 읽기 · 기본 0)'),
        max_chars: z.number().optional().describe(`본문 최대 글자 수(기본 ${SAFE_TEXT_CHARS}) — 응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 들어가는 만큼만 싣고 too_large · next_offset 을 줍니다`),
      },
    },
    async ({ msg_id, workspace, offset, max_chars }) => {
      // 조회 · 격리 = REST GET /messages/:id 와 같은 서비스(src/messaging/read-one.ts · 읽음 처리 없음)
      const found = readMessage(msg_id, workspace);
      // 번호 겹침 힌트(중-10) — 이 워크스페이스의 리포트 · 엔트리만 · 없으면 칸 없음
      const also = alsoNumbered(msg_id, workspace).map((kind) => ({
        kind,
        open:
          kind === 'report'
            ? `get_report(id=${msg_id})`
            : `get_entry(entry_id=${msg_id}, workspace=${JSON.stringify(workspace)})`,
      }));
      const hint = also.length > 0 ? { also_numbered: also } : {};
      if (!found.ok) return err(found.code, found.message, hint);
      const { msg, targets } = found;

      const full = msg.content ?? '';
      const win = sliceText(full, offset, max_chars);
      const build = (w: typeof win, fullSize: number | null) => {
        const legacy = {
          msg_id: msg.id,
          from: msg.fromAgentId ?? msg.fromSystem, // 허브 알림은 발신 ID(hub:…) — workspace_id 가 없어 DM 길로 열린다
          from_workspace: msg.workspaceId,
          is_direct: msg.isDirect === 1,
          type: msg.type,
          ref_msg_id: msg.refMsgId,
          created_at: normalizeTs(msg.createdAt),
          created_at_local: localIso(msg.createdAt),
          targets: targets.map((t) => ({
            agent_id: t.agentId,
            workspace: t.workspace,
            status: t.status,
          })),
          content: w.text,
          content_size: w.totalSize,
          offset: w.offset,
          next_offset: w.nextOffset,
          ...hint,
        };
        return fullSize === null ? legacy : shapeWindow({ legacy, field: 'content', requested: win, w, fullSize });
      };
      return ok(fitWindow(full, win, build).payload);
    },
  );
}
