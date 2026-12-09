import { z } from 'zod';
import { db } from '../db';
import { sharedContext } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { sliceText, SAFE_TEXT_CHARS, MAX_TEXT_CHARS } from '../util/limit';
import { parseValue, buildIndex, pickPaths } from '../context/json-view';
import { ok } from './_response';
import { fitWindow, RESPONSE_SAFE_CHARS, shapeWindow } from './response-budget';
import { contextSummaryRest, fitIndexResponse, fitPathsResponse, fitSummaryResponse } from '../context/read-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

export function registerGetContext(server: McpServer) {
  server.registerTool(
    'get_context',
    {
      title: 'Get Context',
      description:
        '공유 컨텍스트를 조회합니다. workspace+key 기준, 워크스페이스 격리. 큰 값을 통째로 받지 않는 3가지 모드:\n' +
        '(1) keys_only=true — JSON 값의 **최상위 항목 목록**(이름·타입·크기)만. ' +
        '크기가 함께 오므로 "이 4개만 = 5KB 받겠다"를 미리 정할 수 있습니다. fields=["status","담당"]을 주면 각 항목에서 그 필드도 발췌하고, ' +
        '어느 항목에서도 못 찾은 필드명은 fields_unmatched로 돌려줍니다(오타인지 원래 없는지 구분 가능).\n' +
        '(2) paths=["a.b","items.0"] — 고른 항목만 받습니다(keys_only로 보고 → 골라 받기). ' +
        '**못 찾은 경로는 unmatched에 명시**되니 반드시 확인하세요. ' +
        '항목명 자체에 점이 있어도(예 "docs/PLANNING.md", "v6.2_25") keys_only가 보여준 이름을 **그대로** 넣으면 됩니다 — ' +
        '리터럴 항목명을 먼저 찾고, 없을 때만 점을 경로 구분자로 해석합니다.\n' +
        `(3) 기본 — 값 전체를 문자 창으로 반환(기본 ${SAFE_TEXT_CHARS.toLocaleString()}자). truncated=true면 next_offset으로 이어 읽으세요. ` +
        '⚠️ JSON 값은 잘린 조각이 파싱되지 않으니 keys_only·paths를 쓰는 편이 낫습니다.\n' +
        '세 모드 모두 **summary**(값 요약 — 별도 컬럼)를 함께 반환합니다. list_context로 워크스페이스를 훑지 않고도 한 키의 요약을 볼 수 있습니다.\n' +
        '값을 바꾸는 길은 set_context(전체 대체) · patch_context(문구 전체 치환) · 요약만 = set_context_summary(값을 다시 보내지 않습니다). ' +
        '잘못 덮어썼다면 list_context_snapshots로 직전 값을 되찾을 수 있습니다.',
      inputSchema: {
        key: z.string().describe('컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
        keys_only: z.boolean().optional().describe('true면 값 대신 최상위 항목 색인(이름·타입·크기)만 반환'),
        fields: z
          .array(z.string())
          .optional()
          .describe(
            'keys_only와 함께 — 각 객체 항목에서 발췌할 필드명(예 ["status","판정"]). ' +
              '그 필드가 없는 항목에서는 빠지고, 어느 항목에도 없던 필드명은 fields_unmatched로 반환됩니다',
          ),
        paths: z
          .array(z.string())
          .optional()
          .describe(
            '받을 항목 경로 목록(예 ["a.b","items.0.title"]). 이름에 점이 든 항목은 이름 그대로 넣으세요(리터럴 우선). ' +
              '못 찾은 경로는 unmatched로 반환됩니다',
          ),
        offset: z.number().optional().describe('기본 모드에서 읽기 시작 문자 위치(이어 읽을 때 next_offset 사용)'),
        max_chars: z
          .number()
          .optional()
          .describe(`기본 모드에서 받을 최대 문자 수 (기본 ${SAFE_TEXT_CHARS}, 상한 ${MAX_TEXT_CHARS}) — 응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 들어가는 만큼만 싣고 too_large · next_offset 을 줍니다`),
      },
    },
    async ({ key, workspace, keys_only, fields, paths, offset, max_chars }) => {
      const ctx = db.select().from(sharedContext)
        .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
        .get();

      if (!ctx) {
        return ok({ key, workspace, found: false, value: null });
      }

      const raw = ctx.value ?? '';
      const meta = {
        key: ctx.key,
        workspace: ctx.workspaceId,
        owner_id: ctx.ownerId,
        // summary 는 **별도 컬럼**이라 값 안에 없다. 여기서 안 주면 한 키의 요약을 보려고
        // list_context 로 워크스페이스를 통째로 훑어야 했다(그게 유일한 경로였다).
        // 같은 행을 이미 읽고 있으므로 추가 비용은 없다. 세 모드가 이 meta 를 공유한다.
        summary: ctx.summary,
        // NULL = 요약이 언제 바뀌었는지 **모른다**(0024 이전에 쓰인 행). 낡음 판정의 근거다.
        summary_updated_at: ctx.summaryUpdatedAt,
        updated_at: ctx.updatedAt,
        found: true as const,
        total_size: raw.length,
      };

      // ─── (1) keys_only: 항목 색인 ──────────────────────────
      if (keys_only) {
        const parsed = parseValue(raw);
        if (!parsed.isJson) {
          // JSON이 아니면 항목이라는 개념이 없다 — 조용히 빈 목록을 주지 않고 사실을 알린다.
          return ok(fitSummaryResponse({
            ...meta,
            is_json: false,
            items: [],
            note: tr`JSON 값이 아니라 항목 색인을 만들 수 없습니다. 기본 모드(문자 창)로 읽거나 paths 대신 offset을 쓰세요.`,
          }));
        }
        const idx = buildIndex(parsed.data, fields);
        const idxNotes: string[] = [
          idx.truncated
            ? tr`항목이 ${idx.totalItems.toLocaleString()}개라 앞 ${idx.items.length}개만 색인했습니다. 값 전체는 ${raw.length.toLocaleString()}자입니다.`
            : tr`항목 ${idx.totalItems}개의 색인입니다(값 전체는 ${raw.length.toLocaleString()}자). 필요한 것만 paths로 받으세요.`,
        ];
        // 못 찾은 필드를 조용히 빠뜨리면 출력이 fields를 안 준 호출과 같아져서 오타를 진단할 수 없다.
        if (idx.fieldsUnmatched.length) {
          idxNotes.push(
            tr`어느 항목에서도 못 찾은 필드 ${idx.fieldsUnmatched.length}개: ${idx.fieldsUnmatched.join(', ')}` +
              (idx.truncated ? tr` (색인된 항목 기준 — 잘린 항목은 확인하지 못했습니다).` : tr` — 필드명을 확인하세요.`),
          );
        }
        // 한도를 넘을 때만 앞 k 개 항목으로(src/context/read-budget.ts) — 한도 안이면 예전 응답 그대로
        return ok(fitIndexResponse({
          ...meta,
          is_json: true,
          item_count: idx.totalItems,
          returned_items: idx.items.length,
          items: idx.items,
          // 색인 자체도 한도가 있다 — 잘렸으면 반드시 알린다(침묵이 더 나쁘다).
          ...(idx.truncated ? { items_truncated: true } : {}),
          // fields를 요청했으면 **항상** 실린다(빈 배열이라도) — paths의 unmatched와 같은 원칙.
          ...(fields?.length ? { fields_unmatched: idx.fieldsUnmatched } : {}),
          note: idxNotes.join(' '),
        }).payload);
      }

      // ─── (2) paths: 고른 항목만 ────────────────────────────
      if (paths && paths.length > 0) {
        const parsed = parseValue(raw);
        if (!parsed.isJson) {
          return ok(fitSummaryResponse({
            ...meta,
            is_json: false,
            matched: {},
            unmatched: paths,
            too_large: [],
            note: tr`JSON 값이 아니라 경로 조회를 할 수 없습니다. 기본 모드(문자 창)로 읽으세요.`,
          }));
        }
        // 고른 항목들의 합계도 툴 결과 한도를 넘을 수 있다 — 넘는 건 싣지 않고 크기와 함께 보고한다.
        const budget = max_chars && max_chars > 0 ? Math.min(max_chars, MAX_TEXT_CHARS) : SAFE_TEXT_CHARS;
        const { matched, unmatched, tooLarge, returnedSize } = pickPaths(parsed.data, paths, budget);
        const notes: string[] = [];
        const unmatchedNote = unmatched.length
          ? tr`찾지 못한 경로 ${unmatched.length}개: ${unmatched.join(', ')} — keys_only로 실제 항목명을 확인하세요.`
          : '';
        if (unmatchedNote) notes.push(unmatchedNote);
        if (tooLarge.length) {
          notes.push(
            tr`예산(${budget.toLocaleString()}자)을 넘어 제외된 경로: ` +
              tooLarge.map((t) => tr`${t.path}(${t.size.toLocaleString()}자)`).join(', ') +
              tr` — 나눠서 요청하거나 max_chars를 키우세요.`,
          );
        }
        // 예산은 압축 JSON 으로 재는데 응답은 들여쓴 JSON 이다 — 넘을 때만 들어가는 것만 싣는다(src/context/read-budget.ts)
        return ok(fitPathsResponse({
          ...meta,
          is_json: true,
          matched,
          // 못 찾은 것·못 실은 것은 **항상** 실린다(빈 배열이라도) — 확인을 건너뛰지 않도록.
          unmatched,
          too_large: tooLarge,
          returned_size: returnedSize,
          ...(notes.length ? { note: notes.join(' ') } : {}),
        }, unmatchedNote).payload);
      }

      // ─── (3) 기본: 문자 창 ─────────────────────────────────
      // max_chars 상한(100,000)이 응답 한도보다 크고 이스케이프로도 불어난다 — 넘을 때만 같은 offset 에서 실을 수 있는 만큼(fitWindow)
      const win = sliceText(raw, offset, max_chars);
      const looksJson = raw.trimStart().startsWith('{') || raw.trimStart().startsWith('[');
      const jsonNote = tr`⚠️ JSON 값이라 이 조각만으로는 파싱되지 않습니다 — keys_only=true로 항목을 보고 paths로 골라 받는 편이 낫습니다.`;
      const build = (w: typeof win, fullSize: number | null) => {
        const legacy = {
          ...meta,
          value: w.text,
          offset: w.offset,
          returned: w.returned,
          truncated: w.truncated,
          ...(w.truncated
            ? {
                next_offset: w.nextOffset,
                note:
                  tr`값이 ${w.totalSize.toLocaleString()}자로 커서 ${w.returned.toLocaleString()}자만 반환했습니다. ` +
                  tr`offset=${w.nextOffset}로 이어 읽으세요. ` +
                  (looksJson
                    ? jsonNote
                    : tr`일부만 고치더라도 set_context는 전체 대체이니, 이어 읽어 전체를 확보한 뒤 쓰세요.`),
              }
            : {}),
        };
        return fullSize === null
          ? legacy
          : shapeWindow({ legacy, field: 'value', requested: win, w, fullSize, summaryRest: contextSummaryRest(), tail: looksJson ? jsonNote : undefined });
      };
      return ok(fitWindow(raw, win, build).payload);
    },
  );
}
