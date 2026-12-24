// 키 폴더 — 사람 로그인의 비밀 파일 자리(11-02 · docs/DESIGN-hub-auth.md 0-3 R2 · C1 · 5 절).
//
// 무엇이 있나: TOTP 비밀 상자 키(`totp-box.key` · src/auth/secret-box.ts) · 첫 등록 일회용 코드(`setup-code.txt` · 재기동마다 새로) ·
// 운영 토큰(`ops-token.txt` · 허브 PC 운영 스크립트가 머리로 낸다). 자리 = `hubKeysDir()`(src/util/data-dir.ts — DB · 백업과 다른 자리).
// "그 사용자만 읽게" = **폴더째**: 기동 때 한 번 `prepareKeysDir`(Windows = icacls 로 상속을 끊고 이 사용자만 · 하위가 물려받게 (OI)(CI) ·
// POSIX = 0700) → 그 안에 쓰는 파일은 그 권한을 물려받는다(POSIX 는 파일도 0600). ⛔ 요청 길에서 자식 프로세스를 띄우지 않는다
// (동기 icacls 는 이벤트 루프를 최대 10초 막는다 — test/feature-guide-async.test.ts ①). 실패해도 허브는 뜬다(경고 한 줄 · 폴더 권한을 손으로 본다).
// ⛔ 파일 내용(비밀)을 로그 · 응답에 싣지 않는다 — 이름만.
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { hubKeysDir } from '../util/data-dir';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

export const keysDir = (env: NodeJS.ProcessEnv = process.env): string => hubKeysDir(env);

const execFileAsync = promisify(execFile);

/** A tool of Windows by its full path: PATH may find another one first (Git Bash has a `whoami` of its own) */
const windowsTool = async (exe: string, args: string[]): Promise<string> =>
  (await execFileAsync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe), args, { timeout: 10_000, windowsHide: true })).stdout;

/**
 * The SID of the user this process runs as. Not the name: icacls finds a name only with the right domain, and USERDOMAIN is not always
 * that — a hub started over SSH has WORKGROUP there, and icacls stopped with 1332 (no such user) at every start.
 */
async function ownSid(): Promise<string> {
  const sid = /"(S-1-[\d-]+)"\s*$/.exec(await windowsTool('whoami.exe', ['/user', '/fo', 'csv', '/nh']))?.[1];
  if (!sid) throw new Error('whoami gave no SID');
  return sid;
}

/** 기동 때 한 번 — 키 폴더를 만들고 이 사용자만 읽고 쓰게(하위 파일이 물려받는다) · 던지지 않는다 */
export async function prepareKeysDir(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const dir = keysDir(env);
  mkdirSync(dir, { recursive: true });
  try {
    if (process.platform === 'win32') {
      await windowsTool('icacls.exe', [dir, '/inheritance:r', '/grant:r', `*${await ownSid()}:(OI)(CI)F`]);
    } else {
      chmodSync(dir, 0o700);
    }
  } catch (e) {
    log(EV.auth.keyAclFailed, { file: path.basename(dir), message: errorMessage(e) });
  }
  return dir;
}

/** 키 폴더의 파일을 새로 쓴다(덮어쓴다) — 폴더가 없으면 만든다(권한은 기동 때 좁힌 폴더에서 물려받는다) */
export function writeKeyFile(name: string, data: string | Buffer, env: NodeJS.ProcessEnv = process.env): string {
  const dir = keysDir(env);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  writeFileSync(file, data, { mode: 0o600 });
  if (process.platform !== 'win32') chmodSync(file, 0o600);
  return file;
}

/** 있으면 내용 · 없으면 null */
export function readKeyFile(name: string, env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const file = path.join(keysDir(env), name);
  return existsSync(file) ? readFileSync(file) : null;
}
