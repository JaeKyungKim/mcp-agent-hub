// 키 폴더의 일회용 코드 — 첫 등록(`setup-code.txt` · src/auth/setup-code.ts)과 첫 기기 승인(`device-code.txt` · src/auth/oauth/device-code.ts)이
// 같은 결로 쓴다(10-30 C1 · docs/DESIGN-hub-auth.md 0-3 · docs/DESIGN-auth-2a-1.md 5 절 P3).
//
// 왜 파일인가: 허브 PC 의 터널 · 포트 전달 너머에서 온 요청은 키 폴더(이 사용자만)를 못 읽는다 → 그 파일을 읽을 수 있는 쪽 = 허브 PC 안의 사람.
// 정본 = 파일(허브 메모리가 아니다) — 다른 프로세스(scripts/auth-reset.ts)도 같은 파일에 새 코드를 쓰고, 허브는 확인할 때마다 파일을 읽는다.
// 틀린 코드가 maxFails 번이면 새 코드로 바꾼다(허브 PC 직접은 늦춤이 면제라 — 맞히기를 막는다).
// ⛔ 코드를 로그에 싣지 않는다 — 부른 쪽은 파일 자리만 찍는다(rotate 는 코드를 돌려주지 않는다).
import { randomInt, timingSafeEqual } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { keysDir, readKeyFile, writeKeyFile } from './key-folder';

/** 헷갈리는 글자(0 O 1 I L)를 뺀 32자 · 10자 = 50비트 · 넣기 쉽게 5-5 로 나눠 보인다 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LEN = 10;

export type OneTimeCodeCheck = 'ok' | 'wrong' | 'rotated' | 'missing';

export interface OneTimeCode {
  readonly file: string;
  path(env?: NodeJS.ProcessEnv): string;
  /** 새 코드를 파일에 쓴다(덮어쓴다) — 파일 자리를 돌려준다(코드는 안 돌려준다) */
  rotate(env?: NodeJS.ProcessEnv): string;
  clear(env?: NodeJS.ProcessEnv): void;
  /** 넣은 코드가 맞나 — 틀리면 세고, maxFails 번이면 새 코드로 바꾼다(rotated) · 파일이 없으면 missing */
  check(presented: unknown, env?: NodeJS.ProcessEnv): OneTimeCodeCheck;
}

const norm = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();

export function oneTimeCode(file: string, maxFails: number): OneTimeCode {
  let fails = 0;
  const filePath = (env: NodeJS.ProcessEnv = process.env) => path.join(keysDir(env), file);
  const rotate = (env: NodeJS.ProcessEnv = process.env) => {
    let code = '';
    for (let i = 0; i < LEN; i++) code += ALPHABET[randomInt(ALPHABET.length)];
    fails = 0;
    return writeKeyFile(file, `${code.slice(0, 5)}-${code.slice(5)}\n`, env);
  };
  return {
    file,
    path: filePath,
    rotate,
    clear(env = process.env) {
      rmSync(filePath(env), { force: true });
      fails = 0;
    },
    check(presented, env = process.env) {
      const raw = readKeyFile(file, env);
      if (!raw) return 'missing';
      const want = Buffer.from(norm(raw.toString('utf8')));
      const got = Buffer.from(typeof presented === 'string' ? norm(presented) : '');
      if (want.length > 0 && got.length === want.length && timingSafeEqual(got, want)) return 'ok';
      fails++;
      if (fails >= maxFails) {
        rotate(env);
        return 'rotated';
      }
      return 'wrong';
    },
  };
}
