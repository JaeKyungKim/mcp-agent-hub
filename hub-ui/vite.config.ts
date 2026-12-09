import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hubProxy, resolveUiTls } from './hub-tls-config'
import { hubTlsDir } from '../src/util/data-dir'
import { hubBindHost } from '../src/util/bind-host'
import { hubApiPort, hubUiPort } from '../src/util/ports'

// 무엇을 HTTPS 로 띄우고 /api 를 어디로 붙나 = hub-tls-config.ts(HUB_TLS=off · HUB_UI_TLS=off — 페이지만 평문).
// 인증서 자리는 허브와 같은 규칙(HUB_TLS_DIR › HUB_DATA_DIR/tls › 저장소 옆 mcphub-tls — src/util/data-dir.ts).
const tlsDir = hubTlsDir(process.env)
const [certPath, keyPath, caPath] = ['hub.pem', 'hub.key', 'ca.pem'].map((f) => join(tlsDir, f))
const { hub, page } = resolveUiTls(process.env, () =>
  existsSync(certPath) && existsSync(keyPath) && existsSync(caPath)
    ? { cert: readFileSync(certPath), key: readFileSync(keyPath), ca: readFileSync(caPath) }
    : undefined,
)
const apiPort = hubApiPort(process.env)
const proxy = hubProxy(hub, apiPort)
// 대시보드 포트 — dev 서버(운영 서버 ui-server.ts 도 같은 PORT_UI · 기본 = src/util/ports.ts)
const uiPort = hubUiPort(process.env)
// 받는 주소 — 허브와 같은 HUB_HOST(기본 127.0.0.1 = 이 PC 안에서만 · 허브 PC 는 0.0.0.0 · src/util/bind-host.ts)
const uiHost = hubBindHost(process.env)

// ⛔ 운영(5173)은 vite 가 아니다 — ui-server.ts(serve-ui.cjs · Node 기본 모듈만 · 11-26 ADR-005 D8)가 dist 를 내준다.
//   그 서버가 평문 안내(426) · 머리 넷(CSP …) · /api 프록시를 한다. 여기 preview 칸을 다시 두지 마라(운영 길이 둘이 된다 · test/hub-tls-config.test.ts ⑤).

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: uiHost, port: uiPort, https: page && { cert: page.cert, key: page.key }, proxy },
  // 묶음 크기 경고(기본 500kB) — 지금 묶음이 이미 그보다 커서 init.sh · 배포의 빌드마다 노란 (!) 이 떠 오류처럼 읽혔다(소유자 10-30).
  // 10-30 실측: mermaid 의 배치 엔진 elk 1,463kB(다이어그램을 그릴 때만 실린다) · 처음 화면 810kB. 지금 크기는 받아들이고,
  // 이 한도를 넘으면 다시 알린다 — 그때 나눌 일(import()).
  build: { chunkSizeWarningLimit: 1600 },
})
