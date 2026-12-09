// 관리 탭 3단계 D4 파일 꼬리표(11-21 · 기획 3판 #2721 09 절 · src/files/tags.ts · routes/files.ts · store.ts listFiles onlyIds · change-token) —
//   시험 test/file-tags.test.ts(+ 토큰 = test/change-token.test.ts).
// 지키는 것: 글자 정리 · 검사(NFC · 공백 · 보이지 않는 글자 · 길이 = 코드 포인트) · 달기 · 떼기(상한 = 끝 수 · 같은 것 더하고 빼기 거절 · 살아 있는 파일만) ·
//   워크스페이스 꼬리표 · 거르기(살아 있는 파일 · 그 워크스페이스) · GET /files 거르기 = limit 자르기 전 · 잘못된 거르개 400 · 토큰 identity 에 tag ·
//   PATCH 사설망 문 · 바뀐 때만 로그 · 감시 표.
// 돌리기 = npm run mutate -- file-tags
import type { MutationBundle } from './types';

const T = 'src/files/tags.ts';
const R = 'src/api/routes/files.ts';
const S = 'src/files/store.ts';
const CT = 'src/api/change-token.ts';
const CTT = 'test/change-token.test.ts';

export default {
  about: '파일 꼬리표 — 글자 규칙 · 달기 · 떼기 상한 · 워크스페이스 꼬리표 · 거르기(상한 전) · REST 문 · 로그 · 토큰',
  tests: ['test/file-tags.test.ts'],
  mutations: [
    {
      id: 'FT1',
      name: 'NFC 정리를 안 한다',
      edits: [{ file: T, from: "  const s = raw.normalize('NFC').replace(", to: '  const s = raw.replace(' }],
      expect: [/NFC · 탭 · 줄바꿈 = 공백/],
    },
    {
      id: 'FT2',
      name: '안 공백을 한 칸으로 줄이지 않는다',
      edits: [{ file: T, from: "  const tag = s.trim().replace(/\\s+/g, ' ');", to: '  const tag = s.trim();' }],
      expect: [/NFC · 탭 · 줄바꿈 = 공백/],
    },
    {
      id: 'FT3',
      name: '⭐ 보이지 않는 글자(방향 제어 등)를 받는다',
      edits: [{ file: T, from: '  if (INVISIBLE.test(s)) return', to: '  if (false as boolean) return' }],
      expect: [/보이지 않는 글자/],
    },
    {
      id: 'FT4',
      name: '32자 꼬리표를 거절한다(상한 하나 어긋남)',
      edits: [{ file: T, from: '  if (n > TAG_MAX_CHARS) return', to: '  if (n >= TAG_MAX_CHARS) return' }],
      expect: [/길이 1 ~ 32자/],
    },
    {
      id: 'FT5',
      name: '길이를 UTF-16 단위로 센다(그림 글자 32자 거절)',
      edits: [{ file: T, from: '  const n = Array.from(tag).length;', to: '  const n = tag.length;' }],
      expect: [/길이 1 ~ 32자/],
    },
    {
      id: 'FT6',
      name: '⭐ 파일당 상한을 안 본다',
      edits: [{ file: T, from: '      if (final.length > TAG_MAX_PER_FILE)\n', to: '      if (false as boolean)\n' }],
      expect: [/파일당 10개/],
    },
    {
      id: 'FT7',
      name: '상한을 더하는 수로만 본다(빼면서 더하기 · 있는 것 더하기를 잘못 센다)',
      edits: [{ file: T, from: '      if (final.length > TAG_MAX_PER_FILE)\n', to: '      if (have.length + add.length > TAG_MAX_PER_FILE)\n' }],
      expect: [/파일당 10개/],
    },
    {
      id: 'FT8',
      name: '같은 꼬리표를 더하고 빼도 받는다',
      edits: [{ file: T, from: '  if (both !== undefined) return refuse(', to: '  if (false as boolean) return refuse(' }],
      expect: [/같은 꼬리표를 더하고 빼면 거절/],
    },
    {
      id: 'FT9',
      name: '지운 파일에도 단다',
      edits: [{ file: T, from: "  if (file.status !== 'active') return refuse(410,", to: "  if (false as boolean) return refuse(410," }],
      expect: [/살아 있는 파일만/, /거절 — 본문 400/],
    },
    {
      id: 'FT10',
      name: '워크스페이스 꼬리표가 지운 파일까지 센다',
      edits: [{ file: T, from: "        WHERE f.workspace_id = ? AND f.status = 'active' GROUP BY t.tag`,", to: '        WHERE f.workspace_id = ? GROUP BY t.tag`,' }],
      expect: [/워크스페이스 꼬리표 = 살아 있는 파일/],
    },
    {
      id: 'FT11',
      name: '⭐ 거르기가 워크스페이스를 안 본다',
      edits: [{ file: T, from: "        WHERE t.tag = ? AND f.workspace_id = ? AND f.status = 'active'`,", to: "        WHERE t.tag = ? AND ? IS NOT NULL AND f.status = 'active'`," }],
      expect: [/거르기 = 그 워크스페이스의 살아 있는 파일/],
    },
    {
      id: 'FT12',
      name: '⭐ listFiles 가 거르개(onlyIds)를 무시한다',
      edits: [{ file: S, from: '    if (opts.onlyIds && !opts.onlyIds.has(file.id)) continue;\n', to: '' }],
      expect: [/tag= 는 limit 을 자르기 전에 거른다/],
    },
    {
      id: 'FT13',
      name: '⭐ 상한을 자른 뒤에 거른다(옛 파일에 단 꼬리표가 목록에서 사라진다)',
      edits: [
        {
          file: R,
          from: '    const rows = listFiles(ws, { limit, includePending: true, onlyIds: tag === null ? undefined : fileIdsWithTag(ws, tag) });',
          to: '    const rows = listFiles(ws, { limit, includePending: true }).filter((r) => tag === null || fileIdsWithTag(ws, tag).has(r.file.id));',
        },
      ],
      expect: [/tag= 는 limit 을 자르기 전에 거른다/],
    },
    {
      id: 'FT14',
      name: '잘못된 거르개를 조용히 무시한다(전부를 보인다)',
      edits: [{ file: R, from: '      if (!c.ok) {\n        reply.status(400);\n        return { error: c.error, message: c.message };\n      }\n      tag = c.tag;', to: '      if (c.ok) tag = c.tag;' }],
      expect: [/거르개 글도 같은 정리/],
    },
    {
      id: 'FT15',
      name: '⭐ 변경 토큰 identity 에 거르개가 없다(다른 거르개의 태그로 304)',
      edits: [{ file: R, from: '${cfg.maxBytes}:${tagKey}`,', to: '${cfg.maxBytes}`,' }],
      tests: [CTT],
      expect: [/꼬리표 달기\(0048/],
    },
    {
      id: 'FT16',
      name: '⭐ 목록 토큰이 꼬리표 표를 안 듣는다',
      edits: [{ file: R, from: "        ['hub_files', 'hub_file_versions', 'hub_file_tags'],", to: "        ['hub_files', 'hub_file_versions']," }],
      tests: [CTT],
      expect: [/꼬리표 달기\(0048/],
    },
    {
      id: 'FT17',
      name: '감시 표 목록에서 꼬리표 표를 뺀다(대시보드가 안 깨어난다)',
      edits: [{ file: CT, from: "  'hub_file_tags',\n  // 리포트 대분류", to: '  // 리포트 대분류' }],
      tests: [CTT],
    },
    {
      id: 'FT18',
      name: '⭐ PATCH 에 사설망 문이 없다',
      edits: [{ file: R, from: "  app.patch<{ Params: { id: string }; Body: { add?: unknown; remove?: unknown } }>('/files/:id/tags', async (req, reply) => {\n    if (!isPrivateAddress(clientIpOf(req))) {", to: "  app.patch<{ Params: { id: string }; Body: { add?: unknown; remove?: unknown } }>('/files/:id/tags', async (req, reply) => {\n    if (false as boolean) {" }],
      expect: [/사설망 밖 403/],
    },
    {
      id: 'FT19',
      name: '안 바뀌어도 로그를 남긴다',
      edits: [{ file: R, from: '    if (r.added.length || r.removed.length)\n      log(EV.files.adminTags', to: '    if (true as boolean)\n      log(EV.files.adminTags' }],
      expect: [/안 바뀌면/],
    },
    {
      id: 'FT20',
      name: '목록이 파일마다 꼬리표를 안 싣는다',
      edits: [{ file: R, from: '      files: rows.map((r) => fileJson(r, tagMap.get(r.file.id) ?? [])),', to: '      files: rows.map((r) => fileJson(r, [])),' }],
      expect: [/파일마다 tags/],
    },
  ],
} satisfies MutationBundle;
