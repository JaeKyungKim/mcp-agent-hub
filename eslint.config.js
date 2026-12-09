// Flat ESLint config (CommonJS — package.json "type": "commonjs").
// Scope: backend TypeScript (src/, test/). hub-ui has its own toolchain.
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');

module.exports = tseslint.config(
  {
    // Not linted: deps, build output, the UI app, generated SQL, runtime logs,
    // and plain Node config/launcher scripts (CJS, not part of the TS sources).
    ignores: [
      'node_modules/**',
      'dist/**',
      'hub-ui/**',
      'drizzle/**',
      'logs/**',
      'eslint.config.js',
      'start-server.js',
      'ecosystem.config.js',
      'drizzle.config.ts',
      'test/auth-client/*.mjs', // 실측 하네스의 preload · 단독 서버(노드 그대로 · TS 아님)
      'test/auth-client/results/**', // 실측 하네스가 만드는 결과(gitignore — 저장소 밖 산출물)
      'test/i18n-exp/*.mjs', // 다국어 실험의 허브 preload · 스키마 훑기(노드 그대로 · TS 아님)
      'test/i18n-exp/results/**', // 다국어 실험 결과(gitignore)
      // Claude Code 의 로컬 폴더(settings.local.json · 다른 세션의 worktree) — 공유 체크아웃에서 훑으면 worktree 마다 eslint.config.js 가
      // 실려 typescript-eslint 가 "tsconfigRootDir 후보가 여럿"으로 모든 파일에서 파싱 오류를 낸다(11-09 공유 체크아웃 · 가짜 worktree 로 재현)
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    rules: {
      // Pragmatic for this codebase: `any` is used deliberately in a few
      // duck-typed spots (manifest capture, test fakes). Keep it from blocking.
      '@typescript-eslint/no-explicit-any': 'off',
      // Unused = warn (surfaced, non-blocking); underscore-prefixed = intentional.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },
  {
    // bridge/ = 클라이언트 기계에 복사해 `node` 로 돌리는 의존성 0 단일 파일(CJS) — TS 빌드 밖이라 Node 전역으로 린트한다.
    files: ['bridge/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        module: 'writable',
        process: 'readonly',
        fetch: 'readonly',
        AbortController: 'readonly',
        AbortSignal: 'readonly',
        URL: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setImmediate: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },
  {
    // scripts/ 의 .cjs · .mjs = node 로 바로 돌리는 측정 · 보조 스크립트(TS 빌드 밖 · 예: scripts/hub-env.cjs · dev.cjs) — Node 전역으로 린트한다
    // (10-29 · 백로그 §07 린트 — 그 전엔 전역을 몰라 오류 89 로 `npm run check` 가 린트에서 멈췄다).
    // test/auth-client/*.cjs = 2a-0 실측의 로그 집계 스크립트(node 로 바로 · 11-03) — 같은 꼴이라 여기서(11-04 · 그 전엔 오류 34 로 린트가 멈췄다)
    // scripts/package/ecosystem.config.js = 설치 꾸러미의 pm2 설정(꾸러미 뿌리에 그 이름으로 실린다 · CJS · 11-26 ADR-005 ③)
    files: ['scripts/**/*.cjs', 'scripts/**/*.mjs', 'scripts/package/*.js', 'test/auth-client/*.cjs'],
    languageOptions: {
      globals: {
        require: 'readonly',
        module: 'writable',
        process: 'readonly',
        console: 'readonly',
        __dirname: 'readonly',
        global: 'readonly',
        fetch: 'readonly',
        AbortController: 'readonly',
        URL: 'readonly',
        performance: 'readonly',
        setTimeout: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // src/boot/ = start-server.js 가 tsx 보다 먼저 싣는 기동 모듈(묶은 판 고르기 · 만들기) — TS 를 못 쓰는 자리라 CJS.
    files: ['src/boot/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { require: 'readonly', module: 'writable', process: 'readonly', console: 'readonly', __dirname: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
