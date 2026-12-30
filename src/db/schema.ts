import { sqliteTable, text, integer, real, blob, primaryKey, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// ─── 1. workspaces ─────────────────────────────────────────
export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),                    // 'calc-app'
  name: text('name').notNull(),
  description: text('description'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 2. projects ───────────────────────────────────────────
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),                    // 'calc-server'
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),
  role: text('role'),                             // 'server' | 'client' | 'mobile' | 'admin'
  laptop: text('laptop'),                         // 'A' | 'B'
});

// ─── 3. agents (ADR-002 + DEV-001 확장) ────────────────────
export const agents = sqliteTable('agents', {
  id: text('id').primaryKey(),                    // 'calc-app-calc-server-a'
  projectId: text('project_id').notNull().references(() => projects.id),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  laptop: text('laptop'),
  status: text('status').default('online'),
  lastSeen: text('last_seen').default(sql`CURRENT_TIMESTAMP`),
  registeredAt: text('registered_at').default(sql`CURRENT_TIMESTAMP`),
  // DEV-001 FEAT-002: 다중 역할 에이전트
  sessionId: text('session_id'),                  // UUID, 서버 자동 발급
  role: text('role').default('default'),           // api, reviewer, infra 등
  roleDesc: text('role_desc'),                    // 역할 설명
  parentAgentId: text('parent_agent_id').references((): AnySQLiteColumn => agents.id), // 파생 역할 원본 참조 (self-ref → 명시 타입으로 순환추론 차단)
  // 옛 DEV-001 FEAT-001 칸 sse_connected · sse_connected_at 은 선언에서 걷었다(리포트 #2211 ⑨ · 11-16 묶음 L — 쓰는 코드 0 · 에이전트 /sse 10-26 닫힘) ·
  // DB 칸은 L2 drizzle(다음 배포)이 걷는다 — 그 전까지 DB 에 남아도 drizzle 은 선언한 칸만 읽는다(넣기는 DB 기본값 0 · NULL).
});

// ─── 4. messages ───────────────────────────────────────────
export const messages = sqliteTable('messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  fromAgentId: text('from_agent_id').references(() => agents.id),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  content: text('content').notNull(),
  type: text('type').default('notify'),            // notify | question | answer | context
  refMsgId: integer('ref_msg_id').references((): AnySQLiteColumn => messages.id),
  isDirect: integer('is_direct').default(0),        // 1 = 크로스 워크스페이스 direct message (flow_edge 미생성)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  // 허브가 보낸 알림의 발신 ID(`hub:machines` 등) — 그때 from_agent_id·workspace_id 는 NULL(drizzle/0029 · src/messaging/system.ts).
  // ⚠️ 본문(content) 뒤 칸이다 — 메시지 전량을 훑으며 이 칸을 읽지 마라(Key Design Decisions · 넘침 페이지).
  fromSystem: text('from_system'),
});

// ─── 5. message_targets ────────────────────────────────────
export const messageTargets = sqliteTable('message_targets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  messageId: integer('message_id').references(() => messages.id),
  toAgentId: text('to_agent_id').references(() => agents.id),
  status: text('status').default('pending'),       // pending | read | replied
  readAt: text('read_at'),
}); // 색인도 SQL 에만(다른 색인과 같다) — (to_agent_id, status) 0002 · (message_id) 0041 · 받은 쪽 최신 · MAX = 0043 idx_message_targets_to_agent_message(to_agent_id, message_id)

// ─── 6. shared_context ─────────────────────────────────────
export const sharedContext = sqliteTable('shared_context', {
  key: text('key').notNull(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  value: text('value'),
  summary: text('summary'),                          // value 요약 (list_context용, 토큰 절약)
  // 요약이 **마지막으로 바뀐 시점**(ISO+Z). NULL = 모름 — 0024 에서 백필하지 않았다.
  // updated_at 은 값이 바뀌어도 오르지만 이 컬럼은 요약이 실제로 달라질 때만 오른다.
  // patch_context 가 summary 를 보존하며 updated_at 만 올려 요약이 조용히 낡던 것을 보이게 한다.
  summaryUpdatedAt: text('summary_updated_at'),
  ownerId: text('owner_id'),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  primaryKey({ columns: [t.key, t.workspaceId] }),
]);

// ─── 6b. context_snapshots (shared_context 파괴적 쓰기의 직전 값, 0020) ──
// shared_context는 upsert 단일 행이라 덮어쓰면 이전 값이 영구 소멸한다(reports처럼 버전이 안 쌓임).
// 실사용 사고: 33키→19키 "압축" 중 살아있는 3건 유실 → 복구 불가였다. 그래서 **모든 파괴적 쓰기**
// (set_context 덮어쓰기·delete_context) 직전 값을 보관하고 **키당 최근 N개만** 남긴다.
// 축소 표적 필터를 쓰지 않는 이유: 비축소 파괴 쓰기(살아있는 항목→장황한 플레이스홀더)를 놓친다.
export const contextSnapshots = sqliteTable('context_snapshots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  key: text('key').notNull(),
  value: text('value'),                               // 덮이기 전 값(원본 그대로)
  summary: text('summary'),
  ownerId: text('owner_id'),
  updatedAt: text('updated_at'),                      // 덮이기 전 값의 updated_at
  snapshotAt: text('snapshot_at').notNull(),          // 보관 시각
  reason: text('reason').notNull(),                   // 현재: set_context | delete_context
                                                      // 과거 행엔 롤백된 툴 사유도 있다(patch_context 등) — 읽기는 좁히지 말 것
});

// ─── 7. flow_nodes ─────────────────────────────────────────
export const flowNodes = sqliteTable('flow_nodes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  agentId: text('agent_id').references(() => agents.id),
  label: text('label'),
  posX: real('pos_x').default(100),
  posY: real('pos_y').default(100),
  color: text('color').default('#3B8BD4'),
});

// ─── 8. flow_edges ─────────────────────────────────────────
export const flowEdges = sqliteTable('flow_edges', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  fromNodeId: integer('from_node_id').references(() => flowNodes.id),
  toNodeId: integer('to_node_id').references(() => flowNodes.id),
  messageId: integer('message_id').references(() => messages.id),
  label: text('label'),                            // 'notify' | 'question' | 'answer'
  status: text('status').default('pending'),        // pending | read | replied
});

// ─── 9. (옛 sse_connections — 선언에서 걷었다 · 리포트 #2211 ⑨ · 11-16 묶음 L · 표는 L2 drizzle 이 걷는다) ──

// ─── 11. hub_projects (FEAT: 쇼케이스 프로젝트 등록 — IF-MCP-HUB) ──
// 외부 Showcase 앱이 GET으로 소비하는 프로젝트 메타. 에이전트가 MCP로 upsert(쓰기),
// Showcase는 REST GET(읽기 전용). 운영 projects(역할 단위)와 별개 리소스.
export const hubProjects = sqliteTable('hub_projects', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  projectKey: text('project_key').notNull(),          // 안정 식별자 (caller 지정)
  title: text('title').notNull(),
  description: text('description'),                    // Markdown
  features: text('features'),                          // JSON 배열 문자열
  subtitle: text('subtitle'),
  systemRequirements: text('system_requirements'),
  tags: text('tags'),                                 // JSON 배열 문자열
  registeredBy: text('registered_by'),                // 등록 에이전트 id
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.projectKey] }),
]);

// ─── 10. entries (FEAT: 구조화 인계/보고 — handoff/report) ──
// 인계(handoff)·보고(report)를 1급 엔트리로. role 기반 주소(to_role)로
// 인수자가 신규 id여도 get_latest(workspace, role)로 수령 가능.
// 상태: active → acked | superseded. supersedes는 self-ref 정정 체인.
export const entries = sqliteTable('entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  kind: text('kind').notNull(),                       // 'handoff' | 'report'
  fromAgentId: text('from_agent_id').references(() => agents.id),
  toRole: text('to_role').notNull(),                  // 주소 = role (인수자 미래 id 무관)
  summary: text('summary'),
  decided: text('decided'),                           // JSON 배열 문자열
  pending: text('pending'),                           // JSON 배열 문자열
  nextActions: text('next_actions'),                  // JSON 배열 문자열
  pointers: text('pointers'),                         // JSON 객체 문자열 {commit,branch,docs[],context_keys[]}
  status: text('status').default('active'),           // 'active' | 'acked' | 'superseded'
  supersedesId: integer('supersedes_id'),             // self-ref (정정 체인 원본)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  ackedAt: text('acked_at'),
  ackedBy: text('acked_by').references(() => agents.id),
});

// ─── 12. reports (FEAT: 블록 기반 HTML 리포트) ──
// 에이전트가 블록 데이터(JSON)를 등록 → 허브가 신뢰 템플릿으로 렌더해 HTML 서빙.
// data = JSON { meta?, blocks[] }. HTML이 아니라 데이터를 저장(render-on-read).
// name = 안정 식별자(선택) — 동일 name 최신본 포인터 용도. 누적(id로 쌓임).
export const reports = sqliteTable('reports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  agentId: text('agent_id').references(() => agents.id),
  template: text('template').notNull(),               // 레이아웃/블록셋 식별자 (예: 'design-report')
  name: text('name'),                                 // 안정 식별자(선택)
  title: text('title').notNull(),
  data: text('data').notNull(),                       // JSON { meta?, blocks[] }
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 12b. report_favorites (리포트 ★ — 목록 최상단 고정, 0018) ──
// **리포트 id가 아니라 name에 별을 건다**: 같은 name 재등록 = 새 버전 행이므로 id에 걸면 새 버전마다
// 별이 풀린다. 안정 식별자 name에 걸어야 버전이 바뀌어도 별이 따라간다. reports에 FK 없음(name은
// 버전마다 중복이라 유일 키가 아니고, 리포트가 사라져도 미매칭 행일 뿐 무해). 로그인 부재로 워크스페이스 공용.
export const reportFavorites = sqliteTable('report_favorites', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),                       // reports.name (안정 식별자)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.name] }),
]);

// ─── 12b2. report_categories (리포트 대분류 — 문서 단위 · 고른 것만 · 0049) ──
// 줄이 없으면 대분류 = 그 name 최신 판의 템플릿 기본값(src/reports/templates.ts categoryOfTemplate) · 줄이 있으면 판이 바뀌어도 그 값.
// 이름 검사는 코드(REPORT_CATEGORIES — DB CHECK 없음) · 쓰는 곳 = src/reports/category-store.ts 하나 · 감시 표(트리거는 SQL 에만).
export const reportCategories = sqliteTable('report_categories', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),                       // reports.name (안정 식별자)
  category: text('category').notNull(),               // report · plan · design · ops · general
  setBy: text('set_by').notNull(),                    // 'import' · 'user'(대시보드)
  setVia: text('set_via').notNull(),                  // import · dashboard(사람만 · 11-23 소유자 A안 · MCP 툴 없음)
  setAt: text('set_at').notNull(),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.name] }),
]);

// ─── 12c. (옛 report_closed — 0030 이 report_status 로 옮겼다 · 선언에서 걷었다 · 리포트 #2211 ⑨ · 11-16 묶음 L · 표는 L2 drizzle 이 걷는다) ──

// ─── 12d. report_status (리포트 상태 — 초안·결정 대기·보류·확정·종료·이관·대체·폐기·철회, 0030) ──
// 종료(report_closed)를 넓힌 것 — 같은 (workspace_id, name) 키 · 같은 "판 고정" 규칙: statusReportId = 정할 때의
// 최신 판 id 이고 **새 판이 오면 풀린다**(statusReportId < 최신 id). 풀린 행은 남겨 "판 #N 기준이었다"를 보인다.
// 상태 이름·필수 칸·누가 바꾸나는 src/reports/status.ts(순수 함수)가 정한다 — DB CHECK 없음(tech 상태 링 선례).
// 옛 report_closed 는 안 쓴다(0030 이 행을 옮겼다 · 선언은 11-16 L 에서 걷었고 표는 L2 drizzle 이 걷는다).
export const reportStatus = sqliteTable('report_status', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),
  state: text('state').notNull(),
  statusReportId: integer('status_report_id').notNull(),
  reason: text('reason'),
  target: text('target'),
  decider: text('decider'),
  reviewAt: text('review_at'),
  setBy: text('set_by').notNull(),
  setVia: text('set_via').notNull(),
  setAt: text('set_at').notNull(),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.name] }),
]);

// report_status_events — 상태가 바뀔 때마다 한 줄. ⚠️ **append-only 를 DB 트리거가 강제**한다
// (report_status_events_no_update · _no_delete — 다른 트리거들과 같이 SQL 에만 있고 여기엔 없다).
export const reportStatusEvents = sqliteTable('report_status_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull(),
  name: text('name').notNull(),
  at: text('at').notNull(),
  actor: text('actor').notNull(),
  via: text('via').notNull(),
  beforeState: text('before_state'),
  afterState: text('after_state'),
  reportId: integer('report_id').notNull(),
  reason: text('reason'),
  target: text('target'),
  decider: text('decider'),
  reviewAt: text('review_at'),
}); // 색인 idx_report_status_events_name(workspace_id, name, id)도 SQL 에만(다른 색인과 같다)

// ─── 13. report_images (FEAT: 리포트 image 블록 — 래스터 이미지 저장) ──
// 전역 content-addressed blob 저장소. id = 'img_'+sha256[:24] (전역 PK) — 동일 바이트는
// 동일 id로 수렴하므로 업로드가 멱등 dedup 된다. workspaceId/agentId는 "최초 업로더"
// provenance 메타일 뿐 키가 아니다(전역 dedup이라 워크스페이스를 키에 넣지 않음).
// 모든 업로드는 sharp 재인코딩(EXIF/메타 제거 + 폴리글랏 무력화 + 실포맷 강제)을 거친
// 클린 래스터 바이트만 저장. SVG·외부URL 불가. 서빙은 GET /images/:id (nosniff + 신뢰 mime).
// bytes(BLOB)는 서빙 시에만 select — 메타/리스트 경로에서는 제외(응답 비대화 방지).
export const reportImages = sqliteTable('report_images', {
  id: text('id').primaryKey(),                        // 'img_'+sha256[:24] (전역 content address)
  sha256: text('sha256').notNull(),                   // 재인코딩 바이트 full sha256 (무결성)
  workspaceId: text('workspace_id').references(() => workspaces.id), // provenance (최초 업로더), nullable
  agentId: text('agent_id').references(() => agents.id),             // provenance, nullable
  mime: text('mime').notNull(),                       // image/png | image/jpeg | image/webp
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  byteSize: integer('byte_size').notNull(),
  bytes: blob('bytes', { mode: 'buffer' }).notNull(), // 재인코딩된 클린 래스터 바이트
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 14. feature_guides (FEAT (c) 위키모델: 안정 ID 노드 기반 코드맵) ──
// 메인 기능별 "고정 스키마" 기록 — 신규 세션이 콜드스타트에 소스를 재분석하지 않게.
// (c) 전환: path=자연키의 취약함(입력자마다 다른 단어·이동 시 참조 깨짐·링크된 다중문서)
// 을 벗어나 **시스템 생성 안정 ID** 기반 노드 모델. 사람/에이전트는 여전히 경로(feature_key
// = "report/blocks")로 보고 입력하고, 시스템은 id로 저장·링크한다:
//   • id      = 불변 정체성(PK). 이동/이름변경에도 안 바뀜 → 링크가 안 깨짐.
//   • parent_id = 위치(self-ref, NULL=최상위). 이동 = 이 값만 변경(reparent).
//   • slug    = 경로 세그먼트. 이름변경 = 이 값만 변경.
//   • kind    = 'guide'(내용 보유) | 'folder'(구조 전용 — 경로 중간 노드 자동생성).
//   • related = JSON [node_id] — 가이드↔가이드 링크. id로 저장하므로 대상 이동에도 생존.
// path(report/blocks)는 parent 체인에서 **파생**(저장 안 함, 자연키 아님). 노드 행이 곧
// 가이드(내용 직접 보유)라 노드테이블↔가이드테이블 이중 진실원(desync)이 없다.
// 콘텐츠 컬럼(summary/key_files/anchor_commit 등)은 folder 노드를 허용하려 NULLABLE —
// kind='guide' 필수성은 툴 레이어(set_feature_guide)에서 강제한다.
// freshness는 저장하지 않고 read-time에 git으로 계산(anchor_commit vs HEAD, 쓰기 하드게이트).
// 형제 유일성 = UNIQUE(workspace_id, IFNULL(parent_id,''), slug) — 0009.sql의 표현식 인덱스
// (SQLite는 UNIQUE에서 NULL을 서로 distinct로 봐서 NULL 루트 충돌을 못 막으므로 IFNULL로 정규화).
export const featureGuides = sqliteTable('feature_guides', {
  id: text('id').primaryKey(),                        // 'fg_'+hex — 불변 정체성
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  parentId: text('parent_id').references((): AnySQLiteColumn => featureGuides.id), // 위치(self-ref) — 이동=이 값
  slug: text('slug').notNull(),                       // 경로 세그먼트 — 이름변경=이 값
  title: text('title'),                               // 표시 제목(선택; 없으면 파생 path)
  kind: text('kind').notNull().default('guide'),      // 'guide' | 'folder'(구조 전용)
  // 옛 ord(형제 정렬 · 쓰는 코드 0)는 선언에서 걷었다(리포트 #2211 ⑨ · 11-16 묶음 L · 칸은 L2 drizzle 이 걷는다)
  project: text('project'),                           // 작성 에이전트 project에서 유도(출처)
  summary: text('summary'),                           // 한 줄 목적 (guide; folder=NULL)
  entryPoints: text('entry_points'),                  // JSON string[] — 읽기 시작점(file:symbol)
  keyFiles: text('key_files'),                        // JSON [{path, role?}] — 드리프트 감시 대상
  extendHere: text('extend_here'),                    // 수정 레시피("X 추가하려면 이 파일들")
  gotchas: text('gotchas'),                           // JSON string[] — 함정
  gates: text('gates'),                               // 검증법 (npm run check 등)
  anchorCommit: text('anchor_commit'),                // 작성 시 HEAD SHA (freshness 기준선)
  related: text('related'),                           // JSON [node_id] — id 링크(이동 생존)
  authorAgentId: text('author_agent_id').references(() => agents.id), // provenance
  verified: integer('verified').default(0),           // maintainer 승인 0|1 (= verified_at != null의 빠른 플래그)
  verifiedBy: text('verified_by'),                    // 검증한 에이전트 id (provenance; 0016)
  verifiedAt: text('verified_at'),                    // 검증 시점 커밋 SHA — read-time에 이 커밋 대비 검증 신선도 계산 (0016)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 15. feature_guide_repos (FEAT: (워크스페이스, project)별 repo 레지스트리 — cross-machine freshness) ──
// feature_guides의 freshness는 허브가 git으로 계산하므로, 원격 워크스페이스(다른 랩탑)의
// repo를 허브가 접근하려면 매핑이 필요하다. 정적 env(FEATURE_GUIDE_REPOS) 대신 DB에 두어
// 에이전트가 셀프 등록(재시작 불요). 허브는 remote_url을 **--mirror(bare, 워킹트리 없음)**로
// local_path에 clone/fetch만 한다(read-only — checkout/실행 절대 안 함). sync_feature_guide_repo
// 가 fetch로 최신화하고, set_feature_guide는 anchor 미도달 시 자동 fetch 1회 후 재확인한다.
//   • PK=(workspace_id, project) — 같은 워크스페이스에 repo가 다른 project가 여럿일 때 project별 미러.
//     project=''는 "워크스페이스 기본 repo"(0013 이전 단일 미러). resolve는 (ws,project)→(ws,'')→static
//     2단 fallback이라, project별 등록이 없으면 기본 repo로 떨어진다(하위호환·비파괴).
export const featureGuideRepos = sqliteTable('feature_guide_repos', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  project: text('project').notNull().default(''),     // '' = 워크스페이스 기본 repo (PK 일부)
  remoteUrl: text('remote_url').notNull(),            // git clone URL (허브가 접근 가능해야)
  localPath: text('local_path'),                      // 허브의 bare 미러 클론 경로(첫 sync 후 세팅)
  lastSyncedAt: text('last_synced_at'),               // 마지막 clone/fetch 시각
  lastHead: text('last_head'),                        // 마지막 sync 시 HEAD(표시/진단용)
  registeredBy: text('registered_by').references(() => agents.id),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
  branch: text('branch').notNull().default(''),      // freshness 기준 브랜치 ('' = 미러 기본 HEAD). refs/heads/<branch> tip 기준. 0014
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.project] }),
]);

// ─── 16. tech_nodes (FEAT: tech-registry — 조직 전역 기술 레지스트리, 의도적으로 workspace_id 없음) ──
// 조직이 지지하는 기술/패턴/알고리즘을 1급 노드로. context/entries/feature_guides에 이은
// **4번째 지식 타입**: "조직이 무엇을 쓰고 왜 쓰나(+누가 쓰나)". 격리 화해 = 노드는 조직 전역(읽기),
// workspace 결합은 tech_usage 조인에만(자기스코프 쓰기). currency = 상태 링(Adopt|Trial|Assess|Hold)
// + 검토일 + supersedes 계보 (**git freshness 아님** — 내구성 지식엔 범주오류).
//   • id       = 불변 정체성(PK) 'tn_'+hex. 조인/링크가 이 값 참조 → 이름변경/재분류에도 안 깨짐.
//   • tech_key = 사람/에이전트 입력 슬러그(조직 전역 UNIQUE, 0012 인덱스). set_tech 멱등 핸들.
//   • refs     = JSON string[] (참조 링크/문서). `references`는 SQL 예약어라 refs로 회피.
// status 허용집합·tech_key 형식은 툴 레이어(zod)에서 강제 — DB CHECK 없음(이 DB 전역 관례).
// author는 조직 전역 행이라 agents FK 없이 plain text(워크스페이스 스코프 에이전트 참조는 스코프 스멜).
export const techNodes = sqliteTable('tech_nodes', {
  id: text('id').primaryKey(),                        // 'tn_'+hex — 불변 정체성
  techKey: text('tech_key').notNull(),                // 조직 전역 슬러그(멱등 핸들) — UNIQUE(0012)
  title: text('title').notNull(),
  summary: text('summary'),                           // 한 줄 정의
  rationale: text('rationale'),                       // 왜 이걸 쓰나(Markdown)
  tradeoffs: text('tradeoffs'),                       // 트레이드오프/대안(Markdown)
  refs: text('refs'),                                 // JSON string[] — 참조 링크/문서
  status: text('status').notNull().default('Assess'), // 링: Adopt|Trial|Assess|Hold (툴 강제)
  reviewDate: text('review_date'),                    // 다음 검토 예정일(YYYY-MM-DD)
  supersedesId: text('supersedes_id').references((): AnySQLiteColumn => techNodes.id), // 정정/대체 계보
  related: text('related'),                            // JSON [tech_id] — tech↔tech 관련(see-also) 링크. id 저장 → rename 생존(0015)
  author: text('author'),                             // 작성자(조직 전역 — agents FK 없음, plain text)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 17. tech_categories (조직 전역 카테고리 노드 — feature_guides 위키모델 차용, 0017) ──
// 하드코딩 6루트(TOP_CATEGORIES)를 1급 데이터로: id(불변 정체성)·parent_id(위치=이동, NULL=루트)·
// slug(이름). 경로는 parent 체인에서 파생(저장 안 함) → rename=slug 1행 UPDATE(O(1)). feature_guides와
// 달리 workspace 축 없음(조직 전역)·콘텐츠 없음(구조 라벨). 형제 유일 UNIQUE(IFNULL(parent_id,''),slug).
export const techCategories = sqliteTable('tech_categories', {
  id: text('id').primaryKey(),                          // 'tc_'+hex(신규) 또는 시드 'tc_<slug>'(6루트) — 불변
  parentId: text('parent_id').references((): AnySQLiteColumn => techCategories.id), // NULL=루트, 이동=reparent
  slug: text('slug').notNull(),                         // 세그먼트 이름. 경로는 buildCatPathMap이 parent 체인 역산
  title: text('title'),                                 // 표시명(선택)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

// ─── 18. tech_node_categories (M:N — 다중분류; tech_nodes ↔ tech_categories 멤버십, 0017) ──
// category_id(불변 노드 id) 참조 → 카테고리 rename/이동에도 멤버십 불변(경로 재작성 없음).
// 한 노드가 여러 카테고리에 동시 등장(gRPC = communication + architecture) → 단일부모 트리 아님.
export const techNodeCategories = sqliteTable('tech_node_categories', {
  techId: text('tech_id').notNull().references(() => techNodes.id),
  categoryId: text('category_id').notNull().references(() => techCategories.id),
}, (t) => [
  primaryKey({ columns: [t.techId, t.categoryId] }),
]);

// ─── 19. tech_usage (M:N — "누가 쓰나", 자기스코프 쓰기) ──
// 에이전트가 자기 workspace/project가 이 기술을 쓴다고 선언. PK가 (tech,ws,project)라 멱등.
// workspace 결합은 오직 여기에만(노드는 조직 전역). from_agent_id에서 ws/project 유도(자기스코프).
export const techUsage = sqliteTable('tech_usage', {
  techId: text('tech_id').notNull().references(() => techNodes.id),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  project: text('project').notNull(),
  note: text('note'),                                 // 이 프로젝트에서의 사용 맥락(선택)
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  primaryKey({ columns: [t.techId, t.workspaceId, t.project] }),
]);

// ─── 20. tech_guide_links (M:N — 조직 기술노드 → 앱 feature_guide 코드맵) ──
// 페이오프 링크: 조직 '무엇/왜'(tech) → 앱 '어디를 고치나/유효한가'(feature_guide, 라이브 git freshness).
// feature_guides.id(노드 id) 참조. 가이드 삭제는 cascade 안 됨(no action) → orphan 스크럽은 툴 레이어.
export const techGuideLinks = sqliteTable('tech_guide_links', {
  techId: text('tech_id').notNull().references(() => techNodes.id),
  featureGuideId: text('feature_guide_id').notNull().references(() => featureGuides.id),
}, (t) => [
  primaryKey({ columns: [t.techId, t.featureGuideId] }),
]);

// ─── 21. write_gen (싼 변경 토큰 — 표별 쓰기 세대, 0025) ──
// 조건부 GET(ETag)은 네트워크만 아꼈다 — 해시를 내려면 응답을 다 만들어야 해서 **304 에도
// 서버가 전액을 냈다**(실측 `/conversations` 304 = 72ms). 그래서 "바뀌었나"를 **본문 없이**
// 판정할 수단을 둔다: 표마다 세대 카운터를 두고 쓰기마다 +1.
// ⚠️ **+1 하는 것은 트리거다(drizzle/0025) — 여기 없다.** search_fts·reports_no_update 와 같은
//    자리다. 앱 코드가 훅을 빠뜨려도 갈라질 수 없게 DB 안에서 센다. 코드만 읽으면 안 보인다.
// 읽기는 `src/api/change-token.ts` 가 소유한다(행이 없으면 **304 를 주지 않는다** — fail-open).
export const writeGen = sqliteTable('write_gen', {
  name: text('name').primaryKey(),                    // 감시 대상 표 이름
  gen: integer('gen').notNull().default(0),            // 쓰기마다 +1 (영속 · 단조 증가)
});

// ─── 22. hub_files · hub_file_versions · hub_file_tokens (파일 보관소 — LAN 시제품, 0026) ──
// 에이전트가 파일을 올리고 내려받는다. **바이트는 여기 없다** — 디스크(HUB_FILES_DIR)에 판 id 이름으로
// 두고, 여기엔 메타·판 이력·1회용 전송 토큰만 둔다(근거·소유자 결정은 drizzle/0026 · src/files/store.ts 머리).
export const hubFiles = sqliteTable('hub_files', {
  id: text('id').primaryKey(),                        // 'f_'+16hex — 판이 바뀌어도 그대로인 파일 주소
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),                       // 표시 이름(정제됨)
  scope: text('scope').notNull(),                     // 'workspace'(공용) | 'agent'(소유자·계보만) — 툴이 강제
  ownerAgentId: text('owner_agent_id').notNull().references(() => agents.id), // 지금 소유자(대시보드에서 변경)
  createdBy: text('created_by').notNull().references(() => agents.id),        // 처음 만든 에이전트(불변)
  status: text('status').notNull().default('active'), // active | deleted(사용자만) | abandoned(첫 판이 끝내 안 옴 — 스위퍼)
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const hubFileVersions = sqliteTable('hub_file_versions', {
  id: text('id').primaryKey(),                        // 'fv_'+16hex — 디스크 파일 이름(사용자 이름은 경로에 안 들어간다)
  fileId: text('file_id').notNull().references(() => hubFiles.id),
  version: integer('version'),                        // ready 가 되는 순간 매긴다(pending·failed 는 NULL)
  baseVersion: integer('base_version'),               // 새 판이 바탕으로 삼은 판(첫 판은 NULL)
  status: text('status').notNull().default('pending'), // pending | ready | failed | deleted
  declaredSize: integer('declared_size'),             // 요청 때 밝힌 크기(선택 — 대조용)
  declaredSha256: text('declared_sha256'),            // 요청 때 밝힌 sha256(선택 — 대조용)
  size: integer('size'),                              // 실제 받은 바이트(ready 부터)
  sha256: text('sha256'),                             // 실제 받은 바이트의 sha256(ready 부터)
  note: text('note'),                                 // 이 판의 설명
  uploadedBy: text('uploaded_by').notNull().references(() => agents.id),
  createdAt: text('created_at').notNull(),
  completedAt: text('completed_at'),
  deletedAt: text('deleted_at'),
});

export const hubFileTokens = sqliteTable('hub_file_tokens', {
  tokenHash: text('token_hash').primaryKey(),         // sha256(토큰) — 원문 비저장
  versionId: text('version_id').notNull().references(() => hubFileVersions.id),
  kind: text('kind').notNull(),                       // upload | download
  issuedTo: text('issued_to').notNull().references(() => agents.id),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),                            // 1회용 — 쓰는 순간 찍는다
  // 2a-2(0040) — 그 주소를 받은 세션의 로그인(쓸 때 끝났으면 거절 · 인증 없는 세션 = NULL · docs/DESIGN-auth-2a-2.md 7 절)
  familyId: text('family_id').references((): AnySQLiteColumn => oauthFamilies.id),
  deviceTokenId: text('device_token_id').references((): AnySQLiteColumn => deviceTokens.id),
});

// ─── 23. machines · machine_members · machine_claims · machine_events (머신 잠금, 0028) ──
// 공용 머신(맥·우분투 리그 등)의 사용 순서를 잠금으로 — **허브 전역**(워크스페이스 칸 없음). 근거·소유자 결정은
// drizzle/0028 머리 · docs/DESIGN-machine-lock.md · 로직은 src/machines/(판정 = rules.ts 순수 함수 · 쓰기 = store.ts).
// ⚠️ machine_events 는 append-only 를 **DB 트리거가** 강제한다(UPDATE·DELETE 거부) — 트리거는 여기 없고 SQL 에만 있다.
// 색인도 SQL 에만(0028 · 0029 · 0043) — 상세가 그 머신의 사건 · 잠금 수에 비례하지 않게 0043 이 셋을 더했다:
// idx_machine_events_machine_kind(machine_id, kind, id) · idx_machine_claims_machine_ended(machine_id, ended_at DESC, status) ·
// idx_machine_claims_machine_agent_granted(machine_id, agent_id, granted_at).
export const machines = sqliteTable('machines', {
  id: text('id').primaryKey(),                        // 'm_'+16hex
  name: text('name').notNull(),                       // 이름표(UNIQUE) — 유일성의 정본은 fingerprint
  fingerprint: text('fingerprint').notNull(),         // sha256("mcp-agent-hub machine v1:"+OS 머신 ID) — UNIQUE
  modes: text('modes').notNull(),                     // JSON string[] — exclusive·shared 는 항상 있다
  conflicts: text('conflicts').notNull(),             // JSON [string,string][] — 배타는 불변식이라 여기 없다
  rulesVersion: integer('rules_version').notNull().default(1), // set_machine_modes CAS
  createdBy: text('created_by').notNull().references(() => agents.id),
  createdAt: text('created_at').notNull(),
});

export const machineMembers = sqliteTable('machine_members', {
  machineId: text('machine_id').notNull().references(() => machines.id),
  agentId: text('agent_id').notNull().references(() => agents.id),
  joinedAt: text('joined_at').notNull(),
}, (t) => [
  primaryKey({ columns: [t.machineId, t.agentId] }),
]);

export const machineClaims = sqliteTable('machine_claims', {
  id: text('id').primaryKey(),                        // 'mc_'+16hex
  machineId: text('machine_id').notNull().references(() => machines.id),
  agentId: text('agent_id').notNull().references(() => agents.id),
  workspaceId: text('workspace_id').notNull(),        // 잡을 때의 워크스페이스(기록용)
  mode: text('mode').notNull(),
  note: text('note'),
  status: text('status').notNull(),                   // queued | held | released | yielded | expired | forced
  leaseMinutes: integer('lease_minutes').notNull(),   // 임대 길이
  requestedAt: text('requested_at').notNull(),        // 줄 순서의 정본
  grantedAt: text('granted_at'),
  expiresAt: text('expires_at'),                      // 임대 끝 — 판정 기준
  expectedEndAt: text('expected_end_at'),             // 예상 끝 — 표시용(D10)
  expectedMinutes: integer('expected_minutes'),
  lastSeenAt: text('last_seen_at').notNull(),         // 줄 생존 확인
  endedAt: text('ended_at'),
  endReason: text('end_reason'),
  groupId: text('group_id'),                          // 여러 머신 한 번에(첫 판은 안 쓴다)
});

export const machineEvents = sqliteTable('machine_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  machineId: text('machine_id').notNull().references(() => machines.id),
  kind: text('kind').notNull(),
  agentId: text('agent_id'),
  claimId: text('claim_id').references(() => machineClaims.id),
  reason: text('reason'),
  before: text('before'),
  after: text('after'),
  ip: text('ip'),
  ua: text('ua'),
  at: text('at').notNull(),
});

// ─── 25. hub_state (허브 상태 한 줄씩 — 키 = 값(JSON 글), 0032) ──
// 첫 키 'tool_manifest' = 지난 기동의 도구 지문(배포 때 새 · 바뀐 도구 알림 · src/tools/tool-changes.ts · drizzle/0032 머리).
export const hubState = sqliteTable('hub_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// ─── 25b. hub_boots (허브 기동 기록 — 기동마다 한 줄, 0041) ──
// 실행 히스토리의 "허브가 다시 떴다 · 얼마나 꺼져 있었나"(src/flow/CLAUDE.md · 기획 #2196 §05). 쓰는 곳 = src/mcp/hub-boots.ts 하나.
// ⚠️ append-only 트리거(hub_boots_no_update · _no_delete)는 여기 없고 SQL 에만 있다(다른 트리거들과 같다).
export const hubBoots = sqliteTable('hub_boots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startedAt: text('started_at').notNull(),            // 이 프로세스의 기동 시각(ISO+Z)
  buildCommit: text('build_commit'),                  // 짧은 커밋(모르면 NULL)
  buildDirty: integer('build_dirty'),                 // 1 · 0 · NULL(모름)
  bootKind: text('boot_kind').notNull(),              // bundle | tsx
  buildVersion: text('build_version'),                // package.json version
  prevAliveAt: text('prev_alive_at'),                 // 지난 프로세스의 마지막 살아 있음(= 내려간 때 · 5분 단위)
});

// ─── 26. 사람 로그인 1단계 (hub_users · hub_sessions · auth_events — 0038 · docs/DESIGN-hub-auth.md 0-3 · 5 절) ──
// ⚠️ auth_events 의 append-only 트리거(auth_events_no_update · _no_delete)는 여기 없고 SQL 에만 있다.
export const hubUsers = sqliteTable('hub_users', {
  id: text('id').primaryKey(),                        // 'u_'+16hex
  login: text('login').notNull(),                     // COLLATE NOCASE · 유일(uq_hub_users_login)
  passwordHash: text('password_hash').notNull(),      // scrypt(src/auth/password.ts)
  totpBox: text('totp_box').notNull(),                // TOTP 비밀 암호문(src/auth/secret-box.ts · R2)
  totpLastStep: integer('totp_last_step'),            // 마지막으로 받은 30초 칸
  state: text('state').notNull().default('active'),   // active | reset
  createdAt: text('created_at').notNull(),
  createdIp: text('created_ip'),
  createdUa: text('created_ua'),
  updatedAt: text('updated_at').notNull(),
});

export const hubSessions = sqliteTable('hub_sessions', {
  id: text('id').primaryKey(),                        // sha256(쿠키 값) — 원문 비저장
  userId: text('user_id').notNull().references(() => hubUsers.id),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at').notNull(),         // 유휴 1시간
  expiresAt: text('expires_at').notNull(),            // 절대 24시간
  stepUpAt: text('step_up_at'),                       // TOTP 다시(C2)
  ip: text('ip'),
  ua: text('ua'),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
});

export const authEvents = sqliteTable('auth_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: text('at').notNull(),
  kind: text('kind').notNull(),
  userId: text('user_id'),
  sessionRef: text('session_ref'),                    // 세션 id 앞 12자
  ip: text('ip'),
  ua: text('ua'),
  detail: text('detail'),
});

// ─── 27. 사람 로그인 2a-1 (OAuth · 승인된 브라우저 · 기기 토큰 · 인증 갈래별 세션 수 — 0039 · docs/DESIGN-auth-2a-1.md 3 절) ──
// 토큰 · 쿠키 원문은 어느 표에도 없다(sha256 만). ⚠️ oauth_clients 의 지우기 금지 트리거(oauth_clients_no_delete)는 여기 없고 SQL 에만 있다.
export const oauthClients = sqliteTable('oauth_clients', {
  clientId: text('client_id').primaryKey(),           // DCR 무작위 id(공개 클라이언트 · 비밀 없음)
  clientName: text('client_name'),                    // 자기신고 · 200자
  redirectUris: text('redirect_uris').notNull(),      // JSON 배열
  kind: text('kind').notNull(),                       // app | cli | other
  createdAt: text('created_at').notNull(),
  createdIp: text('created_ip'),
  lastUsedAt: text('last_used_at'),
});

export const hubDevices = sqliteTable('hub_devices', {
  id: text('id').primaryKey(),                        // sha256(쿠키 __Host-hub_device)
  userId: text('user_id').notNull().references(() => hubUsers.id),
  label: text('label'),
  approvedAt: text('approved_at').notNull(),
  approvedVia: text('approved_via').notNull(),        // number | code
  approvedBySession: text('approved_by_session'),     // 세션 id 앞 12자
  ip: text('ip'),
  lastSeenAt: text('last_seen_at'),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
});

export const oauthFamilies = sqliteTable('oauth_families', {
  id: text('id').primaryKey(),                        // 'fam_'+16hex
  userId: text('user_id').notNull().references(() => hubUsers.id),
  clientId: text('client_id').notNull().references(() => oauthClients.clientId),
  approvedByDevice: text('approved_by_device').references(() => hubDevices.id),
  startedAt: text('started_at').notNull(),
  absoluteAt: text('absolute_at').notNull(),          // 상한 — 로그인 때 정한다(11-07 = +13일 뒤 첫 04:00 · 옛 로그인 = +24시간)
  lastRefreshAt: text('last_refresh_at'),
  lastCallAt: text('last_call_at'),                   // tools/call 만(원칙 ②)
  extendedAt: text('extended_at'),                    // 마지막 [연장](대시보드 · 사람 · 0042) — 쉬는 시계를 지금으로
  startIp: text('start_ip'),
  lastIp: text('last_ip'),
  endedAt: text('ended_at'),
  endReason: text('end_reason'),
});

export const oauthTokens = sqliteTable('oauth_tokens', {
  hash: text('hash').primaryKey(),                    // sha256(토큰)
  familyId: text('family_id').notNull().references(() => oauthFamilies.id),
  kind: text('kind').notNull(),                       // access | refresh
  issuedAt: text('issued_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),                            // refresh 가 쓰인 때
});

export const deviceTokens = sqliteTable('device_tokens', {
  id: text('id').primaryKey(),                        // 'dvt_'+12hex
  hash: text('hash').notNull(),                       // sha256(토큰) · 유일(uq_device_tokens_hash)
  userId: text('user_id').notNull().references(() => hubUsers.id),
  name: text('name').notNull(),
  ownerLabel: text('owner_label'),
  boundIp: text('bound_ip').notNull(),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  extendedAt: text('extended_at'),
  lastUsedAt: text('last_used_at'),
  lastIp: text('last_ip'),
  approvedBySession: text('approved_by_session'),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
});

export const mcpAuthDaily = sqliteTable('mcp_auth_daily', {
  day: text('day').notNull(),                         // 허브 현지 날짜
  kind: text('kind').notNull(),                       // none | oauth | device | ops
  ip: text('ip').notNull(),
  client: text('client').notNull(),
  sessions: integer('sessions').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.day, t.kind, t.ip, t.client] }),
]);

// ─── 28. 사람 로그인 2a-2 (스크립트 토큰 · 에이전트 ID ↔ 기기 · 셸 쓰기 기록 · 알림 — 0040 · docs/DESIGN-auth-2a-2.md 4 절) ──
// 토큰 원문은 없다(sha256 만). ⚠️ 색인(uq_script_tokens_hash · 부분 UNIQUE uq_hub_notices_open)은 여기 없고 SQL 에만 있다.
export const scriptTokens = sqliteTable('script_tokens', {
  id: text('id').primaryKey(),                        // 'st_'+16hex
  hash: text('hash').notNull(),                       // sha256(hubst_…) · 유일(uq_script_tokens_hash)
  familyId: text('family_id').notNull().references(() => oauthFamilies.id),
  createdAt: text('created_at').notNull(),            // 받아 간 때(토큰은 그때 만든다)
  note: text('note'),                                 // 무슨 스크립트(자기신고 · 60자)
  issuedAgent: text('issued_agent'),                  // 받는 표를 받은 세션의 첫 신원(자기신고)
  issuedIp: text('issued_ip'),
  lastUsedAt: text('last_used_at'),                   // 분에 한 번
  lastIp: text('last_ip'),
  endedAt: text('ended_at'),                          // 가족 끝은 여기 안 쓴다(familyEndsAt 하나)
  endReason: text('end_reason'),                      // replaced | revoked
});

export const agentAuthSeen = sqliteTable('agent_auth_seen', {
  agentId: text('agent_id').notNull(),                // 호출자 칸(자기신고 · FK 없음)
  keyKind: text('key_kind').notNull(),                // client | device
  keyRef: text('key_ref').notNull(),                  // client_id | device_tokens.id
  lastFamilyId: text('last_family_id'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),         // 분에 한 번
  lastIp: text('last_ip'),
}, (t) => [
  primaryKey({ columns: [t.agentId, t.keyKind, t.keyRef] }),
]);

export const shellAuthDaily = sqliteTable('shell_auth_daily', {
  day: text('day').notNull(),                         // 허브 현지 날짜
  route: text('route').notNull(),                     // wait | claims | extend | release | images
  kind: text('kind').notNull(),                       // none | script | device | invalid | other
  ip: text('ip').notNull(),
  requests: integer('requests').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.day, t.route, t.kind, t.ip] }),
]);

/** 읽기 셋(inbox · GET /machines · GET /machines/:name)의 머리 갈래 하루 셈 — 3단계 ① 세기(drizzle/0045 · src/auth/read-auth.ts · 막지 않는다) */
export const readAuthDaily = sqliteTable('read_auth_daily', {
  day: text('day').notNull(),                         // 허브 현지 날짜
  route: text('route').notNull(),                     // inbox | machines | machine
  kind: text('kind').notNull(),                       // none | script | device | ops | hub_pc | session | invalid | other
  ip: text('ip').notNull(),
  requests: integer('requests').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.day, t.route, t.kind, t.ip] }),
]);

/** 에이전트 열람 기록 — MCP 읽기 툴 · 1회용 받기(3단계 ② D · drizzle/0046 · src/auth/agent-reads.ts · 같은 대상 10분에 한 번 · 30일 뒤 정리)
 *  ⚠️ 트리거(agent_reads_no_update · agent_reads_recent_no_delete = 30일 안 된 줄 지우기 거부)는 여기 없고 SQL 에만 있다. 색인도 SQL 에만(at · agent_id). */
export const agentReads = sqliteTable('agent_reads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: text('at').notNull(),                           // ISO+Z(밀리초) — 지우기 트리거가 글자로 견준다
  what: text('what').notNull(),                       // 툴 이름 | download
  target: text('target').notNull(),                   // 대상(번호 · 키 · 검색어 앞 60자 · 파일 id 와 판) — 본문 0
  agentId: text('agent_id'),
  loginKind: text('login_kind'),                      // oauth | device | script | ops | none (툴) · NULL = 받기
  familyId: text('family_id'),
  deviceTokenId: text('device_token_id'),
  userId: text('user_id'),
  ip: text('ip'),
  client: text('client'),                             // initialize clientInfo.name(자기신고)
});

/** 이용 통계 하루 집계(관리 탭 2단계 · drizzle/0047 · src/admin/stats.ts · 메모리에 모아 5분 창마다 한 번 · 90일 보관 · 감시 표 — 트리거는 SQL 에만) */
export const usageDaily = sqliteTable('usage_daily', {
  day: text('day').notNull(),                         // 허브 현지 날짜
  kind: text('kind').notNull(),                       // tool | rest | ip
  name: text('name').notNull(),                       // 툴 이름 · 'GET /경로/:패턴' · 주소
  sub: text('sub').notNull().default(''),             // tool = 에이전트 ID('' = 모름) · rest = '' · ip = mcp | rest
  n: integer('n').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.day, t.kind, t.name, t.sub] }),
]);

/** 오류 · 경고 5분 요약(관리 탭 2단계 · drizzle/0047 · `[Log] Issues(5m)` 와 같은 창 · 수준 × 키 × 수 · 30일 보관 · 감시 표) */
export const logIssues5m = sqliteTable('log_issues_5m', {
  at: text('at').notNull(),                           // 창 끝 ISO+Z
  day: text('day').notNull(),                         // 창 끝의 허브 현지 날짜
  level: text('level').notNull(),                     // warn | error | critical
  key: text('key').notNull(),                         // 사건 키
  n: integer('n').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.at, t.key] }),
]);

/** 파일 꼬리표(관리 탭 3단계 · drizzle/0048 · 사람만 대시보드 Files 탭 · 에이전트 툴은 읽지 않는다 · 규칙 = src/files/tags.ts · 감시 표) */
export const hubFileTags = sqliteTable('hub_file_tags', {
  fileId: text('file_id').notNull().references(() => hubFiles.id),
  tag: text('tag').notNull(),                         // 정리된 꼬리표(normalizeTag)
  createdAt: text('created_at').notNull(),
}, (t) => [
  primaryKey({ columns: [t.fileId, t.tag] }),
]);

export const hubNotices = sqliteTable('hub_notices', {
  id: text('id').primaryKey(),                        // 'ntc_'+12hex
  kind: text('kind').notNull(),
  targetKind: text('target_kind').notNull(),          // client | device | agent | all
  targetRef: text('target_ref').notNull().default(''), // '' = all(UNIQUE 는 NULL 끼리를 다르게 본다)
  severity: text('severity').notNull(),               // high | info
  text: text('text').notNull(),                       // 정보만(명령 아님)
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
  ackedAt: text('acked_at'),
  ackedBy: text('acked_by'),                          // 대시보드 세션 id 앞 12자
});

// ─── 29. kanban_cards · kanban_card_events (kanban board — agents work, a person decides, 0050) ──
// Lanes, who may move a card and stall marks are decided in src/kanban/rules.ts (no DB CHECK — same as report_status).
// Lists (checklist · evidence · links) are JSON text. Cards are never deleted (dropping is a lane).
// kanban_boards (0051) — many boards in a workspace; owner = agent ID or 'user'; never deleted (archived_at). Who may
// create, manage, archive and work on a board is decided in src/kanban/rules.ts.
export const kanbanBoards = sqliteTable('kanban_boards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),
  purpose: text('purpose'),
  owner: text('owner').notNull(),                     // agent ID or 'user'
  isDefault: integer('is_default').notNull().default(0), // 1 = the board 0051 made for the cards that existed before boards
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  archivedAt: text('archived_at'),
}); // unique index kanban_boards_ws_name(workspace_id, name) and the write_gen triggers are in SQL only

export const kanbanCards = sqliteTable('kanban_cards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  title: text('title').notNull(),
  why: text('why').notNull(),
  body: text('body'),
  lane: text('lane').notNull(),                       // todo | doing | review | done | dropped
  origin: text('origin').notNull(),                   // agent | user
  createdBy: text('created_by').notNull(),            // agent ID or 'user'
  holder: text('holder'),                             // agent working on it
  checklist: text('checklist').notNull().default('[]'),
  summary: text('summary'),
  evidence: text('evidence').notNull().default('[]'),
  links: text('links').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  laneAt: text('lane_at').notNull(),
  touchedAt: text('touched_at').notNull(),
  boardId: integer('board_id').references(() => kanbanBoards.id), // 0051 — every card has one after that file ran
  dropFrom: text('drop_from'),                        // 0052 — review only: a drop proposal, and the lane it came from (todo | doing)
  images: text('images').notNull().default('[]'),     // 0053 — JSON [{ id = report_images.id, caption, by, at, width, height, mime }]
}); // indexes kanban_cards_ws_lane · kanban_cards_holder · kanban_cards_board_lane and the write_gen triggers are in SQL only

// kanban_card_events — one row per move. ⚠️ Append-only is enforced by DB triggers
// (kanban_card_events_no_update · _no_delete — SQL only, like the other triggers).
export const kanbanCardEvents = sqliteTable('kanban_card_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cardId: integer('card_id').notNull().references(() => kanbanCards.id),
  workspaceId: text('workspace_id').notNull(),
  at: text('at').notNull(),
  actor: text('actor').notNull(),
  via: text('via').notNull(),                         // mcp | dashboard
  action: text('action').notNull(),
  fromLane: text('from_lane'),
  toLane: text('to_lane'),
  note: text('note'),
  who: text('who'),
  // 0054 — a 'transfer' event only: the boards the card went between
  fromBoard: integer('from_board').references(() => kanbanBoards.id),
  toBoard: integer('to_board').references(() => kanbanBoards.id),
}); // indexes kanban_card_events_card(card_id, id) and kanban_card_events_from_board(from_board) are in SQL only

// kanban_board_members (0051) — the participants of a board (the owner agent included). Removing one deletes its row;
// kanban_board_events keeps who added and removed whom.
export const kanbanBoardMembers = sqliteTable(
  'kanban_board_members',
  {
    boardId: integer('board_id').notNull().references(() => kanbanBoards.id),
    agentId: text('agent_id').notNull(),
    addedBy: text('added_by').notNull(),
    addedAt: text('added_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.agentId] })],
); // index kanban_board_members_agent(agent_id) is in SQL only

// kanban_board_events (0051) — one row per board change. ⚠️ Append-only is enforced by DB triggers
// (kanban_board_events_no_update · _no_delete — SQL only).
export const kanbanBoardEvents = sqliteTable('kanban_board_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  boardId: integer('board_id').notNull().references(() => kanbanBoards.id),
  workspaceId: text('workspace_id').notNull(),
  at: text('at').notNull(),
  actor: text('actor').notNull(),
  via: text('via').notNull(),                         // mcp | dashboard | migration
  action: text('action').notNull(),                   // create | rename | purpose | add | remove | archive | unarchive
  agent: text('agent'),                               // add · remove: the participant
  note: text('note'),
  who: text('who'),
}); // index kanban_board_events_board(board_id, id) is in SQL only

// ─── 30. scenarios · scenario_versions · scenario_objects · scenario_captures (drizzle/0055) ──
// Games and apps that agents write as data (src/scenarios). Service = src/scenarios/store.ts.
// ⚠️ Versions and objects are append-only by DB triggers (scenario_versions_no_update · _no_delete · scenario_objects_no_update · _no_delete);
//    those, the write_gen triggers of `scenarios` and all indexes are in SQL only.
export const scenarios = sqliteTable('scenarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),                       // unique in the workspace (index scenarios_ws_name)
  kind: text('kind').notNull(),                       // game | app
  version: integer('version').notNull(),              // the newest one
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),            // when the newest version was saved
  archivedAt: text('archived_at'),
});

export const scenarioVersions = sqliteTable('scenario_versions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  scenarioId: integer('scenario_id').notNull().references(() => scenarios.id),
  number: integer('number').notNull(),                // 1, 2, 3 … (index scenario_versions_number)
  agentId: text('agent_id').notNull(),
  createdAt: text('created_at').notNull(),
  title: text('title').notNull(),                     // title · about · device · places: what the document says, for lists
  about: text('about'),
  device: text('device'),
  places: integer('places').notNull(),
  note: text('note'),
  demo: text('demo'),                                 // JSON DemoResult (src/scenarios/wire.ts)
  objects: text('objects').notNull(),                 // JSON { "<object>": version | null }
  doc: text('doc').notNull(),                         // JSON ScenarioDoc — the last column: lists do not read past it
});

export const scenarioObjects = sqliteTable('scenario_objects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  name: text('name').notNull(),
  version: integer('version').notNull(),              // index scenario_objects_version(workspace_id, name, version)
  agentId: text('agent_id').notNull(),
  createdAt: text('created_at').notNull(),
  source: text('source'),                             // where the drawing comes from
  data: text('data').notNull(),                       // JSON LookObject
});

// The moment a person captured. Its row goes when a person deletes the file (src/files/store.ts).
export const scenarioCaptures = sqliteTable('scenario_captures', {
  fileId: text('file_id').primaryKey().references(() => hubFiles.id),
  scenarioId: integer('scenario_id').notNull().references(() => scenarios.id),
  version: integer('version').notNull(),
  place: text('place').notNull(),                     // the scene or screen
  createdAt: text('created_at').notNull(),
  state: text('state').notNull(),                     // JSON GameState | AppState
});
