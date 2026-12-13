// 허브 HTTPS(docs/DESIGN-hub-auth.md 0-0 · 소유자 10-20 "https 로 바로 전환, http 를 닫고") — **인증서 파일이 있으면**
// MCP(4000) · REST(4001) 가 같은 포트에서 HTTPS 로 뜬다(그 포트의 HTTP 는 자연히 닫힌다).
//
// 왜 env 가 아니라 파일인가: 운영 env 는 ecosystem 으로 들어가고(실행 폴더 .env 의 정해진 몇 칸만 · passThrough) 그걸 바꾸려면
// ecosystem 을 고쳐 `pm2 delete + start` 가 필요하다(배포가 종료 3 · docs/claude/deploy.md) — 파일은 다시 띄우기만으로 읽힌다
// (deploy-live.sh <라이브 커밋> --restart). 파일 자리는 저장소 밖 `mcphub-tls/`(파일 보관소
// `mcphub-files/` 와 같은 깊이 — 개발 폴더 · 실행 폴더 어느 쪽에서 떠도 같은 곳).
//
// 인증서 = **CA + 서버 인증서 + 폐기 목록**(scripts/make-hub-tls.ts · 10-20 실측으로 정함 — 그 파일 머리). 클라이언트가 믿는
// 것은 CA(ca.pem) 하나다(공개 — /tls/ca.pem). 서버 인증서의 폐기 목록 주소(http://<허브>:4001/tls/ca.crl)는 평문 갈래가 내준다
// (src/api/plain-guide.ts) — 그래서 Windows curl 도 옵션 없이 붙는다. 사용자에게 보여 줄 지문 = **CA 지문**.
//
// ⛔ 서버 인증서 · 서버 키 · CA 중 일부만 있으면 **기동을 멈춘다**(조용히 HTTP 로 뜨면 "HTTPS 로 바꿨다"가 거짓이 된다 — 배포의 예행
// 기동이 먼저 잡는다). 끄기 = `HUB_TLS=off`(시험 · 격리 허브 — test/reconnect/hub.ts 가 기본으로 건다).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import dgram from 'node:dgram';
import { isIP } from 'node:net';
import { isAnyHost, isLoopbackHost } from './bind-host';
import { localIso } from './local-time';
import { hubTlsDir } from './data-dir';
import { DAY_MS } from './time-units';
import { TLS_CMD } from './tls-command';

export const TLS_CERT_FILE = 'hub.pem';
export const TLS_KEY_FILE = 'hub.key';
/** CA — 클라이언트가 믿는 것(공개) */
export const TLS_CA_FILE = 'ca.pem';
/** CA 개인 키 — 서버 인증서 · 폐기 목록을 다시 만들 때만(scripts/make-hub-tls.ts --renew-server) · 허브는 안 읽는다 */
export const TLS_CA_KEY_FILE = 'ca.key';
/** 폐기 목록(DER) — 평문 갈래가 /tls/ca.crl 로 내준다 */
export const TLS_CRL_FILE = 'ca.crl';

export interface HubTls {
  key: Buffer;
  /** 서버 인증서 */
  cert: Buffer;
  /** CA(공개) — 클라이언트가 NODE_EXTRA_CA_CERTS 로 믿는 것 */
  ca: Buffer;
  /** 폐기 목록(DER) — 없으면 null(Windows curl 이 폐기 확인을 못 한다 · 기동 로그에 경고) */
  crl: Buffer | null;
  certPath: string;
  /** **CA** 지문 `AA:BB:…` (대문자 · 콜론) — 클라이언트가 받은 ca.pem 과 맞춰 볼 값 */
  fingerprint256: string;
  /** 서버 인증서 만료 */
  validTo: string;
  subjectAltName: string;
}

/** 인증서 자리 — `HUB_TLS_DIR` › `HUB_DATA_DIR/tls` › 저장소 옆 `mcphub-tls/`(src/util/data-dir.ts). */
export function tlsDir(env: NodeJS.ProcessEnv = process.env): string {
  return hubTlsDir(env);
}

/** 읽기만 한다(순수에 가깝게 — 시험이 env 로 몰아 본다). 없으면 null · 반쪽이면 던진다. */
export function loadHubTls(env: NodeJS.ProcessEnv = process.env): HubTls | null {
  if ((env.HUB_TLS ?? '').toLowerCase() === 'off') return null;
  const dir = tlsDir(env);
  const certPath = path.join(dir, TLS_CERT_FILE);
  const need = [TLS_CERT_FILE, TLS_KEY_FILE, TLS_CA_FILE];
  const missing = need.filter((f) => !existsSync(path.join(dir, f)));
  if (missing.length === need.length) return null;
  if (missing.length > 0)
    throw new Error(
      `[TLS] ${dir} 에 ${missing.join(' · ')} 가 없다 — 반쪽 설정으로는 뜨지 않는다(모두 두거나 모두 치우기 · ${TLS_CMD.cmd})`,
    );
  const cert = readFileSync(certPath);
  const ca = readFileSync(path.join(dir, TLS_CA_FILE));
  const x = new X509Certificate(cert);
  const xc = new X509Certificate(ca);
  if (!x.checkIssued(xc) || !x.verify(xc.publicKey))
    throw new Error(`[TLS] ${TLS_CERT_FILE} 가 ${TLS_CA_FILE} 로 서명된 것이 아니다 — 짝이 맞지 않는다(${TLS_CMD.script} --renew-server)`);
  const crlPath = path.join(dir, TLS_CRL_FILE);
  return {
    key: readFileSync(path.join(dir, TLS_KEY_FILE)),
    cert,
    ca,
    crl: existsSync(crlPath) ? readFileSync(crlPath) : null,
    certPath,
    fingerprint256: xc.fingerprint256,
    validTo: x.validTo,
    subjectAltName: x.subjectAltName ?? '',
  };
}

// 지금 떠 있는 리스너의 TLS — **기동이 정한다**(startHubTls). 파일이 있다는 사실만으로는 바꾸지 않는다: 시험 · 스크립트처럼
// 리스너 없이 restBase 를 부르는 자리가 이 PC 의 인증서 파일 때문에 https 주소를 내면 안 된다.
let active: HubTls | null = null;

/** 기동 때 한 번(src/index.ts) — MCP · REST 가 같은 값을 쓴다. */
export function startHubTls(env: NodeJS.ProcessEnv = process.env): HubTls | null {
  active = loadHubTls(env);
  return active;
}

export function hubTls(): HubTls | null {
  return active;
}

/**
 * 클라이언트 기기에서 이 허브의 이름표 — CA 지문(SHA-256) 앞 8자(소문자 · 설정 스크립트 setup-hub-tls 의 "여러 허브" · `~/.claude/mcphub-ca.d/<이름표>.*`).
 * 모양이 아니면(지문 없음 · HTTP 허브) null. 같은 규칙이 스크립트에도 있다(sh label_of · ps1 LabelOf · wait-inbox · run-on-machine 의 tok_label).
 */
export function caLabel(fingerprint256: string | null | undefined): string | null {
  const l = (fingerprint256 ?? '').replace(/:/g, '').toLowerCase().slice(0, 8);
  return /^[0-9a-f]{8}$/.test(l) ? l : null;
}

/** 클라이언트에게 주는 주소의 스킴(restBase · 루트 색인 · 안내문). */
export function hubScheme(): 'https' | 'http' {
  return active ? 'https' : 'http';
}

/** 시험 전용 — 리스너 없이 스킴을 바꿔 본다. */
export function setHubTlsForTest(v: HubTls | null): void {
  active = v;
}

// ─── 만료 (백로그 hub-backlog §02 "인증서 만료 알림" · 10-23) ──────────────────
// 허브가 읽는 셋 — 서버 인증서 · CA · 폐기 목록(nextUpdate) — 이 지나면 클라이언트가 못 붙는데(폐기 목록은 폐기 확인을 하는
// 클라이언트 — Windows curl) 그동안 아무 알림이 없었다. 기동 때 TLS_EXPIRY_WARN_DAYS 안이면 경고 줄(src/index.ts) · REST
// /health 의 tls_expiry(가장 가까운 것 · src/api/routes/misc.ts — 못 만들면 칸만 뺀다). 시계는 인자로 받는다(시험).

export type TlsExpiryWhat = 'server' | 'ca' | 'crl';
export interface TlsExpiry {
  what: TlsExpiryWhat;
  file: string;
  at: Date;
}

export const TLS_EXPIRY_WARN_DAYS = 60;

/** DER 한 덩이 — 태그 · 내용 [start, end). 모양이 어긋나면 던진다. */
function derNode(b: Buffer, i: number, limit: number): { tag: number; start: number; end: number } {
  if (i + 2 > limit) throw new Error('DER 잘림');
  const tag = b[i];
  let len = b[i + 1];
  let start = i + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4 || start + n > limit) throw new Error('DER 길이');
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + b[start + k];
    start += n;
  }
  if (start + len > limit) throw new Error('DER 잘림');
  return { tag, start, end: start + len };
}

/** UTCTime(0x17) · GeneralizedTime(0x18) — DER 은 초까지 쓰고 Z 로 끝난다(RFC 5280 4.1.2.5). */
function derTime(b: Buffer, n: { tag: number; start: number; end: number }): Date | null {
  const s = b.toString('latin1', n.start, n.end);
  const m = (n.tag === 0x17 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/ : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/).exec(s);
  if (!m) return null;
  let y = Number(m[1]);
  if (n.tag === 0x17) y += y >= 50 ? 1900 : 2000;
  return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
}

/**
 * 폐기 목록(DER)의 nextUpdate — node:crypto 에 CRL 해석기가 없어 TBSCertList 앞머리만 읽는다(RFC 5280 5.1:
 * version? · signature · issuer · thisUpdate · nextUpdate?). 없거나 못 읽으면 null(추측해 채우지 않는다).
 */
export function crlNextUpdate(der: Buffer): Date | null {
  try {
    const list = derNode(der, 0, der.length);
    if (list.tag !== 0x30) return null;
    const tbs = derNode(der, list.start, list.end);
    if (tbs.tag !== 0x30) return null;
    let n = derNode(der, tbs.start, tbs.end);
    if (n.tag === 0x02) n = derNode(der, n.end, tbs.end); // version(v2) — 없으면 v1
    for (let k = 0; k < 2; k++) {
      // signature(AlgorithmIdentifier) · issuer(Name)
      if (n.tag !== 0x30) return null;
      n = derNode(der, n.end, tbs.end);
    }
    if ((n.tag !== 0x17 && n.tag !== 0x18) || n.end >= tbs.end) return null; // thisUpdate 뒤가 없으면 nextUpdate 없음
    n = derNode(der, n.end, tbs.end);
    return n.tag === 0x17 || n.tag === 0x18 ? derTime(der, n) : null;
  } catch {
    return null;
  }
}

const expiryCache = new WeakMap<object, TlsExpiry[]>();

/** 허브가 읽는 셋의 만료 — 이른 순(같으면 서버 · CA · 폐기 목록 순). 폐기 목록은 날짜를 읽었을 때만 든다. */
export function tlsExpiries(t: Pick<HubTls, 'cert' | 'ca' | 'crl'>): TlsExpiry[] {
  let v = expiryCache.get(t);
  if (!v) {
    v = [
      { what: 'server', file: TLS_CERT_FILE, at: new Date(new X509Certificate(t.cert).validTo) },
      { what: 'ca', file: TLS_CA_FILE, at: new Date(new X509Certificate(t.ca).validTo) },
    ];
    const next = t.crl ? crlNextUpdate(t.crl) : null;
    if (next) v.push({ what: 'crl', file: TLS_CRL_FILE, at: next });
    v.sort((a, b) => a.at.getTime() - b.at.getTime());
    expiryCache.set(t, v);
  }
  return v;
}

/** 남은 날(내림) — 음수면 지났다. */
export function tlsDaysLeft(at: Date, now: number): number {
  return Math.floor((at.getTime() - now) / DAY_MS);
}

/** REST /health 의 tls_expiry — 가장 가까운 하나. TLS 가 아니면 undefined(칸을 싣지 않는다). */
export function nearestTlsExpiry(
  t: HubTls | null,
  now: number = Date.now(),
): { what: TlsExpiryWhat; file: string; at: string; days_left: number } | undefined {
  if (!t) return undefined;
  const e = tlsExpiries(t)[0];
  return { what: e.what, file: e.file, at: e.at.toISOString(), days_left: tlsDaysLeft(e.at, now) };
}

const WHAT_KO: Record<TlsExpiryWhat, string> = { server: '서버 인증서', ca: 'CA', crl: '폐기 목록' };
/** 새 인증서를 읽히는 단계 — 허브는 기동 때만 읽고, 대시보드(hub-ui)는 배포가 다시 띄우지 않는다(루트 CLAUDE.md 허브 HTTPS) · 꾸러미 = install.cjs --relaunch(tls-command.ts). */
const RELOAD = TLS_CMD.reload;
const RENEW_SERVER = `허브 PC 에서 ${TLS_CMD.cmd} --renew-server → ${RELOAD}(클라이언트 무변화)`;

/**
 * 기동 경고 줄(없으면 빈 배열) — ① warnDays 안(지난 것 포함)인 것: 무엇을 · 언제(허브 현지 날짜) · 갱신 명령 ② 폐기 목록
 * 파일은 있는데 nextUpdate 를 못 읽음(PEM · 깨짐 — 만료를 셀 수 없다) ③ 만료 계산 자체가 실패. 기동을 막지 않는다(던지지 않는다).
 */
export function tlsExpiryWarnings(t: HubTls | null, now: number = Date.now(), warnDays = TLS_EXPIRY_WARN_DAYS): string[] {
  if (!t) return [];
  let all: TlsExpiry[];
  try {
    all = tlsExpiries(t);
  } catch (e) {
    return [`[TLS] ⚠️ 인증서 만료를 읽지 못했다 — ${(e as Error).message} · /health 의 tls_expiry 도 빠진다`];
  }
  const out: string[] = [];
  const near = all.filter((e) => tlsDaysLeft(e.at, now) <= warnDays);
  if (near.length > 0) {
    const items = near.map((e) => {
      const d = tlsDaysLeft(e.at, now);
      const day = localIso(e.at.toISOString())?.slice(0, 10) ?? e.at.toISOString().slice(0, 10);
      return `${WHAT_KO[e.what]}(${e.file}) ${day} ${d >= 0 ? `${d}일 남음` : '만료됨'}`;
    });
    // CA 를 새로 만들면(--force) 서버 인증서 · 폐기 목록도 새로 만든다 — 그때는 그 명령 하나만
    const fix = near.some((e) => e.what === 'ca')
      ? `CA = 허브 PC 에서 ${TLS_CMD.cmd} --force(CA · 서버 인증서 · 폐기 목록 모두 새로) → ${RELOAD} → 클라이언트마다 setup-hub-tls 다시(새 CA 지문 확인)`
      : `서버 인증서 · 폐기 목록 = ${RENEW_SERVER}`;
    out.push(`[TLS] ⚠️ 만료 ${warnDays}일 안 — ${items.join(' · ')} → ${fix}`);
  }
  if (t.crl && !crlNextUpdate(t.crl))
    out.push(
      `[TLS] ⚠️ 폐기 목록(${TLS_CRL_FILE})의 nextUpdate 를 읽지 못했다(DER 이 아니거나 깨졌거나 없다) — 만료를 셀 수 없어 /health 의 tls_expiry 에서 빠진다 → ${RENEW_SERVER}`,
    );
  return out;
}

/** 기동 로그 한 줄. */
export function describeHubTls(t: HubTls | null, dir: string): string {
  return t
    ? `[TLS] HTTPS — ${t.certPath} · CA 지문 ${t.fingerprint256.slice(0, 23)}… · 만료 ${t.validTo} · ${t.subjectAltName}` +
      (t.crl ? '' : ' · ⚠️ 폐기 목록(ca.crl) 없음 — Windows curl 이 폐기 확인을 못 한다')
    : `[TLS] 인증서 없음(${dir}) → HTTP · HTTPS 로 띄우려면 허브 PC 에서 ${TLS_CMD.cmd}`;
}

// ─── 이 PC 의 주소 ↔ 서버 인증서 SAN (12-08 실기기 — 시험 PC 가 DHCP 로 주소가 바뀌어 SAN 에 새 주소가 없었다) ─────────
// 서버 인증서의 IP SAN 은 만들 때(make-hub-tls) 이 PC 의 주소다. 주소가 바뀌면(DHCP · 다른 망) 다른 PC 가 새 주소로 붙을 때 TLS 이름
// 검사에서 거절되는데 그동안 아무 데도 안 나왔다(기동 줄은 SAN 을 찍기만 · 설치 내비게이터는 SAN 의 첫 주소로 옛 주소 줄을 냈다).
// 볼 주소 = 받는 주소(HUB_HOST)가 IP 면 그것 · 모든 주소(0.0.0.0 · ::)면 **기본 경로의 주소**(UDP connect — 패킷을 보내지 않는다 ·
// 부팅마다 바뀌는 가상 어댑터(WSL · Hyper-V)는 고르지 않는다) · 루프백이면 보지 않는다(이 PC 만 — 클라이언트는 127.0.0.1) ·
// 이름(hub.lan)이면 보지 않는다(DNS SAN 은 이름 제한이 지킨다). 기동 경고(code=tls.san_missing) · 10분마다 다시(src/index.ts) ·
// REST /health 의 tls_san {address, in_san}(설치 내비게이터 14 · 15 가 읽는다 — 내비게이터는 다시 재지 않는다).

/** 경로만 고르는 과녁 — TEST-NET-1(RFC 5737) · UDP connect 는 아무것도 보내지 않는다 · scripts/make-hub-tls.ts 도 같은 과녁으로 잰다 */
export const ROUTE_PROBE = '192.0.2.1';
/** 다시 재는 간격(src/index.ts) */
export const TLS_SAN_RECHECK_MS = 10 * 60_000;

/** SAN 의 IP 들(쓴 차례대로) */
export function sanIps(subjectAltName: string): string[] {
  return [...subjectAltName.matchAll(/IP Address:([0-9A-Fa-f:.]+)/g)].map((m) => m[1]);
}

/**
 * Order of the IP addresses in a new server certificate (scripts/make-hub-tls.ts). The revocation-list URLs follow the same order, and
 * Windows curl (Schannel) tries them from the first one, so the default-route address (the LAN address other PCs use) goes first, then
 * the rest of this PC's addresses in the order they were listed, then --ip, and 127.0.0.1 last. A route that is not one of this PC's
 * addresses (not measured, another network) is not added. 12-13: Windows listed a WireGuard adapter before Wi-Fi, so the tunnel address
 * came first and a new Windows client on the LAN would ask an address it cannot reach first.
 */
export function orderSanIps(local: string[], extra: string[], route: string | null): string[] {
  const ips = new Set<string>();
  if (route && local.includes(route)) ips.add(route);
  for (const ip of [...local, ...extra]) if (ip !== '127.0.0.1') ips.add(ip);
  ips.add('127.0.0.1');
  return [...ips];
}

/** 이 PC 가 밖으로 나갈 때의 주소(기본 경로) — 경로가 없거나 실패 · 시간 초과면 null(지어내지 않는다) */
export function routeAddress(timeoutMs = 2000): Promise<string | null> {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        s.close();
      } catch {
        /* 이미 닫힘 */
      }
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    s.on('error', () => finish(null));
    try {
      s.connect(9, ROUTE_PROBE, () => {
        try {
          const a = s.address().address;
          finish(a && !isAnyHost(a) ? a : null);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}


export interface TlsSan {
  /** 다른 PC 가 붙을 이 PC 의 주소 */
  address: string;
  /** 서버 인증서 SAN 에 그 주소가 있나 */
  in_san: boolean;
}

/** 판정(순수) — 보지 않는 경우(루프백 · 이름 · 주소 모름)는 null */
export function tlsSanCheck(subjectAltName: string, bindHost: string, route: string | null): TlsSan | null {
  // 루프백 받기(127.x · ::1)는 address 가 루프백이 되어 · localhost 는 IP 가 아니어서 아래에서 빠진다
  const address = isAnyHost(bindHost) ? route : bindHost.trim();
  if (!address || isIP(address) === 0 || isLoopbackHost(address)) return null;
  return { address, in_san: sanIps(subjectAltName).includes(address) };
}

/** 경고 줄 — SAN 에 없을 때만(있으면 null) */
export function tlsSanWarning(c: TlsSan | null, subjectAltName: string): string | null {
  if (!c || c.in_san) return null;
  const lan = sanIps(subjectAltName).filter((ip) => !isLoopbackHost(ip));
  return (
    `[TLS] ⚠️ 이 PC 의 주소 ${c.address} 가 서버 인증서(${TLS_CERT_FILE}) SAN 에 없다(SAN 의 LAN 주소 = ${lan.join(' · ') || '없음'}) — ` +
    `다른 PC 가 https://${c.address} 로 붙으면 TLS 이름 검사에서 거절된다(주소가 바뀌었나 — DHCP · 다른 망) → ${RENEW_SERVER}`
  );
}

let sanNow: TlsSan | null = null;
let sanWarned: string | null = null;

/**
 * 다시 잰다 — 기동 때 · TLS_SAN_RECHECK_MS 마다(src/index.ts). 돌려주는 것 = 새로 빠진 주소의 경고 줄(같은 주소면 한 번만 ·
 * 다시 들어왔다 빠지면 또) · 없으면 null. 던지지 않는다(경로를 못 재면 tls_san 을 비운다).
 */
export async function refreshTlsSan(
  t: Pick<HubTls, 'subjectAltName'> | null,
  bindHost: string,
  probe: () => Promise<string | null> = routeAddress,
): Promise<string | null> {
  if (!t || isLoopbackHost(bindHost)) {
    sanNow = null;
    return null;
  }
  const route = isAnyHost(bindHost) ? await probe().catch(() => null) : null;
  sanNow = tlsSanCheck(t.subjectAltName, bindHost, route);
  const w = tlsSanWarning(sanNow, t.subjectAltName);
  if (!w || !sanNow) {
    sanWarned = null;
    return null;
  }
  if (sanWarned === sanNow.address) return null;
  sanWarned = sanNow.address;
  return w;
}

/** REST /health 의 tls_san — 마지막으로 잰 값(없으면 null — 칸을 싣지 않는다) */
export function currentTlsSan(): TlsSan | null {
  return sanNow;
}

/** 시험 전용 — 잰 값 · 경고 기억을 지운다 */
export function resetTlsSanForTest(): void {
  sanNow = null;
  sanWarned = null;
}
