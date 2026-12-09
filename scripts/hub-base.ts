// 운영 검증 스크립트가 부를 허브 주소의 스킴 — 허브 CA 가 있으면 https 먼저 · 평문 허브면 http(2026-11-12 · 리포트 #2211 03 절).
//
// 왜: 허브가 HTTPS 가 된 뒤(10-20 · src/util/hub-tls.ts — 같은 포트에서 HTTPS · 평문으로 오면 안내 426)에도 bench-endpoints ·
//   verify-live-reports · verify-search-deployed 의 기본 주소가 http 라, 라이브에서는 평문 안내(426)를 쟀다 — bench 는 상태를 안 봐 그
//   지연이 🟢 로 나왔다(src/api/CLAUDE.md 가 이 bench 를 다시 잴 정본 명령으로 둔다).
// 규칙 = scripts/held-locks.sh · deploy-live.sh 와 같다: 인증서 자리(HUB_TLS_DIR › HUB_DATA_DIR/tls › 저장소 옆 mcphub-tls —
//   src/util/data-dir.ts)에 ca.pem 이 있으면 이 프로세스가 그 CA 를 믿게 하고(tls.setDefaultCACertificates · Node 24.5+ — fetch 도 따른다)
//   https 로 먼저 묻는다. **TLS 악수 실패(평문 HTTP 허브 — HTTPS 전환 전)일 때만** http 로 · 인증서 실패면 http 로 내려가지 않고 멈춘다
//   (HTTPS 허브의 평문 갈래가 주는 426 안내를 "닿음"으로 읽지 않게) · 연결 거부 · 시간 초과도 멈춘다. CA 가 없으면 http(예전 그대로).
//   주소를 env 로 밝히면 그대로 쓴다(https 면 CA 는 믿게 한다 — hubBase 의 explicit).
// 시험 = test/hub-base.test.ts(진짜 HTTPS 이중 포트 허브 · 평문 허브 · 다른 CA · 없는 CA).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import tls from 'node:tls';
import { hubTlsDir } from '../src/util/data-dir';

/** 시험 · 사람이 알아볼 까닭이 든 실패 — 스크립트는 이것을 받으면 한 줄 찍고 끝낸다 */
export class HubBaseError extends Error {}

let trusted: string | null = null;
/** 허브 CA(ca.pem)를 이 프로세스의 TLS 기본 신뢰 목록에 더한다 — 그 파일 자리 · 없으면 null(한 번만 더한다) */
export function trustHubCa(env: NodeJS.ProcessEnv = process.env): string | null {
  const pem = join(hubTlsDir(env), 'ca.pem');
  if (!existsSync(pem)) return null;
  if (trusted !== pem) {
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(pem, 'utf8')]);
    trusted = pem;
  }
  return pem;
}

const causeCode = (e: unknown): string => {
  const c = (e as { cause?: { code?: unknown } } | null)?.cause;
  return typeof c?.code === 'string' ? c.code : String((e as { name?: string } | null)?.name ?? '');
};
/** 평문 HTTP 서버에 TLS 로 말을 걸면 나는 것 — 이때만 http 로 내려간다(held-locks 의 curl 35 와 같은 자리) */
const NOT_TLS = new Set(['ERR_SSL_WRONG_VERSION_NUMBER', 'EPROTO', 'ERR_SSL_PACKET_LENGTH_TOO_LONG', 'ERR_SSL_HTTP_REQUEST']);

/**
 * 127.0.0.1:<port> 허브의 스킴 — CA 가 있으면 https://…/health 로 물어 본다(상태 코드는 따지지 않는다 — TLS 로 말이 통하면 https).
 * 못 정하면 HubBaseError(인증서 실패 · 연결 거부 · 시간 초과).
 */
export async function hubScheme(
  port: number,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ scheme: 'https' | 'http'; why: string }> {
  const ca = trustHubCa(env);
  if (!ca) return { scheme: 'http', why: '허브 CA 없음(평문 허브)' };
  try {
    const r = await fetch(`https://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) });
    await r.arrayBuffer();
    return { scheme: 'https', why: `허브 CA ${ca}` };
  } catch (e) {
    const code = causeCode(e);
    if (NOT_TLS.has(code)) return { scheme: 'http', why: `TLS 악수 실패(${code}) — 평문 HTTP 허브` };
    if (code === 'ECONNREFUSED') throw new HubBaseError(`127.0.0.1:${port} 에 아무도 없다(연결 거부) — 허브가 떠 있어야 한다`);
    if (code === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT')
      throw new HubBaseError(`127.0.0.1:${port} 가 5초 안에 답하지 않았다`);
    throw new HubBaseError(
      `127.0.0.1:${port} 인증서 확인 실패(${code || String(e)}) — CA(${ca})가 허브 인증서와 다르다 · http 로 내려가지 않는다(평문 안내 426 을 잴 뿐이다)`,
    );
  }
}

/** 스크립트의 기본 주소 — explicit(env 로 준 주소)이 있으면 그것(https 면 CA 를 믿게) · 없으면 hubScheme(port) 의 스킴으로 127.0.0.1 */
export async function hubBase(
  port: number,
  explicit: string | undefined,
  path = '',
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  if (explicit) {
    if (explicit.startsWith('https:')) trustHubCa(env);
    return explicit;
  }
  const { scheme } = await hubScheme(port, env);
  return `${scheme}://127.0.0.1:${port}${path}`;
}
