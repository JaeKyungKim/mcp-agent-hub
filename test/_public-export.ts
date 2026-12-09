// 공개 내보내기에서만 없는 입력 — 개발 저장소에서는 늘 보고, 공개 트리(scripts/export-manifest.ts 의 공개 범위로 내보낸 새 저장소)에서는
// 그 단언만 건너뛴다(공개 계획 #3466 · 12-01 — 병행 세션이 공개 트리를 내보내 돌려 보니 루트 CLAUDE.md · plugin 사본을 읽는 시험 둘이 깨졌다).
//
// ■ 개발 저장소 표식 = DEV_MARKER(운영 노트 docs/claude — 공개 범위 밖 · #3465 C1 · 공개 계획 P9 "내부 문서는 별도 비공개 저장소").
//   표식이 있으면 devOnly 는 건너뛰지 않는다(입력이 없으면 그 자리에서 던진다 — 조용히 빈 검사가 되지 않게) · 없으면 까닭 글(시험의 skip 으로).
// ■ 표식이 공개 범위로 새면 공개 트리에서도 "개발 저장소"로 읽혀 위 시험들이 다시 깨진다 → test/public-export-skip.test.ts 가 막는다.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const DEV_MARKER = 'docs/claude/deploy.md';

/** 개발 저장소인가 — 표식 파일이 있다(git 없이 · 파일만 본다) */
export const isDevRepo = (root: string): boolean => existsSync(join(root, DEV_MARKER));

/**
 * 개발 저장소에만 있는 입력 rel(무엇인지 = what) — 개발 저장소면 false(건너뛰지 않는다 · 입력이 없으면 던진다) ·
 * 공개 내보내기면 skip 까닭 글(node:test 의 { skip } 에 그대로).
 */
export function devOnly(root: string, rel: string, what: string): string | false {
  if (isDevRepo(root)) {
    if (!existsSync(join(root, rel))) throw new Error(`개발 저장소(${DEV_MARKER} 있음)인데 ${rel}(${what})가 없다 — 건너뛰지 않는다`);
    return false;
  }
  return `공개 내보내기 — ${rel}(${what})는 개발 저장소에만 있다(${DEV_MARKER} 없음)`;
}
