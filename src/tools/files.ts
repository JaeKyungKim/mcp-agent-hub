// 파일 보관소 MCP 툴 5종 (LAN 시제품 · 2026-10-01) — **제어만 한다. 바이트는 이 툴을 지나지 않는다.**
// 근거·소유자 결정·보안 불변식은 src/files/store.ts 머리. 바이트 운반은 REST(src/api/routes/files.ts)가 한다.
//
// ⛔ **삭제 툴은 없다** — 소유자 결정(2026-10-01): 삭제는 사용자만, 대시보드에서. 인계로 에이전트가 바뀌는 일이
//    잦고(실측 20%) 관리자는 사용자뿐이라, "누가 지워도 되나"를 에이전트 쪽에서 판정할 근거가 없다.
//    test/files.test.ts 의 게이트가 이 파일에 삭제 툴이 생기지 않았음을 고정한다.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { resolvePrincipal } from '../auth/principal';
import { loginRefOf, type LoginRef } from '../mcp/session-auth';
import { ok, err } from './_response';
import { callerRefusal } from './caller-check';
import { snakeKeys } from '../util/snake-keys';
import { RESPONSE_SAFE_CHARS, ROW_TEXT_HEAD, headText, shapeRows } from './response-budget';
import {
  SCOPES,
  filesConfig,
  restBase,
  sanitizeFileName,
  isSha256Hex,
  storageOf,
  getFile,
  canSee,
  latestVersion,
  getVersion,
  listVersions,
  versionView,
  pendingUploads,
  listFiles,
  countVisibleFiles,
  createFileUpload,
  createVersionUpload,
  createDownloadToken,
  versionBytesPath,
  uploadCommands,
  downloadCommands,
  VERIFY_COMMANDS,
  type FileRow,
  type FilesConfig,
  type Storage,
  type VersionRow,
} from '../files/store';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { inKo, tr } from '../i18n';

/** 도구 핸들러의 두 번째 인자 — SDK 가 HTTP 요청 정보와 세션 id 를 싣는다(테스트 하네스는 안 줄 수 있다). */
type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;
type ToolResult = ReturnType<typeof ok>;

const LAN_NOTE =
  '⚠️ from_agent_id 는 자기신고입니다(그 워크스페이스에 등록된 에이전트 · 같은 MCP 세션의 첫 신원과 맞아야 함) — 새 세션을 처음부터 남의 ID 로 여는 ' +
  '의도적 위장은 `agent` 범위도 못 막습니다(허브 로그인은 연결만 묶습니다). 비밀을 올리지 마세요.';
const deleteNote = (): string => tr`삭제는 사용자가 대시보드에서 합니다(에이전트 툴에는 삭제가 없습니다).`;
/** 한국어로 굳힌 같은 글 — 툴 설명(기동 때 한 번 · 영어는 덧씌우기 표 src/i18n/tools) */
const DELETE_NOTE = inKo(deleteNote);
const FROM_AGENT =
  '**자기** 에이전트 ID(이 워크스페이스에 등록된 것). 다른 에이전트의 ID 를 적으면 거부되고 기록됩니다';

/**
 * 신원 확인 — 워크스페이스가 있고 · 호출자가 그 워크스페이스에 등록된 에이전트이고 · 이 MCP 세션이 처음 밝힌
 * 신원과 같다(또는 그 파생 역할 = 세션 신원의 자손). 통과하면 null. 판정 · 문구 = 파일 · 머신 · 리포트 툴이 같이 쓰는
 * 감싸기 하나(src/tools/caller-check.ts) — 세션 신원 대조는 신원 해석기(src/auth/principal.ts).
 */
export function checkCaller(ws: string, agentId: string | undefined, extra: Extra, tool: string): ToolResult | null {
  return callerRefusal('files', { tool, agentId, extra, ws });
}

/**
 * 1회용 주소를 묶을 로그인(2a-2 ④ · docs/DESIGN-auth-2a-2.md 7 절) — 이 세션의 로그인을 신원 해석기로 읽는다(src/mcp/session-auth.ts 는
 * 해석기만 읽는다 · 정적 게이트). 인증 없음 · 운영 · 세션 없는 부름 = 묶지 않는다(지금과 같다).
 */
export function issuedLogin(extra: Extra): LoginRef {
  return loginRefOf(resolvePrincipal({ sessionId: extra?.sessionId }).login);
}

/** 볼 수 있는 파일 — 자신만 파일은 계보 밖에서 **있다는 것조차** 안 보인다(목록과 같은 판정). */
export function visibleFile(ws: string, fileId: string, agentId: string): FileRow | ToolResult {
  const file = getFile(ws, fileId);
  if (!file || file.status === 'abandoned' || !canSee(file, agentId))
    return err('file_not_found', tr`${ws} 에 ${fileId} 가 없거나 볼 수 없습니다.`);
  if (file.status === 'deleted')
    return err('file_deleted', tr`${fileId} 는 사용자가 지운 파일입니다.`);
  return file;
}
export const isFile = (v: FileRow | ToolResult): v is FileRow => 'workspaceId' in v;

/**
 * 내줄 수 있는 판(기본 최신 · version 으로 옛 판) — 바이트가 디스크에 있는 ready 판이어야 한다.
 * request_file_download 가 쓰는 판정.
 */
export function readyVersion(
  file: FileRow,
  version: number | undefined,
  cfg: FilesConfig,
): { v: VersionRow; latest: VersionRow | undefined; path: string } | ToolResult {
  const latest = latestVersion(file.id);
  const v = version !== undefined ? getVersion(file.id, version) : latest;
  if (!v) {
    return version !== undefined
      ? err('version_not_found', tr`${file.id} 에 판 ${version} 이 없습니다.`, {
          latest_version: latest?.version ?? null,
        })
      : err('no_ready_version', tr`아직 올라온 판이 없습니다 — 업로드가 끝난 뒤에 받으세요.`);
  }
  if (v.status === 'deleted')
    return err('version_deleted', tr`판 ${v.version} 은 사용자가 지웠습니다(이력만 남음).`, {
      latest_version: latest?.version ?? null,
    });
  const path = v.status === 'ready' ? versionBytesPath(cfg, v.id) : null;
  if (!path) {
    return err('version_unavailable', tr`판을 내줄 수 없습니다(상태 ${v.status}).`, {
      status: v.status,
    });
  }
  return { v, latest, path };
}
export const isReady = (x: ReturnType<typeof readyVersion>): x is { v: VersionRow; latest: VersionRow | undefined; path: string } => 'path' in x;

/** 밝힌 크기·sha256 이 받을 수 있는 값인가(주소를 주기 전에 거른다). */
function checkDeclared(
  size: number | undefined,
  sha256: string | undefined,
  cfg: FilesConfig,
  st: Storage,
): ToolResult | null {
  if (sha256 !== undefined && !isSha256Hex(sha256))
    return err('invalid_sha256', tr`sha256 은 16진 64자여야 합니다(예: sha256sum 출력의 앞부분).`);
  if (size !== undefined && size > cfg.maxBytes)
    return err('file_too_large', tr`파일당 상한(${cfg.maxBytes}B)을 넘습니다.`, {
      max_bytes: cfg.maxBytes,
    });
  if (size !== undefined && size > st.remaining) {
    return err('storage_full', tr`보관소 용량이 모자랍니다(남은 ${st.remaining}B). ${deleteNote()}`, {
      remaining_bytes: st.remaining,
      ...storageJson(st),
    });
  }
  return null;
}

function storageJson(st: Storage) {
  return {
    workspace_used_bytes: st.workspaceUsed,
    workspace_limit_bytes: st.workspaceLimit,
    hub_used_bytes: st.hubUsed,
    hub_limit_bytes: st.hubLimit,
    max_file_bytes: st.maxFile,
  };
}

/**
 * 용량 경고(백로그 #1670 §08 · 10-28) — 이 비율을 넘으면 올리기 · 새 판 응답에 `warnings`. 대시보드 Files 의 막대
 * (70% 노랑 · 90% 빨강)는 사용자만 보고, 올리는 에이전트는 꽉 차 `storage_full` 을 받을 때까지 몰랐다 — 자동 만료가
 * 없어 결국 찬다(store.ts 의 한도 주석). 막지 않고 알린다(정리는 사용자 몫이라 에이전트가 사용자에게 전한다).
 */
export const STORAGE_WARN_RATIO = 0.8;

/** 넘은 상한마다 하나(워크스페이스 · 허브) · 밝힌 크기는 올린 뒤로 센다 · 없으면 빈 배열(그때는 칸을 싣지 않는다). */
export function storageWarnings(st: Storage, size = 0) {
  const scopes = [
    ['workspace', tr`워크스페이스`, st.workspaceUsed, st.workspaceLimit],
    ['hub', tr`허브 전체`, st.hubUsed, st.hubLimit],
  ] as const;
  return scopes.flatMap(([scope, label, used, limit]) => {
    const after = used + size;
    if (limit <= 0 || after < limit * STORAGE_WARN_RATIO) return [];
    const percent = Math.floor((after / limit) * 100);
    return [
      {
        code: 'storage_high',
        scope,
        used_bytes: after,
        limit_bytes: limit,
        percent,
        message:
          tr`${label} 보관소가 ${percent}% 찼습니다(${after}B / ${limit}B${size ? tr` · 밝힌 크기 포함` : ''}). ` +
          tr`차면 올리기가 storage_full 로 거부됩니다 — 자동 만료가 없어 정리는 사용자가 대시보드 Files 탭에서 합니다` +
          tr`(판 삭제 · 옛 판 정리). 사용자에게 알려 주세요.`,
      },
    ];
  });
}
const warningsField = (st: Storage, size?: number) => {
  const w = storageWarnings(st, size);
  return w.length ? { warnings: w } : {};
};
// 툴 설명은 사실만(11-14 · 리포트 #2201 ② · 옛 판 "(사용자에게 전하세요)") — 응답 warnings 의 message 글은 응답 값이라 그대로.
const STORAGE_WARN_NOTE = `보관소가 ${STORAGE_WARN_RATIO * 100}% 넘게 차면 응답의 \`warnings\` 가 알립니다(정리는 사용자가 대시보드 Files 탭에서 합니다).`;

const uploadNote = (): string =>
  tr`\`<FILE>\` 을 올릴 파일의 로컬 경로로 바꿔 셸에서 실행하세요(파일 내용을 대화에 붙이지 마세요). ` +
  tr`성공하면 JSON 으로 file_id·version·size·sha256 이 옵니다. 주소는 한 번만 쓸 수 있습니다.`;

export function registerRequestFileUpload(server: McpServer) {
  server.registerTool(
    'request_file_upload',
    {
      title: 'Request File Upload (file store)',
      description:
        '**새 파일**을 허브 보관소에 올릴 1회용 주소를 발급합니다(이미 있는 파일을 고치려면 request_file_update). ' +
        '이 툴은 주소만 발급합니다 — 바이트는 모델을 거치지 않고 셸이 `upload_url` 에 PUT 합니다' +
        '(응답 commands 에 curl·PowerShell·python 명령 · `<FILE>` 자리에 로컬 경로). ' +
        '`scope`: `workspace`(공용 — 같은 워크스페이스 에이전트 누구나 보고 받고 새 판을 올림) / ' +
        '`agent`(자신만 — 나와 내 계보(parent_agent_id 로 이어진 부모·자식)만. 다른 에이전트에겐 목록에도 안 보임). ' +
        '수정되면 안 되는 파일은 `agent` 로 올리세요. `size`·`sha256` 을 밝히면 받은 바이트와 대조해 틀리면 ' +
        '거부합니다(권장). 주소는 한 번만 쓸 수 있고 곧 만료됩니다(`expires_at`) — 실패하면 이 툴을 다시 부르세요. ' +
        '업로드 응답 JSON 의 `version`·`sha256` 으로 끝을 확인합니다 · 다른 에이전트는 그 `file_id` 로 받습니다(request_file_download). ' +
        DELETE_NOTE +
        ' ' +
        STORAGE_WARN_NOTE +
        ' ' +
        LAN_NOTE,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID (파일이 속할 곳)'),
        name: z.string().describe('표시 이름(예: "report.pdf"). 경로를 넣어도 마지막 조각만 쓴다.'),
        scope: z
          .enum(SCOPES)
          .describe(
            'workspace = 공용(워크스페이스 누구나 보기·받기·새 판) / agent = 자신만(나와 내 계보만)',
          ),
        from_agent_id: z.string().describe(`${FROM_AGENT} — 이 파일의 소유자가 된다.`),
        size: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('파일 크기(바이트) — 밝히면 받은 크기와 대조'),
        sha256: z
          .string()
          .optional()
          .describe('파일의 sha256(16진 64자) — 밝히면 받은 바이트와 대조(권장)'),
        note: z.string().optional().describe('이 판의 설명(선택)'),
      },
    },
    async ({ workspace, name, scope, from_agent_id, size, sha256, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'request_file_upload');
      if (bad) return bad;
      touchAgent(from_agent_id);
      if (!SCOPES.includes(scope))
        return err('invalid_scope', tr`scope 는 workspace(공용) 또는 agent(자신만)입니다.`);
      const cfg = filesConfig();
      const st = storageOf(workspace, cfg);
      const declared = checkDeclared(size, sha256, cfg, st);
      if (declared) return declared;
      const safeName = sanitizeFileName(name);
      const { file, token, tokenExpiresAt } = createFileUpload(
        { workspace, name: safeName, scope, by: from_agent_id, note, size, sha256, login: issuedLogin(extra) },
        cfg,
      );
      const url = `${restBase(cfg, extra?.requestInfo?.url)}/files/upload/${token}`;
      log(EV.files.uploadRequested, { id: file.id, name: safeName, scope, ws: workspace, by: from_agent_id });
      return ok({
        file_id: file.id,
        name: safeName,
        scope,
        owner: from_agent_id,
        upload_url: url,
        expires_at: tokenExpiresAt,
        max_bytes: Math.min(cfg.maxBytes, st.remaining),
        commands: uploadCommands(url),
        verify_local_sha256: VERIFY_COMMANDS,
        note: uploadNote(),
        ...warningsField(st, size),
      });
    },
  );
}

export function registerRequestFileUpdate(server: McpServer) {
  server.registerTool(
    'request_file_update',
    {
      title: 'Request File Update — new version (file store)',
      description:
        '이미 있는 파일에 **새 판**을 올릴 1회용 주소를 발급합니다 — 옛 판은 그대로 남고(이력) 받는 쪽은 기본으로 ' +
        '최신 판을 받습니다. 이 툴은 주소만 발급합니다 — 셸이 `upload_url` 에 PUT 합니다' +
        '(명령은 응답에 — `<FILE>` 자리에 로컬 경로). `base_version` = **바탕으로 삼은 판 번호**' +
        '(내려받을 때 받은 `version`) — 그 사이 다른 에이전트가 먼저 새 판을 올렸으면 ' +
        '`version_conflict` 로 거부되고 지금 최신 판을 알려 줍니다(합칠 수 없는 파일이 조용히 덮이는 것을 막습니다). ' +
        'PUT 이 끝나는 순간에도 최신 판을 다시 봅니다 — 같은 판을 바탕으로 한 다른 업로드가 먼저 끝났으면 PUT 응답이 409 version_conflict, ' +
        '바탕 판을 사용자가 지웠으면 409 base_version_deleted 입니다(그 업로드는 판이 되지 않습니다). 공용 파일은 워크스페이스 누구나, 자신만 파일은 ' +
        '소유자와 그 계보만 올릴 수 있습니다. ' +
        STORAGE_WARN_NOTE +
        ' ' +
        LAN_NOTE,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        file_id: z.string().describe('고칠 파일 ID (f_ 로 시작)'),
        base_version: z
          .number()
          .int()
          .positive()
          .describe('바탕으로 삼은 판 번호 — request_file_download 가 준 `version`'),
        from_agent_id: z.string().describe(FROM_AGENT),
        size: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('새 판의 크기(바이트) — 밝히면 받은 크기와 대조'),
        sha256: z
          .string()
          .optional()
          .describe('새 판의 sha256(16진 64자) — 밝히면 받은 바이트와 대조(권장)'),
        note: z.string().optional().describe('이 판에서 무엇을 바꿨나(권장)'),
      },
    },
    async (
      { workspace, file_id, base_version, from_agent_id, size, sha256, note },
      extra: Extra,
    ) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'request_file_update');
      if (bad) return bad;
      touchAgent(from_agent_id);
      const file = visibleFile(workspace, file_id, from_agent_id);
      if (!isFile(file)) return file;
      const latest = latestVersion(file.id);
      if (!latest) {
        return err(
          'no_ready_version',
          tr`아직 첫 판이 올라오지 않았습니다 — 첫 업로드가 끝난 뒤에 고치세요.`,
        );
      }
      if (latest.version !== base_version) {
        return err(
          'version_conflict',
          tr`바탕으로 삼은 판(${base_version})이 최신이 아닙니다 — 지금 최신은 ${latest.version}(올린 이 ${latest.uploadedBy}). ` +
            tr`그 판을 다시 받아 고친 뒤 base_version=${latest.version} 으로 부르세요.`,
          { latest_version: latest.version, latest_uploaded_by: latest.uploadedBy },
        );
      }
      const cfg = filesConfig();
      const st = storageOf(workspace, cfg);
      const declared = checkDeclared(size, sha256, cfg, st);
      if (declared) return declared;
      const { token, tokenExpiresAt } = createVersionUpload(
        { file, by: from_agent_id, baseVersion: base_version, note, size, sha256, login: issuedLogin(extra) },
        cfg,
      );
      const url = `${restBase(cfg, extra?.requestInfo?.url)}/files/upload/${token}`;
      log(EV.files.updateRequested, { id: file.id, base: base_version, scope: file.scope, ws: workspace, by: from_agent_id });
      return ok({
        file_id: file.id,
        name: file.name,
        base_version,
        upload_url: url,
        expires_at: tokenExpiresAt,
        max_bytes: Math.min(cfg.maxBytes, st.remaining),
        commands: uploadCommands(url),
        verify_local_sha256: VERIFY_COMMANDS,
        note: uploadNote(),
        ...warningsField(st, size),
      });
    },
  );
}

export function registerRequestFileDownload(server: McpServer) {
  server.registerTool(
    'request_file_download',
    {
      title: 'Request File Download (file store)',
      description:
        '보관소의 파일을 내려받을 **1회용 주소**를 발급합니다. 이 툴은 파일 내용을 돌려주지 않습니다 — 셸이 ' +
        '`download_url` 에서 받아 저장합니다(응답에 curl·PowerShell·python 명령이 있습니다 — `<FILE>` 을 저장할 로컬 ' +
        '경로로 바꿔 실행). 받은 뒤 `sha256` 을 대조하세요(확인 명령 포함). 기본은 최신 판이고 `version` 으로 옛 판을 ' +
        '고를 수 있습니다(판 목록은 list_file_versions). 주소는 한 번만 쓸 수 있고 곧 만료됩니다(curl 명령은 끊기면 이어받습니다). 이 파일을 고쳐 ' +
        '올리려면 응답의 `version` 을 request_file_update 의 `base_version` 으로 쓰세요. `file_id` 는 list_files 로 ' +
        '찾거나 올린 쪽에게 받습니다. ' +
        LAN_NOTE,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        file_id: z.string().describe('파일 ID (f_ 로 시작)'),
        from_agent_id: z.string().describe(FROM_AGENT),
        version: z.number().int().positive().optional().describe('받을 판 번호(생략하면 최신 판)'),
      },
    },
    async ({ workspace, file_id, from_agent_id, version }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'request_file_download');
      if (bad) return bad;
      touchAgent(from_agent_id);
      const file = visibleFile(workspace, file_id, from_agent_id);
      if (!isFile(file)) return file;
      const cfg = filesConfig();
      const ready = readyVersion(file, version, cfg);
      if (!isReady(ready)) return ready;
      const { v, latest } = ready;
      const { token, expiresAt } = createDownloadToken(v, from_agent_id, cfg, Date.now(), issuedLogin(extra));
      const url = `${restBase(cfg, extra?.requestInfo?.url)}/files/download/${token}`;
      log(EV.files.downloadRequested, { id: file.id, version: v.version, ws: workspace, by: from_agent_id });
      return ok({
        file_id: file.id,
        name: file.name,
        version: v.version,
        latest_version: latest?.version ?? null,
        size: v.size,
        sha256: v.sha256,
        uploaded_by: v.uploadedBy,
        download_url: url,
        expires_at: expiresAt,
        commands: downloadCommands(url, v.sha256),
        verify_sha256: VERIFY_COMMANDS,
        note:
          tr`\`<FILE>\` 을 저장할 로컬 경로로 바꿔 셸에서 실행하세요. 받은 파일의 sha256 이 위 \`sha256\` 과 같아야 합니다. ` +
          tr`curl 명령은 끊기거나 30초 넘게 멈추면 스스로 다시 시도하며 이어받습니다(최대 6번 · \`<FILE>.<sha 앞 8>.part\` 에 받다가 끝까지 받으면 \`<FILE>\` 로 이름을 바꿈 · 끝내 실패하면 종료 코드가 0 이 아님). ` +
          tr`그래도 실패하면 이 툴을 다시 불러 **같은 명령**을 실행하세요 — 이미 받은 만큼은 건너뜁니다. ` +
          tr`주소는 한 번만 쓸 수 있고(같은 기계가 30분 안에 끊긴 받기를 이어받는 것만 예외) 곧 만료됩니다.`,
      });
    },
  );
}

export function registerListFiles(server: McpServer) {
  server.registerTool(
    'list_files',
    {
      title: 'List Files (file store)',
      description:
        '워크스페이스 보관소에서 **내가 볼 수 있는** 파일 목록 — 공용 파일 전부 + 내 계보의 자신만 파일. ' +
        '**메타데이터만**(이름·범위·소유자·최신 판·크기·sha256·그 판을 올린 이). `owner`·`uploaded_by` 는 에이전트가 ' +
        '밝힌 신원(from_agent_id)이지 인증된 값이 아닙니다. 내용은 request_file_download 로, 판 이력은 ' +
        'list_file_versions 로 봅니다. 보관소 사용량(이 워크스페이스·허브 전체)과 한도도 함께 돌려줍니다 — 차면 ' +
        '업로드가 거부되고, 정리는 사용자가 대시보드에서 합니다. ' +
        '목록이 응답 한도를 넘으면 설명(note)을 앞 160자로 줄이고 들어가는 만큼만 실은 뒤 이어 받는 법(offset · next_offset)을 줍니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        from_agent_id: z.string().describe(FROM_AGENT),
        limit: z.number().int().min(1).max(200).optional().describe('최대 건수(1~200 · 기본 50)'),
        offset: z.number().int().min(0).optional().describe('앞에서 건너뛸 수(최근 갱신 순 · 이어 받기는 응답의 next_offset)'),
        include_pending: z
          .boolean()
          .optional()
          .describe('첫 업로드가 아직 안 끝난 파일도 포함(기본 false)'),
      },
    },
    async ({ workspace, from_agent_id, limit, offset, include_pending }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'list_files');
      if (bad) return bad;
      touchAgent(from_agent_id);
      const cfg = filesConfig();
      const from = offset ?? 0;
      const rows = listFiles(workspace, {
        viewer: from_agent_id,
        limit: limit ?? 50,
        includePending: include_pending ?? false,
        offset: from,
      });
      const files = rows.map((s) => ({
          file_id: s.file.id,
          name: s.file.name,
          scope: s.file.scope,
          owner: s.file.ownerAgentId,
          created_by: s.file.createdBy,
          latest_version: s.latest?.version ?? null,
          size: s.latest?.size ?? null,
          sha256: s.latest?.sha256 ?? null,
          uploaded_by: s.latest?.uploadedBy ?? null,
          updated_at: s.latest?.completedAt ?? null,
          versions: s.versions,
          pending_uploads: s.pending,
          note: s.latest?.note ?? null,
        }));
      const storage = storageJson(storageOf(workspace, cfg));
      // ⭐ 응답 예산(src/tools/response-budget.ts · 10-19 ros2_ubuntu 가 58,557자로 세 번 거절됨 — 파일 95개 · 설명 중간값 184자) —
      //    한도 안이면 예전과 바이트까지 같고, 넘으면 설명을 앞 160자로 줄이고 앞에서 들어가는 만큼 + 이어 받기(offset).
      const shaped = shapeRows({
        legacy: { workspace, viewer: from_agent_id, count: files.length, files, storage },
        n: files.length,
        build: (k, fullSize) => {
          const total = countVisibleFiles(workspace, { viewer: from_agent_id, includePending: include_pending ?? false });
          const next = from + k < total ? from + k : null;
          return {
            workspace,
            viewer: from_agent_id,
            count: k,
            total,
            mode: 'rows' as const,
            too_large: true as const,
            rendered_size: fullSize,
            limit: RESPONSE_SAFE_CHARS,
            truncated: k < files.length,
            next_offset: next,
            note:
              tr`통째로 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
              tr`설명(note)은 앞 ${ROW_TEXT_HEAD}자만 실었습니다(전체는 list_file_versions). ` +
              (next !== null ? tr`이어 받기: 같은 조건 + offset=${next}(최근 갱신 순이라 그 사이 새 판이 올라오면 한두 개 밀릴 수 있습니다). ` : '') +
              tr`limit 을 줄이면 설명 전체를 받습니다.`,
            files: files.slice(0, k).map((f) => ({ ...f, note: headText(f.note) })),
            storage,
          };
        },
      });
      return ok(shaped.payload);
    },
  );
}

export function registerListFileVersions(server: McpServer) {
  server.registerTool(
    'list_file_versions',
    {
      title: 'List File Versions (file store)',
      description:
        '파일 하나의 **판 이력** — 판 번호·상태·크기·sha256·올린 이·바탕 판·설명·시각(최신부터). 사용자가 지운 판도 ' +
        '기록으로 남습니다(`status: deleted` — 내려받을 수는 없음). 옛 판을 받으려면 request_file_download 에 ' +
        '`version` 을 넣으세요.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        file_id: z.string().describe('파일 ID (f_ 로 시작)'),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ workspace, file_id, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'list_file_versions');
      if (bad) return bad;
      touchAgent(from_agent_id);
      const file = visibleFile(workspace, file_id, from_agent_id);
      if (!isFile(file)) return file;
      return ok({
        file_id: file.id,
        name: file.name,
        scope: file.scope,
        owner: file.ownerAgentId,
        created_by: file.createdBy,
        latest_version: latestVersion(file.id)?.version ?? null,
        // 칸 목록 = REST 와 같은 값 하나(src/files/store.ts versionView) · 표기만 snake_case
        versions: listVersions(file.id).map((v) => snakeKeys(versionView(v))),
        pending_uploads: pendingUploads(file.id),
      });
    },
  );
}
