// Shared report storage-row shaping — used by the MCP get_report tool and the REST
// report routes so the stored-row type, the SELECT column aliases, and the block-JSON
// response shaping stay in one place (they were hand-copied in both).
import {
  STATUS_COLS,
  STATUS_JOIN,
  decorateRows,
  statusFilterSql,
  unknownStates,
  type HiddenMode,
} from './status-sql';
import { CATEGORY_COLS, CATEGORY_JOIN, categoryFilterSql, unknownCategories } from './category-sql';

export interface StoredReportRow {
  id: number;
  workspaceId: string;
  agentId: string | null;
  template: string;
  name: string | null;
  title: string;
  data: string;
  createdAt: string | null;
}

// SELECT column aliases that yield a StoredReportRow from the `reports` table
// (snake_column AS camelField) — for raw sqlite.prepare() queries.
export const REPORT_COLS =
  'id, workspace_id AS workspaceId, agent_id AS agentId, template, name, title, data, created_at AS createdAt';

// ─── 목록 쿼리 공용 조각 (REST /workspaces/:ws/reports · MCP list_reports) ──
// 두 표면이 같은 규칙을 쓰도록 한 곳에 둔다(손복제로 어긋나던 것 방지).
//
// 즐겨찾기·상태는 모두 (workspace_id, name)에 걸린다. 상태(종료 포함 — 0030 에서 report_closed 를 넓혔다)는
// **status_report_id >= 현재 행 id** 일 때만 유효 — 목록 행은 항상 그 name의 최신본이므로, 새 버전이 등록되면
// (id가 커지면) 조건이 깨져 자동으로 풀린다. 상태 규칙은 status.ts · SQL 조각은 status-sql.ts.
// 대분류(drizzle/0049 · 기획 #2785)도 같은 (workspace_id, name) 에 걸린다 — 고른 줄 › 최신 판의 템플릿 기본값(category-sql.ts).
export const REPORT_MARK_JOINS =
  `LEFT JOIN report_favorites fav ON fav.workspace_id = r.workspace_id AND fav.name = r.name
   ${STATUS_JOIN}
   ${CATEGORY_JOIN}`;

export const REPORT_MARK_COLS =
  `CASE WHEN fav.name IS NULL THEN 0 ELSE 1 END AS favorite,
   ${STATUS_COLS},
   ${CATEGORY_COLS}`;

/** How many versions share the row's name (1 for an unnamed report) */
export const REPORT_VERSIONS_COL =
  `CASE WHEN r.name IS NULL THEN 1
        ELSE (SELECT COUNT(*) FROM reports x WHERE x.workspace_id = r.workspace_id AND x.name = r.name)
   END AS versions`;

export interface ReportListFilter {
  workspace: string;
  hidden: HiddenMode;
  states?: string[];
  categories?: string[];
  /** Only reports this agent registered (MCP list_reports from_agent_id) */
  agentId?: string;
  /** Only reports older than this id (MCP list_reports before_id) */
  beforeId?: number;
}

/**
 * FROM · WHERE of the report list — which rows are listed is decided here only (REST /workspaces/:ws/reports · its total · MCP
 * list_reports; audit #3780 C1-8: each surface had its own copy). A named report is listed as its latest version.
 * Each surface keeps its own SELECT columns — their order is the order of the response fields.
 */
export function reportListFrom(f: ReportListFilter): { from: string; args: unknown[] } {
  const args: unknown[] = [f.workspace];
  let more = '';
  if (f.agentId !== undefined) {
    more += ' AND r.agent_id = ?';
    args.push(f.agentId);
  }
  if (f.beforeId !== undefined) {
    more += ' AND r.id < ?';
    args.push(f.beforeId);
  }
  const from = `FROM reports r
       LEFT JOIN agents a ON a.id = r.agent_id
       ${REPORT_MARK_JOINS}
      WHERE r.workspace_id = ?${more}
        AND (r.name IS NULL
             OR r.id = (SELECT MAX(m.id) FROM reports m WHERE m.workspace_id = r.workspace_id AND m.name = r.name))
        ${statusFilterSql({ hidden: f.hidden, states: f.states })}
        ${categoryFilterSql(f.categories)}`;
  return { from, args };
}

/**
 * 목록 거르개 인자 읽기(REST 쿼리 · MCP 인자 공용). `closed` 는 옛 이름 — 종료 하나뿐이던 때의 include/only 를
 * 이제 "숨기는 상태 전부"(종료·이관·대체·폐기·철회)로 읽는다(대시보드·include_closed 가 그 뜻으로 써 왔다).
 */
export function hiddenModeOf(v: unknown): HiddenMode {
  return v === 'only' ? 'only' : v === 'include' || v === true ? 'include' : 'hide';
}
export { statusFilterSql, unknownStates, decorateRows, categoryFilterSql, unknownCategories, type HiddenMode };

export interface ReportJson {
  id: number;
  workspaceId: string;
  agentId: string | null;
  template: string;
  name: string | null;
  title: string;
  meta: Record<string, unknown> | null;
  blocks: unknown[];
  createdAt: string | null;
}

// Parse a stored row's JSON `data` and shape the full block-JSON response. Returns
// null when `data` is corrupt (each caller maps that to its own error). Does NOT
// normalize timestamps — the REST caller wraps the result with normalizeTimestamps;
// the MCP tool returns createdAt as stored.
export function shapeReport(row: StoredReportRow): ReportJson | null {
  let parsed: { meta?: Record<string, unknown> | null; blocks?: unknown[] };
  try {
    parsed = JSON.parse(row.data);
  } catch {
    return null;
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    template: row.template,
    name: row.name,
    title: row.title,
    meta: parsed.meta ?? null,
    blocks: parsed.blocks ?? [],
    createdAt: row.createdAt,
  };
}

// ─── 읽기 창 (MCP get_report) ────────────────────────────────────────────────
//
// **쓰기 한도와 읽기 한도가 다르다.** register_report 는 16MB 까지 받고 길이 검사도 없는데,
// get_report 가 `ok()` 로 pretty-print 한 큰 결과는 MCP 클라이언트가 그대로 싣지 못한다 — 그때 판은 **토큰 한도**로
// 결과 전체를 거부했고(아래 09-10), 지금 판은 거부 대신 파일로 돌린다(아래 11-12).
// 즉 "등록은 됐는데 에이전트가 못 읽는" 리포트가 생긴다 — shared_context 가 이미 겪은 비대칭이고
// (그쪽은 keys_only/paths/문자창으로 고쳤다) 리포트 쪽은 안 고쳐져 있었다.
//
// 경계 실측(2026-09-10, 이 저장소의 클라이언트 · 그때 판):
//     49,728자 → 성공   ·   60,695자 → 거부(과거 get_context)   ·   88,491자 → 거부(#298)
// ⇒ 경계는 (49,728, 60,695] 안에 있다. 기본 임계값을 **40,000** 으로 둔다(여유 약 20%).
// 다시 잰 것(2026-11-12 · 리포트 #2211 중-13 · Claude Code 2.1.321): 5만 자(UTF-16 = renderedSize 와 같은 단위) 이하는 늘
//     그대로 받는다 · 넘으면 늘 **파일로 저장하고 자리만 알린다**(토큰 > 25,000 이면 MCP 층 오류 줄만 · 아니면 앞 2KB 미리보기) —
//     거부는 아니지만 본문이 대화에 안 실린다. 40,000 은 그대로 둔다: 그 문턱 아래 여유이고, 파일로 돌리느니 허브가 나눠 주고
//     이어 받는 길을 알리는 편이 낫다.
//
// ⚠️ 이 값은 **불변식이 아니라 클라이언트에 대한 사실**이다 — 클라이언트가 바뀌면 달라진다.
//    그래서 소스에 얼리지 않고 env 로 뺀다(`REPORT_SAFE_CHARS`). 라이브 실측(220 최신본)에서
//    이 임계에 걸리는 것은 **#298 하나**뿐이고, 그건 지금도 못 읽는 판이다 — 회귀가 아니다.
export const REPORT_SAFE_CHARS = Number(process.env.REPORT_SAFE_CHARS) || 40_000;

/** get_report 응답이 실제로 얼마나 큰가 — `ok()` 가 pretty-print 하므로 저장 바이트가 아니다. */
export function renderedSize(json: unknown): number {
  return JSON.stringify(json, null, 2).length;
}

export interface BlockIndexEntry {
  i: number;
  type: string;
  size: number;
  /** 사람이 어느 블록인지 알아보게 하는 최소 단서. 본문이 아니라 **라벨**이다. */
  label: string | null;
}

/** 블록 색인 — 값 대신 "무엇이 몇 번에 얼마나 있나"만. 실측 #298: 88,249자 → 2,849자(3.2%). */
export function blockIndex(blocks: unknown[]): BlockIndexEntry[] {
  return blocks.map((b, i) => {
    const o = (b ?? {}) as Record<string, unknown>;
    const label = ['title', 'subTitle', 'num', 'text', 'name'].reduce<string | null>((acc, k) => {
      if (acc !== null) return acc;
      const v = o[k];
      return typeof v === 'string' && v.length > 0 ? v.slice(0, 60) : null;
    }, null);
    return { i, type: typeof o.type === 'string' ? o.type : 'unknown', size: JSON.stringify(b).length, label };
  });
}

/** 고른 블록만. ⛔ 범위 밖 인덱스를 조용히 버리지 않는다 — unmatched 로 되돌려준다. */
export function selectBlocks(
  blocks: unknown[],
  want: number[],
): { picked: { i: number; block: unknown }[]; unmatched: number[] } {
  const picked: { i: number; block: unknown }[] = [];
  const unmatched: number[] = [];
  for (const i of want) {
    if (Number.isInteger(i) && i >= 0 && i < blocks.length) picked.push({ i, block: blocks[i] });
    else unmatched.push(i);
  }
  return { picked, unmatched };
}

// ─── 버전 목록 (REST /workspaces/:ws/reports/versions · MCP list_report_versions) ──
// reports 는 append-only 다 — 같은 name 의 각 판이 그대로 남아 있고 "최신본"은 읽을 때
// MAX(id) 로 계산된다. 목록·검색은 그 최신본만 보여주므로, **옛 판은 있는데 도달 수단이
// 없는** 상태였다. 여기가 그 도달 수단이다.
//
// ⚠️ **`data` 를 SELECT 하지 않는다.** 26판·최대 67KB 그룹 실측: 메타만 0.050ms →
//    json_extract(tag)+length(data) 까지 6.143ms → `data` 통째면 그보다 크다. 비용은
//    파싱이 아니라 **페이지 읽기**다.
// ⚠️ **본문을 거치는 칸이 셋 있었다**(10-28 루프 멈춤 조사 · 라이브 읽기 전용 실측 139판 · 19MB name = 115ms):
//    tag · blocks(본문 JSON 파싱) · length(data)(글자를 세려고 본문을 끝까지 읽음) · 그리고 created_at — 칸 순서가
//    title · data · created_at 이라 data 뒤 칸은 본문을 따라가야 닿는다. 그래서 바탕 칸은 본문을 안 거친다:
//    크기 = octet_length(data)(바이트 · 행 머리의 길이만 본다) · 날짜 = 색인(workspace_id, name, id, created_at — drizzle/0037).
//    → 같은 name 5.4ms. tag · blocks 는 detail='full' 일 때만 판마다, 'summary' 면 최신 한 판만(0.6ms).
//    ⛔ 색인에서 id 를 빼지 마라 — (…, name, created_at) 만이면 최신본(ORDER BY id DESC LIMIT 1 · 본문 포함)이 정렬 단계로
//    그 name 의 판 본문을 전부 읽는다(사본 2.8 → 30ms) · ⛔ 옛 (workspace_id, name) 색인을 되살리지 마라(SQLite 가 그것을 골라
//    이득 0) — 시험 test/report-versions.test.ts §6(EXPLAIN) · 돌연변이 test/mutations/report-versions-detail.ts.
// ⚠️ **이 API 를 폴링 경로에 넣지 말 것** — REST 와 MCP 가 한 프로세스라 그 시간만큼 둘 다 멈춘다.
export const VERSION_COLS = `id, title, created_at AS createdAt, agent_id AS agentId, octet_length(data) AS size`;
const VERSION_TAG_COLS = `json_extract(data, '$.meta.tag') AS tag, json_array_length(data, '$.blocks') AS blocks`;

/**
 * 판 목록의 자세함 — `full` = 판마다 tag · blocks · tagChanged(마일스톤 ★ · 대시보드 판 이력 패널) ·
 * `summary` = 최신 판만 tag · blocks, 옛 판은 번호 · 날짜 · 제목 · 저자 · 크기(소유자 10-28 "최신판만 · 나머지는 서머리 + 날짜").
 * 기본은 부르는 쪽이 정한다 — MCP list_report_versions = summary · REST(대시보드) = full(`?detail=summary` 도 받는다).
 * 판 이력 패널의 ★ = 마일스톤(tagChanged) — 목록 카드의 ★ 즐겨찾기(report_favorites)와는 무관하다.
 */
export const VERSION_DETAILS = ['summary', 'full'] as const;
export type VersionDetail = (typeof VERSION_DETAILS)[number];

export interface ReportVersion {
  id: number;
  /** 판 번호 — 1 = 첫 판(id 오름차순 차례) · get_report(workspace, name, version) 이 받는 값 */
  version: number;
  title: string;
  createdAt: string | null;
  agentId: string | null;
  /** full = 모든 판 · summary = 최신 판에만 */
  tag?: string | null;
  /** 이 판에서 tag 가 앞 판과 달라졌나 = 저자가 선언한 마일스톤. 최초판은 항상 true. full 에만. */
  tagChanged?: boolean;
  /** full = 모든 판 · summary = 최신 판에만 */
  blocks?: number | null;
  /** 본문 바이트(UTF-8) */
  size: number;
  /**
   * 앞 판 대비 크기 변화율 **퍼센트**(소수 1자리, **부호 있음**) — 늘었으면 양수, 줄었으면 음수.
   * 최초판은 비교 대상이 없어 null. 0 은 유효값이다(내용은 바뀌었는데 크기가 같은 경우).
   *
   * ⚠️ 처음엔 절대값이었다. 그러면 **줄어든 판을 늘어난 것으로 읽는다** — 라이브 실측
   * #283 39,695B → #284 29,528B 인데 값이 25.6 이라 "+25.6%"로 보고된다. UI 는 인접 판의
   * size 로 방향을 복구할 수 있었지만 **MCP 로 읽는 에이전트에겐 그런 장치가 없어서**,
   * 방향을 값 자체에 담는다.
   */
  deltaPct: number | null;
}

/**
 * REST `/reports/:id/versions`(기본 detail=full · 대시보드)의 한 판 — tag · tagChanged · blocks 가 **늘** 있다(summary 에선 최신 판에만이라
 * 위 interface 에선 선택 칸). hub-ui `versionFormat.ts` 의 `ReportVersion` 과 타입 게이트(`hub-ui/test/report-version-panel.test.tsx`)로 맞춘다.
 */
export type ReportVersionFull = {
  [K in keyof ReportVersion]-?: K extends 'tag' | 'tagChanged' | 'blocks' ? Exclude<ReportVersion[K], undefined> : ReportVersion[K];
};

type VersionRow = { id: number; title: string; createdAt: string | null; agentId: string | null; size: number };
type VersionTags = { tag: string | null; blocks: number | null };

/**
 * 한 name 의 모든 판을 **id 내림차순**(최신이 맨 위)으로 반환한다.
 *
 * - 정렬이 `created_at` 이 아니라 **id** 인 이유: id 가 발행 순서의 정본이고 타임스탬프는
 *   포맷이 섞여 있다(툴 계층은 ISO+Z, DB 기본값은 CURRENT_TIMESTAMP).
 * - `closed`(종료)는 **보지 않는다**. 종료는 목록에서 감추는 상태지 이력과 무관하다.
 * - tagChanged·deltaPct·version 은 SQL 이 아니라 여기서 인접 쌍 · 차례로 계산한다 — REST 와 MCP 가
 *   같은 규칙을 쓰게 하려고(손복제로 어긋나던 것을 이 파일로 모았다).
 * - `detail` — 위 `VersionDetail`. deltaPct 는 두 모드 모두(크기는 본문을 안 거친다).
 */
export function listVersions(sqlite: SqliteLike, workspaceId: string, name: string, detail: VersionDetail = 'full'): ReportVersion[] {
  const full = detail === 'full';
  const rows = sqlite
    .prepare(`SELECT ${VERSION_COLS}${full ? `, ${VERSION_TAG_COLS}` : ''} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC`)
    .all(workspaceId, name) as (VersionRow & Partial<VersionTags>)[];
  const latest =
    !full && rows.length ? (sqlite.prepare(`SELECT ${VERSION_TAG_COLS} FROM reports WHERE id = ?`).get(rows[0].id) as VersionTags) : null;

  return rows.map((r, i) => {
    const older = rows[i + 1]; // 배열이 최신순이므로 다음 원소가 **앞 판**이다
    const base = { id: r.id, version: rows.length - i, title: r.title, createdAt: r.createdAt, agentId: r.agentId };
    // 부호 유지 (§ReportVersion.deltaPct) · 최초판은 비교 대상이 없어 null
    const deltaPct = older ? Math.round(((r.size - older.size) / Math.max(older.size, 1)) * 1000) / 10 : null;
    if (full) {
      // 최초판 = 항상 마일스톤 · null↔값 전환도 변화다
      return { ...base, tag: r.tag ?? null, blocks: r.blocks ?? null, size: r.size, tagChanged: older ? r.tag !== older.tag : true, deltaPct };
    }
    return i === 0 && latest ? { ...base, tag: latest.tag, blocks: latest.blocks, size: r.size, deltaPct } : { ...base, size: r.size, deltaPct };
  });
}

/** better-sqlite3 Database 중 이 파일이 쓰는 부분만 (테스트에서 갈아끼울 필요 없이 타입만 좁힌다) */
export interface SqliteLike {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown };
}

/**
 * 판 번호(1 = 첫 판 · `ReportVersion.version`) → 그 판의 id. 없으면 null. 색인만 읽는다(본문 안 거침).
 * get_report(workspace, name, version) · REST `/workspaces/:ws/reports/latest?name=&version=` 이 같은 함수를 쓴다.
 */
export function versionIdOf(sqlite: SqliteLike, workspaceId: string, name: string, version: number): number | null {
  if (!Number.isInteger(version) || version < 1) return null;
  const r = sqlite
    .prepare('SELECT id FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id LIMIT 1 OFFSET ?')
    .get(workspaceId, name, version - 1) as { id: number } | undefined;
  return r?.id ?? null;
}

/** 그 name 의 판 수 — 판 번호가 범위 밖일 때 알려 주려고. 색인만 읽는다. */
export function versionCountOf(sqlite: SqliteLike, workspaceId: string, name: string): number {
  return (sqlite.prepare('SELECT COUNT(*) AS n FROM reports WHERE workspace_id = ? AND name = ?').get(workspaceId, name) as { n: number }).n;
}
