// 위생 규칙의 정본 + 결과물 스캔 — 추적 파일 게이트(test/tree-hygiene.test.ts)와 결과물 게이트(이 파일의 CLI)가 **같은 함수**를 쓴다
// (ADR-005 #3170 ② · 규칙 처음 = 리포트 hub-open-source-readiness #2202 §03 "게이트" 줄 · 소유자 11-07 "권장대로").
//
// ■ 무엇을 보나 — 값은 저장소에 적지 않는다(이 PC 에서 그때 읽거나 꼴로 본다)
//   (a) 실제 대역: ① 192.168 주소는 흔한 예시 대역(셋째 자리 0 · 1)만 — 그 밖은 진짜 집 · 사무실 망일 수 있다
//                 ② 이 PC 가 지금 쓰는 사설 IPv4 대역(/24 · os.networkInterfaces · 예시 대역은 못 가르니 뺀다)
//   (b) 개인 절대 경로: ① 사용자 폴더 꼴(드라이브:/Users/<이름> · /home/<이름> · /Users/<이름> — 예시 이름 · 자리표시는 받는다)
//                      ② 이 PC 의 집 폴더 · 개발 폴더(이 저장소 · worktree 면 본 체크아웃) · 그 부모
//   (c) 이 PC 이름(os.hostname() 의 첫 마디 · 대소문자 무시 · 짧거나 흔한 기본 이름은 건너뛴다)
//   (d) 개인 키 머리(PEM 의 PRIVATE KEY 머리줄) — 시험 인증서는 test/tls-fixture.ts 가 그때 만든다
//   (e) 다른 팀 이름(공개 계획 #3466 1a · 12-01) — 이 PC 의 허브 DB(읽기만 · 기본 = 본 체크아웃의 hub.db · env HYGIENE_HUB_DB)의
//       워크스페이스 이름(agents.workspace_id · workspaces.id) 중 허브 자신(mcp_hub) · 4자 미만 · 일반 낱말로만 된 이름(GENERIC_NAME_WORDS —
//       흔한 낱말은 그대로)을 뺀 것. 대소문자 무시 · `-` 와 `_` 는 같게 · 앞뒤가 영숫자가 아니어야(`이름-project-기기` 꼴 ID · 한글 조사 앞도).
//       근원(허브 DB)이 없으면 규칙이 빈다 — CLI 는 요약 아래 한 줄로 켜짐(이름 수) · 꺼짐을 밝힌다. 이름 목록은 저장소에 두지 않는다.
//       바꿀 때는 뜻이 같은 일반 예시로(team_a · example-ws 꼴 — 시험의 겹침 · 순서 관계는 그대로).
//   점 앞 역슬래시(정규식 · 문자열 안 꼴)와 \ · \\ · / 가 섞인 경로도 같은 것으로 본다.
// ■ 두 게이트
//   • 추적 파일(내보낼 트리) = test/tree-hygiene.test.ts — 범위는 scripts/export-manifest.ts 의 공개 트리 목록(그 정의 한 곳).
//   • 결과물(②) = 아무 폴더 · 파일(묶은 판 hub.cjs 같은 큰 글 · 꾸러미 폴더) — git 밖이라 추적 파일 게이트가 못 본다.
//       npx tsx scripts/hygiene-scan.ts <폴더|파일>
//     종료 0 = 깨끗 · 1 = 걸림 · 2 = 사용법(인자 · 없는 자리 · 읽은 파일 0 — 빈 결과를 "깨끗"으로 읽지 않는다).
//     이 PC 값 = 위 (b)② 에 **훑는 자리 자신**을 더한다(옮겨 쓰는 결과물이 제 자리의 절대 경로를 품으면 다른 PC 에서 깨진다 ·
//     부모는 더하지 않는다 — /usr/lib 같은 흔한 자리가 걸리지 않게).
//     심링크는 따라가지 않고 센다(요약 줄 — 조용히 빠지지 않게).
// ■ 바이너리(NUL 바이트 · .node · dll · 이미지 …)에는 **이 PC 규칙만**(BINARY_RULES = own-dir · own-band · host-name — 11-25 소유자
//   "권고안으로") — 네이티브를 이 PC 에서 다시 빌드하면(npm rebuild · 미리 빌드된 판이 없는 Node 큰 판) .node 에 이 PC 폴더 경로가 박힌다.
//   풀이 셋: latin1(바이트 그대로) · utf16le 짝수 · 홀수 자리(Windows 바이너리의 넓은 글). 사용자 폴더 꼴 · 192.168 · 키 머리는 글에만 —
//   남의 빌드 서버 경로(미리 빌드된 판)가 오탐이 되지 않게. 걸리면 줄 대신 [바이너리](줄 0) · 규칙마다 한 번.
// ■ 빨강이면: 문서용 주소(192.0.2.x · 198.51.100.x · 203.0.113.x — 주소의 종류가 상관없을 때) · 예시 사설 주소
//   (192.168.1.x · 10.0.0.x — 사설망이어야 뜻이 설 때) · 상대 경로 · 환경 변수 · 자리표시로 바꾼다(결과물이면 만드는 쪽을 고친다).
// ■ 실패 글에는 값을 싣지 않는다(파일 · 줄 · 규칙만 · 결과물은 훑는 자리 기준 상대 경로) — 출력이 로그 · CI 로 나가도 새지 않게.
//   이 파일도 공개 트리 안이다 — 규칙은 꼴(정규식)로만 적고 실제 값을 넣지 않는다.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import Database from 'better-sqlite3';

/** 이 스크립트가 든 저장소 — 개발 폴더(b)② 의 기준 */
export const REPO_ROOT = join(__dirname, '..');

export type Rule = 'lan-band' | 'own-band' | 'home-dir' | 'own-dir' | 'host-name' | 'private-key' | 'team-name';
export const RULE_LABEL: Record<Rule, string> = {
  'lan-band': '192.168 예시 밖 대역(실제 망일 수 있다)',
  'own-band': '이 PC 의 사설 대역',
  'home-dir': '사용자 폴더 경로',
  'own-dir': '이 PC 의 집 · 개발 폴더 경로',
  'host-name': '이 PC 이름',
  'private-key': '개인 키 머리',
  'team-name': '다른 팀 이름(이 허브의 다른 워크스페이스)',
};
/** (e) 근원 — db = 허브 DB 를 읽었다 · none = 허브 DB 가 없다(규칙이 빈다) · unreadable = 있는데 못 읽었다(규칙이 빈다) */
export type TeamSource = 'db' | 'none' | 'unreadable';
export interface Ctx {
  /** 이 PC 의 사설 /24 — 'a.b.c' */
  ownBands: string[];
  /** 이 PC 의 집 · 개발 폴더(슬래시) */
  ownDirs: string[];
  hostname: string | null;
  /** (e) 다른 팀 이름 — 없으면 규칙이 빈다(값은 찍지 않는다) */
  teamNames?: string[];
  teamSource?: TeamSource;
}
export interface Hit {
  file: string;
  line: number;
  rule: Rule;
}

// ─── 규칙 ───────────────────────────────────────────
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 점 — 앞에 역슬래시가 몇 개 있어도(정규식 · 문자열 안 꼴) */
const DOT = String.raw`\\*\.`;
/** 경로 구분 — / · \ · \\ 섞여도 */
const SEP = String.raw`(?:\\|\/)+`;
const EXAMPLE_192 = new Set(['0', '1']);
/** 예시로 쓰는 사설 /24 — 이 PC 대역이 여기 들면 (a)② 에서 뺀다(예시와 못 가른다) */
const EXAMPLE_BANDS = new Set(['10.0.0', '192.168.0', '192.168.1']);
const RE_192 = new RegExp(String.raw`(?<![\w.])192${DOT}168${DOT}(\d{1,3})(?!\d)`, 'g');
const RE_WIN_HOME = new RegExp(String.raw`(?<![A-Za-z0-9])[A-Za-z]:${SEP}(?:Users|Documents and Settings)${SEP}([^\\/\s'"\x60<>:*?|]+)`, 'gi');
const RE_POSIX_HOME = /(?<![\w.~/-])\/(?:home|Users)\/([^/\s'"`<>:*?|]+)/g;
const PLACEHOLDER_USERS = new Set(['example', 'x', 'a', 'user', 'username', 'name', 'me', 'you', 'someone', 'public', 'default']);
const isPlaceholderUser = (name: string): boolean => PLACEHOLDER_USERS.has(name.toLowerCase()) || /^[<%${[]/.test(name);
/** 흔한 기본 이름은 개인 흔적이 아니다(시험 견본과도 겹친다) */
const GENERIC_HOSTS = new Set(['localhost', 'ubuntu', 'debian', 'fedora', 'raspberrypi', 'runner', 'docker', 'desktop', 'laptop', 'macbook', 'server']);
const MIN_HOST_LEN = 5;
const RE_PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;

/** (e) 허브 자신의 워크스페이스 — 다른 팀이 아니다(코드 곳곳의 기본값) */
export const SELF_WORKSPACE = 'mcp_hub';
export const MIN_TEAM_NAME_LEN = 4;
/**
 * (e) CSS 이름 있는 색(CSS Color 4 · 148) — 남의 색 표(sharp 가 싣는 색 꼴 · 묶은 판 hub.cjs)에 그대로 나온다. 색 이름인 워크스페이스는
 * 흔한 낱말로 본다(12-01 실측: 결과물 게이트 둘이 남의 색 표에서 빨개졌다 — 공개 트리의 그 이름은 바꿔 두었다).
 */
const CSS_COLOR_WORDS = (
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
  'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
  'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral ' +
  'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
  'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple ' +
  'mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite ' +
  'navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink ' +
  'plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
  'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' ');

/**
 * (e) 일반 낱말 — 이 낱말들로만 된 워크스페이스 이름은 팀을 드러내지 않는다(흔한 낱말은 그대로 · #3466 1a). project · showcase ·
 * workspace · hub = 이 허브의 기능 낱말(3층 구조 · 쇼케이스 연동) · CSS 색 이름(위). 새 워크스페이스 이름이 코드에 흔한 낱말이라 게이트가
 * 엉뚱하게 빨개지면 **그 낱말**을 더한다(팀 고유 이름은 넣지 않는다 — 넣으면 그 이름이 저장소에 남는다).
 */
const GENERIC_NAME_WORDS = new Set([
  ...CSS_COLOR_WORDS,
  'test',
  'tests',
  'demo',
  'design',
  'example',
  'sample',
  'sandbox',
  'playground',
  'scratch',
  'tmp',
  'temp',
  'default',
  'dev',
  'prod',
  'staging',
  'main',
  'workspace',
  'project',
  'showcase',
  'hub',
]);

/** (e) 워크스페이스 ID 들 → 다른 팀 이름(허브 자신 · 짧은 · 일반 낱말로만 된 이름을 뺀다 · 겹침 없이 정렬) */
export function teamNamesOf(ids: Iterable<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const raw of ids) {
    const id = (raw ?? '').trim();
    if (id.length < MIN_TEAM_NAME_LEN || id.toLowerCase().replace(/-/g, '_') === SELF_WORKSPACE) continue;
    const words = id.toLowerCase().split(/[-_.\s]+/).filter(Boolean);
    if (words.every((w) => GENERIC_NAME_WORDS.has(w))) continue;
    out.add(id);
  }
  return [...out].sort();
}

/** (e) 허브 DB 에서 읽는다 — 읽기 전용 · 없는 파일을 만들지 않는다 · 값은 돌려줄 뿐 찍지 않는다 */
export function readTeamNames(dbPath: string): { names: string[]; source: TeamSource } {
  if (!existsSync(dbPath)) return { names: [], source: 'none' };
  try {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const rows = db.prepare('SELECT workspace_id AS id FROM agents UNION SELECT id FROM workspaces').all() as { id: string | null }[];
      return { names: teamNamesOf(rows.map((r) => r.id)), source: 'db' };
    } finally {
      db.close();
    }
  } catch {
    return { names: [], source: 'unreadable' }; // 표가 없는 DB · 잠김 — 규칙이 빈다(CLI 줄 · 시험이 이 PC 에서 켜졌는지 본다)
  }
}

/** (e) 이름 하나 → 꼴(`-` · `_` 같게) · 이름들 → 한 정규식(긴 것부터) */
function teamRe(names: readonly string[] | undefined): RegExp | null {
  if (!names?.length) return null;
  const alt = names
    .map((n) => n.split(/[-_]/).map(esc).join('[-_]'))
    .sort((a, b) => b.length - a.length)
    .join('|');
  return new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`, 'i');
}

function hostRe(hostname: string | null): RegExp | null {
  const h = (hostname ?? '').split('.')[0];
  if (h.length < MIN_HOST_LEN || GENERIC_HOSTS.has(h.toLowerCase())) return null;
  return new RegExp(`(?<![A-Za-z0-9_-])${esc(h)}(?![A-Za-z0-9_-])`, 'i');
}

/** 폴더 하나 → 그 폴더(와 그 아래)를 가리키는 꼴들(드라이브 꼴 · MSYS /d/… 꼴) */
function dirRes(dir: string): RegExp[] {
  const parts = dir.replace(/\\/g, '/').split('/').filter(Boolean);
  const body = (ps: string[]) => ps.map(esc).join(SEP);
  const tail = String.raw`(?![\w.-])`;
  const out = [new RegExp(String.raw`(?<![\w.])${dir.startsWith('/') ? '/' : ''}${body(parts)}${tail}`, 'i')];
  const drive = /^([A-Za-z]):$/.exec(parts[0] ?? '');
  if (drive) out.push(new RegExp(String.raw`(?<![\w.])/${drive[1]}${SEP}${body(parts.slice(1))}${tail}`, 'i'));
  return out;
}

/** 한 글에서 걸리는 자리 — 줄 번호 · 규칙만(값은 싣지 않는다) */
export function findLeaks(text: string, ctx: Ctx): { line: number; rule: Rule }[] {
  const host = hostRe(ctx.hostname);
  // 대역 뒤에 주소 꼴(점 + 숫자 · x · * · 글자 아님 · /24)이 이어질 때만 — 판 글자(^10.1.0 · 10.1.0-beta · 10.1.0.tgz)는 걸지 않는다
  // (12-02 CI 러너의 대역 10.1.0 이 package-lock 의 판 · 내려받기 주소에 걸렸다)
  const bands = ctx.ownBands.map((b) => new RegExp(String.raw`(?<![\w.])${b.split('.').map(esc).join(DOT)}(?:${DOT}(?:\d|[xX*]|(?![A-Za-z]))|\/\d)`));
  const dirs = ctx.ownDirs.flatMap(dirRes);
  const team = teamRe(ctx.teamNames);
  const out: { line: number; rule: Rule }[] = [];
  text.split('\n').forEach((l, i) => {
    const hit = (rule: Rule) => out.push({ line: i + 1, rule });
    for (const m of l.matchAll(RE_192))
      if (!EXAMPLE_192.has(String(Number(m[1])))) {
        hit('lan-band');
        break;
      }
    if (bands.some((r) => r.test(l))) hit('own-band');
    if ([...l.matchAll(RE_WIN_HOME), ...l.matchAll(RE_POSIX_HOME)].some((m) => !isPlaceholderUser(m[1]))) hit('home-dir');
    if (dirs.some((r) => r.test(l))) hit('own-dir');
    if (host?.test(l)) hit('host-name');
    if (RE_PRIVATE_KEY.test(l)) hit('private-key');
    if (team?.test(l)) hit('team-name');
  });
  return out;
}

/** 이 PC 의 사설 IPv4 /24 — 예시 대역 · 루프백 · 공인 주소는 뺀다 */
export function ownLanBands(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>): string[] {
  const out = new Set<string>();
  for (const list of Object.values(ifaces))
    for (const a of list ?? []) {
      if (a.internal || (a.family !== 'IPv4' && (a.family as unknown) !== 4)) continue;
      const m = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(a.address);
      if (!m) continue;
      const [o1, o2] = [Number(m[1]), Number(m[2])];
      const priv = o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168);
      const band = `${m[1]}.${m[2]}.${m[3]}`;
      if (priv && !EXAMPLE_BANDS.has(band)) out.add(band);
    }
  return [...out];
}

/** 이 PC 의 집 · 개발 폴더 · 그 부모 + exact(부모 없이 그 자리만) — 뿌리(드라이브 · /) · 사용자 폴더의 뿌리(…/Users · /home)는 뺀다 */
export function ownDirsOf(home: string, devDirs: string[], exact: string[] = []): string[] {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const out = new Set<string>();
  // 부모 = 정규화(/)한 뒤 posix dirname — OS 의 dirname 은 Linux 에서 Windows 꼴 자리(D:\work\proj)의 부모를 "." 로 답한다(CI ubuntu 12-07)
  for (const d of [home, ...devDirs, ...devDirs.map((x) => posix.dirname(norm(x))), ...exact].map(norm)) {
    const segs = d.split('/').filter((s) => s && !/^[A-Za-z]:$/.test(s));
    if (segs.length === 0 || /^([A-Za-z]:)?\/?(users|home)$/i.test(d)) continue;
    out.add(d);
  }
  return [...out];
}

/** 허용 목록 적용 — 남은 자리 + 더는 안 맞는(낡은) 허용 줄 */
export function applyAllow<T extends { file: string; rule: Rule }>(hits: T[], allow: { file: string; rule: Rule }[]): { rest: T[]; stale: { file: string; rule: Rule }[] } {
  const used = new Set<number>();
  const rest = hits.filter((h) => {
    const i = allow.findIndex((a) => a.file === h.file && a.rule === h.rule);
    if (i < 0) return true;
    used.add(i);
    return false;
  });
  return { rest, stale: allow.filter((_, i) => !used.has(i)) };
}

// ─── 이 PC 값 ────────────────────────────────────────
export function readIfaces(): NodeJS.Dict<os.NetworkInterfaceInfo[]> {
  try {
    return os.networkInterfaces();
  } catch {
    return {}; // 읽을 수 없는 환경(일부 격리 실행기) — (a)② 만 빠진다 · ① 은 그대로
  }
}

/** (e) 허브 DB 자리 — 넘긴 값 › env HYGIENE_HUB_DB › 본 체크아웃의 hub.db(이 PC 의 운영 DB 자리 · 루트 CLAUDE.local.md 의 실행 폴더 .env DB_PATH) */
export const teamDbOf = (main: string, given?: string): string => given ?? process.env.HYGIENE_HUB_DB ?? join(main, 'hub.db');

/** 이 PC 의 값 — 개발 폴더 = root + (worktree 면) 본 체크아웃 · exact = 부모 없이 더할 자리(결과물 스캔의 훑는 자리) · teamDb = (e) 근원(시험) */
export function realCtx(root = REPO_ROOT, ifaces = readIfaces(), exact: string[] = [], teamDb?: string): Ctx {
  let main = root;
  try {
    const common = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    main = dirname(common);
  } catch {
    // git 이 없거나 저장소가 아니면 이 폴더만
  }
  const team = readTeamNames(teamDbOf(main, teamDb));
  return { ownBands: ownLanBands(ifaces), ownDirs: ownDirsOf(os.homedir(), [root, main], exact), teamNames: team.names, teamSource: team.source, hostname: os.hostname() };
}

/** (e) CLI 한 줄 — 켜짐(이름 수) · 꺼짐(까닭) · 이름은 싣지 않는다 */
export function teamLine(ctx: Ctx): string {
  const n = ctx.teamNames?.length ?? 0;
  if (ctx.teamSource === 'db') return `다른 팀 이름 규칙: 켜짐 — 허브 DB 의 이름 ${n}개(값은 찍지 않는다)`;
  if (ctx.teamSource === 'unreadable') return '다른 팀 이름 규칙: 꺼짐 — 허브 DB 를 못 읽었다(근원이 없으면 규칙이 빈다)';
  return '다른 팀 이름 규칙: 꺼짐 — 허브 DB 가 없다(근원이 없으면 규칙이 빈다 · HYGIENE_HUB_DB 로 짚을 수 있다)';
}

// ─── 훑기(두 게이트가 같은 길) ─────────────────────────
export interface ScanResult {
  hits: Hit[];
  /** 읽은 글 파일 수 */
  read: number;
  /** NUL 바이트가 있어 이 PC 규칙만 건 파일 수 */
  binary: number;
}

/** 바이너리에 거는 규칙 — 이 PC 값만(남의 빌드 서버 경로 · 바이트 우연은 오탐이라 꼴 규칙은 글에만) */
export const BINARY_RULES: ReadonlySet<Rule> = new Set<Rule>(['own-dir', 'own-band', 'host-name']);

/** 바이너리 한 덩이에서 걸리는 이 PC 규칙(겹침 없이) — latin1 · utf16le 짝수 · 홀수 자리 */
export function binaryLeaks(buf: Buffer, ctx: Ctx): Rule[] {
  const views = [buf.toString('latin1'), buf.toString('utf16le'), buf.subarray(1).toString('utf16le')];
  const got = new Set<Rule>();
  for (const v of views) for (const h of findLeaks(v, ctx)) if (BINARY_RULES.has(h.rule)) got.add(h.rule);
  return [...got];
}

/** base 아래 파일들(슬래시 상대 경로)을 읽어 규칙을 건다 — 바이너리는 이 PC 규칙만(줄 0) · 없는 파일(작업 폴더에서 지운 추적 파일)은 건너뛴다 */
export function scanFiles(base: string, files: string[], ctx: Ctx): ScanResult {
  const hits: Hit[] = [];
  let read = 0;
  let binary = 0;
  for (const file of files) {
    let buf: Buffer;
    try {
      buf = readFileSync(join(base, file));
    } catch {
      continue;
    }
    if (buf.includes(0)) {
      binary++;
      for (const rule of binaryLeaks(buf, ctx)) hits.push({ file, line: 0, rule });
      continue;
    }
    read++;
    for (const h of findLeaks(buf.toString('utf8'), ctx)) hits.push({ file, ...h });
  }
  return { hits, read, binary };
}

/** 폴더 아래 모든 파일(슬래시 상대 경로 · 정렬) — 심링크는 따라가지 않고 센다 */
export function walkFiles(dir: string): { files: string[]; links: number } {
  const files: string[] = [];
  let links = 0;
  const walk = (abs: string, rel: string) => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(a);
      if (st.isSymbolicLink()) links++;
      else if (st.isDirectory()) walk(a, r);
      else if (st.isFile()) files.push(r);
    }
  };
  walk(dir, '');
  return { files, links };
}

/** 결과물 스캔의 이 PC 값 — 이 저장소 기준 값(집 · 개발 폴더 · 그 부모 · 이름 · 대역) + 훑는 자리 자신(부모는 안) */
export const targetCtx = (base: string): Ctx => realCtx(REPO_ROOT, readIfaces(), [base]);

/** 결과물 하나(폴더 · 파일)를 훑는다 — ctx 를 안 주면 targetCtx(폴더 = 그 폴더 · 파일 = 든 폴더) */
export function scanTarget(target: string, ctx?: Ctx): ScanResult & { files: number; links: number; ctx: Ctx } {
  const abs = resolve(target);
  const isDir = lstatSync(abs).isDirectory();
  const base = isDir ? abs : dirname(abs);
  const { files, links } = isDir ? walkFiles(abs) : { files: [basename(abs)], links: 0 };
  const used = ctx ?? targetCtx(base);
  const r = scanFiles(base, files, used);
  return { ...r, files: files.length, links, ctx: used };
}

// ─── CLI ─────────────────────────────────────────────
const USAGE = 'usage: npx tsx scripts/hygiene-scan.ts <폴더|파일>   (종료 0 깨끗 · 1 걸림 · 2 사용법)';

export function main(argv: string[]): number {
  const say = (s: string) => process.stdout.write(`${s}\n`);
  const fail = (s: string) => {
    process.stderr.write(`${s}\n${USAGE}\n`);
    return 2;
  };
  if (argv.length !== 1 || argv[0].startsWith('-')) return fail('인자는 훑을 자리 하나');
  let r: ReturnType<typeof scanTarget>;
  try {
    r = scanTarget(argv[0]);
  } catch {
    return fail('훑을 자리를 못 읽었다(없는 자리?)'); // 값(경로)은 싣지 않는다
  }
  const summary = `훑음: 파일 ${r.files} · 글 ${r.read} · 바이너리 ${r.binary}(이 PC 규칙만) · 심링크 ${r.links}(안 따라감)`;
  if (r.read + r.binary === 0) return fail(`${summary} — 읽은 파일이 0 이다(빈 자리 · 잘못 짚었나) · 깨끗으로 읽지 않는다`);
  for (const h of r.hits) say(`${h.file}${h.line ? `:${h.line}` : ' [바이너리]'} ${h.rule} — ${RULE_LABEL[h.rule]}`);
  say(summary);
  say(teamLine(r.ctx));
  if (r.hits.length === 0) {
    say('✅ 깨끗');
    return 0;
  }
  say(`🔴 걸림 ${r.hits.length}곳 · 파일 ${new Set(r.hits.map((h) => h.file)).size} (값은 찍지 않는다 — 규칙은 scripts/hygiene-scan.ts 머리)`);
  return 1;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
