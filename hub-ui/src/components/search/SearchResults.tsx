import { snippetParts, hitAddress, hitHref, outcomeNote, queryUsedNote, type SearchResponse } from './searchFormat';
import { stateTone, toneClass, type StatusCatalog } from '../reports/statusView';
import { liveTable, t } from '../../i18n';

// 결과 목록만 그리는 표현 컴포넌트. SearchPage 에서 분리한 이유는 **시험 가능성**이다 —
// 상태 안에 갇혀 있으면 "모양이 틀린 값이 와도 React 는 조용히 빈 껍데기를 그린다"를
// 못 잡는다(이 저장소 FE 테스트 규칙). props 로 받으면 SSR 로 실제 문자열을 단언할 수 있다.

const KIND_LABEL: Record<string, string> = liveTable((d) => d.search.results.kindLabel);

// 리포트 상태 배지의 색 = 서버 상태 표의 tone(statusView.ts 의 toneClass — Reports 탭과 같은 규칙 · 11-13 #2211 §06 G2 · 하 4.6).
// 옛 화면은 retracted 만 빨강 · 나머지 회색으로 색 규칙을 따로 짰다. 표가 아직 없으면 회색(이름은 서버가 준 label 그대로).
export default function SearchResults({ res, catalog = null }: { res: SearchResponse; catalog?: Pick<StatusCatalog, 'states'> | null }) {
  const L = t().search.results;
  const used = queryUsedNote(res);
  return (
    <>
      {/* ⛔ 0건이어도 **안 찾은 곳**을 함께 말한다 — 그게 "없다"와 "안 찾았다"를 가르는 유일한 줄이다. */}
      <div className="text-xs text-gray-400 mb-1">
        {outcomeNote(res)}
        <span className="ml-2 text-gray-600">{res.scope === 'all' ? L.scopeAll : L.scopeWorkspace}</span>
      </div>
      {used && <div className="text-xs text-gray-500 mb-3">{used}</div>}

      <ul className="space-y-2">
        {res.hits.map((h, i) => {
          const href = hitHref(h);
          return (
            <li key={`${h.kind}-${h.ref}-${h.item}-${i}`} className="bg-gray-900 border border-gray-700 rounded p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] uppercase tracking-wide bg-gray-700 text-gray-300 rounded px-1.5 py-0.5">
                  {KIND_LABEL[h.kind] ?? h.kind}
                </span>
                <span className="text-[11px] text-gray-500">{h.workspace}</span>
                <span className="text-xs text-gray-200">{hitAddress(h)}</span>
                {h.status && (
                  <span
                    className={`text-[10px] rounded px-1.5 py-0.5 ${toneClass(stateTone(catalog, h.status.state))}`}
                    title={h.status.notice}
                  >
                    {h.status.label}
                  </span>
                )}
                {href && (
                  <a className="ml-auto text-[11px] text-blue-400 hover:underline" href={href} target="_blank" rel="noreferrer">
                    {L.open}
                  </a>
                )}
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                {snippetParts(h.snippet).map((p, j) =>
                  p.hit
                    ? <mark key={j} className="bg-yellow-500/30 text-yellow-100 rounded px-0.5">{p.text}</mark>
                    : <span key={j}>{p.text}</span>,
                )}
              </p>
              {/* 값은 정본에서 읽는다 — 검색은 위치만 답한다. 에이전트용 호출 형태를 그대로 보여준다. */}
              <div className="text-[10px] text-gray-600 mt-1 font-mono">{h.open}</div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
