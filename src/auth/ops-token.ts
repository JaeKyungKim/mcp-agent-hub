// 운영 토큰(10-30 C1 · docs/DESIGN-hub-auth.md 0-3) — 허브 PC 의 운영 스크립트가 세션 줄 REST 를 부르는 길.
//
// 왜: "루프백 + 프록시 표시 없음"만으로는 허브 PC 로 믿지 않는다(터널 · 포트 전달 하나면 바깥이 그 꼴) → 로그인 없이 루프백으로 받는 것은
// 읽기 몇 개(/health 전체 · GET /machines — held-locks · 배포 · 예행 기동)만 · 그 밖은 키 폴더의 이 파일을 읽어 머리로 낸다(그 파일을 읽을
// 수 있는 쪽 = 허브 PC 의 그 사용자뿐). 관문(src/auth/gate.ts)은 **허브 PC 직접 + 맞는 머리** 둘 다일 때 세션 대신 통과시킨다.
// 정본 = 파일 `ops-token.txt`(키 폴더) · 허브가 기동 때 새로 쓴다(로그인 모드가 off 가 아니면) · 확인할 때마다 파일을 읽는다.
// 쓰는 스크립트 = scripts/verify-live-reports.ts · verify-search-deployed.ts · bench-endpoints.ts(`opsFetch`) · 앞 둘의 `/mcp` 는 `opsMcpHeaders`(Bearer).
// ⛔ 토큰을 로그 · 출력 · 명령 줄에 싣지 않는다.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readKeyFile, writeKeyFile } from './key-folder';

export const OPS_TOKEN_FILE = 'ops-token.txt';
export const OPS_HEADER = 'x-hub-ops-token';

/** 새 토큰을 파일에 쓴다 — 파일 자리를 돌려준다(토큰은 안 돌려준다) */
export function rotateOpsToken(env: NodeJS.ProcessEnv = process.env): string {
  return writeKeyFile(OPS_TOKEN_FILE, randomBytes(32).toString('base64url') + '\n', env);
}

function current(env: NodeJS.ProcessEnv): string | null {
  const raw = readKeyFile(OPS_TOKEN_FILE, env);
  const t = raw?.toString('utf8').trim();
  return t ? t : null;
}

export function opsTokenOk(presented: unknown, env: NodeJS.ProcessEnv = process.env): boolean {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  const want = current(env);
  if (!want) return false;
  const a = Buffer.from(presented);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 스크립트용 — 파일이 있으면 그 머리 · 없으면 빈 것(로그인이 꺼진 허브 · 계정 0개면 머리 없이도 된다) */
export function opsHeaders(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const t = current(env);
  return t ? { [OPS_HEADER]: t } : {};
}

/**
 * 스크립트용 `/mcp`(4000) 머리 — 파일이 있으면 `Authorization: Bearer <운영 토큰>`(2a-1 ⑥ · mcp-gate.ts 가 허브 PC 직접일 때만 받는다) · 없으면 빈 것.
 * 사람 로그인 2a-3(리포트 #2484) 뒤 로그인 모드 허브는 머리 없는 `/mcp` 를 401 로 막는다 — 허브 PC 의 운영 스크립트가 `/mcp` 를 부르면 이 머리를 싣는다
 * (REST 세션 줄은 opsFetch 의 x-hub-ops-token · 4000 은 Bearer — 문마다 받는 자리가 다르다 · test/auth-ops.test.ts 가 스크립트 소스를 본다).
 */
export function opsMcpHeaders(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const t = current(env);
  return t ? { authorization: `Bearer ${t}` } : {};
}

/** 스크립트용 fetch — 운영 토큰 머리를 얹는다(허브 PC 의 루프백 주소로 부를 때만 듣는다) */
export function opsFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(opsHeaders())) headers.set(k, v);
  return fetch(url, { ...init, headers });
}
