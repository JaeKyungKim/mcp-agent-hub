// 관리 탭 — C 운영 카드(기획 #2411 · 1단계 = 읽기만 · 11-18). 문서 = docs/claude/admin.md.
//
// 무엇: 이 허브 프로세스가 어느 코드로 · 어떻게 떴나(/health 와 **같은 함수** restHealthBody) · 마지막 기동과 그 전 부재(hub_boots ·
//   src/mcp/hub-boots.ts 의 hubBootsBetween) · 실행 폴더 .env 규칙(**키가 있나만 · 값 0**) · node_modules 가 package-lock 과 같은가.
// 갈래 셋(mode = opsModeOf — 12-09 · source added, audit #3780 M5):
//   source  = any other checkout (public source install) — README rules only: .env optional · dirty and tsx normal · lock check stays
//   run     = 이 PC 의 실행 폴더(배포 규칙 · ENV_RULES · node_modules ↔ lock) — 11-18 그대로
//   package = 설치 꾸러미(ADR-005 #3171 ③ · scripts/package/) — 꾸러미 .env 규칙(PACKAGE_ENV_RULES · 자리 규칙) · 꾸러미 파일 ↔ 도장(sha256) ·
//             도장의 커밋 시각 · OS · Node 와 이 PC 가 맞나. 규칙은 꾸러미의 start.cjs 가 내보내는 검사를 그대로 부른다(packageKit — 다시 짜지 않는다).
// 판정(tone)은 여기 한 곳 — 화면은 받은 값만 그린다(머신 잠금 규칙과 같은 원칙 · 기획 07 절 "판정이 두 곳").
// ⛔ 응답에 경로 · 값 · 토큰을 싣지 않는다 — 이름 · 수 · 있음/없음만(기획 03 ④ · test/admin-page.test.ts 가 응답 글을 훑는다).
//   그래서 /health 의 tls_expiry.file(인증서 파일 자리)은 옮기지 않는다 · 꾸러미에만 있는 파일은 이름 없이 수만.
// 디스크 · 시계 · env 를 읽는 칸이라 변경 토큰을 걸지 않는다(src/api/CLAUDE.md) — 화면이 탭이 열려 있을 때만 60초.
// DB 쓰기 0(SELECT 뿐).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { hubBootsBetween, type HubBootRow } from '../mcp/hub-boots';
import { TLS_EXPIRY_WARN_DAYS } from '../util/hub-tls';
import { IN_PACKAGE } from '../util/package-mode';
import { DAY_MS } from '../util/time-units';

export type Tone = 'ok' | 'warn' | 'bad' | 'unknown';

/**
 * 이 프로세스가 뜬 폴더 — 실행 폴더(pm2 cwd = ecosystem.config.js 자리 · .env 도 거기). 묶은 판도 파일마다 원래 자리(src/boot/live-bundle.cjs).
 * 설치 꾸러미면 꾸러미 폴더(꾸러미 판은 __dirname 을 "꾸러미 자리 + 상대 경로"로 묶는다 — scripts/build-package.ts relPaths).
 */
export const RUN_DIR = path.join(__dirname, '..', '..');

/**
 * Which rules apply — run = a deploy run folder (deploy rules) · package = the install package (package rules) ·
 * source = any other checkout, e.g. a public source install: README rules only (.env optional · dirty and tsx are normal).
 * Before 12-09 every non-package install got the run-folder rules and showed red (audit #3780 M5).
 */
export type OpsMode = 'run' | 'source' | 'package';
type LiveBundleKit = { detachedHead: (root: string) => string | null; bundlePaths: (root: string) => { dir: string } };
let liveBundle: LiveBundleKit | null = null;
/** Loaded on first use, never in the install package (it does not ship src/boot — loading it at start broke the packaged hub) */
const bundleKit = (): LiveBundleKit => (liveBundle ??= createRequire(__filename)('../boot/live-bundle.cjs') as LiveBundleKit);
/**
 * A run folder = detached HEAD + the bundle folder the deploy builds (src/boot/live-bundle.cjs · scripts/deploy-live.sh) —
 * a checked-out tag alone is not one. Read on every call: after a deploy that swaps node_modules the hub starts before
 * the bundle is rebuilt, so a value fixed at start would call the live folder "source" until the next restart.
 */
export function opsModeOf(root: string, inPackage: boolean = IN_PACKAGE): OpsMode {
  if (inPackage) return 'package';
  const kit = bundleKit();
  return kit.detachedHead(root) !== null && existsSync(kit.bundlePaths(root).dir) ? 'run' : 'source';
}

// ─── .env 규칙 ──────────────────────────────────────────────────────────────
/**
 * 실행 폴더 .env 규칙 — 루트 CLAUDE.md "⛔ 매번 지킬 규칙 · 운영"(실행 폴더 .env = DB_PATH · LOG_DIR · FEATURE_GUIDE_REPOS · HUB_HOST · ⛔ HUB_TOKEN).
 *   bad  = 배포(scripts/deploy-live.sh)가 그것 때문에 멈춘다 — test/admin-page.test.ts 가 deploy-live.sh 의 멈춤 줄과 대조한다
 *          (HUB_TOKEN — 허브는 사람 로그인 3단계 ② B(11-23)부터 이 값을 읽지 않는다 · 배포의 멈춤 규칙만 남았다 · 옛 "프로세스 env 의 HUB_TOKEN" 줄 걷음)
 *   warn = 규칙엔 있지만 배포가 멈추지는 않는다(없으면 로그가 cwd/logs · 가이드 freshness 가 실행 폴더를 본다)
 */
export type EnvRule = { key: string; want: 'present' | 'absent'; miss: Exclude<Tone, 'ok' | 'unknown'> };
export const ENV_RULES: ReadonlyArray<EnvRule> = [
  { key: 'DB_PATH', want: 'present', miss: 'bad' },
  { key: 'HUB_HOST', want: 'present', miss: 'bad' },
  { key: 'HUB_TOKEN', want: 'absent', miss: 'bad' },
  { key: 'LOG_DIR', want: 'present', miss: 'warn' },
  { key: 'FEATURE_GUIDE_REPOS', want: 'present', miss: 'warn' },
];

/**
 * 설치 꾸러미 .env 규칙 — 설치기가 쓰는 칸(scripts/package/install.cjs 의 OURS · 꾸러미엔 DB_PATH 가 없다 — 자리 = HUB_DATA_DIR).
 *   bad  = 다음 기동이 그것 때문에 멈춘다 — 꾸러미 ecosystem.config.js 가 던져 pm2 가 아무 앱도 안 띄운다(start.cjs 도 4) ·
 *          test/admin-page.test.ts 가 진짜 ecosystem.config.js 에서 칸마다 빼 보고 이 표와 대조한다
 *   warn = 설치기가 늘 쓰는 칸 — 없으면 기본값으로 뜬다(받는 주소 127.0.0.1 = 이 PC 만 · 포트 4000 · 4001 · 5173) ·
 *          HUB_TOKEN = 허브가 읽지 않고(3단계 ② B) 꾸러미 ecosystem 이 넘기지도 않는 옛 비밀 — 멈추지는 않지만 지운다
 * HUB_LANG(고를 때만 쓴다) · DB_PATH · FEATURE_GUIDE_REPOS 같은 손 덮어쓰기는 규칙 밖.
 */
export const PACKAGE_ENV_RULES: ReadonlyArray<EnvRule> = [
  { key: 'HUB_DATA_DIR', want: 'present', miss: 'bad' },
  { key: 'HUB_KEYS_DIR', want: 'present', miss: 'bad' },
  { key: 'LOG_DIR', want: 'present', miss: 'bad' },
  { key: 'HUB_TOKEN', want: 'absent', miss: 'warn' },
  { key: 'HUB_HOST', want: 'present', miss: 'warn' },
  { key: 'PORT_MCP', want: 'present', miss: 'warn' },
  { key: 'PORT_API', want: 'present', miss: 'warn' },
  { key: 'PORT_UI', want: 'present', miss: 'warn' },
];

/**
 * .env 의 키 → 값이 비지 않았나. **값은 이 함수 밖으로 안 나간다**(이름과 참 · 거짓만). 읽는 꼴 = ecosystem.config.js 의 loadEnv
 * (# 줄 건너뜀 · `KEY = 값` · 앞뒤 따옴표 하나) — pm2 가 허브에 넘기는 것과 같은 해석. 파일이 없으면 null.
 */
export function envKeysOf(file: string): Map<string, boolean> | null {
  let txt: string;
  try {
    txt = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const out = new Map<string, boolean>();
  for (const line of txt.split('\n')) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#')) out.set(m[1], m[2].replace(/^["']|["']$/g, '').trim() !== '');
  }
  return out;
}

export interface EnvRow {
  key: string;
  want: 'present' | 'absent';
  /** 파일에 그 키가 값과 함께 있나(빈 값 = 없음 — 배포의 hub-env.cjs set/unset 과 같은 뜻) */
  present: boolean;
  tone: Tone;
}
export interface EnvView {
  /** 실행 폴더에 .env 가 있나 — 없으면 DB_PATH 없이 떠 빈 DB 가 생긴다(배포가 멈춘다) · 꾸러미면 다음 기동이 멈춘다(꾸러미 ecosystem 이 던진다) */
  file: boolean;
  rows: EnvRow[];
  /**
   * 꾸러미 자리 규칙 — 꾸러미 start.cjs 의 settingsProblem 그대로(자료 · 키는 절대 경로 · 서로 다른 자리 · 셋 다 꾸러미 밖 — 어긋나면 다음 기동이 4).
   * 값은 그 함수 안에서만 읽고 판정만 나온다. 실행 폴더 = null(그런 규칙이 없다) · .env 나 start.cjs 를 못 읽으면 unknown.
   */
  places: Tone | null;
  tone: Tone;
}

export function envView(
  keys: Map<string, boolean> | null,
  rules: ReadonlyArray<EnvRule> = ENV_RULES,
  places: Tone | null = null,
  /** source installs: no .env is fine (every setting has a default — README Configuration) */
  fileRequired = true,
): EnvView {
  const rows: EnvRow[] = rules.map((r) => {
    const present = keys?.get(r.key) === true;
    const ok = r.want === 'present' ? present : !present;
    return { key: r.key, want: r.want, present, tone: keys === null ? 'unknown' : ok ? 'ok' : r.miss };
  });
  const tones: Tone[] = [keys === null && fileRequired ? 'bad' : 'ok', ...rows.map((r) => r.tone), places ?? 'ok'];
  return { file: keys !== null, rows, places, tone: worst(tones) };
}

// ─── node_modules ↔ package-lock ───────────────────────────────────────────
export interface DepsView {
  /** 저장소 안 자리(이름만) — 루트 · hub-ui · 꾸러미(package = 꾸러미 파일 ↔ 도장 · packageFilesView) */
  dir: '.' | 'hub-ui' | 'package';
  /**
   * match = 같다 · drift = 설치에 lock 에 없는 꾸러미(예: 지운 의존성이 남음 · npm ci 면 사라진다) · mismatch = 판이 다르거나 빠짐 · no_install · no_lock · error
   * 꾸러미(dir package): drift = 도장에 없는 파일(.env 빼고) · mismatch = 도장의 파일이 없거나 sha256 이 다르다 · no_stamp = 도장 · start.cjs 를 못 읽음
   */
  state: 'match' | 'drift' | 'mismatch' | 'no_install' | 'no_lock' | 'no_stamp' | 'error';
  /** lock 에 있는데 설치에 없음(다른 OS 용 optional 은 빼고) · 꾸러미 = 도장에 있는데 파일이 없음 */
  missing: number;
  /** 둘 다 있는데 판(또는 integrity)이 다르다 · 꾸러미 = sha256 이 도장과 다르다 */
  mismatched: number;
  /** 설치에만 있다 · 꾸러미 = 도장에 없는 파일(.env · 도장 자신 빼고 · 링크 포함 — 따라가지 않는다) */
  extra: number;
  /** 어긋난 꾸러미 이름 앞 몇 개(경로 아님 — node_modules/ 를 뗀 이름) · 꾸러미 = 도장에 적힌 이름만(꾸러미에만 있는 파일의 이름은 싣지 않는다) */
  sample: string[];
  tone: Tone;
}

type LockPkgs = Record<string, { version?: string; integrity?: string; optional?: boolean }>;
const SAMPLE_MAX = 5;

/** package-lock.json 과 npm 이 설치 때 남기는 node_modules/.package-lock.json(숨은 lock)의 packages 를 견준다. 읽기만. */
export function depsView(root: string, dir: DepsView['dir']): DepsView {
  const base: DepsView = { dir, state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' };
  const read = (f: string): LockPkgs | null => {
    if (!existsSync(f)) return null;
    return ((JSON.parse(readFileSync(f, 'utf8')) as { packages?: LockPkgs }).packages ?? {}) as LockPkgs;
  };
  try {
    const lock = read(path.join(root, dir, 'package-lock.json'));
    if (!lock) return { ...base, state: 'no_lock', tone: 'unknown' };
    const inst = read(path.join(root, dir, 'node_modules', '.package-lock.json'));
    if (!inst) return { ...base, state: 'no_install', tone: 'bad' };
    const bad: string[] = [];
    const extra: string[] = [];
    let missing = 0;
    let mismatched = 0;
    for (const [k, v] of Object.entries(lock)) {
      if (k === '') continue; // 저장소 자신
      const h = inst[k];
      if (!h) {
        if (!v.optional) {
          missing++;
          bad.push(k);
        }
        continue;
      }
      if (h.version !== v.version || (h.integrity && v.integrity && h.integrity !== v.integrity)) {
        mismatched++;
        bad.push(k);
      }
    }
    for (const k of Object.keys(inst)) if (!(k in lock)) extra.push(k);
    const name = (k: string) => k.replace(/^.*node_modules\//, '');
    const state: DepsView['state'] = missing + mismatched > 0 ? 'mismatch' : extra.length > 0 ? 'drift' : 'match';
    return {
      dir,
      state,
      missing,
      mismatched,
      extra: extra.length,
      sample: [...bad, ...extra].slice(0, SAMPLE_MAX).map(name),
      tone: state === 'mismatch' ? 'bad' : state === 'drift' ? 'warn' : 'ok',
    };
  } catch {
    return { ...base, state: 'error', tone: 'unknown' };
  }
}

// ─── 설치 꾸러미(mode package) ──────────────────────────────────────────────
/** 꾸러미 도장 stamp.json 의 칸 중 여기서 읽는 것(scripts/build-package.ts Stamp) */
export interface PackageStamp {
  version: string;
  commit: string;
  commitDate?: string;
  dirty?: boolean;
  os: string;
  node: { version: string; abi: string };
  files: Record<string, string>;
}
/** 꾸러미 start.cjs 가 내보내는 검사 — pm2 입구 · 꾸러미 ecosystem.config.js · install.cjs · tools 가 같이 쓰는 그 함수들 */
export interface PackageKit {
  readStamp(dir: string): { stamp?: PackageStamp; problem?: string };
  machineProblem(stamp: PackageStamp): string | null;
  settingsProblem(env: Record<string, string>, pkgDir: string): string | null;
  loadEnv(file: string): Record<string, string> | null;
}
/**
 * 꾸러미 폴더의 start.cjs 를 싣는다(규칙을 여기서 다시 짜지 않게 — 그 파일이 곧 pm2 가 돌리는 입구다). 꾸러미 프로세스에선 이미 실린 모듈이라
 * 캐시가 돌려준다(입구 main() 은 require.main 일 때만 돈다). 없거나 깨지면 null(꾸러미가 온전하지 않다 — 다음 기동이 못 뜬다).
 * createRequire 로 부른다 — 묶을 때 esbuild 가 따라가 hub.cjs 에 넣지 않게(꾸러미 판의 경고 0 규칙 · 그 자리의 바로 그 파일).
 */
export function packageKit(dir: string): PackageKit | null {
  try {
    const k = createRequire(path.join(dir, 'package.json'))(path.join(dir, 'start.cjs')) as Partial<PackageKit>;
    return typeof k.readStamp === 'function' && typeof k.machineProblem === 'function' && typeof k.settingsProblem === 'function' && typeof k.loadEnv === 'function'
      ? (k as PackageKit)
      : null;
  } catch {
    return null;
  }
}

export interface PackageView {
  /** 도장을 읽었나(start.cjs readStamp — 판 · 커밋 · Node ABI · OS · 파일 목록) — 아니면 아래는 null */
  stamp: boolean;
  /** 꾸러미 커밋의 시각(도장 · ISO) */
  commitDate: string | null;
  /** 꾸러미를 만든 OS-cpu(win32-x64 …) */
  os: string | null;
  /** 꾸러미를 만든 Node 판 · ABI(better-sqlite3 의 .node 는 ABI 마다 다른 판) */
  node: string | null;
  abi: string | null;
  /** 이 프로세스(Node ABI · OS)가 꾸러미와 맞나 — start.cjs machineProblem 그대로 · 아니면 다음 기동이 3 · 도장이 없으면 null */
  machine: boolean | null;
}

/** 꾸러미가 지켜야 하는 것: 이 PC 와 맞다(아니면 다음 기동이 멈춘다 = 빨강) · dirty = 개발 확인용 꾸러미(커밋 안 한 수정 — 배포가 없어 멈추지는 않는다 = 노랑) */
export function packageBuildTone(commit: string | null, dirty: boolean | null, p: PackageView): Tone {
  if (p.machine === false) return 'bad';
  if (commit === null || dirty === null) return 'unknown';
  return dirty ? 'warn' : 'ok';
}

export function packageView(stamp: PackageStamp | null, kit: PackageKit | null): PackageView {
  if (!stamp) return { stamp: false, commitDate: null, os: null, node: null, abi: null, machine: null };
  return {
    stamp: true,
    commitDate: typeof stamp.commitDate === 'string' ? stamp.commitDate : null,
    os: stamp.os,
    node: stamp.node.version,
    abi: String(stamp.node.abi),
    machine: kit ? kit.machineProblem(stamp) === null : null,
  };
}

/** 꾸러미 파일 sha256 — 자리 → (크기 · 수정 시각 · 바뀐 시각 → 값). 프로세스 하나에 하나(시험은 따로 준다) */
export type HashCache = Map<string, { mark: string; hash: string }>;
const HASH_CACHE: HashCache = new Map();

/** 꾸러미 폴더의 파일 모두(꾸러미 기준 · 슬래시) — 링크 · 정션은 따라가지 않는다(그 자체를 한 줄로 · 도장엔 없다) */
function packageFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(abs, e.name), r);
      else out.push(r);
    }
  };
  walk(dir, '');
  return out;
}

function sha256Of(abs: string, cache: HashCache): string {
  const st = statSync(abs);
  const mark = `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
  const hit = cache.get(abs);
  if (hit && hit.mark === mark) return hit.hash;
  const hash = createHash('sha256').update(readFileSync(abs)).digest('hex');
  cache.set(abs, { mark, hash });
  return hash;
}

/** 도장에 없어도 꾸러미 안에 있어야 하는 것 — 도장 자신 · 설치기가 쓰는 .env(scripts/package/install.cjs ②) */
export const PACKAGE_OWN_FILES: ReadonlySet<string> = new Set(['stamp.json', '.env']);

/**
 * 꾸러미 파일 ↔ 도장(파일마다 sha256) — install.cjs ⓪ verifyFiles 와 같은 대조 + 꾸러미에만 있는 파일. 읽기만.
 * 값은 (크기 · 수정 시각 · 바뀐 시각)이 그대로면 지난 sha256 을 다시 쓴다 — 탭이 열려 있는 60초마다 꾸러미 전부를 다시 읽지 않게(첫 번만 다 읽는다).
 * 시각까지 그대로 되돌려 고친 파일은 못 본다 — 보안 경계가 아니라 "풀린 꾸러미가 도장과 같은가"의 확인이다(설치 · 판 올리기가 늘 다 대조한다).
 */
export function packageFilesView(dir: string, stamp: PackageStamp | null, cache: HashCache = HASH_CACHE): DepsView {
  const base: DepsView = { dir: 'package', state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' };
  if (!stamp) return { ...base, state: 'no_stamp', tone: 'bad' };
  try {
    const here = new Set(packageFiles(dir));
    const bad: string[] = [];
    let missing = 0;
    let mismatched = 0;
    for (const [f, want] of Object.entries(stamp.files)) {
      if (!here.has(f)) {
        missing++;
        bad.push(f);
      } else if (sha256Of(path.join(dir, f), cache) !== want) {
        mismatched++;
        bad.push(f);
      }
    }
    let extra = 0;
    for (const f of here) if (!(f in stamp.files) && !PACKAGE_OWN_FILES.has(f)) extra++;
    const state: DepsView['state'] = missing + mismatched > 0 ? 'mismatch' : extra > 0 ? 'drift' : 'match';
    return {
      ...base,
      state,
      missing,
      mismatched,
      extra,
      sample: bad.slice(0, SAMPLE_MAX).map((k) => k.replace(/^.*node_modules\//, '')),
      tone: state === 'mismatch' ? 'bad' : state === 'drift' ? 'warn' : 'ok',
    };
  } catch {
    return { ...base, state: 'error', tone: 'unknown' };
  }
}

// ─── 기동 ───────────────────────────────────────────────────────────────────
export interface BootView {
  startedAt: string;
  commit: string | null;
  dirty: boolean | null;
  boot: string;
  version: string | null;
  /** 지난 프로세스의 마지막 살아 있음(5분 단위) — 그때부터 이 기동까지가 부재 */
  prevAliveAt: string | null;
  /** 부재(ms) — prevAliveAt 이 없으면 null(첫 기동 · 기록 전) · 5분 단위라 그 뒤 최대 5분 더 살았을 수 있다 */
  downMs: number | null;
}
/** 운영 카드에 싣는 최근 기동 수(새것부터) */
export const RECENT_BOOTS = 5;
/** 최근 기동을 세는 기간 */
export const BOOTS_WINDOW_MS = 30 * DAY_MS;

export function bootView(b: HubBootRow): BootView {
  const down = b.prevAliveAt ? Date.parse(b.startedAt) - Date.parse(b.prevAliveAt) : NaN;
  return {
    startedAt: b.startedAt,
    commit: b.buildCommit,
    dirty: b.buildDirty === null ? null : b.buildDirty === 1,
    boot: b.bootKind,
    version: b.buildVersion,
    prevAliveAt: b.prevAliveAt,
    downMs: Number.isFinite(down) ? Math.max(0, down) : null,
  };
}

// ─── 묶기 ───────────────────────────────────────────────────────────────────
/** restHealthBody(src/api/routes/misc.ts)의 꼴 — /health 전부 */
export interface HealthBody {
  commit: string | null;
  dirty: boolean | null;
  started_at: string;
  boot: string;
  tools: number;
  tls: boolean;
  version: string | null;
  tls_expiry?: { what: string; file: string; at: string; days_left: number };
}

export interface OpsView {
  /** 어느 규칙으로 봤나 — run = 이 PC 의 실행 폴더(배포 규칙) · package = 설치 꾸러미(꾸러미 규칙) */
  mode: OpsMode;
  build: { commit: string | null; dirty: boolean | null; startedAt: string; boot: string; version: string | null; node: string; tone: Tone };
  /** 꾸러미일 때만(실행 폴더 = null) — 도장의 커밋 시각 · OS · Node · 이 PC 와 맞나(판정은 build.tone 에) */
  package: PackageView | null;
  toolCount: number;
  tls: { on: boolean; expiry: { what: string; at: string; daysLeft: number } | null; warnDays: number; tone: Tone };
  boots: { recent: BootView[]; inWindow: number; windowDays: number; current: boolean; skipped: boolean };
  env: EnvView;
  deps: DepsView[];
  tone: Tone;
}

const RANK: Record<Tone, number> = { ok: 0, unknown: 1, warn: 2, bad: 3 };
export function worst(ts: readonly Tone[]): Tone {
  return ts.reduce<Tone>((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');
}

export function tlsTone(on: boolean, daysLeft: number | null): Tone {
  if (!on) return 'warn';
  if (daysLeft === null) return 'unknown';
  if (daysLeft <= 0) return 'bad';
  return daysLeft <= TLS_EXPIRY_WARN_DAYS ? 'warn' : 'ok';
}

/** 실행 폴더가 지켜야 하는 것: 커밋에서 깨끗하게(dirty = 배포가 멈춘다) · 묶은 판(tsx = 묶기 실패 뒤 예전 길) */
export function buildTone(commit: string | null, dirty: boolean | null, boot: string): Tone {
  if (commit === null || dirty === null) return 'unknown';
  if (dirty) return 'bad';
  return boot === 'bundle' ? 'ok' : 'warn';
}

export interface OpsInput {
  health: HealthBody;
  now?: number;
  runDir?: string;
  /** 시험용 — 기본은 hub_boots(없으면 skipped) */
  boots?: () => HubBootRow[];
  /** for tests — default = opsModeOf(runDir) */
  mode?: OpsMode;
}

/** 꾸러미 갈래 — 꾸러미 start.cjs 의 검사로 .env 규칙 · 자리 규칙 · 도장 · 이 PC · 파일 대조 */
function packageParts(runDir: string): { pkg: PackageView; env: EnvView; deps: DepsView[] } {
  const kit = packageKit(runDir);
  const stamp = kit?.readStamp(runDir).stamp ?? null;
  const file = path.join(runDir, '.env');
  const keys = envKeysOf(file);
  // 값(자리)은 이 줄에서만 산다 — settingsProblem 의 글도 버리고 판정만 남긴다
  const vals = keys === null || !kit ? null : kit.loadEnv(file);
  const places: Tone = !kit || vals === null ? 'unknown' : kit.settingsProblem(vals, runDir) === null ? 'ok' : 'bad';
  return { pkg: packageView(stamp, kit), env: envView(keys, PACKAGE_ENV_RULES, places), deps: [packageFilesView(runDir, stamp)] };
}

export function opsView(o: OpsInput): OpsView {
  const now = o.now ?? Date.now();
  const runDir = o.runDir ?? RUN_DIR;
  const h = o.health;

  let rows: HubBootRow[] = [];
  let skipped = false;
  try {
    rows = (o.boots ?? (() => hubBootsBetween(new Date(now - BOOTS_WINDOW_MS).toISOString(), null)))();
  } catch (err) {
    // 표가 없는 배포 창 — 조용히 0 으로 위장하지 않는다(히스토리의 skipped 와 같은 결)
    if (/no such table/i.test(String((err as Error)?.message))) skipped = true;
    else throw err;
  }
  const recent = rows.slice(-RECENT_BOOTS).reverse().map(bootView);

  const mode = o.mode ?? opsModeOf(runDir);
  const p = mode === 'package' ? packageParts(runDir) : null;
  const source = mode === 'source';
  const tone = p ? packageBuildTone(h.commit, h.dirty, p.pkg) : source ? (h.commit === null ? 'unknown' : 'ok') : buildTone(h.commit, h.dirty, h.boot);
  const build = { commit: h.commit, dirty: h.dirty, startedAt: h.started_at, boot: h.boot, version: h.version, node: process.version, tone };
  const expiry = h.tls_expiry ? { what: h.tls_expiry.what, at: h.tls_expiry.at, daysLeft: h.tls_expiry.days_left } : null;
  const tls = { on: h.tls, expiry, warnDays: TLS_EXPIRY_WARN_DAYS, tone: tlsTone(h.tls, expiry?.daysLeft ?? null) };
  const env = p ? p.env : source ? envView(envKeysOf(path.join(runDir, '.env')), [], null, false) : envView(envKeysOf(path.join(runDir, '.env')));
  const deps = p ? p.deps : [depsView(runDir, '.'), depsView(runDir, 'hub-ui')];
  return {
    mode,
    build,
    package: p ? p.pkg : null,
    toolCount: h.tools,
    tls,
    boots: { recent, inWindow: rows.length, windowDays: BOOTS_WINDOW_MS / DAY_MS, current: recent[0]?.startedAt === h.started_at, skipped },
    env,
    deps,
    tone: worst([build.tone, tls.tone, env.tone, ...deps.map((d) => d.tone)]),
  };
}
