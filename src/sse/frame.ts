// SSE 프레임 쓰기 — **한 곳에서만** 한다.
//
// ── 왜 분리했나 ────────────────────────────────────────────────────────────
// 원래 `connection-manager.ts`(옛 에이전트 `/sse` · 10-28 걷음 — 지금 쓰는 곳은 모니터 하나) 안의 모듈 사설 함수였고 express `Response` 를 받았다.
// 대시보드 모니터(`/sse/monitor`)는 Fastify 위에 있어 `reply.raw`(node ServerResponse)를
// 쓰는데, 그 때문에 프레임 형식을 **복제하면** 두 경로가 갈라진다 — 한쪽만 고치는 사고가
// 이 저장소에서 여러 번 났다(`src/search/store.ts` 선례: 두 입구가 다른 답을 내면 어느 쪽이
// 맞는지 판정할 수단이 없다).
//
// 그래서 타입을 **쓸 수 있는 최소 모양**으로 좁혀 양쪽이 같은 함수를 쓰게 한다.

/** SSE 프레임을 받을 수 있는 최소 인터페이스. express Response·node ServerResponse 둘 다 만족한다. */
export interface SseSink {
  write(chunk: string): boolean;
}

/**
 * `event:` + `data:` 두 줄 + 빈 줄. 쓰기가 **던지면** `false`.
 *
 * ⚠️ 죽은 소켓은 이것으로 못 알아챈다 — 끊긴 연결에 write 하면 던지지 않고 false 를 돌려줄 뿐인데(11-13 실측)
 * 그 값을 보지 않는다. 끊긴 구독자의 정리는 연결의 `close`(src/api/routes/sse-monitor.ts) 몫이다(리포트 #2211 하 7.8 ·
 * 코드는 그대로 — write 의 false 는 버퍼가 찬 산 연결에서도 나온다).
 *
 * ⚠️ 던지지 않는다 — 브로드캐스트 루프 한가운데서 예외가 나면 **뒤 수신자들이 통째로
 * 누락**되고 그건 조용한 실패다. 실패는 반환값으로 말한다.
 */
export function writeEvent(sink: SseSink, eventName: string, data: object): boolean {
  try {
    sink.write(`event: ${eventName}\n`);
    sink.write(`data: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}
