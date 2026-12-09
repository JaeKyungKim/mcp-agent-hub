// 돌연변이 묶음 읽기 · 바꾸기 — 실행기(scripts/mutate.ts)와 목록 검사(test/mutations-catalog.test.ts)가 같은 함수를 쓴다.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Mutation, MutationBundle, MutationEdit } from './types';

/** 이 폴더에서 묶음이 아닌 파일 */
const NOT_BUNDLES = new Set(['types.ts', 'core.ts']);

export const lf = (s: string): string => s.replace(/\r\n/g, '\n');

/** 원본에서 바꿀 글이 몇 번 나오나 — 글은 겹치지 않게 센다 · 정규식은 맞는 곳 수 */
export function countMatches(src: string, from: string | RegExp): number {
  if (typeof from === 'string') {
    if (from.length === 0) return 0;
    let n = 0;
    for (let i = src.indexOf(from); i >= 0; i = src.indexOf(from, i + from.length)) n++;
    return n;
  }
  const g = new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g');
  return [...src.matchAll(g)].length;
}

/** 한 곳 바꾸기 — 정확히 한 번 맞지 않으면 던진다 · CRLF 파일은 LF 로 맞춰 찾고 CRLF 로 되돌려 쓴다 · to 는 글자 그대로 */
export function applyEdit(original: string, e: MutationEdit): string {
  const crlf = original.includes('\r\n');
  const src = lf(original);
  const n = countMatches(src, e.from);
  if (n !== 1)
    throw new Error(
      `${e.file}: 바꿀 글이 ${n}번 있다(정확히 한 번이어야) — ${String(e.from).slice(0, 80)}`,
    );
  const one =
    typeof e.from === 'string' ? e.from : new RegExp(e.from.source, e.from.flags.replace('g', ''));
  const next = src.replace(one, () => e.to);
  return crlf ? next.replace(/\n/g, '\r\n') : next;
}

/** 돌연변이 하나가 고칠 파일들의 새 내용 — 같은 파일의 여러 곳은 앞 고침 위에 차례로(원본에서 각각 한 번씩이어야 한다) */
export function mutatedFiles(m: Mutation, read: (file: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of m.edits) out.set(e.file, applyEdit(out.get(e.file) ?? read(e.file), e));
  return out;
}

export const testsOf = (b: MutationBundle, m: Mutation): string[] => m.tests ?? b.tests;

/** <root>/test/mutations/<이름>.ts 를 모두 읽는다(이름순) */
export async function loadBundles(root: string): Promise<Map<string, MutationBundle>> {
  const dir = join(root, 'test', 'mutations');
  const out = new Map<string, MutationBundle>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith('.ts') && !NOT_BUNDLES.has(x))
    .sort()) {
    const mod = (await import(pathToFileURL(join(dir, f)).href)) as {
      default?: { default?: MutationBundle } & MutationBundle;
    };
    const b = (mod.default?.default ?? mod.default) as MutationBundle | undefined;
    if (!b || !Array.isArray(b.mutations) || !Array.isArray(b.tests))
      throw new Error(`${f}: 묶음 꼴이 아니다(default export { about, tests, mutations })`);
    out.set(f.replace(/\.ts$/, ''), b);
  }
  return out;
}

/** 묶음의 문제 — 시험 · 파일이 없다 · id 겹침 · 바꿀 글이 정확히 한 번이 아니다(낡은 목록) · 바꿔도 같다 */
export function problemsOf(
  root: string,
  b: MutationBundle,
  read: (file: string) => string,
): string[] {
  const out: string[] = [];
  if (!b.about) out.push('about 이 비었다');
  if (b.tests.length === 0) out.push('tests 가 비었다');
  if (b.mutations.length === 0) out.push('돌연변이가 없다');
  const seen = new Set<string>();
  for (const t of b.tests) if (!existsSync(join(root, t))) out.push(`시험 파일 없음: ${t}`);
  for (const m of b.mutations) {
    if (seen.has(m.id)) out.push(`${m.id}: id 가 겹친다`);
    seen.add(m.id);
    if (m.edits.length === 0) out.push(`${m.id}: edits 가 비었다`);
    for (const t of m.tests ?? [])
      if (!existsSync(join(root, t))) out.push(`${m.id}: 시험 파일 없음 ${t}`);
    for (const e of m.edits) {
      if (!existsSync(join(root, e.file))) {
        out.push(`${m.id}: 파일 없음 ${e.file}`);
        continue;
      }
      if (typeof e.from === 'string' && e.from === e.to) out.push(`${m.id}: 바꿔도 같다`);
    }
    try {
      const files = mutatedFiles(m, read);
      for (const [f, s] of files)
        if (s === read(f)) out.push(`${m.id}: 바꾼 뒤에도 원본과 같다(${f})`);
    } catch (e) {
      out.push(`${m.id}: ${(e as Error).message}`);
    }
  }
  return out;
}
