// 첫 등록 일회용 코드(10-30 C1 · docs/DESIGN-hub-auth.md 0-3) — 허브 PC 의 터널 · 포트 전달 너머에서 온 "표시 없는 루프백"이 첫 계정을
// 만들지 못하게, 등록 화면은 **키 폴더의 파일에 적힌 코드**를 넣어야 열린다(그 파일을 읽을 수 있는 쪽 = 허브 PC 안뿐).
//
// 정본 = 파일 `setup-code.txt`(키 폴더 · 이 사용자만) — 허브 메모리가 아니다: 다시 정하기 명령(scripts/auth-reset.ts · 다른 프로세스)도
// 같은 파일에 새 코드를 쓰고, 허브는 확인할 때마다 파일을 읽는다. 만들기 · 대조 · 틀린 5번이면 새로 = src/auth/one-time-code.ts(첫 기기 코드와 같은 결).
//  • 허브 기동 때: 등록이 열려 있으면(계정 0개 · 다시 정하기 상태) 새 코드 · 닫혀 있으면 파일을 지운다(재기동마다 새로).
//  • 한 번 쓰면 끝(등록이 끝나면 지운다) · 틀린 코드가 5번이면 새 코드로 바꾼다(허브 PC 직접은 늦춤이 면제라 — 터널 너머의 맞히기를 막는다).
// ⛔ 코드를 로그에 싣지 않는다 — 기동 줄에는 파일 자리만(로그는 리포트 · 메시지로 옮겨지기 쉽다).
import { oneTimeCode, type OneTimeCodeCheck } from './one-time-code';

export const SETUP_CODE_FILE = 'setup-code.txt';
/** 틀린 코드가 이만큼이면 새 코드 */
export const SETUP_CODE_MAX_FAILS = 5;

const CODE = oneTimeCode(SETUP_CODE_FILE, SETUP_CODE_MAX_FAILS);

export type SetupCodeCheck = OneTimeCodeCheck;

export const setupCodePath = (env: NodeJS.ProcessEnv = process.env): string => CODE.path(env);
/** 새 코드를 파일에 쓴다(덮어쓴다) — 코드는 돌려주지 않는다(부른 쪽이 로그에 싣지 않게) */
export const rotateSetupCode = (env: NodeJS.ProcessEnv = process.env): string => CODE.rotate(env);
export const clearSetupCode = (env: NodeJS.ProcessEnv = process.env): void => CODE.clear(env);
/** 넣은 코드가 맞나 — 틀리면 세고, 5번이면 새 코드로 바꾼다(rotated) · 파일이 없으면 missing */
export const checkSetupCode = (presented: unknown, env: NodeJS.ProcessEnv = process.env): SetupCodeCheck => CODE.check(presented, env);
