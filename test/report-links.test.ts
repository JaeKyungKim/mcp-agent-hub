// GET /reports/:id → reportLinks — which other reports a report points to (src/reports/report-links.ts).
// The dashboard makes links of these numbers only, so a wrong one would open an unrelated report: most "#number" in a report are
// messages, handoffs or pull requests, and report ids are shared by all workspaces.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { namedReportIds } from '../src/reports/report-links';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerGetReport } from '../src/tools/report';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerGetReport]);

let app: FastifyInstance;

before(async () => {
  for (const workspace of ['links-a', 'links-b']) await call('register_agent', { workspace, project: 'p', laptop: 'a' });
  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const register = async (workspace: string, title: string, text: string): Promise<number> =>
  (await call('register_report', { workspace, title, blocks: [{ type: 'callout', kind: 'info', text }] })).id;
const read = async (id: number) => (await app.inject({ method: 'GET', url: `/reports/${id}` })).json();

describe('namedReportIds — only numbers the text names as reports', () => {
  test('a report word, lists after it and /reports/<id> paths', () => {
    assert.deepEqual(namedReportIds('리포트 #12 · 기획서#13 · 보고서 #14'), [12, 13, 14]);
    assert.deepEqual(namedReportIds('리포트 #12 · #15, #16 ~ #18 을 본다'), [12, 15, 16, 18]);
    assert.deepEqual(namedReportIds('see report #7 and Reports #8, #9 · /reports/21'), [7, 8, 9, 21]);
    assert.deepEqual(namedReportIds('리포트 #12 와 리포트 #12'), [12], 'without duplicates');
  });

  test('messages, handoffs, pull requests and bare numbers are not reports', () => {
    assert.deepEqual(namedReportIds('메시지 #11044 · 인계 #1569 · PR #12 · #77 · 리포트 3개 · /reports/latest'), []);
    assert.deepEqual(namedReportIds('리포트 #12 는 확정 · 메시지 #13'), [12], 'the list ends at the next word');
    assert.deepEqual(namedReportIds('리포트 #123456789'), [], 'too long for a report number');
    assert.deepEqual(namedReportIds('리포트 #0'), []);
  });
});

describe('GET /reports/:id → reportLinks', () => {
  test('existing reports of the same workspace, with their titles', async () => {
    const one = await register('links-a', 'First', 'nothing to link');
    const other = await register('links-b', 'Other workspace', 'nothing to link');
    const id = await register('links-a', 'Pointing', `리포트 #${one} · #${other} · 리포트 #999999 · 메시지 #${one}`);
    assert.deepEqual((await read(id)).reportLinks, [{ id: one, title: 'First' }], 'not the other workspace, not the missing one');
  });

  test('no field when there is nothing to link · a report does not point to itself', async () => {
    const plain = await register('links-a', 'Plain', '메시지 #1');
    assert.equal('reportLinks' in (await read(plain)), false);
    const next = plain + 1;
    const self = await register('links-a', 'Self', `리포트 #${next}`);
    assert.equal(self, next);
    assert.equal('reportLinks' in (await read(self)), false);
  });

  test('get_report (MCP) is unchanged — agents read the number itself', async () => {
    const one = await register('links-a', 'Target', 'x');
    const id = await register('links-a', 'From', `리포트 #${one}`);
    assert.equal('reportLinks' in (await call('get_report', { report_id: id })), false);
  });
});
