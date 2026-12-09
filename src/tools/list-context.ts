import { z } from 'zod';
import { sqlite } from '../db';
import { ok } from './_response';
import { RESPONSE_SAFE_CHARS, ROW_TEXT_HEAD, headText, shapeRows } from './response-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

// list_context — 응답 예산 · 좁히기(리포트 #2211 메시지-8 · 묶음 L · 11-16). 다른 목록 툴(list_agents · list_reports)과 같은 줄이기:
//   ① 인자 없이 부르면 **예전과 바이트까지 같은 응답**(한도 안이면) — 같은 행 · 같은 순서(색인 idx_shared_context_workspace = rowid 순) · 같은 칸.
//   ② prefix = key 접두로 거르기(순서 그대로) · limit · after_key 를 주면 **key 순**(이어 받기 = next_after_key — 커서가 서려면 순서 계약이 있어야 한다).
//   ③ 한도를 넘으면 summary 를 앞 160자로 줄이고(too_large) 그래도 넘으면 key 순 앞부분만 + next_after_key(최소 1줄 · shapeRows).
//   ④ size = 값 글자 수(JS length · UTF-16 단위 — 예전 그대로)를 **SQL 에서** 센다 — 옛 판은 워크스페이스의 값을 전부(값 상한 100만 자)
//      JS 로 읽어 길이만 썼다. SQLite length() 는 코드포인트를 세서 BMP 밖 글자(이모지)가 든 값만 다르다(라이브 159 중 8 · 11-16 읽기 전용)
//      → 그런 값(GLOB 로 가른다)만 따로 읽어 JS length 로. ⛔ 그냥 length() 로 바꾸지 마라 — 응답 바이트가 바뀐다.
export const LIST_CONTEXT_MAX_LIMIT = 500;

/** BMP 밖 글자가 하나라도 있으면 맞는 GLOB(SQLite GLOB 의 [a-b] 는 코드포인트로 견준다) — 소스에 그 글자를 직접 쓰지 않는다 */
const ASTRAL_GLOB = `*[${String.fromCodePoint(0x10000)}-${String.fromCodePoint(0x10ffff)}]*`;

interface CtxRow {
  rid: number;
  key: string;
  summary: string | null;
  summaryUpdatedAt: string | null;
  ownerId: string | null;
  updatedAt: string | null;
  /** 값 길이(JS) — -1 = BMP 밖 글자가 있어 따로 잰다 */
  size: number;
}

export interface ContextItem {
  key: string;
  summary: string | null;
  summary_updated_at: string | null;
  owner_id: string | null;
  updated_at: string | null;
  size: number;
}

/** 그 워크스페이스의 행(값 없이) — **key 순**(after_key 뒤만) · rid = rowid(예전 순서로 되돌릴 때) */
export function contextRows(workspace: string, prefix?: string, afterKey?: string): CtxRow[] {
  const where = ['workspace_id = ?'];
  const args: unknown[] = [ASTRAL_GLOB, workspace];
  if (prefix !== undefined) {
    where.push('substr(key, 1, length(?)) = ?');
    args.push(prefix, prefix);
  }
  if (afterKey !== undefined) {
    where.push('key > ?');
    args.push(afterKey);
  }
  const rows = sqlite
    .prepare(
      `SELECT rowid AS rid, key, summary, summary_updated_at AS summaryUpdatedAt, owner_id AS ownerId, updated_at AS updatedAt,
              CASE WHEN value IS NULL THEN 0 WHEN value GLOB ? THEN -1 ELSE length(value) END AS size
         FROM shared_context WHERE ${where.join(' AND ')} ORDER BY key`,
    )
    .all(...args) as CtxRow[];
  const one = sqlite.prepare('SELECT value FROM shared_context WHERE workspace_id = ? AND key = ?');
  for (const r of rows) {
    if (r.size >= 0) continue;
    const v = (one.get(workspace, r.key) as { value: string | null } | undefined)?.value;
    r.size = v?.length ?? 0;
  }
  return rows;
}

/** prefix 에 맞는 행 수(커서와 무관 — 응답의 total) */
function contextCount(workspace: string, prefix?: string): number {
  return (
    sqlite
      .prepare(`SELECT COUNT(*) AS n FROM shared_context WHERE workspace_id = ?${prefix !== undefined ? ' AND substr(key, 1, length(?)) = ?' : ''}`)
      .get(...(prefix !== undefined ? [workspace, prefix, prefix] : [workspace])) as { n: number }
  ).n;
}

const itemOf = (r: CtxRow): ContextItem => ({
  key: r.key,
  summary: r.summary ?? null,
  // 요약이 마지막으로 바뀐 시점(0024). null = 모름.
  // updated_at 과 벌어져 있으면 값만 여러 번 고쳐 요약이 낡았을 후보다 —
  // patch_context 는 summary 를 보존하며 updated_at 만 올리므로 그 차이가 유일한 신호다.
  summary_updated_at: r.summaryUpdatedAt ?? null,
  owner_id: r.ownerId,
  updated_at: r.updatedAt,
  size: r.size,
});

export function registerListContext(server: McpServer) {
  server.registerTool(
    'list_context',
    {
      title: 'List Context',
      description: '워크스페이스 내 공유 컨텍스트 목록을 조회합니다. value 없이 key, summary, size만 반환하여 토큰을 절약합니다. 상세 내용이 필요하면 get_context로 개별 조회하세요. '
        + 'summary_updated_at 이 updated_at 보다 한참 옛날이면 값만 여러 번 고쳐 **요약이 낡았을 후보**입니다 — set_context_summary 로 값 재전송 없이 바로잡으세요. '
        + `prefix(key 접두)로 좁힐 수 있고, limit(1~${LIST_CONTEXT_MAX_LIMIT}) · after_key 를 주면 key 순으로 나눠 받습니다(이어 받기 = 응답의 next_after_key). `
        + `응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 summary 를 앞 ${ROW_TEXT_HEAD}자로 줄이고(too_large) 그래도 넘으면 key 순 앞부분만 싣고 next_after_key 를 줍니다.`,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        prefix: z.string().optional().describe('key 접두(선택) — 이 글자로 시작하는 key 만'),
        limit: z.number().int().min(1).max(LIST_CONTEXT_MAX_LIMIT).optional().describe(`최대 개수(선택 · 1~${LIST_CONTEXT_MAX_LIMIT}) — 주면 key 순`),
        after_key: z.string().optional().describe('이어 받기(선택) — 이 key 보다 뒤(key 순)인 것만 · 응답의 next_after_key'),
      },
    },
    async ({ workspace, prefix, limit, after_key }) => {
      const rows = contextRows(workspace, prefix, after_key);
      const narrowed = prefix !== undefined || limit !== undefined || after_key !== undefined;
      const keyOrder = limit !== undefined || after_key !== undefined;
      // 예전 순서 = rowid(색인 idx_shared_context_workspace 의 순서) · key 순은 limit · after_key 를 줄 때만
      const listed = keyOrder ? rows : [...rows].sort((a, b) => a.rid - b.rid);
      const page = limit !== undefined ? listed.slice(0, limit) : listed;
      const more = page.length < listed.length;
      const total = after_key !== undefined ? contextCount(workspace, prefix) : rows.length;
      const items = page.map(itemOf);
      const echo = prefix !== undefined ? { prefix } : {};

      const legacy = narrowed
        ? { workspace, ...echo, count: items.length, total, contexts: items, next_after_key: more ? page[page.length - 1].key : null }
        : { workspace, count: items.length, contexts: items };

      // ⭐ 응답 예산(src/tools/response-budget.ts) — 넘으면 key 순 앞부분(인자 없이 불렀어도 — 이어 받기가 key 순이라)
      const keyed = keyOrder ? page : rows;
      const shaped = shapeRows({
        legacy,
        n: keyed.length,
        build: (k, fullSize) => {
          const cut = k < keyed.length || more;
          const next = k < keyed.length ? keyed[k - 1].key : more ? page[page.length - 1].key : null;
          return {
            workspace,
            ...echo,
            count: k,
            total,
            mode: 'rows' as const,
            too_large: true as const,
            rendered_size: fullSize,
            limit: RESPONSE_SAFE_CHARS,
            truncated: cut,
            next_after_key: next,
            note:
              tr`통째로 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
              tr`summary 는 앞 ${ROW_TEXT_HEAD}자만 실었습니다.` +
              (next !== null
                ? tr` key 순으로 앞 ${k}개만 실었습니다 — 이어 받기: list_context(workspace=${JSON.stringify(workspace)}${prefix !== undefined ? `, prefix=${JSON.stringify(prefix)}` : ''}, after_key=${JSON.stringify(next)}, limit=${k}).`
                : ''),
            contexts: keyed.slice(0, k).map((r) => ({ ...itemOf(r), summary: headText(r.summary) })),
          };
        },
      });
      return ok(shaped.payload);
    },
  );
}
