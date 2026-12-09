// 장애 주입 중계기 — 클라이언트와 허브 사이의 TCP 중계. **클라이언트마다 하나씩** 둔다.
// 장애를 클라이언트별로 걸고, 그 클라이언트가 실제로 보낸 요청과 받은 상태를 연결 단위로 남기려고.
// 클라이언트 로그는 버전마다 다르고 아예 없기도 하다 — 여기 기록은 어느 클라이언트든 같은 모양이다.
//
// 모양(무엇을 흉내 내나):
//   통과          평소.
//   새 연결 거절   리스너를 닫는다 → ECONNREFUSED. 허브 프로세스가 죽어 포트가 닫힌 모양
//                (Windows 실측: 닫힌 127.0.0.1 포트는 2ms 만에 거절 — SYN 재시도 지연 없음).
//   기존 연결 침묵 양방향 바이트를 버리고 FIN/RST 도 안 넘긴다 — 기계가 꺼지거나 망이 끊겨 상대가 모르는 모양.
//   응답 붙잡기    허브가 보낸 POST 응답을 쥐고 있는다 — 툴 호출이 진행 중인 순간을 만든다.
//   RST           한쪽 또는 양쪽을 끊는다 — 복구 순간·반쯤 열린 스트림(장면 E).
//   새 연결 쥐기   새 연결을 받되 허브로 안 넘기고, 풀 때 **그때의** 업스트림(새 허브)으로 넘긴다 — 닫힌 포트가 거절 대신
//                침묵하는 모양(LAN 의 Windows 허브 · 방화벽 은신 가설 — 장면 AH). 재시도가 실패로 안 끝나고 매달렸다가
//                새 허브에 **옛 세션 id 를 실은 채** 닿는다.
// ⚠️ 흉내의 한계: 진짜 망 단절의 새 연결은 거절이 아니라 EHOSTUNREACH·연결 시간 초과(수 초)다 — 여기선
//    즉시 거절로 근사한다(클라이언트의 재시도가 더 빨리 소진되는 쪽 = 비관적). 커널의 TCP keepalive 는
//    중계기 소켓이 대신 답하므로 흉내 낼 수 없다 — 그래서 복구 순간 옛 연결을 RST 로 끊는다(낙관적).
//
// HTTPS(2026-10-27 · 라이브 허브는 10-20 부터 HTTPS):
//   tls          중계기가 TLS 를 끝낸다 — 클라이언트 ↔ 중계기 = HTTPS(시험 CA) · 중계기 ↔ 허브 = 평문. 요청을 계속 읽으므로
//                모든 장면이 그대로 돈다. 장애는 **TCP 소켓에** 건다(거절 · RST 는 TLS 밑) — TLS 소켓의 resetAndDestroy() 는
//                ERR_INVALID_HANDLE_TYPE 로 던져 FIN 으로 끝났을 것이다(10-27 실측 · Node 24) → 원래 소켓(raw)에 RST.
//                새 연결 쥐기도 http 판과 같다: TLS 손잡이는 바로 맺고 **요청**이 매달린다.
//   upstreamTls  허브가 TLS 다(라이브 모양) — 중계기는 바이트만 넘긴다. 암호문이라 요청 · 세션 · 스트림을 못 읽는다(inspects=false).
import net from 'node:net';
import tls from 'node:tls';

const REQ_LINE = /^(GET|POST|DELETE|PUT|OPTIONS|HEAD) (\S+) HTTP\/1\.[01]\r\n/;
const RES_LINE = /^HTTP\/1\.[01] (\d{3})/;
const SID_HDR = /\r\nmcp-session-id:[ \t]*([^\r\n]+)/i;
const RPC_METHOD = /"method"\s*:\s*"([^"]+)"/;

/** 이 중계기를 지나간 HTTP 요청 하나. 응답·끝맺음은 도착하는 대로 채운다. */
export interface Exchange {
  conn: number;
  /** 요청이 지나간 시각(ms · 실행 시작 기준) */
  at: number;
  method: string;
  /** 요청 경로 — `/mcp` 가 아닐 때만(mcp-remote 는 시작할 때 OAuth 메타데이터 경로를 더듬는다) */
  path?: string;
  /** POST 본문의 JSON-RPC method(첫 메시지) */
  rpc?: string;
  /** 요청에 실린 mcp-session-id */
  sid?: string;
  status?: number;
  statusAt?: number;
  /** 응답 헤더가 준 mcp-session-id(initialize) */
  newSid?: string;
  /** 연결이 끝난 시각과 방식 — 'fin'(정상) · 'reset'(오류) · 'proxy'(중계기가 끊음) */
  endedAt?: number;
  end?: string;
  /** 새 연결 쥐기로 매달려 있다가 허브로 넘어간 시각 — 요청은 `at` 에 왔지만 허브는 이때 처음 본다 */
  heldUntil?: number;
}

interface Conn {
  id: number;
  /** 받은 TCP 소켓 — RST 는 늘 여기에(TLS 판에서도) */
  raw: net.Socket;
  /** 클라이언트와 평문으로 주고받는 쪽 — 평문 판은 raw 그대로 · TLS 판은 raw 를 감싼 TLS 소켓 */
  client: net.Socket;
  /** TLS 손잡이가 끝났다(평문 판은 처음부터 true) */
  secure: boolean;
  /** 허브 쪽 — 새 연결을 쥐는 동안(holdNew)은 아직 없다 */
  upstream: net.Socket | null;
  upConnected: boolean;
  pending: Buffer[];
  /** 허브 쪽이 생기기 전에 클라이언트가 끝맺었다 — 넘길 때 끝맺음도 넘긴다 */
  clientEnded: boolean;
  silenced: boolean;
  held: Buffer[];
  ex: Exchange[];
  awaitingRpc: boolean;
  /** 클라이언트 쪽만 끊고 허브 쪽은 쥐고 있다(장면 E) */
  halfOpen: boolean;
  /** 쥐고 있는 응답이 있는데 허브가 연결을 정상 종료했다 — 흘려보낸 뒤에 닫는다 */
  endAfterHeld: boolean;
  closed: boolean;
}

export interface FaultProxyOptions {
  label: string;
  upstreamPort: number;
  upstreamHost?: string;
  now: () => number;
  /** 중계기가 TLS 를 끝낸다(클라이언트 쪽 인증서) — 맨 위 주석 "HTTPS" */
  tls?: { key: Buffer; cert: Buffer };
  /** 허브가 TLS 다 — 바이트만 넘기고 요청을 읽지 않는다 */
  upstreamTls?: boolean;
}

export class FaultProxy {
  port = 0;
  readonly exchanges: Exchange[] = [];
  readonly events: { at: number; what: string }[] = [];
  readonly counters = {
    accepted: 0,
    droppedBytes: 0,
    heldBytes: 0,
    resets: 0,
    upstreamFailed: 0,
    heldConns: 0,
    /** TLS 손잡이가 안 끝난 채 끊긴 연결 — 클라이언트가 시험 CA 를 못 믿으면 여기만 는다 */
    tlsFailed: 0,
  };
  private server: net.Server | null = null;
  private readonly secureContext: tls.SecureContext | null;
  /** 만든 리스너 전부 — 거절 확인이 던져도 close() 가 닫을 수 있게(놓친 리스너는 프로세스를 안 끝낸다) */
  private readonly servers = new Set<net.Server>();
  private readonly conns = new Set<Conn>();
  private nextId = 1;
  private stall = false;
  private holding = false;
  private upstreamPort: number;

  constructor(private readonly opts: FaultProxyOptions) {
    if (opts.tls && opts.upstreamTls)
      throw new Error('tls(중계기가 끝냄)와 upstreamTls(허브가 끝냄)는 같이 못 쓴다');
    this.upstreamPort = opts.upstreamPort;
    this.secureContext = opts.tls ? tls.createSecureContext(opts.tls) : null;
  }

  get label(): string {
    return this.opts.label;
  }

  get url(): string {
    const scheme = this.opts.tls || this.opts.upstreamTls ? 'https' : 'http';
    return `${scheme}://127.0.0.1:${this.port}/mcp`;
  }

  /** 요청을 읽을 수 있나 — 허브가 TLS 면 암호문이라 exchanges · 스트림 · 응답 붙잡기가 비어 있다 */
  get inspects(): boolean {
    return !this.opts.upstreamTls;
  }

  private mark(what: string): void {
    this.events.push({ at: this.opts.now(), what });
  }

  /** 처음엔 빈 포트를 받고, 그 뒤로는 **같은 포트**로 다시 연다(클라이언트 설정의 주소가 그대로여야 한다). */
  async listen(port = this.port): Promise<number> {
    const server = net.createServer((client) => this.onClient(client));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.server = server;
    this.servers.add(server);
    server.once('close', () => this.servers.delete(server));
    this.port = (server.address() as net.AddressInfo).port;
    return this.port;
  }

  /** 새 연결 거절 — 리스너만 닫는다(기존 연결은 그대로). 정말 거절되는지 확인하고 돌아온다. */
  async refuseNew(): Promise<void> {
    const s = this.server;
    if (!s) return;
    this.server = null;
    s.close(); // 콜백은 기존 연결이 다 끝나야 불린다 — 기다리지 않는다(포트는 지금 닫힌다)
    await expectRefused(this.port);
    this.mark('새 연결 거절');
  }

  async acceptNew(): Promise<void> {
    if (this.server) return;
    await this.listen(this.port);
    this.mark('새 연결 받기');
  }

  /** 다음 연결부터 다른 허브로 보낸다(재기동 = 미리 띄워 둔 새 허브로 넘기기). */
  setUpstream(port: number): void {
    this.upstreamPort = port;
    this.mark(`업스트림 → ${port}`);
  }

  /**
   * 새 연결 쥐기 — 리스너는 열어 둔 채 새 연결을 허브로 넘기지 않는다(요청 바이트는 모아 둔다). 닫힌 포트가 거절(RST)
   * 대신 침묵하는 모양이다: 허브 기계의 Windows 방화벽은 은신 모드가 기본이고 허브를 여는 규칙이 node.exe 프로그램
   * 규칙뿐이라, 허브가 꺼진 동안 4000번으로 온 SYN 은 규칙에 안 맞아 버려질 수 있다(가설 · 10-08 읽기 확인).
   * ⚠️ 흉내의 차이: 진짜는 TCP 연결 맺기 자체가 매달리고 SYN 재전송(1·2·4초 …) 때 닿는다 — 여기선 연결은 바로 맺어지고
   *    요청이 응답 없이 매달리다가 releaseHeldConns() 순간 넘어간다. 둘 다 "거절이 오지 않는다"가 같고, 다른 것은
   *    클라이언트가 어느 시간 한도(연결 맺기 vs 응답)를 보느냐다.
   */
  holdNew(): void {
    this.holding = true;
    this.mark('새 연결 쥐기(거절 없음 · 허브로 안 넘김)');
  }

  /** 쥐고 있던 새 연결을 **지금의** 업스트림으로 넘기고, 다음 연결부터는 평소대로. 넘긴 수를 돌려준다. */
  releaseHeldConns(): number {
    this.holding = false;
    let n = 0;
    for (const c of this.conns) {
      if (c.closed || c.upstream || c.client.destroyed) continue;
      const at = this.opts.now();
      for (const e of c.ex) if (e.status === undefined) e.heldUntil = at;
      this.connectUpstream(c);
      n++;
    }
    this.mark(`쥐고 있던 새 연결 ${n}개를 ${this.upstreamPort} 로 넘김`);
    return n;
  }

  /** 기존 연결 침묵 — 양방향 바이트를 버리고 끝맺음도 안 넘긴다. */
  silenceAll(): number {
    let n = 0;
    for (const c of this.conns) {
      if (c.closed || c.silenced) continue;
      c.silenced = true;
      c.pending = [];
      c.held = [];
      n++;
    }
    this.mark(`기존 연결 ${n}개 침묵`);
    return n;
  }

  /**
   * 기존 연결을 양쪽 다 RST — 복구 순간(옛 연결은 죽었다는 것을 양쪽이 안다). 쥐고 있는 새 연결(아직 허브 쪽이 없다)은
   * 옛 연결이 아니라 건너뛴다 — 재부팅 LAN 판(BRH)은 복구 때 옛 연결은 끊고 쥔 연결은 새 허브로 넘긴다.
   */
  resetAll(): number {
    let n = 0;
    for (const c of [...this.conns]) {
      if (c.closed || !c.upstream) continue;
      this.endExchange(c, 'proxy');
      this.reset(c.raw);
      if (c.upstream) this.reset(c.upstream);
      c.closed = true;
      this.conns.delete(c);
      n++;
    }
    this.mark(`기존 연결 ${n}개 RST`);
    return n;
  }

  /**
   * 장면 E(반쯤 열린 스트림) — 열린 GET 스트림의 **클라이언트 쪽만** RST 하고 허브 쪽은 쥔 채 침묵한다.
   * 허브는 스트림이 아직 있다고 믿으므로, 같은 세션으로 다시 연 GET 은 409 를 받는다(2026-09-17 운영).
   */
  halfOpenStreams(): number {
    let n = 0;
    for (const c of this.conns) {
      if (c.closed || c.silenced || !isLiveStream(c)) continue;
      c.silenced = true;
      c.halfOpen = true;
      this.endExchange(c, 'proxy');
      this.reset(c.raw);
      n++;
    }
    this.mark(`GET 스트림 ${n}개 반쯤 열림(클라이언트 쪽만 RST)`);
    return n;
  }

  /**
   * 응답 붙잡기 — 켜 두면 허브가 보낸 POST 응답을 쥐고 있는다. 끌 때 `release` 면 쥔 것을 흘려보내고
   * (장애가 그 연결을 안 끊는 장면), 아니면 버린다(연결이 이미 죽었거나 죽을 장면).
   */
  setStall(on: boolean, release = false): void {
    this.stall = on;
    if (on) return;
    for (const c of this.conns) {
      const held = c.held;
      c.held = [];
      if (c.silenced || c.closed || c.client.destroyed) continue;
      if (release) for (const b of held) c.client.write(b);
      // 허브가 이미 끝맺은 연결 — 쥐고 있던 것을 보냈든 버렸든 이제 그 끝맺음을 넘긴다.
      if (c.endAfterHeld) c.client.end();
      else if (!release && held.length && c.upstream?.destroyed) this.reset(c.raw);
    }
  }

  heldBytes(): number {
    let n = 0;
    for (const c of this.conns) for (const b of c.held) n += b.length;
    return n;
  }

  /** 지금 열려 있는 GET 스트림 수(응답 200 을 받고 아직 안 끝난 GET). */
  liveStreams(): number {
    let n = 0;
    for (const c of this.conns) if (!c.closed && !c.silenced && isLiveStream(c)) n++;
    return n;
  }

  /**
   * 클라이언트가 **지금 쓰는** 세션 id — 세션 id 를 실은 마지막 POST, 없으면 마지막 initialize 응답.
   * mcp-remote 는 탐침 세션(`mcp-remote-fallback-test`)을 먼저 여는데, 실제로 쓰는 세션은 그 뒤에 온다.
   */
  currentSid(): string | undefined {
    for (let i = this.exchanges.length - 1; i >= 0; i--) {
      const e = this.exchanges[i];
      if (e.method === 'POST' && e.sid && e.rpc !== 'initialize') return e.sid;
      if (e.rpc === 'initialize' && e.newSid) return e.newSid;
    }
    return undefined;
  }

  async close(): Promise<void> {
    this.server = null;
    this.holding = false;
    for (const c of this.conns) {
      c.closed = true;
      c.client.destroy();
      c.raw.destroy();
      c.upstream?.destroy();
    }
    this.conns.clear();
    // 이미 닫힌 리스너도 연결이 다 끝나면 'close' 를 내므로 기다려도 된다(두 번 불러도 무해).
    await Promise.all([...this.servers].map((s) => new Promise<void>((r) => s.close(() => r()))));
    this.servers.clear();
  }

  private reset(sock: net.Socket): void {
    if (sock.destroyed) return;
    this.counters.resets++;
    try {
      sock.resetAndDestroy();
    } catch {
      sock.destroy(); // 아직 연결 전인 소켓은 RST 를 보낼 수 없다
    }
  }

  private endExchange(c: Conn, how: string): void {
    const last = c.ex.at(-1);
    if (last && last.endedAt === undefined) {
      last.endedAt = this.opts.now();
      last.end = how;
    }
  }

  private onClient(raw: net.Socket): void {
    this.counters.accepted++;
    // TLS 판: 받은 TCP 소켓을 바로 감싼다 — 손잡이는 업스트림 없이 여기서 끝난다(새 연결을 쥐는 동안에도)
    const client = this.secureContext
      ? new tls.TLSSocket(raw, { isServer: true, secureContext: this.secureContext })
      : raw;
    const c: Conn = {
      id: this.nextId++,
      raw,
      client,
      secure: !this.secureContext,
      upstream: null,
      upConnected: false,
      pending: [],
      clientEnded: false,
      silenced: false,
      held: [],
      ex: [],
      awaitingRpc: false,
      halfOpen: false,
      endAfterHeld: false,
      closed: false,
    };
    this.conns.add(c);
    client.on('data', (b: Buffer) => {
      this.tagRequest(c, b);
      if (c.silenced) {
        this.counters.droppedBytes += b.length;
        return;
      }
      if (!c.upConnected) c.pending.push(b);
      else if (c.upstream && !c.upstream.destroyed) c.upstream.write(b);
    });
    client.on('end', () => {
      if (c.silenced) return;
      if (c.upConnected) c.upstream?.end();
      else c.clientEnded = true; // 허브 쪽이 붙으면 그때 넘긴다
    });
    if (client !== raw) {
      client.once('secure', () => (c.secure = true));
      raw.on('error', () => {}); // 오류는 TLS 소켓이 받는다 — 원래 소켓의 것은 처리기 없이 두면 프로세스가 죽는다
    }
    client.on('error', (e: NodeJS.ErrnoException) => {
      if (!c.secure) {
        // 손잡이 실패(클라이언트가 시험 CA 를 안 믿는 등) — 처음 한 번만 남긴다(장면마다 수십 번일 수 있다)
        if (this.counters.tlsFailed++ === 0) this.mark(`TLS 손잡이 실패: ${e.code ?? e.message}`);
      }
      if (c.silenced) return;
      this.endExchange(c, 'reset');
      if (c.upstream) this.reset(c.upstream);
    });
    client.on('close', () => this.onClose(c));
    if (this.holding) {
      this.counters.heldConns++; // 풀 때(releaseHeldConns) 그때의 업스트림으로 넘긴다
      return;
    }
    this.connectUpstream(c);
  }

  private connectUpstream(c: Conn): void {
    const client = c.client;
    const upstream = net.connect(this.upstreamPort, this.opts.upstreamHost ?? '127.0.0.1');
    c.upstream = upstream;
    upstream.on('connect', () => {
      c.upConnected = true;
      for (const b of c.pending) upstream.write(b);
      c.pending = [];
      if (c.clientEnded) upstream.end();
    });
    upstream.on('data', (b: Buffer) => {
      this.tagResponse(c, b);
      if (c.silenced) {
        this.counters.droppedBytes += b.length;
        return;
      }
      if (this.stall && c.ex.at(-1)?.method === 'POST') {
        c.held.push(b);
        this.counters.heldBytes += b.length;
        return;
      }
      if (!client.destroyed) client.write(b);
    });
    // 끝맺음 전달 — 침묵 중이면 아무것도 안 넘긴다(상대는 모른다).
    upstream.on('end', () => {
      if (c.silenced) return;
      this.endExchange(c, 'fin');
      if (c.held.length) c.endAfterHeld = true;
      else client.end();
    });
    upstream.on('error', () => {
      if (!c.upConnected) this.counters.upstreamFailed++;
      if (c.silenced) return;
      this.endExchange(c, 'reset');
      this.reset(c.raw);
    });
    upstream.on('close', () => this.onClose(c));
  }

  private onClose(c: Conn): void {
    const { client, upstream } = c;
    if (!upstream) {
      if (client.destroyed) this.forget(c); // 쥐고 있는 동안 클라이언트가 포기했다
      return;
    }
    if (c.silenced) {
      if (client.destroyed && upstream.destroyed) this.forget(c);
      return;
    }
    // 한쪽이 닫혔는데 다른 쪽이 아직 열려 있으면 닫는다 — 단 쥔 응답을 흘려보낼 차례를 기다리는 중이면 둔다.
    if (upstream.destroyed && !client.destroyed && !client.writableEnded && !c.endAfterHeld)
      client.destroy();
    if (client.destroyed && !upstream.destroyed && !upstream.writableEnded) upstream.destroy();
    if (client.destroyed && upstream.destroyed) this.forget(c);
  }

  private forget(c: Conn): void {
    this.endExchange(c, 'fin');
    c.closed = true;
    this.conns.delete(c);
  }

  private tagRequest(c: Conn, b: Buffer): void {
    const head = b.subarray(0, 4096).toString('latin1');
    const m = REQ_LINE.exec(head);
    if (m) {
      const ex: Exchange = {
        conn: c.id,
        at: this.opts.now(),
        method: m[1],
        ...(m[2] === '/mcp' ? {} : { path: m[2].slice(0, 80) }),
        sid: SID_HDR.exec(head)?.[1]?.trim(),
      };
      c.ex.push(ex);
      this.exchanges.push(ex);
      c.awaitingRpc = m[1] === 'POST';
    }
    if (!c.awaitingRpc) return;
    const r = RPC_METHOD.exec(head);
    if (r) {
      const last = c.ex.at(-1);
      if (last) last.rpc = r[1];
      c.awaitingRpc = false;
    }
  }

  private tagResponse(c: Conn, b: Buffer): void {
    if (b.length < 12 || b[0] !== 0x48 /* 'H' */) return;
    const head = b.subarray(0, 4096).toString('latin1');
    const m = RES_LINE.exec(head);
    if (!m) return;
    // HTTP/1.1 은 한 연결에서 요청 순서대로 답한다 — 답이 아직 없는 첫 요청이 이 응답의 주인이다.
    const ex = c.ex.find((e) => e.status === undefined);
    if (!ex) return;
    ex.status = Number(m[1]);
    ex.statusAt = this.opts.now();
    const sid = SID_HDR.exec(head)?.[1];
    if (sid) ex.newSid = sid.trim();
  }
}

function isLiveStream(c: Conn): boolean {
  const last = c.ex.at(-1);
  return last?.method === 'GET' && last.status === 200 && last.endedAt === undefined;
}

/** 포트가 정말 거절하는지 — 리스너를 닫은 직후 확인한다(1초 안에 거절이 안 나오면 던진다). */
export async function expectRefused(port: number, host = '127.0.0.1'): Promise<void> {
  const deadline = Date.now() + 1000;
  for (;;) {
    const refused = await new Promise<boolean>((resolve) => {
      const s = net.connect(port, host);
      s.once('connect', () => {
        s.destroy();
        resolve(false);
      });
      s.once('error', () => resolve(true));
    });
    if (refused) return;
    if (Date.now() > deadline) throw new Error(`포트 ${port} 가 닫히지 않았다`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
