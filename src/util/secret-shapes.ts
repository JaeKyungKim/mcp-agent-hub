// 쓰기 때 비밀값 경고(순수) — 에이전트가 API 키 · 토큰 · 개인 키를 본문에 그대로 붙여 넣으면 허브 DB(평문)와
// 대시보드에 남는다. **막지 않고 알린다**(2026-10-23 · 백로그 #1435 §05 ⑦) — 쓰기는 그대로 일어나고 응답 `warnings` 에 한 줄.
//   · 오탐이 적은 모양만: 접두어가 정해진 것 + 무작위처럼 보이는지(자리표 `ghp_xxxx…` · `sk-ant-your-key-here` 를 거른다) ·
//     개인 키는 머리 뒤에 실제 본문(base64 40자)이 와야 · JWT 는 머리 토막을 풀어 JSON 의 alg 를 본다
//   · ⛔ 찾은 값은 어디에도 싣지 않는다 — 종류 · 칸 · 글자 위치만(경고 · 로그 모두) · 칸 경로의 객체 키도 비밀 모양이면 가린다
//   · ⛔ **글 길이에 선형**이어야 한다 — 검사는 쓰기가 커밋된 뒤 허브 이벤트 루프에서 돈다. 정규식이 되풀이 안의 되풀이로
//     되돌아가면(첫 판의 개인 키 머리 줄 그룹: 250자 남짓에 수십 분) 허브 전체가 멈춘다(L6 검토 10-23). 그래서
//       ① 정규식 모양은 중첩 되풀이가 없고 시작점이 \b + 고정 글자라 한 토막 안에 시작점이 하나뿐인 것만 둔다
//       ② 개인 키 · JWT · OpenAI 는 코드로 본다 — 시작점에서 토막 끝을 한 번 재고, 안 되면 **그 토막 끝으로 건너뛴다**
//          (같은 토막 안의 뒤 시작점은 같은 끝에서 같은 까닭으로 실패한다) · 개인 키 본문은 머리 뒤 고정 창 안에서 줄 단위로
//     병적 입력 시간 시험 = test/secret-shapes.test.ts ⑥(모양마다 · 크기를 단계로 키우며 잰다)
import { log } from './log';
import { EV } from './log-events';
import { inKo, tr } from '../i18n';

/** 여섯 쓰기 툴 설명 끝에 붙는 한 문장(같은 글 · NFKC 로 바뀌는 글자 없음) */
export const SECRET_DESCRIPTION_NOTE =
  '⛔ API 키 · 토큰 · 개인 키를 넣지 마세요 — 허브 DB 에 평문으로 남습니다(그런 모양이 있으면 쓰기는 하고 응답 warnings 로 알립니다).';

export type SecretKind =
  | 'private_key'
  | 'aws_access_key'
  | 'github_token'
  | 'github_pat'
  | 'anthropic_key'
  | 'openai_key'
  | 'slack_token'
  | 'jwt'
  | 'hub_token';

export const SECRET_LABELS: Record<SecretKind, string> = {
  get private_key() {
    return tr`개인 키(PEM)`;
  },
  get aws_access_key() {
    return tr`AWS 액세스 키`;
  },
  get github_token() {
    return tr`GitHub 토큰`;
  },
  get github_pat() {
    return tr`GitHub 토큰(fine-grained)`;
  },
  get anthropic_key() {
    return tr`Anthropic API 키`;
  },
  get openai_key() {
    return tr`OpenAI API 키`;
  },
  get slack_token() {
    return tr`Slack 토큰`;
  },
  jwt: 'JWT',
  get hub_token() {
    return tr`허브 토큰(MCP 로그인 · 기기 · 스크립트)`;
  },
};

const CLASSES = [/[A-Z]/, /[a-z]/, /[0-9]/];

/** 무작위처럼 보이나 — 서로 다른 글자 수(자리표의 같은 글자 되풀이를 거른다) · 글자 갈래(대문자 · 소문자 · 숫자) 수 */
function looksRandom(body: string, minClasses: number): boolean {
  if (new Set(body).size < Math.min(10, Math.ceil(body.length / 3))) return false;
  return CLASSES.filter((re) => re.test(body)).length >= minClasses;
}

// ─── 토막 끝 재기 — base64url 글자 [A-Za-z0-9_-] 가 이어지는 끝(sticky · 한 번에 선형) ───
const B64URL_RUN = /[A-Za-z0-9_-]*/y;
function runEnd(text: string, from: number): number {
  B64URL_RUN.lastIndex = from;
  B64URL_RUN.exec(text);
  return B64URL_RUN.lastIndex;
}

type Scan = (text: string, push: (at: number) => void) => void;

/** 정규식 모양 — 모듈 수준 정규식 하나를 lastIndex 만 되돌려 쓴다(글마다 new RegExp 하지 않는다 · 동기 실행이라 겹쳐 쓰지 않는다) */
function byRegex(re: RegExp, ok?: (m: RegExpExecArray) => boolean): Scan {
  return (text, push) => {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) if (!ok || ok(m)) push(m.index);
  };
}

// ─── 개인 키: 머리는 단순 정규식(되풀이 하나 · 칸마다 끝이 공백이라 나누는 길이 하나) · 본문은 코드로 ───
const PEM_HEAD = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g;
/** 머리 뒤 이만큼만 본다(머리 줄 · 빈 줄을 지나 본문까지 — 실제 키는 수백 자 안) */
const PEM_WINDOW = 2048;
const PEM_MAX_LINES = 16;
/** 줄 나눔 — 진짜 줄바꿈 또는 JSON 안의 `\n` · `\r` 글자 */
const LINE_BREAK = /\r\n|\n|\r|\\r\\n|\\n|\\r/g;
const PEM_HEADER_LINE = /^[A-Za-z][A-Za-z0-9-]*:/;
const B64_HEAD = /^[A-Za-z0-9+/]{40}/;

/** 머리 바로 뒤(같은 줄 나머지 · 머리 줄 · 빈 줄을 지나) 처음 나온 줄이 base64 40자로 시작하나 */
function pemBodyFollows(text: string, from: number): boolean {
  const win = text.slice(from, from + PEM_WINDOW);
  LINE_BREAK.lastIndex = 0;
  let start = 0;
  for (let n = 0; n < PEM_MAX_LINES; n++) {
    const m = LINE_BREAK.exec(win);
    const line = win.slice(start, m ? m.index : win.length).trim();
    if (line && !PEM_HEADER_LINE.test(line)) return B64_HEAD.test(line);
    if (!m) return false;
    start = LINE_BREAK.lastIndex;
  }
  return false;
}

const scanPrivateKey: Scan = (text, push) => {
  PEM_HEAD.lastIndex = 0;
  for (let m = PEM_HEAD.exec(text); m; m = PEM_HEAD.exec(text)) if (pemBodyFollows(text, PEM_HEAD.lastIndex)) push(m.index);
};

// ─── JWT: 세 토막 base64url · 첫 토막이 eyJ(= `{"` 를 base64 로) · 그 토막이 alg 가 있는 JSON 객체여야 ───
const JWT_START = /\beyJ/g;
/** 머리 토막이 이보다 길면 풀어 보지 않는다(실제 머리는 짧다 — x5c 인증서 사슬을 실어도 수 KB) */
const JWT_HEAD_MAX = 8192;

/** 글 하나에서 JSON 이 깨진 머리를 이만큼 풀어 보면 JWT 는 그만 본다 — 던지는 JSON.parse 는 하나에 수십 µs 라 꾸민 글이면 쌓인다 */
const JWT_MAX_BROKEN = 64;

/** 머리 토막이 alg 가 있는 JSON 객체인가 · null = JSON 처럼 보였는데 깨졌다(JSON.parse 가 던졌다) */
function jwtHeader(head: string): boolean | null {
  const s = Buffer.from(head, 'base64url').toString('utf8');
  if (!s.endsWith('}') || !s.includes('"alg"')) return false; // 대부분의 비슷한 글은 여기서 — 던지는 길까지 안 간다
  try {
    const h = JSON.parse(s);
    return !!h && typeof h === 'object' && !Array.isArray(h) && typeof h.alg === 'string';
  } catch {
    return null;
  }
}

const scanJwt: Scan = (text, push) => {
  JWT_START.lastIndex = 0;
  let broken = 0;
  for (let m = JWT_START.exec(text); m; m = JWT_START.exec(text)) {
    const s = m.index;
    const e1 = runEnd(text, s + 3);
    // 어디서 안 되든 다음 시작점은 이 토막 끝부터(같은 토막 안의 뒤 시작점도 같은 '.' · 같은 뒤 토막에서 실패한다).
    // ⚠️ 그래서 "eyJ…-eyJ<진짜 머리>" 처럼 '-' 로 붙은 앞 토막 뒤의 JWT 는 놓친다(첫 판의 정규식도 같았다).
    JWT_START.lastIndex = e1;
    if (e1 - s < 11 || e1 - s > JWT_HEAD_MAX || text[e1] !== '.') continue;
    const e2 = runEnd(text, e1 + 1);
    if (e2 - e1 - 1 < 8 || text[e2] !== '.') continue;
    const e3 = runEnd(text, e2 + 1);
    if (e3 - e2 - 1 < 16) continue;
    const head = jwtHeader(text.slice(s, e1));
    if (head) {
      push(s);
      JWT_START.lastIndex = e3;
    } else if (head === null && ++broken >= JWT_MAX_BROKEN) {
      return;
    }
  }
};

// ─── OpenAI: `sk-` 토막 안에 "T3BlbkFJ"(base64 "OpenAI") — 앞 16자 이상 · 뒤 16자 이상(gitleaks 와 같은 기준) ───
// `sk-` + 긴 영숫자 일반 꼴은 kebab 이름(sk-로 시작하는 브랜치 등)을 잡아 넣지 않았다.
const SK_START = /\bsk-/g;
const OAI_MARK = 'T3BlbkFJ';
const scanOpenAi: Scan = (text, push) => {
  SK_START.lastIndex = 0;
  for (let m = SK_START.exec(text); m; m = SK_START.exec(text)) {
    const b = m.index + 3;
    const e = runEnd(text, b);
    SK_START.lastIndex = e; // 뒤 시작점은 표식 앞 글자가 더 적다 — 여기서 안 되면 거기서도 안 된다
    const k = text.slice(b + 16, e).indexOf(OAI_MARK); // 토막 안에서만 찾는다(글 끝까지 훑지 않게)
    if (k !== -1 && b + 16 + k + OAI_MARK.length + 16 <= e) push(m.index);
  }
};

interface Shape {
  kind: SecretKind;
  /** 이 글자 중 하나도 없는 글은 건너뛴다(짧은 칸 수십만 개짜리 표에서 정규식을 안 돌린다) */
  anchors: readonly string[];
  scan: Scan;
}

// 정규식 모양이 선형인 까닭: 되풀이가 하나씩이고 · 시작점이 \b + 고정 글자라 이어진 글자 토막 안에서는 다시 시작하지 않는다
// ('-' 는 \b 를 만들지만 그 뒤 되풀이가 성공하면 토막 끝까지 먹고 지나간다 · 실패는 고정 길이 안에서 난다).
const SHAPES: Shape[] = [
  { kind: 'private_key', anchors: ['PRIVATE KEY'], scan: scanPrivateKey },
  // AKIA(장기) · ASIA(임시) + 16자 — 문서 예시(…EXAMPLE)는 뺀다. 본문이 [A-Z2-7] 라 숫자가 없을 수 있어 갈래는 안 본다
  {
    kind: 'aws_access_key',
    anchors: ['AKIA', 'ASIA'],
    scan: byRegex(/\b(?:AKIA|ASIA)([0-9A-Z]{16})\b/g, (m) => !m[1].endsWith('EXAMPLE') && looksRandom(m[1], 1)),
  },
  // 바로 뒤가 `_` 면(…36자_old 같은 식별자) 끝 \b 가 없어 안 잡는다 — 의도(시험 ② 에 둔다)
  { kind: 'github_token', anchors: ['gh'], scan: byRegex(/\b(?:ghp|gho|ghu|ghs|ghr)_([A-Za-z0-9]{36,})\b/g, (m) => looksRandom(m[1], 2)) },
  { kind: 'github_pat', anchors: ['github_pat_'], scan: byRegex(/\bgithub_pat_([A-Za-z0-9_]{40,})/g, (m) => looksRandom(m[1], 2)) },
  // sk-ant-api03- · sk-ant-admin01- · sk-ant-oat01- … — 갈래는 앞의 api03 같은 이름표를 빼고 본다
  { kind: 'anthropic_key', anchors: ['sk-ant-'], scan: byRegex(/\bsk-ant-(?:[a-z]+\d{2}-)?([A-Za-z0-9_-]{32,})/g, (m) => looksRandom(m[1], 2)) },
  { kind: 'openai_key', anchors: [OAI_MARK], scan: scanOpenAi },
  // xoxb-<숫자>-<숫자>-<무작위> 꼴 — 첫 토막이 숫자여야(xoxb-your-token 같은 자리표는 안 잡는다)
  { kind: 'slack_token', anchors: ['xox'], scan: byRegex(/\bxox[abprs]-[0-9]+-([A-Za-z0-9-]{20,})/g, (m) => looksRandom(m[1], 2)) },
  { kind: 'jwt', anchors: ['eyJ'], scan: scanJwt },
  // 허브가 낸 토큰(2a-1 · 2a-2 — src/auth/oauth/secret.ts 의 접두사: access hubat_ · refresh hubrt_ · 기기 hubdev_ · 스크립트 hubst_ · 받는 표 hubsp_)
  // = 접두사 + 정확히 43자 base64url(32바이트) — 그 꼴은 secret.ts 의 hasShape 와 같다 · 뒤에 글자가 더 붙으면(더 긴 식별자) 안 잡는다
  {
    kind: 'hub_token',
    anchors: ['hubat_', 'hubrt_', 'hubdev_', 'hubst_', 'hubsp_'],
    scan: byRegex(/\bhub(?:at|rt|dev|st|sp)_([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/g, (m) => looksRandom(m[1], 2)),
  },
];

export interface SecretHit {
  kind: SecretKind;
  /** 글 안의 시작 위치(JS 글자 위치 = UTF-16 — get_context · get_report 창의 offset · edit_text 의 offset 과 같은 단위) */
  at: number;
}

/** 글 하나에서 비밀 모양을 찾는다 — 종류 · 위치만(값은 돌려주지 않는다) · 위치 순 */
/** 모든 모양의 앞 글자 하나로 — 대부분의 칸(짧은 표 칸 · 평범한 글)은 이 한 번으로 끝난다 */
const ANY_ANCHOR = new RegExp(SHAPES.flatMap((s) => s.anchors).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));

export function findSecretShapes(text: string): SecretHit[] {
  if (!ANY_ANCHOR.test(text)) return [];
  const out: SecretHit[] = [];
  for (const s of SHAPES) {
    if (!s.anchors.some((a) => text.includes(a))) continue;
    s.scan(text, (at) => out.push({ kind: s.kind, at }));
  }
  return out.length > 1 ? out.sort((a, b) => a.at - b.at) : out;
}

export interface SecretSpot {
  kind: SecretKind;
  /** 맨 위 블록 번호(리포트만 — update_report_blocks 의 i · lint 경고와 같은 뜻) */
  i?: number;
  /** 어느 칸 — content · value · summary · title · blocks[3].items[0].text · meta.footer (키는 가릴 수 있다 · 길면 줄인다) */
  path: string;
  /** 그 칸에서 이 종류가 처음 나온 위치 */
  at: number;
  /** 그 칸에 이 종류가 몇 곳 */
  count: number;
}

export interface ScanField {
  path: string;
  i?: number;
  /** 글이면 그대로 · 객체 · 배열이면 안의 글과 객체 키를 모두 */
  value: unknown;
}

/** 경로에 그대로 싣는 키 — 짧은 이름이고 비밀 모양이 아닐 때만(아니면 가린다 — 키도 사용자가 쓴 글이다) */
const PLAIN_KEY = /^[\p{L}_][\p{L}\p{N}_-]{0,63}$/u;
const maskedKey = (): string => tr`(가린 키)`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용) — 경로에 실을 때는 maskedKey()(글의 언어 = tr) */
export const MASKED_KEY = inKo(maskedKey);
const keySeg = (k: string, hits: readonly SecretHit[]) => (PLAIN_KEY.test(k) && !hits.length ? `.${k}` : `.${maskedKey()}`);
/** 경로가 이보다 길면 앞 · 뒤만(아주 깊은 meta 같은 것 — 경고 · 로그가 경로로 불지 않게) */
export const MAX_PATH_CHARS = 200;
const capPath = (p: string) => (p.length <= MAX_PATH_CHARS ? p : `${p.slice(0, 120)}…${p.slice(-60)}`);

/** 글 하나를 경로에 실어도 되나 — 비밀 모양이면 가린 이름(로그의 ref · 컨텍스트 키처럼 사용자가 정한 이름에 쓴다) */
export function safeName(s: string): string {
  return findSecretShapes(s).length ? maskedKey() : s;
}

/** 훑는 자리 하나 — 스택의 항목이 곧 경로의 마디다(seg = 맨 위 칸 이름 · '.키' · 배열 번호) */
interface Node {
  parent: Node | null;
  seg: string | number;
  v: unknown;
  /** 있으면 이 항목은 "키에서 찾은 것" — 경로는 parent(그 키의 마디) */
  keyHits?: SecretHit[];
}
const pathOf = (n: Node): string => {
  const segs: (string | number)[] = [];
  for (let c: Node | null = n; c; c = c.parent) segs.push(c.seg);
  return capPath(segs.reverse().map((x) => (typeof x === 'number' ? `[${x}]` : x)).join(''));
};

/**
 * 칸들을 훑어 (칸, 종류)마다 한 줄 — 칸 순 · 칸 안에서는 처음 나온 위치 순(깊이 우선 · 배열은 번호 순 · 객체는 키 순).
 * ⚠️ 되부름 없이 스택으로 돈다 — meta 는 깊이 제한이 없어(passthrough) 수천 겹이면 되부름이 스택을 넘겼다(L6 검토 10-23 ②).
 *    경로는 찾았을 때만 부모를 따라 만든다(깊은 값마다 긴 경로 글을 만들지 않게).
 */
export function scanSecretFields(fields: readonly ScanField[]): SecretSpot[] {
  const out: SecretSpot[] = [];
  const addHits = (hits: readonly SecretHit[], node: Node, i: number | undefined) => {
    const byKind = new Map<SecretKind, SecretSpot>();
    for (const h of hits) {
      const spot = byKind.get(h.kind);
      if (spot) spot.count++;
      else byKind.set(h.kind, { kind: h.kind, ...(i === undefined ? {} : { i }), path: pathOf(node), at: h.at, count: 1 });
    }
    out.push(...byKind.values());
  };
  for (const f of fields) {
    const stack: Node[] = [{ parent: null, seg: f.path, v: f.value }];
    while (stack.length) {
      const n = stack.pop()!;
      if (n.keyHits) {
        addHits(n.keyHits, n.parent!, f.i);
        continue;
      }
      const v = n.v;
      if (typeof v === 'string') {
        const hits = findSecretShapes(v);
        if (hits.length) addHits(hits, n, f.i);
      } else if (Array.isArray(v)) {
        for (let k = v.length - 1; k >= 0; k--) stack.push({ parent: n, seg: k, v: v[k] });
      } else if (v && typeof v === 'object') {
        const entries = Object.entries(v);
        for (let k = entries.length - 1; k >= 0; k--) {
          const [key, x] = entries[k];
          const keyHits = findSecretShapes(key);
          const child: Node = { parent: n, seg: keySeg(key, keyHits), v: x };
          stack.push(child);
          if (keyHits.length) stack.push({ parent: child, seg: '', v: undefined, keyHits }); // 키를 값보다 먼저 본다(pop 순서)
        }
      }
    }
  }
  return out;
}

/** 그 자료 종류에서 실제로 할 수 있는 것만 — 지울 수 없는 것은 그렇게 적는다 */
export const SECRET_REMEDY = {
  get message() {
    return tr`메시지는 고치거나 지울 길이 없습니다(툴 · 대시보드 모두)`;
  },
  get report() {
    return tr`리포트 판은 지울 수 없습니다(append-only) — 새 판에서 빼도 이 판에는 남습니다`;
  },
  get scenario() {
    return tr`시나리오의 판과 오브젝트는 지울 수 없습니다(append-only) — 새 판에서 빼도 이 판에는 남습니다`;
  },
  context: (keep: number) =>
    tr`set_context 로 덮어쓰거나 delete_context 로 지워도 직전 값이 스냅샷(키당 최근 ${keep}개)에 남습니다`,
};

export interface SecretWarning {
  code: 'secret_shape';
  kind: SecretKind;
  i?: number;
  path: string;
  at: number;
  count?: number;
  message: string;
}

export const MAX_SECRET_WARNINGS = 20;

export function secretWarnings(spots: readonly SecretSpot[], remedy: string): SecretWarning[] {
  return spots.map((s) => ({
    code: 'secret_shape' as const,
    kind: s.kind,
    ...(s.i === undefined ? {} : { i: s.i }),
    path: s.path,
    at: s.at,
    ...(s.count > 1 ? { count: s.count } : {}),
    message:
      tr`키처럼 보이는 글(${SECRET_LABELS[s.kind]})이 ${s.path} 의 ${s.at}번째 글자${s.count > 1 ? tr` 등 ${s.count}곳` : ''}에 있습니다 — ` +
      tr`쓰기는 막지 않았고 이미 저장됐습니다(허브 DB 에 평문 · 대시보드에 보임). ${remedy}. ` +
      tr`진짜 키라면 발급한 곳에서 폐기 · 재발급하세요(키가 아니면 무시해도 됩니다).`,
  }));
}

/**
 * 응답에 싣는 칸 — 없으면 **빈 객체**(칸 자체가 없다 · 예전 응답과 바이트까지 같게) · 상한을 넘었으면 warnings_total.
 * 리포트 두 툴은 lint 경고와 한 칸으로 싣는다(src/reports/lint.ts warningsField 의 lead — 비밀 경고가 앞).
 */
export function secretWarningsField(ws: readonly SecretWarning[]): { warnings?: SecretWarning[]; warnings_total?: number } {
  if (!ws.length) return {};
  const list = ws.slice(0, MAX_SECRET_WARNINGS);
  return { warnings: list, ...(ws.length > list.length ? { warnings_total: ws.length } : {}) };
}

/**
 * 쓰기 툴이 부르는 한 자리 — 칸을 훑고 · 찾았으면 로그 한 줄 · 경고 목록(없으면 빈 배열). **쓰기가 끝난 뒤에** 부른다
 * (경고는 "이미 저장됐다"를 말한다 · 거절한 호출에는 싣지 않는다). `ref` = 그 기록(msg#12 · report#34 · ws/key).
 * ⛔ 던지지 않는다 — 쓰기는 이미 커밋됐다. 검사가 실패하면 error 로그 한 줄(오류 이름만 · 값 없음) + 경고 없음
 *    (던지면 "저장은 됐는데 오류"가 되고 에이전트가 다시 쓴다 — src/tools/CLAUDE.md 응답 예산 ③ 과 같은 병).
 */
export function checkSecrets(tool: string, fields: readonly ScanField[], remedy: string, ref: string, agent: string | null | undefined): SecretWarning[] {
  try {
    const spots = scanSecretFields(fields);
    logSecretShapes(tool, spots, ref, agent);
    return secretWarnings(spots, remedy);
  } catch (e) {
    log(EV.secrets.scanFailed, { tool, ref, error: e instanceof Error ? e.name : typeof e });
    return [];
  }
}

/** 로그 한 줄 — 종류 · 칸 · 어느 기록(값 없음). 찾은 것이 없으면 아무것도 안 찍는다 */
export function logSecretShapes(tool: string, spots: readonly SecretSpot[], ref: string, agent: string | null | undefined): void {
  if (!spots.length) return;
  const kinds = [...new Set(spots.map((s) => s.kind))].join(',');
  const paths = [...new Set(spots.map((s) => s.path))];
  const fields = paths.slice(0, 10).join(',') + (paths.length > 10 ? `,+${paths.length - 10}` : '');
  log(EV.secrets.found, { tool, kinds, fields, ref, agent: agent ?? '-' });
}
