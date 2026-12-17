// 허브 문서 검색 — **청킹 커널**(순수). DB에 의존하지 않는다.
//
// freshness.ts 선례를 따른다: 판정 로직은 순수 함수로 두고 DB 접근은 호출부에만 둔다.
// 그래야 유닛 테스트가 격리되고, "검사한 규칙"과 "동작하는 규칙"이 갈라지지 않는다.
//
// ── 왜 문서 단위가 아니라 항목 단위인가 ──────────────────────────────────────
// 컨텍스트 값 하나가 86,952자인 것이 실재한다. 통째로 한 문서로 색인하면
//   ① 순위가 무의미해지고(무엇을 검색해도 큰 문서가 이긴다)
//   ② 찾아도 "이 키 어딘가"까지만 알려줘 다시 전체를 읽어야 한다 — 회수 실패가 그대로 남는다.
// 그래서 **경계를 이미 있는 것과 일치시킨다**:
//   · context = `json-view.ts` 의 최상위 항목 = `get_context(paths=[...])` 로 여는 단위
//     → 검색이 돌려준 item 을 그대로 paths 에 붙여넣으면 바로 열린다. 두 경계가 어긋나면
//       "찾았는데 그 주소로는 못 연다"가 되어 회수가 반쪽이 된다.
//   · report  = 최상위 블록 = 사람이 "그 표/그 절"로 기억하는 단위
//
// ⚠️ report 의 item 은 **주소가 아니라 위치 표시**다. 허브에 블록 단위 조회 API 가 없어
//    `get_report(id)` 로 통째로 연다. context 의 item 과 성격이 다르므로 응답에서도 그렇게 읽혀야 한다.

import { parseValue } from '../context/json-view';
import { isHighSurrogate } from '../util/surrogate';

export interface Chunk {
  /** context = 최상위 항목명(paths 문법 그대로) · report = block[i] · 통값이면 '' */
  item: string;
  /** 색인 대상 텍스트 */
  body: string;
}

/**
 * 문서의 **주소** 청크 — 컨텍스트 key · 리포트 name 그 자체.
 *
 * 왜 따로 넣는가(2026-08-13, 배포 후 라이브 검증에서 드러남): 청킹을 "본문을 어떻게 자르나"로만
 * 설계했더니 **문서의 이름이 색인 밖**이었다. 실측으로 컨텍스트 key 는 155개 중 19개, 리포트
 * name 은 148개 중 1개만 우연히 본문에 이름이 있어 도달했고, `tech-taxonomy-data-plan` 은 0건이었다.
 * 그런데 사람이 문서를 기억하는 가장 흔한 방식이 **이름**이다("그 adr060 문서", "dev-status 컨텍스트").
 * 회수가 목적인 도구에서 그 축이 비어 있으면 절반이 막힌 것이다.
 *
 * 구분자는 따로 쪼개지 않는다 — unicode61 이 `-`·`/`·`_` 를 이미 경계로 보므로
 * `patch-context/dev-status` 는 그대로 [patch, context, dev, status] 로 색인된다.
 * item 을 비워 두는 이유: 이 청크의 주소는 "문서 전체"라 paths 로 좁힐 대상이 없다.
 */
const addressChunk = (ref: string): Chunk[] => (ref.trim() ? [{ item: '', body: ref }] : []);

/**
 * 컨텍스트 값 → 청크. 주소 청크 1개 + 항목 청크들.
 *
 * JSON 이면 최상위 항목마다 하나, 아니면 통값 하나. **항목 수 상한을 두지 않는다** —
 * 상한을 두면 꼬리 항목이 색인에서 조용히 빠져 "검색했는데 없다"가 거짓이 된다
 * (buildIndex 의 MAX_INDEX_ITEMS 는 *응답 크기* 때문에 필요한 것이고, 색인은 응답이 아니다).
 * 실측(라이브 155키): 최상위 항목이 가장 많은 값도 항목 수가 세 자리다.
 */
export function chunkContextValue(key: string, value: string): Chunk[] {
  const raw = value ?? '';
  const addr = addressChunk(key);
  const { isJson, data } = parseValue(raw);
  if (!isJson || data === null || typeof data !== 'object') return [...addr, { item: '', body: raw }];

  const entries: [string, unknown][] = Array.isArray(data)
    ? data.map((v, i) => [String(i), v] as [string, unknown])
    : Object.entries(data as Record<string, unknown>);

  // 빈 객체/배열은 통값으로 — 청크가 0개면 그 키는 색인에서 사라진다.
  if (!entries.length) return [...addr, { item: '', body: raw }];

  return [
    ...addr,
    ...entries.map(([name, v]) => ({
      item: name,
      // 항목명도 본문에 넣는다 — 사람이 기억하는 단서가 값이 아니라 **이름**인 경우가 많다
      // (예: "deploy-verify 라는 항목이 있었는데"). 이름이 색인 밖이면 그 질의가 통째로 실패한다.
      body: `${name}\n${typeof v === 'string' ? v : JSON.stringify(v ?? null)}`,
    })),
  ];
}

/**
 * 라벨 키 — 값이 내용이 아니라 **렌더 지시**인 것. 색인에서 뺀다.
 * 이걸 안 빼면 `type` 값(hero·section·table…)이 코퍼스 전체에 수백 번 나와
 * "table" 같은 흔한 낱말 질의가 리포트 전량을 끌고 온다.
 */
const LABEL_KEYS = new Set([
  'type', 'tone', 'kind', 'layout', 'theme', 'template', 'variant', 'align', 'color', 'icon', 'num',
]);

/** 블록 트리에서 **텍스트만** 끌어모은다. 라벨 키의 값은 건너뛴다. */
export function blockText(node: unknown, depth = 0): string[] {
  if (depth > 12) return []; // 병적으로 깊은 입력 방어(블록은 에이전트 입력이다)
  if (node === null || node === undefined) return [];
  if (typeof node === 'string') return node.trim() ? [node] : [];
  if (typeof node === 'number' || typeof node === 'boolean') return [String(node)];
  if (Array.isArray(node)) return node.flatMap((v) => blockText(v, depth + 1));
  if (typeof node !== 'object') return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (LABEL_KEYS.has(k)) continue;
    out.push(...blockText(v, depth + 1));
  }
  return out;
}

// ─── 메시지 · 엔트리(④ · 2026-10-19 · 설계 docs/DESIGN-anchor-requests-1019.md ④) ───────────────
// 메시지는 이름이 없어 주소 청크를 두지 않는다(번호 #id 는 본문들이 서로 인용해 이미 걸린다) · 긴 본문은 글자 상한으로 나눈다
// (한 청크가 크면 순위가 무의미해진다 — 컨텍스트 항목 단위와 같은 까닭) · 엔트리는 칸(summary · decided …)마다 한 청크.

/** 메시지 청크 한 개의 글자 상한 */
export const MESSAGE_CHUNK_CHARS = 4_000;

/** 긴 글을 상한으로 나눈다 — 서로게이트 쌍을 반으로 자르지 않는다 · 하나면 item '' · 여럿이면 `${base}part0`… · 빈 글은 청크 없음 */
export function chunkLongText(text: string, max = MESSAGE_CHUNK_CHARS, base = ''): Chunk[] {
  const s = text ?? '';
  if (!s.trim()) return [];
  if (s.length <= max) return [{ item: base, body: s }];
  const out: Chunk[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(s.length, i + max);
    if (end < s.length && isHighSurrogate(s.charCodeAt(end - 1))) end--;
    out.push({ item: `${base}part${out.length}`, body: s.slice(i, end) });
    i = end;
  }
  return out;
}

/** 메시지 본문 → 청크 */
export function chunkMessage(content: string): Chunk[] {
  return chunkLongText(content);
}

const ENTRY_SECTIONS = ['summary', 'decided', 'pending', 'next_actions', 'pointers'] as const;

/** An item object (src/entries/items.ts) → what it says itself: text · now · ask. A carried item is found in the entry that holds its text. */
function itemText(x: unknown): string {
  const o = x as { text?: unknown; same?: unknown; now?: unknown; ask?: unknown; closes?: unknown } | null;
  const said = [o?.text, o?.now, o?.ask].filter((s): s is string => typeof s === 'string');
  return said.length || o?.same !== undefined || o?.closes !== undefined ? said.join('\n') : JSON.stringify(x);
}

/** 엔트리 → 청크(칸마다 · 배열 JSON 은 줄글로 · 못 읽는 JSON 은 글 그대로) — item = 칸 이름(긴 칸은 `decided:part1` 꼴) */
export function chunkEntry(e: { summary?: string | null; decided?: string | null; pending?: string | null; next_actions?: string | null; pointers?: string | null }): Chunk[] {
  const out: Chunk[] = [];
  for (const k of ENTRY_SECTIONS) {
    const raw = e[k];
    if (raw == null || !String(raw).trim()) continue;
    let text = String(raw);
    if (k !== 'summary') {
      try {
        const v = JSON.parse(text) as unknown;
        text = Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : itemText(x))).filter((s, i) => s || typeof v[i] === 'string').join('\n') : blockText(v).join('\n');
      } catch {
        // 저장 꼴이 우리 가정과 다르면 글 그대로 — 조용히 빼면 그 엔트리는 검색에 영원히 안 나온다
      }
    }
    const parts = chunkLongText(text, MESSAGE_CHUNK_CHARS, `${k}:`);
    out.push(...(parts.length === 1 ? [{ item: k, body: parts[0].body }] : parts));
  }
  return out;
}

/**
 * 리포트(name + title + data JSON) → 청크. data 는 `{meta, blocks}` 로 저장돼 있다.
 * 제목과 **name(주소)** 은 따로 한 청크씩 둔다 — 둘 다 가장 강한 단서인데 본문에 묻히면 순위에서 진다.
 * name 은 `list_reports` 가 보여주는 식별자이자 재등록 키라, 사람이 그것으로 기억하는 일이 잦다.
 */
export function chunkReport(ref: string, title: string, data: string): Chunk[] {
  const chunks: Chunk[] = [...addressChunk(ref)];
  const t = (title ?? '').trim();
  if (t) chunks.push({ item: 'title', body: t });

  let blocks: unknown[] = [];
  try {
    const parsed = JSON.parse(data ?? '');
    if (Array.isArray(parsed)) blocks = parsed;
    else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { blocks?: unknown[] }).blocks))
      blocks = (parsed as { blocks: unknown[] }).blocks;
  } catch {
    // 파싱 불가 = 저장 형식이 우리 가정과 다르다. **통째로라도 색인한다** —
    // 조용히 건너뛰면 그 리포트는 검색에 영원히 안 나오고 아무도 그 사실을 모른다.
    if ((data ?? '').trim()) chunks.push({ item: 'data', body: data });
    return chunks;
  }

  blocks.forEach((b, i) => {
    const body = blockText(b).join('\n').trim();
    if (body) chunks.push({ item: `block[${i}]`, body });
  });
  return chunks;
}
