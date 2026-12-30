import type { FastifyInstance, FastifyReply } from 'fastify';
import { createHash } from 'node:crypto';
import type sharp from 'sharp';
import { db } from '../../db';
import { reportImages, workspaces, agents } from '../../db/schema';
import { eq, sql } from 'drizzle-orm';
import { gateShellWrite } from '../../auth/shell-auth';
import type { LoginMode } from '../../auth/mode';
import { reportImagesConfig, storageFullMessage } from '../../reports/image-stats';
import { log, errorMessage } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

// ─── report image store (래스터 전용, 전역 content-addressed) ──────────────
// 리포트 `image` 블록의 바이트 채널. 에이전트는 원시 이미지 바이트를 POST /images로
// 올려 image_id를 받고, 그 id만 블록 ref에 넣는다(블록 JSON엔 바이트 없음).
//
// 보안 불변식:
//  • SVG 절대 금지 — magic-byte 스니프로 PNG/JPEG/WebP만 통과(확장자·Content-Type 불신).
//    libvips는 svgload를 포함하므로 sharp에 SVG를 절대 넘기지 않는다(스니프가 1차 게이트).
//  • 모든 업로드를 sharp로 재인코딩 → EXIF/ICC/XMP 제거 + 폴리글랏/꼬리 페이로드 무력화
//    (디코드된 픽셀만 생존) + 실포맷 강제. 원본 바이트는 저장하지 않는다.
//  • 외부 URL 없음(바이트만) → SSRF/추적/오프라인 깨짐 차단.
//  • 크기/픽셀 상한으로 메모리 DoS·디컴프레션 폭탄 차단.
//  • 총량 상한(REPORT_IMAGES_MAX_TOTAL_BYTES · 기본 256MB · 2026-10-23) — 새 그림이 넘기면 507 storage_full.
//    그림은 hub.db 안의 BLOB 이라 DB · 배포 백업이 같이 부푼다. 지우는 길은 없다(소유자) — src/reports/image-stats.ts.
//  • 서빙은 nosniff + 신뢰 mime(DB) + CSP로 HTML 스니핑/실행 차단.

// 상한(튜너블). raw는 라우트 bodyLimit가 디코드 전 413으로 막고, 픽셀은 폭탄 가드,
// 출력은 클램프+재인코딩, 저장 바이트도 상한.
export const MAX_RAW_BYTES = 8 * 1024 * 1024; // 8MB 원본 업로드 (라우트 bodyLimit)
const MAX_INPUT_PIXELS = 24_000_000; // 24MP 디코드 상한 (디컴프레션 폭탄 가드)
const MAX_DIM = 4096; // 클램프 후 최장변(px)
const MAX_STORED_BYTES = 3 * 1024 * 1024; // 3MB 재인코딩 결과 상한

type Fmt = 'png' | 'jpeg' | 'webp';
const MIME: Record<Fmt, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

// Magic-byte 스니프 — 바이트만 신뢰(확장자/Content-Type 불신). SVG(텍스트)·HTML·스크립트·
// prefix 폴리글랏을 sharp가 보기 전에 거른다.
function sniff(buf: Buffer): Fmt | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 12 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export interface ProcessedImage {
  id: string;
  sha256: string;
  mime: string;
  width: number;
  height: number;
  byteSize: number;
  bytes: Buffer;
}

export type ProcessResult =
  | { ok: true; img: ProcessedImage }
  // status = the HTTP code the route should return: 400 empty body, 413 too large
  // (raw or re-encoded), 415 unsupported/undecodable image, 500 sharp failed to load (C4a — lazy load).
  | { ok: false; status: number; reason: string };

// sharp 는 **첫 업로드 때** 싣는다(2026-10-26 · 메모리 조사 C4a · docs/PREVIEW-memory-reduction.md §4-3) — 네이티브 libvips 적재가
// rss 약 10MB · heap 2.5MB 인데, 쓰는 곳은 POST /images 하나뿐이고 업로드는 드물다(10-20 이후 5분 창 4,154개 중 1개).
// 대가 = 기동 뒤 첫 업로드만 약 0.1초 늦다. 적재가 실패하면 기동이 아니라 그 업로드가 500 이 되고, 다음 업로드가 다시 시도한다.
// ⛔ 값으로 `import sharp from 'sharp'` 를 되살리지 마라(타입은 import type) — test/report-images-lazy.test.ts 가 막는다.
type SharpFn = typeof sharp;
let sharpLoad: Promise<SharpFn> | null = null;
/** 시나리오의 장면 그림(src/scenarios/shown.ts)도 이것으로 싣는다 */
export function loadSharp(): Promise<SharpFn> {
  sharpLoad ??= import('sharp').then(
    (m) => ((m as { default?: SharpFn }).default ?? (m as unknown as SharpFn)),
    (e: unknown) => {
      sharpLoad = null; // 실패를 기억하지 않는다 — 다음 업로드가 다시 시도
      throw e;
    },
  );
  return sharpLoad;
}

// 업로드 파이프라인(순수): 스니프 → sharp 디코드(폭탄 가드) → 포맷 화이트리스트 →
// 최장변 클램프 + 원포맷 재인코딩(메타 제거) → 바이트 상한 → sha256 → content-address id.
// 라우트 외에서도 단위 테스트할 수 있도록 export.
export async function processImage(raw: Buffer): Promise<ProcessResult> {
  if (raw.length === 0) return { ok: false, status: 400, reason: tr`빈 본문입니다.` };
  if (raw.length > MAX_RAW_BYTES) {
    return { ok: false, status: 413, reason: tr`이미지가 너무 큽니다(>${MAX_RAW_BYTES} bytes).` };
  }

  const fmt = sniff(raw);
  if (!fmt) {
    return { ok: false, status: 415, reason: tr`PNG/JPEG/WebP 래스터 이미지만 허용됩니다(SVG·기타 포맷 불가).` };
  }

  let sharpFn: SharpFn;
  try {
    sharpFn = await loadSharp();
  } catch (e) {
    log(EV.images.sharpFailed, { message: errorMessage(e) }, { err: e });
    return { ok: false, status: 500, reason: tr`이미지 처리기(sharp)를 싣지 못했습니다 — 허브 로그를 확인하세요.` };
  }

  // limitInputPixels: 디코드할 총 픽셀 상한(폭탄 가드). animated:false → 애니 WebP는 1프레임.
  const pipeline = sharpFn(raw, {
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: 'error',
    animated: false,
  });

  let meta: sharp.Metadata;
  try {
    meta = await pipeline.metadata();
  } catch {
    return { ok: false, status: 415, reason: tr`이미지를 디코드할 수 없습니다(손상되었거나 이미지가 아님).` };
  }

  // 디코드된 실제 포맷도 화이트리스트여야 한다(스니프와 이중 방어).
  if (meta.format !== 'png' && meta.format !== 'jpeg' && meta.format !== 'webp') {
    return { ok: false, status: 415, reason: tr`지원하지 않는 포맷입니다: ${meta.format ?? 'unknown'}.` };
  }
  if (!meta.width || !meta.height) {
    return { ok: false, status: 415, reason: tr`이미지 크기를 읽을 수 없습니다.` };
  }

  const outFmt = meta.format as Fmt;
  let encoder = pipeline.resize({
    width: MAX_DIM,
    height: MAX_DIM,
    fit: 'inside',
    withoutEnlargement: true,
  });
  if (outFmt === 'png') encoder = encoder.png({ compressionLevel: 9 });
  else if (outFmt === 'jpeg') encoder = encoder.jpeg({ quality: 82, mozjpeg: true });
  else encoder = encoder.webp({ quality: 82 });

  let out: Buffer;
  let info: sharp.OutputInfo;
  try {
    const r = await encoder.toBuffer({ resolveWithObject: true });
    out = r.data;
    info = r.info;
  } catch {
    return { ok: false, status: 415, reason: tr`이미지 재인코딩에 실패했습니다.` };
  }

  if (out.length > MAX_STORED_BYTES) {
    return {
      ok: false,
      status: 413,
      reason: tr`재인코딩 후에도 너무 큽니다(>${MAX_STORED_BYTES} bytes) — 더 작은 이미지를 사용하세요.`,
    };
  }

  const sha256 = createHash('sha256').update(out).digest('hex');
  const id = 'img_' + sha256.slice(0, 24);
  return {
    ok: true,
    img: { id, sha256, mime: MIME[outFmt], width: info.width, height: info.height, byteSize: out.length, bytes: out },
  };
}

/**
 * 재인코딩한 그림을 저장한다 — POST /images 와 칸반 카드의 사람 올리기(routes/kanban.ts)가 같이 쓴다.
 * 전역 content-addressed dedup: 동일 바이트 → 동일 id → 멱등(이미 있으면 재삽입 안 함). 이미 있는 그림은 총량 상한과 상관없이
 * 통과한다(자리를 새로 차지하지 않는다). 새 그림만 총량을 잰다 — 확인과 넣기를 한 immediate 트랜잭션으로(다른 연결이 사이에
 * 끼어 둘이 함께 상한을 넘지 않게). full = 넘쳐서 안 넣었다(507 본문까지).
 */
export function storeImage(
  img: ProcessedImage,
  from: { ws?: string; agent?: string },
): { existing: boolean; full?: { error: string; code: 'storage_full'; used_bytes: number; image_bytes: number; limit_bytes: number } } {
  const cfg = reportImagesConfig();
  const stored = db.transaction((): { existing: boolean; usedBytes?: number } => {
    const existing = db.select({ id: reportImages.id }).from(reportImages).where(eq(reportImages.id, img.id)).get();
    if (existing) return { existing: true };
    const used = db.select({ total: sql<number>`COALESCE(SUM(${reportImages.byteSize}), 0)` }).from(reportImages).get()?.total ?? 0;
    if (used + img.byteSize > cfg.maxTotalBytes) return { existing: false, usedBytes: used };
    // provenance FK는 존재할 때만 기록(없는 ws/agent로 FK 위반 방지).
    const wsId = from.ws && db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, from.ws)).get() ? from.ws : null;
    const agentId = from.agent && db.select({ id: agents.id }).from(agents).where(eq(agents.id, from.agent)).get() ? from.agent : null;
    db.insert(reportImages)
      .values({
        id: img.id,
        sha256: img.sha256,
        workspaceId: wsId,
        agentId,
        mime: img.mime,
        width: img.width,
        height: img.height,
        byteSize: img.byteSize,
        bytes: img.bytes,
        createdAt: new Date().toISOString(),
      })
      .run();
    return { existing: false };
  }, { behavior: 'immediate' });
  if (stored.usedBytes === undefined) return { existing: stored.existing };
  log(EV.images.storageFull, { used: stored.usedBytes, image: img.byteSize, limit: cfg.maxTotalBytes });
  return {
    existing: false,
    full: {
      error: storageFullMessage(stored.usedBytes, img.byteSize, cfg.maxTotalBytes),
      code: 'storage_full',
      used_bytes: stored.usedBytes,
      image_bytes: img.byteSize,
      limit_bytes: cfg.maxTotalBytes,
    },
  };
}

// ─── 작은 그림(카드의 썸네일) ─────────────────────────────
// 보드 한 화면에 그림이 수십 장일 수 있다 — 원본(최대 3MB) 대신 작은 WebP 를 준다. 저장하지 않고 그때 만들어 최근 것만 메모리에
// 둔다(한 장 10 ~ 30KB). 그림은 바뀌지 않으니 브라우저도 영구 캐시한다. sharp 는 여기서도 처음 부를 때 싣는다.
const THUMB = { width: 480, height: 360 };
const THUMBS_KEPT = 200;
const thumbs = new Map<string, Buffer>();
export async function thumbOf(id: string, bytes: Buffer): Promise<Buffer | null> {
  const kept = thumbs.get(id);
  if (kept) return kept;
  let out: Buffer;
  try {
    out = await (await loadSharp())(bytes, { limitInputPixels: MAX_INPUT_PIXELS, animated: false })
      .resize({ ...THUMB, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
  } catch (e) {
    log(EV.images.sharpFailed, { message: errorMessage(e) }, { err: e });
    return null; // 부르는 쪽이 원본을 준다
  }
  thumbs.set(id, out);
  if (thumbs.size > THUMBS_KEPT) thumbs.delete(thumbs.keys().next().value as string);
  return out;
}

/** 그림 바이트 응답 — 신뢰 mime(DB) + nosniff + CSP(직접 열어도 무실행) + 영구 캐시(content-addressed 라 안 바뀐다) */
export function sendImage(reply: FastifyReply, mime: string, bytes: Buffer): FastifyReply {
  return reply
    .header('Content-Type', mime)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'; sandbox")
    .header('Content-Disposition', 'inline')
    .header('Cache-Control', 'public, max-age=31536000, immutable')
    .send(bytes);
}

/** mode = 사람 로그인 모드(셸 쓰기 문 — src/auth/shell-auth.ts gateShellWrite · 2a-3) */
export function registerImageRoutes(app: FastifyInstance, mode: LoginMode) {
  // ─── POST /images → 원시 바이트 업로드 → 재인코딩 → 저장 → image_id 반환 ──
  // 본문 = 원시 이미지 바이트(Content-Type image/png|jpeg|webp 또는 octet-stream;
  // 실제 판별은 Content-Type이 아니라 magic-byte). ?ws=&agent= 는 provenance 메타로만
  // 기록(키 아님 — 전역 dedup). 문 = 셸 쓰기 문(2a-3 · 옛 HUB_TOKEN 키 문은 3단계 ② B 에서 걷음).
  // ⚠️ write surface — 백로그 A(전역 인증)에서 우선 편입 대상.
  app.post<{ Querystring: { ws?: string; agent?: string } }>(
    '/images',
    { bodyLimit: MAX_RAW_BYTES },
    async (req, reply) => {
      const refused = gateShellWrite(req, reply, 'images', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수(src/auth/shell-auth.ts)
      if (refused) return refused;
      const raw = req.body;
      if (!Buffer.isBuffer(raw)) {
        reply.status(400);
        return {
          error: tr`본문에 이미지 바이트가 없습니다. Content-Type: image/png|jpeg|webp 로 원시 바이트를 전송하세요.`,
        };
      }

      const res = await processImage(raw);
      if (!res.ok) {
        reply.status(res.status); // 400 empty · 413 too large · 415 unsupported/undecodable
        return { error: res.reason };
      }
      const { img } = res;

      const stored = storeImage(img, { ws: req.query.ws, agent: req.query.agent });
      if (stored.full) {
        reply.status(507); // 장당 상한(413)과 가른다 — 이 그림이 아니라 저장소가 찼다(파일 보관소 storage_full 과 같은 결)
        return stored.full;
      }

      return {
        image_id: img.id,
        sha256: img.sha256,
        mime: img.mime,
        width: img.width,
        height: img.height,
        byte_size: img.byteSize,
        deduped: stored.existing,
      };
    },
  );

  // ─── GET /images/:id → 원시 바이트(nosniff + 신뢰 mime + immutable) ──
  // mime은 DB(신뢰)에서. nosniff로 HTML/JS 스니핑 차단, CSP로 직접 탐색 시에도 무실행.
  // content-addressed라 내용 불변 → 영구 캐시. 응답이 Buffer라 preSerialization(타임스탬프
  // 정규화)은 자동 스킵된다.
  app.get<{ Params: { id: string } }>('/images/:id', async (req, reply) => {
    const row = db.select().from(reportImages).where(eq(reportImages.id, req.params.id)).get();
    if (!row) {
      reply.status(404);
      return { error: `image ${req.params.id} not found` };
    }
    return sendImage(reply, row.mime, row.bytes as Buffer);
  });

  // 작은 그림 — 대시보드의 썸네일(칸반 카드) · 못 만들면 원본
  app.get<{ Params: { id: string } }>('/images/:id/thumb', async (req, reply) => {
    const row = db.select().from(reportImages).where(eq(reportImages.id, req.params.id)).get();
    if (!row) {
      reply.status(404);
      return { error: `image ${req.params.id} not found` };
    }
    const small = await thumbOf(row.id, row.bytes as Buffer);
    return small ? sendImage(reply, 'image/webp', small) : sendImage(reply, row.mime, row.bytes as Buffer);
  });
}
