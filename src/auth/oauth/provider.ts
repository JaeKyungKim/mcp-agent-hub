// 2a-1 OAuth provider — SDK 1.32.2 의 authorize · token · register · revoke 핸들러가 부르는 우리 쪽(docs/DESIGN-auth-2a-1.md 4 절 · P1).
//
// SDK 가 하는 것: 매개변수 해석 · client_id · redirect_uri 일치(루프백끼리는 포트를 푼다) · S256 비교 · IP 단위 속도 제한.
// 여기서 하는 것(SDK 가 안 한다 — 조사): 코드 한 번 · 60초 · 그 클라이언트 · redirect_uri · resource 재대조 · 공개 클라이언트만(P6) ·
//   redirect_uri 꼴(claude:// · 루프백 http) · 가족 · 회전 · **10초 유예**(같은 refresh 가 10초 안에 다시 = 같은 새 쌍 · P5 · 메모리) ·
//   재사용 = 가족 끝 + 경고 · 계정이 다시 정하기 상태면 거절.
// 요청 주소 · issuer 원점은 SDK 가 provider 에 넘기지 않는다 → 라우터가 AsyncLocalStorage(oauthCtx)에 담아 둔다.
// 승인 화면(로그인 · 새 브라우저 번호 · 허용)은 renderApproval — 라우터가 approve.ts 의 넘김 화면을 끼운다(③ · 시험은 훅).
// ⛔ 토큰 · 코드 원문을 로그 · 기록에 싣지 않는다 · invalid_grant 는 확실할 때만(그 머신의 토큰이 지워진다 — I2).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response } from 'express';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTargetError,
  InvalidTokenError,
  TemporarilyUnavailableError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { recordAuthEvent, userById } from '../users';
import { notifyAuthChanged } from '../auth-changes';
import { clientLabel, noticeText, raiseNotice } from '../notices';
import { createPending, peekCode, takeCode, type PendingAuth } from './pending';
import { secretHash } from './secret';
import {
  clientRedirectUris,
  endFamily,
  familyOfToken,
  getClient,
  rotateRefresh,
  saveClient,
  startFamily,
  verifyAccess,
  type OAuthClient,
  type TokenPair,
} from './store';

/** 라우터가 요청마다 담는 것 — SDK 핸들러를 지나 provider 까지 */
export interface OAuthReqCtx {
  ip: string;
  ua: string | null;
  /** issuer = 이 요청이 온 원점(https://<Host>) — 메타 · resource 대조 */
  origin: string;
}
export const oauthCtx = new AsyncLocalStorage<OAuthReqCtx>();

export const GRACE_MS = 10 * 1000;
const GRACE_MAX = 500;

/** 승인 화면을 그리는 자리 — 라우터가 approve.ts approvalBounce 를 끼운다 */
export type RenderApproval = (p: PendingAuth, req: Request, res: Response) => void;

const clientRef = (id: string) => id.slice(0, 8);
const oneLine = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/[\r\n\t]+/g, ' ').slice(0, n) : '');

/** resource 가 이 허브의 /mcp 인가 — 원점(scheme + host + port)이 같고 경로가 /mcp(끝 슬래시 하나 무시 · I7) */
export function resourceOk(resource: URL | string | undefined, origin: string): boolean {
  if (resource === undefined) return true;
  let u: URL;
  try {
    u = typeof resource === 'string' ? new URL(resource) : resource;
  } catch {
    return false;
  }
  if (u.hash || u.search || u.username || u.password) return false;
  const path = u.pathname.replace(/\/$/, '');
  return u.origin === new URL(origin).origin && path === '/mcp';
}

function toClientInfo(c: OAuthClient): OAuthClientInformationFull {
  return {
    client_id: c.clientId,
    ...(c.clientName ? { client_name: c.clientName } : {}),
    redirect_uris: clientRedirectUris(c),
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_id_issued_at: Math.floor(Date.parse(c.createdAt) / 1000),
  };
}

export const hubClientsStore: OAuthRegisteredClientsStore = {
  getClient(clientId: string) {
    const c = getClient(clientId);
    return c ? toClientInfo(c) : undefined;
  },
  registerClient(info) {
    const ctx = oauthCtx.getStore();
    if (info.token_endpoint_auth_method !== 'none')
      throw new InvalidClientMetadataError('공개 클라이언트만 받는다 — token_endpoint_auth_method 는 none(PKCE)');
    const clientId = (info as { client_id?: string }).client_id;
    if (!clientId) throw new InvalidClientMetadataError('client_id 를 만들지 못했다');
    const row = saveClient({ clientId, clientName: oneLine(info.client_name, 200) || null, redirectUris: info.redirect_uris, ip: ctx?.ip ?? null });
    if (!row) throw new InvalidClientMetadataError('redirect_uri 는 claude:// · http://localhost · http://127.0.0.1 · http://[::1] 꼴만 받는다');
    log(EV.auth.oauthClientRegistered, { client: clientRef(row.clientId), kind: row.kind, name: oneLine(row.clientName, 60), ip: ctx?.ip ?? '?' });
    return toClientInfo(row);
  },
};

function tokensOf(p: TokenPair, now: number): OAuthTokens {
  return {
    access_token: p.access,
    token_type: 'Bearer',
    expires_in: Math.max(1, Math.round((Date.parse(p.accessExpiresAt) - now) / 1000)),
    refresh_token: p.refresh,
  };
}

export interface HubProviderOptions {
  renderApproval?: RenderApproval;
  /** 가족이 끝났을 때(재사용 · 회수) — ④ 커밋이 그 가족의 MCP 세션 · 스트림을 닫는다 */
  onFamilyEnded?: (familyId: string, reason: string) => void;
  now?: () => number;
}

export class HubOAuthProvider implements OAuthServerProvider {
  readonly skipLocalPkceValidation = false;
  private readonly grace = new Map<string, { clientId: string; pair: TokenPair; at: number }>();
  private readonly render: RenderApproval;
  private readonly onEnded: (familyId: string, reason: string) => void;
  private readonly now: () => number;

  constructor(o: HubProviderOptions & { renderApproval: RenderApproval }) {
    this.render = o.renderApproval;
    this.onEnded = o.onFamilyEnded ?? (() => {});
    this.now = o.now ?? Date.now;
  }

  get clientsStore(): OAuthRegisteredClientsStore {
    return hubClientsStore;
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const req = res.req as Request;
    const ctx = oauthCtx.getStore();
    if (!ctx || !resourceOk(params.resource, ctx.origin)) throw new InvalidTargetError('resource 는 이 허브의 /mcp 주소여야 한다');
    const row = getClient(client.client_id);
    const p = createPending(
      {
        clientId: client.client_id,
        clientName: row?.clientName ?? null,
        clientKind: row?.kind ?? 'other',
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        ...(params.state !== undefined ? { state: params.state } : {}),
        ...(params.resource ? { resource: params.resource.href } : {}),
        scopes: params.scopes ?? [],
        ip: ctx.ip,
        ua: ctx.ua,
      },
      this.now(),
    );
    if (!p) throw new TemporarilyUnavailableError('승인을 기다리는 요청이 너무 많다 — 잠시 뒤 다시');
    this.render(p, req, res);
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    const g = peekCode(code, client.client_id, this.now());
    if (!g) throw this.reject('code_unknown', client.client_id, new InvalidGrantError('코드가 없거나 끝났다(한 번 · 60초)'));
    return g.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    const now = this.now();
    const ctx = oauthCtx.getStore();
    const g = takeCode(code, client.client_id, now);
    if (!g) throw this.reject('code_unknown', client.client_id, new InvalidGrantError('코드가 없거나 끝났다(한 번 · 60초)'));
    if (redirectUri !== undefined && redirectUri !== g.redirectUri)
      throw this.reject('redirect_mismatch', client.client_id, new InvalidGrantError('redirect_uri 가 승인 때와 다르다'));
    if (resource && ((g.resource && resource.href !== g.resource) || !ctx || !resourceOk(resource, ctx.origin)))
      throw this.reject('resource_mismatch', client.client_id, new InvalidTargetError('resource 가 승인 때와 다르다'));
    const user = userById(g.userId);
    if (!user || user.state !== 'active') throw this.reject('user_inactive', client.client_id, new InvalidGrantError('계정이 바뀌었다 — 다시 로그인'));
    const ip = ctx?.ip ?? g.ip;
    const { family, pair } = startFamily({ userId: g.userId, clientId: client.client_id, deviceId: g.deviceId, ip }, new Date(now));
    recordAuthEvent({ kind: 'oauth_login', userId: g.userId, ip, ua: ctx?.ua ?? null, detail: `${family.id} client=${clientRef(client.client_id)}` }, new Date(now));
    log(EV.auth.oauthLogin, { family: family.id, client: clientRef(client.client_id), ip });
    notifyAuthChanged();
    return tokensOf(pair, now);
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, _scopes?: string[], resource?: URL): Promise<OAuthTokens> {
    const now = this.now();
    const ctx = oauthCtx.getStore();
    if (resource && (!ctx || !resourceOk(resource, ctx.origin)))
      throw this.reject('resource_mismatch', client.client_id, new InvalidTargetError('resource 는 이 허브의 /mcp 주소여야 한다'));
    const key = secretHash(refreshToken);
    const cached = this.grace.get(key);
    if (cached && cached.clientId === client.client_id && now - cached.at < GRACE_MS) return tokensOf(cached.pair, now);
    const ip = ctx?.ip ?? null;
    const r = rotateRefresh(refreshToken, client.client_id, ip, new Date(now));
    if (r.kind === 'ok') {
      this.remember(key, client.client_id, r.pair, now);
      return tokensOf(r.pair, now);
    }
    if (r.kind === 'reused') {
      recordAuthEvent({ kind: 'oauth_refresh_reuse', userId: r.family.userId, ip, ua: ctx?.ua ?? null, detail: `${r.family.id} client=${clientRef(client.client_id)}` }, new Date(now));
      log(EV.auth.oauthRefreshReuse, { family: r.family.id, client: clientRef(client.client_id), ip: ip ?? '?' });
      // 경고판 · 에이전트 경유 알림(2a-2 ⑤ · 9-2 표 넷째 줄) — 대상 = 그 클라이언트(그 머신) · 풀림 없음(사람이 확인)
      raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: client.client_id }, text: noticeText.reuse(clientLabel(client.client_id)) }, new Date(now));
      this.onEnded(r.family.id, 'reuse');
      notifyAuthChanged();
      throw new InvalidGrantError('refresh 를 다시 썼다 — 그 로그인을 끝냈다(다시 로그인)');
    }
    if (r.kind === 'ended') throw this.reject('login_ended', client.client_id, new InvalidGrantError('로그인이 끝났다 — 다시 로그인'));
    throw this.reject('refresh_unknown', client.client_id, new InvalidGrantError('refresh 를 모른다'));
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const v = verifyAccess(token, new Date(this.now()));
    if (!v.ok) throw new InvalidTokenError(v.reason === 'expired' ? 'access 가 끝났다' : v.reason === 'family_ended' ? '로그인이 끝났다' : '모르는 토큰');
    return {
      token,
      clientId: v.family.clientId,
      scopes: [],
      expiresAt: Math.floor(Date.parse(v.expiresAt) / 1000),
      extra: { familyId: v.family.id, userId: v.family.userId },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: { token: string; token_type_hint?: string }): Promise<void> {
    const f = familyOfToken(request.token);
    if (!f || f.clientId !== client.client_id) return; // 모르는 토큰 = 아무것도 안 한다(RFC 7009)
    if (endFamily(f.id, 'client_revoked', new Date(this.now()))) {
      const ctx = oauthCtx.getStore();
      recordAuthEvent({ kind: 'oauth_revoked', userId: f.userId, ip: ctx?.ip ?? null, ua: ctx?.ua ?? null, detail: `${f.id} client=${clientRef(client.client_id)} by=client` });
      this.onEnded(f.id, 'client_revoked');
      notifyAuthChanged();
    }
  }

  private remember(key: string, clientId: string, pair: TokenPair, now: number): void {
    for (const [k, v] of this.grace) if (now - v.at >= GRACE_MS) this.grace.delete(k);
    if (this.grace.size >= GRACE_MAX) this.grace.delete(this.grace.keys().next().value as string);
    this.grace.set(key, { clientId, pair, at: now });
  }

  private reject<E extends Error>(reason: string, clientId: string, e: E): E {
    log(EV.auth.oauthGrantRejected, { reason, client: clientRef(clientId), ip: oauthCtx.getStore()?.ip ?? '?' }, { group: oauthCtx.getStore()?.ip ?? '?' });
    return e;
  }
}
