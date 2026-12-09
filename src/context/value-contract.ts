// 값 계약 — 깨진 JSON이 조용히 저장되는 것을 막는다.
//
// 순수 함수 하나만 둔다(외부 의존은 JSON.parse 뿐). DB도 트랜잭션도 모르므로
// freshness.ts 선례대로 유닛 테스트가 격리되고, 라이브 전수 검사가 규칙을 복사해
// 재구현하지 않고 **이 함수를 그대로 import**할 수 있다 — 규칙을 두 곳에 적으면
// "검사한 규칙"과 "동작하는 규칙"이 갈라져 검증이 무의미해진다.

/**
 * 값이 '{'로 시작하면(trim 후) 유효한 JSON이어야 한다. 위반이면 JSON.parse의 오류 문구를,
 * 통과면 null을 반환한다.
 *
 * 검증 범위를 '{'로 좁힌 근거 (2026-08-12 라이브 hub.db 실측, shared_context 154행):
 *   · '{' 시작 **124건 · 파싱 실패 0건** → 도입해도 거부되는 기존 값이 없다.
 *   · '[' 시작은 **검증하지 않는다**. 라이브에 '[' 시작 값은 1건뿐이고 그게 곧 산문
 *     ('[anchor → sims-a, re #1654 — 회신 초안…')이라, 검증하면 유일한 사례가 곧 오탐이다.
 *   · 평문은 자유. 비JSON→비JSON, 비JSON→JSON, JSON→평문화 전부 통과한다.
 *
 * 대가(정직하게 적어둔다): '{'로 시작하는 **산문**은 이제 저장할 수 없다. 현재 라이브에
 * 그런 값은 0건이지만, 규칙이 값의 모양에 걸리는 이상 언젠가 그런 값을 쓰려는 호출자가
 * 거부당한다. 그때는 값 앞에 한 글자를 두거나 키를 나누면 된다.
 *
 * 오류 문구는 **가공 없이** 전달한다 — 작성 에이전트가 고칠 수 있는 유일한 근거이고,
 * 허브가 값을 추측해 고치지 않기 위한 전제이기도 하다.
 */
export function valueContractViolation(next: string): string | null {
  const t = next.trim();
  if (!t.startsWith('{')) return null;
  try {
    JSON.parse(t);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
