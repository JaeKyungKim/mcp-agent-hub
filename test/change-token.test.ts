// 싼 변경 토큰 — **본문을 만들지 않고** "안 바뀌었다"를 판정한다 (폴링 비용 5단계).
//
// ── 무엇이 문제였나 (2026-09-18 직접·직렬 재측정) ─────────────────────────────
// 3단계의 조건부 GET 은 네트워크만 아꼈다. ETag 가 본문의 sha1 이라 **304 를 줄 때도 응답을
// 다 만든다**: `/conversations` 304 = 72ms(763,986B) · `/agents` 304 = 92ms · `/entries` 18ms.
// Explorer 는 5초마다 묻고 실제 이벤트는 시간당 약 2건 — 720번 중 718번이 전액을 낸다.
//
// ── 이 파일이 지키는 것 두 가지 ──────────────────────────────────────────────
// ① **세는 자리가 실제로 센다** — 감시 대상 표 전부(0025 의 8표 + 0035 의 Reports · Tech · Files 9표)에 대해
//    INSERT·UPDATE·DELETE 를 실제로 해보고 gen 이 오르는지 본다. ⭐ UPDATE 축이 핵심이다: `MAX(id)+COUNT` 선검사(처음 후보)로는
//    `message_targets.status` pending→read 도, `shared_context.value` 덮어쓰기도 **안 보인다**.
//    하나만 빠뜨리면 화면이 영원히 낡는다 — 예외도 로그도 없이. 그래서 전수로 확인한다.
// ② **304 경로에서 본문 조회가 정말 안 돈다** — `sqlite.prepare` 를 가로채 그 요청이 준비한
//    SQL 을 전부 기록하고, `messages`/`entries` 를 읽는 문장이 **0개**임을 단언한다.
//    ⚠️ 지연으로 재는 것은 flaky 하고, "빨라졌다"는 구현이 바뀌면 흔들린다. 여기서 쓰는 것은
//    **"무거운 조회를 준비조차 안 했다"** 는 직접 증거다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import {
  WATCHED_TABLES,
  formatChangeToken,
  readGenerations,
  type WatchedTable,
} from '../src/api/change-token';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { registerSetContext } from '../src/tools/set-context';
import { registerCreateEntry } from '../src/tools/entries';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';
import { STALL_DAYS } from '../src/reports/status';

const WS = 'ctw';
const A = 'ctw-p-a';
const B = 'ctw-p-b';
/** write_gen 프로브가 FK 를 만족시키기 위해 참조하는 고정 행. */
const FIX_WS = 'ctw-fixture-ws';
const FIX_PROJECT = 'ctw-fixture-project';
/** 0035 프로브의 FK 고정 행 — 파일 소유자 · 기술 노드 · 카테고리 둘 · 파일 하나. */
const FIX_AGENT = 'ctw-fixture-agent';
const FIX_TECH = 'tn_ctwfixture';
const FIX_CAT = 'tc_ctwfix1';
const FIX_CAT2 = 'tc_ctwfix2';
const FIX_FILE = 'f_ctwfixture';
const NOW_SQL = '2026-10-23T00:00:00.000Z';

let app: FastifyInstance;

const gen = (t: WatchedTable): number => {
  const row = sqlite.prepare('SELECT gen FROM write_gen WHERE name = ?').get(t) as
    | { gen: number }
    | undefined;
  assert.ok(row, `write_gen 에 ${t} 행이 없다 — 0025 의 시드가 빠졌다`);
  return row.gen;
};

/** 한 표에 최소 쓰기를 넣는 프로브. 표마다 자기 행만 만들고 지운다(FK 안전). */
interface Probe {
  insert(): void;
  update(): void;
  remove(): void;
  /** DELETE 를 DB 트리거가 거부하는 표(entries — drizzle/0027 "삭제 금지"). 그때는 "거부되고 gen 도 그대로"를 본다. */
  deleteForbidden?: RegExp;
  /** UPDATE 를 DB 트리거가 거부하는 표(reports — drizzle/0023 append-only). */
  updateForbidden?: RegExp;
}

function probeFor(t: WatchedTable): Probe {
  const run = (sql: string, ...args: unknown[]) => sqlite.prepare(sql).run(...(args as never[]));
  switch (t) {
    case 'workspaces': {
      const id = 'wg-probe-ws';
      return {
        insert: () => run('INSERT INTO workspaces (id, name) VALUES (?, ?)', id, 'probe'),
        update: () => run('UPDATE workspaces SET name = ? WHERE id = ?', 'probe2', id),
        remove: () => run('DELETE FROM workspaces WHERE id = ?', id),
      };
    }
    case 'agents': {
      const id = 'wg-probe-agent';
      return {
        insert: () =>
          run(
            'INSERT INTO agents (id, project_id, workspace_id) VALUES (?, ?, ?)',
            id,
            FIX_PROJECT,
            FIX_WS,
          ),
        update: () => run('UPDATE agents SET laptop = ? WHERE id = ?', 'z', id),
        remove: () => run('DELETE FROM agents WHERE id = ?', id),
      };
    }
    case 'messages': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('probe').lastInsertRowid,
          );
        },
        update: () => run('UPDATE messages SET content = ? WHERE id = ?', 'probe2', rid),
        remove: () => run('DELETE FROM messages WHERE id = ?', rid),
      };
    }
    case 'message_targets': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite.prepare('INSERT INTO message_targets (status) VALUES (?)').run('pending')
              .lastInsertRowid,
          );
        },
        // ⭐ 이 한 줄이 라이브에서 제일 흔한 변이다(read_messages 의 pending→read).
        update: () => run('UPDATE message_targets SET status = ? WHERE id = ?', 'read', rid),
        remove: () => run('DELETE FROM message_targets WHERE id = ?', rid),
      };
    }
    case 'entries': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite
              .prepare('INSERT INTO entries (workspace_id, kind, to_role) VALUES (?, ?, ?)')
              .run(FIX_WS, 'handoff', 'probe').lastInsertRowid,
          );
        },
        update: () => run('UPDATE entries SET status = ? WHERE id = ?', 'acked', rid),
        remove: () => run('DELETE FROM entries WHERE id = ?', rid),
        // 엔트리는 지울 수 없다(소유자 결정 2026-10-10 "귀중한 자산" · drizzle/0027). AFTER DELETE 의 gen 트리거는 그래서
        // 닿을 수 없는 자리가 된다 — 지우지 말고 둔다(트리거를 DROP 하는 날 다시 센다).
        deleteForbidden: /entry_delete_forbidden/,
      };
    }
    case 'shared_context': {
      const key = 'wg-probe-key';
      return {
        insert: () =>
          run('INSERT INTO shared_context (key, workspace_id, value) VALUES (?, ?, ?)', key, FIX_WS, 'v1'),
        // ⭐ 값 덮어쓰기 — 행 수도 최대 id 도 안 바뀐다. 집계 선검사가 놓치던 바로 그 축.
        update: () => run('UPDATE shared_context SET value = ? WHERE key = ? AND workspace_id = ?', 'v2', key, FIX_WS),
        remove: () => run('DELETE FROM shared_context WHERE key = ? AND workspace_id = ?', key, FIX_WS),
      };
    }
    case 'flow_nodes': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite.prepare('INSERT INTO flow_nodes (workspace_id, label) VALUES (?, ?)').run(FIX_WS, 'n')
              .lastInsertRowid,
          );
        },
        update: () => run('UPDATE flow_nodes SET pos_x = ? WHERE id = ?', 42, rid),
        remove: () => run('DELETE FROM flow_nodes WHERE id = ?', rid),
      };
    }
    case 'flow_edges': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite.prepare('INSERT INTO flow_edges (workspace_id, status) VALUES (?, ?)').run(FIX_WS, 'pending')
              .lastInsertRowid,
          );
        },
        update: () => run('UPDATE flow_edges SET status = ? WHERE id = ?', 'read', rid),
        remove: () => run('DELETE FROM flow_edges WHERE id = ?', rid),
      };
    }
    // ── 0035 — Reports · Tech · Files 목록 ──
    case 'reports': {
      let rid = 0;
      return {
        insert: () => {
          rid = Number(
            sqlite
              .prepare('INSERT INTO reports (workspace_id, template, title, data) VALUES (?, ?, ?, ?)')
              .run(FIX_WS, 'design-report', 'probe', '{}').lastInsertRowid,
          );
        },
        // append-only(0023 의 BEFORE 트리거). AU · AD 세대 트리거는 그 금지를 DROP 하는 날을 위해 둔다(0035 머리).
        update: () => run('UPDATE reports SET title = ? WHERE id = ?', 'probe2', rid),
        remove: () => run('DELETE FROM reports WHERE id = ?', rid),
        updateForbidden: /report_immutable/,
        deleteForbidden: /report_delete_forbidden/,
      };
    }
    case 'report_status': {
      const name = 'wg-probe-report';
      return {
        insert: () =>
          run(
            'INSERT INTO report_status (workspace_id, name, state, status_report_id, set_by, set_via, set_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            FIX_WS, name, 'draft', 1, 'user', 'dashboard', NOW_SQL,
          ),
        update: () => run('UPDATE report_status SET state = ? WHERE workspace_id = ? AND name = ?', 'on_hold', FIX_WS, name),
        remove: () => run('DELETE FROM report_status WHERE workspace_id = ? AND name = ?', FIX_WS, name),
      };
    }
    case 'report_favorites': {
      return {
        insert: () => run('INSERT INTO report_favorites (workspace_id, name) VALUES (?, ?)', FIX_WS, 'wg-fav'),
        update: () => run('UPDATE report_favorites SET name = ? WHERE workspace_id = ? AND name = ?', 'wg-fav2', FIX_WS, 'wg-fav'),
        remove: () => run('DELETE FROM report_favorites WHERE workspace_id = ? AND name = ?', FIX_WS, 'wg-fav2'),
      };
    }
    case 'tech_nodes': {
      const id = 'tn_wgprobe';
      return {
        insert: () => run('INSERT INTO tech_nodes (id, tech_key, title) VALUES (?, ?, ?)', id, 'wg-probe-tech', 'probe'),
        // 상태 링 · 검토일 — 행 수도 최대 id 도 안 바뀌는 축
        update: () => run('UPDATE tech_nodes SET status = ? WHERE id = ?', 'Hold', id),
        remove: () => run('DELETE FROM tech_nodes WHERE id = ?', id),
      };
    }
    case 'tech_categories': {
      const id = 'tc_wgprobe';
      return {
        insert: () => run('INSERT INTO tech_categories (id, slug) VALUES (?, ?)', id, 'wg-probe-cat'),
        update: () => run('UPDATE tech_categories SET slug = ? WHERE id = ?', 'wg-probe-cat2', id),
        remove: () => run('DELETE FROM tech_categories WHERE id = ?', id),
      };
    }
    case 'tech_node_categories': {
      return {
        insert: () => run('INSERT INTO tech_node_categories (tech_id, category_id) VALUES (?, ?)', FIX_TECH, FIX_CAT),
        update: () =>
          run('UPDATE tech_node_categories SET category_id = ? WHERE tech_id = ? AND category_id = ?', FIX_CAT2, FIX_TECH, FIX_CAT),
        remove: () => run('DELETE FROM tech_node_categories WHERE tech_id = ? AND category_id = ?', FIX_TECH, FIX_CAT2),
      };
    }
    case 'tech_usage': {
      return {
        insert: () => run('INSERT INTO tech_usage (tech_id, workspace_id, project) VALUES (?, ?, ?)', FIX_TECH, FIX_WS, 'p'),
        update: () => run('UPDATE tech_usage SET note = ? WHERE tech_id = ? AND workspace_id = ?', 'n', FIX_TECH, FIX_WS),
        remove: () => run('DELETE FROM tech_usage WHERE tech_id = ? AND workspace_id = ?', FIX_TECH, FIX_WS),
      };
    }
    case 'hub_files': {
      const id = 'f_wgprobe';
      return {
        insert: () =>
          run(
            'INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            id, FIX_WS, 'probe.txt', 'workspace', FIX_AGENT, FIX_AGENT, NOW_SQL,
          ),
        // 대시보드의 파일 삭제 · 소유자 변경은 행을 지우지 않고 바꾼다
        update: () => run('UPDATE hub_files SET status = ? WHERE id = ?', 'deleted', id),
        remove: () => run('DELETE FROM hub_files WHERE id = ?', id),
      };
    }
    case 'hub_file_versions': {
      const id = 'fv_wgprobe';
      return {
        insert: () =>
          run(
            'INSERT INTO hub_file_versions (id, file_id, uploaded_by, created_at) VALUES (?, ?, ?, ?)',
            id, FIX_FILE, FIX_AGENT, NOW_SQL,
          ),
        // ⭐ pending→ready — 업로드가 끝나 판이 생기는 순간(사용량 SUM 도 여기서 바뀐다)
        update: () => run('UPDATE hub_file_versions SET status = ?, version = ?, size = ? WHERE id = ?', 'ready', 1, 10, id),
        remove: () => run('DELETE FROM hub_file_versions WHERE id = ?', id),
      };
    }
    case 'usage_daily': {
      // 관리 탭 2단계(0047) — 쓰는 길은 upsert(5분 창마다 n 을 더한다 = UPDATE 축) · 정리는 90일 지난 날 DELETE
      return {
        insert: () => run("INSERT INTO usage_daily (day, kind, name, sub, n) VALUES ('2000-01-01', 'tool', 'wg_probe', '', 1)"),
        update: () => run("UPDATE usage_daily SET n = n + 1 WHERE day = '2000-01-01' AND name = 'wg_probe'"),
        remove: () => run("DELETE FROM usage_daily WHERE day = '2000-01-01' AND name = 'wg_probe'"),
      };
    }
    case 'log_issues_5m': {
      return {
        insert: () => run("INSERT INTO log_issues_5m (at, day, level, key, n) VALUES ('2000-01-01T00:05:00.000Z', '2000-01-01', 'warn', 'wg.probe', 1)"),
        update: () => run("UPDATE log_issues_5m SET n = n + 1 WHERE at = '2000-01-01T00:05:00.000Z' AND key = 'wg.probe'"),
        remove: () => run("DELETE FROM log_issues_5m WHERE at = '2000-01-01T00:05:00.000Z' AND key = 'wg.probe'"),
      };
    }
    case 'report_categories': {
      // 리포트 대분류(0049 · 기획 #2785) — 고르기 = INSERT · 바꾸기 = UPDATE(upsert) · 지우는 길은 없지만 AD 도 단다(다른 감시 표와 같은 셋)
      return {
        insert: () => run("INSERT INTO report_categories (workspace_id, name, category, set_by, set_via, set_at) VALUES (?, 'wg-cat', 'plan', 'import', 'import', ?)", FIX_WS, NOW_SQL),
        update: () => run("UPDATE report_categories SET category = 'design' WHERE workspace_id = ? AND name = 'wg-cat'", FIX_WS),
        remove: () => run("DELETE FROM report_categories WHERE workspace_id = ? AND name = 'wg-cat'", FIX_WS),
      };
    }
    case 'kanban_cards': {
      // Kanban (0050) — create = INSERT · moves = UPDATE · cards are never deleted by the code, but AD is there too (same set as the others)
      return {
        insert: () => run("INSERT INTO kanban_cards (workspace_id, title, why, lane, origin, created_by, created_at, updated_at, lane_at, touched_at) VALUES (?, 'wg-card', 'probe', 'todo', 'user', 'user', ?, ?, ?, ?)", FIX_WS, NOW_SQL, NOW_SQL, NOW_SQL, NOW_SQL),
        update: () => run("UPDATE kanban_cards SET lane = 'doing' WHERE workspace_id = ? AND title = 'wg-card'", FIX_WS),
        remove: () => run("DELETE FROM kanban_cards WHERE workspace_id = ? AND title = 'wg-card'", FIX_WS),
      };
    }
    case 'kanban_boards': {
      // Kanban boards (0051) — create = INSERT · rename · members · archive = UPDATE · boards are never deleted by the code, but AD is there too
      return {
        insert: () => run("INSERT INTO kanban_boards (workspace_id, name, owner, created_at, updated_at) VALUES (?, 'wg-board', 'user', ?, ?)", FIX_WS, NOW_SQL, NOW_SQL),
        update: () => run("UPDATE kanban_boards SET name = 'wg-board2' WHERE workspace_id = ? AND name = 'wg-board'", FIX_WS),
        remove: () => run("DELETE FROM kanban_boards WHERE workspace_id = ? AND name = 'wg-board2'", FIX_WS),
      };
    }
    case 'hub_file_tags': {
      // 관리 탭 3단계(0048) — 달기 = INSERT · 떼기 = DELETE(바꾸는 길은 없지만 AU 도 단다 — 다른 감시 표와 같은 셋)
      return {
        insert: () => run('INSERT INTO hub_file_tags (file_id, tag, created_at) VALUES (?, ?, ?)', FIX_FILE, 'wg-probe', NOW_SQL),
        update: () => run('UPDATE hub_file_tags SET tag = ? WHERE file_id = ? AND tag = ?', 'wg-probe2', FIX_FILE, 'wg-probe'),
        remove: () => run('DELETE FROM hub_file_tags WHERE file_id = ? AND tag = ?', FIX_FILE, 'wg-probe2'),
      };
    }
    case 'scenarios': {
      // Scenarios (0055) — created = INSERT · a new version and archiving = UPDATE · never deleted by the code, but AD is there too
      return {
        insert: () => run("INSERT INTO scenarios (workspace_id, name, kind, version, created_at, updated_at) VALUES (?, 'wg-story', 'game', 1, ?, ?)", FIX_WS, NOW_SQL, NOW_SQL),
        update: () => run("UPDATE scenarios SET version = 2 WHERE workspace_id = ? AND name = 'wg-story'", FIX_WS),
        remove: () => run("DELETE FROM scenarios WHERE workspace_id = ? AND name = 'wg-story'", FIX_WS),
      };
    }
    default: {
      // WATCHED_TABLES 에 표를 더하면 여기서 컴파일이 깨진다 — 프로브 없는 표가 생기지 않게.
      const never: never = t;
      throw new Error(`프로브가 없는 감시 대상 표: ${String(never)}`);
    }
  }
}

/** 이 요청이 준비한 SQL 을 전부 기록한다(본문 조회가 돌았는지 직접 보기 위해). */
async function withSqlRecording<T>(fn: () => Promise<T>): Promise<{ result: T; sql: string[] }> {
  const seen: string[] = [];
  const original = sqlite.prepare;
  const patched = function (this: unknown, source: string) {
    seen.push(source);
    return original.call(sqlite, source);
  } as unknown as typeof sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = patched;
  try {
    const result = await fn();
    return { result, sql: seen };
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
}

const readsFrom = (sql: string[], table: string): number =>
  sql.filter((s) => new RegExp(`from\\s+"?${table}"?`, 'i').test(s)).length;

/**
 * 게이트한 GET 전부와, **그 요청이 304 경로에서 읽으면 안 되는 표**.
 *
 * ⚠️ 이 목록이 배선을 지키는 유일한 수단이다. 선검사를 지우거나 조회 뒤로 옮기면 응답은
 * 여전히 304 로 **보이지만**(3단계의 본문 해시가 받아준다) 비용은 그대로다 — 즉 회귀가
 * 상태 코드로는 안 드러난다. 그래서 "무엇을 읽지 않았는가"로 본다.
 *
 * ⚠️ `conversations` 의 금지 목록에 `agents` 가 없는 것은 의도다 — 404 판정이 그 한 행을
 * 읽고, 그게 선검사보다 **앞에** 있어야 없는 에이전트에 태그를 달지 않는다.
 */
const ENDPOINTS: ReadonlyArray<{ url: string; forbidden: readonly string[] }> = [
  { url: '/workspaces', forbidden: ['workspaces'] },
  { url: '/workspaces/summary', forbidden: ['workspaces', 'agents', 'messages'] },
  { url: `/agents?workspace=${WS}`, forbidden: ['agents', 'messages', 'message_targets', 'entries'] },
  { url: `/agents/${A}/conversations`, forbidden: ['messages', 'message_targets'] },
  { url: `/agents/${A}/entries`, forbidden: ['entries'] },
  { url: `/context?workspace=${WS}`, forbidden: ['shared_context'] },
  { url: `/flow-graph?workspace=${WS}`, forbidden: ['flow_nodes', 'flow_edges'] },
  { url: `/messages?workspace=${WS}`, forbidden: ['messages'] },
  // 0035 — 시계를 안 읽는 목록만(`/tech` · 리포트 목록은 시계를 읽어 빠졌다 — 아래 "⛔ 시계")
  { url: `/files?workspace=${WS}`, forbidden: ['hub_files', 'hub_file_versions', 'hub_file_tags'] },
  { url: '/tech/categories', forbidden: ['tech_categories', 'tech_node_categories'] },
];

before(async () => {
  const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage]);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  for (let i = 0; i < 3; i++) {
    await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: `m${i}` });
  }
  // 엔트리·컨텍스트도 하나씩 — 빈 응답이면 "조회가 돌았나"가 무의미해진다.
  const entryCall = makeToolHarness([registerCreateEntry, registerSetContext]).call;
  await entryCall('create_entry', {
    workspace: WS,
    kind: 'handoff',
    from_agent_id: A,
    to_role: 'default',
    summary: 's',
  });
  await entryCall('set_context', { workspace: WS, key: 'seed', value: 'v', from_agent_id: A });
  // 프로브가 참조할 고정 워크스페이스·프로젝트(감시 대상이 아닌 projects 를 써서 간섭 없음).
  sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(FIX_WS, 'fixture');
  sqlite
    .prepare('INSERT INTO projects (id, workspace_id, name) VALUES (?, ?, ?)')
    .run(FIX_PROJECT, FIX_WS, 'fixture');
  // 0035 프로브의 고정 행(파일 소유자 · 기술 노드 · 카테고리 둘 · 파일 하나).
  sqlite
    .prepare('INSERT INTO agents (id, project_id, workspace_id) VALUES (?, ?, ?)')
    .run(FIX_AGENT, FIX_PROJECT, FIX_WS);
  sqlite.prepare('INSERT INTO tech_nodes (id, tech_key, title) VALUES (?, ?, ?)').run(FIX_TECH, 'ctw-fixture-tech', 'fixture');
  sqlite.prepare('INSERT INTO tech_categories (id, slug) VALUES (?, ?)').run(FIX_CAT, 'ctw-fix-1');
  sqlite.prepare('INSERT INTO tech_categories (id, slug) VALUES (?, ?)').run(FIX_CAT2, 'ctw-fix-2');
  sqlite
    .prepare(
      'INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(FIX_FILE, FIX_WS, 'fixture.txt', 'workspace', FIX_AGENT, FIX_AGENT, NOW_SQL);
  // 게이트한 목록이 빈 응답이면 "조회가 돌았나"가 무의미하다 — WS 에 파일 하나(판 하나) · 카테고리에 기술 하나.
  sqlite
    .prepare(
      'INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run('f_ctwlist', WS, 'list.txt', 'workspace', A, A, NOW_SQL);
  sqlite
    .prepare(
      "INSERT INTO hub_file_versions (id, file_id, version, status, size, uploaded_by, created_at, completed_at) VALUES (?, ?, 1, 'ready', 5, ?, ?, ?)",
    )
    .run('fv_ctwlist', 'f_ctwlist', A, NOW_SQL, NOW_SQL);
  sqlite.prepare('INSERT INTO tech_categories (id, slug) VALUES (?, ?)').run('tc_ctwlist', 'ctw-list');
  sqlite.prepare('INSERT INTO tech_node_categories (tech_id, category_id) VALUES (?, ?)').run(FIX_TECH, 'tc_ctwlist');

  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('토큰 조립 — 순수', () => {
  const gens = [['messages', 3], ['agents', 7]] as ReadonlyArray<readonly [string, number]>;

  test('같은 입력 → 같은 토큰', () => {
    assert.equal(formatChangeToken('x', gens, 'b1'), formatChangeToken('x', gens, 'b1'));
  });

  test('⭐ gen 이 하나만 올라도 다른 토큰 — 아니면 낡은 화면이 영구히 고정된다', () => {
    const bumped = [['messages', 4], ['agents', 7]] as ReadonlyArray<readonly [string, number]>;
    assert.notEqual(formatChangeToken('x', gens, 'b1'), formatChangeToken('x', bumped, 'b1'));
  });

  test('identity 가 다르면 다른 토큰 (다른 요청이 서로의 304 를 받지 않는다)', () => {
    assert.notEqual(formatChangeToken('x', gens, 'b1'), formatChangeToken('y', gens, 'b1'));
  });

  test('⭐ 빌드가 바뀌면 다른 토큰 — 배포로 응답 모양이 바뀌어도 DB 는 가만히 있을 수 있다', () => {
    assert.notEqual(formatChangeToken('x', gens, 'b1'), formatChangeToken('x', gens, 'b2'));
  });

  test('표를 넘긴 순서는 토큰을 가르지 않는다 (같은 응답에 태그가 둘이면 절감이 반이 된다)', () => {
    const reversed = [...gens].reverse();
    assert.equal(formatChangeToken('x', gens, 'b1'), formatChangeToken('x', reversed, 'b1'));
  });
});

describe('⭐ 세는 자리가 실제로 센다 — 감시 대상 전수', () => {
  test('감시 목록이 비어 있지 않다 (스캐너가 빈손으로 초록이 되는 것을 막는다)', () => {
    assert.ok(WATCHED_TABLES.length >= 8, `감시 대상이 ${WATCHED_TABLES.length}개뿐이다`);
  });

  // ⭐ 짝의 다른 쪽(11-21 관리 탭 3단계 · 돌연변이 file-tags FT17): 아래 전수 프로브는 WATCHED_TABLES 를 돌아서, 목록에서 표 하나를 빼면 프로브도
  //    조용히 하나 줄어 초록이었다(0035 표는 아래 NEW_TABLES 대조가 따로 잡지만 0047 · 0048 은 아니었다) → 트리거가 세는 표 전부 = 목록.
  test('⭐ write_gen 트리거가 세는 표 = WATCHED_TABLES(한쪽만 늘리면 대시보드가 조용히 안 깨어난다)', () => {
    const counted = (
      sqlite.prepare("SELECT DISTINCT tbl_name AS t FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'write_gen_%' ORDER BY t").all() as { t: string }[]
    ).map((r) => r.t);
    assert.ok(counted.length >= 8, `트리거 표를 ${counted.length}개만 읽었다`);
    assert.deepEqual(counted, [...WATCHED_TABLES].sort());
  });

  for (const t of WATCHED_TABLES) {
    test(`${t} — INSERT·UPDATE·DELETE 가 각각 gen 을 올린다`, () => {
      const p = probeFor(t);
      const g0 = gen(t);
      p.insert();
      const g1 = gen(t);
      assert.equal(g1, g0 + 1, `${t}: INSERT 가 gen 을 안 올렸다 — 트리거가 없거나 표 이름이 어긋났다`);
      let g2: number;
      if (p.updateForbidden) {
        assert.throws(() => p.update(), p.updateForbidden, `${t}: UPDATE 가 거부되지 않았다 — 수정 금지 트리거가 빠졌다`);
        g2 = gen(t);
        assert.equal(g2, g1, `${t}: 거부된 UPDATE 가 gen 을 올렸다`);
      } else {
        p.update();
        g2 = gen(t);
        assert.equal(
          g2,
          g1 + 1,
          `${t}: UPDATE 가 gen 을 안 올렸다 — ⭐ 이 축이 MAX(id)+COUNT 선검사로는 안 보이던 것이다`,
        );
      }
      if (p.deleteForbidden) {
        assert.throws(() => p.remove(), p.deleteForbidden, `${t}: DELETE 가 거부되지 않았다 — 삭제 금지 트리거가 빠졌다`);
        assert.equal(gen(t), g2, `${t}: 거부된 DELETE 가 gen 을 올렸다`);
        return;
      }
      p.remove();
      const g3 = gen(t);
      assert.equal(g3, g2 + 1, `${t}: DELETE 가 gen 을 안 올렸다`);
    });
  }

  test('0행 UPDATE 는 세지 않는다 (바뀐 게 없으면 캐시를 깨지 않는다)', () => {
    const before = gen('messages');
    sqlite.prepare('UPDATE messages SET content = ? WHERE id = ?').run('x', -12345);
    assert.equal(gen('messages'), before, '아무 행도 안 바뀐 UPDATE 가 gen 을 올렸다');
  });

  test('롤백된 쓰기는 gen 도 원복된다 (트리거가 같은 트랜잭션 안)', () => {
    const before = gen('messages');
    sqlite.exec('BEGIN');
    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('rolled-back');
    sqlite.exec('ROLLBACK');
    assert.equal(gen('messages'), before);
  });
});

describe('⛔ 근거가 없으면 304 를 주지 않는다 (fail-open)', () => {
  test('write_gen 행이 없으면 readGenerations 가 null — 0 으로 채우지 않는다', () => {
    const saved = gen('flow_edges');
    sqlite.prepare('DELETE FROM write_gen WHERE name = ?').run('flow_edges');
    try {
      assert.equal(
        readGenerations(['flow_edges']),
        null,
        '행이 없을 때 0 을 채우면 모든 요청이 같은 토큰을 받아 낡은 304 가 영구화된다',
      );
      assert.equal(readGenerations(['flow_edges', 'messages']), null, '하나만 없어도 판정을 포기해야 한다');
    } finally {
      sqlite.prepare('INSERT OR REPLACE INTO write_gen (name, gen) VALUES (?, ?)').run('flow_edges', saved);
    }
  });

  test('⛔ write_gen 표 **자체가** 없어도 500 이 아니다 — 배포 순서가 뒤바뀌어도 대시보드는 산다', async () => {
    // pm2 는 워킹트리를 그대로 배포하고 resurrect·재부팅은 마이그레이션과 무관하게 일어난다.
    // 즉 "0025 없는 DB + 새 코드" 조합이 실제로 가능하다. 그때 최적화가 화면을 죽이면 안 된다.
    const saved = sqlite.prepare('SELECT name, gen FROM write_gen').all() as {
      name: string;
      gen: number;
    }[];
    assert.ok(saved.length > 0, '셋업이 비었다 — 그러면 이 테스트는 공허하다');
    sqlite.exec('DROP TABLE write_gen');
    try {
      const res = await app.inject({ method: 'GET', url: `/context?workspace=${WS}` });
      assert.equal(res.statusCode, 200, '표가 없을 때 500 이면 최적화가 대시보드를 통째로 죽인다');
      assert.match(res.headers.etag as string, /^"/, '3단계(본문 해시 ETag)로 되돌아가야 한다');
      assert.equal(readGenerations(['messages']), null);
    } finally {
      sqlite.exec(
        'CREATE TABLE IF NOT EXISTS write_gen (name text PRIMARY KEY NOT NULL, gen integer DEFAULT 0 NOT NULL)',
      );
      const ins = sqlite.prepare('INSERT OR REPLACE INTO write_gen (name, gen) VALUES (?, ?)');
      for (const r of saved) ins.run(r.name, r.gen);
    }
  });

  test('행이 있으면 요청한 표 전부를 돌려준다', () => {
    const got = readGenerations(['messages', 'agents']);
    assert.ok(got, '정상 상태인데 null 이 나왔다');
    assert.equal(got.length, 2);
    assert.deepEqual(
      got.map(([n]) => n),
      ['messages', 'agents'],
    );
  });
});

describe('⭐ 배선 — 게이트한 엔드포인트마다 304 가 나오는가', () => {
  for (const { url, forbidden } of ENDPOINTS) {
    test(`${url} — 200 에 태그가 붙고, 되돌려 보내면 304 · 본문 0바이트`, async () => {
      const first = await app.inject({ method: 'GET', url });
      assert.equal(first.statusCode, 200, `첫 조회가 실패하면 아무것도 못 잰다: ${first.body.slice(0, 120)}`);
      const etag = first.headers.etag as string;
      assert.match(etag ?? '', /^"/, 'etag 헤더가 없다');
      assert.equal(first.headers['cache-control'], 'no-cache', '재검증을 지시하지 않으면 조건부 요청이 안 온다');

      const second = await app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } });
      assert.equal(second.statusCode, 304);
      assert.equal(second.body, '', '304 는 본문을 가지지 않는다');
      assert.equal(second.headers.etag, etag, '304 에도 같은 태그를 실어야 한다(RFC 9110 §15.4.5)');
      assert.equal(
        second.headers['content-type'],
        undefined,
        '⚠️ 304 의 content-type 은 브라우저가 **캐시된 응답의 헤더를 갱신**하는 데 쓰인다 — text/plain 이 붙으면 JSON 캐시가 오염된다',
      );
      assert.ok(forbidden.length > 0, '금지 표 목록이 비어 있으면 아래 증거 테스트가 공허해진다');
    });
  }

  test('⛔ 태그가 다르면 200 과 본문을 그대로 준다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/agents/${A}/conversations`,
      headers: { 'if-none-match': '"stale"' },
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.length > 0);
  });

  test('⛔ 관련 표가 바뀌면 같은 태그로도 200 — 낡은 판을 304 로 주면 화면이 멈춘다', async () => {
    const before = await app.inject({ method: 'GET', url: `/agents/${A}/conversations` });
    const etag = before.headers.etag as string;

    const { call } = makeToolHarness([registerSendMessage]);
    await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: 'new' });

    const after = await app.inject({
      method: 'GET',
      url: `/agents/${A}/conversations`,
      headers: { 'if-none-match': etag },
    });
    assert.equal(after.statusCode, 200, '메시지가 늘었는데 304 면 대화창이 영원히 낡는다');
    assert.notEqual(after.headers.etag, etag);
  });

  test('⭐ 상태 변이(pending→read)도 잡는다 — 행 수도 최대 id 도 안 바뀌는 변화', async () => {
    const before = await app.inject({ method: 'GET', url: `/agents/${A}/conversations` });
    const etag = before.headers.etag as string;

    const { call } = makeToolHarness([registerReadMessages]);
    const res = (await call('read_messages', { agent_id: B })) as { count: number };
    assert.ok(res.count > 0, '셋업이 조용히 아무것도 안 읽었다 — 그러면 이 테스트는 공허하다');

    const after = await app.inject({
      method: 'GET',
      url: `/agents/${A}/conversations`,
      headers: { 'if-none-match': etag },
    });
    assert.equal(after.statusCode, 200, 'targets.status 가 바뀌었는데 304 면 읽음 표시가 영원히 안 바뀐다');
  });

  test('⭐ 무관한 표의 쓰기로는 깨지지 않는다 — 전역 카운터 하나면 여기가 200 이 된다', async () => {
    const before = await app.inject({ method: 'GET', url: `/agents/${A}/conversations` });
    const etag = before.headers.etag as string;

    const { call } = makeToolHarness([registerSetContext]);
    await call('set_context', { workspace: WS, key: 'unrelated', value: 'v', from_agent_id: A });

    const after = await app.inject({
      method: 'GET',
      url: `/agents/${A}/conversations`,
      headers: { 'if-none-match': etag },
    });
    assert.equal(after.statusCode, 304, 'shared_context 쓰기가 대화 캐시를 깼다 — 표별 gen 이 아니다');
  });

  test('limit 이 identity 에 들어간다 — 다른 limit 이 서로의 304 를 받지 않는다', async () => {
    const big = await app.inject({ method: 'GET', url: `/agents/${A}/conversations?limit=200` });
    const small = await app.inject({
      method: 'GET',
      url: `/agents/${A}/conversations?limit=1`,
      headers: { 'if-none-match': big.headers.etag as string },
    });
    assert.equal(small.statusCode, 200, 'limit 이 빠지면 ?limit=1 이 200건짜리 응답의 태그로 304 를 받는다');
  });

  test('없는 에이전트는 404 이고 태그를 달지 않는다 (없는 것에 캐시를 걸지 않는다)', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents/no-such-agent/conversations' });
    assert.equal(res.statusCode, 404);
  });
});

describe('⭐⭐ 본문을 정말 안 만드는가 — 준비된 SQL 로 직접 본다', () => {
  // ⚠️ 이 묶음이 이 기능의 **유일한 회귀 방어**다. 상태 코드만 보면 선검사를 지워도 초록이다
  // (3단계의 본문 해시가 여전히 304 를 만들어 준다) — 비용만 조용히 돌아온다.
  for (const { url, forbidden } of ENDPOINTS) {
    test(`${url} — 304 경로에 [${forbidden.join(', ')}] 조회가 0개`, async () => {
      const warm = await app.inject({ method: 'GET', url });
      assert.equal(warm.statusCode, 200, `첫 조회 실패: ${warm.body.slice(0, 120)}`);
      const etag = warm.headers.etag as string;

      // 하한: 200 경로에는 그 조회가 **있어야** 한다. 없으면 계측이 안 듣는 것이고,
      // 아래 "0개" 단언은 공허한 초록이 된다(이 저장소가 실제로 당한 형태).
      const hit = await withSqlRecording(() => app.inject({ method: 'GET', url }));
      assert.equal(hit.result.statusCode, 200);
      const hitReads = forbidden.reduce((n, t) => n + readsFrom(hit.sql, t), 0);
      assert.ok(hitReads > 0, `200 인데 [${forbidden.join(', ')}] 조회가 기록되지 않았다 — 계측이 안 듣는다`);

      const miss = await withSqlRecording(() =>
        app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } }),
      );
      assert.equal(miss.result.statusCode, 304);
      for (const t of forbidden) {
        assert.equal(
          readsFrom(miss.sql, t),
          0,
          `304 인데 ${t} 를 읽었다 — 선검사가 없거나 조회 뒤에 있다. 기록된 SQL: ${miss.sql.join(' | ')}`,
        );
      }
      assert.ok(
        readsFrom(miss.sql, 'write_gen') > 0,
        '304 인데 write_gen 을 안 읽었다 — 그러면 무엇을 근거로 판정했나',
      );
    });
  }
});

// ─── 0035 — Reports · Tech · Files 목록 (2026-10-23 · hub-backlog #1431 §06) ─────────────────────
// 그 전엔 이 표들이 감시 대상이 아니라 대시보드가 5초 · 15초 고정 폴링을 했다. 여기서 지키는 것:
//   · 게이트한 두 목록(/files · /tech/categories)이 자기 표의 쓰기로는 깨지고 남의 쓰기로는 안 깨진다
//   · /files 의 DB 밖 입력(env 상한)이 identity 에 들어 있다 — 빠지면 상한을 바꿔도 304 다
//   · ⛔ 시계를 읽는 두 목록(/tech · 리포트 목록)은 싼 토큰을 걸지 않았다 — DB 가 가만히 있어도 표시가 뒤집힌다
//   · 0035 없는 DB(새 코드가 먼저 뜬 경우)면 본문 해시로 되돌아간다 · 0035 는 다시 돌려도 무해하다
const NEW_TABLES = [
  'reports',
  'report_status',
  'report_favorites',
  'tech_nodes',
  'tech_categories',
  'tech_node_categories',
  'tech_usage',
  'hub_files',
  'hub_file_versions',
] as const;
const MIGRATION_0035 = join(process.cwd(), 'drizzle', '0035_write_gen_dashboard_lists.sql');
const newTriggerNames = (): string[] =>
  (
    sqlite
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'write_gen_%'
           AND tbl_name IN (${NEW_TABLES.map(() => '?').join(', ')}) ORDER BY name`,
      )
      .all(...NEW_TABLES) as { name: string }[]
  ).map((r) => r.name);

/** 첫 조회의 태그로 다시 물어 상태 코드를 본다. */
async function revalidate(url: string, mutate: () => void | Promise<void>) {
  const first = await app.inject({ method: 'GET', url });
  assert.equal(first.statusCode, 200, `첫 조회 실패: ${first.body.slice(0, 120)}`);
  await mutate();
  return app.inject({ method: 'GET', url, headers: { 'if-none-match': first.headers.etag as string } });
}

describe('⭐ 0035 — 게이트한 목록이 자기 쓰기로 깨지고 남의 쓰기로는 안 깨진다', () => {
  const FILES = `/files?workspace=${WS}`;

  test('/files — 새 판(ready)이 생기면 같은 태그로도 200 (판 수 · 사용량이 바뀐다)', async () => {
    const res = await revalidate(FILES, () => {
      sqlite
        .prepare(
          "INSERT INTO hub_file_versions (id, file_id, version, status, size, uploaded_by, created_at, completed_at) VALUES (?, ?, 2, 'ready', 7, ?, ?, ?)",
        )
        .run('fv_ctwlist2', 'f_ctwlist', A, NOW_SQL, NOW_SQL);
    });
    assert.equal(res.statusCode, 200, '판이 늘었는데 304 면 Files 탭이 영원히 옛 사용량을 보인다');
    const body = res.json() as { files: { fileId: string; versions: number }[]; storage: { workspaceUsedBytes: number } };
    assert.equal(body.files.find((f) => f.fileId === 'f_ctwlist')?.versions, 2);
    assert.equal(body.storage.workspaceUsedBytes, 12);
  });

  test('/files — 소유자 변경(UPDATE)도 잡는다 — 행 수도 최대 id 도 안 바뀌는 축', async () => {
    const res = await revalidate(FILES, () => {
      sqlite.prepare('UPDATE hub_files SET owner_agent_id = ? WHERE id = ?').run(B, 'f_ctwlist');
    });
    assert.equal(res.statusCode, 200);
  });

  test('/files — 꼬리표 달기(0048 · 사람만 대시보드)도 잡는다 · 거르기(tag=)는 identity 에 — 다른 꼬리표의 태그로 304 를 주지 않는다', async () => {
    const res = await revalidate(FILES, () => {
      sqlite.prepare('INSERT INTO hub_file_tags (file_id, tag, created_at) VALUES (?, ?, ?)').run('f_ctwlist', 'ct-tag', NOW_SQL);
    });
    assert.equal(res.statusCode, 200, '꼬리표가 바뀌었는데 304 면 다른 브라우저의 Files 탭이 옛 꼬리표를 보인다');
    assert.deepEqual((res.json() as { files: { fileId: string; tags: string[] }[] }).files.find((f) => f.fileId === 'f_ctwlist')?.tags, ['ct-tag']);
    const all = await app.inject({ method: 'GET', url: FILES });
    const one = await app.inject({ method: 'GET', url: `${FILES}&tag=ct-tag`, headers: { 'if-none-match': all.headers.etag as string } });
    assert.equal(one.statusCode, 200, '거른 목록이 안 거른 목록의 태그로 304 — identity 에 tag 가 없다');
    sqlite.prepare('DELETE FROM hub_file_tags WHERE file_id = ?').run('f_ctwlist');
  });

  test('/files — 무관한 표(reports · tech_nodes)의 쓰기로는 304 그대로', async () => {
    const res = await revalidate(FILES, () => {
      sqlite
        .prepare('INSERT INTO reports (workspace_id, template, title, data) VALUES (?, ?, ?, ?)')
        .run(WS, 'design-report', 'unrelated', '{}');
      sqlite.prepare('UPDATE tech_nodes SET summary = ? WHERE id = ?').run('s', FIX_TECH);
    });
    assert.equal(res.statusCode, 304, '남의 표 쓰기가 파일 목록 캐시를 깼다 — 표별 gen 이 아니다');
  });

  test('⭐ /files — env 상한이 identity 에 있다 — 상한이 바뀌면 DB 가 그대로여도 200', async () => {
    const key = 'HUB_FILES_WORKSPACE_BYTES';
    const saved = process.env[key];
    try {
      const res = await revalidate(FILES, () => {
        process.env[key] = '12345';
      });
      assert.equal(res.statusCode, 200, 'identity 에서 상한이 빠졌다 — 응답의 workspaceLimitBytes 가 바뀌었는데 304 다');
      assert.equal((res.json() as { storage: { workspaceLimitBytes: number } }).storage.workspaceLimitBytes, 12345);
    } finally {
      if (saved === undefined) delete process.env[key];
      else process.env[key] = saved;
    }
  });

  test('/files — 없는 워크스페이스는 404 이고 태그를 달지 않는다', async () => {
    const res = await app.inject({ method: 'GET', url: '/files?workspace=no-such-ws' });
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers['cache-control'], undefined, '404 판정이 선검사보다 뒤에 있다');
  });

  test('/tech/categories — 카테고리 이름 바꾸기(UPDATE slug)로 같은 태그도 200', async () => {
    const res = await revalidate('/tech/categories', () => {
      sqlite.prepare('UPDATE tech_categories SET slug = ? WHERE id = ?').run('ctw-list-renamed', 'tc_ctwlist');
    });
    assert.equal(res.statusCode, 200, '경로가 바뀌었는데 304 면 택소노미 트리가 옛 이름을 보인다');
    const cats = (res.json() as { data: { category: string; count: number }[] }).data;
    assert.ok(cats.some((c) => c.category === 'ctw-list-renamed' && c.count === 1), JSON.stringify(cats.slice(0, 5)));
  });

  test('/tech/categories — tech_usage 쓰기(그 응답이 안 읽는 표)로는 304', async () => {
    const res = await revalidate('/tech/categories', () => {
      sqlite.prepare('INSERT INTO tech_usage (tech_id, workspace_id, project) VALUES (?, ?, ?)').run(FIX_TECH, WS, 'p');
    });
    assert.equal(res.statusCode, 304);
  });
});

describe('⛔ 시계를 읽는 목록은 싼 토큰을 걸지 않는다 — DB 가 가만히 있어도 표시가 뒤집힌다', () => {
  // ⚠️ 누군가 이 두 라우트에 `notModified` 를 걸면 여기가 빨개진다: DB 는 그대로이니 토큰이 같아 304 를 주고,
  //    날이 바뀌어 뒤집힌 표시(검토일 지남 · 멈춤?)를 대시보드가 영원히 못 본다. 상태 코드만 보는 시험으로는
  //    안 보이는 실패라 시계를 실제로 움직인다(Date 만 — 타이머는 그대로).
  const DAY = 86_400_000;
  const techGens = () => (['tech_nodes', 'tech_categories', 'tech_node_categories', 'tech_usage'] as const).map(gen);
  const reportGens = () => (['reports', 'report_status', 'report_favorites', 'agents'] as const).map(gen);

  test('GET /tech — 날이 바뀌면 reviewOverdue 가 뒤집히고 같은 태그로도 200', async (t) => {
    sqlite
      .prepare('INSERT INTO tech_nodes (id, tech_key, title, review_date) VALUES (?, ?, ?, ?)')
      .run('tn_ctwclock', 'ctw-clock', 'clock', '2026-06-15');
    const day0 = Date.parse('2026-06-15T12:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now: day0 });
    const url = '/tech?limit=500';
    const overdue = (body: string) =>
      (JSON.parse(body) as { data: { techKey: string; reviewOverdue: boolean }[] }).data.find(
        (x) => x.techKey === 'ctw-clock',
      )?.reviewOverdue;

    const first = await app.inject({ method: 'GET', url });
    assert.equal(first.statusCode, 200);
    assert.equal(overdue(first.body), false, '셋업: 검토일 당일은 아직 지나지 않았다');
    const g0 = techGens();

    t.mock.timers.setTime(day0 + DAY);
    const again = await app.inject({ method: 'GET', url, headers: { 'if-none-match': first.headers.etag as string } });
    assert.deepEqual(techGens(), g0, '셋업: DB 는 그대로여야 이 시험이 시계만 본다');
    assert.equal(again.statusCode, 200, '/tech 에 싼 토큰이 걸렸다 — 날이 바뀌어도 검토일 지남이 안 보인다');
    assert.equal(overdue(again.body), true);
  });

  test('GET /workspaces/:ws/reports — STALL_DAYS 를 넘기면 stalled 가 뒤집히고 같은 태그로도 200', async (t) => {
    const rid = Number(
      sqlite
        .prepare('INSERT INTO reports (workspace_id, template, name, title, data, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(WS, 'design-report', 'ctw-clock', 'clock', '{}', '2026-06-01 00:00:00').lastInsertRowid,
    );
    sqlite
      .prepare(
        'INSERT INTO report_status (workspace_id, name, state, status_report_id, set_by, set_via, set_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(WS, 'ctw-clock', 'draft', rid, 'user', 'dashboard', '2026-06-01T00:00:00.000Z');
    const t0 = Date.parse('2026-06-02T00:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now: t0 });
    const url = `/workspaces/${WS}/reports?hidden=include&limit=500`;
    const stalled = (body: string) =>
      (JSON.parse(body) as { data: { name: string | null; stalled: boolean }[] }).data.find((r) => r.name === 'ctw-clock')
        ?.stalled;

    const first = await app.inject({ method: 'GET', url });
    assert.equal(first.statusCode, 200);
    assert.equal(stalled(first.body), false, '셋업: 하루 지난 초안은 아직 멈춤이 아니다');
    const g0 = reportGens();

    t.mock.timers.setTime(t0 + STALL_DAYS * DAY);
    const again = await app.inject({ method: 'GET', url, headers: { 'if-none-match': first.headers.etag as string } });
    assert.deepEqual(reportGens(), g0, '셋업: DB 는 그대로여야 이 시험이 시계만 본다');
    assert.equal(again.statusCode, 200, '리포트 목록에 싼 토큰이 걸렸다 — 멈춘 초안이 멈춤으로 안 보인다');
    assert.equal(stalled(again.body), true);
  });
});

describe('⛔ 0035 없는 DB(새 코드가 먼저 뜬 경우) — 본문 해시로 되돌아가고 · 0035 는 다시 돌려도 무해하다', () => {
  test('트리거 27개 · 시드 9행이 있다 · 9표 전부 WATCHED_TABLES 에 있다 (아래 시험이 공허하지 않게)', () => {
    // ⚠️ 위 "전수" 프로브는 WATCHED_TABLES 를 돈다 — 거기서 표 하나를 빼면 프로브도 조용히 하나 줄어 초록이다
    //    (돌연변이로 확인: 79 → 78 개 · fail 0). 그래서 0035 의 표 목록을 여기 따로 적어 대조한다.
    const missing = NEW_TABLES.filter((t) => !(WATCHED_TABLES as readonly string[]).includes(t));
    assert.deepEqual(missing, [], `0035 가 세는데 감시자 · 토큰이 안 읽는 표: ${missing.join(', ')}`);
    assert.equal(newTriggerNames().length, NEW_TABLES.length * 3);
    for (const t of NEW_TABLES) gen(t);
  });

  test('행과 트리거가 없으면 304 를 토큰으로 주지 않는다 — 본문을 만들어 해시로 판정', async () => {
    const saved = sqlite
      .prepare(`SELECT name, gen FROM write_gen WHERE name IN (${NEW_TABLES.map(() => '?').join(', ')})`)
      .all(...NEW_TABLES) as { name: string; gen: number }[];
    assert.equal(saved.length, NEW_TABLES.length);
    for (const name of newTriggerNames()) sqlite.exec(`DROP TRIGGER \`${name}\``);
    sqlite.prepare(`DELETE FROM write_gen WHERE name IN (${NEW_TABLES.map(() => '?').join(', ')})`).run(...NEW_TABLES);
    try {
      assert.equal(readGenerations(['hub_files', 'hub_file_versions']), null, '행이 없는데 판정했다 — 0 으로 채우면 낡은 304 가 영구화된다');
      for (const url of [`/files?workspace=${WS}`, '/tech/categories']) {
        const first = await app.inject({ method: 'GET', url });
        assert.equal(first.statusCode, 200, `${url}: 0035 없는 DB 에서 500 이면 최적화가 화면을 죽인다`);
        const etag = first.headers.etag as string;
        assert.match(etag ?? '', /^"/, `${url}: 3단계(본문 해시 ETag)로 되돌아가야 한다`);
        const hit = await withSqlRecording(() =>
          app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } }),
        );
        assert.equal(hit.result.statusCode, 304, `${url}: 본문 해시로도 304 는 난다`);
        const table = url.startsWith('/files') ? 'hub_files' : 'tech_categories';
        assert.ok(readsFrom(hit.sql, table) > 0, `${url}: 근거 없이 싼 304 를 줬다 — 본문을 안 만들었다`);
      }
    } finally {
      sqlite.exec(readFileSync(MIGRATION_0035, 'utf8'));
      const put = sqlite.prepare('INSERT OR REPLACE INTO write_gen (name, gen) VALUES (?, ?)');
      for (const r of saved) put.run(r.name, r.gen);
    }
    assert.equal(newTriggerNames().length, NEW_TABLES.length * 3, '0035 를 다시 돌려 트리거가 돌아와야 한다');
  });

  test('멱등 — 0035 를 다시 돌려도 오류 없음 · 트리거가 겹치지 않아 쓰기 하나 = +1', () => {
    const before = gen('report_favorites');
    sqlite.exec(readFileSync(MIGRATION_0035, 'utf8'));
    sqlite.exec(readFileSync(MIGRATION_0035, 'utf8'));
    assert.equal(gen('report_favorites'), before, '다시 돌리기가 세대를 건드렸다(INSERT OR IGNORE 여야 한다)');
    assert.equal(newTriggerNames().length, NEW_TABLES.length * 3);
    sqlite.prepare('INSERT INTO report_favorites (workspace_id, name) VALUES (?, ?)').run(WS, 'idem');
    assert.equal(gen('report_favorites'), before + 1, '트리거가 겹쳐 쓰기 하나에 여러 번 셌다');
    sqlite.prepare('DELETE FROM report_favorites WHERE workspace_id = ? AND name = ?').run(WS, 'idem');
  });

  test('★ 다시 누르기(INSERT OR IGNORE 로 무시된 삽입)는 세지 않는다 — 캐시를 헛되이 깨지 않는다', () => {
    sqlite.prepare('INSERT INTO report_favorites (workspace_id, name) VALUES (?, ?)').run(WS, 'twice');
    const g = gen('report_favorites');
    sqlite.prepare('INSERT OR IGNORE INTO report_favorites (workspace_id, name) VALUES (?, ?)').run(WS, 'twice');
    assert.equal(gen('report_favorites'), g);
  });
});
