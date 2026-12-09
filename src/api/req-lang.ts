// REST 요청의 글 언어 — Accept-Language(src/util/accept-language.ts pickLang) · 머리가 없거나 고를 것이 없으면 허브 언어(HUB_LANG)
// (다국어 2단계 · 리포트 #2374 · docs/claude/i18n.md). 대시보드는 고른 화면 언어를 이 머리로 보낸다(hub-ui authClient 의 axios 처리) ·
// 브라우저가 연 화면은 브라우저 언어 · curl · 스크립트(머리 없음)는 허브 언어.
// 쓰는 곳 = 언어 범위 훅(./index.ts — tr 이 이 언어를 고른다) · 변경 토큰(./change-token.ts — 언어가 다르면 태그도) · /tools(./routes/misc.ts).
import type { FastifyRequest } from 'fastify';

import { pickLang, type PageLang } from '../util/accept-language';

export function requestLang(req: Pick<FastifyRequest, 'headers'>): PageLang {
  return pickLang(req.headers['accept-language']);
}
