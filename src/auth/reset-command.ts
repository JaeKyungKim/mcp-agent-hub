// 다시 정하기 명령의 글 한 곳(12-02 · 꾸러미로 깐 허브의 안내가 꾸러미에 없는 명령 `npx tsx scripts/auth-reset.ts` 를 가리키던 것 —
// 꾸러미엔 scripts/ · tsx 가 없고 같은 일을 묶은 도구 `tools/auth-reset.cjs` 가 한다 · 실기기 ④ 뒤 소유자 "네, 고침").
// 꾸러미(IN_PACKAGE — 꾸러미를 묶을 때만 참) = 꾸러미 폴더의 묶은 도구 · 그 밖(tsx · 실행 폴더의 묶은 판) = 저장소 스크립트(옛 글 그대로 — 바이트까지).
// 읽는 곳: help-login(ko · en) 8 절 · setup(ko · en) 등록 닫힘 · 경합 글 · log-events auth.box_unreadable · scripts/auth-reset.ts 사용법 줄.
// ⛔ 명령 글자를 다른 파일에 다시 적지 마라 — test/reset-command.test.ts 가 src · scripts/auth-reset.ts 의 코드 줄을 훑는다.
import { IN_PACKAGE } from '../util/package-mode';

export interface ResetText {
  /** 명령 앞부분(인자 없이) */
  cmd: string;
  /** "<여기>에서 아래 줄" 의 자리 — ko */
  folderKo: string;
  /** "in <여기>" — en */
  folderEn: string;
  /** "<여기> <code>명령</code>" — ko 한 줄 안내 */
  atKo: string;
  /** "… <여기>" — en 한 줄 안내 */
  atEn: string;
}

export function resetText(inPackage: boolean = IN_PACKAGE): ResetText {
  return inPackage
    ? { cmd: 'node tools/auth-reset.cjs', folderKo: '꾸러미 폴더', folderEn: 'the package folder', atKo: '허브 PC 의 꾸러미 폴더에서', atEn: 'in the package folder on the hub PC' }
    : { cmd: 'npx tsx scripts/auth-reset.ts', folderKo: '저장소 폴더', folderEn: 'the repository folder', atKo: '허브 PC 에서', atEn: 'on the hub PC' };
}

/** 이 프로세스의 글(꾸러미인지는 묶을 때 정해진다) */
export const RESET: ResetText = resetText();
