// 파일 꼬리표 — 사람만 대시보드(관리 탭 3단계 · 기획 3판 #2721 09 절 D4 · 11-21 소유자 "권고대로" · drizzle/0048 · 문서 docs/claude/admin.md "3단계").
//
// 무엇: Files 탭에서 사람이 파일에 꼬리표를 달고 떼고(PATCH /files/:id/tags), 목록을 꼬리표로 거른다(GET /files?tag=).
// ⛔ 에이전트 MCP 툴(src/tools/files.ts — request_file_* · list_files · list_file_versions)은 이 파일을 부르지 않는다 — 설명 · 인자 · 응답 그대로
//   (기동 때 hub:tools 알림 0 · test/file-tags.test.ts 가 툴 소스에 이 모듈 · 표 이름이 없음을 본다). 꼬리표는 hub_files 칸이 아니라 따로 표라 FileRow 도 그대로다.
// 규칙(이 파일 한 곳 · DB CHECK 없음): 글자 정리 = NFC → 탭 · 줄바꿈은 공백 → 앞뒤 공백 자르기 → 안 공백 한 칸으로 · 보이지 않는 글자(제어 · 방향 제어 · 줄 나눔 —
//   sanitizeFileName 과 같은 묶음)가 있으면 거절(조용히 빼지 않는다 — 사람이 친 글이 다른 글로 저장되지 않게) · 길이 1 ~ TAG_MAX_CHARS 글자 ·
//   파일당 TAG_MAX_PER_FILE 개 · 같은 꼬리표 = 글자 그대로 같은 것(대소문자를 접지 않는다).
// 거르기 = 그 워크스페이스의 살아 있는(active) 파일 중 그 꼬리표가 달린 것 — 목록의 limit 을 자르기 **전에** 거른다(listFiles 의 onlyIds).
// 쓰기 = 한 immediate 트랜잭션(더하기 · 빼기 · 상한 검사가 같은 스냅숏).
import { and, eq, inArray } from 'drizzle-orm';
import { db, sqlite } from '../db';
import { hubFileTags } from '../db/schema';
import { tr } from '../i18n';
import type { FileRow, Refusal } from './store';

/** 꼬리표 하나의 글자 수 상한(코드 포인트) */
export const TAG_MAX_CHARS = 32;
/** 파일 하나의 꼬리표 수 상한 */
export const TAG_MAX_PER_FILE = 10;
/** 한 번의 요청에 더하기 · 빼기 합 상한 */
export const TAG_MAX_PER_REQUEST = 20;

// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029]/;

export type TagCheck = { ok: true; tag: string } | { ok: false; error: 'invalid_tag'; message: string };

/** 꼬리표 하나 정리 · 검사 — 화면은 이 규칙을 다시 짜지 않는다(서버 거절 글을 그대로 보인다) */
export function normalizeTag(raw: unknown): TagCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'invalid_tag', message: tr`꼬리표는 글이어야 합니다.` };
  const s = raw.normalize('NFC').replace(/[\t\n\r]/g, ' '); // 탭 · 줄바꿈 = 공백(붙여 넣은 글) — 그 밖의 보이지 않는 글자는 거절
  if (INVISIBLE.test(s)) return { ok: false, error: 'invalid_tag', message: tr`꼬리표에 보이지 않는 글자(제어 · 방향 · 줄 나눔)가 있습니다.` };
  const tag = s.trim().replace(/\s+/g, ' ');
  const n = Array.from(tag).length;
  if (n === 0) return { ok: false, error: 'invalid_tag', message: tr`빈 꼬리표는 달 수 없습니다.` };
  if (n > TAG_MAX_CHARS) return { ok: false, error: 'invalid_tag', message: tr`꼬리표는 ${TAG_MAX_CHARS}자까지입니다(${n}자).` };
  return { ok: true, tag };
}

const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 파일들의 꼬리표(파일 id → 꼬리표 · 글자 차례) — 없는 파일은 빈 배열 */
export function tagsOf(fileIds: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>(fileIds.map((id) => [id, []]));
  if (fileIds.length === 0) return out;
  for (let i = 0; i < fileIds.length; i += 500) {
    const rows = db
      .select({ fileId: hubFileTags.fileId, tag: hubFileTags.tag })
      .from(hubFileTags)
      .where(inArray(hubFileTags.fileId, fileIds.slice(i, i + 500)))
      .all();
    for (const r of rows) out.get(r.fileId)?.push(r.tag);
  }
  for (const v of out.values()) v.sort(byCode);
  return out;
}

/** 워크스페이스의 꼬리표 — 살아 있는 파일에 달린 것만 · 수 · 글자 차례(거르개 단추) */
export function workspaceTags(ws: string): Array<{ tag: string; count: number }> {
  const rows = sqlite
    .prepare(
      `SELECT t.tag AS tag, COUNT(*) AS count FROM hub_file_tags t JOIN hub_files f ON f.id = t.file_id
        WHERE f.workspace_id = ? AND f.status = 'active' GROUP BY t.tag`,
    )
    .all(ws) as Array<{ tag: string; count: number }>;
  return rows.sort((a, b) => byCode(a.tag, b.tag));
}

/** 거르기 — 그 워크스페이스의 살아 있는 파일 중 이 꼬리표가 달린 파일 id(글자 그대로 같은 꼬리표) */
export function fileIdsWithTag(ws: string, tag: string): Set<string> {
  const rows = sqlite
    .prepare(
      `SELECT t.file_id AS id FROM hub_file_tags t JOIN hub_files f ON f.id = t.file_id
        WHERE t.tag = ? AND f.workspace_id = ? AND f.status = 'active'`,
    )
    .all(tag, ws) as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

export type TagChange = { ok: true; tags: string[]; added: string[]; removed: string[] } | Refusal;

const refuse = (status: number, error: string, message: string): Refusal => ({ ok: false, status, error, message });

/** 요청 본문 검사 — add · remove 는 글 배열(없으면 빈 배열) · 둘 다 비면 거절 */
export function tagChangeOf(body: unknown): { add: unknown[]; remove: unknown[] } | Refusal {
  const b = (body ?? {}) as { add?: unknown; remove?: unknown };
  const add = b.add ?? [];
  const remove = b.remove ?? [];
  if (!Array.isArray(add) || !Array.isArray(remove))
    return refuse(400, 'tags_required', tr`add · remove 는 꼬리표 글의 배열입니다.`);
  if (add.length + remove.length === 0) return refuse(400, 'tags_required', tr`add 나 remove 에 꼬리표를 하나 이상 주세요.`);
  if (add.length + remove.length > TAG_MAX_PER_REQUEST)
    return refuse(400, 'too_many_tags', tr`한 번에 ${TAG_MAX_PER_REQUEST}개까지 바꿀 수 있습니다.`);
  return { add, remove };
}

/**
 * 꼬리표 더하기 · 빼기 — 한 immediate 트랜잭션. 이미 있는 것을 더하거나 없는 것을 빼면 그냥 지나간다(멱등) ·
 * 같은 꼬리표를 더하고 빼면 거절 · 끝 수가 상한을 넘으면 거절(아무것도 안 바뀐다) · 살아 있는 파일만.
 */
export function changeFileTags(file: FileRow, addRaw: readonly unknown[], removeRaw: readonly unknown[], now: Date = new Date()): TagChange {
  if (file.status !== 'active') return refuse(410, 'file_unavailable', tr`이미 ${file.status} 인 파일입니다.`);
  const norm = (xs: readonly unknown[]): string[] | Refusal => {
    const out: string[] = [];
    for (const x of xs) {
      const c = normalizeTag(x);
      if (!c.ok) return refuse(400, c.error, c.message);
      if (!out.includes(c.tag)) out.push(c.tag);
    }
    return out;
  };
  const add = norm(addRaw);
  if (!Array.isArray(add)) return add;
  const remove = norm(removeRaw);
  if (!Array.isArray(remove)) return remove;
  const both = add.find((t) => remove.includes(t));
  if (both !== undefined) return refuse(400, 'invalid_tag', tr`같은 꼬리표(${both})를 더하고 빼려 합니다.`);

  return db.transaction(
    (tx) => {
      const have = tx.select({ tag: hubFileTags.tag }).from(hubFileTags).where(eq(hubFileTags.fileId, file.id)).all().map((r) => r.tag);
      const added = add.filter((t) => !have.includes(t));
      const removed = remove.filter((t) => have.includes(t));
      const final = have.filter((t) => !removed.includes(t)).concat(added);
      if (final.length > TAG_MAX_PER_FILE)
        return refuse(400, 'too_many_tags', tr`파일 하나에 꼬리표는 ${TAG_MAX_PER_FILE}개까지입니다(바꾸면 ${final.length}개).`);
      if (removed.length) tx.delete(hubFileTags).where(and(eq(hubFileTags.fileId, file.id), inArray(hubFileTags.tag, removed))).run();
      const at = now.toISOString();
      for (const tag of added) tx.insert(hubFileTags).values({ fileId: file.id, tag, createdAt: at }).run();
      return { ok: true as const, tags: final.sort(byCode), added, removed };
    },
    { behavior: 'immediate' },
  );
}
