// 허브 자료 자리 — 한곳(2026-10-29 소유자 요청 "포트와 데이터 폴더를 환경변수로 바꿀 수 있게").
//
// `HUB_DATA_DIR` 하나를 주면 이 허브가 갖는 것이 모두 그 아래로 간다: hub.db · files/(파일 보관소) · tls/(인증서) ·
// repos/(기능 가이드 미러) · keys/(사람 로그인 키 폴더 — 11-02). 개별 변수(DB_PATH · HUB_FILES_DIR · HUB_TLS_DIR · FEATURE_GUIDE_CLONES_DIR · HUB_KEYS_DIR)가 늘 이긴다.
// `HUB_DATA_DIR` 가 없으면 예전 자리 그대로 — DB = cwd/hub.db · 나머지 = 저장소 옆 mcphub-*(라이브는 실행 폴더 .env 의
// DB_PATH 로 개발 폴더 hub.db 를 본다 · 무변화). 로그는 허브가 아니라 pm2 가 쓴다(ecosystem 의 LOG_DIR) — 여기 없다.
// ⛔ 이 넷의 자리를 다른 파일에서 다시 짜지 마라 — 한 곳만 고치면 허브 · 백업 · init.sh 가 다른 파일을 본다
// (test/data-dir.test.ts 가 src/ 를 훑어 막는다). 저장소 밖 셸(init.sh · deploy-live.sh)은 bash 로 다시 짜지 않고
// scripts/hub-env.cjs 를 부른다 — 그 파일이 의존성 없이 돌아야 해 같은 규칙을 JS 로 한 벌 더 둔다(test/hub-env.test.ts 가 대조 · 11-12 #2211 중-7).
import { existsSync } from 'node:fs';
import path from 'node:path';

/** 저장소의 부모 — 옛 기본 자리(mcphub-files · mcphub-tls · mcphub-repos)가 여기 옆이다(묶은 판도 원래 자리로 — src/boot/live-bundle.cjs). */
const REPO_PARENT = path.resolve(__dirname, '..', '..', '..');

/** `HUB_DATA_DIR`(절대 경로로) · 없거나 비었으면 null */
export function hubDataDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const d = env.HUB_DATA_DIR?.trim();
  return d ? path.resolve(d) : null;
}

const under = (env: NodeJS.ProcessEnv, sub: string, legacy: string) => {
  const d = hubDataDir(env);
  return d ? path.join(d, sub) : path.join(REPO_PARENT, legacy);
};

/** SQLite 파일 — DB_PATH › HUB_DATA_DIR/hub.db › cwd/hub.db */
export function hubDbPath(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  if (env.DB_PATH) return env.DB_PATH;
  const d = hubDataDir(env);
  return d ? path.join(d, 'hub.db') : path.join(cwd, 'hub.db');
}

/** 파일 보관소 바이트 — HUB_FILES_DIR › HUB_DATA_DIR/files › 저장소 옆 mcphub-files */
export const hubFilesDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.HUB_FILES_DIR || under(env, 'files', 'mcphub-files');

/** 인증서 — HUB_TLS_DIR › HUB_DATA_DIR/tls › 저장소 옆 mcphub-tls */
export const hubTlsDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.HUB_TLS_DIR || under(env, 'tls', 'mcphub-tls');

/** 기능 가이드 미러(bare clone) — FEATURE_GUIDE_CLONES_DIR › HUB_DATA_DIR/repos › 저장소 옆 mcphub-repos */
export const hubReposDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.FEATURE_GUIDE_CLONES_DIR || under(env, 'repos', 'mcphub-repos');

/**
 * 사람 로그인 키 폴더(11-02 · docs/DESIGN-hub-auth.md 0-3 R2 · C1) — HUB_KEYS_DIR › HUB_DATA_DIR/keys › 저장소 옆 mcphub-keys.
 * TOTP 비밀 상자 키 · 첫 등록 일회용 코드 · 운영 토큰이 여기 있다 — **DB 파일 · 백업(hub.db.pre-*) 과 다른 자리**라 그것만 새면 못 읽는다.
 */
export const hubKeysDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.HUB_KEYS_DIR || under(env, 'keys', 'mcphub-keys');

/**
 * The default folders next to the clone that this env leaves in use and that already exist (names only). Another hub whose clone has the same parent
 * folder uses the same ones — certificates, sign-in keys, files, git mirrors (audit #3780 A-6). `npm run dev` says so · init.sh asks
 * scripts/hub-env.cjs, which holds a copy of this rule (test/hub-env.test.ts compares the two).
 */
export function siblingDirsInUse(env: NodeJS.ProcessEnv = process.env, exists: (dir: string) => boolean = existsSync): string[] {
  return [hubTlsDir, hubKeysDir, hubFilesDir, hubReposDir]
    .filter((dirOf) => dirOf(env) === dirOf({}) && exists(dirOf(env)))
    .map((dirOf) => path.basename(dirOf({})));
}
