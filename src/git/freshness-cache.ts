// freshness 캐시 — git 을 다시 띄우지 않게 한다.
// ⭐ 2026-10-20(B8)부터 git 은 비동기다(src/git/run.ts) — 아래 '동기 스폰이 허브 전체를 멈춘다'는 그 전의 이야기고, 이제 캐시는
// 멈춤이 아니라 **지연 · git 수**를 줄인다. 값 대신 Promise 를 담아 동시에 온 같은 계산을 나눠 쓴다(아래 TipEntry 머리).
//
// ── 무엇이 문제였나 (2026-08-14 실측) ────────────────────────────────────────
// REST(:4001)와 MCP(:4000)가 **한 프로세스**인데 freshness 가 `execFileSync` 로 git 을 부른다.
// 그래서 Guides 목록을 한 번 여는 동안 이벤트 루프가 통째로 멈춘다:
//   /workspaces/<ws>/feature-guides   693ms   (나머지 엔드포인트는 1.6~25.6ms)
//   차단: REST /workspaces  3.0ms → 622.7ms (208배)
//   차단: MCP  /health      3.5ms → 613.2ms (173배)
// 진입점이 REST 하나가 아니다 — MCP 툴 get/list_feature_guide 도 같은 경로다. 즉
// **에이전트가 코드맵을 열어보는 것만으로 다른 에이전트의 tool 호출이 멈춘다.**
//
// ── 왜 캐시인가 (전면 async 대신) ───────────────────────────────────────────
// freshness.ts 는 **순수(DB 미의존)** 라서 유닛 테스트가 격리돼 있다. 전면 async 전환은 그
// 성질과 호출부 전체를 건드린다. 캐시는 freshness.ts 를 **한 줄도 안 건드리고** 감싸므로
// 위험이 작고, 라이브 특성상 효과가 크다(가이드 26개가 앵커 1종을 공유 → 적중률이 높다).
//
// ── 정확성이 성능보다 중요하다 ──────────────────────────────────────────────
// 낡은 캐시가 freshness 를 돌려주면 **드리프트를 초록으로 보여준다**. 이번 전수 검증에서
// 거짓 초록이 얼마나 비싼지 확인했으므로, 무효화를 추측이 아니라 **구조**로 만든다:
//   • 캐시 키에 **해석된 tip SHA** 가 들어간다 → 커밋이 하나라도 생기면 키가 통째로 바뀐다.
//   • 키에 items(앵커·key_files)도 들어간다 → 가이드를 고치면 자동으로 새 키다.
//   • tip 자체는 tipTtlMs()(기본 5초)만 재사용한다 → 최악의 낡음이 5초로 유계다.
// 즉 "언제 지워야 하나"를 사람이 판단하지 않는다. 지울 일이 없고 키가 갈릴 뿐이다.
//
// ⚠️ 캐시 키는 **구분자를 쓰지 않고 JSON.stringify(배열)** 로 만든다. 처음엔 NUL 을 구분자로
// 넣었다가 소스 파일에 제어문자가 박혀 git/grep 이 바이너리로 취급했다(call-peek.ts 에서 겪은
// 것과 같은 실수다). JSON 배열은 구분자가 필요 없고 인자 경계가 모호해질 여지도 없다.
import {
  computeFreshness,
  computeFreshnessBatch,
  revParse,
  type Freshness,
  type FreshnessBatchItem,
  type FreshnessBatchResult,
} from './freshness';
import { FRESHNESS_UNKNOWN } from './freshness-states';

/**
 * tip(HEAD/브랜치 tip) 재해석 주기. 이 시간만큼은 커밋이 생겨도 옛 tip 을 쓴다.
 *
 * ⚠️ **호출 시점에 env 를 읽는다**(모듈 로드 시 상수로 굳히지 않는다). 이유는 테스트다 —
 * 상수로 두면 TTL 만료 경로를 밟을 방법이 캐시를 강제로 비우는 것뿐인데, 그러면 시험이
 * **실제 무효화 경로 대신 우회로**를 밟는다(초록인데 아무것도 안 지키는 상태).
 *
 * ⚠️ `|| 5000` 이 아니라 isFinite 로 판정한다 — **0 은 falsy 라서** `||` 로 쓰면
 * `FRESHNESS_TIP_TTL_MS=0`(캐시 끄기)이 조용히 기본값 5초로 튄다. 테스트가 캐시를 끄는
 * 유일한 수단이 이 값이므로, 여기서 튀면 "껐는데 안 꺼진" 상태가 된다.
 */
export const tipTtlMs = (): number => {
  const n = Number(process.env.FRESHNESS_TIP_TTL_MS);
  return Number.isFinite(n) && n >= 0 ? n : 5_000;
};

/** 캐시 상한(엔트리 수). 워크스페이스 수 × ref 수 규모라 넉넉하다. */
const MAX_ENTRIES = 200;

// 값 대신 **Promise 를 담는다**(2026-10-20 B8 · 비동기 git): 같은 키로 동시에 온 호출은 도는 계산 하나를 나눠 쓴다
// (기동 직후 에이전트 둘이 같은 목록을 열어도 git 은 한 번). 담는 일은 기다리기 **전에** 동기로 한다 — 그래야 둘째가 본다.
interface TipEntry {
  tip: Promise<string | null>;
  at: number;
}
const tipCache = new Map<string, TipEntry>();
const resultCache = new Map<string, Promise<FreshnessBatchResult[] | Freshness>>();

/** Map 은 삽입 순서를 지키므로 첫 키가 가장 오래된 것이다. */
function put<V>(m: Map<string, V>, k: string, v: V): V {
  m.set(k, v);
  if (m.size > MAX_ENTRIES) {
    const oldest = m.keys().next().value;
    if (oldest !== undefined) m.delete(oldest);
  }
  return v;
}

/**
 * tip SHA 를 TTL 안에서 재사용해 해석한다. 이게 캐시 전체의 무효화 축이다.
 * 반환이 null 이면 "잴 수 없음"(repo 없음·ref 미해석) — 그 경우 캐시를 안 쓰고 원함수에 위임한다.
 */
function tipOf(repoPath: string | null, ref: string): Promise<string | null> {
  if (!repoPath) return Promise.resolve(null);
  const k = JSON.stringify(['tip', repoPath, ref]);
  const hit = tipCache.get(k);
  const now = Date.now();
  if (hit && now - hit.at < tipTtlMs()) return hit.tip;
  const tip = revParse(repoPath, ref);
  put(tipCache, k, { tip, at: now });
  return tip;
}

/** 판정 불가가 섞인 답인가 — git 이 실패했거나 시간을 넘겨 재지 못한 항목이 하나라도 있으면 true. */
function hasUnknown(v: FreshnessBatchResult[] | Freshness): boolean {
  return Array.isArray(v) ? v.some((r) => r.freshness.state === FRESHNESS_UNKNOWN) : v.state === FRESHNESS_UNKNOWN;
}

/**
 * 결과 캐시 — 담아 두고 나눠 쓴다. 계산이 던지면(방어) 그 키를 지워 다음에 다시 계산한다.
 * ⛔ **판정 불가(unknown)가 섞인 답도 지운다**(2026-11-12 · 리포트 #2211 M4): git 은 던지지 않고 실패 code 로 답하므로, 던질 때만 지우던
 * 옛 길에선 git 이 한 번 실패한 답(그때는 🟢 fresh 로 보였다)이 tip 이 바뀔 때까지 남았다. 동시에 기다리던 호출은 같은 답을 받는다
 * (같은 순간에 물었다) — 그 뒤의 호출은 다시 잰다. 정상 답은 예전처럼 담는다(키 = tip SHA · items).
 */
function shared<T extends FreshnessBatchResult[] | Freshness>(k: string, compute: () => Promise<T>): Promise<T> {
  const hit = resultCache.get(k);
  if (hit) return hit as Promise<T>;
  const p = compute();
  put(resultCache, k, p);
  const drop = () => {
    if (resultCache.get(k) === p) resultCache.delete(k);
  };
  p.then((v) => {
    if (hasUnknown(v)) drop();
  }, drop);
  return p;
}

/** 테스트·운영 진단용. 캐시를 비운다(정확성에 필요해서가 아니라, 시험을 격리하려고). */
export function clearFreshnessCache(): void {
  tipCache.clear();
  resultCache.clear();
}

/** 지금 캐시에 뭐가 얼마나 있나 — 진단용. */
export function freshnessCacheStats(): { tips: number; results: number; ttlMs: number } {
  return { tips: tipCache.size, results: resultCache.size, ttlMs: tipTtlMs() };
}

/**
 * computeFreshnessBatch 의 캐시 래퍼. **시그니처·반환값이 원함수와 동일**하다(드롭인).
 * tip 을 못 재면 캐시를 건너뛰고 원함수를 그대로 부른다 — 못 재는 상황을 캐시로 굳히지 않는다.
 */
export async function computeFreshnessBatchCached(
  repoPath: string | null,
  items: FreshnessBatchItem[],
  ref = 'HEAD',
): Promise<FreshnessBatchResult[]> {
  const tip = await tipOf(repoPath, ref);
  if (!tip) return computeFreshnessBatch(repoPath, items, ref);
  const k = JSON.stringify(['batch', repoPath, ref, tip, items]);
  return shared(k, () => computeFreshnessBatch(repoPath, items, ref));
}

/** computeFreshness(단건)의 캐시 래퍼. 규칙은 배치와 동일. */
export async function computeFreshnessCached(
  repoPath: string | null,
  anchor: string,
  keyFiles: string[],
  ref = 'HEAD',
): Promise<Freshness> {
  const tip = await tipOf(repoPath, ref);
  if (!tip) return computeFreshness(repoPath, anchor, keyFiles, ref);
  const k = JSON.stringify(['single', repoPath, ref, tip, anchor, keyFiles]);
  return shared(k, () => computeFreshness(repoPath, anchor, keyFiles, ref));
}
