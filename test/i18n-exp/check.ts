// 영어 초안 검사 — tools.en.json(또는 --part 조각)이 tools.ko.json(원문 스냅샷)과 키 집합이 같은지 · 지킬 것을 지켰는지.
//   npx tsx test/i18n-exp/check.ts                 # 전체(tools.en.json) — 오류가 있으면 종료 1
//   npx tsx test/i18n-exp/check.ts --part <file>   # 조각(그 안의 툴만 · 번역 중 자기 검사)
//   npx tsx test/i18n-exp/check.ts --sizes         # 글자 수 · UTF-8 바이트(한국어 · 영어)
// 오류 = 키(툴 · title 유무 · 인자 경로) 다름 · 빈 값 · 한글 · NFKC 로 바뀌는 글자 · 원문의 코드 이름이 빠짐 · 안내문 자리표({rest} · {cacert}) 수 다름.
// 경고 = 줄 수 다름 · 원문의 숫자가 안 보임(단위를 바꿔 쓴 경우가 있다 — 사람이 본다).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EN_JSON, KO_JSON, type Strings, type ToolText } from './common';

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

/** 원문에서 코드 이름으로 보이는 것 — 영어 글에 그대로 있어야 한다 */
export function codeTokens(s: string): string[] {
  const out = new Set<string>();
  const add = (re: RegExp) => {
    for (const m of s.matchAll(re)) out.add(m[0]);
  };
  add(/[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*[A-Za-z0-9]/g); // snake_case · ALL_CAPS(툴 · 인자 · 오류 code · env)
  add(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g); // camelCase 칸 이름
  add(/(?<![\w.])\/[A-Za-z][\w\-/:.{}]*/g); // REST 경로(/reports/:id)
  add(/#\d+/g); // 리포트 · 엔트리 번호
  add(/\{[a-z]+\}/g); // 안내문 자리표
  return [...out].sort();
}

function numbers(s: string): string[] {
  return [...new Set([...s.matchAll(/\d[\d,.]*/g)].map((m) => m[0].replace(/[.,]$/, '')))];
}

interface Finding {
  level: 'error' | 'warn';
  where: string;
  what: string;
}

export function checkTool(name: string, ko: ToolText, en: ToolText | undefined): Finding[] {
  const f: Finding[] = [];
  const err = (where: string, what: string) =>
    f.push({ level: 'error', where: `${name}${where}`, what });
  const warn = (where: string, what: string) =>
    f.push({ level: 'warn', where: `${name}${where}`, what });
  if (!en) {
    err('', '영어 초안에 없다');
    return f;
  }
  const pairs: [string, string | null, string | null][] = [
    ['.title', ko.title, en.title],
    ['.description', ko.description, en.description],
  ];
  const koArgs = Object.keys(ko.args).sort();
  const enArgs = Object.keys(en.args ?? {}).sort();
  for (const k of koArgs) if (!(k in (en.args ?? {}))) err(`.args[${k}]`, '인자 경로가 빠졌다');
  for (const k of enArgs) if (!(k in ko.args)) err(`.args[${k}]`, '원문에 없는 인자 경로');
  for (const k of koArgs)
    if (k in (en.args ?? {})) pairs.push([`.args[${k}]`, ko.args[k], en.args[k]]);
  for (const [where, k, e] of pairs) {
    if (k === null || k === undefined) {
      if (e !== null && e !== undefined) err(where, '원문은 비었는데 값이 있다');
      continue;
    }
    if (typeof e !== 'string' || e.trim() === '') {
      err(where, '빈 값');
      continue;
    }
    if (HANGUL.test(e))
      err(where, `한글: ${JSON.stringify(e.match(/.{0,12}[㄰-㆏가-힯]+.{0,12}/)?.[0])}`);
    if (e.normalize('NFKC') !== e) {
      const bad = [...e].filter((c) => c.normalize('NFKC') !== c);
      err(where, `NFKC 로 바뀌는 글자: ${JSON.stringify([...new Set(bad)].join(''))}`);
    }
    const missing = codeTokens(k).filter((t) => !e.includes(t));
    if (missing.length) err(where, `코드 이름 빠짐: ${missing.join(' ')}`);
    const nk = k.split('\n').length;
    const ne = e.split('\n').length;
    if (nk !== ne) warn(where, `줄 수 ${nk} → ${ne}`);
    const missNum = numbers(k).filter((n) => !e.includes(n));
    if (missNum.length) warn(where, `원문 숫자가 안 보임: ${missNum.join(' ')}`);
  }
  return f;
}

export function checkInstructions(ko: string, en: string | undefined): Finding[] {
  const f: Finding[] = [];
  if (typeof en !== 'string' || !en.trim())
    return [{ level: 'error', where: 'instructions', what: '빈 값' }];
  for (const slot of ['{rest}', '{cacert}']) {
    const a = ko.split(slot).length;
    const b = en.split(slot).length;
    if (a !== b)
      f.push({ level: 'error', where: 'instructions', what: `${slot} 수 ${a - 1} → ${b - 1}` });
  }
  if (HANGUL.test(en)) f.push({ level: 'error', where: 'instructions', what: '한글' });
  if (en.normalize('NFKC') !== en)
    f.push({ level: 'error', where: 'instructions', what: 'NFKC 로 바뀌는 글자' });
  const missing = codeTokens(ko).filter((t) => !en.includes(t));
  if (missing.length)
    f.push({ level: 'error', where: 'instructions', what: `코드 이름 빠짐: ${missing.join(' ')}` });
  const nk = ko.split('\n').length;
  const ne = en.split('\n').length;
  if (nk !== ne) f.push({ level: 'warn', where: 'instructions', what: `줄 수 ${nk} → ${ne}` });
  return f;
}

/** 글자 수(코드포인트) · UTF-8 바이트 — 툴 설명 · 인자 설명 · 안내문 */
export function sizes(s: Strings): Record<string, { chars: number; bytes: number }> {
  const acc = { title: [0, 0], description: [0, 0], args: [0, 0], instructions: [0, 0] };
  const add = (k: keyof typeof acc, v: string | null) => {
    if (!v) return;
    acc[k][0] += [...v].length;
    acc[k][1] += Buffer.byteLength(v, 'utf8');
  };
  for (const t of Object.values(s.tools)) {
    add('title', t.title);
    add('description', t.description);
    for (const v of Object.values(t.args ?? {})) add('args', v);
  }
  add('instructions', s.instructions);
  const out: Record<string, { chars: number; bytes: number }> = {};
  let c = 0;
  let b = 0;
  for (const [k, [ch, by]] of Object.entries(acc)) {
    out[k] = { chars: ch, bytes: by };
    c += ch;
    b += by;
  }
  out.total = { chars: c, bytes: b };
  return out;
}

function main(): void {
  const argv = process.argv.slice(2);
  const ko = JSON.parse(readFileSync(KO_JSON, 'utf8')) as Strings;
  if (argv.includes('--sizes')) {
    const en = JSON.parse(readFileSync(EN_JSON, 'utf8')) as Strings;
    const a = sizes(ko);
    const b = sizes(en);
    console.log('칸\t한국어 글자\t영어 글자\t비\t한국어 바이트\t영어 바이트');
    for (const k of Object.keys(a))
      console.log(
        `${k}\t${a[k].chars}\t${b[k].chars}\t${(b[k].chars / Math.max(1, a[k].chars)).toFixed(2)}\t${a[k].bytes}\t${b[k].bytes}`,
      );
    return;
  }
  const partIdx = argv.indexOf('--part');
  const part = partIdx >= 0;
  const file = part ? resolve(argv[partIdx + 1]) : EN_JSON;
  const en = JSON.parse(readFileSync(file, 'utf8')) as Partial<Strings>;
  const names = part ? Object.keys(en.tools ?? {}) : Object.keys(ko.tools);
  const findings: Finding[] = [];
  if (part) {
    for (const n of names)
      if (!(n in ko.tools)) findings.push({ level: 'error', where: n, what: '원문에 없는 툴' });
  } else {
    for (const n of Object.keys(en.tools ?? {}))
      if (!(n in ko.tools)) findings.push({ level: 'error', where: n, what: '원문에 없는 툴' });
    findings.push(...checkInstructions(ko.instructions, en.instructions));
  }
  for (const n of names)
    if (n in ko.tools) findings.push(...checkTool(n, ko.tools[n], en.tools?.[n]));
  const errors = findings.filter((x) => x.level === 'error');
  const warns = findings.filter((x) => x.level === 'warn');
  for (const x of [...errors, ...warns])
    console.log(`${x.level === 'error' ? 'ERROR' : 'warn '} ${x.where}: ${x.what}`);
  console.log(`툴 ${names.length} · 오류 ${errors.length} · 경고 ${warns.length} (${file})`);
  if (errors.length) process.exit(1);
}

if (require.main === module) main();
