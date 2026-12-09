// SQLite 파일 열기 한 곳 — 꾸러미(ADR-005 #3171 D18 ③)에서는 better-sqlite3 의 .node 를 nativeBinding 으로 바로 준다.
// 왜: 꾸러미엔 이 OS 의 prebuild 하나만 싣는다(scripts/export-manifest.ts 가 다른 OS 판을 뺀다 · Node 26 옮기기 #3566 04 ③) —
//   자리가 늘 같으니 찾지 않고 그 파일을 준다(13.x 의 lib/binding.js 가 build/ · prebuilds/ 를 훑는 길을 건너뛴다).
//   꾸러미에 묶이는 코드의 `new Database` 는 모두 이 함수를 거쳐야 한다
//   (test/package-build.test.ts 가 꾸러미 판을 띄워 DB 를 열고 · src 에 이 파일 밖 `new Database` 가 없는지 훑는다).
// 꾸러미 밖(tsx · 실행 폴더의 묶은 판)은 예전과 같은 호출 그대로 — 옵션을 안 준 곳은 안 준 채(src/util/package-mode.ts).
import Database from 'better-sqlite3';
import path from 'node:path';
import { IN_PACKAGE } from '../util/package-mode';

/** better-sqlite3 13.x 의 prebuild 이름 — prebuilds/<os>-<arch>.node(musl 리눅스는 꾸러미 대상이 아니다 · 대상 = export-manifest OS_TARGETS) */
export function prebuildName(platform: string = process.platform, arch: string = process.arch): string {
  return `${platform}-${arch}`;
}

/** 꾸러미의 better-sqlite3 .node — Node 가 찾은 better-sqlite3 꾸러미 자리 기준(꾸러미 = <꾸러미>/node_modules/better-sqlite3) */
export function packageNativeBinding(): string {
  return path.join(path.dirname(require.resolve('better-sqlite3/package.json')), 'prebuilds', `${prebuildName()}.node`);
}

export function openSqlite(file: string, opts?: Database.Options): Database.Database {
  if (!IN_PACKAGE) return opts === undefined ? new Database(file) : new Database(file, opts);
  return new Database(file, { ...opts, nativeBinding: packageNativeBinding() });
}
