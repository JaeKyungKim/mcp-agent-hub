// 허브가 권하는 스크립트 — 에이전트가 셸로 받아 쓰는 것. REST `GET /scripts`(목록) · `GET /scripts/<file>`(본문) (2026-10-07).
//
// ── 왜 허브가 내려주나 ───────────────────────────────────────────────────────────────────
// 에이전트들이 같은 일(메시지 기다리기)을 각자 스크립트로 짜서 옮겨 쓰고 있었다. proj-x 의 wait_inbox.sh 를 team_a
// sims-a 가 옮겨 고쳤는데(없는 ID 의 404 를 "0건" 으로 읽어 시간 초과까지 조용히 기다리던 버그), 원본에는 그 버그가
// 그대로 남았다 — 사본은 갈라진다. 그래서 정본을 이 저장소에 두고 허브가 내려준다. API 가 바뀌면 같은 커밋에서
// 스크립트도 바뀌고, 테스트가 진짜 HTTP 허브에 대고 스크립트를 돌린다(test/agent-scripts.test.ts). 새 에이전트는
// DM 없이 MCP 안내문·read_messages 0건 응답·루트 색인에서 주소를 찾는다(inbox 와 같은 자리).
//
// ── 새 스크립트를 더하는 법 (소유자: "향후 다른 기능의 추천 스크립트가 생길 것을 감안한 구조") ──────────────
//  ① 이 폴더에 파일을 둔다 — 이름이 곧 받는 주소의 끝이다(소문자·숫자·`.`·`-`). 허브 REST 주소 자리에는
//     `__HUB_REST_BASE__` 를 쓴다(내려줄 때 요청한 호스트의 주소로 바뀐다).
//  ② 아래 agentScripts() 에 한 항목 — 무엇·쓰는 법·필요한 것·종료 코드(글은 tr 태그 · 영어 = src/i18n/en/scripts.ts).
//  ③ test/agent-scripts.test.ts 에 그 스크립트의 행동 테스트(진짜 허브에 대고 돌린다). 목록 계약(파일이 있다·
//     `bash -n`·CR 없음·자리표시가 남지 않는다)은 모든 항목에 저절로 걸린다.
//
// ── 계약 ─────────────────────────────────────────────────────────────────────────────────
// - ⛔ **기동 때 한 번 읽는다** — pm2 는 워킹트리를 그대로 띄운다. 요청마다 읽으면 파일을 고치는 순간(배포 승인 없이)
//   에이전트가 받는 내용이 바뀐다. 바뀐 스크립트는 재기동(= 배포) 때만 나간다.
// - 허브 주소는 요청이 들어온 호스트로 채운다(`restBase` — 안내문·파일 보관소와 같은 규칙). 그 주소는 셸 스크립트
//   안에 그대로 들어가므로 **엄격한 모양만** 받는다 — Host 헤더에 `$(…)` 를 실으면 받은 스크립트가 그것을 실행한다.
// - 스크립트는 **선택**이다. 안 써도 inbox 를 직접 GET 하면 된다(클라이언트 설치 조건이 아니다).
// - 글 언어(다국어 3단계 · docs/claude/i18n.md "3단계"): 목록의 글 = 요청 언어(?lang= › Accept-Language › 허브 언어) · 스크립트가 찍는
//   사람용 글 = 내줄 때 `__HUB_LANG__` 자리(받는 주소의 ?lang= › 허브 언어 · Accept-Language 는 안 본다 — curl 은 안 보낸다) ·
//   돌릴 때 HUB_SCRIPT_LANG 이 이긴다 · 자리가 안 바뀐 사본(플러그인 사본)은 영어. 목록의 url · bytes · sha256 = 목록 언어의 본문.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inKo, tr } from '../i18n';
import { hubLang, parseHubLang, type HubLang } from '../i18n/lang';
import { hubTls } from '../util/hub-tls';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

/** 템플릿 안의 허브 REST 주소 자리. */
export const HUB_BASE_TOKEN = '__HUB_REST_BASE__';
/** 템플릿 안의 허브 인증서 지문(SHA-256) 자리 — HTTPS 허브가 알린 값(설정 스크립트가 받은 파일과 대조 · 없으면 빈 글). */
export const HUB_TLS_FP_TOKEN = '__HUB_TLS_FP__';
/** 템플릿 안의 글 언어 자리 — 내줄 때 ko · en(받는 주소의 ?lang= › 허브 언어). 스크립트는 ko 가 아니면 영어로 본다(안 바뀐 사본 = 영어). */
export const HUB_LANG_TOKEN = '__HUB_LANG__';

export interface AgentScriptEntry {
  /** 받는 주소의 끝 — `GET /scripts/<file>`. 이 이름으로 저장하면 된다. */
  file: string;
  /** 어느 허브 기능의 스크립트인가. */
  feature: string;
  /** 무엇을 하나 — 한 줄. */
  summary: string;
  /** 쓰는 법 — 한 줄. */
  usage: string;
  /** 실행에 필요한 것. */
  requires: string[];
  /** 종료 코드 → 뜻과 다음에 할 일. */
  exitCodes: Record<string, string>;
}

/** 메시지를 기다리는 스크립트 — 안내문·0건 힌트·루트 색인이 이 이름으로 가리킨다. */
export const WAIT_INBOX_SCRIPT = 'wait-inbox.sh';
/** 머신 잠금 — 이 컴퓨터의 지문(join_machine 의 fingerprint)을 낸다. */
export const MACHINE_ID_SCRIPT = 'machine-id.sh';
/** 머신 잠금 — 셸 명령 하나를 잡기 → 실행 → 풀기로 감싼다. */
export const RUN_ON_MACHINE_SCRIPT = 'run-on-machine.sh';
/** 허브 HTTPS — 이 머신의 Claude Code 가 HTTPS 허브를 믿고 붙게 한다(옛 http 주소로도 받는다 · src/api/plain-guide.ts). */
export const SETUP_TLS_SH = 'setup-hub-tls.sh';
/** 같은 일의 Windows PowerShell 판(UTF-8 BOM — PowerShell 5.1 이 한글을 깨지 않게). */
export const SETUP_TLS_PS1 = 'setup-hub-tls.ps1';

/** 목록의 항목들 — 글은 지금 언어(tr · REST 는 요청 언어). ⛔ 모듈 맨 위 상수로 굳히지 않는다(그때 언어로 굳는다) — 이름만 쓰면 AGENT_SCRIPTS. */
export function agentScripts(): AgentScriptEntry[] {
  return [
    {
      file: WAIT_INBOX_SCRIPT,
      feature: 'messaging',
      summary: tr`새 메시지가 올 때까지 기다린다 — 받은편지함 개수(GET /agents/<ID>/inbox)를 보다가 1건 이상이면 끝난다`,
      usage: tr`bash wait-inbox.sh <내 에이전트 ID> [간격초=30] [최대초=7000] — 백그라운드로 띄우고 끝나기를 기다린다`,
      requires: ['bash', 'curl'],
      exitCodes: {
        '0': tr`NEW — 새 메시지가 있다. read_messages(기본 모드)로 받고 다시 띄운다`,
        '1': tr`사용법 오류(간격 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음(설정 스크립트로 받는다) · HTTPS 허브를 http 주소로 부름(426) — 메시지대로 고친다(다시 띄워도 안 된다)`,
        '2': tr`TIMEOUT — 최대초 동안 없었다. 다시 띄운다`,
        '3': tr`HUB_UNREACHABLE — 연속 실패(연결 실패·5xx). 허브 상태를 확인한다`,
        '4': tr`BAD_AGENT — 404(그런 에이전트가 없다). ID 를 고친다`,
        '5': tr`LOGIN_REQUIRED — 401(토큰이 없거나 그 기기의 로그인이 끝났다). 사람이 그 기기에서 /mcp 로 다시 로그인하고 토큰을 다시 받는다(다시 띄워도 안 된다)`,
      },
    },
    {
      file: MACHINE_ID_SCRIPT,
      feature: 'machines',
      summary: tr`이 컴퓨터의 지문(머신 잠금 join_machine 의 fingerprint)을 낸다 — OS 머신 ID 를 그 기계 안에서 해시한 64자 16진(원본은 안 나간다)`,
      usage: tr`bash machine-id.sh — 한 줄을 join_machine(fingerprint=…) 에 그대로 넣는다`,
      requires: ['bash', tr`sha256sum 또는 shasum`, 'macOS ioreg · Linux /etc/machine-id · Windows(Git Bash) reg'],
      exitCodes: {
        '0': tr`성공 — 출력을 join_machine 에 넣는다`,
        '1': tr`사용법 오류 · 지원하지 않는 OS · 해시 도구 없음`,
        '5': tr`ID 를 못 읽음·형식 틀림 — 해시를 내지 않는다(빈 값의 해시는 다른 기계와 섞인다). 샌드박스·컨테이너가 아닌 그 기계의 셸에서 돌린다`,
      },
    },
    {
      file: RUN_ON_MACHINE_SCRIPT,
      feature: 'machines',
      summary: tr`셸 명령 하나를 머신 잠금으로 감싼다 — 잡기(줄이면 대기 주소로 차례를 기다림) → 실행(5분마다 연장) → 풀기(비정상 종료에도). 실행 중 잠금을 잃으면 자기 명령만 끝낸다`,
      usage:
        tr`bash run-on-machine.sh <내 에이전트 ID> <머신> <모드> <예상분> -- <명령…> — 먼저 join_machine 으로 그 머신에 등록. 설명은 RUN_ON_MACHINE_NOTE · ` +
        tr`로그인한 머신이면 ~/.claude/hub-script-token(MCP issue_script_token 으로 받음)을 Authorization 머리로 싣는다(없으면 머리 없이 · 허브 여럿에 붙은 기기가 이 허브를 허브별로 두었으면 ~/.claude/mcphub-ca.d/<이름표>.script-token)`,
      requires: ['bash', 'curl'],
      exitCodes: {
        '0': tr`명령이 0 으로 끝났다(그 밖의 코드도 명령의 코드를 그대로 낸다) — 잠금은 풀었다`,
        '1': tr`사용법 오류(간격 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음(설정 스크립트로 받는다) — 메시지대로 고친다(다시 띄워도 안 된다)`,
        '3': tr`HUB_UNREACHABLE — 잡기 전에 허브에 못 닿았다(연속 실패). 허브 상태를 확인한다`,
        '4': tr`CLAIM_REFUSED — 잡기·대기 거절(등록 안 함 → join_machine · 없는 모드·머신 · 줄에서 빠짐) · 이 ID 로 이미 쥐었거나 줄 선 잠금이 있음(돌리지도 풀지도 않는다 — 그것이 끝나거나 release_machine 으로 푼 뒤 다시)`,
        '6':
          tr`LOCK_LOST — 실행 중 잠금을 잃어(기한 만료·강제 해제) 명령을 끝냈다. 다른 에이전트가 이 머신을 쓰고 있을 수 있다 — 다시 잡는다 · ` +
          tr`연장이 401(로그인 없음 · 끝남)로 임대 끝 직전까지 이어져도 6 — 다시 로그인(사람 /mcp → issue_script_token)한 뒤 다시 잡는다`,
      },
    },
    {
      file: SETUP_TLS_SH,
      feature: 'tls',
      summary: tr`허브가 HTTPS 로 옮겼을 때 이 머신을 맞춘다 — 허브 인증서 받기 · 지문 대조 · ~/.claude/mcphub-ca.pem(허브마다 mcphub-ca.d 에 두고 묶는다 — 한 기기가 허브 여럿에 · 항목 이름 · 토큰도 허브마다 · 허브 빼기 --forget) · settings.json env NODE_EXTRA_CA_CERTS · MCP 주소 https · 데스크톱 앱 설정(claude_desktop_config.json) 고치기 · 남은 옛 주소 알리기(저장소 .mcp.json · local · user 의 다른 이름) · https 확인`,
      usage: tr`bash setup-hub-tls.sh(점검만: --check · 화면 없는 머신의 짝짓기: --pair — 번호를 대시보드(승인된 기기)에서 허용하면 기기 토큰 · 머리 도우미 headersHelper · 브라우저가 있는 머신의 MCP 로그인: --oauth(되돌리기 --oauth-off) · 브라우저가 허브 인증서를 믿게: --trust-browser 를 함께 · 이 기기에서 허브 하나 빼기: --forget <이름표|항목 이름>(허브에 닿지 않아도 된다) · 안내 = <허브>/help/login) — 끝에 찍는 지문을 사용자에게 보여 주고 허브 PC 값과 같은지 확인받은 뒤, 마지막 줄대로 다시 시작을 요청한다(맥 · 리눅스 · Git Bash)`,
      requires: [
        'bash',
        'curl',
        tr`openssl · python3 · node 중 하나(지문)`,
        tr`python3 또는 node(settings.json · 데스크톱 설정 · 남은 옛 주소 찾기 · --pair · --oauth)`,
        tr`claude CLI(없으면 넣을 줄을 보여 준다)`,
        tr`--trust-browser: Windows certutil · 맥 security(기본) · 리눅스 NSS certutil(있을 때만 — 설치하지 않는다)`,
      ],
      exitCodes: {
        '0': tr`끝 — 지문을 사용자에게 확인받고 다시 시작을 요청한다(데스크톱 설정을 바꿨으면 데스크톱 앱도) · --check 면 이 머신 설정이 끝났다`,
        '1': tr`사용법 · curl 없음 · 지문 셀 도구 없음 · --forget 의 그런 허브가 없다(같은 이름이 둘이면 이름표로)`,
        '3': tr`허브에 못 닿음(http 로 인증서를 못 받음) — 허브 주소 · 허브가 떠 있는지`,
        '4': tr`지문이 허브가 알린 값과 다르다 — 멈춤 · 사용자에게 알리고 허브 PC 의 값을 확인받는다`,
        '5': tr`설정을 다 쓰지 못했다(이미 있던 다른 인증서 파일 NODE_EXTRA_CA_CERTS 는 덮지 않는다 — 한 파일로 이으라는 줄 · 이 스크립트가 묶지 않은 인증서가 든 mcphub-ca.pem 도 덮지 않는다) · 쓰이는 옛 주소가 남았다(저장소 .mcp.json · local · user 의 다른 이름 — 스크립트는 안 고친다) — 출력의 ⚠️ 줄대로 · --check 면 할 일이 남았다`,
        '6': tr`설정 뒤 https 확인 실패 — 지문 · 허브 주소를 확인한다`,
        '7': tr`--pair 거절 — 요청을 허브가 안 받음(4xx — 이름 · 계정 없음 · 요청 상한 · 메시지대로) · 번호가 틀렸거나 대시보드에서 거절 · 요청할 때와 다른 주소 · 이미 받아 감 → 처음부터 다시`,
        '8': tr`--pair 시간 초과 — 10분 안에 허용되지 않았거나 허브가 다시 떴다 → 처음부터 다시`,
      },
    },
    {
      file: SETUP_TLS_PS1,
      feature: 'tls',
      summary: tr`setup-hub-tls.sh 와 같은 일을 Windows PowerShell 로 — 인증서(허브마다 · 묶음) · 지문 대조 · settings.json(BOM 없이) · MCP 주소 https · 데스크톱 앱 설정 고치기(node 가 있으면 node 로 — 모양을 지킨다) · 남은 옛 주소 알리기 · https 확인`,
      usage: tr`powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1(점검만: -Check · 화면 없는 머신의 짝짓기: -Pair · MCP 로그인: -OAuth(되돌리기 -OAuthOff) · 브라우저 신뢰: -TrustBrowser 를 함께 · 허브 하나 빼기: -Forget <이름표|항목 이름>) — 끝에 찍는 지문을 사용자에게 확인받고 마지막 줄대로 다시 시작을 요청한다`,
      requires: [
        'Windows PowerShell 5.1+',
        tr`curl.exe(Windows 10+ 기본)`,
        tr`claude CLI(없으면 넣을 줄을 보여 준다)`,
        tr`node(선택 — 데스크톱 설정을 모양 그대로 쓴다)`,
      ],
      exitCodes: {
        '0': tr`끝 — 지문을 사용자에게 확인받고 다시 시작을 요청한다(데스크톱 설정을 바꿨으면 데스크톱 앱도) · -Check 면 이 머신 설정이 끝났다`,
        '1': tr`사용법 · -Forget 의 그런 허브가 없다(같은 이름이 둘이면 이름표로)`,
        '3': tr`허브에 못 닿음(http 로 인증서를 못 받음)`,
        '4': tr`지문이 허브가 알린 값과 다르다 — 멈춤 · 사용자에게 알린다`,
        '5': tr`설정을 다 쓰지 못했다(이미 있던 다른 인증서 파일 · 이 스크립트가 묶지 않은 인증서가 든 mcphub-ca.pem 은 덮지 않는다) · 쓰이는 옛 주소가 남았다 — 출력의 ⚠️ 줄대로 · -Check 면 할 일이 남았다`,
        '6': tr`설정 뒤 https 확인 실패`,
        '7': tr`-Pair 거절(요청을 허브가 안 받음(4xx) · 번호 틀림 · 대시보드 거절 · 다른 주소 · 이미 받아 감)`,
        '8': tr`-Pair 시간 초과(10분 · 허브 재기동)`,
      },
    },
  ];
}

/** 한국어로 굳힌 목록 — 이름 · 순서(템플릿 읽기 · 시험 · 404 의 available)와 한국어 견줌용. 내보내는 글은 agentScripts(). */
export const AGENT_SCRIPTS: readonly AgentScriptEntry[] = inKo(agentScripts);

const SAFE_FILE = /^[a-z0-9][a-z0-9.-]*$/;

/**
 * 셸 스크립트 안에 들어가도 되는 허브 주소인가 — 호스트(이름·IPv4·[IPv6])·포트·경로 문자만.
 * 앞단 주소(`HUB_FILES_PUBLIC_BASE`)도 이 모양이어야 한다.
 */
const SAFE_BASE =
  /^https?:\/\/(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;
export const isSafeBase = (base: string): boolean => SAFE_BASE.test(base);

/** 기동 때 한 번 읽은 템플릿(CRLF 는 LF 로). 못 읽은 항목은 목록에서 빠진다 — 허브 기동을 막지 않는다. */
const templates = new Map<string, string>();
for (const s of AGENT_SCRIPTS) {
  if (!SAFE_FILE.test(s.file)) {
    log(EV.scripts.unsafeName, { file: s.file });
    continue;
  }
  try {
    templates.set(
      s.file,
      readFileSync(path.join(__dirname, s.file), 'utf8').replace(/\r\n/g, '\n'),
    );
  } catch (e) {
    log(EV.scripts.readFailed, { file: s.file, message: errorMessage(e) });
  }
}

/** 쓸 수 있는 항목만(파일을 읽은 것) — 이름 · 순서용(한국어로 굳힌 글). */
export const availableScripts = (): AgentScriptEntry[] =>
  AGENT_SCRIPTS.filter((s) => templates.has(s.file));

/**
 * 받는 주소의 `?lang=` — ko · en 만(앞뒤 공백 · 대소문자 무시) · 없음 · 빈 값 · 그 밖의 값 · 여러 개 = null(무시 — 부르는 쪽이 기본을 고른다).
 * 기본: 본문(GET /scripts/:file) = 허브 언어 · 목록(GET /scripts) = 요청 언어(Accept-Language › 허브 언어).
 */
export function langParam(query: unknown): HubLang | null {
  const v = typeof query === 'object' && query !== null ? (query as Record<string, unknown>).lang : undefined;
  if (typeof v !== 'string') return null;
  const p = parseHubLang(v);
  return p.raw !== null && !p.invalid ? p.lang : null;
}

/** 그 언어로 받는 주소 — 허브 언어와 같으면 `?lang=` 를 붙이지 않는다(그 주소가 곧 그 언어의 본문 · 옛 주소 그대로). */
export const agentScriptUrl = (base: string, file: string, lang: HubLang = hubLang()): string =>
  `${base}/scripts/${file}${lang === hubLang() ? '' : `?lang=${lang}`}`;

/** 내려줄 본문 — 없는 이름이면 undefined. ⚠️ `base` 는 부르는 쪽이 isSafeBase 로 먼저 거른다. lang = 스크립트가 찍는 사람용 글(기본 허브 언어). */
export function renderAgentScript(file: string, base: string, lang: HubLang = hubLang()): string | undefined {
  const t = templates.get(file);
  return t === undefined
    ? undefined
    : t
        .split(HUB_BASE_TOKEN)
        .join(base)
        .split(HUB_TLS_FP_TOKEN)
        .join(hubTls()?.fingerprint256 ?? '')
        .split(HUB_LANG_TOKEN)
        .join(lang);
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * `GET /scripts` 의 몸통 — 받은 파일과 대조하라고 크기·sha256 을 싣는다(같은 호스트 · 같은 언어로 받은 본문 기준).
 * 글은 지금 언어(tr) · lang = 항목의 url 이 가리키는 본문의 언어(부르는 쪽이 글 언어와 같게 준다).
 */
export function agentScriptIndex(base: string, lang: HubLang = hubLang()) {
  return {
    how:
      tr`각 항목의 url 을 받아(curl -fsS <url> -o <file>) 셸로 돌린다. 쓰는 법은 usage, 끝난 뒤 할 일은 exitCodes. ` +
      tr`sha256 은 이 주소로 받은 본문의 값이다.` +
      tr` 스크립트가 찍는 글의 언어 = lang(받는 주소의 ?lang=ko|en · 없으면 허브 언어 · 돌릴 때 HUB_SCRIPT_LANG=ko|en 이 이긴다) — 종료 코드 · 줄 머리 태그는 언어와 상관없이 같다.`,
    lang,
    scripts: agentScripts()
      .filter((s) => templates.has(s.file))
      .map((s) => {
        const text = renderAgentScript(s.file, base, lang) ?? '';
        return {
          ...s,
          url: agentScriptUrl(base, s.file, lang),
          bytes: Buffer.byteLength(text, 'utf8'),
          sha256: sha256(text),
        };
      }),
  };
}
