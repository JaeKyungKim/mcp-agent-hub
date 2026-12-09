// 파일 보관소 — REST (LAN 시제품 · 2026-10-01). 제어(주소 발급)는 MCP 툴(src/tools/files.ts).
// 근거·소유자 결정·보안 불변식은 src/files/store.ts 머리. 두 갈래다:
//
//  ① `fileRoutes` — 바이트 운반(PUT 업로드 · GET 다운로드). 1회용 토큰이 곧 권한이다.
//     ⛔ **캡슐화된 플러그인으로만 등록한다**(`app.register(fileRoutes)`) — 이 안에서만 본문 파서를 "읽지 않고
//     스트림으로 넘김"으로 바꾼다. 전역 `application/octet-stream` 파서는 이미지용으로 **8MB 를 메모리에
//     버퍼**하므로, 그걸 그대로 쓰면 500MB 업로드가 메모리에 통째로 올라간다(또는 413).
//     ⛔ 토큰은 URL 경로에 실린다 — 로그에 원시 URL 을 찍지 마라(요청 집계는 경로 **패턴**만 센다).
//
//  ② `registerFileAdminRoutes` — 대시보드(사용자)용 목록·판 이력·**삭제·소유자 변경**. JSON 본문을 쓰므로
//     ①의 플러그인 밖(일반 파서)에 둔다.
//     ⚠️ 소유자 결정(2026-10-01): 삭제·소유자 변경은 사용자만 — 문 = 사람 세션(지우기는 + TOTP 다시 · src/auth/access.ts 의
//     /files 줄 · 관문이 꺼진 허브(루프백 · 계정 0)에선 열림). 그래서 바꾸는 동작은 전부 **ip·ua 와 함께
//     한 줄씩 남긴다** — 브라우저가 아닌 ua(curl 등)가 지웠다면 사용자가 아니다.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import fs from 'node:fs';
// 사설망 검사·로그의 주소 — 소켓 주소가 기본(설정 없으면 옛 동작 그대로). 앞단을 두면 HUB_TRUSTED_PROXIES 로
// 그 앞단이 본 상대를 쓴다 — 안 그러면 모든 요청이 앞단 주소(127.0.0.1)로 보여 이 검사가 모두 통과한다(client-ip.ts 머리).
import { clientIpOf } from '../../util/client-ip';
import { notModified } from '../change-token';
import {
  filesConfig,
  consumeToken,
  consumeDownload,
  parseRange,
  receiveUpload,
  markReady,
  markFailed,
  discardBytes,
  isPrivateAddress,
  versionBytesPath,
  contentDisposition,
  workspaceExists,
  listFiles,
  storageOf,
  getFileById,
  latestVersion,
  listVersions,
  versionView,
  pendingUploads,
  adminDeleteVersion,
  adminDeleteFile,
  adminSetOwner,
  type FileSummary,
} from '../../files/store';
import { log, errorMessage } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';
import { noteDownloadRead } from '../../auth/agent-reads';
import { changeFileTags, fileIdsWithTag, normalizeTag, tagChangeOf, tagsOf, workspaceTags } from '../../files/tags';

const LAN_ONLY = {
  error: 'lan_only',
  message: '파일 전송·관리는 사설망(LAN) 주소에서만 받습니다(시제품 · 인증 도입 전).',
};

export async function fileRoutes(app: FastifyInstance) {
  app.removeAllContentTypeParsers();
  // 본문을 읽지 않고 스트림 그대로 핸들러에 넘긴다(Content-Type 이 없어도 이 파서로 온다 — Fastify 5).
  app.addContentTypeParser('*', (_req, payload, done) => done(null, payload));

  // ─── PUT /files/upload/:token — 원시 바이트(스트리밍) → 디스크 → ready(판 번호는 이 순간에) ──
  app.put<{ Params: { token: string } }>('/files/upload/:token', async (req, reply) => {
    // 소켓 주소를 본다 — X-Forwarded-For 는 누구나 넣을 수 있어서 HUB_TRUSTED_PROXIES 의 앞단이 넣은 것만 믿는다.
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const cfg = filesConfig();
    const t = consumeToken(req.params.token, 'upload');
    if (!t.ok) {
      // 까닭이 있는 거절만 줄로(2a-2 ④ login_ended — 응답은 만료와 같고 까닭은 여기에만)
      if (t.why) log(EV.files.uploadRefused, { id: t.fileId ?? t.versionId ?? '-', error: `${t.error} · ${t.why}` });
      reply.status(t.status);
      return { error: t.error, message: t.message, ...t.extra };
    }
    const body = req.body as NodeJS.ReadableStream | undefined;
    const stream = body && typeof body.pipe === 'function' ? body : req.raw;
    const r = await receiveUpload(t.file, t.version, stream, cfg);
    if (!r.ok) {
      markFailed(t.version.id);
      log(EV.files.uploadRefused, { id: t.file.id, error: r.error });
      // 본문을 다 읽기 전에 거부했다 — 남은 본문(최대 수백 MB)을 받아 버리지 않고 응답 뒤 끊는다.
      if (r.closeConnection) reply.header('Connection', 'close');
      reply.status(r.status);
      return { error: r.error, message: r.message, ...r.extra };
    }
    // 바이트는 이미 최종 자리에 있다 — 판을 적다 던지면(디스크 · 잠금 오류) 그 바이트를 남기지 않고 판을 failed 로(리포트 #2211 파일-2 ·
    // 그 전엔 Fastify 기본 500 + 원문 오류 · 바이트는 고아로 · 판은 6시간 뒤 스위퍼가 failed 로 바꿀 때까지 pending).
    let ready: ReturnType<typeof markReady>;
    try {
      ready = markReady(t.version.id, r.size, r.sha256, cfg);
    } catch (e) {
      discardBytes(cfg, t.version.id);
      try {
        markFailed(t.version.id);
      } catch {
        /* DB 가 지금 못 받으면 스위퍼가 6시간 뒤 failed 로(남은 바이트도 그때 지운다) */
      }
      log(EV.files.readyFailed, { id: t.file.id, versionId: t.version.id, message: errorMessage(e) }, { err: e });
      reply.status(500);
      return {
        error: 'upload_not_saved',
        message: tr`받은 바이트를 판으로 적지 못했습니다(허브 쪽 문제) — 바이트는 버렸습니다. 잠시 뒤 툴을 다시 불러 새 주소로 올리세요.`,
      };
    }
    if (!ready.ok) {
      discardBytes(cfg, t.version.id); // 판이 되지 못한 바이트는 남기지 않는다
      markFailed(t.version.id);
      if (ready.reason === 'full') {
        // 판을 적는 순간 다시 잰 용량이 모자란다(동시에 받은 다른 업로드가 먼저 적혔다 · 파일-1) — 받는 도중 넘은 것과 같은 507
        log(EV.files.uploadRefused, { id: t.file.id, error: ready.refusal.error });
        reply.status(ready.refusal.status);
        return { error: ready.refusal.error, message: ready.refusal.message, ...ready.refusal.extra };
      }
      if (ready.reason === 'base_deleted') {
        // 바탕 판을 사용자가 지웠다(대시보드) — "다른 판이 먼저 올라왔다"는 거짓이다(파일-6 · 응답 칸은 version_conflict 와 같다)
        const latest = ready.latest;
        log(EV.files.baseDeleted, { id: t.file.id, base: t.version.baseVersion, latest: latest?.version ?? '-', by: t.version.uploadedBy });
        reply.status(409);
        return {
          error: 'base_version_deleted',
          message:
            tr`바탕으로 삼은 판 v${t.version.baseVersion} 을 사용자가 지웠습니다(대시보드 · 지금 최신 v${latest?.version ?? '-'}). ` +
            tr`최신 판을 받아 고친 뒤 request_file_update 를 다시 부르세요.`,
          latest_version: latest?.version ?? null,
          latest_uploaded_by: latest?.uploadedBy ?? null,
        };
      }
      if (ready.reason === 'conflict') {
        const latest = ready.latest;
        log(EV.files.updateConflict, { id: t.file.id, base: t.version.baseVersion, latest: latest?.version ?? '-', by: t.version.uploadedBy });
        reply.status(409);
        return {
          error: 'version_conflict',
          message:
            tr`받는 사이에 다른 판이 먼저 올라왔습니다(바탕 v${t.version.baseVersion} · 지금 최신 v${latest?.version ?? '-'}). ` +
            tr`최신 판을 다시 받아 고친 뒤 request_file_update 를 다시 부르세요.`,
          latest_version: latest?.version ?? null,
          latest_uploaded_by: latest?.uploadedBy ?? null,
        };
      }
      reply.status(410);
      return { error: 'file_unavailable', message: tr`업로드 중에 파일이 삭제됐습니다.` };
    }
    log(EV.files.ready, { id: t.file.id, version: ready.version, name: t.file.name, size: r.size, scope: t.file.scope, ws: t.file.workspaceId, by: t.version.uploadedBy });
    return {
      file_id: t.file.id,
      version: ready.version,
      name: t.file.name,
      size: r.size,
      sha256: r.sha256,
    };
  });

  // ─── GET /files/download/:token — 디스크 → 스트리밍(항상 attachment · nosniff · no-store) ──
  // 이어받기(10-28 · 소유자 "사무실엔 회색 지대"): Range 하나(206 · 범위 밖 416) · 쓴 주소는 끊긴 받기를 이어받을 때만
  // (consumeDownload — 같은 주소 · 시작 > 0 · 30분) · 로그 = 시작 · 이어받기 · 끝(바이트 · ms · MB/s) · 끊김(보낸/보낼) · 거절(까닭).
  app.get<{ Params: { token: string } }>('/files/download/:token', async (req, reply) => {
    const ip = clientIpOf(req);
    if (!isPrivateAddress(ip)) {
      reply.status(403);
      return LAN_ONLY;
    }
    const cfg = filesConfig();
    const t = consumeDownload(req.params.token, ip, req.headers.range, Date.now(), cfg.resumeMs);
    if (!t.ok) {
      if (t.why) log(EV.files.downloadRefused, { versionId: t.versionId ?? '-', error: t.error, why: t.why, ip });
      reply.status(t.status);
      return { error: t.error, message: t.message, ...t.extra };
    }
    const p = versionBytesPath(cfg, t.version.id);
    if (!p) {
      reply.status(410);
      return { error: 'file_missing', message: tr`보관소에 바이트가 없습니다.` };
    }
    const size = t.version.size ?? fs.statSync(p).size;
    const range = parseRange(req.headers.range, size);
    const who = `${t.file.id} v${t.version.version}`;
    const tail = `try ${t.attempt}, ip=${ip}`;
    reply
      .header('Content-Type', 'application/octet-stream')
      .header('Accept-Ranges', 'bytes')
      .header('ETag', `"${t.version.sha256 ?? ''}"`)
      .header('Content-Disposition', contentDisposition(t.file.name))
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Security-Policy', "default-src 'none'; sandbox")
      .header('Cache-Control', 'no-store')
      .header('X-File-Version', String(t.version.version ?? ''))
      .header('X-File-Sha256', t.version.sha256 ?? '');
    if (range === 'unsatisfiable') {
      // curl -C - 로 이미 다 받은 조각을 다시 부르면 여기 — curl 은 이것을 "이미 다 받음"으로 끝낸다
      log(EV.files.downloadCompleteAlready, { who, size, range: String(req.headers.range), tail });
      // 위에서 octet-stream 을 걸었으니 JSON 으로 되돌린다(아니면 Fastify 가 객체 본문을 거부한다 — 시험이 잡았다)
      reply.status(416).type('application/json').header('Content-Range', `bytes */${size}`);
      return { error: 'range_not_satisfiable', size };
    }
    const start = range ? range.start : 0;
    const end = range ? range.end : size - 1;
    const want = end - start + 1;
    if (t.attempt > 1) log(EV.files.downloadResumed, { who, start, want, size, tail });
    else log(EV.files.downloadStart, { who, size, ws: t.file.workspaceId, range: range ? `, range=${start}-${end}` : '', tail });
    // 에이전트 열람 기록(3단계 ② D) — 첫 시도만(이어받기는 같은 받기) · 누구 = 주소를 받은 에이전트 · 로그인 · 받는 주소 · 실패는 로그 한 줄
    if (t.issued) noteDownloadRead({ fileId: t.file.id, version: t.version.version ?? null, ...t.issued, ip });
    if (range) reply.status(206).header('Content-Range', `bytes ${start}-${end}/${size}`);
    reply.header('Content-Length', String(want));
    const stream = fs.createReadStream(p, range ? { start, end } : undefined);
    // 끝 · 끊김 — 응답이 다 나갔으면 finish, 그 전에 연결이 닫히면 close 만(보낸 = 파일에서 읽어 내보낸 바이트 · OS 버퍼 몫은 모른다)
    const t0 = Date.now();
    let sent = 0;
    let finished = false;
    stream.on('data', (c) => (sent += c.length));
    reply.raw.once('finish', () => {
      finished = true;
      const ms = Date.now() - t0;
      log(EV.files.downloadDone, { who, want, ms, rate: (want / 1048576 / Math.max(ms / 1000, 0.001)).toFixed(1), tail });
    });
    reply.raw.once('close', () => {
      if (!finished) log(EV.files.downloadAborted, { who, sent, want, ms: Date.now() - t0, tail });
    });
    return reply.send(stream);
  });
}

// ─── 대시보드(사용자) 라우트 ─────────────────────────────

/** 로그용 — 제어문자를 지우고 줄인다(로그 줄 위조 방지). call-peek.ts 의 safe() 와 같은 결. */
function logSafe(v: unknown, max = 80): string {
  if (typeof v !== 'string' || !v) return '?';
  let out = '';
  for (const ch of v) {
    const cp = ch.codePointAt(0) ?? 0;
    out += cp < 0x20 || cp === 0x7f ? ' ' : ch;
    if (out.length >= max) break;
  }
  return out.trim() || '?';
}
/** 바꾸는 동작 로그의 주소 · ua(관리 탭 백업 정리도 같은 꼴 — src/api/routes/admin.ts) */
export const whoOf = (req: FastifyRequest) =>
  `ip=${clientIpOf(req)}, ua=${logSafe(req.headers['user-agent'])}`;

const fileJson = (s: FileSummary, fileTags: string[]) => ({
  fileId: s.file.id,
  name: s.file.name,
  scope: s.file.scope,
  owner: s.file.ownerAgentId,
  createdBy: s.file.createdBy,
  createdAt: s.file.createdAt,
  latestVersion: s.latest?.version ?? null,
  size: s.latest?.size ?? null,
  sha256: s.latest?.sha256 ?? null,
  uploadedBy: s.latest?.uploadedBy ?? null,
  updatedAt: s.latest?.completedAt ?? null,
  note: s.latest?.note ?? null,
  versions: s.versions,
  pendingUploads: s.pending,
  /** 꼬리표(사람만 · 대시보드 · drizzle/0048 — 에이전트 list_files 응답엔 없다) */
  tags: fileTags,
});

export function registerFileAdminRoutes(app: FastifyInstance) {
  // GET /files?workspace=&tag= — 목록. 사용자는 **자신만 파일까지 전부** 본다(에이전트 목록과 다른 점).
  // tag = 그 꼬리표가 달린 파일만(관리 탭 3단계 D4 · limit 을 자르기 전에 거른다) · 응답 tags = 워크스페이스의 꼬리표(거르개 단추 · 거른 뒤에도 전부)
  app.get<{ Querystring: { workspace?: string; limit?: string; tag?: string } }>('/files', async (req, reply) => {
    // 읽기도 쓰기와 같은 사설망 검사 — "자신만" 파일의 메타(이름·소유자·sha256)까지 보이는 사용자 화면이다
    // (소유자 결정 2026-10-10 ⓒ). 셸이 있는 LAN 에이전트의 curl 은 이 검사가 아니라 세션 관문이 막는다(관문이 꺼진 허브에선 열림).
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const ws = req.query.workspace;
    if (!ws) {
      reply.status(400);
      return { error: 'workspace_required', message: tr`workspace 쿼리가 필요합니다.` };
    }
    if (!workspaceExists(ws)) {
      reply.status(404);
      return { error: 'workspace_not_found', message: tr`워크스페이스 ${ws}가 없습니다.` };
    }
    const n = Number(req.query.limit);
    const limit = n > 0 ? Math.min(500, n) : 200;
    let tag: string | null = null;
    if (req.query.tag !== undefined && req.query.tag !== '') {
      const c = normalizeTag(req.query.tag);
      if (!c.ok) {
        reply.status(400);
        return { error: c.error, message: c.message };
      }
      tag = c.tag;
    }
    const cfg = filesConfig();
    const tagKey = tag === null ? '' : `tag=${tag}`;
    // 싼 변경 토큰(2026-10-23) — 403 · 400 · 404 판정 뒤, 목록 조회 앞. 사용량은 디스크가 아니라 hub_file_versions 의
    // SUM 이라 DB 안이다. DB 밖 입력은 env 의 상한 셋뿐이고 프로세스가 사는 동안 바뀌지 않는다(바꾸려면 재기동 → 토큰의
    // build 가 갈린다) — 그래도 **적용된 값**을 identity 에 넣어 토큰이 응답의 입력 전부를 덮게 한다.
    if (
      notModified(
        req,
        reply,
        `files:${ws}:${limit}:${cfg.workspaceBytes}:${cfg.totalBytes}:${cfg.maxBytes}:${tagKey}`,
        ['hub_files', 'hub_file_versions', 'hub_file_tags'],
      )
    )
      return '';
    const rows = listFiles(ws, { limit, includePending: true, onlyIds: tag === null ? undefined : fileIdsWithTag(ws, tag) });
    const tagMap = tagsOf(rows.map((r) => r.file.id));
    const st = storageOf(ws, cfg);
    return {
      workspace: ws,
      count: rows.length,
      tag,
      tags: workspaceTags(ws),
      files: rows.map((r) => fileJson(r, tagMap.get(r.file.id) ?? [])),
      storage: {
        workspaceUsedBytes: st.workspaceUsed,
        workspaceLimitBytes: st.workspaceLimit,
        hubUsedBytes: st.hubUsed,
        hubLimitBytes: st.hubLimit,
        maxFileBytes: st.maxFile,
      },
    };
  });

  // GET /files/:id/versions — 판 이력(지운 판도 기록으로).
  app.get<{ Params: { id: string } }>('/files/:id/versions', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const file = getFileById(req.params.id);
    if (!file) {
      reply.status(404);
      return { error: 'file_not_found', message: tr`${req.params.id} 가 없습니다.` };
    }
    return {
      fileId: file.id,
      workspace: file.workspaceId,
      name: file.name,
      scope: file.scope,
      owner: file.ownerAgentId,
      createdBy: file.createdBy,
      status: file.status,
      latestVersion: latestVersion(file.id)?.version ?? null,
      versions: listVersions(file.id).map(versionView),
      pendingUploads: pendingUploads(file.id),
    };
  });

  // DELETE /files/:id/versions/:version — 판 하나 삭제(마지막 판이면 파일도).
  app.delete<{ Params: { id: string; version: string } }>(
    '/files/:id/versions/:version',
    async (req, reply) => {
      if (!isPrivateAddress(clientIpOf(req))) {
        reply.status(403);
        return LAN_ONLY;
      }
      const file = getFileById(req.params.id);
      const version = Number(req.params.version);
      if (!file || !Number.isInteger(version) || version < 1) {
        reply.status(404);
        return { error: 'version_not_found', message: tr`파일 또는 판이 없습니다.` };
      }
      const r = adminDeleteVersion(file, version, filesConfig());
      if (!r.ok) {
        reply.status(r.status);
        return { error: r.error, message: r.message };
      }
      log(EV.files.adminDeleteVersion, { id: file.id, version, last: r.fileDeleted, ws: file.workspaceId, who: whoOf(req) });
      return { ok: true, fileId: file.id, version, fileDeleted: r.fileDeleted };
    },
  );

  // DELETE /files/:id — 파일 통째로(모든 판).
  app.delete<{ Params: { id: string } }>('/files/:id', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const file = getFileById(req.params.id);
    if (!file) {
      reply.status(404);
      return { error: 'file_not_found', message: tr`${req.params.id} 가 없습니다.` };
    }
    const r = adminDeleteFile(file, filesConfig());
    if (!r.ok) {
      reply.status(r.status);
      return { error: r.error, message: r.message };
    }
    log(EV.files.adminDeleteFile, { id: file.id, versions: r.versions, ws: file.workspaceId, who: whoOf(req) });
    return { ok: true, fileId: file.id, versionsDeleted: r.versions };
  });

  // PATCH /files/:id/owner { ownerAgentId } — 소유자 변경(인계로 계보 밖 에이전트가 이어받을 때).
  app.patch<{ Params: { id: string }; Body: { ownerAgentId?: unknown } }>(
    '/files/:id/owner',
    async (req, reply) => {
      if (!isPrivateAddress(clientIpOf(req))) {
        reply.status(403);
        return LAN_ONLY;
      }
      const file = getFileById(req.params.id);
      if (!file) {
        reply.status(404);
        return { error: 'file_not_found', message: tr`${req.params.id} 가 없습니다.` };
      }
      const owner = req.body?.ownerAgentId;
      if (typeof owner !== 'string' || !owner.trim()) {
        reply.status(400);
        return { error: 'owner_required', message: tr`ownerAgentId 가 필요합니다.` };
      }
      const r = adminSetOwner(file, owner.trim());
      if (!r.ok) {
        reply.status(r.status);
        return { error: r.error, message: r.message };
      }
      log(EV.files.adminOwnerChange, { id: file.id, previous: r.previous, owner: owner.trim(), ws: file.workspaceId, who: whoOf(req) });
      return { ok: true, fileId: file.id, owner: owner.trim(), previous: r.previous };
    },
  );

  // PATCH /files/:id/tags { add?: string[], remove?: string[] } — 꼬리표 달기 · 떼기(관리 탭 3단계 D4 · 사람만 대시보드 · 에이전트 툴엔 없다).
  // 규칙 = src/files/tags.ts 한 곳 · 한 immediate 트랜잭션 · 바뀐 것이 있으면 admin 로그 한 줄(ip · ua — 다른 바꾸는 동작과 같은 결).
  app.patch<{ Params: { id: string }; Body: { add?: unknown; remove?: unknown } }>('/files/:id/tags', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const file = getFileById(req.params.id);
    if (!file) {
      reply.status(404);
      return { error: 'file_not_found', message: tr`${req.params.id} 가 없습니다.` };
    }
    const body = tagChangeOf(req.body);
    if ('ok' in body) {
      reply.status(body.status);
      return { error: body.error, message: body.message };
    }
    const r = changeFileTags(file, body.add, body.remove);
    if (!r.ok) {
      reply.status(r.status);
      return { error: r.error, message: r.message };
    }
    if (r.added.length || r.removed.length)
      log(EV.files.adminTags, { id: file.id, added: r.added.length, removed: r.removed.length, ws: file.workspaceId, who: whoOf(req) });
    return { ok: true, fileId: file.id, tags: r.tags, added: r.added, removed: r.removed };
  });
}
