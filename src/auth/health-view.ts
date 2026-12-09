// /health 를 다 보여 줘도 되나 — 판정 한 곳(G6 · 10-30 C1 · 사람 로그인 1단계). 4001(REST · src/api/routes/misc.ts)과 4000(MCP · src/mcp/health.ts)이
// 같은 함수를 쓴다(리포트 #2211 인증-1 · 11-14 소유자 결정 "줄이기" — 그 전엔 4001 만 줄였고 4000 은 누구에게나 commit · dirty · boot · uptime ·
// 툴 목록 · 에이전트 수를 줬다 · 설계 G6 "LAN /health = 상태만" 에 포트 예외는 없다).
// 관문이 켜진 허브(로그인 모드가 off 가 아니고 계정이 있다)에서 LAN 은 상태만(`status` · `tls` — 설정 스크립트 `--check` 가 `"tls":true` 를 본다 ·
// 맥이 LAN 에서 읽는다) · 허브 PC 직접(배포 · held-locks · 예행 기동 · 운영 스크립트) · 로그인 세션(대시보드)이면 전부. 관문이 꺼진 동안(루프백
// 전용 · 계정 0개)은 지금과 같다(D3).
import { hubPcDirect } from './hub-pc';
import { sessionOf, type LoginMode } from './mode';
import { accountCount } from './users';

type Req = Parameters<typeof hubPcDirect>[0] & { url?: string };

export function fullHealth(req: Req, mode: LoginMode): boolean {
  if (mode === 'off' || hubPcDirect(req)) return true;
  if (accountCount() === 0) return true;
  return mode === 'session' && sessionOf(req) !== null;
}
