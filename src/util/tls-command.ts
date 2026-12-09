// 인증서 만들기 명령의 글 한 곳(12-02 · 꾸러미로 깐 허브의 HTTPS 안내 · 인증서 경고가 꾸러미에 없는 `npx tsx scripts/make-hub-tls.ts` 와
// 배포 명령(deploy-live.sh)을 가리키던 것 — 꾸러미엔 scripts/ · tsx · 배포가 없고 같은 일을 묶은 도구 `tools/make-hub-tls.cjs` 와
// `node install.cjs --relaunch` 가 한다 · 인계 #1425 남은 것 · 소유자 "네, 6번 고침"). 꼴 = src/auth/reset-command.ts 와 같다.
// 꾸러미(IN_PACKAGE — 꾸러미를 묶을 때만 참) = 꾸러미 폴더의 묶은 도구 · 그 밖(tsx · 실행 폴더의 묶은 판) = 저장소 스크립트(옛 글 그대로 — 바이트까지).
// 읽는 곳: auth gate(https_required) · login httpsRequired(ko · en) · setup HTTPS 글(ko · en) · help-login(ko · en) 머리 ·
//   util/hub-tls 기동 줄 · 반쪽 설정 · 짝 안 맞음 · 만료 경고 · /auth/me 의 tlsCmd(대시보드 AuthGate · SetupBanner · 시작하기 ①).
// ⛔ 명령 글자를 다른 파일에 다시 적지 마라 — test/tls-command.test.ts 가 src · hub-ui/src 의 코드 줄을 훑는다
//   (hub-ui 는 tlsCmd 를 안 주는 옛 허브 대비 기본값 한 곳 = hub-ui/src/auth/authClient.ts).
import { IN_PACKAGE } from './package-mode';

export interface TlsCmdText {
  /** 도구 자리(실행기 없이) — "(<여기> --renew-server)" 꼴 */
  script: string;
  /** 명령 앞부분(인자 없이) */
  cmd: string;
  /** 새 인증서를 읽히는 단계 — 허브는 기동 때만 읽는다(한국어 로그 줄) */
  reload: string;
}

export function tlsCmdText(inPackage: boolean = IN_PACKAGE): TlsCmdText {
  return inPackage
    ? { script: 'tools/make-hub-tls.cjs', cmd: 'node tools/make-hub-tls.cjs', reload: '꾸러미 폴더에서 node install.cjs --relaunch · 대시보드도 같이 다시 뜬다' }
    : { script: 'scripts/make-hub-tls.ts', cmd: 'npx tsx scripts/make-hub-tls.ts', reload: 'bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기' };
}

/** 이 프로세스의 글(꾸러미인지는 묶을 때 정해진다) */
export const TLS_CMD: TlsCmdText = tlsCmdText();
