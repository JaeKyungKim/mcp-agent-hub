// 판 목록의 자세함 · 판 번호 · 날짜 색인(10-28 · 소유자 "최신판만 · 나머지는 서머리 + 날짜 · 판 선택 API · 대시보드 기능은 유지").
// 시험이 "가볍게 · 대시보드는 그대로 · 번호가 맞게 · 색인 꼴"을 정말 가르는가. 돌리기 = npm run mutate -- report-versions-detail
import type { MutationBundle } from './types';

export default {
  about:
    '판 목록 detail(summary/full) · 판 번호 · get_report version · 색인 0037 — 본문을 판마다 읽는 길로 돌아가면 잡는다',
  tests: ['test/report-versions.test.ts'],
  mutations: [
    {
      id: 'V1',
      name: 'summary 인데 목록 SQL 이 판마다 tag · blocks 를 읽음',
      edits: [
        {
          file: 'src/reports/store.ts',
          from: "${full ? `, ${VERSION_TAG_COLS}` : ''}",
          to: ', ${VERSION_TAG_COLS}',
        },
      ],
      expect: [/summary 는 옛 판의 본문을 안 읽는다/],
    },
    {
      id: 'V2',
      name: '크기를 글자 수(length)로 — 본문을 끝까지 읽는 옛 칸',
      edits: [
        {
          file: 'src/reports/store.ts',
          from: 'octet_length(data) AS size',
          to: 'length(data) AS size',
        },
      ],
      expect: [/size = 본문 바이트/],
    },
    {
      id: 'V3',
      name: '판 번호가 하나 밀림(0 부터)',
      edits: [
        {
          file: 'src/reports/store.ts',
          from: 'version: rows.length - i,',
          to: 'version: rows.length - i - 1,',
        },
      ],
      expect: [/판 번호 — 1 = 첫 판/],
    },
    {
      id: 'V4',
      name: '판 번호 → id 가 하나 밀림(OFFSET version)',
      edits: [
        {
          file: 'src/reports/store.ts',
          from: '.get(workspaceId, name, version - 1)',
          to: '.get(workspaceId, name, version)',
        },
      ],
      expect: [/version=1 = 첫 판/],
    },
    {
      id: 'V5',
      name: 'REST 기본이 summary — 대시보드 판 이력의 ★ 마일스톤이 사라짐',
      edits: [
        {
          file: 'src/api/routes/reports.ts',
          from: "(req.query.detail ?? 'full')",
          to: "(req.query.detail ?? 'summary')",
        },
      ],
      expect: [/\/versions 기본 = full/],
    },
    {
      id: 'V6',
      name: 'MCP 기본이 full — 판마다 본문을 읽는 옛 동작',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: "before_id, detail = 'summary' }) => {",
          to: "before_id, detail = 'full' }) => {",
        },
      ],
      expect: [/detail 을 안 주면 summary/],
    },
    {
      id: 'V7',
      name: '색인에서 id 를 뺌 — 최신본 찾기가 정렬 단계로 판 본문을 전부 읽음',
      edits: [
        {
          file: 'drizzle/0037_reports_ws_name_id_created.sql',
          from: '(`workspace_id`,`name`,`id`,`created_at`);',
          to: '(`workspace_id`,`name`,`created_at`);',
        },
      ],
      expect: [/최신본\(본문 포함\)도 정렬 단계 없음/],
    },
    {
      id: 'V8',
      name: '옛 (workspace_id, name) 색인을 안 지움 — SQLite 가 그것을 골라 날짜를 본문에서 읽음',
      edits: [
        {
          file: 'drizzle/0037_reports_ws_name_id_created.sql',
          from: 'DROP INDEX IF EXISTS `idx_reports_ws_name`;',
          to: '',
        },
      ],
      expect: [/옛 \(workspace_id, name\) 색인은 없다/],
    },
    {
      id: 'V9',
      name: 'version 을 id 와 함께 줘도 거절하지 않음',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: 'if (version != null && (id != null || !workspace || !name)) {',
          to: 'if (false) {',
        },
      ],
      expect: [/version 은 workspace \+ name 과만/],
    },
  ],
} satisfies MutationBundle;
