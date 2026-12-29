// 라벨 조각 나누기(순수) — 렌더러는 Label.tsx · 왜 두 가지만 읽나는 그 파일 머리
export type LabelPart =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; parts: ({ kind: 'text'; text: string } | { kind: 'code'; text: string })[] };

const CODE_SPAN = /`([^`\n]+)`/g;

/** Code this short — a commit, a number, a flag — stays on one line even in a narrow column (`data-short` in briefCss.ts); a path may break */
export const isShortCode = (code: unknown): boolean => typeof code === 'string' && code.length <= 16;

/** 라벨 글을 조각으로 — 백틱 짝(안은 글자 그대로)을 먼저 찾고, 그 밖의 ** 를 앞에서부터 둘씩 짝짓는다. */
export function labelParts(s: string): LabelPart[] {
  const codes: { start: number; end: number; text: string }[] = [];
  for (const m of s.matchAll(CODE_SPAN)) codes.push({ start: m.index, end: m.index + m[0].length, text: m[1] });

  // 코드 밖의 ** 자리
  const marks: number[] = [];
  let c = 0;
  for (let i = 0; i < s.length - 1; i++) {
    while (c < codes.length && codes[c].end <= i) c++;
    if (c < codes.length && codes[c].start <= i) {
      i = codes[c].end - 1;
      continue;
    }
    if (s[i] === '*' && s[i + 1] === '*') {
      marks.push(i);
      i++;
    }
  }
  // 둘씩 짝 — 안이 비었거나 공백으로 시작 · 끝나면 굵게가 아니다(그 짝은 글자 그대로)
  const bolds: { open: number; close: number }[] = [];
  for (let k = 0; k + 1 < marks.length; k += 2) {
    const inner = s.slice(marks[k] + 2, marks[k + 1]);
    if (inner && !/^\s|\s$/.test(inner)) bolds.push({ open: marks[k], close: marks[k + 1] });
  }

  // from..to 를 글 · 코드 조각으로(코드는 이 구간 안에 통째로 든 것만)
  const flat = (from: number, to: number) => {
    const out: ({ kind: 'text'; text: string } | { kind: 'code'; text: string })[] = [];
    let at = from;
    for (const cs of codes) {
      if (cs.start < from || cs.end > to) continue;
      if (cs.start > at) out.push({ kind: 'text', text: s.slice(at, cs.start) });
      out.push({ kind: 'code', text: cs.text });
      at = cs.end;
    }
    if (at < to) out.push({ kind: 'text', text: s.slice(at, to) });
    return out;
  };

  const parts: LabelPart[] = [];
  let at = 0;
  for (const b of bolds) {
    parts.push(...flat(at, b.open));
    parts.push({ kind: 'strong', parts: flat(b.open + 2, b.close) });
    at = b.close + 2;
  }
  parts.push(...flat(at, s.length));
  return parts;
}

/** 표시자를 뺀 글 — SVG <text> · 내려받은 파일의 <title> 처럼 요소를 못 담는 자리 */
export function labelText(s: string): string {
  return labelParts(s)
    .map((p) => (p.kind === 'strong' ? p.parts.map((q) => q.text).join('') : p.text))
    .join('');
}
