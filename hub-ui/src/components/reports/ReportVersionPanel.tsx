// 리포트 판 이력 패널 (P2b) — **순수 표현 컴포넌트**.
//
// ■ 왜 파일을 나눴나
// 이 저장소의 UI 테스트는 testing-library 가 아니라 `renderToStaticMarkup` 이다(SSR 스모크).
// 그래서 데이터 페치·브라우저 API 가 섞이면 테스트가 불가능해진다 — `ReportBody` 를 순수로
// 유지한 것과 같은 이유로, 판 목록도 "값을 받아 그리기만" 하는 자리로 떼어 둔다.
//
// ■ 무엇을 보여주나
// reports 는 append-only 라 같은 name 의 각 판이 고정 주소(`/reports/:id`)로 그대로 남아 있다.
// 목록·검색은 최신본만 주므로 이 패널이 옛 판으로 가는 화면상의 유일한 길이다.
// `★` = `tagChanged` — **저자가 tag 를 바꾼 지점**이고, 허브는 그것을 재해석하지 않는다.

import { deltaLabel, humanSize, shortDate, type VersionsResponse } from './versionFormat';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';

export default function ReportVersionPanel({
  data,
  currentId,
  onOpen,
}: {
  data: VersionsResponse;
  currentId: number;
  onOpen: (id: number) => void;
}) {
  const L = t().reports.versions;
  const milestones = data.versions.filter((v) => v.tagChanged).length;

  return (
    <div className="border-b border-gray-700 bg-gray-950 flex-shrink-0 max-h-64 overflow-auto">
      <div className="px-4 py-1.5 text-[11px] text-gray-500 sticky top-0 bg-gray-950 border-b border-gray-800">
        {rich(L.head(data.count, milestones), {
          star: <span className="text-amber-400">★</span>,
          name: <span className="font-mono text-gray-600">{data.name}</span>,
        })}
        <span className="text-gray-600">{L.headNote}</span>
      </div>
      <ul className="text-xs">
        {data.versions.map((v) => {
          const current = v.id === currentId;
          return (
            <li key={v.id}>
              <button
                onClick={() => onOpen(v.id)}
                aria-current={current ? 'true' : undefined}
                className={`w-full text-left flex items-baseline gap-2 px-4 py-1.5 hover:bg-gray-800 ${
                  current ? 'bg-blue-950/60' : ''
                }`}
              >
                <span className={`w-3 flex-shrink-0 ${v.tagChanged ? 'text-amber-400' : 'text-gray-700'}`}>
                  {v.tagChanged ? '★' : '·'}
                </span>
                <span className={`font-mono flex-shrink-0 ${current ? 'text-blue-300' : 'text-gray-300'}`}>
                  #{v.id}
                </span>
                {v.id === data.latestId && (
                  <span className="text-[10px] bg-green-900/50 text-green-300 rounded px-1 flex-shrink-0">{L.latest}</span>
                )}
                <span className="font-mono text-gray-500 flex-shrink-0">{shortDate(v.createdAt)}</span>
                <span className="font-mono text-gray-600 flex-shrink-0 w-14 text-right">{humanSize(v.size)}</span>
                <span className="font-mono text-gray-600 flex-shrink-0 w-16 text-right">
                  {deltaLabel(v)}
                </span>
                <span className={`truncate ${v.tagChanged ? 'text-amber-200' : 'text-gray-600'}`}>
                  {v.tag ?? <span className="italic text-gray-700">{L.noTag}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * 옛 판을 보고 있을 때의 경고 배너. **이게 없으면 안 된다** — 다운로드 버튼이 제목으로
 * 파일명을 만드는데 판마다 제목이 같아서, 옛 판을 최신본인 줄 알고 받아 가는 사고가 난다.
 */
export function StaleVersionBanner({
  currentId,
  latestId,
  onOpenLatest,
}: {
  currentId: number;
  latestId: number;
  onOpenLatest: () => void;
}) {
  const L = t().reports.versions;
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-1.5 bg-amber-950/60 border-b border-amber-800/60 text-xs text-amber-200 flex-shrink-0">
      <span>
        {rich(L.stale, {
          current: <span className="font-mono">#{currentId}</span>,
          latest: <span className="font-mono">#{latestId}</span>,
        })}
      </span>
      <button
        onClick={onOpenLatest}
        className="flex-shrink-0 bg-amber-700 hover:bg-amber-600 text-white rounded px-2 py-0.5"
      >
        {L.toLatest}
      </button>
    </div>
  );
}
