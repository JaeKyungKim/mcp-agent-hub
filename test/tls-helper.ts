// 시험용 허브 인증서를 그때그때 만든다(scripts/make-hub-tls.ts --loopback-only) — CA + 서버(127.0.0.1 · localhost) + 폐기 목록.
// 왜: Windows curl(Schannel)은 서버 인증서의 폐기 목록 주소(http://127.0.0.1:<포트>/tls/ca.crl)에 **실제로 가서** 목록을
// 받아 본다(10-20 실측 — file:// 주소는 안 따라간다). 시험 허브는 포트를 그때그때 고르므로 그 포트로 주소를 넣어 만든다.
// node(OpenSSL)만 쓰는 시험은 고정 날짜 시험 인증서(test/tls-fixture.ts · openssl 없이 그때 만든다)로 충분하다.
import { spawnSync } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { loadHubTls, type HubTls } from '../src/util/hub-tls';

const TSX = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const SCRIPT = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');

/** 빈 포트 하나(잠깐 열었다 닫는다). */
export async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

/** dir 에 인증서를 만들고 읽어 돌려준다 — 폐기 목록 주소 = http://127.0.0.1:<crlPort>/tls/ca.crl. openssl 이 없으면 던진다. */
export function makeTestTls(dir: string, crlPort: number): HubTls {
  const r = spawnSync(process.execPath, [TSX, SCRIPT, '--loopback-only', '--days', '30', '--crl-port', String(crlPort)], {
    env: { ...process.env, HUB_TLS_DIR: dir },
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`시험 인증서를 못 만들었다(종료 ${r.status}): ${r.stderr}`);
  return loadHubTls({ HUB_TLS_DIR: dir })!;
}
