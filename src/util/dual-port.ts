// 한 포트에서 HTTPS 와 평문 HTTP 를 가른다(docs/DESIGN-hub-auth.md 0-1 · 소유자 10-20 "http 로 접속하면 안내문을 응답").
//
// 왜: 허브를 HTTPS 로 바꾸면 옛 설정(http://…)의 에이전트는 TLS 서버에 평문을 보내 아무 답도 못 받는다 — 무엇을 해야
// 하는지 알 길이 없다. 그래서 첫 바이트를 본다: TLS 연결은 늘 0x16(핸드셰이크 레코드)으로 시작하고, HTTP 는 `G`·`P`·`O`…
// 글자로 시작한다. TLS 면 진짜 HTTPS 서버로, 평문이면 **안내 전용** 서버로 소켓을 넘긴다(Node 가 권하는 `emit('connection')`).
// ⛔ 평문 쪽은 데이터를 주지 않는다 — 안내 · 공개 인증서 · 설정 스크립트만(src/mcp/plain-guide.ts · src/api/plain-guide.ts).
import net from 'node:net';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';

/** TLS 레코드 형식 `handshake` — ClientHello 의 첫 바이트. */
export const TLS_HANDSHAKE = 0x16;

// ─── TCP keepalive (B5 · 10-20 · 소유자 승인 "30초") ───
// 왜: 클라이언트 쪽 경로가 FIN 없이 죽으면(NAT · 절전 · Wi-Fi) 서버 소켓은 반쯤 열린 채 남는다. MCP GET 스트림이 그러면
// 같은 세션의 새 GET 이 SDK 409 를 받고 클라이언트는 두 번 뒤 포기한다(GET 스트림 영구 상실 · 그때는 12시간 뒤에야 수거).
// 커널 keepalive 는 쉬는 연결의 피어에 프로브를 보내 **응답이 없을 때만** 끊는다 — 살아 있는 피어는 ACK 하므로 못 끊는다
// (옛 스트림이 죽었다고 **가정**하는 넘겨받기는 09-17 기각 — 여기서는 커널이 확인한다). 끊기면 이미 있는 정리 경로
// (req 'close' → openStreams-- · SDK 스트림 cancel → _streamMapping 삭제)가 돈다. 프로브는 HTTP 아래라 GET 스트림의 동작을
// 바꾸지 않는다. (옛 글 "클라이언트의 300~360초 GET 다시 열기(= 머신 잠금 생존 신호)는 그대로다" — 그 다시 열기는 10-29 SDK 1.32.2
// 의 15초 keep-alive 뒤로 없고, 생존 신호는 열린 스트림을 1분 쓸기마다 적는다 · src/machines/signals.ts 신호 자리 1b · 11-02)
export const TCP_KEEPALIVE_DEFAULT_MS = 30_000;

/** `HUB_TCP_KEEPALIVE_MS`(밀리초 · 0 = 끔 · 비었거나 이상하면 기본 30초). */
export function tcpKeepAliveMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.HUB_TCP_KEEPALIVE_MS;
  if (raw === undefined || raw.trim() === '') return TCP_KEEPALIVE_DEFAULT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : TCP_KEEPALIVE_DEFAULT_MS;
}

/** 이 서버가 받는 연결마다 TCP keepalive — HTTPS 를 끈(HUB_TLS=off) 평문 리스너용(같은 포트 가르기는 listenDual 이 건다). */
export function keepAliveOnConnection(server: net.Server, ms: number = tcpKeepAliveMs()): void {
  if (ms > 0) server.on('connection', (socket: net.Socket) => socket.setKeepAlive(true, ms));
}

export interface DualPortOptions {
  port: number;
  host: string;
  tls: HttpsServer;
  plain: HttpServer;
  /** 연결만 열고 아무것도 안 보내는 소켓을 끊는 시간(기본 10초) — 첫 바이트를 기다리는 동안만. */
  firstByteTimeoutMs?: number;
  /** TCP keepalive(밀리초 · 0 = 끔 · 기본 tcpKeepAliveMs()) — TLS 로 감싸기 전 원래 소켓에 건다. */
  keepAliveMs?: number;
}

/** 듣기 시작하면 net.Server 를 돌려준다. 포트가 쓰이는 중이면 거절(reject). */
export function listenDual(o: DualPortOptions): Promise<net.Server> {
  const keepAliveMs = o.keepAliveMs ?? tcpKeepAliveMs();
  const server = net.createServer((socket) => {
    if (keepAliveMs > 0) socket.setKeepAlive(true, keepAliveMs);
    // 넘기기 전의 오류(첫 바이트 전에 끊김 등)로 프로세스가 죽지 않게 — 넘긴 뒤에는 받는 서버가 자기 처리기를 단다
    socket.on('error', () => socket.destroy());
    socket.setTimeout(o.firstByteTimeoutMs ?? 10_000, () => socket.destroy());
    socket.once('data', (first: Buffer) => {
      socket.setTimeout(0);
      socket.pause();
      socket.unshift(first);
      (first[0] === TLS_HANDSHAKE ? o.tls : o.plain).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, o.host, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}
