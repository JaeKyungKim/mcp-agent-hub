// 계정 0개 안내 띠(../src/auth/SetupBanner.tsx · 11-03 소유자 "안내 문구 넣고 셋업 페이지로 연결되는 링크 버튼도")
// 지키는 것: 등록 화면 링크는 새 탭 · opener · referrer 없음 · 허브 PC 에서만 열린다는 말이 버튼 옆에 · HTTPS 안내엔 링크 없음 · 안내 없으면 아무것도
// 언제 띄우나(모드 · 계정 유무)는 auth-client.test.ts 의 setupNotice 시험.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SetupBannerView } from '../src/auth/SetupBanner'

const SETUP = 'https://localhost:4001/setup'

test('등록 안내 띠 — 등록 화면 링크(새 탭 · opener · referrer 없음) · 허브 PC 에서만 열린다는 말', () => {
  const html = renderToStaticMarkup(createElement(SetupBannerView, { notice: { kind: 'setup', url: SETUP } }))
  const a = html.match(/<a [^>]*>/)?.[0] ?? ''
  assert.match(a, /href="https:\/\/localhost:4001\/setup"/)
  assert.match(a, /target="_blank"/)
  assert.match(a, /rel="noopener noreferrer"/)
  assert.match(html, /등록 화면 열기<\/a>/)
  assert.match(html, /허브 PC 의 브라우저에서만 열립니다/)
  assert.match(html, /role="status"/)
})

test('HTTPS 안내 띠는 링크 없음 · 안내가 없으면 아무것도 그리지 않는다', () => {
  const https = renderToStaticMarkup(createElement(SetupBannerView, { notice: { kind: 'https', cmd: 'node tools/make-hub-tls.cjs' } }))
  assert.match(https, /HTTPS 가 아니라 등록할 수 없습니다/)
  assert.match(https, /<code>node tools\/make-hub-tls\.cjs<\/code>/, '허브가 준 명령(꾸러미면 꾸러미 도구)을 그대로')
  assert.doesNotMatch(https, /scripts\/make-hub-tls/, '명령을 화면에 다시 적지 않는다')
  assert.doesNotMatch(https, /<a /)
  assert.equal(renderToStaticMarkup(createElement(SetupBannerView, { notice: null })), '')
})
