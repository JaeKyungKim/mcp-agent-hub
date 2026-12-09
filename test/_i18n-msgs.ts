// 서버 글(tr 태그 · src/i18n/index.ts)의 영어 표 규칙 — test/i18n-msgs.test.ts · scripts/i18n-msgs.ts 가 같이 쓴다(다국어 2단계).
//   scan   src 의 tr`…` 마다 키(고정 부분을 {0} {1} … 로 이은 글 — 실행 중 msgKey 와 같은 규칙) · 자리 수 · 자리(파일:줄)
//   rules  키 집합(빠짐 · 남음) · 영역 겹침 · 빈 값 · 자리표(영어에 {0} … {n-1} 이 다 있고 그 밖은 없다 · 함수면 인자 수 n · 대용 인자가 다 실린다) ·
//          한글 0 · NFKC 로 바뀌는 글자 0(… · ① · 전각)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export const SRC = join(__dirname, '..', 'src');
export const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

export interface TrSite {
  key: string;
  /** 자리(값) 수 */
  slots: number;
  /** src 기준 파일:줄 */
  at: string;
}

function srcFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) srcFiles(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** 파일 하나의 tr 자리 — tag 이름이 tr 인 태그 템플릿 */
export function scanText(file: string, text: string): TrSite[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: TrSite[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'tr') {
      const tpl = node.template;
      let key: string;
      let slots = 0;
      if (ts.isNoSubstitutionTemplateLiteral(tpl)) key = tpl.text;
      else {
        key = tpl.head.text;
        tpl.templateSpans.forEach((span, i) => {
          key += `{${i}}${span.literal.text}`;
          slots++;
        });
      }
      out.push({ key, slots, at: `${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}` });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** src 전체의 tr 자리 */
export function scanSrc(dir = SRC): TrSite[] {
  return scanSrcStats(dir).sites;
}

/** src 전체의 tr 자리 + 훑은 파일 수(검증기는 돌았음부터 — 빈손이 초록이 되지 않게) */
export function scanSrcStats(dir = SRC): { sites: TrSite[]; files: number } {
  const sites: TrSite[] = [];
  const files = srcFiles(dir);
  for (const f of files) {
    const rel = relative(join(dir, '..'), f).split('\\').join('/');
    sites.push(...scanText(rel, readFileSync(f, 'utf8')));
  }
  return { sites, files: files.length };
}

export type RuleId = 'missing' | 'extra' | 'dup' | 'empty' | 'slot' | 'arity' | 'arg' | 'throws' | 'hangul' | 'nfkc' | 'keyslot';

export interface MsgFinding {
  rule: RuleId;
  key: string;
  what: string;
}

type Msg = string | ((...a: (string | number)[]) => string);

/** 함수 인자 대용 — 템플릿에선 ⟦i⟧ · 산술 · 비교에선 수 */
const probe = (i: number) => ({ valueOf: () => 7 + i, toString: () => `⟦${i}⟧` }) as unknown as string;
const marks = (s: string) => [...new Set(s.match(/⟦\d+⟧/g) ?? [])].sort();
const slotsIn = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort();

/**
 * 규칙 — sites(src 의 tr 자리) · areas(영어 표 영역 → 표). 지킨 것이면 빈 목록.
 * 같은 키가 여러 자리에 있으면 자리 수가 같아야 한다(키가 같으면 자리 수도 같다 — 다르면 keyslot).
 */
export function checkMsgs(sites: readonly TrSite[], areas: Readonly<Record<string, Readonly<Record<string, Msg>>>>): MsgFinding[] {
  const out: MsgFinding[] = [];
  const add = (rule: RuleId, key: string, what: string) => out.push({ rule, key, what });
  const want = new Map<string, TrSite>();
  for (const s of sites) {
    const prev = want.get(s.key);
    if (prev && prev.slots !== s.slots) add('keyslot', s.key, `${prev.at} ${prev.slots} ≠ ${s.at} ${s.slots}`);
    if (!prev) want.set(s.key, s);
    // 키 안에 자리표 꼴 글({숫자})이 원래 있으면 채울 때 헷갈린다
    const own = slotsIn(s.key).filter((x) => Number(x.slice(1, -1)) >= s.slots);
    if (own.length) add('keyslot', s.key, `원문에 자리표 꼴 ${own.join(' ')} (${s.at})`);
  }
  const have = new Map<string, { area: string; msg: Msg }>();
  for (const [area, table] of Object.entries(areas)) {
    for (const [key, msg] of Object.entries(table)) {
      const prev = have.get(key);
      if (prev) add('dup', key, `영역 ${prev.area} · ${area} 에 둘 다`);
      else have.set(key, { area, msg });
    }
  }
  for (const [key, s] of want) if (!have.has(key)) add('missing', key, `영어 표에 없다 (${s.at})`);
  for (const [key, { area }] of have) if (!want.has(key)) add('extra', key, `src 에 이 원문이 없다(영역 ${area}) — 원문을 고쳤으면 키도`);
  for (const [key, s] of want) {
    const h = have.get(key);
    if (!h) continue;
    const n = s.slots;
    let text: string;
    if (typeof h.msg === 'function') {
      if (h.msg.length !== n) add('arity', key, `인자 ${h.msg.length} ≠ 자리 ${n}`);
      try {
        const r = h.msg(...Array.from({ length: n }, (_, i) => probe(i)));
        if (typeof r !== 'string') {
          add('throws', key, `글이 아닌 값 ${typeof r}`);
          continue;
        }
        text = r;
      } catch (e) {
        add('throws', key, String((e as Error).message));
        continue;
      }
      const want2 = Array.from({ length: n }, (_, i) => `⟦${i}⟧`).sort();
      if (marks(text).join() !== want2.join()) add('arg', key, `대용 ${marks(text).join(' ')} — 자리 ${n}`);
    } else {
      text = h.msg;
      const want2 = Array.from({ length: n }, (_, i) => `{${i}}`).sort();
      if (slotsIn(text).join() !== want2.join()) add('slot', key, `영어 ${slotsIn(text).join(' ')} · 원문 자리 ${n}`);
    }
    if (!text.trim()) add('empty', key, '빈 글');
    const m = HANGUL.exec(text);
    if (m) add('hangul', key, JSON.stringify(text.slice(Math.max(0, m.index - 12), m.index + 12)));
    if (text.normalize('NFKC') !== text) add('nfkc', key, JSON.stringify([...new Set([...text].filter((c) => c.normalize('NFKC') !== c))].join('')));
  }
  return out;
}

/** 모듈 맨 위(함수 · 클래스 몸 밖)에서 부른 tr — 그때 언어로 굳는다(inKo(() => tr`…`) 는 함수 안이라 된다) */
export function topLevelTr(file: string, text: string): number[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node, inFn: boolean) => {
    const fn = inFn || ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node) || ts.isPropertyDeclaration(node);
    if (!fn && ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'tr')
      lines.push(sf.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    ts.forEachChild(node, (c) => visit(c, fn));
  };
  visit(sf, false);
  return lines;
}
