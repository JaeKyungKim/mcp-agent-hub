// patch_context 의 리터럴 세기 · 치환 — 값 × 바늘 길이로 커지지 않게(2026-10-26 · 백로그 hub-backlog §07).
//
// 왜: 옛 코드는 `before.split(old_text)` 로 세고 `split(...).join(...)` 으로 바꿨다. V8 의 문자열 찾기(split · indexOf 가 같은 것)는
//   건너뛸 거리 표를 바늘의 **뒤 250자에서만** 만든다 — 바늘이 그보다 길고 앞부분이 값의 거의 모든 자리에서 맞으면 자리마다
//   그만큼 비교하고 한 칸만 민다(O(값 × 바늘)). 실측: 'a'×100만 값 · 'a'×5천+'b'+'a'×5천 바늘에서 split 한 번 1.9초 → 16MB 값이면
//   세기만 약 30초 · 성공 길(세기 + 치환)은 그 두 배. 쓰기 트랜잭션 안 · 동기라 그동안 MCP · REST · 대시보드가 다 멈춘다.
//   old_text 길이를 막는 것은 본문 한도(MCP_BODY_LIMIT)뿐이다.
// 어떻게: 뜻은 split 그대로 — **겹치지 않게 · 왼쪽부터**(맞으면 그 끝에서 다시 찾는다) · UTF-16 코드 단위(서로게이트 반쪽을 가진
//   바늘도 split 과 같은 답). 바늘이 NATIVE_NEEDLE_MAX 자 이하면 네이티브(세기 = indexOf 고리 · 치환 = split/join 그대로 — 그 길이면
//   최악도 값 1M 당 5ms 안팎으로 묶여 있다) · 길면 KMP(O(값 + 바늘)). 결과는 split/join 과 바이트까지 같다.
// 끝나는가: 모든 고리가 앞으로만 간다 — indexOf 고리는 다음 찾기를 "찾은 자리 + 바늘 길이(≥ 1)"부터, KMP 의 바깥 고리는 값의 i 를
//   한 칸씩, 안쪽 고리는 상태 k 를 엄격히 줄인다(fail[k - 1] < k · 0 밑으로 못 간다 · 늘 때는 바깥 한 번에 1씩) → 합쳐 O(값 + 바늘).
// ⛔ 빈 바늘은 받지 않는다 — indexOf('', i) 는 늘 i 라 "찾은 자리 + 0" 에서 영원히 돈다. patch_context 는 그 전에 `invalid_old_text` 로
//   거절하지만, 이 함수를 다른 곳에서 써도 멈추지 않게 함수 안에서 던진다.
// 시험 = test/context-patch-literal.test.ts(split/join 대조 · 빈 바늘 · 병적 입력 시간 관문 · patch-context.ts 소스 관문).

/** 이 길이 이하의 바늘은 네이티브로 찾는다 — 뒤 250자 표가 바늘 전체를 덮어 최악이 묶인다(실측: 64자 꼴 1M 값에서 5ms 안팎). */
export const NATIVE_NEEDLE_MAX = 64;

function assertNeedle(needle: string): void {
  if (needle.length === 0) {
    throw new RangeError('literal: 빈 바늘은 찾을 수 없다(모든 자리에 맞아 끝나지 않는다)');
  }
}

/** KMP 실패 함수 — fail[i] = needle[0..i] 의 가장 긴 진짜 접두사 = 접미사 길이(늘 i 보다 작다). */
function kmpTable(needle: string): Int32Array {
  const m = needle.length;
  const fail = new Int32Array(m);
  for (let i = 1, k = 0; i < m; i++) {
    const c = needle.charCodeAt(i);
    while (k > 0 && needle.charCodeAt(k) !== c) k = fail[k - 1];
    if (needle.charCodeAt(k) === c) k++;
    fail[i] = k;
  }
  return fail;
}

/** KMP — 겹치지 않게(맞으면 상태 0 · split 과 같은 뜻) 맞은 자리의 시작을 차례로 onMatch 에. 돌려주는 값 = 맞은 수. */
function kmpScan(hay: string, needle: string, onMatch: (start: number) => void): number {
  const m = needle.length;
  const n = hay.length;
  if (m > n) return 0;
  const fail = kmpTable(needle);
  let count = 0;
  for (let i = 0, k = 0; i < n; i++) {
    const c = hay.charCodeAt(i);
    while (k > 0 && needle.charCodeAt(k) !== c) k = fail[k - 1];
    if (needle.charCodeAt(k) === c) k++;
    if (k === m) {
      count++;
      onMatch(i - m + 1);
      k = 0;
    }
  }
  return count;
}

/** `hay.split(needle).length - 1` 과 같은 값 — 겹치지 않는 출현 수. 빈 바늘이면 던진다. */
export function countLiteral(hay: string, needle: string): number {
  assertNeedle(needle);
  const m = needle.length;
  if (m <= NATIVE_NEEDLE_MAX) {
    let count = 0;
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + m)) count++;
    return count;
  }
  return kmpScan(hay, needle, () => {});
}

/** `hay.split(needle).join(replacement)` 과 바이트까지 같은 값 — 리터럴(`$` 패턴을 펼치지 않는다). 빈 바늘이면 던진다. */
export function replaceLiteral(hay: string, needle: string, replacement: string): string {
  assertNeedle(needle);
  if (needle.length <= NATIVE_NEEDLE_MAX) return hay.split(needle).join(replacement);
  const m = needle.length;
  const pieces: string[] = []; // 긴 바늘이라 조각 수 ≤ 값 길이 ÷ (NATIVE_NEEDLE_MAX + 1)
  let last = 0;
  kmpScan(hay, needle, (start) => {
    pieces.push(hay.slice(last, start));
    last = start + m;
  });
  pieces.push(hay.slice(last));
  return pieces.join(replacement);
}
