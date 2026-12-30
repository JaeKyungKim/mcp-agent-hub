// 파일 보관소 (LAN 시제품 · 2026-10-01) — **제어는 MCP 툴, 바이트는 HTTP.** 판 이력 · 범위(공용/에이전트).
//
// 왜 둘로 나누나: 허브는 원격 MCP 서버라 툴의 인자·결과가 전부 **모델을 거친다**. 파일 바이트를 툴로 실으면
// 모델이 base64 를 직접 타이핑해야 하고(4/3 로 부풂 · 출력 한도), 결과는 약 5만 자에서 클라이언트가 통째로
// 거부하고(get_report 실측 경계), 한 글자만 틀려도 파일이 깨진다. 그래서 툴은 **1회용 주소**만 발급하고
// 에이전트의 셸(curl·PowerShell·python)이 그 주소로 바이트를 직접 옮긴다 — 바이트는 모델 컨텍스트에 한 번도
// 안 들어간다. 리포트 image 블록(REST 업로드 → id 만 MCP)과 같은 결이다.
//
// 소유자 결정 (2026-10-01 — 근거는 drizzle/0026 머리):
//  • 범위: `workspace`(공용) = 그 워크스페이스 에이전트 누구나 보기·받기·새 판 / `agent`(자신만) = 소유자와 그
//    계보(src/agents/lineage.ts)만. 계보 밖에는 **있다는 것조차** 안 보인다(목록·받기·새 판 모두 file_not_found).
//  • 판 이력: ready 가 된 판은 불변 · 번호는 ready 순간에 매긴다 · 새 판은 `base_version` 을 밝히고, 끝나는 순간
//    최신이 그 판이 아니면 거부된다(합칠 수 없는 바이트의 조용한 덮어쓰기 방지).
//  • 삭제·소유자 변경은 **사용자만**(대시보드 — src/api/routes/files.ts 의 관리 라우트). 에이전트 툴에 삭제가 없다.
//    **자동 만료도 없다** — 스위퍼는 끝내 안 온 업로드 자리와 지난 토큰만 치운다. 용량이 차면 업로드가 거부된다.
//
// 보안 불변식 (LAN 시제품 — 인증은 향후 일괄 작업):
//  • 1회용 토큰: 32바이트 난수 · 원문 비저장(sha256 만) · **쓰는 순간** used_at · 기본 5분 만료(소유자 10-19 · 올리기 · 받기 둘 다 · 만료는 시작 때만 본다).
//    받기만 예외 하나(10-28 · 소유자 "사무실엔 회색 지대" — consumeDownload): 쓴 주소를 다시 받는 것은 **끊긴 받기를 이어받을
//    때만** — 같은 소켓 주소 · Range 시작 > 0(라우트가 따르는 범위 — 거꾸로 된 Range 는 아님 · isResumeRange) · 첫 사용 뒤 30분(HUB_FILE_RESUME_MS) 안 · 기억은 프로세스 안(재기동이면 새 주소로).
//  • 디스크 파일 이름 = 허브가 만든 판 id. 사용자가 준 이름은 **표시용**이고 경로에 안 들어간다.
//  • 받는 동안 바이트를 **센다**(Content-Length 를 믿지 않는다) — 상한을 넘으면 끊고 지운다.
//  • 요청 때 크기·sha256 을 밝히면 받은 바이트와 대조한다(틀리면 failed · 지운다).
//  • 내려줄 때는 항상 attachment + nosniff + no-store — 올린 HTML 이 브라우저에서 실행되지 않는다.
//  • 전송 라우트와 관리 라우트(목록·판 이력·판/파일 삭제·소유자 변경)는 **사설망 주소**만 받는다 — 소켓 주소를 보고,
//    X-Forwarded-For 는 HUB_TRUSTED_PROXIES 의 앞단이 넣은 것만 믿는다(src/util/client-ip.ts). 관리 **읽기**에 이 검사가
//    붙은 것은 2026-10-10(소유자 결정 ⓒ — 그 전엔 없었다 · 등급 표 src/auth/access.ts).
//  • 신원 = `from_agent_id`(자기신고) · 그 워크스페이스에 등록된 에이전트여야 하고 · 같은 MCP 세션의 첫 신원과
//    맞아야 한다(src/mcp/session-identity.ts — 툴 쪽에서 본다).
//  • 주소 = 그 세션의 로그인에 묶인다(2a-2 ④ · docs/DESIGN-auth-2a-2.md 7 절): 줄 때 가족(OAuth · 스크립트 토큰) · 기기 토큰 id 를
//    적고(로그인 없는 세션 · 운영 토큰 = 적지 않는다 · 묶지 않는다) 쓸 때(이어받기 포함) 그 로그인이 끝났으면 **만료된 주소와 같은 응답**으로 거절한다
//    (클라이언트에겐 "툴을 다시" · 로그 까닭 login_ended). 받는 쪽 주소는 안 묶는다(다른 머신이 받을 수 있다 — S4).
// ⚠️ 로그인은 연결만 묶는다 — 세션을 새로 열어 처음부터 남의 id 로 붙는 **의도적 위장**은 못 막는다(S1 = 기록 · 경고만).
//    관리 라우트의 문 = 사람 세션(src/auth/access.ts 의 /files 줄). 앞단(nginx)은 운영자 몫이다(10-28 소유자 — 허브가 nginx 로
//    바이트 운반을 넘기는 오프로드는 폐기) · 앞단을 둘 때 허브 쪽 설정 = 저장소 루트 nginx.conf.example.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../db';
import { agents, deviceTokens, hubFiles, hubFileVersions, hubFileTokens, oauthFamilies, scenarioCaptures, workspaces } from '../db/schema';
import { inLineage } from '../agents/lineage';
import { familyLive } from '../auth/oauth/store';
import { deviceTokenEnded } from '../auth/oauth/devices';
import type { LoginRef } from '../mcp/session-auth';
import { hubScheme } from '../util/hub-tls';
import { hubFilesDir } from '../util/data-dir';
import { hubApiPort } from '../util/ports';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

// ─── 설정 ─────────────────────────────

export interface FilesConfig {
  dir: string;
  maxBytes: number;
  /** 워크스페이스 하나가 쓸 수 있는 양 — 옛 판도 센다(이력도 자리를 차지한다). */
  workspaceBytes: number;
  /** 허브 전체 상한. */
  totalBytes: number;
  tokenTtlMs: number;
  /** 쓴 받기 주소로 끊긴 받기를 이어받을 수 있는 시간(첫 사용부터) — consumeDownload */
  resumeMs: number;
  publicBase: string;
  apiPort: number;
}

const MB = 1024 * 1024;
const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);

/** 설정은 **부를 때마다** env 에서 읽는다 — 모듈 로드 때 얼리면 테스트가 import 순서에 흔들린다. */
export function filesConfig(env: NodeJS.ProcessEnv = process.env): FilesConfig {
  return {
    // 기본 저장 위치 = 허브 옆 폴더(feature guide 미러 `mcphub-repos/` 와 같은 자리) — 저장소 밖이라 git 무관.
    // HUB_FILES_DIR › HUB_DATA_DIR/files › 저장소 옆 mcphub-files (src/util/data-dir.ts)
    dir: hubFilesDir(env),
    maxBytes: num(env.HUB_FILES_MAX_BYTES, 500 * MB),
    // 워크스페이스·허브 모두 10GB(소유자 결정 2026-10-10 — 2GB·5GB 에서 올림). 근거: 9일 만에 team_a 가 2GB 를 채웠고
    // 그 99.96% 가 판마다 rig 전체를 묶은 스냅샷 하나(판 37개 · 판당 최대 86MB · 하루 약 4.6판)였다. 허브 디스크(D:)
    // 여유는 200GB 라 디스크가 아니라 이 숫자가 막고 있었다. ⚠️ 자동 만료가 없어 어떤 한도든 결국 찬다 — 정리는
    // 사용자가 대시보드에서(판 하나씩 · "옛 판 정리"로 최신 N판만 남기기). ⛔ env 로 바꾸려면 ecosystem.config.js 의 passThrough 에
    // 이 키를 더해야 하고(실행 폴더 .env 의 다른 칸은 허브에 안 간다 · 배포가 종료 3) pm2 의 env 는 `pm2 delete + start` 로만 바뀐다
    // (docs/claude/deploy.md) — 그래서 기본값을 고쳤다. (옛 까닭 "HUB_TOKEN 까지 켜진다"는 3단계 ② B · 11-23 뒤 아니다 — 허브가 안 읽는다)
    workspaceBytes: num(env.HUB_FILES_WORKSPACE_BYTES, 10 * 1024 * MB),
    totalBytes: num(env.HUB_FILES_TOTAL_BYTES, 10 * 1024 * MB),
    // 1회용 주소 5분(소유자 10-19 · 15분에서 줄임 · docs/DESIGN-hub-auth.md 4-5) — 만료는 전송을 **시작할 때만** 본다(consumeToken)
    // 라 큰 파일도 5분 안에 시작하면 된다. ⛔ env 로 바꾸지 말 것(위 workspaceBytes 와 같은 이유).
    tokenTtlMs: num(env.HUB_FILE_TOKEN_TTL_MS, 5 * 60 * 1000),
    // 이어받기 창(10-28) — 회색 지대에서 끊긴 120MB 받기를 curl --retry 가 사람 없이 이어받을 만큼. 그 뒤엔 새 주소 + 같은 명령
    // (명령이 <FILE>.<sha 앞 8>.part 에 받으므로 이미 받은 만큼은 새 주소로도 건너뛴다).
    resumeMs: num(env.HUB_FILE_RESUME_MS, 30 * 60 * 1000),
    // nginx 등 앞단 뒤에 두면 클라이언트가 보는 주소가 달라진다 — 그때만 준다(예: http://hub.lan:8080).
    publicBase: (env.HUB_FILES_PUBLIC_BASE || '').replace(/\/+$/, ''),
    apiPort: hubApiPort(env),
  };
}

// ─── 순수 함수 (test/files.test.ts) ─────────────────────────────

export const SCOPES = ['workspace', 'agent'] as const;
export type Scope = (typeof SCOPES)[number];

/** CON · PRN · AUX · NUL · COM0–9 · LPT0–9 · 위 첨자 \u00b9 \u00b2 \u00b3 · CONIN$ · CONOUT$(대소문자 무관 · 확장자 앞 조각) */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$)$/i;

/**
 * 표시 이름 정제 — 경로 구분자 앞은 버리고(마지막 조각만) 제어문자·예약문자를 치운다. **경로에는 안 쓴다**
 * (디스크 이름은 id) — 받는 쪽 에이전트가 이 이름을 로컬 파일 이름으로 써도 다른 폴더로 새지 않게 한다.
 */
export function sanitizeFileName(raw: unknown): string {
  let s = typeof raw === 'string' ? raw : '';
  s = s.split(/[\\/]/).pop() ?? '';
  // 제어문자(C0 U+0000–U+001F · DEL U+007F · C1 U+0080–U+009F — U+0085 NEL 을 줄바꿈으로 읽는 도구가 있다)는 로그·셸을 깨뜨린다 ·
  // 방향 제어(U+061C · U+200E · U+200F · U+202A–U+202E · U+2066–U+2069)는 화면에서 이름을 뒤집어 보인다("report<RLO>txt.exe" 가
  // reportexe.txt 처럼) · 줄 · 문단 나눔(U+2028 · U+2029) — 이름에서 뺀다(리포트 #2211 파일-5 · 11-14).
  // eslint-disable-next-line no-control-regex
  const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029]/g;
  s = s
    .replace(INVISIBLE, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim();
  s = s.replace(/[.\s]+$/, ''); // 끝의 점·공백(Windows 가 못 만드는 이름)
  if (s === '' || s === '.' || s === '..') return 'file';
  // Windows 예약 이름 — 확장자가 붙어도 같은 장치다(NUL.txt · NUL.tar.gz = NUL · 확장자 앞 공백도 무시된다). 받는 쪽이 이 이름을 로컬
  // 파일 이름으로 쓰면 파일 대신 장치가 열린다 → 앞에 _(리포트 #2211 파일-5). 허브 쪽 디스크 이름은 판 id 라 무관하다.
  if (WINDOWS_RESERVED.test(s.split('.')[0].trimEnd())) s = `_${s}`;
  const chars = Array.from(s);
  return chars.length > 200 ? chars.slice(0, 200).join('') : s;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** 토큰 모양(base64url 43자) — 모양이 틀리면 DB 를 보지도 않는다. */
export function isTokenShape(s: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(s);
}

export function newFileId(): string {
  return 'f_' + randomBytes(8).toString('hex');
}

export function newVersionId(): string {
  return 'fv_' + randomBytes(8).toString('hex');
}

export function isSha256Hex(s: string): boolean {
  return /^[0-9a-f]{64}$/i.test(s);
}

/** 사설망·루프백·링크로컬 주소인가 — 전송·관리 라우트는 이것만 받는다(소켓 주소 기준). */
export function isPrivateAddress(ip: string | undefined): boolean {
  if (!ip) return false;
  let a = ip.trim().toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7); // IPv4-mapped IPv6
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (m) {
    const o1 = Number(m[1]);
    const o2 = Number(m[2]);
    return (
      o1 === 10 ||
      o1 === 127 ||
      (o1 === 172 && o2 >= 16 && o2 <= 31) ||
      (o1 === 192 && o2 === 168) ||
      (o1 === 169 && o2 === 254)
    );
  }
  if (a === '::1') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(a)) return true; // fc00::/7 (ULA)
  if (/^fe[89ab][0-9a-f]:/.test(a)) return true; // fe80::/10 (링크로컬)
  return false;
}

/** 내려받기 헤더 — ASCII 대체 이름 + RFC 5987 UTF-8 이름(한글 파일명 보존). 항상 attachment. */
export function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const utf8 = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/**
 * 클라이언트가 쓸 REST 주소. 기본은 **그 클라이언트가 MCP 에 붙은 호스트** + REST 포트 — 허브는 자기 LAN 주소를
 * 모르지만 클라이언트가 방금 쓴 주소는 안다(도구 설명에 IP 를 박지 않는다 — 백로그 결정 #6).
 * 스킴은 **떠 있는 리스너**를 따른다(src/util/hub-tls.ts — 인증서로 뜬 허브면 https · 요청 주소의 스킴은 보지 않는다:
 * 그 주소는 Host 헤더로 만든 것이라 늘 http 로 적혀 온다).
 */
export function restBase(cfg: FilesConfig, requestUrl?: URL | string): string {
  if (cfg.publicBase) return cfg.publicBase;
  let host = '127.0.0.1';
  try {
    if (requestUrl) host = new URL(String(requestUrl)).hostname || host;
  } catch {
    /* 기본값 */
  }
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  return `${hubScheme()}://${host}:${cfg.apiPort}`;
}

/**
 * HTTPS 허브(자체 서명 인증서 — src/util/hub-tls.ts)일 때 클라이언트가 믿을 인증서 파일. Claude Code 설정과 **같은**
 * `NODE_EXTRA_CA_CERTS`(10-19 실측: `~/.claude/settings.json` env 에 두면 Bash · PowerShell 툴에도 보인다) · 없으면
 * `~/.claude/mcphub-ca.pem`(설정 스크립트가 두는 자리). HTTP 허브면 아무것도 붙이지 않는다(옛 명령 그대로).
 */
export const CLIENT_CA_BASH = '"${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}"';
export const CLIENT_CA_PS = '"$env:NODE_EXTRA_CA_CERTS"';
const PY_CA_CTX =
  "ssl.create_default_context(cafile=os.environ.get('NODE_EXTRA_CA_CERTS') or os.path.expanduser('~/.claude/mcphub-ca.pem'))";
const isHttps = (url: string) => url.startsWith('https://');

/** 업로드 명령 — `<FILE>` 을 로컬 경로로 바꿔 실행한다. PowerShell 5 의 `curl` 은 별칭이라 `curl.exe` 를 따로 둔다. */
export function uploadCommands(url: string): Record<string, string> {
  if (isHttps(url)) {
    const win = `curl.exe -fsS --cacert ${CLIENT_CA_PS} -T "<FILE>" -H "Content-Type: application/octet-stream" "${url}"`;
    return {
      curl: `curl -fsS --cacert ${CLIENT_CA_BASH} -T "<FILE>" -H "Content-Type: application/octet-stream" "${url}"`,
      windows_curl: win,
      // PowerShell 5 의 Invoke-WebRequest 는 호출마다 인증서를 줄 수 없다(자체 서명) — curl.exe 로(Windows 10+ 기본)
      powershell: win,
      python3:
        `python3 -c "import sys,os,ssl,urllib.request as u;c=${PY_CA_CTX};print(u.urlopen(u.Request(sys.argv[2],data=open(sys.argv[1],'rb').read(),` +
        `method='PUT',headers={'Content-Type':'application/octet-stream'}),context=c).read().decode())" "<FILE>" "${url}"`,
    };
  }
  return {
    curl: `curl -fsS -T "<FILE>" -H "Content-Type: application/octet-stream" "${url}"`,
    windows_curl: `curl.exe -fsS -T "<FILE>" -H "Content-Type: application/octet-stream" "${url}"`,
    powershell: `Invoke-WebRequest -Method Put -InFile "<FILE>" -ContentType "application/octet-stream" -Uri "${url}" -UseBasicParsing`,
    python3:
      `python3 -c "import sys,urllib.request as u;print(u.urlopen(u.Request(sys.argv[2],data=open(sys.argv[1],'rb').read(),` +
      `method='PUT',headers={'Content-Type':'application/octet-stream'})).read().decode())" "<FILE>" "${url}"`,
  };
}

/** 받기 명령의 멈춤 감지 — 30초 동안 한 바이트도 안 오면 curl 이 끊는다. 시험이 이 글을 찾아 시간만 줄여 진짜 curl 로 돌린다. */
export const STALL_FLAGS = '--speed-limit 1 --speed-time 30';
/** 받기 명령의 시도 횟수(처음 포함) · 사이 쉼(초). */
export const DOWNLOAD_TRIES = 6;
const DOWNLOAD_PAUSE_S = 3;

/**
 * 받기 명령 — curl 은 **이어받는다**(10-28 · 소유자 "사무실엔 회색 지대"): `<FILE>.<sha 앞 8>.part` 에 받고(`-C -` = 있으면
 * 그 크기부터 Range) 실패하면 셸 고리가 **curl 을 새로 띄워** 이어받는다(같은 주소는 consumeDownload 의 이어받기 규칙으로 30분 안) ·
 * 끝까지 받았을 때만 `<FILE>` 로 이름을 바꾼다 · 끝내 실패하면 종료 코드가 0 이 아니다(sh `[ $ok = 0 ]` · PowerShell throw).
 * ⛔ curl 의 `--retry` 로 하지 않는다 — 10-28 실측(curl 8.18): curl 안의 다시 시도는 받은 바이트를 버리고 **Range 없이** 처음부터
 *    다시 부른다 → 쓴 주소라 허브가 410(not_resume)으로 거절한다. 새로 띄운 curl 만 조각 크기를 보고 Range 를 싣는다.
 * ⭐ 받는 이름에 **내용 sha 를 넣는 까닭**: `-o "<FILE>"` 에 바로 `-C -` 를 쓰면 같은 경로에 남은 **다른 판**의 파일 뒤에 이 판의
 * 꼬리를 붙여 조용히 섞는다 — sha 가 같은 조각만 이어지므로 새 주소로 다시 받아도 안전하다.
 * 끝까지 받은 조각에 다시 `-C -` 면 서버가 416 을 주고 curl 은 그것을 "이미 다 받음"으로 끝낸다(오류 아님).
 * ⭐ **멈춤 감지**(STALL_FLAGS): 회색 지대에서 흔한 끊김은 연결이 닫히지 않고 **조용히 멈추는** 것이라, 이것이 없으면 curl 이
 * 끝없이 기다리고 다시 시도가 영영 안 걸린다(10-28 실측: 닫히지 않은 연결 하나에 curl 이 30분 넘게 붙어 있었다).
 * ⚠️ 본문을 한 바이트도 못 받고 끊기면 다음 시도에 Range 가 없어 410 — 그때는 새 주소(request_file_download)로 같은 명령.
 * python3 · 평문 허브의 Invoke-WebRequest 는 예전처럼 한 번에 처음부터 받는다.
 */
export function downloadCommands(url: string, sha256?: string | null): Record<string, string> {
  const part = `"<FILE>.${(sha256 ?? '').slice(0, 8) || 'dl'}.part"`;
  const get = (bin: string, ca: string) => `${bin} -fsS${ca} -C - ${STALL_FLAGS} -o ${part} "${url}"`;
  const tries = Array.from({ length: DOWNLOAD_TRIES }, (_, i) => i + 1).join(' ');
  // sh · bash · zsh 공통(POSIX) — 고리 뒤의 [ ] 가 명령의 종료 코드(같은 경로의 옛 파일을 보고 성공으로 속지 않는다)
  const sh = (ca: string) =>
    `ok=1; for i in ${tries}; do ${get('curl', ca)} && { mv -f ${part} "<FILE>"; ok=$?; break; }; sleep ${DOWNLOAD_PAUSE_S}; done; [ $ok = 0 ]`;
  const ps = (ca: string) =>
    `$ok=$false; foreach ($i in 1..${DOWNLOAD_TRIES}) { ${get('curl.exe', ca)}; if ($LASTEXITCODE -eq 0) { Move-Item -Force ${part} "<FILE>"; $ok=$true; break }; Start-Sleep ${DOWNLOAD_PAUSE_S} }; if (-not $ok) { throw 'download failed' }`;
  if (isHttps(url)) {
    const win = ps(` --cacert ${CLIENT_CA_PS}`);
    return {
      curl: sh(` --cacert ${CLIENT_CA_BASH}`),
      windows_curl: win,
      powershell: win,
      python3: `python3 -c "import sys,os,ssl,shutil,urllib.request as u;c=${PY_CA_CTX};shutil.copyfileobj(u.urlopen(sys.argv[1],context=c),open(sys.argv[2],'wb'))" "${url}" "<FILE>"`,
    };
  }
  return {
    curl: sh(''),
    windows_curl: ps(''),
    powershell: `Invoke-WebRequest -Uri "${url}" -OutFile "<FILE>" -UseBasicParsing`,
    python3: `python3 -c "import sys,urllib.request as u;u.urlretrieve(sys.argv[1],sys.argv[2])" "${url}" "<FILE>"`,
  };
}

export const VERIFY_COMMANDS: Record<string, string> = {
  linux: 'sha256sum "<FILE>"',
  macos: 'shasum -a 256 "<FILE>"',
  windows: 'certutil -hashfile "<FILE>" SHA256',
  powershell: 'Get-FileHash "<FILE>" -Algorithm SHA256',
};

// ─── 디스크 ─────────────────────────────

const bytesPath = (cfg: FilesConfig, versionId: string) => path.join(cfg.dir, versionId);
const partPath = (cfg: FilesConfig, versionId: string) =>
  path.join(cfg.dir, 'tmp', `${versionId}.part`);

function removeQuietly(p: string): void {
  try {
    fs.rmSync(p, { force: true });
  } catch {
    /* 윈도우에서 쓰는 중이면 EBUSY — 남은 조각은 해가 없다(DB 가 가리키지 않는다) */
  }
}

/** 그 판의 바이트가 디스크에 있으면 경로, 없으면 null. */
export function versionBytesPath(cfg: FilesConfig, versionId: string): string | null {
  const p = bytesPath(cfg, versionId);
  return fs.existsSync(p) ? p : null;
}

// ─── DB: 조회 ─────────────────────────────

export type FileRow = typeof hubFiles.$inferSelect;
export type VersionRow = typeof hubFileVersions.$inferSelect;
const iso = (ms: number) => new Date(ms).toISOString();

export function workspaceExists(ws: string): boolean {
  return !!db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, ws)).get();
}

/** 그 워크스페이스에 등록된(삭제 안 된) 에이전트인가 — 파일 툴의 신원 요건. */
export function memberOf(ws: string, agentId: string): boolean {
  const a = db
    .select({ ws: agents.workspaceId, status: agents.status })
    .from(agents)
    .where(eq(agents.id, agentId))
    .get();
  return !!a && a.ws === ws && a.status !== 'deleted';
}

/** 등록된(삭제 안 된) 에이전트인가 — 세션 고정 신원이 실재할 때만 그걸로 거부한다(오타로 고정된 세션을 막지 않게). */
export function agentExists(agentId: string): boolean {
  const a = db.select({ s: agents.status }).from(agents).where(eq(agents.id, agentId)).get();
  return !!a && a.s !== 'deleted';
}

/** 보관 중(ready)인 판 바이트의 합 — `ws` 를 주면 그 워크스페이스만. 옛 판도 센다. */
export function usedBytes(ws?: string): number {
  const ready = eq(hubFileVersions.status, 'ready');
  const r = db
    .select({ n: sql<number>`COALESCE(SUM(${hubFileVersions.size}), 0)` })
    .from(hubFileVersions)
    .innerJoin(hubFiles, eq(hubFiles.id, hubFileVersions.fileId))
    .where(ws ? and(ready, eq(hubFiles.workspaceId, ws)) : ready)
    .get();
  return Number(r?.n ?? 0);
}

export interface Storage {
  workspaceUsed: number;
  workspaceLimit: number;
  hubUsed: number;
  hubLimit: number;
  maxFile: number;
  /** 지금 이 워크스페이스에 더 넣을 수 있는 양 — 워크스페이스·허브 상한 중 작은 쪽. */
  remaining: number;
}

export function storageOf(ws: string, cfg: FilesConfig): Storage {
  const workspaceUsed = usedBytes(ws);
  const hubUsed = usedBytes();
  return {
    workspaceUsed,
    workspaceLimit: cfg.workspaceBytes,
    hubUsed,
    hubLimit: cfg.totalBytes,
    maxFile: cfg.maxBytes,
    remaining: Math.max(0, Math.min(cfg.workspaceBytes - workspaceUsed, cfg.totalBytes - hubUsed)),
  };
}

export function getFile(ws: string, id: string): FileRow | undefined {
  return db
    .select()
    .from(hubFiles)
    .where(and(eq(hubFiles.workspaceId, ws), eq(hubFiles.id, id)))
    .get();
}

/** 대시보드용 — 파일 id 는 전역 유일이라 워크스페이스 없이 찾는다. */
export function getFileById(id: string): FileRow | undefined {
  return db.select().from(hubFiles).where(eq(hubFiles.id, id)).get();
}

/** 이 에이전트가 이 파일을 볼 수 있나 — 공용이면 누구나(워크스페이스 소속은 호출자가 이미 확인), 자신만이면 계보. */
export function canSee(file: FileRow, agentId: string): boolean {
  return file.scope === 'workspace' || inLineage(agentId, file.ownerAgentId);
}

/** 최신 판 = ready 중 가장 큰 번호. */
export function latestVersion(fileId: string): VersionRow | undefined {
  return db
    .select()
    .from(hubFileVersions)
    .where(and(eq(hubFileVersions.fileId, fileId), eq(hubFileVersions.status, 'ready')))
    .orderBy(desc(hubFileVersions.version))
    .limit(1)
    .get();
}

export function getVersion(fileId: string, version: number): VersionRow | undefined {
  return db
    .select()
    .from(hubFileVersions)
    .where(and(eq(hubFileVersions.fileId, fileId), eq(hubFileVersions.version, version)))
    .get();
}

/**
 * 판 하나의 칸 목록(아홉 칸 · 이 순서) — REST(camelCase)는 그대로 · MCP list_file_versions 는 snakeKeys 로(src/machines 선례 —
 * 두 입구가 같은 값 하나에서 각자 표기만 바꾼다 · 리포트 #2211 §05 · 묶음 G3 — 칸 목록을 손으로 두 벌 적었다).
 */
export function versionView(v: VersionRow) {
  return {
    version: v.version,
    status: v.status,
    size: v.size,
    sha256: v.sha256,
    uploadedBy: v.uploadedBy,
    baseVersion: v.baseVersion,
    note: v.note,
    completedAt: v.completedAt,
    deletedAt: v.deletedAt,
  };
}

/** 번호가 매겨진 판(ready·deleted) — 최신부터. 끝내 안 온 시도(failed·pending)는 이력이 아니다. */
export function listVersions(fileId: string): VersionRow[] {
  return db
    .select()
    .from(hubFileVersions)
    .where(and(eq(hubFileVersions.fileId, fileId), isNotNull(hubFileVersions.version)))
    .orderBy(desc(hubFileVersions.version))
    .all();
}

export function pendingUploads(fileId: string): number {
  const r = db
    .select({ n: sql<number>`COUNT(*)` })
    .from(hubFileVersions)
    .where(and(eq(hubFileVersions.fileId, fileId), eq(hubFileVersions.status, 'pending')))
    .get();
  return Number(r?.n ?? 0);
}

export interface FileSummary {
  file: FileRow;
  latest: VersionRow | undefined;
  /** 보관 중(ready)인 판 수 */
  versions: number;
  pending: number;
}

/**
 * 워크스페이스의 살아 있는 파일 — 최근에 바뀐 것부터. `viewer` 를 주면 그 에이전트가 볼 수 있는 것만
 * (자신만 파일은 계보만), 안 주면 전부(대시보드 = 사용자). `includePending` 이 아니면 아직 판이 없는 자리는 뺀다.
 */
export function listFiles(
  ws: string,
  opts: {
    viewer?: string;
    limit: number;
    includePending: boolean;
    offset?: number;
    /** 이 id 만(대시보드 꼬리표 거르기 · src/files/tags.ts fileIdsWithTag — limit 을 자르기 전에 거른다 · 에이전트 툴은 안 준다) */
    onlyIds?: ReadonlySet<string>;
  },
): FileSummary[] {
  const files = db
    .select()
    .from(hubFiles)
    .where(and(eq(hubFiles.workspaceId, ws), eq(hubFiles.status, 'active')))
    .all();
  const seen = new Map<string, boolean>(); // 소유자별 계보 판정을 한 번만
  const visible = (f: FileRow) => {
    if (!opts.viewer || f.scope === 'workspace') return true;
    if (!seen.has(f.ownerAgentId)) seen.set(f.ownerAgentId, inLineage(opts.viewer, f.ownerAgentId));
    return seen.get(f.ownerAgentId)!;
  };
  const out: FileSummary[] = [];
  for (const file of files) {
    if (opts.onlyIds && !opts.onlyIds.has(file.id)) continue;
    if (!visible(file)) continue;
    const latest = latestVersion(file.id);
    const pending = pendingUploads(file.id);
    if (!latest && !opts.includePending) continue;
    const versions = listVersions(file.id).filter((v) => v.status === 'ready').length;
    out.push({ file, latest, versions, pending });
  }
  const at = (s: FileSummary) => s.latest?.completedAt ?? s.file.createdAt;
  out.sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0));
  const from = opts.offset ?? 0;
  return out.slice(from, from + opts.limit);
}

/** 볼 수 있는 파일 수(list_files 의 total — offset · limit 적용 전) */
export function countVisibleFiles(ws: string, opts: { viewer?: string; includePending: boolean }): number {
  return listFiles(ws, { ...opts, limit: Number.MAX_SAFE_INTEGER }).length;
}

// ─── DB: 쓰기 (에이전트) ─────────────────────────────

/** 새 파일 + 첫 판 자리(pending) + 1회용 업로드 토큰. 워크스페이스·신원·크기 검사는 호출자가 이미 했다. */
export function createFileUpload(
  opts: {
    workspace: string;
    name: string;
    scope: Scope;
    by: string;
    note?: string;
    size?: number;
    sha256?: string;
    /** 주소를 받은 세션의 로그인(2a-2 ④ · 머리 주석) — 없으면 묶지 않는다 */
    login?: LoginRef;
  },
  cfg: FilesConfig,
  now = Date.now(),
): { file: FileRow; version: VersionRow; token: string; tokenExpiresAt: string } {
  const fileId = newFileId();
  const versionId = newVersionId();
  const { token, hash } = newToken();
  const tokenExpiresAt = iso(now + cfg.tokenTtlMs);
  db.transaction(
    (tx) => {
      tx.insert(hubFiles)
        .values({
          id: fileId,
          workspaceId: opts.workspace,
          name: opts.name,
          scope: opts.scope,
          ownerAgentId: opts.by,
          createdBy: opts.by,
          status: 'active',
          createdAt: iso(now),
        })
        .run();
      tx.insert(hubFileVersions)
        .values({
          id: versionId,
          fileId,
          status: 'pending',
          declaredSize: opts.size ?? null,
          declaredSha256: opts.sha256 ? opts.sha256.toLowerCase() : null,
          note: opts.note ?? null,
          uploadedBy: opts.by,
          createdAt: iso(now),
        })
        .run();
      tx.insert(hubFileTokens)
        .values({
          tokenHash: hash,
          versionId,
          kind: 'upload',
          issuedTo: opts.by,
          createdAt: iso(now),
          expiresAt: tokenExpiresAt,
          ...boundTo(opts.login),
        })
        .run();
    },
    { behavior: 'immediate' },
  );
  return {
    file: getFile(opts.workspace, fileId)!,
    version: db.select().from(hubFileVersions).where(eq(hubFileVersions.id, versionId)).get()!,
    token,
    tokenExpiresAt,
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A file out of bytes the hub has already — a moment a person captured in a scenario (src/scenarios/captures.ts). No address is handed out: its
 * version 1 is ready at once. `also` writes what belongs to the file, in the same transaction: both are there or neither.
 * As with an upload the bytes reach their place on the disk first, and are taken away again when the rest does not work out.
 */
export async function keepFile(
  opts: { workspace: string; name: string; scope: Scope; by: string; note: (fileId: string) => string; bytes: Buffer },
  cfg: FilesConfig,
  also: (tx: Tx, fileId: string) => void,
  now = Date.now(),
): Promise<{ ok: true; fileId: string; name: string } | Refusal> {
  const { workspace, name, scope, by, bytes } = opts;
  const size = bytes.length;
  if (size > cfg.maxBytes) return refuse(413, 'file_too_large', tr`파일당 상한(${cfg.maxBytes}B)을 넘었습니다.`, { max_bytes: cfg.maxBytes });
  const [fileId, versionId] = [newFileId(), newVersionId()];
  const part = partPath(cfg, versionId);
  try {
    await fs.promises.mkdir(path.join(cfg.dir, 'tmp'), { recursive: true });
    await fs.promises.writeFile(part, bytes, { flag: 'wx' });
    await fs.promises.rename(part, bytesPath(cfg, versionId));
  } catch (e) {
    removeQuietly(part);
    return writeFailed({ id: versionId }, 'write', e);
  }
  const at = iso(now);
  // null = everything is written · still undefined at the end = it was thrown out of the transaction
  let full: Refusal | null | undefined;
  try {
    full = db.transaction(
      (tx): Refusal | null => {
        const st = storageOf(workspace, cfg);
        const [wsLeft, hubLeft] = [Math.max(0, st.workspaceLimit - st.workspaceUsed), Math.max(0, st.hubLimit - st.hubUsed)];
        if (size > wsLeft) return storageFullRefusal('workspace', wsLeft);
        if (size > hubLeft) return storageFullRefusal('hub', hubLeft);
        tx.insert(hubFiles).values({ id: fileId, workspaceId: workspace, name, scope, ownerAgentId: by, createdBy: by, status: 'active', createdAt: at }).run();
        tx.insert(hubFileVersions)
          .values({ id: versionId, fileId, version: 1, status: 'ready', size, sha256: createHash('sha256').update(bytes).digest('hex'), note: opts.note(fileId), uploadedBy: by, createdAt: at, completedAt: at })
          .run();
        also(tx, fileId);
        return null;
      },
      { behavior: 'immediate' },
    );
  } finally {
    if (full !== null) discardBytes(cfg, versionId);
  }
  return full ?? { ok: true, fileId, name };
}

/** 기존 파일의 새 판 자리(pending) + 1회용 업로드 토큰. 바탕 판 검사는 호출자가 이미 했다(끝날 때 다시 본다). */
export function createVersionUpload(
  opts: {
    file: FileRow;
    by: string;
    baseVersion: number;
    note?: string;
    size?: number;
    sha256?: string;
    /** 주소를 받은 세션의 로그인(2a-2 ④) — 없으면 묶지 않는다 */
    login?: LoginRef;
  },
  cfg: FilesConfig,
  now = Date.now(),
): { version: VersionRow; token: string; tokenExpiresAt: string } {
  const versionId = newVersionId();
  const { token, hash } = newToken();
  const tokenExpiresAt = iso(now + cfg.tokenTtlMs);
  db.transaction(
    (tx) => {
      tx.insert(hubFileVersions)
        .values({
          id: versionId,
          fileId: opts.file.id,
          baseVersion: opts.baseVersion,
          status: 'pending',
          declaredSize: opts.size ?? null,
          declaredSha256: opts.sha256 ? opts.sha256.toLowerCase() : null,
          note: opts.note ?? null,
          uploadedBy: opts.by,
          createdAt: iso(now),
        })
        .run();
      tx.insert(hubFileTokens)
        .values({
          tokenHash: hash,
          versionId,
          kind: 'upload',
          issuedTo: opts.by,
          createdAt: iso(now),
          expiresAt: tokenExpiresAt,
          ...boundTo(opts.login),
        })
        .run();
    },
    { behavior: 'immediate' },
  );
  return {
    version: db.select().from(hubFileVersions).where(eq(hubFileVersions.id, versionId)).get()!,
    token,
    tokenExpiresAt,
  };
}

export function createDownloadToken(
  version: VersionRow,
  by: string,
  cfg: FilesConfig,
  now = Date.now(),
  login?: LoginRef,
): { token: string; expiresAt: string } {
  const { token, hash } = newToken();
  const expiresAt = iso(now + cfg.tokenTtlMs);
  db.insert(hubFileTokens)
    .values({
      tokenHash: hash,
      versionId: version.id,
      kind: 'download',
      issuedTo: by,
      createdAt: iso(now),
      expiresAt,
      ...boundTo(login),
    })
    .run();
  return { token, expiresAt };
}

/** 토큰 줄에 적을 로그인 칸(2a-2 ④) — 없으면 둘 다 NULL(지금과 같다) */
function boundTo(login: LoginRef | undefined): { familyId: string | null; deviceTokenId: string | null } {
  return { familyId: login?.familyId ?? null, deviceTokenId: login?.deviceTokenId ?? null };
}

/**
 * 주소를 받은 로그인이 끝났나(2a-2 ④) — 끝났으면 그 로그인(가족 · 기기 토큰 id) · 묶이지 않은 주소 = null.
 * 끝 판정은 그 로그인의 것 그대로(가족 = familyLive · 기기 토큰 = deviceTokenEnded) · 줄이 없으면 끝난 쪽으로(FK 라 없을 일은 없다).
 */
export function issuedLoginEnded(t: { familyId: string | null; deviceTokenId: string | null }, now: number): string | null {
  if (t.familyId) {
    const f = db
      .select({
        startedAt: oauthFamilies.startedAt,
        absoluteAt: oauthFamilies.absoluteAt,
        lastCallAt: oauthFamilies.lastCallAt,
        extendedAt: oauthFamilies.extendedAt,
        endedAt: oauthFamilies.endedAt,
      })
      .from(oauthFamilies)
      .where(eq(oauthFamilies.id, t.familyId))
      .get();
    if (!f || !familyLive(f, new Date(now))) return t.familyId;
  }
  if (t.deviceTokenId) {
    const d = db
      .select({ revokedAt: deviceTokens.revokedAt, expiresAt: deviceTokens.expiresAt })
      .from(deviceTokens)
      .where(eq(deviceTokens.id, t.deviceTokenId))
      .get();
    if (!d || deviceTokenEnded(d, new Date(now))) return t.deviceTokenId;
  }
  return null;
}

export type Refusal = {
  ok: false;
  status: number;
  error: string;
  message: string;
  extra?: Record<string, unknown>;
  /** 본문을 **다 읽기 전에** 거부했다 — 응답에 `Connection: close` 를 붙여 남은 본문을 받지 않고 끊는다. */
  closeConnection?: boolean;
  /** 로그에만 남기는 까닭(응답엔 안 싣는다) — 예: login_ended(2a-2 ④) · 이어받기 거절(not_resume · other_ip …) */
  why?: string;
  /** 거절한 주소의 판 · 파일(로그용) */
  versionId?: string;
  fileId?: string;
};
/** 주소를 받은 쪽(hub_file_tokens — 에이전트 + 그 세션의 로그인) — 받기의 열람 기록(3단계 ② D · src/auth/agent-reads.ts)이 "누구"로 적는다 */
export interface IssuedBy {
  agentId: string;
  familyId: string | null;
  deviceTokenId: string | null;
}
export type Consumed = { ok: true; file: FileRow; version: VersionRow; issued: IssuedBy } | Refusal;

const refuse = (
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>,
): Refusal => ({
  ok: false,
  status,
  error,
  message,
  extra,
});

/** 만료된 주소의 응답 — 로그인이 끝난 주소도 **이것과 같다**(2a-2 ④ · 클라이언트에겐 "툴을 다시 불러 새 주소를") */
const expiredRefusal = (): Refusal =>
  refuse(410, 'token_expired', tr`주소가 만료됐습니다 — 툴을 다시 불러 새 주소를 받으세요.`);

/**
 * 토큰을 **쓴다** — 모양·존재·종류·재사용·만료·로그인(2a-2 ④)·판·파일 상태를 보고, 통과하면 그 자리에서 used_at 을 찍는다.
 * immediate 트랜잭션이라 같은 토큰으로 동시에 온 두 요청 중 하나만 지나간다.
 */
export function consumeToken(
  token: string,
  kind: 'upload' | 'download',
  now = Date.now(),
): Consumed {
  if (!isTokenShape(token)) return refuse(404, 'token_not_found', tr`전송 주소가 올바르지 않습니다.`);
  const hash = hashToken(token);
  return db.transaction(
    (tx): Consumed => {
      const t = tx.select().from(hubFileTokens).where(eq(hubFileTokens.tokenHash, hash)).get();
      if (!t || t.kind !== kind)
        return refuse(404, 'token_not_found', tr`전송 주소가 올바르지 않습니다.`);
      if (t.usedAt)
        return refuse(410, 'token_used', tr`이미 쓴 주소입니다 — 툴을 다시 불러 새 주소를 받으세요.`);
      if (Date.parse(t.expiresAt) <= now) return expiredRefusal();
      // 2a-2 ④ — 주소를 받은 로그인이 끝났으면 만료와 **같은 응답**(까닭은 로그만 · 쓴 표시도 안 찍는다)
      const ended = issuedLoginEnded(t, now);
      if (ended) {
        const v = tx.select({ fileId: hubFileVersions.fileId }).from(hubFileVersions).where(eq(hubFileVersions.id, t.versionId)).get();
        return { ...expiredRefusal(), why: 'login_ended', versionId: t.versionId, ...(v ? { fileId: v.fileId } : {}) };
      }
      const version = tx
        .select()
        .from(hubFileVersions)
        .where(eq(hubFileVersions.id, t.versionId))
        .get();
      const file = version
        ? tx.select().from(hubFiles).where(eq(hubFiles.id, version.fileId)).get()
        : undefined;
      if (!version || !file || file.status !== 'active')
        return refuse(410, 'file_unavailable', tr`파일이 없습니다.`);
      if (kind === 'upload' && version.status !== 'pending') {
        return refuse(
          410,
          'file_unavailable',
          tr`이 업로드 자리는 이미 ${version.status} 입니다 — 새로 요청하세요.`,
        );
      }
      if (kind === 'download' && version.status !== 'ready') {
        return refuse(410, 'file_unavailable', tr`이 판은 내줄 수 없습니다(상태 ${version.status}).`);
      }
      tx.update(hubFileTokens)
        .set({ usedAt: iso(now) })
        .where(and(eq(hubFileTokens.tokenHash, hash), isNull(hubFileTokens.usedAt)))
        .run();
      return { ok: true, file, version, issued: { agentId: t.issuedTo, familyId: t.familyId, deviceTokenId: t.deviceTokenId } };
    },
    { behavior: 'immediate' },
  );
}

// ─── 받기 이어받기(Range · 10-28 · 소유자 "사무실엔 회색 지대 — 이어받기 · 끊김 · 다시 시도 · 완료 로그") ─────────────
// 준비된(ready) 판의 바이트는 바뀌지 않는다 → 범위로 나눠 보내도 섞일 일이 없다(합쳐서 sha256 이 같다 — 명령이 끝에 대조).

/**
 * `Range` 머리 → 보낼 범위. 하나짜리만 받는다: `bytes=N-` · `bytes=N-M` · `bytes=-K`(끝에서 K).
 * null = 범위 없음 · 못 읽음 · 여러 범위 → **전체를 200 으로**(RFC 9110 — 서버는 Range 를 무시할 수 있다).
 * 'unsatisfiable' = 시작이 크기 이상(416 · Content-Range: bytes 크기 앞에 별표).
 */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const k = Number(m[2]);
    if (k === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - k), end: size - 1 };
  }
  const start = Number(m[1]);
  if (start >= size) return 'unsatisfiable'; // 먼저 — `bytes=크기-` 의 끝 기본값(크기-1)이 시작보다 작아 "거꾸로"로 읽히지 않게
  const end = m[2] === '' ? size - 1 : Number(m[2]);
  if (end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

/** 이어받기 판정용 — `bytes=N-…` 의 N(끝에서 K 꼴 · 못 읽음 = null). */
export function rangeStartOf(header: string | undefined): number | null {
  const m = /^bytes=(\d+)-\d*$/.exec((header ?? '').trim());
  return m ? Number(m[1]) : null;
}

/**
 * 쓴 주소를 다시 내줄 만한 **이어받기**인가 — `bytes=N-…`(N > 0)이고, 라우트가 그 범위를 **실제로 따를 때만**(같은 parseRange ·
 * 같은 크기): 206 조각(시작 N) 또는 416(다 받은 조각 · 바이트 0 — curl 이 "이미 다 받음"으로 끝낸다 · 예전 그대로).
 * ⛔ parseRange 가 무시하는 Range(거꾸로 된 `bytes=1-0` → null → 통째 200)는 이어받기가 아니다 — 옛 판정은 rangeStartOf 만 봐서
 * 쓴 주소로 파일 전체를 다시 받게 했다(중-1 · 리포트 #2211 · 11-12). 끝에서 K 꼴(`bytes=-K`)은 예전처럼 이어받기가 아니다.
 */
export function isResumeRange(header: string | undefined, size: number): boolean {
  const start = rangeStartOf(header);
  return start !== null && start > 0 && parseRange(header, size) !== null;
}

/** 쓴 받기 주소의 이어받기 기억 — 프로세스 안(토큰 sha → 첫 사용). 재기동이면 사라진다 → 새 주소 + 같은 명령. */
interface ResumeGrant {
  versionId: string;
  /** 그 판의 크기(ready 판은 늘 있다) — 이어받기 판정이 라우트와 같은 범위를 읽게(isResumeRange) */
  size: number | null;
  ip: string;
  firstAt: number;
  tries: number;
}
const resumeGrants = new Map<string, ResumeGrant>();

export type DownloadConsumed =
  /** issued = 첫 시도에만(이어받기는 같은 받기 — 열람 기록을 다시 적지 않는다) */
  | { ok: true; file: FileRow; version: VersionRow; attempt: number; issued?: IssuedBy }
  | (Refusal & { why?: string; versionId?: string });

/**
 * 받기 주소를 **쓴다** — 처음이면 consumeToken 그대로(used_at · 동시 두 요청 중 하나만) + 이어받기 기억.
 * 이미 쓴 주소면 **끊긴 받기를 이어받는 것일 때만** 다시 내준다: 같은 소켓 주소 · Range 가 이어받기(isResumeRange — 시작 > 0 이고 라우트가 따르는 범위) · 첫 사용 뒤 resumeMs 안 ·
 * 주소를 받은 로그인이 살아 있다(2a-2 ④ — 끝났으면 만료와 같은 410 + why login_ended) · 그 판이 아직 ready · 파일 active.
 * 아니면 예전처럼 410 token_used(+ why — 로그에 남긴다).
 * ⚠️ 같은 주소(IP)는 NAT 뒤 다른 기계를 못 가른다(10-15 맥 · 우분투가 같은 .115 로 보인 적 있다) — 이어받기 창 안의 그만큼은 받아들인 것.
 */
export function consumeDownload(
  token: string,
  ip: string,
  range: string | undefined,
  now = Date.now(),
  resumeMs = filesConfig().resumeMs,
): DownloadConsumed {
  const first = consumeToken(token, 'download', now);
  const hash = isTokenShape(token) ? hashToken(token) : '';
  // 지난 기억을 치우기 **전에** 꺼낸다 — 창이 지난 이어받기를 no_grant 가 아니라 window 로 적으려고(로그로 가른다).
  const g = first.ok ? undefined : resumeGrants.get(hash);
  for (const [k, old] of resumeGrants) if (now - old.firstAt > resumeMs) resumeGrants.delete(k);
  if (first.ok) {
    resumeGrants.set(hash, { versionId: first.version.id, size: first.version.size, ip, firstAt: now, tries: 1 });
    return { ...first, attempt: 1 };
  }
  if (first.error !== 'token_used') return first;
  const why = !g
    ? 'no_grant'
    : g.ip !== ip
      ? 'other_ip'
      : g.size === null || !isResumeRange(range, g.size)
        ? 'not_resume'
        : now - g.firstAt > resumeMs
          ? 'window'
          : '';
  if (why || !g) {
    return {
      ...first,
      message:
        tr`이미 쓴 주소입니다 — 끊긴 받기라면 request_file_download 를 다시 불러 **같은 명령**을 실행하세요(이미 받은 만큼은 건너뜁니다).`,
      why,
      ...(g ? { versionId: g.versionId } : {}),
    };
  }
  // 2a-2 ④ — 이어받기도 주소를 받은 로그인이 살아 있을 때만(만료와 같은 응답 · 까닭 login_ended)
  const bound = db
    .select({ familyId: hubFileTokens.familyId, deviceTokenId: hubFileTokens.deviceTokenId })
    .from(hubFileTokens)
    .where(eq(hubFileTokens.tokenHash, hash))
    .get();
  if (bound && issuedLoginEnded(bound, now)) return { ...expiredRefusal(), why: 'login_ended', versionId: g.versionId };
  const version = db.select().from(hubFileVersions).where(eq(hubFileVersions.id, g.versionId)).get();
  const file = version ? db.select().from(hubFiles).where(eq(hubFiles.id, version.fileId)).get() : undefined;
  if (!version || !file || file.status !== 'active' || version.status !== 'ready') {
    return { ...refuse(410, 'file_unavailable', tr`파일이 없습니다.`), why: 'gone', versionId: g.versionId };
  }
  g.tries++;
  return { ok: true, file, version, attempt: g.tries };
}

/** 시험용 — 이어받기 기억을 비운다(재기동과 같은 꼴). */
export function forgetResumeGrantsForTest(): void {
  resumeGrants.clear();
}

/** 쓰기 스트림을 닫고 **닫힐 때까지** 기다린다 — 윈도우는 열린 파일을 못 지운다(지운 척하고 조각이 남는다). */
function closeStream(out: fs.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (out.closed) return resolve();
    out.once('close', () => resolve());
    out.destroy();
  });
}

const fullHint = (): string =>
  tr`지우기는 사용자가 대시보드에서 합니다(에이전트는 지울 수 없습니다).`;

/** 507 storage_full — 받는 도중(receiveUpload)과 판을 적는 순간(markReady 가 다시 잰 값 · 파일-1)이 같은 글을 쓴다. */
export function storageFullRefusal(scope: 'workspace' | 'hub', left: number): Refusal {
  const where = scope === 'workspace' ? tr`워크스페이스 보관소가` : tr`허브 보관소 전체가`;
  return refuse(507, 'storage_full', tr`${where} 찼습니다(남은 ${left}B). ${fullHint()}`, {
    scope,
    remaining_bytes: left,
  });
}

/**
 * 500 storage_write_failed — 허브가 받은 바이트를 디스크에 못 썼다(조각 열기 · 쓰기 · 최종 자리로 옮기기 · 폴더 만들기 · 리포트 #2211 파일-6).
 * 클라이언트 쪽 끊김(400 upload_interrupted "다시 보내세요")과 가른다 — 허브 쪽 문제라 다시 보내도 같을 수 있다. 까닭(errno)은 로그에만.
 */
function writeFailed(version: Pick<VersionRow, 'id'>, step: string, e: unknown): Refusal {
  const code = (e as NodeJS.ErrnoException | undefined)?.code ?? '-';
  log(EV.files.writeFailed, { versionId: version.id, step, code, message: errorMessage(e) }, { err: e });
  return {
    ...refuse(
      500,
      'storage_write_failed',
      tr`허브가 받은 바이트를 디스크에 쓰지 못했습니다(허브 쪽 문제 — 다시 보내도 같을 수 있습니다). 허브 운영자에게 알리세요.`,
    ),
    // 본문을 다 읽기 전일 수 있다(폴더 · 조각 열기 · 쓰기 실패) — 상한을 넘은 거절처럼 남은 본문(최대 수백 MB)을 받아 버리지 않고 끊는다
    closeConnection: true,
  };
}

/**
 * 업로드 바이트를 받아 디스크에 쓴다 — **세면서** 받는다(파일당 상한·워크스페이스·허브 용량·선언 크기 중 가장 작은
 * 선을 넘는 순간 끊는다). 성공하면 바이트가 최종 자리(`<dir>/<판 id>`)에 있고 크기·sha256 을 돌려준다.
 * 실패하면 흔적을 지운다. ⚠️ 여기서 잰 용량은 시작 때 값이다 — 동시에 받는 다른 업로드가 있으면 판을 적는 순간(markReady) 다시 잰다.
 */
export async function receiveUpload(
  file: FileRow,
  version: VersionRow,
  body: NodeJS.ReadableStream,
  cfg: FilesConfig,
): Promise<{ ok: true; size: number; sha256: string } | Refusal> {
  try {
    fs.mkdirSync(path.join(cfg.dir, 'tmp'), { recursive: true });
  } catch (e) {
    return writeFailed(version, 'mkdir', e);
  }
  const st = storageOf(file.workspaceId, cfg);
  const wsLeft = Math.max(0, st.workspaceLimit - st.workspaceUsed);
  const hubLeft = Math.max(0, st.hubLimit - st.hubUsed);
  const caps: [number, Refusal][] = [
    [
      cfg.maxBytes,
      refuse(413, 'file_too_large', tr`파일당 상한(${cfg.maxBytes}B)을 넘었습니다.`, {
        max_bytes: cfg.maxBytes,
      }),
    ],
    [wsLeft, storageFullRefusal('workspace', wsLeft)],
    [hubLeft, storageFullRefusal('hub', hubLeft)],
  ];
  if (version.declaredSize != null) {
    caps.push([
      version.declaredSize,
      refuse(
        422,
        'size_mismatch',
        tr`요청 때 밝힌 크기(${version.declaredSize}B)보다 많이 왔습니다.`,
        {
          declared: version.declaredSize,
        },
      ),
    ]);
  }
  caps.sort((a, b) => a[0] - b[0]);
  const [limit, onExceed] = caps[0];

  const part = partPath(cfg, version.id);
  const hash = createHash('sha256');
  let size = 0;
  const out = fs.createWriteStream(part, { flags: 'wx' });
  // ⛔ stream.pipeline 을 쓰지 않는다 — 한도를 넘어 에러를 내면 pipeline 이 **요청 스트림까지 파괴**해, 413/422 를
  //    보내지 못하고 클라이언트는 이유 없는 연결 끊김만 본다(실측: inject 가 영영 안 돌아왔다). 여기선 읽기만
  //    멈추고 거부를 돌려주며, 라우트가 `Connection: close` 로 남은 본문을 받지 않고 끊는다.
  // 'interrupted' = 클라이언트 쪽(끊김 · 본문 오류) · { diskError } = 허브 쪽(조각을 못 열었거나 못 썼다 — 파일-6)
  type Outcome = 'ok' | 'interrupted' | { diskError: unknown } | Refusal;
  const outcome = await new Promise<Outcome>((resolve) => {
    let settled = false;
    let ended = false;
    const settle = (v: Outcome) => {
      if (settled) return;
      settled = true;
      body.removeListener('data', onData);
      resolve(v);
    };
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        body.pause();
        settle({ ...onExceed, closeConnection: true });
        return;
      }
      hash.update(chunk);
      if (!out.write(chunk)) {
        body.pause();
        out.once('drain', () => {
          if (!settled) body.resume();
        });
      }
    };
    body.on('data', onData);
    body.once('end', () => {
      ended = true;
      out.end();
      out.once('close', () => settle('ok')); // 'finish' 가 아니라 'close' — 핸들이 닫혀야 rename 이 된다(윈도우)
    });
    body.once('error', () => settle('interrupted'));
    body.once('close', () => {
      if (!ended) settle('interrupted'); // 클라이언트가 끊었다
    });
    out.once('error', (e) => settle({ diskError: e })); // 디스크 쪽 — "다시 보내세요" 가 아니다(파일-6)
  });
  if (outcome !== 'ok') {
    await closeStream(out);
    removeQuietly(part);
    if (outcome === 'interrupted') {
      return refuse(
        400,
        'upload_interrupted',
        tr`업로드가 도중에 끊겼습니다 — 새 주소를 받아 다시 보내세요.`,
      );
    }
    if ('diskError' in outcome) return writeFailed(version, 'write', outcome.diskError);
    return outcome;
  }
  const digest = hash.digest('hex');
  if (size === 0) {
    removeQuietly(part);
    return refuse(400, 'empty_upload', tr`빈 업로드입니다 — 파일 경로를 확인하세요.`);
  }
  if (version.declaredSize != null && size !== version.declaredSize) {
    removeQuietly(part);
    return refuse(422, 'size_mismatch', tr`받은 크기가 요청 때 밝힌 크기와 다릅니다.`, {
      declared: version.declaredSize,
      actual: size,
    });
  }
  if (version.declaredSha256 && digest !== version.declaredSha256) {
    removeQuietly(part);
    return refuse(422, 'sha256_mismatch', tr`받은 바이트의 sha256 이 요청 때 밝힌 값과 다릅니다.`, {
      declared: version.declaredSha256,
      actual: digest,
    });
  }
  try {
    fs.renameSync(part, bytesPath(cfg, version.id));
  } catch (e) {
    removeQuietly(part);
    return writeFailed(version, 'rename', e);
  }
  return { ok: true, size, sha256: digest };
}

export type ReadyResult =
  | { ok: true; version: number }
  | { ok: false; reason: 'gone' }
  | { ok: false; reason: 'conflict'; latest: VersionRow | undefined }
  /** 바탕 판을 그 사이 사용자가 지웠다(대시보드) — "다른 판이 먼저"가 아니다(리포트 #2211 파일-6) */
  | { ok: false; reason: 'base_deleted'; latest: VersionRow | undefined }
  /** 판을 적는 순간 다시 잰 용량이 모자란다 — 동시에 받은 다른 업로드가 먼저 적혔다(리포트 #2211 파일-1) */
  | { ok: false; reason: 'full'; refusal: Refusal };

/**
 * pending → ready 와 **판 번호 매기기**를 한 트랜잭션에서. 새 판이면 지금 최신이 바탕 판(`base_version`)인지
 * 다시 본다 — 요청 뒤 끝나기 전에 누가 먼저 새 판을 올렸으면 conflict(호출자가 바이트를 치우고 409) · 바탕 판을 사용자가
 * 지웠으면 base_deleted. 그 사이 사용자가 파일을 지웠으면 gone. 번호는 지운 판까지 포함한 최대 + 1 — **다시 쓰지 않는다**.
 * 용량(워크스페이스 · 허브)도 **이 트랜잭션 안에서 다시 잰다** — receiveUpload 는 시작 때 값으로 세므로 동시에 받은 둘이
 * 상한을 함께 넘을 수 있었다(리포트 #2211 파일-1 · 100B 남은 자리에 80B 둘 → 160B). immediate 라 둘 중 늦은 쪽이 먼저 적힌 판을 본다.
 */
export function markReady(
  versionId: string,
  size: number,
  sha256: string,
  cfg: Pick<FilesConfig, 'workspaceBytes' | 'totalBytes'> = filesConfig(),
  now = Date.now(),
): ReadyResult {
  return db.transaction(
    (tx): ReadyResult => {
      const v = tx.select().from(hubFileVersions).where(eq(hubFileVersions.id, versionId)).get();
      if (!v || v.status !== 'pending') return { ok: false, reason: 'gone' };
      const f = tx.select().from(hubFiles).where(eq(hubFiles.id, v.fileId)).get();
      if (!f || f.status !== 'active') return { ok: false, reason: 'gone' };
      const latest = tx
        .select()
        .from(hubFileVersions)
        .where(and(eq(hubFileVersions.fileId, f.id), eq(hubFileVersions.status, 'ready')))
        .orderBy(desc(hubFileVersions.version))
        .limit(1)
        .get();
      const expected = v.baseVersion ?? null;
      if ((latest?.version ?? null) !== expected) {
        const base =
          expected === null
            ? undefined
            : tx
                .select({ status: hubFileVersions.status })
                .from(hubFileVersions)
                .where(and(eq(hubFileVersions.fileId, f.id), eq(hubFileVersions.version, expected)))
                .get();
        return { ok: false, reason: base?.status === 'deleted' ? 'base_deleted' : 'conflict', latest };
      }
      // 같은 연결 · 같은 트랜잭션의 읽기(usedBytes 는 전역 db 를 쓴다 — better-sqlite3 는 연결 하나라 이 트랜잭션 안이다)
      const wsLeft = Math.max(0, cfg.workspaceBytes - usedBytes(f.workspaceId));
      if (size > wsLeft) return { ok: false, reason: 'full', refusal: storageFullRefusal('workspace', wsLeft) };
      const hubLeft = Math.max(0, cfg.totalBytes - usedBytes());
      if (size > hubLeft) return { ok: false, reason: 'full', refusal: storageFullRefusal('hub', hubLeft) };
      const max = tx
        .select({ n: sql<number | null>`MAX(${hubFileVersions.version})` })
        .from(hubFileVersions)
        .where(eq(hubFileVersions.fileId, f.id))
        .get();
      const n = Number(max?.n ?? 0) + 1;
      tx.update(hubFileVersions)
        .set({ status: 'ready', version: n, size, sha256, completedAt: iso(now) })
        .where(and(eq(hubFileVersions.id, v.id), eq(hubFileVersions.status, 'pending')))
        .run();
      return { ok: true, version: n };
    },
    { behavior: 'immediate' },
  );
}

export function markFailed(versionId: string): void {
  db.update(hubFileVersions)
    .set({ status: 'failed' })
    .where(and(eq(hubFileVersions.id, versionId), eq(hubFileVersions.status, 'pending')))
    .run();
}

export function discardBytes(cfg: FilesConfig, versionId: string): void {
  removeQuietly(bytesPath(cfg, versionId));
}

// ─── DB: 쓰기 (사용자 — 대시보드 관리 라우트에서만) ─────────────────────────────
// ⛔ 에이전트 툴에서 부르지 마라 — 소유자 결정(2026-10-01): 삭제·소유자 변경은 사용자만. 라우트의 문 =
//    사람 세션(src/auth/access.ts) · 툴 쪽엔 삭제가 없다(test/files.test.ts 의 게이트가 고정한다).

/** A captured moment of a scenario holds what a person typed, so it goes with the file they delete (drizzle/0055 · src/scenarios/captures.ts) */
const forgetCapture = (tx: Tx, fileId: string): void => void tx.delete(scenarioCaptures).where(eq(scenarioCaptures.fileId, fileId)).run();

function invalidateTokens(
  tx: Tx,
  versionIds: string[],
  now: number,
): void {
  if (versionIds.length === 0) return;
  tx.update(hubFileTokens)
    .set({ usedAt: iso(now) })
    .where(and(inArray(hubFileTokens.versionId, versionIds), isNull(hubFileTokens.usedAt)))
    .run();
}

/**
 * 판 하나를 지운다 — 행은 남기고(이력) 상태 deleted · 바이트 삭제 · 그 판의 주소 무효화. 남은 ready 판이 없으면
 * 파일도 deleted(빈 파일은 새 판을 받을 바탕이 없다 — 막다른 자리를 남기지 않는다).
 */
export function adminDeleteVersion(
  file: FileRow,
  version: number,
  cfg: FilesConfig,
  now = Date.now(),
): { ok: true; fileDeleted: boolean } | Refusal {
  const v = getVersion(file.id, version);
  if (!v) return refuse(404, 'version_not_found', tr`${file.id} 에 판 ${version} 이 없습니다.`);
  if (v.status !== 'ready')
    return refuse(410, 'version_unavailable', tr`판 ${version} 은 이미 ${v.status} 입니다.`);
  let fileDeleted = false;
  let pendingIds: string[] = [];
  db.transaction(
    (tx) => {
      tx.update(hubFileVersions)
        .set({ status: 'deleted', deletedAt: iso(now) })
        .where(eq(hubFileVersions.id, v.id))
        .run();
      const left = tx
        .select({ n: sql<number>`COUNT(*)` })
        .from(hubFileVersions)
        .where(and(eq(hubFileVersions.fileId, file.id), eq(hubFileVersions.status, 'ready')))
        .get();
      const ids = [v.id];
      if (Number(left?.n ?? 0) === 0) {
        fileDeleted = true;
        pendingIds = tx
          .select({ id: hubFileVersions.id })
          .from(hubFileVersions)
          .where(and(eq(hubFileVersions.fileId, file.id), eq(hubFileVersions.status, 'pending')))
          .all()
          .map((r) => r.id);
        if (pendingIds.length) {
          tx.update(hubFileVersions)
            .set({ status: 'failed' })
            .where(inArray(hubFileVersions.id, pendingIds))
            .run();
        }
        tx.update(hubFiles)
          .set({ status: 'deleted', deletedAt: iso(now) })
          .where(eq(hubFiles.id, file.id))
          .run();
        ids.push(...pendingIds);
      }
      // the captured one is version 1; an agent may have put others on top of it
      if (version === 1) forgetCapture(tx, file.id);
      invalidateTokens(tx, ids, now);
    },
    { behavior: 'immediate' },
  );
  removeQuietly(bytesPath(cfg, v.id));
  for (const id of pendingIds) removeQuietly(partPath(cfg, id));
  return { ok: true, fileDeleted };
}

/** 파일을 통째로 지운다 — 모든 판 deleted(진행 중이던 업로드는 failed) · 바이트 삭제 · 주소 전부 무효화. */
export function adminDeleteFile(
  file: FileRow,
  cfg: FilesConfig,
  now = Date.now(),
): { ok: true; versions: number } | Refusal {
  if (file.status !== 'active')
    return refuse(410, 'file_unavailable', tr`이미 ${file.status} 인 파일입니다.`);
  const rows = db
    .select({ id: hubFileVersions.id, status: hubFileVersions.status })
    .from(hubFileVersions)
    .where(eq(hubFileVersions.fileId, file.id))
    .all();
  db.transaction(
    (tx) => {
      tx.update(hubFiles)
        .set({ status: 'deleted', deletedAt: iso(now) })
        .where(eq(hubFiles.id, file.id))
        .run();
      tx.update(hubFileVersions)
        .set({ status: 'deleted', deletedAt: iso(now) })
        .where(and(eq(hubFileVersions.fileId, file.id), eq(hubFileVersions.status, 'ready')))
        .run();
      tx.update(hubFileVersions)
        .set({ status: 'failed' })
        .where(and(eq(hubFileVersions.fileId, file.id), eq(hubFileVersions.status, 'pending')))
        .run();
      forgetCapture(tx, file.id);
      invalidateTokens(
        tx,
        rows.map((r) => r.id),
        now,
      );
    },
    { behavior: 'immediate' },
  );
  for (const r of rows) {
    removeQuietly(bytesPath(cfg, r.id));
    removeQuietly(partPath(cfg, r.id));
  }
  return { ok: true, versions: rows.filter((r) => r.status === 'ready').length };
}

/** 소유자를 바꾼다(인계로 계보 밖 에이전트가 이어받을 때) — 그 워크스페이스에 등록된 에이전트여야 한다. */
export function adminSetOwner(
  file: FileRow,
  agentId: string,
): { ok: true; previous: string } | Refusal {
  if (file.status !== 'active')
    return refuse(410, 'file_unavailable', tr`이미 ${file.status} 인 파일입니다.`);
  if (!memberOf(file.workspaceId, agentId)) {
    return refuse(
      400,
      'agent_not_in_workspace',
      tr`${agentId} 는 ${file.workspaceId} 에 등록된 에이전트가 아닙니다.`,
    );
  }
  db.update(hubFiles).set({ ownerAgentId: agentId }).where(eq(hubFiles.id, file.id)).run();
  return { ok: true, previous: file.ownerAgentId };
}

// ─── 스위퍼 ─────────────────────────────

/** 업로드 자리를 받고도 이만큼 안 채우면 버린 것으로 본다(토큰 만료 + 느린 업로드 여유). */
const ABANDON_AFTER_MS = 6 * 60 * 60 * 1000;

/**
 * 한 번 쓸기: ① 오래 안 채운 업로드 자리(pending) → failed + 조각 · 최종 자리의 바이트 삭제 ② 첫 판이 끝내 안 온 파일 → abandoned
 * (바이트가 한 번도 없었다) ③ 만료된 지 하루 넘은 토큰 행 삭제.
 * ⛔ **ready 판은 절대 지우지 않는다** — 자동 만료는 없다(소유자 결정: 사용자만 지운다).
 */
export function sweepFilesOnce(cfg: FilesConfig = filesConfig(), now = Date.now()) {
  const abandoned = db
    .select({ id: hubFileVersions.id })
    .from(hubFileVersions)
    .where(
      and(
        eq(hubFileVersions.status, 'pending'),
        lt(hubFileVersions.createdAt, iso(now - ABANDON_AFTER_MS)),
      ),
    )
    .all();
  let tokens = 0;
  let emptyFiles = 0;
  db.transaction(
    (tx) => {
      if (abandoned.length) {
        tx.update(hubFileVersions)
          .set({ status: 'failed' })
          .where(
            inArray(
              hubFileVersions.id,
              abandoned.map((a) => a.id),
            ),
          )
          .run();
      }
      // 번호 매겨진 판도, 진행 중인 업로드도 없는 살아 있는 파일 = 첫 판이 끝내 안 온 빈 자리.
      emptyFiles = tx
        .update(hubFiles)
        .set({ status: 'abandoned' })
        .where(
          and(
            eq(hubFiles.status, 'active'),
            sql`NOT EXISTS (SELECT 1 FROM ${hubFileVersions} WHERE ${hubFileVersions.fileId} = ${hubFiles.id}
                AND (${hubFileVersions.version} IS NOT NULL OR ${hubFileVersions.status} = 'pending'))`,
          ),
        )
        .run().changes;
      tokens = tx
        .delete(hubFileTokens)
        .where(lt(hubFileTokens.expiresAt, iso(now - 24 * 60 * 60 * 1000)))
        .run().changes;
    },
    { behavior: 'immediate' },
  );
  // 조각과 **최종 자리** 둘 다 — 바이트를 최종 자리로 옮긴 뒤 판을 적기 전에 허브가 죽었으면 그 자리에 남는다(리포트 #2211 파일-2 ·
  // 판을 적다 던진 경우는 라우트가 바로 치운다). pending 판의 바이트는 내준 적이 없다(받기는 ready 만) — DB 가 가리키는 판 id 자리만 지운다.
  for (const { id } of abandoned) {
    removeQuietly(partPath(cfg, id));
    removeQuietly(bytesPath(cfg, id));
  }
  return { abandoned: abandoned.length, emptyFiles, tokens };
}

export function startFileSweeper(): void {
  const interval = num(process.env.HUB_FILES_SWEEP_INTERVAL_MS, 60 * 60 * 1000);
  const run = () => {
    try {
      const r = sweepFilesOnce();
      if (r.abandoned || r.emptyFiles || r.tokens) {
        log(EV.files.swept, { abandoned: r.abandoned, emptyFiles: r.emptyFiles, tokens: r.tokens });
      }
    } catch (e) {
      log(EV.files.sweepFailed, { message: errorMessage(e) }, { err: e });
    }
  };
  setTimeout(run, 30_000).unref?.();
  setInterval(run, interval).unref?.();
  log(EV.files.sweeperStarted, { intervalS: interval / 1000, dir: filesConfig().dir });
}
