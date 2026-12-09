import type { FastifyInstance, FastifyRequest } from 'fastify';
import { db, sqlite } from '../../db';
import { reports, reportFavorites, workspaces } from '../../db/schema';
import { and, eq } from 'drizzle-orm';
import {
  REPORT_COLS,
  REPORT_MARK_COLS,
  REPORT_MARK_JOINS,
  decorateRows,
  hiddenModeOf,
  statusFilterSql,
  unknownStates,
  categoryFilterSql,
  unknownCategories,
  shapeReport,
  listVersions,
  versionIdOf,
  versionCountOf,
  VERSION_DETAILS,
  type VersionDetail,
  type StoredReportRow,
} from '../../reports/store';
import { setReportStatus, statusEvents, statusOf } from '../../reports/status-store';
import { setReportCategory } from '../../reports/category-store';
import { CATEGORY_CHOSEN_COL } from '../../reports/category-sql';
import { stateCatalog } from '../../reports/status';
import { categoryList, templateList } from '../../reports/catalog';
import { CATEGORY_DEFAULT, REPORT_CATEGORIES } from '../../reports/templates';
import { clampLimit } from '../../util/limit';
import { clientIpOf } from '../../util/client-ip';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';

// 대시보드가 상태를 바꾼 줄 — 문 = 사람 세션(src/auth/access.ts) · 그래도 누가 쳤는지 ip·ua 를 남긴다(파일 관리 라우트와 같은 결 ·
// 브라우저가 아닌 ua(curl 등)가 확정·종료를 바꿨다면 사용자가 아니다).
const uaOf = (req: FastifyRequest) =>
  [...String(req.headers['user-agent'] ?? '?')]
    .map((c) => (c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f ? ' ' : c))
    .join('')
    .slice(0, 120);
const whoOf = (req: FastifyRequest) => `ip=${clientIpOf(req)}, ua=${uaOf(req)}`;

/** 리포트 한 판(JSON)에 그 name 의 상태를 붙인다 — 옛 주소로 들어와도 폐기·철회·이관을 보게. */
function withStatus<T extends { id: number; workspaceId: string; name: string | null }>(json: T) {
  const s = statusOf(json.workspaceId, json.name, json.id);
  return { ...json, status: s.status, lapsedStatus: s.lapsed };
}

// Reports are served as DATA (block JSON), not HTML. The hub-ui Reports tab
// renders the blocks natively in React. These endpoints are OPEN like the other
// Explorer APIs — global auth (backlog A) is applied uniformly, not per-route.
//
// `name` semantics: reports accumulate by id, but a stable `name` marks versions
// of one logical report. The list collapses same-name reports to their newest
// version (unnamed reports each stand alone), and /latest fetches the current one.

// Timestamp normalization is applied globally by the preSerialization hook
// (src/api/index.ts) — routes just return the shaped rows.
export function registerReportRoutes(app: FastifyInstance) {
  // ─── GET /workspaces/:ws/reports → { data: [meta...] } ──
  // Metadata only, latest-per-name. `versions` = how many share that name (1 for
  // unnamed). Re-registering with the same name updates in place from the list's view.
  // `project` is derived from the registering agent (agent_id → agents.project_id) so
  // a busy workspace's report list can be filtered by project in the UI. It is null
  // when the report has no agent (출처 미상). LEFT JOIN keeps such reports listed.
  // ⛔ 싼 변경 토큰(notModified)을 걸지 않는다 — decorateRows 가 **지금 시각**을 읽는다: 멈춤?(stalled) = 마지막 판·상태
  //    에서 STALL_DAYS 를 ms 로 넘었나 · 다시 볼 날 지남 = 오늘(현지 날짜). DB 가 가만히 있어도 아무 순간에 뒤집힌다
  //    (src/api/change-token.ts 머리). 본문 해시 ETag(3단계)는 그대로 듣고, 대시보드는 reports · report_status ·
  //    report_favorites 변경 이벤트 + 60초 안전망으로 다시 가져온다(LIVE_DEPS.reports).
  app.get<{
    Params: { ws: string };
    Querystring: { limit?: string; closed?: string; hidden?: string; status?: string; category?: string };
  }>(
    '/workspaces/:ws/reports',
    async (req, reply) => {
      const n = clampLimit(req.query.limit, 100, 500);
      // 숨기는 상태(종료·이관·대체·폐기·철회)는 **기본 숨김**. ?hidden=only|include 로 열람한다.
      // ?closed= 는 옛 이름(종료 하나뿐이던 때) — 같은 뜻으로 읽는다. ?status=a,b 는 그 상태만('active' = 상태 없음).
      const hidden = hiddenModeOf(req.query.hidden ?? req.query.closed);
      const states = (req.query.status ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const bad = unknownStates(states);
      if (bad.length) {
        reply.status(400);
        return { error: `unknown status: ${bad.join(', ')}`, states: stateCatalog().states.map((s) => s.state) };
      }
      // ?category=a,b — 그 대분류만(기획 #2785 · 대분류 = 고른 줄 › 최신 판 템플릿 기본값 · MCP list_reports 와 같은 조각)
      const cats = (req.query.category ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const badCat = unknownCategories(cats);
      if (badCat.length) {
        reply.status(400);
        return { error: `unknown category: ${badCat.join(', ')}`, categories: REPORT_CATEGORIES };
      }
      // 줄을 고르는 조각 하나 — 목록과 전체 수(total)가 같은 거르개로 센다(둘이 갈라지면 "잘렸다"가 거짓이 된다).
      const from = `FROM reports r
             LEFT JOIN agents a ON a.id = r.agent_id
             ${REPORT_MARK_JOINS}
            WHERE r.workspace_id = ?
              AND (r.name IS NULL
                   OR r.id = (SELECT MAX(m.id) FROM reports m WHERE m.workspace_id = r.workspace_id AND m.name = r.name))
              ${statusFilterSql({ hidden, states })}
              ${categoryFilterSql(cats)}`;
      const rows = sqlite
        .prepare(
          `SELECT r.id AS id, r.workspace_id AS workspaceId, r.agent_id AS agentId,
                  r.template AS template, r.name AS name, r.title AS title, r.created_at AS createdAt,
                  a.project_id AS project,
                  CASE WHEN r.name IS NULL THEN 1
                       ELSE (SELECT COUNT(*) FROM reports x WHERE x.workspace_id = r.workspace_id AND x.name = r.name)
                  END AS versions,
                  ${REPORT_MARK_COLS},
                  ${CATEGORY_CHOSEN_COL}
             ${from}
            ORDER BY r.id DESC
            LIMIT ?`,
        )
        .all(req.params.ws, n) as { createdAt: string | null }[];
      // ⭐ 잘리면 잘렸다고 말한다(M6 · 리포트 #2211 · 11-12 — `/agents/:id/conversations` 의 규칙): 그동안 `{data}` 만 줘서 상한(500)에서
      //    **조용히** 잘렸다(대시보드는 limit=500 · 가장 큰 워크스페이스 401 줄 · 오래된 줄과 ★ 가 빠지고 칩 수가 잘린 목록의 수가 된다).
      //    total = 같은 거르개의 자르기 전 수(덜 받았으면 그 수 그대로 — 셀 것이 없다) · limit = 적용된 값 · truncated 는 **늘** 싣는다(false 여도).
      //    data 칸은 그대로다.
      const total =
        rows.length < n
          ? rows.length
          : (sqlite.prepare(`SELECT COUNT(*) AS c ${from}`).get(req.params.ws) as { c: number }).c;
      return { data: decorateRows(rows), total, limit: n, truncated: total > rows.length };
    },
  );

  // ─── GET /reports/status-states → 상태 표(이름 · 한글 · 숨김 · 누가 정하나 · 필수 칸) ──
  // 대시보드가 이 표를 받아 그린다 — 화면에서 규칙을 다시 짜지 않는다(정본 = src/reports/status.ts).
  app.get('/reports/status-states', async () => stateCatalog());

  // ─── GET /reports/templates → 대분류 표 · 템플릿 목록(이름 · 대분류 · 한 줄) ──
  // 대시보드 대분류 칩이 이 표를 받아 그린다(순서 · 글 = 요청 언어) — MCP list_report_templates 의 목록과 같은 함수(src/reports/catalog.ts).
  // clear = 고른 대분류 지우기 값(PUT category · 상태 표의 clear 와 같은 꼴 — 화면이 글자를 다시 짜지 않게).
  app.get('/reports/templates', async () => ({ categories: categoryList(), templates: templateList(), clear: CATEGORY_DEFAULT }));

  // ─── PUT /workspaces/:ws/reports/category → 대분류 고르기 · 지우기(대시보드 = 사람만 · 11-23 소유자 "A안 대시보드만") ──
  // body {name, category} · category = report · plan · design · ops · general · 'default'(고른 값 지우기 → 템플릿 기본값을 따라간다).
  // 에이전트는 바꾸는 길이 없다(MCP 툴 없음 — 템플릿으로만). 같은 서비스(category-store.ts) · 토큰 없이 약속으로 지켜 ip·ua 를 로그에 남긴다(상태 PUT 과 같은 결).
  app.put<{ Params: { ws: string }; Body: { name?: string; category?: string } }>('/workspaces/:ws/reports/category', async (req, reply) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const category = typeof b.category === 'string' ? b.category.trim() : '';
    if (!name || !category) {
      reply.status(400);
      return { ok: false, error: 'name and category are required', categories: REPORT_CATEGORIES, clear: CATEGORY_DEFAULT };
    }
    const wsRow = db.select().from(workspaces).where(eq(workspaces.id, req.params.ws)).get();
    if (!wsRow) {
      reply.status(404);
      return { ok: false, error: `workspace ${req.params.ws} not found` };
    }
    const r = setReportCategory(req.params.ws, name, category, { id: 'user', via: 'dashboard' });
    if (!r.ok) {
      reply.status(r.code === 'report_not_found' ? 404 : 400);
      return { ok: false, error: r.message, code: r.code };
    }
    if (r.changed) {
      log(EV.reports.category, { ws: req.params.ws, name, before: r.before, after: r.category, chosen: r.chosen, via: `dashboard, ${whoOf(req)}` });
    }
    return r;
  });

  // ─── GET /workspaces/:ws/reports/status?name=X → 지금 상태 · 풀린 상태 · 바뀐 기록 ──
  app.get<{ Params: { ws: string }; Querystring: { name?: string } }>(
    '/workspaces/:ws/reports/status',
    async (req, reply) => {
      const name = (req.query.name ?? '').trim();
      if (!name) {
        reply.status(400);
        return { error: 'name query param required' };
      }
      const latest = sqlite
        .prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?')
        .get(req.params.ws, name) as { id: number | null };
      if (latest.id === null) {
        reply.status(404);
        return { error: `no report named ${name} in ${req.params.ws}` };
      }
      const s = statusOf(req.params.ws, name, latest.id);
      return {
        workspace: req.params.ws,
        name,
        latestId: latest.id,
        status: s.status,
        lapsedStatus: s.lapsed,
        events: statusEvents(req.params.ws, name),
      };
    },
  );

  // ─── PUT /workspaces/:ws/reports/status → 상태 바꾸기(대시보드 = 사용자) ──
  // body {name, state, reason?, target?, decider?, reviewAt?} · state='active' = 상태 지우기.
  // 사용자는 모든 상태를 정한다(확정·종료는 사용자만 — 에이전트는 MCP set_report_status). 같은 서비스(status-store.ts).
  app.put<{
    Params: { ws: string };
    Body: { name?: string; state?: string; reason?: string; target?: string; decider?: string; reviewAt?: string };
  }>('/workspaces/:ws/reports/status', async (req, reply) => {
    const b = req.body ?? {};
    const name = (b.name ?? '').trim();
    if (!name || !b.state) {
      reply.status(400);
      return { ok: false, error: 'name and state are required' };
    }
    const wsRow = db.select().from(workspaces).where(eq(workspaces.id, req.params.ws)).get();
    if (!wsRow) {
      reply.status(404);
      return { ok: false, error: `workspace ${req.params.ws} not found` };
    }
    const r = setReportStatus(
      req.params.ws,
      name,
      { state: b.state, reason: b.reason, target: b.target, decider: b.decider, review_at: b.reviewAt },
      { kind: 'user', id: 'user', via: 'dashboard' },
    );
    if (!r.ok) {
      reply.status(r.http);
      return { ok: false, error: r.message, code: r.code };
    }
    if (r.changed) {
      log(EV.reports.status, {
        ws: req.params.ws,
        name,
        before: r.before,
        after: r.status?.state,
        latestId: r.latestId,
        via: `dashboard, ${whoOf(req)}`,
      });
    }
    return r;
  });

  // ─── GET /workspaces/:ws/reports/latest?name=X[&version=N] → newest for that name (version = 판 번호 · 1 = 첫 판) ──
  // version 은 MCP get_report(workspace, name, version) 과 같은 함수(versionIdOf — 색인만 읽고 본문은 그 한 판만).
  app.get<{ Params: { ws: string }; Querystring: { name?: string; version?: string } }>(
    '/workspaces/:ws/reports/latest',
    async (req, reply) => {
      const name = req.query.name;
      if (!name) {
        reply.status(400);
        return { error: 'name query param required' };
      }
      let byVersion: number | null = null;
      if (req.query.version !== undefined) {
        const v = Number(req.query.version);
        if (!/^\d+$/.test(req.query.version) || v < 1) {
          reply.status(400);
          return { error: 'version must be a positive integer (1 = first version)' };
        }
        byVersion = versionIdOf(sqlite, req.params.ws, name, v);
        if (byVersion === null) {
          const count = versionCountOf(sqlite, req.params.ws, name);
          reply.status(404);
          return count === 0 ? { error: `no report named ${name} in ${req.params.ws}` } : { error: `version ${v} not found`, count };
        }
      }
      const row = (
        byVersion !== null
          ? sqlite.prepare(`SELECT ${REPORT_COLS} FROM reports WHERE id = ?`).get(byVersion)
          : sqlite
              .prepare(`SELECT ${REPORT_COLS} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT 1`)
              .get(req.params.ws, name)
      ) as StoredReportRow | undefined;
      if (!row) {
        reply.status(404);
        return { error: `no report named ${name} in ${req.params.ws}` };
      }
      const json = shapeReport(row);
      if (!json) {
        reply.status(500);
        return { error: 'corrupt report data' };
      }
      return withStatus(json);
    },
  );

  // ─── GET /workspaces/:ws/reports/versions?name=X → 그 name 의 모든 판 ──
  // 목록도 검색도 최신본만 보여주므로 옛 판은 **있는데 도달 수단이 없었다**. 여기가 그 수단이다.
  // `/reports/:id` 는 영구 고정 주소라 각 판은 그 id 로 그대로 열린다(append-only, drizzle/0023).
  //
  // 읽기 전용이라 다른 조회 API 와 같이 게이트 없음. 종료(closed)는 **보지 않는다** — 종료는
  // 목록에서 감추는 상태지 이력과 무관하다.
  // ⚠️ 응답이 판 수에 비례하고 tag 추출이 문서를 파싱한다(26판 그룹 실측 6.1ms) — 폴링 금지.
  // ?detail= — 기본 full(대시보드 판 이력 패널의 판마다 tag · ★ 마일스톤 그대로 · 소유자 10-28 "대시보드 기능은 유지") ·
  //   summary = MCP list_report_versions 기본과 같은 가벼운 꼴(최신 판만 tag · blocks). 규칙 = src/reports/store.ts VersionDetail.
  app.get<{ Params: { ws: string }; Querystring: { name?: string; detail?: string } }>(
    '/workspaces/:ws/reports/versions',
    async (req, reply) => {
      const name = req.query.name;
      if (!name) {
        reply.status(400);
        return { error: 'name query param required' };
      }
      const detail = (req.query.detail ?? 'full') as VersionDetail;
      if (!VERSION_DETAILS.includes(detail)) {
        reply.status(400);
        return { error: `unknown detail: ${req.query.detail}`, details: [...VERSION_DETAILS] };
      }
      const versions = listVersions(sqlite, req.params.ws, name, detail);
      if (versions.length === 0) {
        reply.status(404);
        return { error: `no report named ${name} in ${req.params.ws}` };
      }
      return {
        workspace: req.params.ws,
        name,
        detail,
        latestId: versions[0].id,
        count: versions.length,
        versions,
      };
    },
  );

  // ─── PUT / DELETE /workspaces/:ws/reports/favorites → ★ 토글 ──
  // 별은 리포트 id가 아니라 **name**에 건다 — 같은 name 재등록(새 버전)에도 살아남아야 하기 때문.
  // 목록의 다른 읽기 API와 같이 OPEN이다: 파괴적이지 않은 표시이고(리포트 자체는 안 건드림),
  // 로그인이 없어 사용자 구분도 불가하므로 워크스페이스 공용 고정으로 동작한다.
  const markBody = (req: { params: { ws: string }; body?: { name?: string } }) => ({
    ws: req.params.ws,
    name: (req.body?.name ?? '').trim(),
  });

  app.put<{ Params: { ws: string }; Body: { name?: string } }>(
    '/workspaces/:ws/reports/favorites',
    async (req, reply) => {
      const { ws, name } = markBody(req);
      if (!name) {
        reply.status(400);
        return { ok: false, error: 'name is required' };
      }
      const wsRow = db.select().from(workspaces).where(eq(workspaces.id, ws)).get();
      if (!wsRow) {
        reply.status(404);
        return { ok: false, error: `workspace ${ws} not found` };
      }
      // 멱등 — 이미 별이면 그대로 성공.
      sqlite
        .prepare('INSERT OR IGNORE INTO report_favorites (workspace_id, name, created_at) VALUES (?, ?, ?)')
        .run(ws, name, new Date().toISOString());
      return { ok: true, workspace: ws, name, favorite: true };
    },
  );

  app.delete<{ Params: { ws: string }; Body: { name?: string } }>(
    '/workspaces/:ws/reports/favorites',
    async (req, reply) => {
      const { ws, name } = markBody(req);
      if (!name) {
        reply.status(400);
        return { ok: false, error: 'name is required' };
      }
      // 멱등 — 별이 없어도 성공(토글 UI가 재시도해도 안전).
      const removed = db
        .delete(reportFavorites)
        .where(and(eq(reportFavorites.workspaceId, ws), eq(reportFavorites.name, name)))
        .run().changes;
      return { ok: true, workspace: ws, name, favorite: false, removed };
    },
  );

  // ─── PUT / DELETE /workspaces/:ws/reports/closed → 종료 / 종료 해제 (옛 경로 · 2026-10-15 부터 상태 서비스로) ──
  // 하드 삭제가 아니라 "끝난 일 접기". 0030 에서 report_closed 를 report_status(state='closed')로 넓혔다 —
  // 이 경로는 응답 모양을 그대로 두고 같은 서비스(setReportStatus)를 부른다. 새 판이 오면 자동으로 풀린다(그대로).
  app.put<{ Params: { ws: string }; Body: { name?: string } }>(
    '/workspaces/:ws/reports/closed',
    async (req, reply) => {
      const { ws, name } = markBody(req);
      if (!name) {
        reply.status(400);
        return { ok: false, error: 'name is required' };
      }
      const wsRow = db.select().from(workspaces).where(eq(workspaces.id, ws)).get();
      if (!wsRow) {
        reply.status(404);
        return { ok: false, error: `workspace ${ws} not found` };
      }
      const r = setReportStatus(ws, name, { state: 'closed' }, { kind: 'user', id: 'user', via: 'dashboard' });
      if (!r.ok) {
        reply.status(r.http);
        return { ok: false, error: r.message, code: r.code };
      }
      if (r.changed) {
        log(EV.reports.status, {
          ws,
          name,
          before: r.before,
          after: 'closed',
          latestId: r.latestId,
          via: `dashboard, ${whoOf(req)}`,
        });
      }
      return { ok: true, workspace: ws, name, closed: true, closedReportId: r.latestId };
    },
  );

  app.delete<{ Params: { ws: string }; Body: { name?: string } }>(
    '/workspaces/:ws/reports/closed',
    async (req, reply) => {
      const { ws, name } = markBody(req);
      if (!name) {
        reply.status(400);
        return { ok: false, error: 'name is required' };
      }
      // 멱등 — 종료 상태가 아니어도 성공(토글 UI가 재시도해도 안전). **종료일 때만** 지운다 — 다른 상태(확정·보류 …)를
      // 옛 "종료 해제" 버튼이 지우면 안 된다.
      const latest = sqlite
        .prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?')
        .get(ws, name) as { id: number | null };
      if (latest.id === null || statusOf(ws, name, latest.id).status?.state !== 'closed') {
        return { ok: true, workspace: ws, name, closed: false, removed: 0 };
      }
      const r = setReportStatus(ws, name, { state: 'active' }, { kind: 'user', id: 'user', via: 'dashboard' });
      if (!r.ok) {
        reply.status(r.http);
        return { ok: false, error: r.message, code: r.code };
      }
      if (r.changed) log(EV.reports.status, {
        ws,
        name,
        before: 'closed',
        after: 'active',
        latestId: r.latestId,
        via: `dashboard, ${whoOf(req)}`,
      });
      return { ok: true, workspace: ws, name, closed: false, removed: r.changed ? 1 : 0 };
    },
  );

  // ─── GET /reports/:id → block JSON (data, not HTML) ─────
  app.get<{ Params: { id: string } }>('/reports/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      reply.status(400);
      return { error: 'invalid id' };
    }
    const row = db.select().from(reports).where(eq(reports.id, id)).get();
    if (!row) {
      reply.status(404);
      return { error: `report ${req.params.id} not found` };
    }
    const json = shapeReport(row as StoredReportRow);
    if (!json) {
      reply.status(500);
      return { error: 'corrupt report data' };
    }
    return withStatus(json);
  });
}
