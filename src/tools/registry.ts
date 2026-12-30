// Single source of truth for the MCP tool set.
//
// Both the live server (src/index.ts createServer → registerAllTools) and the manifest builder
// (manifest.ts) iterate this list, and /health derives its tool-name list from
// the manifest. Add a tool in exactly one place: here.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withResponseBudget } from './response-budget';
import { withHubNotices } from './notice-layer';
import { withAgentReads } from './read-log-layer';
import { withStrictArgs } from './unknown-args';
import { toolAnnotations } from './tool-effects';
import { hubLang, type HubLang } from '../i18n/lang';
import { withToolLang } from '../i18n/tools';
import { inKo } from '../i18n';

import { registerRegisterAgent } from './register-agent';
import { registerSendMessage } from './send-message';
import { registerListAgents } from './list-agents';
import { registerReadMessages } from './read-messages';
import { registerReplyMessage } from './reply-message';
import { registerGetMessage } from './get-message';
import { registerSetContext } from './set-context';
import { registerSetContextSummary } from './set-context-summary';
import { registerGetContext } from './get-context';
import { registerListContext } from './list-context';
import { registerDeleteContext } from './delete-context';
import { registerPatchContext } from './patch-context';
import { registerListContextSnapshots, registerGetContextSnapshot } from './context-snapshots';
import { registerSearchHub } from './search-hub';
import { registerGetFlowGraph } from './get-flow-graph';
import { registerGetSessionSummary } from './get-session-summary';
import { registerDisconnectAgent } from './disconnect-agent';
import { registerDeleteAgent } from './delete-agent';
import { registerUpdateAgent } from './update-agent';
import { registerSendDirectMessage } from './send-direct-message';
import {
  registerCreateEntry,
  registerGetLatest,
  registerGetEntry,
  registerListEntries,
  registerAckEntry,
} from './entries';
import { registerRegisterProject, registerDeleteProject } from './hub-projects';
import {
  registerRegisterReport,
  registerListReportTemplates,
  registerListReports,
  registerGetReport,
  registerListReportVersions,
  registerSetReportStatus,
} from './report';
import { registerUpdateReportBlocks } from './report-update';
// feature-guide 툴 8종은 **하는 일로** 파일이 나뉜다(src/tools/feature-guide/_shared.ts 상단 참고):
// write=콘텐츠 전체 대체 / patch=한 축만 / read=조회 / structure=노드 위치·존재.
import { registerSetFeatureGuide } from './feature-guide/write';
import {
  registerSetFeatureGuideAnchor,
  registerVerifyFeatureGuide,
  registerLinkFeatureGuide,
} from './feature-guide/patch';
import { registerGetFeatureGuide, registerListFeatureGuides } from './feature-guide/read';
import { registerMoveFeatureGuide, registerDeleteFeatureGuide } from './feature-guide/structure';
import { registerRegisterFeatureGuideRepo, registerSyncFeatureGuideRepo, registerSetFeatureGuideRepoBranch } from './feature-guide-repos';
// tech 툴 14종은 **거버넌스로** 파일이 나뉜다(src/tools/tech/_shared.ts 상단 참고):
// curate/categories=큐레이터 문(로그인 세션 · principal.ts curatorLoginOk) · usage=개방·자기스코프 · read=게이트 없음.
import {
  registerSetTech,
  registerDeleteTech,
  registerRenameTech,
  registerSetTechStatus,
  registerLinkTechGuide,
  registerLinkTech,
} from './tech/curate';
import { registerSetTechUsage, registerRemoveTechUsage } from './tech/usage';
import { registerGetTech, registerListTech, registerSearchTech } from './tech/read';
import {
  registerSetTechCategory,
  registerRenameTechCategory,
  registerDeleteTechCategory,
} from './tech/categories';
// 파일 보관소(LAN 시제품) — 제어만. 바이트는 REST(src/api/routes/files.ts)가 옮긴다.
// ⛔ 삭제 툴은 없다 — 삭제는 사용자만, 대시보드에서(소유자 결정 2026-10-01).
import {
  registerRequestFileUpload,
  registerRequestFileUpdate,
  registerRequestFileDownload,
  registerListFiles,
  registerListFileVersions,
} from './files';
import {
  registerJoinMachine,
  registerLeaveMachine,
  registerGetMachines,
  registerSetMachineModes,
  registerClaimMachine,
  registerExtendClaim,
  registerReleaseMachine,
} from './machines';
import {
  registerListKanbanCards,
  registerGetKanbanCard,
  registerCreateKanbanCard,
  registerClaimKanbanCard,
  registerUpdateKanbanCard,
  registerReleaseKanbanCard,
  registerSubmitKanbanCard,
  registerMoveKanbanCards,
  registerListKanbanBoards,
  registerCreateKanbanBoard,
  registerUpdateKanbanBoard,
  registerArchiveKanbanBoard,
} from './kanban';
import {
  registerGetScenarioGuide,
  registerListScenarios,
  registerGetScenario,
  registerCreateScenario,
  registerUpdateScenario,
  registerPutScenarioObjects,
  registerListScenarioObjects,
} from './scenarios';
import { registerIssueScriptToken } from './script-token';

export type ToolRegistrar = (server: McpServer) => void;

// Order here = registration order = manifest order = /health tools order.
export const TOOL_REGISTRARS: ToolRegistrar[] = [
  // 코어
  registerRegisterAgent,
  registerSendMessage,
  registerListAgents,
  // 고급 메시징 + 컨텍스트
  registerReadMessages,
  registerReplyMessage,
  registerGetMessage,
  registerSetContext,
  registerSetContextSummary,
  registerGetContext,
  registerListContext,
  registerDeleteContext,
  registerPatchContext,
  registerListContextSnapshots,
  registerGetContextSnapshot,
  // 허브 문서 검색 (context · reports · 메시지 · 엔트리 전문 색인)
  registerSearchHub,
  registerGetFlowGraph,
  // 세션 관리
  registerGetSessionSummary,
  registerDisconnectAgent,
  registerDeleteAgent,
  registerUpdateAgent,
  registerSendDirectMessage,
  // 구조화 인계/보고
  registerCreateEntry,
  registerGetLatest,
  registerGetEntry,
  registerListEntries,
  registerAckEntry,
  // 쇼케이스 프로젝트 등록
  registerRegisterProject,
  registerDeleteProject,
  // 블록 기반 HTML 리포트
  registerRegisterReport,
  registerListReportTemplates,
  registerListReports,
  registerGetReport,
  registerListReportVersions,
  registerSetReportStatus,
  registerUpdateReportBlocks,
  // 기능별 코드맵/온보딩 기록 (위키모델: 안정 ID 노드 + freshness 3-state)
  registerSetFeatureGuide,
  registerSetFeatureGuideAnchor,
  registerVerifyFeatureGuide,
  registerGetFeatureGuide,
  registerListFeatureGuides,
  registerMoveFeatureGuide,
  registerDeleteFeatureGuide,
  registerLinkFeatureGuide,
  // cross-machine freshness: 워크스페이스 repo 레지스트리 + 동기화 + freshness 브랜치 override
  registerRegisterFeatureGuideRepo,
  registerSyncFeatureGuideRepo,
  registerSetFeatureGuideRepoBranch,
  // 기술 레지스트리 (조직 전역 4번째 지식 타입 — 큐레이터 쓰기 = 로그인 세션)
  registerSetTech,
  registerDeleteTech,
  registerRenameTech,
  registerSetTechStatus,
  registerLinkTechGuide,
  registerLinkTech,
  registerSetTechUsage,
  registerRemoveTechUsage,
  registerGetTech,
  registerListTech,
  registerSearchTech,
  // 카테고리 택소노미 CRUD (하드코딩 6루트 제거 — tech_categories 노드 큐레이터 관리)
  registerSetTechCategory,
  registerRenameTechCategory,
  registerDeleteTechCategory,
  // 파일 보관소 (LAN 시제품 — 1회용 주소 발급 · 바이트는 셸이 HTTP 로 · 판 이력 · 삭제는 대시보드에서 사용자만)
  registerRequestFileUpload,
  registerRequestFileUpdate,
  registerRequestFileDownload,
  registerListFiles,
  registerListFileVersions,
  // 머신 잠금 (공용 머신의 사용 순서 — 허브 전역 · 엄격 선착순 · 강제 해제는 대시보드에서 사용자만)
  registerJoinMachine,
  registerLeaveMachine,
  registerGetMachines,
  registerSetMachineModes,
  registerClaimMachine,
  registerExtendClaim,
  registerReleaseMachine,
  // Kanban (agents raise · claim · work · submit cards — approve · reject · drop are dashboard-only, for a person)
  registerListKanbanCards,
  registerGetKanbanCard,
  registerCreateKanbanCard,
  registerClaimKanbanCard,
  registerUpdateKanbanCard,
  registerReleaseKanbanCard,
  registerSubmitKanbanCard,
  registerMoveKanbanCards,
  // Kanban boards (plan v4 — any agent creates and owns a board; its participants work on it)
  registerListKanbanBoards,
  registerCreateKanbanBoard,
  registerUpdateKanbanBoard,
  registerArchiveKanbanBoard,
  // Scenarios (agents write games and apps as data — a person runs, captures and archives them on the dashboard)
  registerGetScenarioGuide,
  registerListScenarios,
  registerGetScenario,
  registerCreateScenario,
  registerUpdateScenario,
  registerPutScenarioObjects,
  registerListScenarioObjects,
  // 스크립트 토큰 (2a-2 ② — 로그인한 세션에서만 1회용 받는 표 · 토큰 원문은 응답에 없다 · docs/DESIGN-auth-2a-2.md 5 절)
  registerIssueScriptToken,
];

/**
 * 라이브 서버가 툴을 거는 **유일한** 길 — 모든 툴에 응답 예산 가드를 씌운다(src/tools/response-budget.ts).
 * ⛔ src/index.ts 에서 TOOL_REGISTRARS 를 직접 돌리지 마라 — 가드가 빠진다(test/response-budget.test.ts 가 소스로 막는다).
 * 툴 정의(이름 · 설정 · 감싼 핸들러)는 **처음 한 번 만들어 모든 세션이 나눠 쓴다** — 아래 buildToolDefs.
 */
export function registerAllTools(server: McpServer): void {
  const lang = hubLang();
  const defs = (sharedDefs[lang] ??= buildToolDefs(lang));
  for (const [name, config, handler] of defs)
    server.registerTool(name, config as never, handler as never);
}

/**
 * 툴 정의를 세션끼리 나눈다(2026-10-26 · docs/PREVIEW-memory-reduction.md · test/shared-tool-defs.test.ts).
 * **왜**: 세션마다 TOOL_REGISTRARS 를 돌리면 툴마다 zod 스키마를 새로 만든다 — zod v4 는 인스턴스마다 메서드를 자기 칸으로
 * 붙여 세션 하나가 heap 약 10MB 를 쥐었고, 툴을 안 부르고 사라지는 세션이 1시간 수거까지 남아 heap 이 세션 수를 따라 올랐다
 * (라이브 heap ≈ 절편 + 세션 수 × 11MB · r=0.99). 나누면 세션당 약 0.1MB.
 * **나눠도 되는 조건**: 등록 함수 · 핸들러는 server 를 registerTool 말고 쓰지 않고(세션별 값은 SDK 가 호출마다 주는 extra 로),
 * 설정은 기동 때 고정이다(설명의 수는 env) — 시험 ③ 이 소스로 막는다. SDK 는 이미 zod 스키마면 그대로 쓰고(getZodSchemaObject)
 * 설정 객체를 고치지 않는다. 감싸는 순서 · 등록 순서 · 응답(tools/list 포함)은 세션마다 만들던 때와 바이트까지 같다.
 * 언어(HUB_LANG · src/i18n/lang.ts)마다 한 벌 — 허브는 기동 때 고정한 언어 하나만 만든다(시험이 언어를 바꿔 끼우면 그 언어 것을 따로).
 */
type ToolDef = readonly [name: string, config: unknown, handler: unknown];
const sharedDefs: Partial<Record<HubLang, readonly ToolDef[]>> = {};
function buildToolDefs(lang: HubLang): readonly ToolDef[] {
  const defs: ToolDef[] = [];
  const capture = {
    registerTool: (name: string, config: unknown, handler: unknown) =>
      void defs.push([name, config, handler]),
  } as unknown as McpServer;
  // 네 겹 — 응답 예산 가드(response-budget.ts) 안쪽에서 모르는 인자 거절(unknown-args.ts · 핸들러 전에 거절) ·
  // 그 안 = 허브 알림 싣기(notice-layer.ts · 2a-2 ⑤) — 가드가 다 본 응답에만 붙는다 ·
  // 맨 안쪽(capture 바로 위) = 에이전트 열람 기록(read-log-layer.ts · 3단계 ② D) — 실행 순서로 가장 바깥이라 다 지난 응답으로 성공을 가른다
  const guarded = withResponseBudget(withStrictArgs(withHubNotices(withAgentReads(capture))));
  // 그 바깥 = MCP 어노테이션(설정만 · 핸들러는 그대로 · 2026-11-07) — 표(tool-effects.ts)에서 한 곳으로
  const annotated = withToolAnnotations(guarded);
  // 맨 바깥 = 툴 글의 언어(설정만 · src/i18n/tools · 11-14) — ko 면 겹이 없다(같은 서버) · en 이면 제목 · 설명 · 인자 설명을 바꿔 넘긴다
  // (어노테이션 title 도 그 제목으로)
  const localized = withToolLang(annotated, lang);
  // 설정(제목 · 설명 · 인자 설명)은 늘 한국어 원문으로 만든다(설명을 만드는 함수가 tr 을 써도) — 영어는 그 위에 덧씌우기 표가
  inKo(() => {
    for (const register of TOOL_REGISTRARS) register(localized);
  });
  return defs;
}

/**
 * 툴 설정에 MCP 어노테이션을 붙인다(2026-11-07 · 리포트 hub-directory-readiness 04 절 · test/tool-annotations.test.ts) —
 * readOnlyHint · destructiveHint · idempotentHint · openWorldHint · title 을 **표(`tool-effects.ts`)에서만** 만든다.
 * ⛔ 툴 파일은 annotations 를 쓰지 않는다(시험이 막는다) · 표에 없는 툴은 힌트 없이(클라이언트 기본값 = 가장 조심스러운 쪽).
 * 설정만 바꾸므로 핸들러 · 응답은 그대로다 — 등록 함수가 준 설정 객체도 고치지 않는다(새 객체).
 */
export function withToolAnnotations(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: { title?: string }, handler: unknown) => {
          const annotations = toolAnnotations(name, config?.title);
          return (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            annotations ? { ...config, annotations } : config,
            handler,
          );
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
