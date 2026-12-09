// 헤드리스 Claude Code — 판을 경로로 못박고(test/reconnect/drivers.ts findClaudeCode) · 사용자 설정과 떼어 돌린다.
//
// ⛔ 사용자 설정(~/.claude.json · ~/.claude/settings.json · 데스크톱 앱 설정)을 바꾸지 않는다 — 자식은 따로 둔 설정 폴더(CLAUDE_CONFIG_DIR)로 돈다.
//    그래서 사용자 CLAUDE.md · 플러그인 · 스킬 · 훅 · MCP 설정도 안 실린다(칸 사이에 같은 조건). MCP 설정은 실행마다 --mcp-config + --strict-mcp-config 로만.
// ⚠️ 모델 호출 = 구독 로그인 — 사용자 `~/.claude/.credentials.json` 의 claudeAiOauth 칸 **하나만** 따로 둔 폴더로 복사한다(다른 칸 · MCP 로그인은 안 옮긴다).
//    자식이 토큰을 갱신하면(회전) 사용자 파일의 옛 refresh 토큰이 죽으므로, 실행 뒤 바뀌었으면 그 칸만 사용자 파일로 되돌려 쓴다(`syncBack`) —
//    사용자 CLI 가 스스로 갱신했을 때와 같은 결과. 값은 어디에도 찍지 않는다(sha256 앞 8자 · 남은 분만). 끝나면 `wipeConfigCredentials`.
// 설정 폴더 = I18N_EXP_CC_CONFIG(⛔ 저장소 밖 — 비밀이 든다) · 판 = I18N_EXP_CC_VERSION(기본 2.1.321).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { claudeCodeEnv, findClaudeCode, type ClaudeCodeInstall } from '../reconnect/drivers';
import { REPO } from './common';

export const CC_VERSION = process.env.I18N_EXP_CC_VERSION ?? '2.1.321';
export const CC_CONFIG = resolve(
  process.env.I18N_EXP_CC_CONFIG ?? join(tmpdir(), 'mcphub-i18n-exp', 'cc-config'),
);
const USER_CRED = join(homedir(), '.claude', '.credentials.json');
const CFG_CRED = () => join(CC_CONFIG, '.credentials.json');

if (CC_CONFIG.toLowerCase().startsWith(resolve(REPO).toLowerCase()))
  throw new Error(
    `I18N_EXP_CC_CONFIG 가 저장소 안이다(${CC_CONFIG}) — 비밀이 드는 폴더는 저장소 밖에 둔다`,
  );

/**
 * 자식의 작업 폴더 바탕 — ⛔ 저장소 밖. Claude Code 는 작업 폴더에서 위로 올라가며 CLAUDE.md · CLAUDE.local.md · AGENTS.md 를 싣고 git 상태를 시스템
 * 프롬프트에 넣는다 — 11-14 첫 본 실행은 작업 폴더가 이 저장소 안(results/)이라 허브 저장소의 CLAUDE.md(한국어 · 툴 설명서 몫)가 모든 칸에 실렸다(멈추고 다시 돌림).
 */
export const CWD_BASE = resolve(
  process.env.I18N_EXP_CWD_BASE ?? join(tmpdir(), 'mcphub-i18n-exp', 'cwd'),
);
const MEMORY_FILES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', '.git'];

/** 그 폴더(새로 만든 빈 폴더)에서 위로 메모리 파일 · git 이 하나도 없나 — 있으면 그 경로를 던진다 */
export function assertNeutralCwd(dir: string): void {
  if (resolve(dir).toLowerCase().startsWith(resolve(REPO).toLowerCase()))
    throw new Error(`작업 폴더가 저장소 안이다(${dir}) — 저장소 CLAUDE.md 가 실린다`);
  let d = resolve(dir);
  for (;;) {
    for (const f of MEMORY_FILES)
      if (existsSync(join(d, f)))
        throw new Error(`작업 폴더 위에 ${join(d, f)} 가 있다 — 자식 문맥에 실린다`);
    const up = resolve(d, '..');
    if (up === d) break;
    d = up;
  }
}

export function install(): ClaudeCodeInstall {
  const cc = findClaudeCode(CC_VERSION);
  if (!cc)
    throw new Error(
      `Claude Code ${CC_VERSION} 사본이 없다(test/reconnect/drivers.ts claudeCodeDir()/<판>/claude.exe)`,
    );
  return cc;
}

type Slot = {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  [k: string]: unknown;
};
const tag = (s: Slot | undefined) =>
  s?.refreshToken
    ? createHash('sha256').update(String(s.refreshToken)).digest('hex').slice(0, 8)
    : 'none';
const readSlot = (p: string): Slot | undefined => {
  try {
    return JSON.parse(readFileSync(p, 'utf8')).claudeAiOauth;
  } catch {
    return undefined;
  }
};

export interface SlotInfo {
  tag: string;
  minutesLeft: number | null;
}
const info = (s: Slot | undefined): SlotInfo => ({
  tag: tag(s),
  minutesLeft:
    typeof s?.expiresAt === 'number' ? Math.round((s.expiresAt - Date.now()) / 60000) : null,
});

/** 실행 전 — 사용자 칸을 따로 둔 폴더로(늘 덮어쓴다 · 다른 칸은 안 옮긴다) */
export function syncIn(): SlotInfo {
  const s = readSlot(USER_CRED);
  if (!s?.refreshToken)
    throw new Error('사용자 구독 로그인 칸이 없다 — 사람이 `claude` → /login 을 해야 한다');
  mkdirSync(CC_CONFIG, { recursive: true });
  writeFileSync(CFG_CRED(), JSON.stringify({ claudeAiOauth: s }), { mode: 0o600 });
  return info(s);
}

/** 실행 뒤 — 자식이 갱신했으면(refresh 토큰이 바뀜) 그 칸만 사용자 파일로 · 다른 칸은 지금 사용자 파일 그대로 */
export function syncBack(): { synced: boolean; user: SlotInfo; child: SlotInfo } {
  const child = readSlot(CFG_CRED());
  const userRaw = JSON.parse(readFileSync(USER_CRED, 'utf8'));
  const user = userRaw.claudeAiOauth as Slot | undefined;
  if (!child?.refreshToken || tag(child) === tag(user))
    return { synced: false, user: info(user), child: info(child) };
  userRaw.claudeAiOauth = child;
  const tmp = `${USER_CRED}.i18n-exp.tmp`;
  writeFileSync(tmp, JSON.stringify(userRaw), { mode: 0o600 });
  renameSync(tmp, USER_CRED);
  return { synced: true, user: info(child), child: info(child) };
}

/** 끝 — 따로 둔 폴더의 비밀을 지운다(설정 · 캐시는 남겨 다음 실행이 같은 원격 플래그로 돈다) */
export function wipeConfigCredentials(): void {
  rmSync(CFG_CRED(), { force: true });
}

/** 자식 환경 — drivers.ts claudeCodeEnv()(부모의 CLAUDE* · ANTHROPIC_* · MCP_* 지움) + 따로 둔 설정 폴더 */
export function ccEnv(): Record<string, string> {
  const { env } = claudeCodeEnv();
  env.CLAUDE_CONFIG_DIR = CC_CONFIG;
  return env;
}

export function authStatus(cc: ClaudeCodeInstall): Promise<string> {
  return new Promise((res) => {
    const p = spawn(cc.exe, ['auth', 'status'], { env: ccEnv(), windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => {
      try {
        const j = JSON.parse(out);
        res(
          `loggedIn=${j.loggedIn} authMethod=${j.authMethod} apiProvider=${j.apiProvider} subscription=${j.subscriptionType}`,
        );
      } catch {
        res(`(auth status 를 못 읽었다: ${out.slice(0, 80).replace(/\s+/g, ' ')})`);
      }
    });
  });
}

export interface HeadlessRun {
  exitCode: number | null;
  wallMs: number;
  timedOut: boolean;
  streamFile: string;
}

/**
 * 한 번 — 프롬프트는 UTF-8 파일을 표준 입력으로(PowerShell · 셸 인자의 한글 깨짐 없음) · 출력 stream-json 을 파일로.
 * 허브 툴만 허락(`mcp__<서버>`) · 그 밖에 승인이 필요한 것은 묻지 않고 거절(--permission-prompts none) · 세션은 디스크에 안 남긴다.
 */
export function runHeadless(o: {
  cc: ClaudeCodeInstall;
  promptFile: string;
  mcpConfigFile: string;
  serverName: string;
  model: string;
  cwd: string;
  streamFile: string;
  stderrFile: string;
  timeoutMs: number;
  maxBudgetUsd: number;
  /** 자식 환경에 더할 것(예: ENABLE_TOOL_SEARCH=false — 크기 재기) */
  extraEnv?: Record<string, string>;
}): Promise<HeadlessRun> {
  mkdirSync(o.cwd, { recursive: true });
  assertNeutralCwd(o.cwd);
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    o.model,
    '--mcp-config',
    o.mcpConfigFile,
    '--strict-mcp-config',
    '--allowedTools',
    `mcp__${o.serverName}`,
    '--permission-prompts',
    'none',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--max-budget-usd',
    String(o.maxBudgetUsd),
  ];
  const t0 = Date.now();
  const inFd = openSync(o.promptFile, 'r');
  const outFd = openSync(o.streamFile, 'w');
  const errFd = openSync(o.stderrFile, 'w');
  return new Promise((res) => {
    const p = spawn(o.cc.exe, args, {
      cwd: o.cwd,
      env: { ...ccEnv(), ...(o.extraEnv ?? {}) },
      stdio: [inFd, outFd, errFd],
      windowsHide: true,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      p.kill();
    }, o.timeoutMs);
    p.on('close', (code) => {
      clearTimeout(timer);
      for (const fd of [inFd, outFd, errFd]) closeSync(fd);
      res({ exitCode: code, wallMs: Date.now() - t0, timedOut, streamFile: o.streamFile });
    });
  });
}

export const credentialsFileExists = () => existsSync(USER_CRED);
