// 실행 폴더 기동 단축 — 묶은 판(esbuild 한 파일) 만들기 · 기동 때 고르기 (2026-10-22 · 기동 단축 2단계)
//
// ── 왜 ───────────────────────────────────────────────────────────────────────────────────────────
// 실행 폴더(tsx)를 다시 띄우면 3.7~4.0초가 걸렸다(그 폴더를 처음 띄우면 16.3초). 프로파일(10-22) = 모듈 834개
// (node_modules 674)를 하나씩 여는 비용이었다 — 파일 읽기 1.6초(tsx 1.0 · 옆 .map 225개 0.45) · 컴파일 0.34초.
// TypeScript 변환(esbuild) 자체는 거의 보이지 않았다. 한 파일로 묶으면 1.0~1.2초(소스맵 켜도 +0.07초).
// Claude Code 는 거절되는 부재가 길면 재접속을 포기한다 — 배포 부재를 줄이는 가장 큰 몫이 이것이다.
//
// ── 어떻게 ─────────────────────────────────────────────────────────────────────────────────────────
//  • 배포(scripts/deploy-live.sh)가 체크아웃 뒤 실행 폴더에서 `node src/boot/live-bundle.cjs build` → 묶은 판 + 도장.
//    자리 = node_modules/.cache/hub-bundle/ — 어느 커밋에서나 git 이 무시하고(옛 커밋으로 되돌려도 dirty 가 안 된다),
//    npm ci 가 지우며(낡은 판이 남지 않는다), 묶지 않은 네이티브 모듈(better-sqlite3 · sharp)이 그 자리에서 그대로 찾아진다.
//  • start-server.js 가 tsx 보다 먼저 pick() 을 부른다 — 쓸 수 있으면 묶은 판, 아니면 지금까지처럼 tsx.
//  • 파일마다 __dirname · __filename 을 **그 파일의 원래 자리**(문자열)로 바꿔 묶는다 — 옆 파일(.sh)·형제 폴더
//    (mcphub-tls · mcphub-files)·저장소 뿌리(기능 가이드 git · /health 커밋)를 읽는 곳이 묶은 뒤에도 같은 자리를 본다
//    (옛 자식 프로세스 입구 child-launch.js · pack-launch.js 는 10-28 REA 걷기 633f2bc 로 없어졌다).
//
// ⛔ 계약:
//  • 기동 경로에서 tsx 보다 먼저 돈다 → 순수 JS · 의존성 0(esbuild 는 build 때만 늦게 부른다).
//  • pick() 은 어떤 이유로도 던지지 않는다 — 모르면 tsx(예전 길).
//  • 묶은 판은 **HEAD 가 떨어진 커밋(detached)이고 도장의 커밋과 같을 때만** 쓴다 — 실행 폴더는 늘 detached 이고,
//    개발 폴더(브랜치)는 묶은 판이 있어도 tsx 다(고친 src 가 그대로 돈다). git 을 띄우지 않고 .git 파일만 읽는다.
//  • 도장은 맨 나중에 쓰고 만들기 전에 먼저 지운다 — 만들다 멈추면 도장이 없어 tsx 로 뜬다.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BUNDLE_DIR = path.join('node_modules', '.cache', 'hub-bundle');
/** 묶지 않는 것 — 네이티브(.node 를 실행 때 찾는다) · 묶은 판 밖에서만 쓰는 도구(tsx = start-server.js 의 예전 길 · esbuild = build). */
const EXTERNAL = ['better-sqlite3', 'sharp', 'esbuild', 'tsx'];

function bundlePaths(root = ROOT) {
  const dir = path.join(root, BUNDLE_DIR);
  return { dir, file: path.join(dir, 'hub.cjs'), stamp: path.join(dir, 'stamp.json') };
}

/** HEAD 가 떨어진 커밋이면 그 40자 해시 · 브랜치거나 모르면 null. worktree 의 .git 파일(gitdir: …)도 따른다. */
function detachedHead(root = ROOT) {
  try {
    let gitDir = path.join(root, '.git');
    if (fs.statSync(gitDir).isFile()) {
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(gitDir, 'utf8'));
      if (!m) return null;
      gitDir = path.resolve(root, m[1]);
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    return /^[0-9a-f]{40}$/.test(head) ? head : null;
  } catch {
    return null;
  }
}

/** 기동 때 무엇을 띄울지 — { file?, line }. file 이 있으면 묶은 판. 던지지 않는다. */
function pick(root = ROOT) {
  const p = bundlePaths(root);
  try {
    if (!fs.existsSync(p.file)) return { line: '[Boot] tsx — 묶은 판 없음' };
    const head = detachedHead(root);
    if (!head) return { line: '[Boot] tsx — HEAD 가 떨어진 커밋이 아니다(개발 폴더)' };
    let stamp;
    try {
      stamp = JSON.parse(fs.readFileSync(p.stamp, 'utf8'));
    } catch {
      return { line: '[Boot] tsx — 묶은 판의 도장이 없다(만들다 멈췄다)' };
    }
    if (!stamp || stamp.commit !== head)
      return { line: `[Boot] tsx — 묶은 판이 다른 커밋(${String(stamp && stamp.commit).slice(0, 7)} · HEAD ${head.slice(0, 7)})` };
    return { file: p.file, line: `[Boot] 묶은 판 ${head.slice(0, 7)} — ${BUNDLE_DIR.split(path.sep).join('/')}/hub.cjs` };
  } catch (e) {
    return { line: `[Boot] tsx — 묶은 판을 못 골랐다(${e && e.message})` };
  }
}

/** 파일마다 __dirname · __filename 을 그 파일의 원래 자리로(묶은 판은 한 자리에 있다). */
function keepPaths() {
  return {
    name: 'keep-paths',
    setup(b) {
      b.onLoad({ filter: /\.[cm]?[jt]s$/ }, (args) => {
        const src = fs.readFileSync(args.path, 'utf8');
        if (!/\b__(dirname|filename)\b/.test(src)) return undefined; // 그대로 — esbuild 기본 적재
        const contents = src
          .replace(/\b__dirname\b/g, JSON.stringify(path.dirname(args.path)))
          .replace(/\b__filename\b/g, JSON.stringify(args.path));
        return { contents, loader: /\.[cm]?ts$/.test(args.path) ? 'ts' : 'js' };
      });
    },
  };
}

/** 묶는다 — outDir 에 hub.cjs(+ .map) · stamp.json. commit = 40자 해시(도장 · /health 의 boot). */
async function build(root, outDir, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit || '')) throw new Error(`도장 커밋이 40자 해시가 아니다: ${commit}`);
  const esbuild = require(require.resolve('esbuild', { paths: [root] }));
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'hub.cjs');
  const stamp = path.join(outDir, 'stamp.json');
  fs.rmSync(stamp, { force: true }); // 만들다 멈추면 도장이 없다 → tsx
  const t0 = Date.now();
  const r = await esbuild.build({
    ...BUNDLE_OPTIONS,
    entryPoints: [path.join(root, 'src', 'index.ts')],
    outfile: file,
    plugins: [keepPaths()],
    define: { __HUB_BUNDLE__: JSON.stringify(commit.slice(0, 7)) },
    sourcemap: 'linked',
  });
  if (r.warnings.length) throw new Error(`묶기 경고 ${r.warnings.length}개 — 첫째: ${r.warnings[0].text}`);
  const inputs = Object.keys(r.metafile.inputs).length;
  const info = { commit, builtAt: new Date().toISOString(), ms: Date.now() - t0, inputs, bytes: fs.statSync(file).size };
  fs.writeFileSync(stamp, JSON.stringify(info, null, 1));
  return info;
}

/**
 * esbuild 옵션 중 두 묶기가 같이 쓰는 것 — 위 build()(실행 폴더)와 설치 꾸러미(scripts/build-package.ts · ADR-005 ③).
 * 둘이 다른 것은 입구 · 자리(__dirname) 바꾸기 · define · 소스맵뿐이다. 값을 바꾸면 실행 폴더 판도 바뀐다(test/live-bundle.test.ts ④).
 */
const BUNDLE_OPTIONS = Object.freeze({
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: EXTERNAL,
  // 주석 · 공백만 걷는다(식별자 · 구문은 그대로 — 오류 스택은 소스맵이 TS 줄로 푼다). 왜: 주석의 한글 · 대시 때문에 0xFF 넘는
  // 글자가 남으면 V8 이 묶은 판 소스 전체를 두 바이트로 쥔다 — 4.5MB 판이 heap 8.5MB(2026-10-26 메모리 조사 C4b · 바탕 heap
  // −7.3MB · rss −18MB · docs/PREVIEW-memory-reduction.md §4-2). esbuild 의 charset ascii(기본)는 글 · 정규식만 이스케이프하고
  // 주석은 그대로 둔다. ⛔ 코드에 0xFF 넘는 글자를 글자 그대로 쓰지 마라(\u 로) — test/live-bundle.test.ts ④ 가 묶은 판을 센다.
  minifyWhitespace: true,
  // 다국어 2단계(리포트 #2374 · src/i18n) — 응답 글은 태그 템플릿 tr`…`(한국어 원문 그대로)인데 esbuild 는 태그 템플릿의 글을 이스케이프하지 못한다
  // (raw 가 보이는 값이라) → 18,002 글자가 남았다. 템플릿을 낮춘다: 태그 = 자리마다 한 번 만든 얼린 배열(cooked · raw 그대로) ·
  // 태그 없는 것 = "…".concat(…)(ToString 같은 뜻) → 글이 보통 글이 되어 \u 로 이스케이프된다(4.24MB → 4.40MB · 0xFF 넘는 글자 0).
  supported: { 'template-literal': false },
  sourcesContent: false,
  logLevel: 'silent',
  metafile: true,
});

/** 실행 폴더에서 — HEAD 가 떨어진 커밋 · 작업 트리 깨끗할 때만 기본 자리에 묶는다. */
async function buildForLive(root = ROOT) {
  const head = detachedHead(root);
  if (!head) throw new Error('HEAD 가 떨어진 커밋이 아니다 — 묶은 판은 실행 폴더(detached)에서만 만든다');
  const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (dirty.trim()) throw new Error(`작업 트리가 깨끗하지 않다 — 묶지 않는다:\n${dirty}`);
  return build(root, bundlePaths(root).dir, head);
}

function clear(root = ROOT) {
  fs.rmSync(bundlePaths(root).dir, { recursive: true, force: true });
}

module.exports = { BUNDLE_DIR, EXTERNAL, BUNDLE_OPTIONS, bundlePaths, detachedHead, pick, build, buildForLive, clear };

// 사용: node src/boot/live-bundle.cjs build | check | clear   (실행 폴더 = 이 파일의 두 단계 위)
if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'build') {
    buildForLive()
      .then((i) => console.log(`묶은 판: ${i.commit.slice(0, 7)} · ${i.ms}ms · 입력 ${i.inputs} · ${(i.bytes / 1e6).toFixed(1)}MB`))
      .catch((e) => {
        console.error(`묶기 실패: ${e.message}`);
        process.exit(1);
      });
  } else if (cmd === 'check') {
    console.log(pick().line);
  } else if (cmd === 'clear') {
    clear();
    console.log('묶은 판을 지웠다 — 다음 기동은 tsx');
  } else {
    console.error('사용: node src/boot/live-bundle.cjs build | check | clear');
    process.exit(1);
  }
}
