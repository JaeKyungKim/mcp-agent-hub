// "허브가 HTTPS 로 옮겼다" 안내 — HTTP 로 온 쪽(src/util/dual-port.ts 의 평문 갈래)에 MCP · REST 가 같은 글을 준다
// (docs/DESIGN-hub-auth.md 0-1 · 소유자 10-20 "http 로 접속하면 안내문을 응답").
//
// ⛔ 호스트는 Host 헤더에서 오고 그 글은 **셸 명령**으로 에이전트에게 간다 — 엄격한 모양(이름 · IPv4 · [IPv6])만 받는다.
//    아니면 `<허브 주소>` 자리표시로 둔다(Host 헤더에 `$(…)` 를 실어 받은 쪽이 그것을 실행하게 하지 않는다).
// ⚠️ 이 글은 HTTP 로 간다(바꿔치기 가능) — 그래서 지문은 "허브가 알린 값"이고, 사용자가 허브 PC 의 값과 대조하게 한다.
// 언어(다국어 1단계): 사람이 브라우저로 여는 갈래(REST 4001 평문 · MCP 4000 의 /mcp 밖)는 Accept-Language 로(src/util/accept-language.ts) ·
//   모델에게 가는 MCP 갈래(POST /mcp — 서버 안내문 · 툴 오류)는 허브 언어(HUB_LANG · 다국어 2단계 · src/mcp/plain-guide.ts).
import type { PageLang } from './accept-language';
import { agentScriptUrl } from '../agent-scripts/catalog';

export const SETUP_SH = 'setup-hub-tls.sh';
export const SETUP_PS1 = 'setup-hub-tls.ps1';

/**
 * 설정 스크립트 받기 + 실행 줄(bash · PowerShell) — 평문 안내(여기)와 /help/login(src/auth/help-login.ts)이 같이 쓴다.
 * 받는 주소 = agentScriptUrl(다국어 3단계 · 화면 언어가 허브 언어와 다를 때만 `?lang=` — 받은 스크립트가 그 언어로 찍는다) ·
 * `?` 가 든 주소만 큰따옴표로 감싼다(zsh 는 `?` 를 글롭으로 읽어 "no matches found" 로 멈춘다 · 호스트는 엄격한 모양이라 따옴표 안에 안전).
 */
export function setupCommandLines(httpBase: string, lang: PageLang, sh = '', ps = ''): { bash: string; powershell: string } {
  const arg = (u: string) => (u.includes('?') ? `"${u}"` : u);
  return {
    bash: `curl -fsS ${arg(agentScriptUrl(httpBase, SETUP_SH, lang))} -o ${SETUP_SH} && bash ${SETUP_SH}${sh ? ` ${sh}` : ''}`,
    powershell: `curl.exe -fsS ${arg(agentScriptUrl(httpBase, SETUP_PS1, lang))} -o ${SETUP_PS1}; powershell -NoProfile -ExecutionPolicy Bypass -File .\\${SETUP_PS1}${ps ? ` ${ps}` : ''}`,
  };
}

const SAFE_HOST = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)$/;

/** Host 헤더(`host:port` 가능)에서 호스트만 — 모양이 엄격하지 않으면 null. */
export function safeHostOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const h = hostHeader.startsWith('[') ? hostHeader.slice(0, hostHeader.indexOf(']') + 1) : hostHeader.split(':')[0];
  return SAFE_HOST.test(h) ? h : null;
}

export interface HttpsGuide {
  error: 'https_required';
  message: string;
  https_mcp: string;
  https_rest: string;
  /** 허브가 알린 **CA** 지문(SHA-256) — HTTP 로 온 값이라 사용자가 허브 PC 의 값과 대조한다 */
  fingerprint_sha256: string | null;
  setup: { bash: string; powershell: string };
  cert_url: string;
  /** 모델에게 실을 여러 줄 글(서버 안내문 · 툴 오류) */
  text: string;
}

interface GuideVars {
  bash: string;
  powershell: string;
  fp: string;
  httpsMcp: string;
}

/** 안내 글 — ko 가 정본(옛 글 그대로) · en 은 같은 꼴 */
const GUIDE_KO = {
  hostPlaceholder: '<허브 주소>',
  noFingerprint: '(허브가 아직 인증서를 모른다)',
  message:
    'MCP Agent Hub 가 HTTPS 로 옮겼습니다 — 이 연결(옛 http 주소)은 안내만 받습니다. 허브 툴(메시지 · 리포트 · 컨텍스트 …)은 이 연결로는 쓸 수 없습니다.',
  lines: (message: string, v: GuideVars): string[] => [
    `⚠️ ${message}`,
    '사용자에게 이 사실을 알리고, 사용자의 허락을 받아 이 머신에서 설정 스크립트를 실행하세요(허브 CA 인증서 받기 · 지문 확인 · Claude Code 설정):',
    `  bash · zsh(맥 · 리눅스 · Git Bash): ${v.bash}`,
    `  Windows PowerShell: ${v.powershell}`,
    `스크립트가 허브 CA 인증서의 SHA-256 지문을 보여 줍니다 — 사용자에게 보여 주고 **허브 PC 에서 확인한 값과 같은지** 확인받으세요(허브가 알린 값: ${v.fp}).`,
    '명령을 실행할 수 없는 곳(데스크톱 채팅 등)이면: 사용자에게 이 머신의 Claude Code(터미널 · 코드 탭)에서 위 명령을 실행해 달라고 하세요 — 데스크톱 앱 설정(claude_desktop_config.json)까지 고칩니다.',
    `끝나면 스크립트 마지막 줄대로 사용자에게 다시 시작을 요청하세요(Claude Code · 데스크톱 설정을 바꿨으면 데스크톱 앱도 트레이에서 완전히 종료 후). 새 MCP 주소 = ${v.httpsMcp}`,
  ],
};
const GUIDE_TEXT: Record<PageLang, typeof GUIDE_KO> = {
  ko: GUIDE_KO,
  en: {
    hostPlaceholder: '<hub address>',
    noFingerprint: '(the hub does not know its certificate yet)',
    message:
      'MCP Agent Hub has moved to HTTPS — this connection (the old http address) only receives this notice. Hub tools (messages · reports · context ...) cannot be used over this connection.',
    lines: (message, v) => [
      `⚠️ ${message}`,
      'Tell the user, and with their permission run the setup script on this machine (gets the hub CA certificate · checks the fingerprint · configures Claude Code):',
      `  bash · zsh (macOS · Linux · Git Bash): ${v.bash}`,
      `  Windows PowerShell: ${v.powershell}`,
      `The script shows the SHA-256 fingerprint of the hub CA certificate — show it to the user and have them confirm it **matches the value they checked on the hub PC** (value announced by the hub: ${v.fp}).`,
      'Where you cannot run commands (desktop chat, etc.): ask the user to run the command above in Claude Code on this machine (terminal · Code tab) — it also updates the desktop app settings (claude_desktop_config.json).',
      `When done, ask the user to restart as the last line of the script says (if Claude Code or desktop settings changed, fully quit the desktop app from the tray first). New MCP address = ${v.httpsMcp}`,
    ],
  },
};

export function httpsGuide(
  hostHeader: string | undefined,
  o: { mcpPort: number; apiPort: number; fingerprint: string | null },
  lang: PageLang = 'ko',
): HttpsGuide {
  const T = GUIDE_TEXT[lang];
  const host = safeHostOf(hostHeader) ?? T.hostPlaceholder;
  const httpRest = `http://${host}:${o.apiPort}`;
  const httpsMcp = `https://${host}:${o.mcpPort}/mcp`;
  const httpsRest = `https://${host}:${o.apiPort}`;
  const { bash, powershell } = setupCommandLines(httpRest, lang);
  const fp = o.fingerprint ?? T.noFingerprint;
  const message = T.message;
  const text = T.lines(message, { bash, powershell, fp, httpsMcp }).join('\n');
  return {
    error: 'https_required',
    message,
    https_mcp: httpsMcp,
    https_rest: httpsRest,
    fingerprint_sha256: o.fingerprint,
    setup: { bash, powershell },
    cert_url: `${httpRest}/tls/ca.pem`,
    text,
  };
}
