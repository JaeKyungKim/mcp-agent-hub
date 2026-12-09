// 요청 Host 검사 — DNS rebinding 막기(2026-10-30 · 소유자 "루프백 검사").
//
// 왜: 허브는 인증이 없다. 브라우저에서 연 남의 웹페이지가 자기 이름(evil.example)을 127.0.0.1 로 다시 풀리게 하면(DNS rebinding)
//     브라우저는 그것을 같은 출처로 보고 허브(4000 · 4001)에 요청을 보내 응답까지 읽는다 — 메시지 · 리포트를 읽고 `/mcp` 로 툴까지
//     부른다. 그때 Host 헤더는 공격자의 이름이다. MCP SDK 의 createMcpExpressApp 은 루프백이면 Host 검사를 붙이지만, 허브는 본문
//     한도 때문에 express 를 직접 구성해(src/index.ts) 그 검사가 없었다.
// 언제: **평문(HTTP)으로 받을 때만** 본다 — HTTPS 면 브라우저가 인증서 이름(localhost · IP · 허브 이름)이 안 맞아 연결을 끊는다.
//       대시보드(vite 5173)와 같은 판단이다(vite 는 https 면 Host 검사를 건너뛰고, 평문이면 IP · localhost 를 통과시킨다).
//       → 허브 PC 라이브(HTTPS · 0.0.0.0)는 그대로다. init.sh 기본(평문 · 127.0.0.1) 설치가 이 검사를 받는다.
// 통과: Host 없음(브라우저가 아니다) · IP 그대로(v4 · [v6]) · localhost · *.localhost · 이 PC 이름(os.hostname) · 받는 주소가 이름이면
//       그 이름 · `HUB_ALLOWED_HOSTS`(쉼표 · `.lan` 처럼 점으로 시작하면 그 아래 이름 전부) — 포트 · 대소문자 · 끝 점은 보지 않는다.
//       IP 를 늘 통과시키는 까닭: DNS rebinding 은 공격자의 **이름**으로만 된다(IP 로 연 페이지는 그 IP 의 페이지다).
// 막으면 403 · 경고 한 줄(`code=hub.host_rejected`) · 응답에 받은 Host 를 되싣지 않는다.
// ⛔ 4000(src/index.ts) · 4001(src/api/index.ts)이 이 한 곳을 쓴다 — 자리마다 다시 짜지 마라(test/host-check.test.ts 가 본다).
import net from 'node:net';
import os from 'node:os';

/** 평문 허브가 Host 로 받는 이름(IP · localhost 는 늘 통과라 여기 없다) */
export type HostPolicy = { names: ReadonlySet<string>; suffixes: readonly string[] };

const norm = (s: string) => s.trim().toLowerCase().replace(/\.$/, '');

/** 이 허브가 Host 를 보나 — 평문이면 받는 이름들 · HTTPS 면 null(보지 않는다) */
export function hostPolicy(opts: {
  tls: boolean;
  bindHost: string;
  env?: NodeJS.ProcessEnv;
  hostname?: string;
}): HostPolicy | null {
  if (opts.tls) return null;
  const names = new Set<string>();
  const suffixes: string[] = [];
  // Host 헤더와 같은 해석기로 읽는다(포트까지 적어도 이름만 · [v6]:포트) — IP(0.0.0.0 포함)는 늘 통과라 안 담고, 이름이 아닌 것은 버린다
  const add = (raw: string) => {
    const t = raw.trim();
    if (!t || net.isIP(t)) return;
    const p = parseHostHeader(t);
    if (!p || p.kind === 'ip') return;
    if (p.name.startsWith('.')) suffixes.push(p.name);
    else names.add(p.name);
  };
  add(opts.hostname ?? os.hostname());
  add(opts.bindHost);
  for (const h of (opts.env ?? process.env).HUB_ALLOWED_HOSTS?.split(',') ?? []) add(h);
  return { names, suffixes };
}

/** Host 헤더 → IP 인가 · 이름(포트 뺌)인가 · 모양이 틀렸나(null) */
export function parseHostHeader(header: string): { kind: 'ip' } | { kind: 'name'; name: string } | null {
  const t = header.trim();
  if (t.startsWith('[')) {
    const end = t.indexOf(']');
    if (end < 0 || !/^(:\d{1,5})?$/.test(t.slice(end + 1))) return null;
    return net.isIP(t.slice(1, end)) === 6 ? { kind: 'ip' } : null;
  }
  const m = /^([^:]+)(?::\d{1,5})?$/.exec(t);
  if (!m) return null;
  const name = norm(m[1]);
  if (net.isIP(name) === 4) return { kind: 'ip' };
  // Windows 컴퓨터 이름은 밑줄을 쓴다(예: office_pc) — 그 밖의 글자(공백 · $ · 따옴표 …)가 든 것은 이름이 아니다
  return /^[a-z0-9_.-]+$/.test(name) ? { kind: 'name', name } : null;
}

/** 이 Host 로 온 요청을 받나 — 정책이 없으면(HTTPS) 늘 받는다 */
export function hostAllowed(header: string | undefined, policy: HostPolicy | null): boolean {
  if (!policy || header === undefined) return true;
  const p = parseHostHeader(header);
  if (!p) return false;
  if (p.kind === 'ip') return true;
  const n = p.name;
  if (n === 'localhost' || n.endsWith('.localhost')) return true;
  if (policy.names.has(n)) return true;
  return policy.suffixes.some((s) => n.endsWith(s) || n === s.slice(1));
}

/** 기동 줄 — 무엇을 받는지 */
export function describeHostPolicy(policy: HostPolicy | null): string {
  if (!policy) return 'HTTPS 라 보지 않는다(브라우저가 인증서 이름으로 막는다)';
  const extra = [...policy.names, ...policy.suffixes.map((s) => `*${s}`)];
  return `평문이라 본다 — IP · localhost${extra.length ? ` · ${extra.join(' · ')}` : ''} 만 받는다(더 받을 이름 = HUB_ALLOWED_HOSTS)`;
}

/** 경고 줄에 싣는 Host — 따옴표로 감싸고 길이를 자른다(제어 문자가 로그 줄을 깨지 않게) */
export const hostForLog = (header: string | undefined) => JSON.stringify((header ?? '').slice(0, 80));

/** 막을 때 응답 문구 — 받은 Host 를 되싣지 않는다 */
export const HOST_REJECTED_MESSAGE =
  '허브가 이 Host 이름으로 온 요청을 받지 않는다 — 평문 허브는 IP · localhost · 이 PC 이름만 받는다(DNS rebinding 막기 · src/util/host-check.ts). 다른 이름으로 붙으려면 허브 env HUB_ALLOWED_HOSTS 에 넣는다';
