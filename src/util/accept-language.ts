// 서버가 내는 웹 화면의 언어 — 요청의 Accept-Language 로 고른다(다국어 기획 #2374 04 · 1단계 · 소유자 11-13 "권고대로").
//
// 규칙(pickLang):
//   · 머리가 없거나 비었거나 `*` 뿐이면 한국어 — 기본(D1 · 지금 사용자에겐 아무것도 안 바뀐다). curl · 스크립트 · MCP 클라이언트(undici 는 `*` 를 보낸다)가 여기.
//   · 한국어(ko · ko-KR …)가 영어(en · en-US …)보다 q 가 높거나, 같은 q 에서 먼저 오면 한국어 · 아니면 영어.
//   · 한국어도 영어도 없고 다른 언어만 있으면(fr · ja …) 영어 — 대시보드의 "ko 로 시작하면 한국어 · 아니면 영어"와 같은 결.
//   · `*` 는 적히지 않은 언어 모두 — 한국어 · 영어 어느 쪽도 따로 적히지 않으면 그 q 로 둘 다 받는다(같으면 기본 = 한국어).
//   · q=0 = "받지 않음" · 꼴이 틀린 q 는 1 로 본다(관대하게 — 화면 언어일 뿐이다).
// 2단계(11-14): 머리가 없거나 고를 것이 없을 때(빈 값 · `*` 뿐)의 기본 = 허브 언어(HUB_LANG · src/i18n/lang.ts — 없으면 한국어) —
//   스크립트 · curl · MCP 클라이언트가 받는 REST 글이 허브 언어를 따른다. 브라우저는 늘 머리를 보내므로 화면은 그대로 브라우저(대시보드 = 고른 언어).
// 이 글을 쓰는 응답은 `Vary: Accept-Language`(LANG_VARY) — 캐시가 있으면 언어마다 따로.
// hub-ui(vite preview 의 평문 안내 · preview-dual-port.ts)도 이 파일을 쓴다 — 바꾸면 hub-ui 를 다시 띄워야 실린다.

import { hubLang } from '../i18n/lang';

export type PageLang = 'ko' | 'en';

/** 응답 머리 — 언어가 요청 머리에 따라 갈린다 */
export const LANG_VARY = { vary: 'Accept-Language' } as const;

interface Range {
  tag: string;
  q: number;
  at: number;
}

function parse(header: string): Range[] {
  const out: Range[] = [];
  header.split(',').forEach((part, at) => {
    const [rawTag, ...params] = part.split(';');
    const tag = rawTag.trim().toLowerCase();
    if (!tag || !/^(\*|[a-z]{1,8}(-[a-z0-9]{1,8})*)$/.test(tag)) return;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
      if (m) {
        const v = Number(m[1]);
        q = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
      }
    }
    out.push({ tag, q, at });
  });
  return out;
}

/** 그 언어(ko · en)에 맞는 범위 중 가장 높은 q(같으면 앞) — 따로 적힌 것이 없으면 `*` */
function best(ranges: Range[], lang: PageLang): Range | null {
  const own = ranges.filter((r) => r.tag === lang || r.tag.startsWith(`${lang}-`));
  const pool = own.length > 0 ? own : ranges.filter((r) => r.tag === '*');
  let b: Range | null = null;
  for (const r of pool) if (!b || r.q > b.q || (r.q === b.q && r.at < b.at)) b = r;
  return b && b.q > 0 ? b : null;
}

/** Accept-Language → 'ko' | 'en'(머리 꼴은 위 규칙) · 고를 것이 없으면 fallback(기본 = 허브 언어) */
export function pickLang(header: string | string[] | undefined, fallback: PageLang = hubLang()): PageLang {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  const ranges = parse(raw);
  if (ranges.length === 0) return fallback;
  const ko = best(ranges, 'ko');
  const en = best(ranges, 'en');
  if (!ko && !en) return ranges.some((r) => r.q > 0 && r.tag !== '*') ? 'en' : fallback;
  if (!en) return 'ko';
  if (!ko) return 'en';
  if (ko.q !== en.q) return ko.q > en.q ? 'ko' : 'en';
  // 둘 다 `*` 하나에서 왔으면(따로 적힌 언어 없음 — MCP 클라이언트의 `*`) 기본
  if (en === ko) return fallback;
  return en.at < ko.at ? 'en' : 'ko';
}
