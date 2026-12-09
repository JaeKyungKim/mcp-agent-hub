// 접속 기기 탭 — 서버 응답 모양(src/mcp/live-devices.ts 의 camelCase 뷰)과 표시 규칙. 순수 함수만(그리기는 DevicesPage.tsx).
// ⚠️ 키 이름은 서버 인터페이스와 짝이다 — test/devices-view.test.tsx 가 서버 소스를 텍스트로 읽어 대조한다(BE 를 import 하면 DB 가 열린다).
// ⛔ 신원 판정이 아니다 — 에이전트 ID · 노트북 이름은 자기신고 · 주소는 기기가 아닐 수 있다. 화면 문구도 그렇게(NOTE).
// 글 = 사전(i18n/ko/devices.ts address) — 함수 안에서 부를 때마다 지금 언어.
import { liveTable, t } from '../../i18n';

export type ClientKind = 'code_tab' | 'cli' | 'mcp_remote' | 'script';

export interface SessionView {
  ref: string;
  startedAt: string;
  lastReqAt: string;
  reqCount: number;
  openStreams: number;
  agentId: string | null;
  /** 인증 갈래(2a-1 ④ — none · oauth · device · ops · 2a-2 ② script) — authView.ts authBadge */
  auth: string;
}

export interface ClientView {
  kind: ClientKind;
  name: string;
  versions: string[];
  open: number;
  streams: number;
  sessionsSinceBoot: number;
  lastSeenAt: string;
  agents: string[];
  sessions: SessionView[];
}

export interface DeviceView {
  ip: string;
  hubPc: boolean;
  loopback: boolean;
  laptops: string[];
  open: number;
  streams: number;
  lastSeenAt: string;
  clients: ClientView[];
}

export interface DevicesResponse {
  bootedAt: string;
  totals: { openSessions: number; liveAddresses: number; seenAddresses: number };
  devices: DeviceView[];
}

/** 머리의 안내 셋(11-09 개편 — 칩으로) · 읽을 때마다 지금 언어(liveTable — 배열 꼴 그대로: map · join · [i]) */
export const NOTES = liveTable((d) => [d.devices.address.noteBoot, d.devices.address.noteSelf, d.devices.address.noteAddr]);
/** 셋을 한 줄로 — 부를 때의 언어(상수 글 → 함수 · 다국어 1단계) */
export const NOTE = (): string => NOTES.join(' · ');

/** 클라이언트 줄 이름 — Code 탭 2.1.309 · CLI · 데스크톱 채팅(mcp-remote) · mcp-remote · 이름 · 스크립트 이름 */
export function clientLabel(c: Pick<ClientView, 'kind' | 'name' | 'versions'>): string {
  const v = versionsText(c.versions);
  const L = t().devices.address;
  switch (c.kind) {
    case 'code_tab':
      return L.codeTabLabel(v ? ` ${v}` : '');
    case 'cli':
      return `CLI${v ? ` ${v}` : ''}`;
    case 'mcp_remote':
      return c.name === 'claude-ai' ? L.desktopChatLabel : `mcp-remote · ${c.name}`;
    default:
      return L.scriptLabel(c.name);
  }
}

/** 클라이언트 칸 두 줄(11-09 개편) — 큰 글 = 무엇 · 작은 글 = 판(스크립트 · mcp-remote 는 그 갈래) */
export function clientParts(c: Pick<ClientView, 'kind' | 'name' | 'versions'>): { title: string; sub: string | null } {
  const v = versionsText(c.versions) || null;
  const L = t().devices.address;
  switch (c.kind) {
    case 'code_tab':
      return { title: L.codeTab, sub: v };
    case 'cli':
      return { title: 'CLI', sub: v };
    case 'mcp_remote':
      return { title: c.name === 'claude-ai' ? L.desktopChat : c.name, sub: 'mcp-remote' };
    default:
      return { title: c.name, sub: L.script };
  }
}

/** 판 — 하나면 그대로 · 여럿이면 가장 높은 판 + 외 N */
export function versionsText(versions: string[]): string {
  if (versions.length <= 1) return versions[0] ?? '';
  const sorted = [...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return t().devices.address.andMore(sorted[0], sorted.length - 1);
}

/** 결속 에이전트 — 없으면 "아직 모름"(세션이 아직 툴을 안 불렀다) */
export function agentsText(agents: string[], open: number): string {
  const L = t().devices.address;
  if (agents.length === 0) return open > 0 ? L.unknownYet : '—';
  return agents.length === 1 ? agents[0] : L.andMore(agents[0], agents.length - 1);
}

/** 열린 수 · 듣는 스트림 */
export function openText(c: Pick<ClientView, 'open' | 'streams'>): string {
  const L = t().devices.address;
  return c.streams > 0 ? L.openListen(c.open, c.streams) : L.openOnly(c.open);
}

/** 카드 머리의 경고 — 한 주소에서 노트북 이름이 여럿이면 그 뒤에 기기가 여럿일 수 있다(NAT · 11-03 .115) */
export function addressWarning(d: Pick<DeviceView, 'laptops'>): string | null {
  return d.laptops.length > 1 ? t().devices.address.multiLaptops : null;
}

/** 루프백(허브 PC 운영 스크립트)은 맨 아래 접는 칸으로 */
export function splitLoopback(devices: DeviceView[]): { main: DeviceView[]; loopback: DeviceView[] } {
  return { main: devices.filter((d) => !d.loopback), loopback: devices.filter((d) => d.loopback) };
}

/** 비었을 때 문구 */
export function emptyText(bootedAtLocal: string): string {
  return t().devices.address.empty(bootedAtLocal);
}
