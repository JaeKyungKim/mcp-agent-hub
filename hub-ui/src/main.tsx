import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthGate } from './auth/AuthGate'
import { installAuthInterceptors } from './auth/authClient'
import { initLang } from './i18n'
import { LangRoot } from './i18n/LangRoot'
import { initFrameOptions } from './frame/frameOptions'
import { installNewBuildWatch } from './frame/newBuild'

// 사람 로그인(1단계 ⑨) — axios 전역 처리(쓰기의 CSRF 머리 · 401 → 로그인 화면 · TOTP 다시)를 화면보다 먼저 건다
installAuthInterceptors()

// 대시보드 새 판(11-14 #2211 묶음 I 아홉째) — 옛 탭이 조각을 못 불러오면(vite:preloadError) · 탭이 다시 보일 때 진입 스크립트가 바뀌었으면 띠로 알린다
// (자동으로 새로 고치지 않는다 · 사전 조각 실패도 알아야 하니 initLang 보다 먼저 · frame/newBuild.ts)
installNewBuildWatch()

// 화면 틀의 결정(소유자 11-14 · 대비 4곳 = AA) — 그리기 전에 <html data-contrast> 를 단다(로그인 화면도 같은 색)
initFrameOptions()

// 화면 언어(다국어 1단계 · D3) — 기억한 언어 › 브라우저 언어 › 한국어 · 영어면 사전을 받은 뒤에 그린다(처음 그림에 한국어가 비치지 않게)
// · 화면에서 바꾸면 LangRoot 가 화면 전체를 새로 그린다
void initLang().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LangRoot>
        <AuthGate>
          <App />
        </AuthGate>
      </LangRoot>
    </StrictMode>,
  ),
)
