/**
 * 빌드 스탬프 — **실행 중인 프로세스가 어느 코드인가**를 서버가 스스로 말한다.
 *
 * ─── 왜 있나 ─────────────────────────────────────────────────────────────────
 * 2026-08-03, pm2 프로세스가 설명 없이 재시작돼 있었는데(데몬 재기동) **"지금 무슨 코드가
 * 도는가"에 답할 수단이 없었다.** `/health`가 `{status, port}`만 줬기 때문이다.
 * 타임스탬프로 **추론**했고, 마침 `src` 차이가 주석뿐이라 결과적으로 안전했을 뿐이다.
 *
 * 이건 `scripts/verify-post-deploy.ts`가 이미 적어둔 **②번 질문**("배포된 빌드가 정말 이
 * 코드인가")에 실제로 답이 없다는 실증이었다. 프로빙으로 우회하는 대신 **서버가 말하게 한다.**
 *
 * ─── ⚠️ 설계 원칙 3가지 ──────────────────────────────────────────────────────
 *  ① **기동 시 1회만 읽는다.** 요청마다 `git`을 실행하면 헬스체크가 프로세스 스폰이 된다.
 *  ② **모르면 `null`이다 — 추측하지 않는다.** git이 없거나 실패하면 `commit: null`.
 *     "아마 이거일 것"을 채우면 스탬프가 존재 이유를 잃는다.
 *  ③ ⭐ **`dirty`를 함께 준다.** 커밋 해시만 주면 **거짓말이 가능하다** — 워킹트리를 고치고
 *     커밋 없이 재시작하면 해시는 X인데 코드는 X가 아니다. 이 저장소에서 실제로 자주 하는
 *     일이라(개발 중 pm2 restart) 해시 단독은 오히려 위험하다.
 *
 * ⚠️ 기동 경로에서 도는 코드다. **어떤 이유로도 서버를 죽이면 안 된다** — 전부 try로 감싸고
 * git 호출에 타임아웃을 둔다(멈춘 git이 부팅을 막지 않게).
 *
 * ─── 설치 꾸러미(ADR-005 #3171 ③ · src/util/package-mode.ts) ───────────────────────
 * 꾸러미엔 git 이 없다(받는 PC 에 없어도 된다) — 판 · 커밋은 꾸러미 도장 `stamp.json`(꾸러미 뿌리 · scripts/build-package.ts 가 쓴다)에서
 * 읽고 **git 을 부르지 않는다**(꾸러미 폴더가 다른 저장소 안에 풀렸으면 그 저장소의 커밋을 말하게 된다). `dirty` = 도장의 dirty
 * (커밋 안 한 수정이 든 체크아웃에서 만든 개발 확인용 꾸러미면 true · 풀린 파일이 도장과 같은지는 install.cjs 의 sha256 몫) · `boot` = 'package'.
 * 도장을 못 읽으면 셋 다 null(추측하지 않는다).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IN_PACKAGE } from './package-mode';

export interface BuildInfo {
  /** package.json 의 version(10-29 — 그 전엔 /health 가 '1.0.0' 을 글자로 박았다). **모르면 null.** 판을 가르는 것은 commit 이다. */
  version: string | null;
  /** 짧은 커밋 해시. **모르면 null**(git 없음·저장소 아님·실패). */
  commit: string | null;
  /** 워킹트리에 커밋 안 된 변경이 있는가. 모르면 null. */
  dirty: boolean | null;
  /** 프로세스 기동 시각(ISO). "언제 재시작됐나"에 답한다. */
  startedAt: string;
  /** 어느 길로 떴나 — 실행 폴더의 묶은 판(src/boot/live-bundle.cjs · 10-22 기동 단축) · tsx · 설치 꾸러미(start.cjs · ADR-005 ③). */
  boot: 'bundle' | 'tsx' | 'package';
}

/** 묶은 판을 만들 때 esbuild 가 넣는 값(짧은 커밋) — tsx 로 뜨면 선언만 있고 값이 없다(typeof 로만 본다). */
declare const __HUB_BUNDLE__: string | undefined;

/** 저장소 루트 — cwd에 의존하지 않는다(pm2가 어디서 띄우든 같아야 한다). */
const REPO_ROOT = join(__dirname, '..', '..');

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 3000, // 멈춘 git이 부팅을 막지 않게
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true, // 콘솔 없는 허브(pm2)에서 기동마다 콘솔 창이 뜨지 않게 — test/windows-hide-gate.test.ts
    }).trim();
  } catch {
    return null; // git 없음 · 저장소 아님 · 타임아웃 — 전부 "모른다"
  }
}

function pkgVersion(): string | null {
  try {
    const v = (JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as { version?: unknown }).version;
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null; // 못 읽으면 모른다
  }
}

/** 꾸러미 도장의 판 · 커밋(짧게 — git rev-parse --short 와 같은 7자) · dirty · 못 읽으면 모두 null */
export function stampInfo(root: string = REPO_ROOT): { version: string | null; commit: string | null; dirty: boolean | null } {
  try {
    const s = JSON.parse(readFileSync(join(root, 'stamp.json'), 'utf8')) as { version?: unknown; commit?: unknown; dirty?: unknown };
    const commit = typeof s.commit === 'string' && /^[0-9a-f]{40}$/.test(s.commit) ? s.commit.slice(0, 7) : null;
    return { version: typeof s.version === 'string' && s.version ? s.version : null, commit, dirty: typeof s.dirty === 'boolean' ? s.dirty : null };
  } catch {
    return { version: null, commit: null, dirty: null }; // 도장이 없거나 깨짐 — 모른다
  }
}

function read(): BuildInfo {
  if (IN_PACKAGE) {
    const s = stampInfo();
    return { version: s.version, commit: s.commit, dirty: s.dirty, startedAt: new Date().toISOString(), boot: 'package' };
  }
  const commit = git(['rev-parse', '--short', 'HEAD']);
  // ⚠️ `--porcelain`이 빈 문자열이면 깨끗하다. **null(실패)과 ''(깨끗)를 구분해야 한다** —
  //    실패를 "깨끗"으로 읽으면 dirty 플래그가 있으나 마나가 된다.
  const status = commit === null ? null : git(['status', '--porcelain']);
  return {
    version: pkgVersion(),
    commit,
    dirty: status === null ? null : status.length > 0,
    startedAt: new Date().toISOString(),
    boot: typeof __HUB_BUNDLE__ === 'string' ? 'bundle' : 'tsx',
  };
}

/** 기동 시 1회 계산되어 고정된다. */
export const BUILD: BuildInfo = read();

/** What MCP clients see in initialize (serverInfo): the version is the one /health reports (package.json, or the package stamp). */
export const SERVER_INFO = { name: 'mcp-agent-hub', version: BUILD.version ?? '0.0.0' };
