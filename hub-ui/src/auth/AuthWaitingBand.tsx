// 머리 띠(2a-1 ⑤ 새 브라우저 승인 요청 · 2a-2 ⑥ 경고판 알림) — 수는 useAuthWaiting.ts(갱신 · 브라우저 알림) · 글은 authView.ts.
// 꼴 = 화면 틀의 "허브 공지"(11-14 기획 · frame/frameStyle.ts) — 36px 이상 · 글은 건수 → 할 일 → 보충 · 오른쪽 단추 하나(이 화면에서 색을 채운
// 단추는 이것뿐) · 다 확인하면 줄째 없다(빈 줄 0).
import { noticeBandText, waitingBandText } from '../components/devices/authView'
import { NOTICE_ACTION, NOTICE_BAND } from '../frame/frameStyle'
import { t } from '../i18n'
import type { AuthAttention } from './useAuthWaiting'

export function AuthWaitingBandView({ count, onOpen }: { count: AuthAttention; onOpen: () => void }) {
  const texts = [waitingBandText(count.waiting), noticeBandText(count.notices)].filter((t): t is string => !!t)
  if (texts.length === 0) return null
  const L = t().auth.band
  return (
    <div className={NOTICE_BAND} role="status" data-hub-notice="">
      <span className="flex flex-col gap-0.5 min-w-0">
        {texts.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </span>
      <button type="button" className={`ml-auto ${NOTICE_ACTION}`} onClick={onOpen}>
        {L.openDevices}
      </button>
    </div>
  )
}
