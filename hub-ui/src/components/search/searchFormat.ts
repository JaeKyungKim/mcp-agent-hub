// GET /search 응답을 화면에 그리기 위한 **순수 함수**들.
//
// 컴포넌트에서 분리한 이유는 하나다 — 여기 있는 판단들이 전부 "부재를 어떻게 말하는가"라
// 렌더 없이 시험할 수 있어야 한다. 0건일 때 화면이 "없습니다"라고만 하면 사용자는
// **안 찾은 곳이 있다는 사실**을 모른 채 없다고 단정한다. 그게 이 기능의 가장 큰 실패 모드다.
import { t } from '../../i18n';
import { hashForReport } from '../../nav/menu';

/** REST GET /search 의 적중 1건. ⚠️ 이 모양은 `src/api/routes/search.ts` 의
 *  `SearchResponseBody` 를 손으로 베낀 것이고, 갈라지면 테스트가 죽는다. */
export interface SearchHit {
  kind: 'context' | 'report' | 'message' | 'entry';
  workspace: string;
  ref: string;
  item: string;
  docId: string | null;
  snippet: string;
  open: string;
  /** 리포트 적중의 상태(있을 때만 · 2026-10-15) — 철회·폐기·이관을 열기 전에 본다. */
  status?: { state: string; label: string; notice: string };
}

export interface SearchResponse {
  query: string;
  scope: 'workspace' | 'all';
  total: number;
  searched: string[];
  notIndexed: string[];
  queryUsed?: string;
  otherWorkspaces?: { workspace: string; hits: number }[];
  hits: SearchHit[];
}

/** FTS5 snippet 이 넣은 «강조» 표시를 조각으로 가른다. 마커는 그대로 두지 않는다 —
 *  화면에 «» 가 글자로 보이면 그게 원문인지 표시인지 알 수 없다. */
export function snippetParts(snippet: string): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let rest = snippet ?? '';
  while (rest.length > 0) {
    const open = rest.indexOf('«');
    if (open < 0) { out.push({ text: rest, hit: false }); break; }
    const close = rest.indexOf('»', open + 1);
    if (close < 0) { out.push({ text: rest, hit: false }); break; }
    if (open > 0) out.push({ text: rest.slice(0, open), hit: false });
    out.push({ text: rest.slice(open + 1, close), hit: true });
    rest = rest.slice(close + 1);
  }
  return out.filter((p) => p.text.length > 0);
}

/** 적중 1건이 **어디에 있는가**를 사람이 읽는 한 줄로. 검색은 위치만 답한다. */
export function hitAddress(h: SearchHit): string {
  const L = t().search.format;
  switch (h.kind) {
    case 'report':
      return L.report(h.docId ?? '?', h.ref);
    case 'message':
      return L.message(h.docId ?? '?', h.workspace);
    case 'entry':
      return `${L.entry(h.docId ?? '?', h.workspace)}${h.item ? ` · ${h.item}` : ''}`;
    default:
      return L.context(h.ref, h.item);
  }
}

/** 리포트면 그 판을 여는 대시보드 주소(`#/reports/<id>` — Reports 탭이 그 판을 연다 · nav/menu.ts hashForReport).
 *  옛 `/reports/<id>` 는 대시보드 출처 상대라 프록시(/api 만)를 안 거쳐 Flow 가 열렸다(09-09 첫 판부터 · 11-14 #2211 대시보드-1).
 *  컨텍스트 · 메시지 · 엔트리는 열 화면 주소가 없어 null 이다(⛔ 없는 링크를 만들지 않는다 — 눌러서 엉뚱한 화면이 뜨는 것이 더 나쁘다).
 *  번호가 양의 정수가 아니면 링크도 없다. */
export function hitHref(h: SearchHit): string | null {
  if (h.kind !== 'report' || !h.docId || !/^\d+$/.test(h.docId)) return null;
  const id = Number(h.docId);
  return Number.isSafeInteger(id) && id > 0 ? hashForReport(id) : null;
}

/** ⭐ 이 기능의 핵심 문구. **"없다"와 "안 찾았다"를 절대 섞지 않는다.**
 *  0건이어도 안 찾은 범위를 함께 말하고, 다른 워크스페이스 적중이 있으면 그것도 말한다. */
export function outcomeNote(res: SearchResponse): string {
  const L = t().search.format;
  const elsewhere = (res.otherWorkspaces ?? []).reduce((a, w) => a + w.hits, 0);
  if (res.total === 0) {
    const base = L.noneBase(res.searched.join(' + '), res.notIndexed.join(', '));
    return elsewhere > 0 ? L.noneElsewhere(base, elsewhere) : L.noneHint(base);
  }
  return elsewhere > 0
    ? L.someElsewhere(res.total, elsewhere)
    : L.some(res.total, res.notIndexed.join(', '));
}

/** 실제로 돌린 질의가 원문과 다르면 그 사실을 밝히는 문구(다르지 않으면 null). */
export function queryUsedNote(res: SearchResponse): string | null {
  if (!res.queryUsed || res.queryUsed === res.query) return null;
  return t().search.format.queryUsed(res.queryUsed);
}
