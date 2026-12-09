// 키별 시간 창 세기(2a-2 · docs/DESIGN-auth-2a-2.md 5-2 · 9 절) — "이 키가 지난 창 안에 몇 번"을 메모리로만 센다.
// 쓰는 곳: 스크립트 토큰 받는 표 상한(한 주소 1시간) · register_agent 속도 제한(④). 재기동이면 0(늦춤 · 짝짓기 상한과 같은 결).
// 왜 따로: src/auth/slowdown.ts 는 **실패 뒤** 늦춤이고 짝짓기 상한은 createPairing 안에 박혀 있다 — 성공한 부름도 세는 공용 창이 없었다.
// 키 상한을 넘으면 가장 먼저 든 키부터 잊는다(메모리가 자라지 않게 · 잊은 키는 0 부터 — 넘치는 쪽은 막는 게 아니라 잊는 쪽).
// 키 하나에 쥐는 시각은 상한 수까지뿐이다(넘으면 세지 않는다) — 그래서 메모리 = 키 수 × 상한.

export type Take = { ok: true } | { ok: false; retryAfterMs: number };

export class RateWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  /** 창 안에 남은 시각들(지난 것은 버린다 · 시계가 되돌아간 시각도 창 안으로 본다) */
  private live(key: string, now: number): number[] {
    const arr = this.hits.get(key);
    if (!arr) return [];
    const kept = arr.filter((t) => now - t < this.windowMs);
    if (kept.length === 0) this.hits.delete(key);
    else if (kept.length !== arr.length) this.hits.set(key, kept);
    return kept;
  }

  /** 창 안의 수 */
  count(key: string, now: number): number {
    return this.live(key, now).length;
  }

  /** 하나 더 — 창 안의 수가 limit 보다 적으면 세고 ok · 아니면 세지 않고 가장 이른 것이 창을 벗어날 때까지(ms) */
  take(key: string, limit: number, now: number): Take {
    const kept = this.live(key, now);
    if (kept.length >= limit) return { ok: false, retryAfterMs: Math.max(1, Math.min(...kept) + this.windowMs - now) };
    if (!this.hits.has(key) && this.hits.size >= this.maxKeys) {
      const first = this.hits.keys().next();
      if (!first.done) this.hits.delete(first.value);
    }
    this.hits.set(key, [...kept, now]);
    return { ok: true };
  }

  /** 모두 잊는다 — 재기동과 같은 상태(시험) */
  reset(): void {
    this.hits.clear();
  }
}
