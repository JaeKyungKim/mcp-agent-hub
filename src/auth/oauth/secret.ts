// 2a-1 비밀 도우미 — 토큰 · 쿠키 · id 만들기와 해시(docs/DESIGN-auth-2a-1.md 10 절).
//
// 원문은 응답에 한 번뿐 · 허브는 sha256 만 둔다(1단계 hub_sessions 와 같다). 로그 · 화면은 해시 앞 8자(hashRef)만.
// 접두사 — 사람이 알아보고 유출 탐지기(비밀 꼴 검사)가 잡게: access `hubat_` · refresh `hubrt_` · 기기 토큰 `hubdev_` ·
// 스크립트 토큰 `hubst_` · 그 받는 표 `hubsp_`(2a-2 · docs/DESIGN-auth-2a-2.md 5 절).
// 쿠키(대시보드 · 승인된 브라우저)는 접두사 없이(1단계 쿠키와 같은 꼴).
import { createHash, randomBytes } from 'node:crypto';

export const PREFIX = { access: 'hubat_', refresh: 'hubrt_', device: 'hubdev_', script: 'hubst_', pickup: 'hubsp_' } as const;

/** 32바이트 난수 base64url(+ 접두사) */
export function newSecret(prefix = ''): string {
  return prefix + randomBytes(32).toString('base64url');
}

export const secretHash = (s: string): string => createHash('sha256').update(s).digest('hex');

/** 기록 · 화면에서 비밀을 가르는 짧은 이름 — 해시 앞 8자(원문 · 해시 전체는 찍지 않는다 · I13) */
export const hashRef = (hash: string): string => hash.slice(0, 8);

/** 'fam_' + 16 hex 같은 표 id */
export const newId = (prefix: string, bytes = 8): string => prefix + randomBytes(bytes).toString('hex');

/** 그 접두사의 토큰 꼴인가 — 길이까지(접두사 + 43자 base64url) · 아니면 표를 보지 않는다 */
export function hasShape(token: unknown, prefix: string): token is string {
  return typeof token === 'string' && token.length === prefix.length + 43 && token.startsWith(prefix) && /^[A-Za-z0-9_-]+$/.test(token.slice(prefix.length));
}
