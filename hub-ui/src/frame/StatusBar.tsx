// 하단 상태 바 — 화면 맨 아래 28px 읽기 전용 한 줄(누르는 것 없음 · 기획 "하단 상태 바" 11-14 · 항목 · 숫자 · 연결 판정 = statusView.ts).
// 연결 = 점 + 글(색만으로 전하지 않는다 — 점은 aria-hidden) · 오른쪽 그룹(워크스페이스 · 날짜)은 720px 이하에서 숨기고 넘치면 먼저 줄인다.
// 모든 탭에 같은 틀(Flow 밖에선 Flow 자료 항목이 빠진다) · 폰에선 아래 메뉴 막대(MobileBar) 바로 위 — 좁으면 간격을 줄이고
// 그래도 넘치면 줄 안에서 자른다(화면이 옆으로 밀리지 않게 · 390px 그림으로 본다).
import type { LiveStatus } from '../live/changes';
import { useNow } from '../auth/useNow';
import { t } from '../i18n';
import {
  hubLink,
  statusItems,
  type HubLink,
  type RestReach,
  type StatusInput,
  type StatusItem,
} from './statusView';

export function StatusBarView({
  link,
  left,
  right,
}: {
  link: HubLink;
  left: StatusItem[];
  right: StatusItem[];
}) {
  return (
    <footer
      aria-label={t().frame.status.label}
      data-status-bar=""
      className="flex items-center justify-between gap-4 h-7 px-3 md:px-4 bg-frame-base border-t border-frame-line text-xs text-frame-muted whitespace-nowrap flex-shrink-0 min-w-0 overflow-hidden"
    >
      <div className="flex items-center gap-3 sm:gap-4 flex-shrink-0">
        {left.map((it) =>
          it.key === 'link' ? (
            <span
              key="link"
              data-status="link"
              data-link={link}
              className="inline-flex items-center gap-2 text-frame-secondary"
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${link === 'online' ? 'bg-success' : 'bg-frame-subtle'}`}
              />
              {it.text}
            </span>
          ) : (
            <span key={it.key} data-status={it.key}>
              {it.text}
            </span>
          ),
        )}
      </div>
      {right.length > 0 && (
        <div
          className="hidden over720:flex items-center gap-4 min-w-0 overflow-hidden"
          data-status-right=""
        >
          {right.map((it) => (
            <span key={it.key} data-status={it.key} className="truncate">
              {it.text}
            </span>
          ))}
        </div>
      )}
    </footer>
  );
}

/** App 이 건다 — Flow 에 있을 때만 30초마다(대기 건수의 질문 30분 판정 · MainPage 와 같은 주기) 이 줄만 다시 그린다 */
export function StatusBar({
  sse,
  rest,
  flow,
  workspace,
  notices,
}: Omit<StatusInput, 'link' | 'nowMs'> & { sse: LiveStatus; rest: RestReach }) {
  const nowMs = useNow(30_000, !!flow);
  const link = hubLink(sse, rest);
  const { left, right } = statusItems({ link, flow, workspace, notices, nowMs });
  return <StatusBarView link={link} left={left} right={right} />;
}
