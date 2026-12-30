// 대시보드 새 판(빌드) 알아채기 — 11-14 리포트 #2211 묶음 I 아홉째(소유자 "묶음 I 에 더해" · 메인 세션 실측 · 시험 test/frame-options.test.ts ⑥).
//
// ── 왜 ──
// 대시보드 빌드는 dist 를 비우고 새로 만든다 → JS 조각 이름이 크게 바뀐다(11-14 12:03 ↔ 14:40 빌드 · 사전 두 줄만 바꿨는데 100 중 76).
// 그 전에 열어 둔 탭은 옛 index 로 돌면서 나중에 불러오는 조각(머메이드 · 코드 색 highlighter · 영어 사전)의 옛 이름을 부르고,
// 옛 대시보드 서버(vite preview)는 없는 /assets 주소에 index.html 을 200 text/html 로 줬다 · 11-26 운영 서버(ui-server.ts)는 404 → 둘 다 동적 import 가 실패한다.
// 그 실패가 조용했다 — Mermaid 는 파싱 실패와 똑같이 원문 글로 내려앉았다(리포트 #2403 의 두 블록 · 그림 글은 정상).
//
// ── 무엇을 ──
// · isChunkLoadError — 조각 불러오기 실패의 꼴(브라우저마다 글이 다르다)만 가린다(그림 글 오류 · REST 오류 응답 · 다른 TypeError 는 아니다).
// · 알리기 = markNewBuild → 띠(NewBuildBand.tsx "대시보드 새 판이 나왔습니다" + [새로 고침]) · ⛔ 자동으로 새로 고치지 않는다(읽거나 쓰는 중일 수 있다).
// · 잡는 곳 = window 의 `vite:preloadError`(vite 가 감싼 동적 import 전부 · payload = 그 오류 · 막지 않아 부른 쪽 catch 도 돈다) +
//   우리 catch 넷(머메이드 · highlighter = components/reports/blocks.tsx · 사전 조각 = i18n/index.ts apply · 게임 그리기 = components/scenarios/loadPixi.ts).
// · 미리 알기 = 탭이 다시 보일 때 + 보이는 동안 ENTRY_CHECK_MS 마다, 지금 index.html 의 진입 스크립트 이름을 이 탭의 것과 견준다.
//   창을 계속 띄워 두면 "다시 보임"이 없어 배포 뒤에도 옛 단추가 남았다(12-25 — 폐기 요청 카드에 승인 단추) · 허브에 다시 붙는 순간은
//   쓰지 않는다 — 배포는 허브를 먼저 띄우고 화면을 나중에 바꾼다(요청 하나 약 0.5KB · 개발 서버는 진입이 /src/main.tsx 라 늘 같아 안 뜬다 · 못 받으면 아무것도 안 한다).
// ⛔ 이 파일은 아무것도 import 하지 않는다 — i18n 이 이것을 부른다(돌림 import 없게).

/** 조각 불러오기 실패의 글 — Chrome · Edge / Firefox / Safari / 모듈 MIME 검사 / vite 미리 싣기(CSS) */
export const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Expected a JavaScript(?:-or-Wasm)? module script but the server responded with a MIME type of "text\/html"/i,
  /'text\/html' is not a valid JavaScript MIME type/i,
  /Unable to preload CSS for/i,
];

function messageOf(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return '';
}

/** 이 오류가 조각(동적 import · 미리 싣기)을 못 불러온 것인가 — 글의 꼴로만 본다 */
export function isChunkLoadError(e: unknown): boolean {
  const m = messageOf(e);
  return m !== '' && CHUNK_ERROR_PATTERNS.some((p) => p.test(m));
}

/** 어디서 알았나(로그 · 시험용 — 띠의 글은 같다) */
export type NewBuildWhy = 'preload' | 'mermaid' | 'highlight' | 'dict' | 'game' | 'entry';

let seen: NewBuildWhy | null = null;
const listeners = new Set<() => void>();

/** 새 판을 봤다 — 처음 한 번만 알린다(띠는 새로 고칠 때까지 남는다) */
export function markNewBuild(why: NewBuildWhy): void {
  if (seen) return;
  seen = why;
  for (const l of listeners) l();
}

/** 지금까지 본 새 판(없으면 null) */
export function newBuildSeen(): NewBuildWhy | null {
  return seen;
}

/** 새 판을 보면 부른다(useSyncExternalStore 꼴) — 풀기 함수 */
export function onNewBuild(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** catch 에서 — 조각을 못 불러온 것이면 새 판을 알리고 true(부른 쪽은 제 자리의 글을 고른다) · 아니면 false(그대로) */
export function noteChunkError(e: unknown, why: NewBuildWhy): boolean {
  if (!isChunkLoadError(e)) return false;
  markNewBuild(why);
  return true;
}

/** 시험용 — 본 것을 지운다 */
export function resetNewBuildForTest(): void {
  seen = null;
}

/** 빌드한 index.html 의 진입 스크립트 — `<script type="module" … src="…/assets/….js">` · 개발 서버(/src/main.tsx) · 모르는 꼴 = null */
export function entryOf(html: string): string | null {
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const src = /\bsrc=["']([^"']+)["']/i.exec(tag)?.[1];
    if (src && /\/assets\/[^/?#]+\.js(?:[?#].*)?$/.test(src)) return src;
  }
  return null;
}

/** 보이는 동안 이만큼마다 묻는다 · 탭이 다시 보일 때도 이만큼 지나야 다시 묻는다 */
export const ENTRY_CHECK_MS = 60_000;
/** 때가 됐는지 재 보는 간격 — ENTRY_CHECK_MS 와 같으면 방금 물은 것보다 조금 이르게 울려 한 번을 건너뛴다(늦으면 2분) */
export const ENTRY_TICK_MS = 15_000;

/** 진입 스크립트 견주기 — current 가 없으면(개발 서버) 안 묻는다 · 못 받거나 꼴을 모르면 아무것도 안 한다 · 다르면 새 판 */
export function makeEntryCheck(o: { current: string | null; fetchIndex: () => Promise<string>; now?: () => number }): () => Promise<void> {
  const now = o.now ?? Date.now;
  let last = -Infinity;
  return async () => {
    if (!o.current || newBuildSeen()) return;
    const t = now();
    if (t - last < ENTRY_CHECK_MS) return;
    last = t;
    let html: string;
    try {
      html = await o.fetchIndex();
    } catch {
      return;
    }
    const fresh = entryOf(html);
    if (fresh && fresh !== o.current) markNewBuild('entry');
  };
}

/** vite:preloadError — payload 가 조각 실패면 새 판(막지 않는다 — 부른 쪽 catch 가 제 자리의 글을 고른다) */
export function onPreloadError(ev: Event): void {
  noteChunkError((ev as Event & { payload?: unknown }).payload, 'preload');
}

/** main.tsx 가 그리기 전에 한 번 — 미리 싣기 실패 듣기 + 탭이 다시 보이면 · 보이는 동안 때마다 진입 견주기 · 풀기 함수(시험) */
export function installNewBuildWatch(env: { win?: Window; doc?: Document } = {}): () => void {
  const win = env.win ?? window;
  const doc = env.doc ?? document;
  const script = doc.querySelector<HTMLScriptElement>('script[type="module"][src]');
  const current = script ? entryOf(script.outerHTML) : null;
  const check = makeEntryCheck({
    current,
    fetchIndex: () => fetch('/', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.text() : '')),
  });
  const onVisible = () => {
    if (doc.visibilityState === 'visible') void check();
  };
  win.addEventListener('vite:preloadError', onPreloadError);
  doc.addEventListener('visibilitychange', onVisible);
  const timer = win.setInterval(onVisible, ENTRY_TICK_MS);
  return () => {
    win.removeEventListener('vite:preloadError', onPreloadError);
    doc.removeEventListener('visibilitychange', onVisible);
    win.clearInterval(timer);
  };
}
