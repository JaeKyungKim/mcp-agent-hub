// 허브 문서 검색 — 색인 갱신 + 질의. DB 접근은 여기에만 둔다(청킹 판정은 chunk.ts 순수 함수).
//
// 트랜잭션: captureSnapshot 과 같은 규약 — **자체 트랜잭션을 열지 않는다.** 호출부(set/patch/
// delete_context · register_report)의 트랜잭션 안에서 불려 같이 커밋되거나 같이 롤백된다.
// 그래야 "본문은 바뀌었는데 색인은 옛것"이 원리적으로 불가능하다.
//
// search_chunks 는 drizzle 스키마에 두지 않고 raw SQL 로 다룬다 — 짝인 search_fts 가 FTS5
// 가상테이블이라 어차피 모델링되지 않고, 둘은 트리거로 묶인 한 덩어리라 한 모듈이 통째로 소유하는
// 편이 갈라질 자리가 적다(snapshots.ts 가 prune 을 raw SQL 로 하는 것과 같은 선례).
import { sqlite } from '../db';
import { chunkContextValue, chunkEntry, chunkMessage, chunkReport, type Chunk } from './chunk';
import { statusOf } from '../reports/status-store';
import { tr } from '../i18n';

/** 색인 · 검색 결과 종류 — 메시지 · 엔트리는 ④(2026-10-19) */
export type SearchKind = 'context' | 'report' | 'message' | 'entry';

/** 색인이 **덮지 않는** 지식 타입 — 응답에 항상 실어 "없다"와 "안 찾았다"를 구분시킨다. */
export const NOT_INDEXED = ['feature_guides', 'tech'] as const;

/** 스니펫 길이 상한(계약). 검색은 위치만 답하고 값은 정본에서 읽는다 — 상한이 없으면 그 경계가 무너진다. */
export const MAX_SNIPPET_CHARS = 300;
const SNIPPET_TOKENS = 16; // FTS5 snippet() 상한은 64

// ─── 색인 갱신 ────────────────────────────────────────────

/** 한 문서의 청크를 통째로 교체한다(지우고 다시 넣기). 부분 갱신을 하지 않는 이유는 patch_context 와 같다 — 부분이 곧 조용한 불일치다. */
function replaceChunks(kind: SearchKind, workspace: string, ref: string, docId: string | null, chunks: Chunk[]): void {
  sqlite
    .prepare('DELETE FROM search_chunks WHERE kind = ? AND workspace_id = ? AND ref = ?')
    .run(kind, workspace, ref);
  if (!chunks.length) return;
  const ins = sqlite.prepare(
    'INSERT INTO search_chunks (kind, workspace_id, ref, item, doc_id, body) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const c of chunks) ins.run(kind, workspace, ref, c.item, docId, c.body);
}

/** 컨텍스트 키 1개를 재색인. value=null 이면 삭제된 키 — 청크도 지운다. */
export function indexContextKey(workspace: string, key: string, value: string | null): void {
  replaceChunks('context', workspace, key, null, value === null ? [] : chunkContextValue(key, value));
}

/**
 * 리포트 1건을 재색인. ref 는 name(없으면 '#<id>') — **같은 name 의 옛 판은 이 교체로 자동 퇴출**된다.
 * 그래서 "최신본만 색인"이 별도 정리 작업 없이 성립한다.
 */
export function indexReport(workspace: string, name: string | null, id: number, title: string, data: string): void {
  const ref = name && name.trim() ? name : `#${id}`;
  replaceChunks('report', workspace, ref, String(id), chunkReport(ref, title, data));
}

/**
 * 메시지 1건을 색인(④) — **보이는 워크스페이스마다** 한 벌(워크스페이스 메시지 = 그 워크스페이스 · DM = 보낸 쪽 + 받는 쪽들).
 * 검색은 메시지를 부른 쪽 워크스페이스 것만 보여 주므로(소유자 10-19) 청크가 놓인 워크스페이스가 곧 볼 수 있는 곳이다.
 * hub: 알림(fromSystem)은 색인하지 않는다 · 메시지는 바뀌지 않아 같은 번호를 다시 넣으면 교체(되채우기가 몇 번 돌아도 같다).
 */
export function indexMessage(m: { id: number; content: string | null; fromSystem?: string | null }, workspaces: Iterable<string | null | undefined>): void {
  if (m.fromSystem) return;
  const chunks = chunkMessage(m.content ?? '');
  for (const ws of new Set([...workspaces].filter((w): w is string => !!w))) replaceChunks('message', ws, `#${m.id}`, String(m.id), chunks);
}

/** 메시지가 보이는 워크스페이스(되채우기용 — 보내기 훅은 대상의 워크스페이스를 이미 안다) — 그 메시지 워크스페이스 + DM 이면 받는 쪽들 */
export function messageWorkspaces(m: { id: number; workspaceId: string | null; isDirect: boolean | number | null }): string[] {
  const out = new Set<string>(m.workspaceId ? [m.workspaceId] : []);
  if (m.isDirect) {
    const rows = sqlite
      .prepare('SELECT DISTINCT a.workspace_id AS ws FROM message_targets t JOIN agents a ON a.id = t.to_agent_id WHERE t.message_id = ?')
      .all(m.id) as Array<{ ws: string | null }>;
    for (const r of rows) if (r.ws) out.add(r.ws);
  }
  return [...out];
}

/** 엔트리 1건을 색인(④) — 본문은 DB 트리거로 바뀌지 않아 만들 때 한 번이면 된다 */
export function indexEntry(e: { id: number; workspace: string; summary?: string | null; decided?: string | null; pending?: string | null; next_actions?: string | null; pointers?: string | null }): void {
  replaceChunks('entry', e.workspace, `#${e.id}`, String(e.id), chunkEntry(e));
}

// ─── 질의 ────────────────────────────────────────────────

export interface SearchHit {
  kind: SearchKind;
  workspace: string;
  ref: string;
  item: string;
  doc_id: string | null;
  snippet: string;
  /** 복사해 붙이면 바로 열리는 다음 호출 — 회수는 문서를 열어야 끝난다. */
  open: string;
  /**
   * 리포트의 상태(2026-10-15 · 없으면 칸 없음) — 찾은 문서가 철회·폐기·이관·대체됐으면 열기 전에 안다.
   * 색인은 name 별 최신본만이라 그 판 기준 유효 상태다. 정본은 get_report 머리의 status.
   */
  status?: { state: string; label: string; notice: string };
}

export interface SearchOutcome {
  hits: SearchHit[];
  /** 매칭 청크 총수(limit 적용 전) — 상위 N만 보여줬다는 사실을 숨기지 않는다. */
  total: number;
  searched: string[];
  not_indexed: string[];
  scope: 'workspace' | 'all';
  /** 스코프를 좁혔을 때 **다른 워크스페이스의 적중 수만** — 내용은 안 주고 "저기 있다"만 알린다. */
  other_workspaces?: { workspace: string; hits: number }[];
  /** 원문 질의가 FTS5 문법에 안 맞아 구절로 감쌌으면 실제 쓴 질의를 밝힌다. */
  query_used?: string;
}

export class SearchQueryError extends Error {}

/** FTS5 구절 리터럴로 감싸기 — 내부 큰따옴표는 두 번 써서 이스케이프한다. */
function asPhrase(q: string): string {
  return `"${q.replace(/"/g, '""')}"`;
}

/**
 * 구절 + 접두 — 기호가 든 질의(`drizzle/0021` · `hub.db` · `코드-only`)는 FTS5 문법으로는 구절로만 돌 수 있는데, 구절만이면
 * **마지막 토큰에 붙은 조사**(`0021을` · `db에서` · `only로` — 아래 expandBareword 와 같은 까닭)를 놓친다(11-14 리포트 #2211 리포트-3).
 * FTS5 는 구절 뒤 `*` 를 마지막 토큰의 접두로 읽는다 → `"…" OR "…"*`(정확히 맞는 것이 bm25 로 앞에 · 빈 구절이어도 오류가 나지 않는다 —
 * 구절만으로 돌던 입력은 이 꼴로도 돈다). 무엇을 돌렸는지는 query_used 로 밝힌다.
 */
function asPhrasePrefix(q: string): string {
  const p = asPhrase(q);
  return `${p} OR ${p}*`;
}

/**
 * 낱말 하나짜리 맨 질의를 접두까지 넓힌다 — **한국어 조사 때문에 반드시 필요하다.**
 *
 * unicode61 은 한글도 라틴도 alnum 으로 보므로 `freshness가`·`snapshot을`·`코드-only로` 가
 * **통째로 한 토큰**이 된다. 그래서 `freshness` 로 정확히 찾으면 그 자리들이 통째로 안 보인다.
 * 라이브 실측(2026-08-13, 청크 2,702 · 토큰 281,680):
 *   전체 토큰의 1.51%가 "라틴+조사" 결합인데, **식별자별로는 정확 검색이 2~35%를 놓친다**
 *   (snapshot 35% · freshness 20% · blind 20% · immediate 14% · patch_context 10%).
 * 회수가 목적인 도구에서 20%를 놓치는 것은 안내문으로 넘길 일이 아니다 —
 * "접두를 쓰세요"라고 적어두고 호출자가 기억하기를 바라는 건 검출기를 하나 더 두는 것과 같다.
 *
 * 넓히는 것은 **연산자도 따옴표도 별표도 공백도 없는** 질의뿐이다. 호출자가 문법을 쓴 질의는
 * 그 의도가 명시적이므로 건드리지 않는다. 넓혔으면 query_used 로 반드시 밝힌다(조용한 변경 금지).
 */
function expandBareword(q: string): string | null {
  if (/[\s"*():^-]/.test(q) || /\b(AND|OR|NOT|NEAR)\b/.test(q)) return null;
  return `${q} OR ${q}*`;
}

const openHint = (h: { kind: SearchKind; workspace: string; ref: string; item: string; doc_id: string | null }) => {
  switch (h.kind) {
    case 'context':
      return `get_context(workspace="${h.workspace}", key="${h.ref}"${h.item ? `, paths=["${h.item}"]` : ''})`;
    case 'message':
      // 청크가 놓인 워크스페이스 = 부른 쪽 워크스페이스 = get_message 의 격리가 여는 곳(그 워크스페이스 메시지 · 그곳이 받은 DM)
      return `get_message(msg_id=${h.doc_id}, workspace="${h.workspace}")`;
    case 'entry':
      return `get_entry(entry_id=${h.doc_id}, workspace="${h.workspace}")`;
    default:
      return `get_report(id=${h.doc_id})`;
  }
};

/** 리포트 적중의 상태(이름 있는 리포트만 — 이름 없는 것은 ref 가 '#id' 라 상태가 없다). */
function reportStatusOf(r: { kind: SearchKind; workspace_id: string; ref: string; doc_id: string | null }) {
  if (r.kind !== 'report' || !r.doc_id || r.ref.startsWith('#')) return {};
  const s = statusOf(r.workspace_id, r.ref, Number(r.doc_id)).status;
  return s ? { status: { state: s.state, label: s.label, notice: s.notice } } : {};
}

interface Row {
  kind: SearchKind;
  workspace_id: string;
  ref: string;
  item: string;
  doc_id: string | null;
  snip: string;
}

/**
 * 검색. workspace 를 주면 그 워크스페이스로 좁히고(저장소 전체의 격리 불변식과 같게),
 * scope='all' 이면 조직 전역으로 연다.
 *
 * 질의 문자열은 에이전트 입력이라 FTS5 문법 오류가 날 수 있다(`drizzle/0021` 처럼 `/`가 든 식별자).
 * 그때 **하드 실패로 끝내지 않고** 통째로 구절 리터럴로 감싸 한 번 더 시도하고, 그 사실을
 * query_used 로 밝힌다 — 조용히 다른 질의를 돌리면 0건이 "없다"인지 "다르게 물었다"인지 모른다.
 */
export function searchHub(
  rawQuery: string,
  opts: { workspace?: string; scope?: 'workspace' | 'all'; limit?: number },
): SearchOutcome {
  const scope: 'workspace' | 'all' = opts.scope === 'all' || !opts.workspace ? 'all' : 'workspace';
  const limit = opts.limit ?? 10;
  // ⛔ 메시지는 scope 와 상관없이 **부른 쪽 워크스페이스 것만**(소유자 10-19 · 설계 ④ 리뷰 5) — 청크는 보이는 워크스페이스마다 놓였으므로
  //    workspace_id = 부른 쪽 이면 그 워크스페이스 메시지 + 그곳이 오간 DM 이다. workspace 없이 부르면 메시지는 찾지 않는다.
  //    엔트리 · 컨텍스트 · 리포트는 예전 규칙 그대로(scope=all 이면 전역 · 아니면 남은 수만).
  const callerWs = opts.workspace;
  const wsFilter =
    scope === 'workspace' ? ' AND c.workspace_id = ?' : callerWs ? " AND (c.kind <> 'message' OR c.workspace_id = ?)" : " AND c.kind <> 'message'";
  const wsArgs = scope === 'workspace' || callerWs ? [callerWs as string] : [];

  // 적중 고르기 = `ORDER BY f.rank`(FTS5 의 rank = 기본 bm25 — search_fts 에 rank 설정 없음) — 11-14 리포트 #2211 리포트-4: 옛 판은
  // `ORDER BY bm25(search_fts)` 라 SQLite 가 자기 정렬기로 상위 n 을 고르며 **그 n 에 드는 줄마다** snippet() 을 돌렸다(바이트코드 —
  // 들어오는 차례가 나쁘면 적중 전부 · 한 줄에 본문 최대 4,000자를 다시 토큰으로). rank 로 물으면 FTS5 가 순위 차례로 내주고 SQLite 는
  // 거르개를 지난 앞 n 줄만 읽어 snippet 은 실는 줄에만 돈다. 적중 · 차례(동점은 rowid 차례 그대로) · 스니펫은 옛 판과 바이트까지 같다
  // (test/search-snippet.test.ts — 옛 정렬과 대조 · 임시 정렬기 없음).
  const runOnce = (q: string) => {
    const rows = sqlite
      .prepare(
        `SELECT c.kind, c.workspace_id, c.ref, c.item, c.doc_id,
                snippet(search_fts, 0, '«', '»', '…', ${SNIPPET_TOKENS}) AS snip
           FROM search_fts f
           JOIN search_chunks c ON c.id = f.rowid
          WHERE search_fts MATCH ?${wsFilter}
          ORDER BY f.rank
          LIMIT ?`,
      )
      .all(q, ...wsArgs, limit) as Row[];
    const total = (
      sqlite
        .prepare(
          `SELECT COUNT(*) AS c FROM search_fts f JOIN search_chunks c ON c.id = f.rowid
            WHERE search_fts MATCH ?${wsFilter}`,
        )
        .get(q, ...wsArgs) as { c: number }
    ).c;
    return { rows, total };
  };

  const q = String(rawQuery ?? '').trim();
  // 이 글은 응답 message 로 실린다(MCP search_hub · REST /search) — 글의 언어 = tr
  if (!q) throw new SearchQueryError(tr`질의가 비어 있습니다.`);

  // 시도 순서: ① 낱말이면 접두까지 넓힌 것 → ② 원문 그대로 → ③ 통째 구절 + 접두(asPhrasePrefix · 11-14 리포트-3 — 옛 판은 구절만).
  // ③이 있는 이유: `drizzle/0021` 처럼 기호가 든 식별자는 ①②가 둘 다 FTS5 문법 오류다.
  // 어느 것을 실제로 돌렸는지는 query_used 로 밝힌다 — 조용히 다른 질의를 돌리면
  // 0건이 "없다"인지 "다르게 물었다"인지 호출자가 구분할 수 없다.
  const candidates = [expandBareword(q), q, asPhrasePrefix(q)].filter((c): c is string => !!c);
  let effective = '';
  let res: { rows: Row[]; total: number } | null = null;
  let lastErr: unknown;
  for (const cand of candidates) {
    try {
      res = runOnce(cand);
      effective = cand;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!res) throw new SearchQueryError(tr`질의를 해석할 수 없습니다: ${(lastErr as Error)?.message ?? ''}`);
  const used = effective === q ? undefined : effective;

  const hits: SearchHit[] = res.rows.map((r) => ({
    kind: r.kind,
    workspace: r.workspace_id,
    ref: r.ref,
    item: r.item,
    doc_id: r.doc_id,
    snippet: (r.snip ?? '').slice(0, MAX_SNIPPET_CHARS),
    open: openHint({ kind: r.kind, workspace: r.workspace_id, ref: r.ref, item: r.item, doc_id: r.doc_id }),
    ...reportStatusOf(r),
  }));

  const out: SearchOutcome = {
    hits,
    total: res.total,
    searched: callerWs ? ['context', 'reports', 'messages', 'entries'] : ['context', 'reports', 'entries'],
    not_indexed: [...NOT_INDEXED],
    scope,
    ...(used ? { query_used: used } : {}),
  };

  if (scope === 'workspace') {
    const q2 = effective; // 본 질의와 **같은 질의**로 세야 "여기 없고 저기 N건"이 일관된다
    try {
      out.other_workspaces = sqlite
        .prepare(
          `SELECT c.workspace_id AS workspace, COUNT(*) AS hits
             FROM search_fts f JOIN search_chunks c ON c.id = f.rowid
            WHERE search_fts MATCH ? AND c.workspace_id <> ? AND c.kind <> 'message'
            GROUP BY c.workspace_id ORDER BY hits DESC`,
        )
        .all(q2, opts.workspace as string) as { workspace: string; hits: number }[];
    } catch {
      out.other_workspaces = [];
    }
  }
  return out;
}
