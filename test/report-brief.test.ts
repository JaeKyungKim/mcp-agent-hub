// Reports in the "brief" look — the four blocks that show what a reader needs first (asks · track · dayline · tally) and the
// theme value. Shapes only: how they are drawn is tested in hub-ui.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { sqlite } from '../src/db';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { REPORT_CATALOG, reportCatalog } from '../src/reports/catalog';
import { blockSchema, reportDataSchema, THEMES } from '../src/reports/schema';
import { setHubLangForTest } from '../src/i18n/lang';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness(TOOL_REGISTRARS);
const call = async (name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {})).content[0].text);

const WS = 'brief';
before(() => call('register_agent', { workspace: WS, project: 'p', laptop: 'a' }));
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const NEW = ['asks', 'track', 'dayline', 'tally'] as const;
const sample = (type: string) => structuredClone(REPORT_CATALOG.samples.find((s) => s.type === type)) as Record<string, any>;
const paths = (block: unknown) => {
  const r = blockSchema.safeParse(block);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

test('the catalog names each new block with its fields and a sample the schema takes, in both languages', () => {
  for (const lang of ['ko', 'en'] as const) {
    const restore = setHubLangForTest(lang);
    try {
      const cat = reportCatalog();
      for (const type of NEW) {
        assert.ok(cat.blocks.find((b) => b.type === type)?.fields, `${lang} ${type}`);
        assert.deepEqual(paths(cat.samples.find((s) => s.type === type)), [], `${lang} ${type}`);
      }
      const text = JSON.stringify(cat.samples.filter((s) => (NEW as readonly string[]).includes(s.type)));
      assert.equal(/[가-힣]/.test(text), lang === 'ko', `${lang} samples are in the language of the hub`);
    } finally {
      restore();
    }
  }
});

test('theme — a report may ask for brief; one that does not say keeps no theme at all', async () => {
  assert.deepEqual([...THEMES], ['dark', 'paper', 'brief']);
  const blocks = [{ type: 'hero', title: 'H' }, sample('asks')];
  const brief = await call('register_report', { workspace: WS, title: 'new look', blocks, meta: { theme: 'brief' } });
  assert.equal((await call('get_report', { id: brief.id })).meta.theme, 'brief');
  const plain = await call('register_report', { workspace: WS, title: 'as before', blocks: [{ type: 'hero', title: 'H' }], meta: { tag: 't' } });
  assert.deepEqual((await call('get_report', { id: plain.id })).meta, { tag: 't' });
  assert.equal((await call('register_report', { workspace: WS, title: 'x', blocks, meta: { theme: 'light' } })).error, 'validation_failed');
});

test('asks — a question and who answers are a must; when is left out rather than made up', () => {
  const ask = { question: 'When do we ship?', who: 'user' };
  assert.deepEqual(paths({ type: 'asks', items: [ask] }), []);
  assert.deepEqual(paths({ type: 'asks', items: [{ ...ask, reason: 'r', when: 'today', kind: 'do' }] }), []);
  assert.deepEqual(paths({ type: 'asks', items: [{ question: 'q' }] }), ['items.0.who']);
  assert.deepEqual(paths({ type: 'asks', items: [{ ...ask, question: '  ' }] }), ['items.0.question']);
  assert.deepEqual(paths({ type: 'asks', items: [{ ...ask, kind: 'maybe' }] }), ['items.0.kind']);
  assert.deepEqual(paths({ type: 'asks', items: [] }), ['items']);
});

test('track — two to ten steps, and at most one of them is now', () => {
  const steps = (...kinds: (string | undefined)[]) => kinds.map((kind, i) => ({ name: `s${i}`, ...(kind ? { kind } : {}) }));
  const track = (s: unknown) => paths({ type: 'track', title: 'Two of four are done.', steps: s });
  assert.deepEqual(track(steps('done', 'done', 'now', undefined)), []);
  assert.deepEqual(track(steps('done', 'now', 'now')), ['steps']);
  assert.deepEqual(track(steps('done')), ['steps']);
  assert.deepEqual(track(Array.from({ length: 11 }, (_, i) => ({ name: `s${i}` }))), ['steps']);
  assert.deepEqual(paths({ type: 'track', steps: steps('done', 'now') }), ['title'], 'the picture says something');
});

test('dayline — times are clock times of one day, a span goes forward, and a lane without a time is refused', () => {
  const day = (lane: Record<string, unknown>) => paths({ type: 'dayline', title: 'T.', lanes: [{ name: 'merged', ...lane }] });
  const at = (t: string) => day({ points: [{ at: t, text: 'x' }] });
  for (const ok of ['00:00', '9:05', '09:05', '23:59', '24:00']) assert.deepEqual(at(ok), [], ok);
  for (const bad of ['24:01', '25:00', '9:60', '9', '09:05:00', 'morning', '']) assert.deepEqual(at(bad), ['lanes.0.points.0.at'], bad);
  assert.deepEqual(day({ spans: [{ from: '9:30', to: '10:00', label: 'x' }] }), [], 'compared as times, not as text');
  assert.deepEqual(day({ spans: [{ from: '10:00', to: '10:00', label: 'x' }] }), ['lanes.0.spans.0.to']);
  assert.deepEqual(day({}), ['lanes.0.points']);
  assert.deepEqual(day({ points: [], spans: [] }), ['lanes.0.points']);
  assert.deepEqual(paths({ type: 'dayline', title: 'T.', lanes: Array.from({ length: 7 }, () => ({ name: 'l', points: [{ at: '10:00', text: 'x' }] })) }), ['lanes']);
});

test('tally — whole counts of known verdicts, not all of them zero', () => {
  const tally = (...items: unknown[]) => paths({ type: 'tally', title: 'T.', items });
  assert.deepEqual(tally({ label: 'passed', count: 3, kind: 'pass' }, { label: 'failed', count: 0, kind: 'fail' }), []);
  assert.deepEqual(tally({ label: 'passed', count: 0, kind: 'pass' }), ['items']);
  const one = { label: 'partial', count: 1, kind: 'partial' };
  assert.deepEqual(tally({ label: 'passed', count: 1.5, kind: 'pass' }, one), ['items.0.count']);
  assert.deepEqual(tally({ label: 'passed', count: -1, kind: 'pass' }, one), ['items.0.count']);
  assert.deepEqual(tally({ label: 'passed', count: 1, kind: 'green' }), ['items.0.kind']);
  assert.deepEqual(tally({ label: 'passed', count: 1 }), ['items.0.kind']);
});

test('they nest in a section, and what they say is found by the hub search — the kinds are not', async () => {
  const track = { type: 'track', title: 'Halfway through the zebrafish release.', steps: [{ name: 'design', kind: 'done' }, { name: 'ship', kind: 'now' }] };
  const asks = { type: 'asks', items: [{ question: 'Which quokka color?', who: 'user', kind: 'decide' }] };
  assert.equal(reportDataSchema.safeParse({ blocks: [{ type: 'section', title: 's', blocks: [track, asks, sample('dayline'), sample('tally')] }] }).success, true);
  const made = await call('register_report', { workspace: WS, title: 'search me', blocks: [{ type: 'section', title: 's', blocks: [track, asks] }], meta: { theme: 'brief' } });
  const ids = async (query: string) => (await call('search_hub', { workspace: WS, query })).hits.map((h: { doc_id: string }) => Number(h.doc_id));
  assert.ok((await ids('zebrafish')).includes(made.id));
  assert.ok((await ids('quokka')).includes(made.id));
  assert.equal((await ids('decide')).includes(made.id), false, 'a kind is an instruction to the renderer');
});
