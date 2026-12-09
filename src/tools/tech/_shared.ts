// Tech Registry — 조직 전역 기술 레지스트리 MCP 툴 (context/entries/feature_guides에 이은 4번째 지식 타입).
//
// "조직이 무엇을 왜 쓰나(+누가 쓰나)". 노드는 **워크스페이스에 묶이지 않음**(조직 전역 읽기);
// workspace 결합은 tech_usage 자기스코프 쓰기에만. currency = 상태 링(Adopt/Trial/Assess/Hold)
// + 검토일 + supersedes 계보(git freshness 아님). 페이오프 = link_tech_guide로 앱의 feature_guide
// (라이브 git freshness)에 연결: 조직 '무엇/왜' → 앱 '어디/유효한가'.
//
// 거버넌스: 큐레이터 쓰기(set_tech/set_tech_status/link_tech_guide)는 이 허브의 로그인 세션만
// (src/auth/principal.ts curatorLoginOk · 사람 로그인 3단계 ② B — 옛 HUB_TOKEN 키 문 걷음). usage 쓰기(set/remove_tech_usage)는 개방·자기스코프
// (from_agent_id에서 ws/project 유도 — 남의 스코프에 못 씀). 값 계산은 src/tech/nodes.ts 커널.
//
// ── 이 디렉토리의 구성 (툴 14종을 **거버넌스**로 나눔) ────────────────────────
// 파일 경계 = 누가 쓸 수 있는가. 이건 이 기능의 가장 중요한 축이고 문서가 이미 그렇게 설명한다.
//   _shared.ts    이 파일 — wire 직렬화(camelCase→snake_case) + authorOf + 큐레이터 게이트 문구
//   curate.ts     set_tech · delete_tech · rename_tech · set_tech_status ·
//                 link_tech_guide · link_tech        ← **전부 큐레이터 문(로그인 세션)**
//   usage.ts      set_tech_usage · remove_tech_usage ← **개방·자기스코프**(남의 스코프 못 씀)
//   read.ts       get_tech · list_tech · search_tech ← 게이트 없음
//   categories.ts set/rename/delete_tech_category    ← 큐레이터 게이트(택소노미 CRUD)
//
// ⚠️ 게이트가 있어야 할 툴을 usage.ts/read.ts 에 두지 말 것 — 파일 위치가 곧 권한 설명이라,
//    어긋나면 읽는 사람이 게이트 여부를 파일로 판단했다가 틀린다. 새 툴은 registry.ts 와
//    test/tool-set.test.ts 의 고정 목록에도 넣어야 한다.
import { db } from '../../db';
import { agents } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { assembleTechDetail, assembleTechSummaries, loadGuideLinks } from '../../tech/nodes';
import { tr } from '../../i18n';

// ─── snake_case wire serializers (커널의 camelCase 값 → MCP 표기) ──
export type TechDetail = ReturnType<typeof assembleTechDetail>;
export type TechSummary = ReturnType<typeof assembleTechSummaries>[number];
export type GuideLink = ReturnType<typeof loadGuideLinks>[number];

export function guideLinkWire(g: GuideLink) {
  return { id: g.id, workspace: g.workspace, path: g.path, title: g.title, exists: g.exists };
}

export function techDetailWire(v: TechDetail) {
  return {
    tech_key: v.techKey,
    id: v.id,
    title: v.title,
    summary: v.summary,
    rationale: v.rationale,
    tradeoffs: v.tradeoffs,
    refs: v.refs,
    status: v.status,
    review_date: v.reviewDate,
    review_overdue: v.reviewOverdue,
    supersedes_id: v.supersedesId,
    supersedes: v.supersedes
      ? { tech_key: v.supersedes.techKey, title: v.supersedes.title, status: v.supersedes.status }
      : null,
    related: v.related.map((r) => ({ tech_key: r.techKey, title: r.title, status: r.status })),
    author: v.author,
    categories: v.categories,
    usage: v.usage.map((u) => ({ workspace: u.workspace, project: u.project, note: u.note, created_at: u.createdAt })),
    guide_links: v.guideLinks.map(guideLinkWire),
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  };
}

export function techSummaryWire(s: TechSummary) {
  return {
    tech_key: s.techKey,
    id: s.id,
    title: s.title,
    summary: s.summary,
    status: s.status,
    review_date: s.reviewDate,
    review_overdue: s.reviewOverdue,
    categories: s.categories,
    usage: s.usage.map((u) => ({ workspace: u.workspace, project: u.project })),
    usage_count: s.usageCount,
    updated_at: s.updatedAt,
  };
}

// 작성자 provenance — 실재하는(미삭제) 에이전트만 author로 인정(유령 id 배제).
export function authorOf(fromAgentId?: string): string | null {
  if (!fromAgentId) return null;
  const a = db.select().from(agents).where(eq(agents.id, fromAgentId)).get();
  return a && a.status !== 'deleted' ? fromAgentId : null;
}

export const curatorGateMsg = (): string =>
  tr`이 큐레이터 쓰기는 이 허브에 로그인한 세션만 할 수 있습니다.`;

