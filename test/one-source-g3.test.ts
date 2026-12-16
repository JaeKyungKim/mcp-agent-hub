// 3차 점검 묶음 G3 "중복 함수 · 조각을 하나로"(리포트 #2211 §05 · 2026-11-13) — 합친 정본 하나를 쓰는 곳이 모두 그것을 쓰고(배선 ·
// 동작) · 손 베낌이 다시 생기지 않는다(소스).
//   A = 소스 — 정본 밖에 같은 판정 · 정규식 · 칸 목록이 다시 생기면 빨강(쓰는 곳은 정본 이름을 부른다)
//   B = 동작 — 쓰는 곳마다 정본의 답이 그대로 나온다(바탕 판 22c49f9 의 응답과 바이트까지 같은 꼴 · 문구 · 칸 순서)
//   1 기능 가이드 목록 파이프라인 · 2 from_agent_id 감싸기 · 3 related 링크 · 4 파일 판 칸 · 5 현지 날짜 · 6 SQLite 시각 ·
//   7 서로게이트 · 8 JSON 배열 · 9 경로 조각 · JSON 같다 · 10 번호 맞추기 · Bearer
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

import { db, sqlite } from '../src/db';
import { workspaces, projects, agents, hubProjects } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { normalizeTimestamps } from '../src/api/helpers';
import { makeToolHarness, type ToolResult } from './helpers';
import { setLogSinksForTest } from '../src/util/log';
import { pinSessionAgent } from '../src/mcp/session-identity';
import * as fileTools from '../src/tools/files';
import * as machineTools from '../src/tools/machines';
import {
  registerSetReportStatus,
  registerRegisterReport,
  registerGetReport,
} from '../src/tools/report';
import { registerUpdateReportBlocks } from '../src/tools/report-update';
import { registerSetFeatureGuide } from '../src/tools/feature-guide/write';
import { registerLinkFeatureGuide } from '../src/tools/feature-guide/patch';
import { registerListFeatureGuides } from '../src/tools/feature-guide/read';
import { registerSetTech, registerLinkTech } from '../src/tools/tech/curate';
import { registerSetContext } from '../src/tools/set-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { listFreshnessById } from '../src/feature-guides/guide-view';
import { nextLinkIds, slugSegments, type GuideNode } from '../src/feature-guides/nodes';
import { normalizeCategoryPath } from '../src/tech/category-nodes';
import { normalizeCategory } from '../src/tech/nodes';
import { localDate, normalizeTs } from '../src/util/local-time';
import { entryTime, foldEntries, windowStart } from '../src/entries/fold';
import { dayRange } from '../src/flow/day';
import { decorateRows } from '../src/reports/status-sql';
import { countAuthSession } from '../src/auth/oauth/store';
import { isHighSurrogate, isLowSurrogate, splitsPair } from '../src/util/surrogate';
import { chunkLongText } from '../src/search/chunk';
import { windowAt } from '../src/tools/response-budget';
import { findNearMisses, setNearMissLimitsForTest } from '../src/context/near-miss';
import { createPairing, decidePairing, clearPairingsForTest } from '../src/auth/oauth/pairing';
import {
  browserRequestFor,
  decideBrowserRequest,
  clearBrowserRequestsForTest,
} from '../src/auth/oauth/new-browser';
import { freeNumber, decideByNumber } from '../src/auth/oauth/number-match';
import { bearerOf } from '../src/auth/bearer';
import { pairPollRequest } from '../src/auth/oauth/pair-api';
import { mcpGateVerdict } from '../src/auth/mcp-gate';
import { shellAuthOf } from '../src/auth/principal';

// 허브가 도는 시간대로 고정 — 현지 날짜와 UTC 날짜가 갈라지는 자리(자정 둘레 · B5)를 어느 PC 에서 돌려도 같게(시험 때 Date 가 읽는다)
process.env.TZ = 'Asia/Seoul';

const ROOT = process.cwd();
const rel = (p: string) => relative(ROOT, p).replace(/\\/g, '/');
function srcFiles(dir = join(ROOT, 'src')): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}
const SRC = srcFiles().map((p) => ({
  rel: rel(p),
  text: readFileSync(p, 'utf8').replace(/\r\n/g, '\n'),
}));
const read = (r: string) => SRC.find((f) => f.rel === r)?.text ?? assert.fail(`${r} 없음`);
/** 정규식에 맞는 src 파일(정본만 남아야 한다) */
const holders = (re: RegExp) => SRC.filter((f) => re.test(f.text)).map((f) => f.rel);

// ── A. 소스 — 정본 하나 · 베낀 것 0 ────────────────────────────────────────────
describe('A 정본 하나 — 베낀 것이 다시 생기지 않는다', () => {
  test('A0 걸음이 돌았다 — src 를 다 읽었다', () => {
    assert.ok(SRC.length > 200, `src 파일 ${SRC.length}`);
  });

  test('A1 기능 가이드 목록 — 저장소 묶음 파이프라인은 guide-view.ts 하나 · 두 입구가 그것을 부른다', () => {
    assert.deepEqual(holders(/const byRepo = new Map/), ['src/feature-guides/guide-view.ts']);
    for (const r of ['src/tools/feature-guide/read.ts', 'src/api/routes/feature-guides.ts']) {
      assert.match(read(r), /await listFreshnessById\(/, `${r} 가 listFreshnessById 를 안 부른다`);
      assert.doesNotMatch(
        read(r),
        /computeFreshnessBatch/,
        `${r} 가 묶음 git 을 스스로 부른다(베낀 파이프라인)`,
      );
    }
  });

  test('A2 from_agent_id 감싸기 — 거절 문구 · 세션 대조 · 기록은 caller-check.ts 하나', () => {
    // 네 툴 파일에는 거절 문구 · 세션 대조 · 기록이 없다(register_agent 의 identity_mismatch 는 다른 규칙 — 등록 신원 · 범위 밖)
    const FOUR = [
      'src/tools/files.ts',
      'src/tools/machines.ts',
      'src/tools/report.ts',
      'src/tools/report-update.ts',
    ];
    for (const re of [
      /'identity_mismatch'/,
      /'agent_not_in_workspace'/,
      /'from_agent_id_required'/,
      /resolvePrincipal\(\{ claimedAgent/,
      /\.identityMismatch/,
    ])
      assert.deepEqual(
        holders(re).filter((r) => FOUR.includes(r) || r === 'src/tools/caller-check.ts'),
        ['src/tools/caller-check.ts'],
        String(re),
      );
    assert.deepEqual(holders(/EV\.(files|machines|reports)\.identityMismatch/), [
      'src/tools/caller-check.ts',
    ]);
    assert.match(
      read('src/tools/files.ts'),
      /callerRefusal\('files', \{ tool, agentId, extra, ws \}\)/,
    );
    assert.match(
      read('src/tools/machines.ts'),
      /callerRefusal\('machines', \{ tool, agentId, extra \}\)/,
    );
    assert.match(
      read('src/tools/report.ts'),
      /callerRefusal\('reports', \{ tool: 'set_report_status', agentId: from_agent_id, extra, ws: workspace \}\)/,
    );
    assert.match(
      read('src/tools/report-update.ts'),
      /callerRefusal\('reports', \{ tool: 'update_report_blocks', agentId: from_agent_id, extra, ws: workspace \}\)/,
    );
  });

  test('A3 related 링크 — add · remove · replace 는 nextLinkIds 하나', () => {
    assert.deepEqual(holders(/new Set\(\[\.\.\.current, \.\.\.resolvedIds\]\)/), [
      'src/feature-guides/nodes.ts',
    ]);
    for (const r of ['src/tools/feature-guide/patch.ts', 'src/tools/tech/curate.ts'])
      assert.match(read(r), /const nextIds = nextLinkIds\(current, resolvedIds, m\);/, r);
  });

  test('A4 파일 판 칸 아홉 — versionView 하나(REST 그대로 · MCP snakeKeys)', () => {
    assert.deepEqual(holders(/uploadedBy: v\.uploadedBy/), ['src/files/store.ts']);
    // 판 목록의 손 snake 칸(다운로드 응답 · 파일 목록 줄은 다른 꼴이라 따로 있다)
    assert.deepEqual(holders(/base_version: v\.baseVersion|deleted_at: v\.deletedAt/), []);
    assert.match(read('src/api/routes/files.ts'), /listVersions\(file\.id\)\.map\(versionView\)/);
    assert.match(
      read('src/tools/files.ts'),
      /listVersions\(file\.id\)\.map\(\(v\) => snakeKeys\(versionView\(v\)\)\)/,
    );
  });

  test('A5 허브 현지 날짜 YYYY-MM-DD — util/local-time.ts localDate 하나', () => {
    assert.deepEqual(
      holders(
        /getFullYear\(\)\}-\$\{\w+\(\w+\.getMonth\(\) \+ 1\)\}-\$\{\w+\(\w+\.getDate\(\)\)\}/,
      ),
      ['src/util/local-time.ts'],
    );
  });

  test('A6 SQLite 시각 정규식 — util/local-time.ts normalizeTs 하나', () => {
    assert.deepEqual(holders(/\\d\{2\}:\\d\{2\}:\\d\{2\}\(\\\.\\d\+\)\?\$/), [
      'src/util/local-time.ts',
    ]);
    assert.match(
      read('src/api/helpers.ts'),
      /if \(typeof value === 'string'\) return normalizeTs\(value\);/,
    );
    assert.match(read('src/entries/fold.ts'), /Date\.parse\(normalizeTs\(createdAt\)\)/);
  });

  test('A7 서로게이트 범위 — util/surrogate.ts 하나', () => {
    assert.deepEqual(holders(/0x[dD][89aAbBcCdDeEfF]00|0x[dD][bBfF][fF][fF]/), [
      'src/util/surrogate.ts',
    ]);
    // (기본 글 창 util/limit.ts sliceText 가 이 판정을 쓰는 것은 동작이 바뀌는 따로 커밋 — test/slice-text-surrogate.test.ts)
    for (const r of [
      'src/context/near-miss.ts',
      'src/reports/block-ops.ts',
      'src/search/chunk.ts',
      'src/tools/report.ts',
      'src/tools/response-budget.ts',
    ])
      assert.match(
        read(r),
        /from '\.\.?\/(util\/)?surrogate'|from '\.\/surrogate'/,
        `${r} 가 정본을 안 가져온다`,
      );
  });

  test('A8 JSON 배열 파싱(서버) — feature-guides/nodes.ts parseJsonArray 하나', () => {
    assert.doesNotMatch(read('src/api/routes/showcase.ts'), /JSON\.parse/);
    assert.match(read('src/api/routes/showcase.ts'), /parseJsonArray<unknown>\(v\)\.map\(String\)/);
  });

  test('A9 경로 조각 · JSON 같다 — slugSegments · parseValue 하나', () => {
    assert.deepEqual(holders(/\.split\('\/'\)\s*\n?\s*\.map\(\(s\) => s\.trim\(\)\)/), [
      'src/feature-guides/nodes.ts',
    ]);
    assert.doesNotMatch(read('src/tech/category-nodes.ts'), /function catSegments/);
    assert.match(read('src/tech/nodes.ts'), /return normalizeCategoryPath\(cat\);/);
    assert.deepEqual(
      holders(/JSON\.parse\(t\);\s*\n\s*return d !== null && typeof d === 'object'/),
      [],
    );
    assert.match(read('src/context/near-miss.ts'), /parseValue\(value\)\.isJson/);
    assert.match(
      read('src/tools/patch-context.ts'),
      /const isJson = \(v: string\): boolean => parseValue\(v\)\.isJson;/,
    );
  });

  test('A10 번호 맞추기 · Bearer — number-match.ts · bearer.ts 하나', () => {
    assert.deepEqual(holders(/randomInt\(100\)/), ['src/auth/oauth/number-match.ts']);
    assert.deepEqual(holders(/return 'wrong_number'/), ['src/auth/oauth/number-match.ts']);
    assert.deepEqual(holders(/\^Bearer \+\(/), ['src/auth/bearer.ts']);
    for (const r of [
      'src/auth/mcp-gate.ts',
      'src/auth/principal.ts',
      'src/auth/oauth/pair-api.ts',
      'src/auth/oauth/script-pickup-api.ts',
    ])
      assert.match(read(r), /bearerOf\(/, r);
  });
});

// ── B. 동작 — 쓰는 곳마다 정본의 답 ───────────────────────────────────────────
const WS = 'g3-one-ws';
const OTHER = 'g3-one-other';
const A = 'g3o-a';
const A1 = 'g3o-a-child';
const B = 'g3o-b';
const DEAD = 'g3o-dead';
const X = 'g3o-x';
const FILES_DIR = mkdtempSync(join(tmpdir(), 'g3-one-files-'));
process.env.HUB_FILES_DIR = FILES_DIR;

const { handlers, call } = makeToolHarness([
  fileTools.registerRequestFileUpload,
  fileTools.registerRequestFileUpdate,
  fileTools.registerRequestFileDownload,
  fileTools.registerListFiles,
  fileTools.registerListFileVersions,
  machineTools.registerJoinMachine,
  machineTools.registerLeaveMachine,
  registerRegisterReport,
  registerGetReport,
  registerSetReportStatus,
  registerUpdateReportBlocks,
  registerSetFeatureGuide,
  registerLinkFeatureGuide,
  registerListFeatureGuides,
  registerSetTech,
  registerLinkTech,
  registerSetContext,
  registerPatchContext,
]);
const callIn = async (sid: string | undefined, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (
      (await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(
        args,
        sid ? { sessionId: sid } : undefined,
      )) as ToolResult
    ).content[0].text,
  );

let app: FastifyInstance;
const lines: string[] = [];
let restoreSinks: () => void;
const madeDirs: string[] = [FILES_DIR];

before(async () => {
  restoreSinks = setLogSinksForTest({
    out: (l: string) => lines.push(l),
    err: (l: string) => lines.push(l),
  });
  db.insert(workspaces).values({ id: WS, name: 'g3' }).run();
  db.insert(workspaces).values({ id: OTHER, name: 'g3 other' }).run();
  db.insert(projects).values({ id: 'g3o-p', workspaceId: WS, name: 'p' }).run();
  db.insert(projects).values({ id: 'g3o-op', workspaceId: OTHER, name: 'p' }).run();
  const agent = (id: string, ws: string, p: string, extra: Record<string, unknown> = {}) =>
    db
      .insert(agents)
      .values({
        id,
        workspaceId: ws,
        projectId: p,
        laptop: 'l',
        sessionId: 's-' + id,
        status: 'online',
        ...extra,
      } as typeof agents.$inferInsert)
      .run();
  agent(A, WS, 'g3o-p');
  agent(A1, WS, 'g3o-p', { parentAgentId: A });
  agent(B, WS, 'g3o-p');
  agent(DEAD, WS, 'g3o-p', { status: 'deleted' });
  agent(X, OTHER, 'g3o-op');
  pinSessionAgent('g3-sid-a', {
    method: 'tools/call',
    params: { name: 'request_file_upload', arguments: { from_agent_id: A } },
  });
  app = await buildApiApp();
});
after(async () => {
  restoreSinks();
  await app.close();
  for (const d of madeDirs) rmSync(d, { recursive: true, force: true });
});
const rest = async (url: string) => {
  const r = await app.inject({ method: 'GET', url });
  return { status: r.statusCode, body: JSON.parse(r.body) };
};

describe('B 동작 — 쓰는 곳마다 정본의 답', () => {
  test('B1 기능 가이드 목록 — 프로젝트마다 한 번 해석 · 결과는 id 로 · MCP 와 REST 가 같은 freshness', async () => {
    // 가짜 해석기 — 저장소 없음(no_repo) · 부른 횟수
    const asked: string[] = [];
    const node = (id: string, project: string | null) =>
      ({
        id,
        project,
        anchorCommit: 'a'.repeat(40),
        keyFiles: '[]',
        kind: 'guide',
      }) as unknown as GuideNode;
    const fresh = await listFreshnessById(
      [node('n1', 'p'), node('n2', 'p'), node('n3', null), node('n4', 'q')],
      async (p) => {
        asked.push(p);
        return { repoPath: null, ref: 'HEAD' };
      },
    );
    assert.deepEqual(
      asked,
      ['p', '', 'q'],
      '프로젝트마다 한 번(같은 프로젝트는 다시 안 부른다 · 없음 = 빈 이름)',
    );
    assert.deepEqual([...fresh.keys()].sort(), ['n1', 'n2', 'n3', 'n4']);
    for (const v of fresh.values())
      assert.deepEqual(v, { freshness: { state: 'no_repo' }, commitsSince: null });

    // 진짜 저장소 — 두 입구가 같은 함수로 같은 답(가이드마다 다른 상태여야 자리가 바뀐 것을 잡는다)
    const repo = mkdtempSync(join(tmpdir(), 'g3-one-repo-'));
    madeDirs.push(repo);
    const git = (...a: string[]) =>
      execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'core.autocrlf', 'false');
    const commit = (files: Record<string, string>) => {
      for (const [p, body] of Object.entries(files)) {
        mkdirSync(dirname(join(repo, p)), { recursive: true });
        writeFileSync(join(repo, p), body);
      }
      git('add', '-A');
      git(
        '-c',
        'user.email=t@t.local',
        '-c',
        'user.name=t',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-q',
        '-m',
        'c',
      );
      return git('rev-parse', 'HEAD');
    };
    const C1 = commit({ 'a.ts': '1', 'b.ts': '1' });
    const C2 = commit({ 'a.ts': '2' });
    const saved = process.env.FEATURE_GUIDE_REPOS;
    process.env.FEATURE_GUIDE_REPOS = JSON.stringify({ [WS]: repo });
    try {
      for (const [k, f, c, p] of [
        ['drifted', 'a.ts', C1, 'pa'],
        ['steady', 'b.ts', C1, 'pb'],
        ['grp/moved', 'gone.ts', C2, 'pa'],
        ['grp/head', 'a.ts', C2, 'pc'],
      ] as const) {
        const r = await call('set_feature_guide', {
          workspace: WS,
          feature_key: k,
          summary: k,
          key_files: [{ path: f }],
          anchor_commit: c,
          from_agent_id: A,
          project: p,
        });
        assert.ok(!r.error, JSON.stringify(r));
      }
      const want = { drifted: 'drift', steady: 'fresh', 'grp/moved': 'moved', 'grp/head': 'fresh' };
      const mcp = await call('list_feature_guides', { workspace: WS });
      const mcpStates = Object.fromEntries(
        mcp.guides
          .filter((g: { kind: string }) => g.kind !== 'folder')
          .map((g: { feature_key: string; freshness: string }) => [g.feature_key, g.freshness]),
      );
      assert.deepEqual(mcpStates, want, 'MCP list_feature_guides');
      const r = await rest(`/workspaces/${WS}/feature-guides`);
      const restStates = Object.fromEntries(
        r.body.data.map((g: { featureKey: string; freshness: string }) => [
          g.featureKey,
          g.freshness,
        ]),
      );
      assert.deepEqual(restStates, want, 'REST /feature-guides');
      const drifted = mcp.guides.find((g: { feature_key: string }) => g.feature_key === 'drifted');
      assert.equal(drifted.changed_count, 1);
      assert.equal(drifted.commits_since_anchor, 1);
      // ref 가 다르면 다른 묶음 — 같은 저장소라도 옛 가지(C1)에 대어 재면 C2 앵커는 diverged
      git('branch', 'old', C1);
      const at = (id: string) =>
        ({
          id,
          project: id,
          anchorCommit: C2,
          keyFiles: JSON.stringify([{ path: 'a.ts' }]),
          kind: 'guide',
        }) as unknown as GuideNode;
      const byRef = await listFreshnessById([at('x'), at('y')], async (p) => ({
        repoPath: repo,
        ref: p === 'y' ? 'refs/heads/old' : 'HEAD',
      }));
      assert.deepEqual(
        [byRef.get('x')?.freshness.state, byRef.get('y')?.freshness.state],
        ['fresh', 'diverged'],
      );
    } finally {
      if (saved === undefined) delete process.env.FEATURE_GUIDE_REPOS;
      else process.env.FEATURE_GUIDE_REPOS = saved;
    }
  });

  test('B2 from_agent_id 감싸기 — 영역마다 바탕 판과 같은 code · 문구 · 순서 · 기록', async () => {
    const notMember = (id: string, tail = '') =>
      `${id} 는 ${WS} 에 등록된 에이전트가 아닙니다 — from_agent_id 에는 register_agent 가 준 자기 ID 를 넣으세요${tail}.`;
    const FILE_TAIL = '(보관소는 자기 워크스페이스 것만 씁니다)';
    const mismatchWith = (tail: string) =>
      `이 세션은 ${A} 로 일하고 있습니다(이 연결에서 처음 쓴 ID) — from_agent_id 는 그 에이전트(또는 그 파생 역할)여야 합니다.${tail} 다른 에이전트로 일하려면 허브 연결을 새로 여세요(Claude Code = /mcp 에서 다시 연결).`;
    const mismatch = mismatchWith('');
    const required = 'from_agent_id 에 자기 에이전트 ID 를 넣으세요.';
    const wsGone = '워크스페이스 nope가 존재하지 않습니다.';
    const notFound = (id: string) =>
      `${id} 는 등록된 에이전트가 아닙니다 — register_agent 가 준 자기 ID 를 넣으세요.`;
    type Case = { sid?: string; ws: string; id: string };
    const tools: Array<{
      name: string;
      args: (c: Case) => Record<string, unknown>;
      expect: (c: Case) => [string, string] | 'pass';
    }> = [
      {
        name: 'request_file_upload',
        args: (c) => ({
          workspace: c.ws,
          name: 'n.txt',
          scope: 'workspace',
          from_agent_id: c.id,
          size: 3,
        }),
        expect: (c) =>
          c.ws === 'nope'
            ? ['workspace_not_found', wsGone]
            : c.id === ''
              ? ['from_agent_id_required', required]
              : [X, DEAD, 'ghost'].includes(c.id)
                ? ['agent_not_in_workspace', notMember(c.id, FILE_TAIL)]
                : c.id === B && c.sid
                  ? [
                      'identity_mismatch',
                      mismatchWith(' 다른 에이전트의 ID 로 파일에 접근하지 마세요.'),
                    ]
                  : 'pass',
      },
      {
        name: 'set_report_status',
        args: (c) => ({
          workspace: c.ws,
          name: 'g3-none',
          state: 'on_hold',
          reason: 'r',
          from_agent_id: c.id,
        }),
        expect: (c) =>
          c.ws === 'nope'
            ? ['workspace_not_found', wsGone]
            : ['', X, DEAD, 'ghost'].includes(c.id)
              ? ['agent_not_in_workspace', notMember(c.id)] // 빈 ID 도 소속 확인이(옛 그대로)
              : c.id === B && c.sid
                ? ['identity_mismatch', mismatch]
                : 'pass',
      },
      {
        name: 'update_report_blocks',
        args: (c) => ({
          workspace: c.ws,
          name: 'g3-none',
          from_agent_id: c.id,
          base_id: 1,
          ops: [{ op: 'remove', i: 0 }],
        }),
        expect: (c) =>
          c.ws === 'nope'
            ? ['workspace_not_found', wsGone]
            : ['', X, DEAD, 'ghost'].includes(c.id)
              ? ['agent_not_in_workspace', notMember(c.id)]
              : c.id === B && c.sid
                ? ['identity_mismatch', mismatch]
                : 'pass',
      },
      {
        name: 'join_machine',
        args: (c) => ({ fingerprint: 'bad', name: 'm', from_agent_id: c.id }),
        expect: (c) =>
          c.id === ''
            ? ['from_agent_id_required', required]
            : [DEAD, 'ghost'].includes(c.id)
              ? ['agent_not_found', notFound(c.id)] // 머신 = 워크스페이스를 안 본다(X 는 통과)
              : c.id === B && c.sid
                ? ['identity_mismatch', mismatch]
                : 'pass',
      },
    ];
    const cases: Case[] = [
      { ws: 'nope', id: '' },
      { ws: 'nope', id: A },
      { ws: WS, id: '' },
      { ws: WS, id: 'ghost' },
      { ws: WS, id: X },
      { ws: WS, id: DEAD },
      { sid: 'g3-sid-a', ws: WS, id: B },
      { sid: 'g3-sid-a', ws: WS, id: A1 },
      { sid: 'g3-sid-a', ws: WS, id: A },
      { ws: WS, id: B },
    ];
    lines.length = 0;
    for (const t of tools) {
      for (const c of cases) {
        const r = await callIn(c.sid, t.name, t.args(c));
        const want = t.expect(c);
        const where = `${t.name} ${JSON.stringify(c)}`;
        if (want === 'pass') {
          assert.ok(
            ![
              'workspace_not_found',
              'from_agent_id_required',
              'agent_not_in_workspace',
              'agent_not_found',
              'identity_mismatch',
            ].includes(r.error),
            `${where} → ${r.error}`,
          );
        } else {
          assert.deepEqual([r.error, r.message], want, where);
          assert.deepEqual(Object.keys(r), ['error', 'message'], `${where} 칸`);
        }
      }
    }
    const mm = lines.filter((l) => l.includes('identity mismatch'));
    assert.deepEqual(mm, [
      `[Files] identity mismatch: request_file_upload (session=${A}, claimed=${B}, ws=${WS}) · code=files.identity_mismatch`,
      `[Reports] identity mismatch: set_report_status (session=${A}, claimed=${B}, ws=${WS}) · code=reports.identity_mismatch`,
      `[Reports] identity mismatch: update_report_blocks (session=${A}, claimed=${B}, ws=${WS}) · code=reports.identity_mismatch`,
      `[Machines] identity mismatch: join_machine (session=${A}, claimed=${B}) · code=machines.identity_mismatch`,
    ]);
    // 리포트: 상태 인자 검사가 신원보다 먼저 · ops 검사는 신원 뒤(옛 순서)
    const early = await callIn(undefined, 'update_report_blocks', {
      workspace: 'nope',
      name: 'g3-none',
      from_agent_id: '',
      base_id: 1,
      ops: [],
      status_reason: 'x',
    });
    assert.equal(early.error, 'status_required');
    const late = await callIn(undefined, 'update_report_blocks', {
      workspace: WS,
      name: 'g3-none',
      from_agent_id: 'ghost',
      base_id: 1,
      ops: [{ op: 'zap' }],
    });
    assert.equal(late.error, 'agent_not_in_workspace');
  });

  test('B3 related 링크 — nextLinkIds 의 세 방식 · 두 툴이 같은 집합 · 같은 순서', async () => {
    assert.deepEqual(nextLinkIds(['a', 'b'], ['c', 'a', 'c'], 'add'), ['a', 'b', 'c']);
    assert.deepEqual(nextLinkIds(['a', 'b', 'c'], ['b', 'z'], 'remove'), ['a', 'c']);
    assert.deepEqual(nextLinkIds(['a'], ['c', 'b', 'c'], 'replace'), ['c', 'b']);
    assert.deepEqual(nextLinkIds(['a'], [], 'replace'), []);
    // 가이드 · tech — 같은 차례의 고치기가 같은 순서의 링크를 남긴다(키만 다르다 · 가이드는 B1 이 만든 노드)
    const gk: Record<string, string> = { '2': 'steady', '3': 'grp/moved', '4': 'grp/head' };
    const tk = ['g3l1', 'g3l2', 'g3l3', 'g3l4'];
    for (const t of tk) assert.ok(!(await call('set_tech', { tech_key: t, title: t })).error);
    const steps: Array<[string[], 'add' | 'remove' | 'replace' | undefined]> = [
      [['2', '3', '2'], 'replace'],
      [['4', '2'], 'add'],
      [['3'], 'remove'],
      [['4', '3'], undefined],
    ];
    const techOrder: string[][] = [];
    const guideOrder: string[][] = [];
    const back = Object.fromEntries(Object.entries(gk).map(([n, k]) => [k, n]));
    for (const [rel2, mode] of steps) {
      const r = await call('link_tech', {
        tech_key: 'g3l1',
        related: rel2.map((n) => 'g3l' + n),
        ...(mode ? { mode } : {}),
      });
      techOrder.push(r.related.map((x: { tech_key: string }) => x.tech_key.slice(-1)));
      const g = await call('link_feature_guide', {
        workspace: WS,
        feature_key: 'drifted',
        related: rel2.map((n) => gk[n]),
        ...(mode ? { mode } : {}),
      });
      assert.ok(!g.error, JSON.stringify(g));
      guideOrder.push(g.related.map((x: { path: string }) => back[x.path]));
    }
    assert.deepEqual(
      techOrder,
      [
        ['2', '3'],
        ['2', '3', '4'],
        ['2', '4'],
        ['4', '3'],
      ],
      'link_tech',
    );
    assert.deepEqual(guideOrder, techOrder, 'link_feature_guide 가 같은 차례');
  });

  test('B4 파일 판 칸 — REST(camel)와 MCP(snake)가 같은 값 · 같은 아홉 칸 순서', async () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    const put = async (url: string, payload: Buffer) => {
      const token = url.split('/').pop() as string;
      const r = await app.inject({
        method: 'PUT',
        url: `/files/upload/${token}`,
        headers: { 'content-type': 'application/octet-stream' },
        payload,
      });
      assert.ok(r.statusCode < 300, r.body);
    };
    const b1 = Buffer.from('abc');
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'v.txt',
      scope: 'workspace',
      from_agent_id: A,
      size: 3,
      sha256: sha(b1),
      note: '첫 판',
    });
    await put(up.upload_url, b1);
    const b2 = Buffer.from('abcd');
    const up2 = await call('request_file_update', {
      workspace: WS,
      file_id: up.file_id,
      base_version: 1,
      from_agent_id: A1,
      size: 4,
      sha256: sha(b2),
    });
    await put(up2.upload_url, b2);
    const mcp = await call('list_file_versions', {
      workspace: WS,
      file_id: up.file_id,
      from_agent_id: A,
    });
    const r = await rest(`/files/${up.file_id}/versions`);
    assert.equal(r.status, 200);
    const CAMEL = [
      'version',
      'status',
      'size',
      'sha256',
      'uploadedBy',
      'baseVersion',
      'note',
      'completedAt',
      'deletedAt',
    ];
    const SNAKE = [
      'version',
      'status',
      'size',
      'sha256',
      'uploaded_by',
      'base_version',
      'note',
      'completed_at',
      'deleted_at',
    ];
    assert.equal(mcp.versions.length, 2);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(Object.keys(r.body.versions[i]), CAMEL, 'REST 칸 순서');
      assert.deepEqual(Object.keys(mcp.versions[i]), SNAKE, 'MCP 칸 순서');
      assert.deepEqual(
        Object.values(mcp.versions[i]),
        Object.values(r.body.versions[i]),
        '값이 같다',
      );
    }
    assert.deepEqual(
      [mcp.versions[0].version, mcp.versions[0].uploaded_by, mcp.versions[0].base_version],
      [2, A1, 1],
    );
    assert.deepEqual([mcp.versions[1].note, mcp.versions[1].base_version], ['첫 판', null]);
  });

  test('B5 현지 날짜 — 엔트리 접기 · Flow 하루 · 리포트 다시 볼 날 · 인증 세션 수가 같은 날', () => {
    const before0 = new Date(2026, 10, 6, 23, 59, 30).getTime(); // 현지 자정 30초 전
    const after0 = new Date(2026, 10, 7, 0, 0, 30).getTime(); // 현지 자정 30초 뒤
    assert.equal(localDate(before0), '2026-11-06');
    assert.equal(localDate(after0), '2026-11-07');
    assert.equal(
      localDate(new Date(2026, 0, 5, 12)),
      '2026-01-05',
      'Date 도 받는다 · 달 · 날 두 자리',
    );
    // 엔트리 접기 — since = 창 시작의 현지 날
    assert.equal(
      foldEntries([], { now: after0, days: 14 }).since,
      localDate(windowStart(after0, 14)),
    );
    assert.equal(foldEntries([], { now: after0, days: 0 }).since, '2026-11-07');
    // Flow 하루 — 오늘 · 앞 날
    assert.deepEqual(
      [dayRange(undefined, after0)?.date, dayRange(undefined, after0)?.prevDate],
      ['2026-11-07', '2026-11-06'],
    );
    assert.equal(dayRange(undefined, before0)?.date, '2026-11-06');
    // 리포트 보류 — 다시 볼 날이 오늘(현지)보다 앞이면 지남
    const row = {
      status: 'on_hold',
      statusReviewAt: '2026-11-06',
      statusSetAt: '2026-11-01T00:00:00Z',
      createdAt: '2026-11-01T00:00:00Z',
    };
    const flag = (now: number) =>
      (decorateRows([row], now)[0] as unknown as { reviewOverdue?: boolean }).reviewOverdue ===
      true;
    assert.deepEqual([flag(before0), flag(after0)], [false, true], '자정을 넘는 순간 지남');
    // 인증 갈래별 세션 수 — 그 순간의 현지 날 줄
    countAuthSession({ kind: 'none', ip: '10.9.9.9', client: 'g3' }, new Date(after0));
    const day = sqlite
      .prepare("SELECT day FROM mcp_auth_daily WHERE ip = '10.9.9.9' AND client = 'g3'")
      .get() as { day: string };
    assert.equal(day.day, '2026-11-07');
  });

  test('B6 SQLite 시각 — REST 전역 훅 · 엔트리 시각 · MCP 시각이 같은 규칙', () => {
    assert.equal(normalizeTs('2026-11-13 01:02:03'), '2026-11-13T01:02:03Z');
    assert.equal(normalizeTs('2026-11-13 01:02:03.456'), '2026-11-13T01:02:03.456Z');
    for (const keep of [
      '2026-11-13T01:02:03Z',
      '2026-11-13 01:02',
      ' 2026-11-13 01:02:03',
      'x',
      '',
    ])
      assert.equal(normalizeTs(keep), keep);
    assert.equal(normalizeTs(null), null);
    assert.deepEqual(
      normalizeTimestamps({
        a: '2026-11-13 01:02:03',
        b: ['2026-11-13 01:02:03.5', 'y', null, { c: '2026-11-13 01:02:03' }],
      }),
      {
        a: '2026-11-13T01:02:03Z',
        b: ['2026-11-13T01:02:03.5Z', 'y', null, { c: '2026-11-13T01:02:03Z' }],
      },
    );
    assert.equal(entryTime('2026-11-13 01:02:03'), Date.UTC(2026, 10, 13, 1, 2, 3));
    assert.equal(entryTime('2026-11-13T01:02:03Z'), Date.UTC(2026, 10, 13, 1, 2, 3));
    assert.equal(entryTime('bad'), null);
  });

  test('B7 서로게이트 — 판정 하나 · 쓰는 곳(검색 청크 · 글 창 · 리포트 창 · 칸 고치기 머리)이 쌍을 안 가른다', async () => {
    const s = 'a😀b';
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((p) => splitsPair(s, p)),
      [false, false, true, false, false],
    );
    assert.ok(
      !splitsPair('\uD83D', 1) && !splitsPair('\uDE00\uD83D', 1),
      '짝 없는 반쪽 · 거꾸로 = 가를 쌍 없음',
    );
    assert.ok(!splitsPair('x\uD83Dy', 2), '앞쪽 반 뒤가 보통 글자 = 가를 쌍 없음');
    assert.ok(
      isHighSurrogate(0xd800) &&
        isHighSurrogate(0xdbff) &&
        !isHighSurrogate(0xdc00) &&
        !isHighSurrogate(NaN),
    );
    assert.ok(
      isLowSurrogate(0xdc00) &&
        isLowSurrogate(0xdfff) &&
        !isLowSurrogate(0xdbff) &&
        !isLowSurrogate(0xe000),
    );
    // 검색 청크 — 끝이 쌍의 앞쪽이면 당긴다
    assert.deepEqual(
      chunkLongText('ab😀cd', 3, 'k').map((c) => c.body),
      ['ab', '😀c', 'd'],
    );
    // 응답 예산 글 창 — 당기고 · 비면 쌍 통째로
    assert.equal(windowAt('ab😀cd', 0, 3).text, 'ab');
    assert.equal(windowAt('ab😀cd', 2, 1).text, '😀');
    // 리포트 블록 글 창(get_report field 창) · 칸 고치기의 expect 다름 머리(200자)
    const long = 'x'.repeat(199) + '😀' + 'tail';
    const reg = await call('register_report', {
      workspace: WS,
      name: 'g3-sur',
      title: 'sur',
      from_agent_id: A,
      blocks: [
        { type: 'callout', kind: 'info', text: 'ab😀cd' },
        { type: 'callout', kind: 'info', text: long },
      ],
    });
    assert.ok(!reg.error, JSON.stringify(reg));
    const w = await call('get_report', {
      workspace: WS,
      name: 'g3-sur',
      block: 0,
      field: 'text',
      offset: 0,
      max_chars: 3,
    });
    assert.equal(w.text ?? w.value, 'ab');
    const ed = await call('update_report_blocks', {
      workspace: WS,
      name: 'g3-sur',
      from_agent_id: A,
      base_id: reg.id,
      ops: [
        { op: 'edit_text', i: 1, field: 'text', offset: 0, expect: 'q'.repeat(210), insert: 'Q' },
      ],
    });
    assert.equal(ed.error, 'op_target_mismatch');
    assert.equal(ed.actual, 'x'.repeat(199) + '…', '머리 200 이 쌍 가운데 → 199 + …');
    const mid = await call('update_report_blocks', {
      workspace: WS,
      name: 'g3-sur',
      from_agent_id: A,
      base_id: reg.id,
      ops: [
        {
          op: 'edit_text',
          i: 1,
          field: 'text',
          offset: 200,
          expect: long.slice(200, 201),
          insert: 'Q',
        },
      ],
    });
    assert.equal(mid.error, 'text_range_invalid');
    // 비슷한 자리 후보 — 조각이 쌍을 반으로 자르지 않는다
    setNearMissLimitsForTest({ timeMs: 1e9 });
    try {
      const nm = findNearMisses('😀'.repeat(20) + '상태  draft' + '😀'.repeat(20), '상태 draft');
      assert.ok(nm.candidates.length > 0);
      for (const c of nm.candidates)
        assert.ok(
          !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(c.old_text_near),
          JSON.stringify(c.old_text_near),
        );
    } finally {
      setNearMissLimitsForTest(null);
    }
  });

  test('B8 쇼케이스 JSON 배열 — 못 읽으면 [] · 항목은 글자로', async () => {
    db.insert(hubProjects)
      .values({
        workspaceId: WS,
        projectKey: 'sc1',
        title: 't',
        features: '["a",1,null,true]',
        tags: 'not json',
        updatedAt: '2026-01-02T00:00:00Z',
      } as typeof hubProjects.$inferInsert)
      .run();
    db.insert(hubProjects)
      .values({
        workspaceId: WS,
        projectKey: 'sc2',
        title: 't',
        features: null,
        tags: '{"a":1}',
        updatedAt: '2026-01-01T00:00:00Z',
      } as typeof hubProjects.$inferInsert)
      .run();
    const r = await rest(`/workspaces/${WS}/showcase-projects`);
    assert.deepEqual(
      r.body.data.map((p: { features: string[]; tags: string[] }) => [p.features, p.tags]),
      [
        [['a', '1', 'null', 'true'], []],
        [[], []],
      ],
    );
  });

  test('B9 경로 조각 · JSON 같다 — 카테고리 정규화 둘이 같은 규칙 · patch_context 사후 조건과 후보 경로가 같은 판정', async () => {
    for (const p of [
      ' a / b ',
      'a//b/',
      '',
      '/',
      'x/ y /z ',
      'Lang/TS',
      null as unknown as string,
    ]) {
      assert.equal(normalizeCategory(p), slugSegments(p).join('/'), JSON.stringify(p));
      assert.equal(normalizeCategoryPath(p), slugSegments(p).join('/'), JSON.stringify(p));
    }
    assert.deepEqual(slugSegments(' a /b// c '), ['a', 'b', 'c']);
    // 앞뒤 공백이 있는 최상위 배열 — JSON 으로 보고(사후 조건) 깨지면 거절
    await call('set_context', {
      workspace: WS,
      key: 'g3-arr',
      value: '  [ "상태 draft", 1 ]  ',
      from_agent_id: A,
    });
    const broke = await call('patch_context', {
      workspace: WS,
      key: 'g3-arr',
      old_text: '1 ]',
      new_text: '1',
      expected_count: 1,
      from_agent_id: A,
    });
    assert.equal(broke.error, 'json_broken');
    // 같은 값에서 근처 후보 — JSON 으로 보고 경로를 단다
    const near = await call('patch_context', {
      workspace: WS,
      key: 'g3-arr',
      old_text: '상태  draft',
      new_text: 'z',
      expected_count: 1,
      from_agent_id: A,
    });
    assert.equal(near.error, 'patch_text_not_found');
    assert.deepEqual(
      near.candidates.map((c: { path?: string }) => c.path),
      ['0'],
    );
    // JSON 아님(뒤에 글) — 경로 없음
    const st = await call('set_context', {
      workspace: WS,
      key: 'g3-txt',
      value: '메모 [ "상태 draft" ] 끝',
      from_agent_id: A,
    });
    assert.ok(!st.error, JSON.stringify(st));
    const plain = await call('patch_context', {
      workspace: WS,
      key: 'g3-txt',
      old_text: '상태  draft',
      new_text: 'z',
      expected_count: 1,
      from_agent_id: A,
    });
    assert.equal(plain.error, 'patch_text_not_found');
    assert.ok(
      plain.candidates.length > 0 &&
        plain.candidates.every((c: { path?: string }) => c.path === undefined),
    );
  });

  test('B10 번호 맞추기 · Bearer — 새 브라우저와 짝짓기가 같은 결정 · 네 입구가 같은 머리 규칙', () => {
    clearPairingsForTest();
    clearBrowserRequestsForTest();
    const now = Date.now();
    const pair = (ip: string) => {
      const r = createPairing({ name: 'm', owner: null, ip, ua: null }, now);
      assert.ok(r.ok);
      return r;
    };
    const br = (pendingId: string) =>
      browserRequestFor(
        { pendingId, sessionId: 's-' + pendingId, userId: 'u', ip: '10.0.0.1', ua: null },
        now,
      )!;
    const other = (n: string) => (n === '00' ? '01' : '00');
    const both: Array<[string, unknown, boolean]> = [
      ['wrong', 'X', true],
      ['deny', 'OK', false],
      ['allow', 'OK', true],
      ['trim', ' OK\n', true],
      ['notstr', 7, true],
    ];
    for (const [label, num, allow] of both) {
      // 예시 대역(10.0.0 — 위생 게이트가 이 PC 대역에서 빼는 것)으로: 12-02 CI 러너의 대역이 10.1.0 이라 이 줄이 own-band 에 걸렸다 · 10.0.0.1 은 위에서 쓴다
      const p = pair('10.0.0.' + (20 + both.findIndex((b) => b[0] === label)));
      const b = br('pb-' + label);
      const n = (r: { number: string }) =>
        num === 'OK'
          ? r.number
          : num === ' OK\n'
            ? ` ${r.number}\n`
            : num === 'X'
              ? other(r.number)
              : num;
      const dp = decidePairing(
        p.req.id,
        { number: n(p.req), allow, userId: 'u9', bySessionRef: 'sr' },
        now,
      );
      const db2 = decideBrowserRequest(
        b.id,
        { number: n(b), allow, userId: 'u', bySessionRef: 'sr' },
        now,
      );
      assert.equal(dp, db2, label);
      assert.equal(p.req.state, b.state, `${label} 상태`);
      assert.equal(p.req.decidedBy, 'sr');
      assert.equal(p.req.approvedUserId, dp === 'approved' ? 'u9' : null, `${label} 허용한 사람`);
      assert.equal(
        decidePairing(p.req.id, { number: n(p.req), allow, userId: 'u9', bySessionRef: 'x' }, now),
        'decided',
      );
      assert.equal(
        decideBrowserRequest(b.id, { number: n(b), allow, userId: 'u', bySessionRef: 'x' }, now),
        'decided',
      );
    }
    assert.deepEqual(
      both.map(([label, num, allow]) => [
        label,
        decideByNumber(
          { state: 'waiting', number: '42', decidedBy: null },
          {
            number: num === 'OK' ? '42' : num === ' OK\n' ? ' 42\n' : num === 'X' ? '41' : num,
            allow,
            bySessionRef: 's',
          },
        ),
      ]),
      [
        ['wrong', 'wrong_number'],
        ['deny', 'denied'],
        ['allow', 'approved'],
        ['trim', 'approved'],
        ['notstr', 'wrong_number'],
      ],
    );
    // 빈 번호 — 기다리는 것끼리 겹치지 않는다(끝난 것의 번호는 다시 쓸 수 있다)
    const waiting = Array.from({ length: 99 }, (_, i) => ({
      state: 'waiting',
      number: String(i).padStart(2, '0'),
    }));
    assert.equal(freeNumber([...waiting, { state: 'denied', number: '99' }]), '99');

    // Bearer — 네 입구가 같은 머리를 같게 읽는다
    const p5 = pair('10.2.0.1');
    const secret = p5.secret;
    const heads: Array<[string | string[] | undefined, string | null]> = [
      [`Bearer ${secret}`, secret],
      [`bearer   ${secret}  `, secret],
      [`BEARER ${secret}`, secret],
      [`Bearer ${secret} x`, null],
      [`Bearer\t${secret}`, null],
      [`Basic ${secret}`, null],
      [[`Bearer ${secret}`], null],
      ['Bearer ', null],
      [undefined, null],
    ];
    for (const [h, want] of heads) {
      assert.equal(bearerOf(h), want, JSON.stringify(h));
      const req = {
        socket: { remoteAddress: '10.2.0.1' },
        headers: h === undefined ? {} : { authorization: h },
      };
      const poll = pairPollRequest(req as never, p5.req.id, 'session', now);
      assert.equal(poll.status, want ? 200 : 404, `짝짓기 확인 ${JSON.stringify(h)}`);
      const gate = mcpGateVerdict(req as never, 'session');
      const gateReason = gate.ok ? 'ok' : gate.reason;
      assert.equal(
        gateReason,
        h === undefined ? 'ok' : want ? 'unknown_token' : 'not_bearer',
        `/mcp 문 ${JSON.stringify(h)}`,
      );
      assert.equal(
        shellAuthOf(req as never).kind,
        h === undefined ? 'none' : 'other',
        `셸 ${JSON.stringify(h)}`,
      );
    }
  });
});
