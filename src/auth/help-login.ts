// 2a-1 ⑦ 로그인 안내 페이지 `GET /help/login`(4001 열린 줄 · 정적 HTML · 스크립트 0 · docs/DESIGN-auth-2a-1.md 9 절 · 2a 2-6).
// 머신 종류마다 첫 로그인 · 다시 로그인 · 짝짓기 · 브라우저 CA 신뢰 · 지문 대조 · 문제가 생기면(낡은 등록 I14 · 거절 · 시간 초과 · 다른 주소) ·
// 붙여 넣기 대안(K7). 명령 줄의 허브 주소는 이 요청의 Host(엄격한 모양만 — src/util/https-guide.ts safeHostOf · 아니면 자리표시)로 채운다.
// 승인 화면(4000)의 "모르는 등록" 안내 · 설정 스크립트 끝 줄 · 대시보드 MCP 로그인 칸 · 서버 안내문이 이 주소를 가리킨다.
// ⛔ 비밀은 없다 — 지문(공개)과 명령 줄뿐. 이 페이지도 같은 연결로 왔으니 지문은 "허브가 알린 값"이다(허브 PC 의 값과 견준다).
// 언어(다국어 1단계): Accept-Language 로 고른다(src/util/accept-language.ts · 헤더 없음 = 한국어) — 영어 판 = ./help-login-en.ts(같은 머리 · 명령 줄).
import { safeHostOf, setupCommandLines } from '../util/https-guide';
import type { PageLang } from '../util/accept-language';
import { hubApiPort } from '../util/ports';
import type { LoginMode } from './mode';
import { SETUP_CODE_FILE } from './setup-code';
import { RESET } from './reset-command';
import { TLS_CMD } from '../util/tls-command';
import { helpLoginHtmlEn } from './help-login-en';
import { KNOWN_CLIENT_NAMES } from './oauth/client-names';

export const HELP_LOGIN_PATH = '/help/login';

/**
 * 1 절 데스크톱 채팅 줄이 부르는 대시보드 줄 이름 = 알려진 다리 표 한 곳(oauth/client-names.ts — 대시보드 사전 · 경고판 · 허용 화면도 그 글) ·
 * 영어 판도 이것을 받는다. 11-14 후속 ③: 옛 글은 등록 이름 "MCP CLI Proxy" 를 박아 11-14 대시보드(알아볼 이름 + 자기신고 이름)와 갈라졌다.
 * 표의 키는 'mcp-remote' 하나뿐인 꼴(KnownClientName.key)이라 늘 있다 — 빠지면 test/help-login.test.ts 가 빨개진다.
 */
const HELP_BRIDGE = KNOWN_CLIENT_NAMES.find((k) => k.key === 'mcp-remote')!;

export const HELP_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  vary: 'Accept-Language',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 4000 쪽 화면(승인 화면 · 모르는 등록 안내)에서 이 페이지로 — 같은 호스트 · REST 포트 */
export function helpLoginUrl(origin: string, apiPort = hubApiPort()): string | null {
  try {
    const u = new URL(origin);
    u.port = String(apiPort);
    u.pathname = HELP_LOGIN_PATH;
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

export interface HelpLoginInput {
  hostHeader: string | undefined;
  apiPort: number;
  fingerprint: string | null;
  mode: LoginMode;
  /** 화면 언어(Accept-Language · 없으면 한국어) */
  lang?: PageLang;
}

/** 명령 줄의 허브 주소 자리표시 — Host 머리가 엄격한 모양이 아닐 때 */
const HOST_PLACEHOLDER: Record<PageLang, string> = { ko: '<허브 주소>', en: '<hub address>' };

/** 설정 스크립트 받기 + 실행 줄(bash · PowerShell) — 옛 http 주소로 받는다(인증서가 아직 없는 머신도 · 스크립트가 지문을 대조한다) */
export function setupCommands(hostHeader: string | undefined, apiPort: number, sh: string, ps: string, lang: PageLang = 'ko'): { bash: string; powershell: string } {
  const host = safeHostOf(hostHeader) ?? HOST_PLACEHOLDER[lang];
  // 받는 주소에 화면 언어(허브 언어와 다를 때만 ?lang= · 다국어 3단계) — 평문 안내와 같은 줄(src/util/https-guide.ts setupCommandLines)
  return setupCommandLines(`http://${host}:${apiPort}`, lang, sh, ps);
}

const cmd = (c: { bash: string; powershell: string }) =>
  `<p class="k">맥 · 리눅스 · Git Bash</p><pre>${esc(c.bash)}</pre><p class="k">Windows PowerShell</p><pre>${esc(c.powershell)}</pre>`;

/** 두 언어 판이 같이 쓰는 모양 */
export const HELP_STYLE = `<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#1d232b;background:#f7f8fa}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:1.8rem;border-bottom:1px solid #d5dae1;padding-bottom:.2rem}pre{background:#fff;border:1px solid #d5dae1;border-radius:6px;padding:.5rem;overflow-x:auto;white-space:pre-wrap;word-break:break-all}
code,pre{font-family:ui-monospace,Consolas,monospace;font-size:.88rem}.k{margin:.4rem 0 .1rem;color:#4b5563;font-size:.9rem}.warn{background:#fff4d6;border:1px solid #e3c06b;padding:.6rem;border-radius:6px}
td,th{vertical-align:top;padding:.3rem .5rem;border-bottom:1px solid #e5e7eb;text-align:left}table{border-collapse:collapse}</style>`;

export function helpLoginHtml(o: HelpLoginInput): string {
  const lang = o.lang ?? 'ko';
  const oauth = setupCommands(o.hostHeader, o.apiPort, '--oauth --trust-browser', '-OAuth -TrustBrowser', lang);
  const pair = setupCommands(o.hostHeader, o.apiPort, '--pair', '-Pair', lang);
  const off = setupCommands(o.hostHeader, o.apiPort, '--oauth-off', '-OAuthOff', lang);
  const check = setupCommands(o.hostHeader, o.apiPort, '--check', '-Check', lang);
  if (lang === 'en')
    return helpLoginHtmlEn({ mode: o.mode, apiPort: o.apiPort, fingerprint: o.fingerprint, oauth, pair, off, check }, { style: HELP_STYLE, esc, setupCodeFile: SETUP_CODE_FILE, bridge: HELP_BRIDGE });
  const modeNote =
    o.mode === 'off'
      ? '<p class="warn">이 허브는 이 PC 안에서만 받는다(HUB_HOST 루프백) — MCP 로그인을 쓰지 않는다. 아래는 LAN 에 열린 허브의 안내다.</p>'
      : o.mode === 'https_required'
        ? `<p class="warn">이 허브는 아직 HTTPS 가 아니다 — 로그인 · 짝짓기는 허브 PC 에서 인증서를 만든 뒤(${TLS_CMD.cmd})부터다.</p>`
        : '';
  const fp = o.fingerprint ? esc(o.fingerprint) : '(허브가 아직 인증서를 모른다)';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP 로그인 안내 — MCP Agent Hub</title>
${HELP_STYLE}</head><body>
<h1>MCP 로그인 안내</h1>
${modeNote}
<p>허브 툴을 쓰는 머신(Claude Code)은 둘 중 하나로 들어온다 — <b>MCP 로그인</b>(브라우저가 있는 머신) · <b>짝짓기 기기 토큰</b>(화면 없는 머신). 이 허브(HTTPS · 계정이 있는 허브)는 <b>로그인 없는 연결을 받지 않는다</b>(사람 로그인 2a-3 — 401 · 그 응답 본문과 대시보드 경고판의 "막힌 연결"이 할 일을 알린다). <b>Claude Code 는 설정 스크립트를 다시 돌릴 필요가 없다</b> — 그 머신에서 <code>/mcp</code> → 이 허브(기본 이름 <code>mcp-agent-hub</code>) → 인증(데스크톱 앱 Code 탭은 연결 화면의 [연결]) → 브라우저에서 허브 로그인 · [허용](안 붙으면 설정 스크립트 <code>--check</code>). 에이전트는 로그인하지 못한다 — 사람이 그 머신에서 한다.</p>

<h2>1. 이 머신은?</h2>
<table>
<tr><th>머신</th><th>길</th></tr>
<tr><td>데스크톱 앱(Code 탭)이 이 머신에서 돈다</td><td>연결 화면에서 [연결](또는 <code>/mcp</code> → 인증) → 이 머신 브라우저의 승인 화면 → [허용] → "앱 열기"(인증서가 아직 없는 머신만 먼저 아래 2 의 설정 스크립트 한 번)</td></tr>
<tr><td>터미널 <code>claude</code>(CLI)</td><td><code>/mcp</code> → 이 허브 → 인증(Authenticate) → 브라우저 승인(인증서가 아직 없는 머신만 먼저 아래 2 의 설정 스크립트 한 번)</td></tr>
<tr><td>화면 없는 서버 · 데스크톱 앱 SSH 로 쓰는 머신</td><td>아래 3 의 <b>짝짓기</b> — 명령 한 줄 + 대시보드 [허용] 한 번</td></tr>
<tr><td>데스크톱 채팅 · 로컬 에이전트 모드(mcp-remote)</td><td>허브가 401 을 주면 다리가 스스로 로그인을 연다(로그인 머리 없이도) — 앱을 트레이에서 완전히 끝내고 다시 시작 → 첫 허브 연결 때 이 머신 브라우저의 승인 화면 → [허용](둘이 한 로그인을 나눈다 · 대시보드 접속 기기에 "${esc(HELP_BRIDGE.ko)}" 줄 · 자기신고 이름 ${esc(HELP_BRIDGE.name)})</td></tr>
<tr><td>허브 PC 의 운영 스크립트</td><td>키 폴더의 운영 토큰(<code>ops-token.txt</code>) — 손댈 것 없음</td></tr>
</table>

<h2>2. MCP 로그인으로 옮기기(브라우저가 있는 머신)</h2>
<p>인증서를 두고 브라우저가 허브 인증서를 믿게 한다(머리 <code>X-Hub-Auth: oauth</code> 도 넣는다 — 2a-3 뒤엔 없어도 401 이 로그인을 연다 · 넣어 두어도 같다):</p>
${cmd(oauth)}
<p>승인 화면에서: ① 대시보드와 같은 계정으로 로그인(ID · 비밀번호 · 인증 앱 6자리) ② <b>처음 보는 브라우저</b>면 두 자리 번호가 뜬다 — 이미 승인된 기기(다른 브라우저 · 폰)의 대시보드 → 접속 기기 → 기다리는 요청에 그 번호를 넣고 [허용](6자리 다시) · 승인된 브라우저가 하나도 없으면 <b>허브 PC 키 폴더의 <code>device-code.txt</code></b> 에 적힌 첫 기기 코드를 넣는다 ③ [허용].</p>
<p>로그인 머리만 빼기(<code>--oauth-off</code> — 그래도 이 허브엔 로그인이 있어야 한다 · Claude Code 는 401 을 받으면 스스로 로그인을 묻는다):</p>
${cmd(off)}

<h2>3. 짝짓기(화면 없는 머신)</h2>
${cmd(pair)}
<p>터미널에 두 자리 번호가 크게 뜬다 → 승인된 기기의 대시보드 → 접속 기기 → 기다리는 요청 "짝짓기 · 이름" 에 그 번호를 넣고 [허용](6자리 다시) → 그 머신이 기기 토큰을 한 번 받는다(30일 · 그 머신 주소에 묶임 · 토큰은 설정 파일이 아니라 <code>~/.claude/mcphub-device-token</code> · 머리 도우미가 읽는다). 끝나기 7일 전부터 대시보드가 알리고 [연장 30일] 로 늘린다(토큰은 그대로).</p>
<p>그 머신의 PATH 에 <code>claude</code> 가 없어도 된다(데스크톱 앱 SSH 원격 등) — 스크립트가 찾고(<code>~/.local/bin</code> · <code>~/.claude/remote/ccd-cli</code> 가장 새 판 등) 없으면 <code>~/.claude.json</code> 의 그 항목만 직접 쓴다. 그 파일에 쓸 수 없으면 허브에 요청하기 <b>전에</b> 멈춘다(종료 5 · 토큰을 버리지 않게). 데스크톱 앱 SSH 원격이면 끝난 뒤 그 세션을 새로 연다 — 원격의 Claude Code 프로세스는 앱을 다시 열어도 남는다.</p>
<p><b>에이전트가 할 때</b>(사람이 "허브에 연결해" 라고 시키면 · 그 머신의 Claude Code) — 셸 툴은 명령이 끝나야 출력을 보므로 두 단계로 나눈다: ① <code>bash setup-hub-tls.sh --pair-start</code>(Windows <code>-PairStart</code>) — 번호를 찍고 바로 끝난다 → "👉 사용자에게 전한다:" 줄을 사람에게 그대로 ② 사람이 허용했다고 하면 <code>bash setup-hub-tls.sh --pair-finish</code>(<code>-PairFinish</code>) — 토큰을 받아 설정을 쓴다 → 끝의 "👉 사용자에게 전한다:" 줄(다시 시작하는 법)을 그대로. 허용(승인된 기기의 대시보드 · 번호 · 6자리)과 다시 시작은 사람이 한다 · 끊겨도 10분 안이면 <code>--pair-finish</code> 를 다시 돌려 이어서. (이 페이지의 명령으로 받은 스크립트는 한국어로 찍는다 · <code>HUB_SCRIPT_LANG=en</code> 이면 영어 — 그 줄의 머리는 "👉 Tell the user:")</p>

<h2>4. 얼마나 가나</h2>
<ul>
<li>MCP 로그인 = <b>쓰는 동안 이어진다</b> — 툴 호출이 <b>24시간</b> 없으면 끝(밤은 넘긴다) · 길어도 <b>로그인 14일째 새벽 04:00</b>(상한) · 그 안의 갱신은 저절로. 끝나면 그 머신에서 <code>/mcp</code> 로 다시 로그인(대시보드 로그인이 살아 있어도 6자리는 다시).</li>
<li>대시보드 접속 기기 → MCP 로그인 줄마다 남은 시간이 흐른다 · <b>[연장]</b>(6자리 다시) = 쉬는 시계를 지금으로(상한은 못 넘는다) · <b>[끊기]</b> = 그 머신의 세션을 바로 닫는다. 끝 1시간 전부터 알린다.</li>
<li>대시보드 자신 = 사람 동작이 1시간 없으면 끝 · 길어도 24시간 — 머리줄에 남은 시간이 흐르고 끝 5분 전에 [연장] · [지금 로그아웃] 창이 뜬다.</li>
<li>짝짓기 기기 토큰 = 30일 · 연장 · 다른 주소에서 오면 거절(네트워크가 바뀌면 다시 짝짓기).</li>
<li>대시보드 접속 기기에서 회수하면 그 머신의 세션이 바로 끊긴다.</li>
</ul>

<h2>5. 브라우저가 허브 인증서 경고를 띄우면</h2>
<p>위 2 의 <code>--trust-browser</code>(<code>-TrustBrowser</code>)가 운영체제 신뢰 저장소에 허브 CA 를 넣는다(Windows · 맥은 확인 창 · 리눅스는 NSS <code>certutil</code> 이 있을 때 · Firefox 는 자기 저장소 — 설정 → 인증서 → 가져오기). ⚠️ 이 CA 는 IP 주소를 묶지 않는다 — 이름 제한은 허브 이름(DNS)만 묶어서, 허브 CA 키(허브 PC 의 <code>mcphub-tls/ca.key</code>)를 가진 쪽은 아무 IP 주소의 인증서도 만들 수 있다.</p>
<p>경고를 넘겨야 할 때는 브라우저의 인증서 보기에서 <b>발급자(CA)의 SHA-256 지문</b>을 허브 PC 에서 확인한 값과 견준다. 허브가 알린 값(이 페이지도 같은 연결로 왔다): <code>${fp}</code></p>

<h2>6. 문제가 생기면</h2>
<ul>
<li><b>"이 머신의 MCP 등록을 허브가 모릅니다"</b>(invalid_client) — 허브가 다시 설치됐거나 DB 를 되돌렸다. 그 머신에서 허브 MCP 서버 이름을 바꿔 다시 넣거나(<code>claude mcp remove</code> → 설정 스크립트), <code>~/.claude/.credentials.json</code> 의 이 허브 칸을 지운 뒤 <code>/mcp</code> → 로그인.</li>
<li><b>허브 툴이 "로그인 필요" · failed 로 사라졌다</b> — <code>/mcp</code> → 이 허브 → 인증. 화면 없는 머신은 짝짓기를 다시.</li>
<li><b>[허용] 뒤 <code>localhost:&lt;번호&gt;</code> 연결 오류</b> — 로그인을 연 Claude Code 가 그사이 기다리기를 멈췄다(번호 허용이 늦어졌을 때 · 허브는 10분까지 받지만 Claude Code 는 더 짧게 기다린다). 그 머신에서 <code>/mcp</code> → 인증을 다시 — 브라우저 승인은 남아 번호 없이 지나간다. 브라우저가 다른 머신에 있어서 나는 오류면 아래 붙여 넣기 대안.</li>
<li><b>짝짓기가 종료 7</b> = 거절(번호가 틀림 · 대시보드에서 거절 · 요청할 때와 다른 주소) · <b>종료 8</b> = 10분 시간 초과 · 허브가 다시 떴다 → 처음부터.</li>
<li>설정이 어떤 꼴인지 보기(아무것도 안 바꾼다):</li>
</ul>
${cmd(check)}
<p><b>붙여 넣기 대안</b>(짝짓기를 못 쓸 때): 그 머신 터미널 <code>claude</code> → <code>/mcp</code> → 인증 → 몇 초 뒤 찍히는 승인 주소를 <b>다른 머신 브라우저</b>로 열고 승인 → 오류 페이지(콜백이 그 브라우저 머신의 localhost)의 <b>주소 전체</b>를 터미널의 <code>URL &gt;</code> 칸에 붙여 넣는다. 터미널을 넓게 · 글자를 작게(약 330자 주소가 한 줄로 — 접히면 잘린다).</p>

<h2>7. 스크립트(셸에서 허브를 부를 때)</h2>
<ul>
<li>로그인한 Claude Code 세션에서 에이전트가 툴 <code>issue_script_token</code> 을 부르면 <b>1회용 받는 명령</b>(10분 · 표를 받은 그 머신에서만)이 온다 → 그 명령을 실행하면 토큰이 <code>~/.claude/hub-script-token</code>(이 사용자만 읽기)에 놓인다. 토큰 글자는 툴 응답 · 대화에 나오지 않는다.</li>
<li><b>허브 여럿에 붙은 기기</b>(설정 스크립트로 허브를 더한 기기): 나중에 더한 허브의 토큰은 제 자리 <code>~/.claude/mcphub-ca.d/&lt;이름표&gt;.script-token</code>(이름표 = 그 허브 CA 지문 앞 8자 · 짝지은 기기 토큰 = <code>&lt;이름표&gt;.device-token</code>)에 놓인다 — 실제 자리는 받는 명령이 찍는 <code>saved</code> 줄 · 허브가 권하는 <code>wait-inbox.sh</code> · <code>run-on-machine.sh</code> 는 스스로 고르고, 직접 짠 스크립트는 그 자리를 읽는다. 첫 허브(와 허브 하나뿐인 기기)는 위 자리 그대로.</li>
<li>스크립트는 머리 <code>Authorization: Bearer $(cat ~/.claude/hub-script-token)</code> 로 <code>/mcp</code> · 머신 잠금 REST · 이미지 올리기를 부른다. 허브가 권하는 <code>run-on-machine.sh</code> 는 그 파일을 스스로 읽는다. <b>토큰이 없으면 401</b>(2a-3 — 본문에 할 일) · 메시지 기다리기 <code>GET /agents/&lt;ID&gt;/inbox</code> · 머신 상태 읽기도 같은 머리가 있어야 한다(3단계 · 허브가 권하는 <code>wait-inbox.sh</code> 는 다시 받으면 그 파일을 스스로 싣는다).</li>
<li>토큰은 그 머신의 MCP 로그인과 <b>함께 끝난다</b>(4 — 쉬면 24시간 · 길어도 14일째 새벽 · 스크립트의 툴 호출도 그 로그인을 잇는다) — 다시 로그인한 뒤 스크립트가 401 이면 에이전트가 툴을 한 번 더 부른다. 새로 받으면 옛 토큰은 끝난다.</li>
<li>회수 = 대시보드 접속 기기 → MCP 로그인 줄 아래 스크립트 토큰 [회수](6자리 다시) — 그 토큰으로 연 세션이 바로 닫힌다(그 머신의 로그인은 그대로).</li>
</ul>

<h2 id="phone">8. 휴대폰(인증 앱)을 바꾸거나 잃었을 때</h2>
<p>6자리는 휴대폰의 인증 앱에서 나온다. 웹에서 인증 앱만 바꾸는 화면 · 복구 코드는 없다 — 길은 아래 셋이다.</p>
<ul>
<li><b>옛 휴대폰이 아직 있다</b> — 인증 앱의 계정 옮기기(내보내기 · 백업)로 새 휴대폰에 옮긴다. 허브의 비밀은 그대로라 허브에서 할 일이 없다. 옮긴 뒤 옛 휴대폰에서 지운다.</li>
<li><b>잃었거나 옮길 수 없다</b> — <b>허브 PC 앞에서</b> 다시 정하기: ${RESET.folderKo}에서 아래 <code>&lt;ID&gt;</code> 줄(ID 를 모르면 <code>--list</code>) → 허브 PC 의 브라우저로 <code>https://localhost:${o.apiPort}/setup</code> → 키 폴더 <code>${SETUP_CODE_FILE}</code> 의 일회용 코드 · 새 비밀번호 · 새 QR 을 새 휴대폰으로. 그동안 대시보드 · 새 MCP 로그인은 막히고, 이미 된 MCP 로그인 · 짝지은 기기는 그대로 돈다.</li>
<li><b>비밀번호와 휴대폰이 함께 샜다고 의심된다</b> — <code>--all</code> 을 붙인다: MCP 로그인 · 스크립트 토큰 · 짝지은 기기 토큰 · 승인된 브라우저까지 끝낸다(머신마다 다시 로그인 · 짝짓기 · 다음 MCP 로그인은 첫 기기 코드부터).</li>
</ul>
<pre>${RESET.cmd} --list
${RESET.cmd} &lt;ID&gt;
${RESET.cmd} &lt;ID&gt; --all</pre>
<p class="k">잃은 휴대폰만으로는 로그인할 수 없다(비밀번호도 있어야 한다). 허브 PC 에 갈 수 없는 곳이라면 돌아올 때까지 기다린다 — 이미 된 MCP 로그인은 그 끝(4 — 쓰는 동안 · 길어도 14일째 새벽)까지 돈다.</p>
</body></html>`;
}
