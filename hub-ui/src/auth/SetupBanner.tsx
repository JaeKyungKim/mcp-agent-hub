// 계정 0개 안내 띠 — 머리줄 바로 아래(11-03 소유자 "안내 문구 넣고 셋업 페이지로 연결되는 링크 버튼도")
// 언제 띄우나는 authClient 의 setupNotice 한 곳. 등록 화면은 허브 PC 의 localhost 에서만 열린다(src/auth/setup.ts setupGate) —
// 다른 PC 에서 누르면 그 PC 의 localhost 로 가서 열리지 않는다 → 버튼 옆에 늘 적는다.
// 꼴 = 화면 틀의 "허브 공지"(11-14 기획 · frame/frameStyle.ts) — 글(안내 → 보충) 왼쪽 · 단추 하나 오른쪽 끝.
// 계정이 0개면 로그인이 없어 승인 대기 띠(AuthWaitingBand)는 안 뜬다 — 채운 단추가 둘이 되지 않는다.
import { t } from '../i18n'
import { rich } from '../i18n/rich'
import { NOTICE_ACTION, NOTICE_BAND } from '../frame/frameStyle'
import { setupNotice, type SetupNotice } from './authClient'
import { useAuth } from './useAuth'

export function SetupBannerView({ notice }: { notice: SetupNotice | null }) {
  if (!notice) return null
  const L = t().auth.setup
  if (notice.kind === 'https')
    return (
      <div className={NOTICE_BAND} role="status">
        <span>{rich(L.httpsBody, { cmd: <code>{notice.cmd}</code> })}</span>
      </div>
    )
  return (
    <div className={NOTICE_BAND} role="status">
      <span>{L.noAccount}</span>
      <span className="text-notice-text/80 whitespace-nowrap">{L.hubPcOnly}</span>
      <a href={notice.url} target="_blank" rel="noopener noreferrer" className={`ml-auto ${NOTICE_ACTION}`}>
        {L.open}
      </a>
    </div>
  )
}

export function SetupBanner() {
  const s = useAuth()
  return <SetupBannerView notice={setupNotice(s)} />
}
