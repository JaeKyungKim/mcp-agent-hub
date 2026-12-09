// C4a · C4b 묶은 판(빈칸 줄이기 · 0xFF 넘는 글자 0) · sharp 는 첫 업로드 때 동적 import · 묶은 판의 DB 읽기 · 쓰기 길(D · 11-23)
// 옮김: 세션 임시 폴더의 mutate-c4ab.cjs · mutate-c4a-real.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- live-bundle
import type { MutationBundle } from './types';

export default {
  about: 'C4a · C4b 묶은 판(빈칸 줄이기 · 0xFF 넘는 글자 0) · sharp 는 첫 업로드 때 동적 import · 묶은 판의 DB 읽기 · 쓰기 길',
  tests: ['test/live-bundle.test.ts', 'test/report-images-lazy.test.ts'],
  mutations: [
    {
      id: 'M1',
      name: 'minifyWhitespace 를 뺌(주석 한글이 묶은 판에 남는다)',
      edits: [{ file: 'src/boot/live-bundle.cjs', from: '  minifyWhitespace: true,\n', to: '' }],
      tests: ['test/live-bundle.test.ts'],
      expect: [/진짜로 묶어|묶은 판이 격리/],
    },
    {
      id: 'M4',
      name: '템플릿을 낮추지 않는다(태그 템플릿 tr`…` 의 한글이 묶은 판에 남는다 — 다국어 2단계)',
      edits: [{ file: 'src/boot/live-bundle.cjs', from: "  supported: { 'template-literal': false },\n", to: '' }],
      tests: ['test/live-bundle.test.ts'],
      expect: [/진짜로 묶어|묶은 판이 격리/],
    },
    {
      id: 'M2',
      name: '따옴표 정규식을 글자 그대로',
      edits: [
        {
          file: 'src/context/near-miss.ts',
          from: "const QUOTES = /['`\\u00B4\\u2018-\\u201F\\u2032\\u2033]/g;",
          to: "const QUOTES = /['`´‘-‟′″]/g;",
        },
      ],
      tests: ['test/live-bundle.test.ts'],
      expect: [/진짜로 묶어|묶은 판이 격리/],
    },
    {
      id: 'M3',
      // 타입 자리에만 쓰이면 컴파일러가 import 를 지워 실행은 안 바뀐다(①로는 못 잡는다 — 그래서 M3' 와 소스 검사 ③ 이 있다)
      name: 'sharp 값 import 되살림(소스 검사 ③ 이 잡는다)',
      edits: [
        {
          file: 'src/api/routes/images.ts',
          from: "import type sharp from 'sharp';",
          to: "import sharp from 'sharp';",
        },
      ],
      tests: ['test/report-images-lazy.test.ts'],
      expect: [/^③ images\.ts 는 sharp 를 타입으로만/],
    },
    {
      id: "M3'",
      name: '값 import + sharp(raw, …) 직접 호출(타입 자리만 쓰면 컴파일러가 import 를 지워 아무것도 안 바뀐다)',
      edits: [
        {
          file: 'src/api/routes/images.ts',
          from: "import type sharp from 'sharp';",
          to: "import sharp from 'sharp';",
        },
        {
          file: 'src/api/routes/images.ts',
          from: 'const pipeline = sharpFn(raw, {',
          to: 'const pipeline = sharp(raw, {',
        },
      ],
      tests: ['test/report-images-lazy.test.ts'],
      expect: [/^① 이미지 라우트/],
    },
    // ── D: 묶은 판의 DB 길(11-23 백로그 §08 — ④ 가 표 있는 시험 DB 사본에 심은 줄을 읽고 기동 기록을 본다 · 옛 ④ 는 둘 다 놓쳤다) ──
    {
      id: 'D1',
      name: '기동 기록을 안 쓴다(DB 쓰기 길 — 오류 줄도 없다)',
      edits: [{ file: 'src/index.ts', from: '  noteHubBoot(BUILD, readAliveAt());\n', to: '' }],
      tests: ['test/live-bundle.test.ts'],
      expect: [/진짜로 묶어|묶은 판이 격리/],
    },
    {
      id: 'D2',
      name: '워크스페이스의 마지막 메시지를 안 찾는다(DB 읽기 길 — drizzle 자리표시 prepare)',
      edits: [
        {
          file: 'src/messaging/last-message.ts',
          from: '  if (workspaceIds.length === 0) return result;\n  const maxId = db',
          to: '  return result;\n  const maxId = db',
        },
      ],
      tests: ['test/live-bundle.test.ts'],
      expect: [/진짜로 묶어|묶은 판이 격리/],
    },
  ],
} satisfies MutationBundle;
