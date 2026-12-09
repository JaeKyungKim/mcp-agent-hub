import type { FastifyInstance } from 'fastify';
import { TOOL_MANIFEST, toolManifestFor } from '../../tools/manifest';
import { requestLang } from '../req-lang';
import { BUILD } from '../../util/build-info';
import { hubIndex } from '../hub-index';
import { currentTlsSan, hubScheme, hubTls, nearestTlsExpiry, type HubTls } from '../../util/hub-tls';
import { log, errorMessage } from '../../util/log';
import { EV } from '../../util/log-events';
import type { LoginMode } from '../../auth/mode';
// /health 를 다 보여 줘도 되나(G6) — 판정 한 곳 = src/auth/health-view.ts(4000 MCP /health 도 같은 함수 · 리포트 #2211 인증-1)
import { fullHealth } from '../../auth/health-view';
import { tr } from '../../i18n';

export function registerMiscRoutes(app: FastifyInstance, portApi: number, mode: LoginMode = 'off') {
  // ─── GET / ──────────────────────────────────────────────
  // 루트 색인 — curl 로 허브를 더듬는 에이전트가 처음 닿는 자리(src/api/hub-index.ts). MCP 포트도 같은 내용.
  app.get('/', async (req) => hubIndex(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`));

  // ─── GET /tools ─────────────────────────────────────────
  // MCP tool manifest (name, title, description, zod-derived params) for the Web UI.
  // Source of truth = registerXxx() calls — no separate hardcoded list.
  // 글 = 요청 언어(Tools 탭 · 다국어 2단계 — 대시보드가 고른 언어를 Accept-Language 로 보낸다 · 영어 = src/i18n/tools 의 덧씌우기 표)
  app.get('/tools', async (req) => {
    const tools = toolManifestFor(requestLang(req));
    return { count: tools.length, tools };
  });

  // ─── GET /tls/ca.pem · GET /tls/ca.crl ─────────────────
  // 허브 CA(공개 · 클라이언트가 NODE_EXTRA_CA_CERTS 로 믿는 것)와 폐기 목록(DER) — src/util/hub-tls.ts. HTTPS 로 떴을 때만(아니면 404).
  // 처음 받는 머신은 평문 갈래(src/api/plain-guide.ts)에서 같은 파일을 받는다(서버 인증서의 폐기 목록 주소도 그쪽 — http).
  app.get('/tls/ca.pem', async (_req, reply) => {
    const t = hubTls();
    if (!t) {
      reply.status(404);
      return { error: 'no_tls', message: tr`이 허브는 HTTPS 로 뜨지 않았다(인증서 없음)` };
    }
    reply.header('content-type', 'application/x-pem-file');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-hub-ca-sha256', t.fingerprint256);
    return t.ca;
  });
  app.get('/tls/ca.crl', async (_req, reply) => {
    const t = hubTls();
    if (!t?.crl) {
      reply.status(404);
      return { error: 'no_crl', message: tr`폐기 목록이 없다` };
    }
    reply.header('content-type', 'application/pkix-crl');
    return t.crl;
  });

  // ─── GET /health ────────────────────────────────────────
  // ⚠️ `commit`·`dirty`는 **기동 시 1회** 계산된 값이다(요청마다 git을 돌리지 않는다).
  //    모르면 null — 추측해 채우지 않는다. `dirty`가 없으면 해시만으로는 거짓말이 가능하다
  //    (워킹트리를 고치고 커밋 없이 재시작하면 해시는 X인데 코드는 X가 아니다).
  app.get('/health', async (req) => {
    if (!fullHealth(req, mode)) return { status: 'ok', tls: hubScheme() === 'https' };
    return restHealthBody(portApi);
  });
}

/**
 * /health 전부(허브 PC 직접 · 로그인 세션일 때의 몸) — 관리 탭 운영 카드(src/admin/ops.ts)도 이 함수를 부른다(같은 값 · 기획 #2411 C).
 * 칸 · 순서는 예전 그대로(test/hub-tls.test.ts ⑧).
 */
export function restHealthBody(portApi: number) {
  const t = hubTls();
  return {
    status: 'ok',
    port: portApi,
    commit: BUILD.commit,
    dirty: BUILD.dirty,
    started_at: BUILD.startedAt,
    // 묶은 판(bundle)으로 떴나 tsx 로 떴나 — 배포가 기동 단축이 실렸는지 본다(src/boot/live-bundle.cjs)
    boot: BUILD.boot,
    tools: TOOL_MANIFEST.length,
    // 이 포트가 HTTPS 로 떴나(src/util/hub-tls.ts) — 배포 스크립트 · 클라이언트 점검이 본다
    tls: hubScheme() === 'https',
    // package.json(모르면 null · 10-29) — 판을 가르는 것은 commit · 옛 칸 순서를 지키려고 뒤에(test/hub-tls.test.ts ⑧)
    version: BUILD.version,
    // HTTPS 일 때만 — 서버 인증서 · CA · 폐기 목록 중 가장 가까운 만료(src/util/hub-tls.ts). 시계 · 파일을 읽는 칸이라
    // 변경 토큰을 걸지 않는다(src/api/CLAUDE.md) — 본문 해시 ETag 는 남은 날이 바뀌면 같이 바뀐다.
    ...(t ? tlsExpiryField(t) : {}),
    // HTTPS · LAN 일 때만 — 다른 PC 가 붙을 이 PC 의 주소가 서버 인증서 SAN 에 있나(기동 · 10분마다 잰 값 · src/util/hub-tls.ts) ·
    // 설치 내비게이터 14 · 15 가 읽는다. 루프백 받기 · 주소를 못 잼 = 칸 없음.
    ...(t && currentTlsSan() ? { tls_san: currentTlsSan() } : {}),
  };
}

// 만료 칸을 못 만들면(해석 못 하는 인증서) 칸만 뺀다 — /health 는 배포 확인 고리라 500 이면 배포가 종료 4 로 멈춘다. 로그는 한 번.
let tlsExpiryFailLogged = false;
function tlsExpiryField(t: HubTls): { tls_expiry?: ReturnType<typeof nearestTlsExpiry> } {
  try {
    return { tls_expiry: nearestTlsExpiry(t) };
  } catch (e) {
    if (!tlsExpiryFailLogged) {
      tlsExpiryFailLogged = true;
      log(EV.tls.healthExpirySkipped, { message: errorMessage(e) });
    }
    return {};
  }
}
