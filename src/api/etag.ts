import { createHash } from 'node:crypto';

// 조건부 GET(ETag / If-None-Match) — **판정만** 순수 함수.
//
// ── 왜 있나 (2026-09-18 측정) ──────────────────────────────────────────────
// 대시보드가 5초마다 같은 것을 다시 묻는데, 실제 이벤트는 **시간당 약 2건**이다.
// 즉 **720번 중 약 718번은 직전과 완전히 같은 바이트**를 내려보낸다:
//   GET /conversations  764,599B  (content 가 88.3%)
//   GET /messages       250,916B  (content 가 95.5%)
// 응답에서 `content` 를 빼면 부피의 대부분이 사라지지만 **기능이 망가진다** — 대화 화면의
// 본체가 그 content 다. 조건부 GET 은 **응답 내용을 하나도 바꾸지 않고** 안 바뀐 경우를
// 304(본문 0바이트)로 만든다.
//
// ⚠️ **서버 CPU 는 거의 안 아낀다** — 해시를 내려면 응답을 일단 만들어야 한다. 아끼는 것은
// 네트워크다. 실측상 지배적 비용이 네트워크(탭당 188MB/시간)라 그쪽이 맞는 표적이다.
// 요청 수 자체를 없애는 것은 이벤트 기반(다음 단계)의 몫이다.

/**
 * 본문에서 ETag 를 만든다. **강한 태그**(약한 `W/` 아님) — 바이트가 같을 때만 같다.
 *
 * sha1 을 쓰는 이유: 여기서 막는 것은 위조가 아니라 **중복 전송**이고, 같은 본문에 같은
 * 값이 나오기만 하면 된다. 보안 경계가 아니다.
 */
export function computeEtag(payload: string): string {
  return `"${createHash('sha1').update(payload, 'utf8').digest('base64url')}"`;
}

/**
 * 클라이언트가 이미 가진 판인가.
 *
 * `If-None-Match` 는 쉼표로 여러 개를 실을 수 있고 `*` 는 "무엇이든"을 뜻한다(RFC 9110).
 * ⚠️ 문자열 비교 하나로 끝내면 브라우저가 여러 태그를 보낼 때 **조용히 안 먹는다** —
 * 그러면 절감이 0인데 아무도 모른다. 그래서 목록으로 다룬다.
 */
export function isNotModified(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const candidates = ifNoneMatch.split(',').map((t) => t.trim());
  if (candidates.includes('*')) return true;
  // 약한 검증자(`W/"..."`)로 되돌아온 경우도 같은 판으로 본다.
  return candidates.some((t) => t === etag || t.replace(/^W\//, '') === etag);
}
