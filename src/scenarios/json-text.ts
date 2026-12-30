// JSON the way an agent reads it best: what fits on one line stays on one line, the rest is broken up. A map then stands there row under row, a
// rule is one line, and a document costs about half of what fully spread JSON does — two numbers of a cell take three lines there.
const WIDTH = 120;

export function jsonText(v: unknown, indent = ''): string {
  const flat = JSON.stringify(v) ?? 'null';
  if (typeof v !== 'object' || v === null || indent.length + flat.length <= WIDTH) return flat;
  const deeper = `${indent} `;
  const lines = Array.isArray(v) ? v.map((x) => jsonText(x, deeper)) : Object.entries(v).flatMap(([k, x]) => (x === undefined ? [] : [`${JSON.stringify(k)}:${jsonText(x, deeper)}`]));
  const [open, close] = Array.isArray(v) ? '[]' : '{}';
  return `${open}\n${lines.map((l) => deeper + l).join(',\n')}\n${indent}${close}`;
}
