// 2a-1 첫 기기 승인 코드(P3 · docs/DESIGN-auth-2a-1.md 5 절) — 승인된 브라우저가 0 인 사람(배포 직후 · 모두 회수한 뒤)이 MCP 로그인 승인 화면에서
// 새 브라우저를 기기로 넣는 길. 번호 맞추기는 "다른 승인된 기기의 대시보드"가 있어야 하는데 그것이 0 이라 — 대신 허브 PC 키 폴더의 이 파일.
//
// 결 = 첫 등록 코드(src/auth/setup-code.ts)와 같다(src/auth/one-time-code.ts): 기동 때 새로 · 한 번 쓰면 새로 · 틀린 5번이면 새로.
// 다른 점: 쓴 뒤 지우지 않고 새로 쓴다 — 기기를 모두 회수하면 허브를 다시 띄우지 않아도 다시 쓸 수 있게(승인된 기기가 있는 동안은 화면에 칸이 없다).
// ⛔ 코드를 로그에 싣지 않는다 — 기동 줄엔 파일 자리만 · 루프백 허브(시험 · 격리)는 키 폴더를 건드리지 않는다(라이브와 같은 자리일 수 있다).
import { oneTimeCode, type OneTimeCodeCheck } from '../one-time-code';
import type { LoginMode } from '../mode';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';

export const DEVICE_CODE_FILE = 'device-code.txt';
export const DEVICE_CODE_MAX_FAILS = 5;

const CODE = oneTimeCode(DEVICE_CODE_FILE, DEVICE_CODE_MAX_FAILS);

export const deviceCodePath = (env: NodeJS.ProcessEnv = process.env): string => CODE.path(env);
export const rotateDeviceCode = (env: NodeJS.ProcessEnv = process.env): string => CODE.rotate(env);
export const checkDeviceCode = (presented: unknown, env: NodeJS.ProcessEnv = process.env): OneTimeCodeCheck => CODE.check(presented, env);

/** 허브 기동 때(REST 쪽 · 로그인 모드 session 일 때만) — 새 코드 · 파일 자리만 로그 */
export function prepareDeviceCode(mode: LoginMode, env: NodeJS.ProcessEnv = process.env): void {
  if (mode !== 'session') return;
  log(EV.auth.deviceCodeReady, { file: rotateDeviceCode(env) });
}
