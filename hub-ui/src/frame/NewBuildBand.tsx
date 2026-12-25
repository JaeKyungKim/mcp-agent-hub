// 대시보드 새 판 띠 — 이 탭이 옛 판이라 새 단추 · 표시가 없고 나중에 불러오는 조각을 못 받는다(frame/newBuild.ts · 11-14 리포트 #2211 묶음 I 아홉째).
// 꼴 = 화면 틀의 "허브 공지" 줄(frame/frameStyle.ts NOTICE_BAND · 위 막대 바로 아래 · 있을 때만 · 빈 줄 0).
// 단추는 윤곽(NOTICE_OUTLINE) — 색을 채운 단추는 공지 단추(NOTICE_ACTION) 하나뿐이고 이 띠는 승인 대기 띠와 같이 뜰 수 있다.
// ⛔ 자동으로 새로 고치지 않는다 — 읽거나 쓰는 중일 수 있다(보충 글이 "쓰던 글은 먼저 옮겨 두기"를 말한다).
import { useSyncExternalStore } from 'react';
import { NOTICE_BAND, NOTICE_OUTLINE } from './frameStyle';
import { newBuildSeen, onNewBuild } from './newBuild';
import { t } from '../i18n';

export function NewBuildBandView({ shown, onReload }: { shown: boolean; onReload: () => void }) {
  if (!shown) return null;
  const L = t().frame.newBuild;
  return (
    <div className={NOTICE_BAND} role="status" data-new-build="">
      <span className="flex flex-col gap-0.5 min-w-0">
        <span>{L.title}</span>
        <span className="text-notice-text/80">{L.sub}</span>
      </span>
      <button type="button" className={`ml-auto ${NOTICE_OUTLINE}`} onClick={onReload}>
        {L.reload}
      </button>
    </div>
  );
}

/** 새 판을 봤으면 띠 — 위 막대 바로 아래(App) · 로그인 화면 아래쪽(AuthGate) */
export function NewBuildBand() {
  const seen = useSyncExternalStore(onNewBuild, newBuildSeen, () => null);
  return <NewBuildBandView shown={seen !== null} onReload={() => window.location.reload()} />;
}
