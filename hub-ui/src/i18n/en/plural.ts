// 영어 복수형 — 1 이면 one · 아니면 many(0 · 2 …). 한국어엔 없는 차이라 영어 사전 함수 안에서만 쓴다.
export const pl = (n: number, one: string, many: string): string => (Number(n) === 1 ? one : many);
