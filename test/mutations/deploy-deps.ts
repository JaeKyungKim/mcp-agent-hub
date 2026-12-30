// 의존성이 바뀐 배포(scripts/deploy-live.sh · scripts/stage-deps.sh) — 실행 폴더에서 npm ci 를 돌지 않는다 · 옆 폴더 준비 ·
// 예행 기동은 옆 폴더 · 멈춘 동안 바꿔 끼우기 · 끝에 치운다 (10-28 · da26b38 배포의 npm ci EPERM 뒤)
// 돌리기 = npm run mutate -- deploy-deps
import type { MutationBundle } from './types';

const WIRING = /^⑧ 의존성/;

export default {
  about:
    '의존성이 바뀐 배포 — 실행 폴더 npm ci 없음 · 옆 폴더 준비 · 예행 기동 그 폴더 · 멈춘 동안 바꿔 끼우기 · 치우기',
  tests: ['test/warm-boot.test.ts', 'test/stage-deps.test.ts', 'test/deploy-live.test.ts'],
  mutations: [
    {
      id: 'D1',
      name: '실행 폴더에서 npm ci 를 되살림(10-28 사고의 길)',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: '# ⛔ 실행 폴더에서 npm ci 를 돌지 않는다(머리 "의존성") — 옆 폴더에서 만들고 멈춘 동안 바꿔 끼운다\n',
          to: 'if changed package-lock.json; then (cd "$LIVE" && npm ci) || { echo "npm ci 실패"; exit 1; }; fi\n',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [WIRING],
    },
    {
      id: 'D2',
      name: '루트 의존성이 바뀌어도 예행 기동을 실행 폴더(옛 node_modules)로',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: '[ "$ROOT_DEPS" = 1 ] && WARM_DIR="$STAGE"',
          to: ':',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [WIRING],
    },
    {
      id: 'D3',
      name: '바꿔 끼우기 실패 때 옛 커밋으로 되돌리지 않고 새 코드를 옛 의존성으로 띄움',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: '    # 묶지 않았으니 옛 묶은 판이 그대로다)\n    git -C "$LIVE" checkout --quiet --detach "$OLD"\n',
          to: '    # 묶지 않았으니 옛 묶은 판이 그대로다)\n',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [WIRING],
    },
    {
      id: 'D4',
      name: 'hub-ui 를 멈추지 않고 바꿔 끼움',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: '  pm2 stop hub-ui > /dev/null 2>&1\n',
          to: '',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [WIRING],
    },
    {
      id: 'D5',
      name: '끝에 옆 폴더 · 옛 node_modules 를 치우지 않음',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: '  bash "$REPO/scripts/stage-deps.sh" drop "$REPO" "$STAGE" "$DEPS_OLD" || echo',
          to: '  : || echo',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [WIRING],
    },
    {
      id: 'D6',
      name: '남은 옆 폴더가 있어도 prepare 가 잇는다',
      edits: [
        {
          file: 'scripts/stage-deps.sh',
          from: '  [ ! -e "$stage" ] || { echo "옆 폴더 $stage 가 이미 있다',
          to: '  true || { echo "옆 폴더 $stage 가 이미 있다',
        },
      ],
      tests: ['test/stage-deps.test.ts'],
      expect: [/^앞 배포가 남긴 옆 폴더가 있으면 1/],
    },
    {
      id: 'D7',
      name: 'npm ci 실패 뒤 옆 폴더를 걷지 않음',
      edits: [
        {
          file: 'scripts/stage-deps.sh',
          from: '— 옆 폴더를 걷는다(실행 폴더 무변경)"; drop_stage "$repo" "$stage"; return 1; }',
          to: '— 옆 폴더를 걷는다(실행 폴더 무변경)"; return 1; }',
        },
      ],
      tests: ['test/stage-deps.test.ts'],
      expect: [/^npm ci 가 실패하면 1/],
    },
    {
      id: 'D8',
      name: '옆 폴더 것을 옮기지 않고 복사(옆 폴더에 남는다 · 큰 폴더면 느리다)',
      edits: [
        {
          file: 'scripts/stage-deps.sh',
          from: '  mv "$src" "$dst" 2> /dev/null || {',
          to: '  cp -r "$src" "$dst" 2> /dev/null || {',
        },
      ],
      tests: ['test/stage-deps.test.ts'],
      expect: [/^옛 것은 둘 곳으로/],
    },
    {
      id: 'D9',
      name: 'drop 이 옛 것을 지우지 않음',
      edits: [
        {
          file: 'scripts/stage-deps.sh',
          from: '  rm -rf "$3"\n',
          to: '  :\n',
        },
      ],
      tests: ['test/stage-deps.test.ts'],
      expect: [/^worktree 와 옛 것을 치운다/],
    },
    {
      id: 'D10',
      name: 'a version-only lock change counts as a dependency change again (the 0.1.1 deploy)',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: 'deps_changed package-lock.json && DEPS_PARTS+=(.)',
          to: 'changed package-lock.json && DEPS_PARTS+=(.)',
        },
      ],
      tests: ['test/deploy-live.test.ts'],
      expect: [/^⑮ /],
    },
    {
      id: 'D11',
      name: 'the comparison ignores the whole root entry, so a changed dependency range looks like a version bump',
      edits: [
        {
          file: 'scripts/deploy-live.sh',
          from: 'delete lock.packages[""].version;',
          to: 'delete lock.packages[""];',
        },
      ],
      tests: ['test/deploy-live.test.ts'],
      expect: [/^⑮ /],
    },
    {
      id: 'D12',
      name: 'a change in the scenario engine restarts the hub but does not build the dashboard, which contains it too',
      edits: [{ file: 'scripts/deploy-live.sh', from: 'changed hub-ui src/scenarios/engine src/scenarios/samples', to: 'changed hub-ui src/scenarios/samples' }],
      tests: ['test/deploy-live.test.ts'],
      expect: [/^⑯ /, /^⑰ /],
    },
    {
      id: 'D13',
      name: 'new samples, or a new contract between the hub and the dashboard, stay in the old build of the dashboard',
      edits: [{ file: 'scripts/deploy-live.sh', from: 'src/scenarios/engine src/scenarios/samples src/scenarios/wire.ts "$NOT_CODE"', to: 'src/scenarios/engine "$NOT_CODE"' }],
      tests: ['test/deploy-live.test.ts'],
      expect: [/^⑯ /],
    },
  ],
} satisfies MutationBundle;
