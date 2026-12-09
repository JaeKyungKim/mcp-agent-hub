// 객체 키를 camelCase → snake_case 로(깊이 따라). REST 는 camelCase, MCP 툴 응답은 snake_case 라는 허브의 관례를
// **같은 서비스 결과 하나**에서 두 입구가 각자 만들게 한다(src/machines — 두 입구가 다른 답을 내지 않게).
// 값은 건드리지 않는다(문자열 안의 낱말·배열 순서 그대로).
const snake = (k: string): string => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

export function snakeKeys<T = unknown>(v: unknown): T {
  if (Array.isArray(v)) return v.map((x) => snakeKeys(x)) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[snake(k)] = snakeKeys(x);
    return out as T;
  }
  return v as T;
}
