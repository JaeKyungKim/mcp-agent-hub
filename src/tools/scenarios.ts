// Scenario tools — agents write games and apps as data, people run them on the dashboard's Scenarios tab.
// Logic = src/scenarios/store.ts, the same functions the dashboard's addresses call; this file checks the caller, names arguments in snake_case
// and shapes the answer. A document goes out as a text of its own, behind the facts: inside their JSON every quote of it would be escaped.
//
// ⛔ No tool captures, archives or deletes a scenario: the first two are a person's, on the dashboard, and nothing is ever deleted. An agent
//    opens what a person has captured.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { currentLang, tr } from '../i18n';
import { openCapture } from '../scenarios/captures';
import { appStatus, gameStatus, placesOf, tell, tellProblem, tellStop, type AppDoc, type AppState, type GameState, type ScenarioDoc } from '../scenarios/engine';
import { APP_GUIDE_EN, GAME_GUIDE_EN } from '../scenarios/guide-en';
import { APP_GUIDE_KO, GAME_GUIDE_KO } from '../scenarios/guide-ko';
import { jsonText } from '../scenarios/json-text';
import { howToRead, outline } from '../scenarios/outline';
import { sizesOf } from '../scenarios/pictures';
import { show, type ShowOptions, type Version } from '../scenarios/shown';
import { createScenario, listObjects, listScenarios, NOTE_LIMIT, objectsAt, putObjects, SOURCE_LIMIT, updateScenario, versionLines, versionOf, type Refusal, type Saved, type VersionFull } from '../scenarios/store';
import type { DemoResult, ScenarioCard } from '../scenarios/wire';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { checkSecrets, SECRET_DESCRIPTION_NOTE, SECRET_REMEDY } from '../util/secret-shapes';
import { snakeKeys } from '../util/snake-keys';
import { ok, err } from './_response';
import { callerRefusal } from './caller-check';
import { baseOf, uploadLine } from './image-shell';
import { headText, largestFitting, renderedSize, RESPONSE_SAFE_CHARS, windowAt } from './response-budget';

type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;
type Block = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
type ToolResult = { content: Block[]; isError?: true };

const WS = '워크스페이스 ID';
const FROM_AGENT = '**자기** 에이전트 ID(register_agent 가 준 것). 다른 에이전트의 ID 를 적으면 거부되고 기록됩니다';
const NAME = '시나리오 이름(list_scenarios 가 주는 name)';
const NOTE = `이 판에서 무엇을 했는지 한 줄(선택 · ${NOTE_LIMIT}자까지) — 판 목록에 보입니다`;
const OFFSET = '글을 이어 받을 자리 — 앞 응답의 text.next_offset(처음은 0)';
const GUIDE_FIRST = '자료를 적는 법 = get_scenario_guide.';

function checkCaller(ws: string, agentId: string, extra: Extra, tool: string): ToolResult | null {
  const bad = callerRefusal('scenarios', { tool, agentId, extra, ws });
  if (bad) return bad;
  touchAgent(agentId);
  return null;
}

function refused(r: Refusal): ToolResult {
  if (!r.extra) return err(r.error, r.message);
  const { missingObjects = [], ...extra } = r.extra as { missingObjects?: string[] };
  return err(r.error, r.message, { ...snakeKeys<Record<string, unknown>>(extra), ...some('missing_objects', missingObjects) });
}

// ─── what goes out ─────────────────────────────────────────────

/** Lists in an answer stop here; what is left out is counted */
const MOST_NAMES = 60;
const some = <T>(key: string, all: T[]): Record<string, unknown> => (all.length ? { [key]: all.slice(0, MOST_NAMES), ...(all.length > MOST_NAMES ? { [`${key}_total`]: all.length } : {}) } : {});
/** Names that are only read go on one line: an array takes a line for each */
const inLine = (names: string[], most: number): string => names.slice(0, most).join(' · ') + (names.length > most ? ` · +${names.length - most}` : '');

/** How the demo went, in words */
function demoFacts(d: DemoResult | null): Record<string, unknown> | null {
  if (!d) return null;
  const how = d.ok ? { hearts_left: d.hearts, taps: d.taps } : { stopped: tellStop(d, currentLang()) };
  return { ok: d.ok, ...how, secs: d.secs, seen: inLine(d.seen, MOST_NAMES) };
}

/** One moment in a few words: where it is, what the status panel shows, what happened last */
function momentFacts(doc: ScenarioDoc, st: GameState | AppState): Record<string, unknown> {
  const lang = currentLang();
  const game = 'hero' in st;
  const status = doc.kind === 'game' ? gameStatus(doc, st as GameState, lang) : appStatus(doc, st as AppState, lang);
  const last = st.log.slice(-5).map((l) => (l.scene ? `${l.scene}: ` : '') + headText(tell(l.note, lang)));
  const waits = (st.waits ?? []).map((w) => w.left);
  return {
    scene: game ? st.scene : st.screen,
    ...(game ? { hero_at: `[${Math.floor(st.hero.x)}, ${Math.floor(st.hero.y)}]` } : {}),
    status: inLine(status.map((s) => `${s.name} ${headText(s.value, 40)}`), 20),
    ...(waits.length ? { waiting: tr`${waits.length}개 · 다음 것은 ${Math.max(0, Math.round(Math.min(...waits) * 10) / 10)}초 뒤` } : {}),
    ...(last.length ? { last } : {}),
  };
}

/** What a scenario looks like: facts, and what follows them — a picture, or the screens in words. It is an addition: when it cannot be made,
 *  what was asked for has been done all the same. */
async function looks(now: Version, o: ShowOptions, about: { ws: string; name: string; version: number }): Promise<{ facts: Record<string, unknown>; blocks: Block[] }> {
  try {
    const { names, left, png, text } = await show(now, o);
    const what = now.doc.kind === 'game' ? { picture: names } : { screens: inLine(names, MOST_NAMES) };
    const facts = names.length ? { ...what, ...some('not_shown', left) } : { looks_the_same: true };
    const picture: Block[] = png ? [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] : [];
    return { facts, blocks: text === undefined ? picture : [{ type: 'text', text }] };
  } catch (e) {
    log(EV.scenarios.notShown, { ...about, message: errorMessage(e) }, { err: e });
    return { facts: { not_shown_because: tr`보이는 모습을 만들지 못했습니다(허브 로그에 까닭이 있습니다) — 자료에는 문제가 없습니다.` }, blocks: [] };
  }
}

/** A scenario in a list — and the head of every other answer. Screens of an app are called scenes too: the arguments do the same. */
const cardFacts = (c: ScenarioCard): Record<string, unknown> => ({
  name: c.name,
  kind: c.kind,
  device: c.device,
  title: c.title,
  about: c.about,
  series: c.series,
  version: c.version,
  agent: c.agent,
  scenes: c.places,
  objects: c.objects,
  demo: demoFacts(c.demo),
  created_at: c.createdAt,
  updated_at: c.updatedAt,
  ...(c.archivedAt === null ? {} : { archived_at: c.archivedAt }),
});

/** Facts, then a text as it is — as much of it from `offset` on as there is room for. `facts` hears where it goes on. */
function withText(facts: (text: { chars: number; from: number; next_offset: number | null }) => object, full: string, offset = 0): ToolResult {
  const from = Math.min(offset, full.length);
  const head = (next: number | null) => ok(facts({ chars: full.length, from, next_offset: next }));
  const room = RESPONSE_SAFE_CHARS - head(full.length).content[0].text.length;
  const w = windowAt(full, from, Math.max(1000, room));
  return { content: [...head(w.nextOffset).content, { type: 'text', text: w.text }] };
}

/** The first rows that fit into an answer */
function rowsThatFit<T>(rows: T[], build: (rows: T[]) => object): ToolResult {
  const k = largestFitting(rows.length, (n) => renderedSize(build(rows.slice(0, n))) <= RESPONSE_SAFE_CHARS);
  return ok(build(rows.slice(0, k)));
}

const versionFacts = (v: VersionFull): Record<string, unknown> => ({ number: v.number, newest: v.newest, agent: v.agent, note: v.note, created_at: v.createdAt });

/** What a person captured: the moment in a few words, the scene and the state as they are written, and the picture */
async function captureAnswer(ws: string, id: string, name: string | undefined, offset = 0): Promise<ToolResult> {
  const c = await openCapture(ws, id);
  if (!c.ok) return refused(c);
  if (name !== undefined && name !== c.name) return err('capture_not_found', tr`캡처 ${id} 는 이 시나리오가 아니라 "${c.name}" 의 것입니다.`, { name: c.name });
  const v = versionOf(ws, c.name, c.version);
  if (!v.ok) return refused(v);
  const { doc } = v;
  const { log: _told, ...state } = c.state;
  const words = doc.kind === 'app' ? [howToRead(), `# ${tr`그때의 화면`}`, outline(doc as AppDoc, c.state as AppState, sizesOf(doc))] : [];
  const full = [...words, `# scene ${c.place}`, jsonText(placesOf(doc).find((p) => p.id === c.place)), '# state', jsonText(state)].join('\n');
  // with the first part only; a game that came without one is drawn by the hub
  let blocks: Block[] = [];
  if (offset === 0) {
    if (c.png) blocks = [{ type: 'image', data: c.png.toString('base64'), mimeType: 'image/png' }];
    else if (doc.kind === 'game') ({ blocks } = await looks({ doc, objects: objectsAt(ws, v.used) }, { only: '', stopped: c.state }, { ws, name: c.name, version: v.number }));
  }
  const facts = {
    name: c.name,
    kind: doc.kind,
    version: versionFacts(v),
    capture: { file_id: id, file_name: c.fileName, captured_at: c.createdAt, picture: c.png ? 'captured' : blocks.length ? 'drawn by the hub' : null, ...momentFacts(doc, c.state) },
  };
  const answer = withText((text) => ({ ...facts, text: { what: `scene ${c.place} · state`, ...text } }), full, offset);
  return { content: [...answer.content, ...blocks] };
}

// ─── what comes in ─────────────────────────────────────────────

/** Some clients send a large value as a text with JSON in it: both are taken */
const json = (shape: z.ZodType) => z.union([shape, z.string()]);
const anObject = z.record(z.string(), z.any());

/** These arguments as values, or the answer for the first one that is no JSON */
function unpack<K extends string>(args: Record<K, unknown>): { ok: true; values: Record<K, unknown> } | { ok: false; answer: ToolResult } {
  const values = { ...args };
  for (const [k, v] of Object.entries(args) as [K, unknown][]) {
    if (typeof v !== 'string') continue;
    try {
      values[k] = JSON.parse(v);
    } catch (e) {
      return { ok: false, answer: err('invalid_json', tr`${k} 를 JSON 으로 읽을 수 없습니다 — ${(e as Error).message.slice(0, 200)}`) };
    }
  }
  return { ok: true, values };
}

// ─── reading ─────────────────────────────────────────────

export function registerGetScenarioGuide(server: McpServer) {
  server.registerTool(
    'get_scenario_guide',
    {
      title: 'Get Scenario Guide',
      description:
        '시나리오를 쓰는 안내를 줍니다. 시나리오 = 에이전트가 자료(JSON)로 쓰고 사람이 대시보드 Scenarios 탭에서 바로 실행해 보는 2D 게임이나 웹앱 화면입니다(코드는 쓰지 않습니다). ' +
        '새 화면이나 게임 장면을 만들기 전에 눌러 보고 고칠 곳을 정할 때 씁니다. ' +
        'kind 마다 안내가 하나 있고, 쓸 수 있는 칸 전부와 그대로 저장되는 작은 견본들, 시연을 적는 법이 들어 있습니다. ' +
        '응답 = 첫 덩어리(JSON · 게임이면 이 워크스페이스에 이미 있는 오브젝트의 이름 · 그림을 올리는 명령) + 둘째 덩어리(안내 글).',
      inputSchema: {
        workspace: z.string().describe(WS),
        kind: z.enum(['game', 'app']).describe('game = 위에서 내려다보는 2D 게임 · app = 눌러 보는 웹앱 화면'),
      },
    },
    async ({ workspace, kind }, extra: Extra) => {
      const have = listObjects(workspace, { limit: 1000 });
      if (!have.ok) return refused(have);
      const en = currentLang() === 'en';
      const guide = kind === 'game' ? (en ? GAME_GUIDE_EN : GAME_GUIDE_KO) : en ? APP_GUIDE_EN : APP_GUIDE_KO;
      const names = have.objects.map(({ line }) => (line.label ? `${line.name} (${line.label})` : line.name));
      const facts =
        kind === 'game'
          ? {
              kind,
              objects_here: inLine(names, 200),
              objects_total: have.total,
              image_upload: uploadLine(baseOf(extra)) + ' — ' + tr`응답의 image_id 를 오브젝트의 image 에 적습니다 · PNG · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다`,
            }
          : {
              kind,
              image_upload: uploadLine(baseOf(extra)) + ' — ' + tr`그림을 보이려면 응답의 image_id 를 부품의 image 에 적습니다 · PNG · JPEG · WebP · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다`,
            };
      return { content: [...ok(facts).content, { type: 'text', text: guide }] };
    },
  );
}

export function registerListScenarios(server: McpServer) {
  server.registerTool(
    'list_scenarios',
    {
      title: 'List Scenarios',
      description:
        '워크스페이스의 시나리오 목록입니다 — 이름 · 종류(game · app) · 제목 · 묶음(series — 여러 편으로 나눈 이야기의 이름과 몇째 편인지) · 지금 판과 그것을 쓴 에이전트 · 장면(웹앱은 화면) 수 · 오브젝트 수 · 시연 결과(demo · 없으면 null · 중간에 멈췄으면 stopped 에 어디서 왜). ' +
        '마지막에 저장한 것부터 오고, 보관한 것은 include_archived 일 때만 맨 뒤에 옵니다. 자료는 get_scenario 가 줍니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        include_archived: z.boolean().optional().describe('사람이 보관한 시나리오도(기본 false)'),
        limit: z.number().int().min(1).max(200).optional().describe('몇 개까지(기본 50 · 최대 200)'),
        offset: z.number().int().min(0).optional().describe('앞에서 건너뛸 수(이어 받기 = 응답의 next_offset)'),
      },
    },
    async ({ workspace, include_archived, limit, offset }) => {
      const r = listScenarios(workspace, { archived: include_archived });
      if (!r.ok) return refused(r);
      const from = offset ?? 0;
      return rowsThatFit(r.scenarios.slice(from, from + (limit ?? 50)).map(cardFacts), (rows) => ({
        workspace,
        total: r.scenarios.length,
        archived: r.archived,
        next_offset: from + rows.length < r.scenarios.length ? from + rows.length : null,
        scenarios: rows,
      }));
    },
  );
}

export function registerGetScenario(server: McpServer) {
  server.registerTool(
    'get_scenario',
    {
      title: 'Get Scenario',
      description:
        '시나리오 한 판의 자료를 읽습니다 — 기본은 지금 판의 전체, version 으로 옛 판, scene 으로 장면(웹앱은 화면) 하나만. ' +
        '응답 = 첫 덩어리(JSON · 판 정보 · 장면 목록 · 쓴 오브젝트와 그 판 · 시연 결과 · 최근 판들) + 둘째 덩어리(자료 그대로의 JSON 글). ' +
        '글이 응답 한도를 넘으면 앞부분만 싣고 text.next_offset 을 줍니다(offset 으로 이어 받기). ' +
        'look 이면 둘째 덩어리가 자료 대신 보이는 모습입니다 — 게임은 장면 그림 한 장, 웹앱은 화면마다 보이는 글과 누를 것의 목록. ' +
        '사람이 대시보드에서 캡처하고 알려 준 파일 번호(f_...)를 capture 에 적으면 그 순간을 엽니다 — 그때의 그림 · 장면의 자료 · 상태(가진 값과 자리). ' +
        '고칠 때는 응답의 version.number 를 update_scenario 의 base_version 에 적습니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        name: z.string().optional().describe(`${NAME} · capture 를 적으면 비워도 됩니다`),
        capture: z.string().optional().describe('캡처의 파일 번호(f_...) — 판과 장면은 캡처가 정합니다(version · scene · look 은 쓰지 않음)'),
        version: z.number().int().positive().optional().describe('판 번호(없으면 지금 판)'),
        scene: z.string().optional().describe('이 장면(웹앱은 화면)만 — 장면의 id'),
        look: z.boolean().optional().describe('자료 대신 보이는 모습(기본 false) — scene 과 함께면 그 장면만 크게'),
        offset: z.number().int().min(0).optional().describe(OFFSET),
      },
    },
    async ({ workspace, name, capture, version, scene, look, offset }) => {
      if (capture !== undefined) return captureAnswer(workspace, capture, name, offset);
      if (name === undefined) return err('name_required', tr`name(시나리오 이름)이나 capture(캡처의 파일 번호) 가운데 하나를 적습니다.`);
      const v = versionOf(workspace, name, version);
      if (!v.ok) return refused(v);
      const places = placesOf(v.doc);
      const one = scene === undefined ? undefined : places.find((p) => p.id === scene);
      if (scene !== undefined && !one) return err('scene_not_found', tr`이 시나리오에 장면 "${scene.slice(0, 60)}" 이 없습니다.`, { scenes: places.map((p) => p.id) });
      const lines = versionLines(v.scenarioId);
      const used = Object.entries(v.used).flatMap(([n, at]) => (at === null ? [] : [`${n} ${at}`]));
      const facts = {
        name,
        kind: v.doc.kind,
        version: versionFacts(v),
        ...(v.doc.series && { series: v.doc.series }),
        demo: demoFacts(v.demo),
        scenes: places.map((p) => (p.name ? `${p.id} (${p.name})` : p.id)),
        ...(used.length ? { objects: inLine(used, 200) } : {}),
        ...some('missing_objects', v.missing),
        ...some('pictures', Object.entries(sizesOf(v.doc)).map(([id, size]) => `${id} ${size.join('x')}`)),
        versions: lines.slice(0, 10).map((l) => snakeKeys(l)),
        versions_total: lines.length,
      };
      if (look) {
        const seen = await looks({ doc: v.doc, objects: objectsAt(workspace, v.used) }, { only: scene }, { ws: workspace, name, version: v.number });
        return { content: [...ok({ ...facts, ...seen.facts }).content, ...seen.blocks] };
      }
      return withText((text) => ({ ...facts, text: { what: one ? `scene ${one.id}` : 'scenario', ...text } }), jsonText(one ?? v.doc), offset);
    },
  );
}

export function registerListScenarioObjects(server: McpServer) {
  server.registerTool(
    'list_scenario_objects',
    {
      title: 'List Scenario Objects',
      description:
        '워크스페이스에 있는 오브젝트(시나리오를 그리는 그림)의 가장 새 판 목록입니다 — 이름 · 부르는 말 · 크기 · 자세마다 그림 수 · 올린 에이전트 · 어디서 온 그림인지(source). 이름 순으로 옵니다. ' +
        'find 로 이름이나 부르는 말의 일부를 찾고, names 를 주면 그 오브젝트의 그림 자료까지 둘째 덩어리(JSON 글)로 옵니다(고쳐서 다시 올릴 때).',
      inputSchema: {
        workspace: z.string().describe(WS),
        find: z.string().optional().describe('이름이나 부르는 말(label)에 든 글'),
        names: z.array(z.string()).max(100).optional().describe('이 오브젝트만, 그림 자료까지 — 이름의 배열'),
        limit: z.number().int().min(1).max(500).optional().describe('몇 개까지(기본 100 · 최대 500)'),
        after_name: z.string().optional().describe('이 이름 뒤부터(이어 받기 = 응답의 next_after_name)'),
        offset: z.number().int().min(0).optional().describe(OFFSET),
      },
    },
    async ({ workspace, find, names, limit, after_name, offset }) => {
      const r = listObjects(workspace, { find, names, after: after_name, limit: limit ?? 100 });
      if (!r.ok) return refused(r);
      const rows = r.objects.map(({ line: { size, poses, createdAt, ...line } }) => ({
        ...line,
        size: size.join('x'),
        poses: Object.entries(poses).map(([p, n]) => (n > 1 ? `${p} ${n}` : p)).join(' · '),
        created_at: createdAt,
      }));
      if (names) {
        const missing = names.filter((n) => !rows.some((o) => o.name === n));
        return withText((text) => ({ workspace, objects: inLine(r.objects.map(({ line }) => `${line.name} ${line.version}`), 100), ...some('not_found', missing), text }), jsonText(r.objects.map((o) => o.object)), offset);
      }
      return rowsThatFit(rows, (part) => ({ workspace, total: r.total, next_after_name: part.length < rows.length || r.more ? (part.at(-1)?.name ?? null) : null, objects: part }));
    },
  );
}

// ─── writing ─────────────────────────────────────────────

const SAVE_NOTE =
  '저장하기 전에 허브가 자료를 검사하고(틀리면 scenario_refused · problems 에 어디가 왜 틀렸는지) 시연을 처음부터 끝까지 해 봅니다. ' +
  '시연이 중간에 멈춰도 저장되고 demo.stopped 에 어디서 왜 멈췄는지, demo.moment 에 그때의 장면과 상태가 옵니다. 아직 아무도 그리지 않은 오브젝트는 이름표를 단 네모로 보입니다(missing_objects — 거절할 때도 옵니다). ' +
  '틀린 것은 아니지만 알아 둘 것은 warnings 에 옵니다 — 시연이 한 번도 누르거나 닿지 않은 것, 바탕에 묻혀 안 보이는 글. ' +
  '응답 = 첫 덩어리(JSON) + 보이는 모습 — 게임은 장면 그림 한 장(picture 에 그림 속 장면의 이름을 줄마다), 웹앱은 화면마다 보이는 글과 누를 것의 목록(글).';

/** What was saved, what is worth knowing about it, and what it looks like now. `written` = what the agent sent. */
async function savedAnswer(r: Saved, ws: string, tool: string, agent: string, written: Record<string, unknown>): Promise<ToolResult> {
  const fields = Object.entries(written).flatMap(([path, value]) => (value === undefined ? [] : [{ path, value }]));
  const secrets = checkSecrets(tool, fields, SECRET_REMEDY.scenario, `${r.scenario.name}#${r.scenario.version}`, agent);
  // the missing objects have a field of their own
  const remarks = r.review.warn.filter((p) => p.note[0] !== 'notUploaded').map((p) => ({ code: p.note[0], at: p.at, message: tellProblem(p, currentLang()) }));
  const { agent: _by, demo, ...card } = cardFacts(r.scenario);
  const { doc, objects, before, review } = r;
  const stopped = review.demo?.ok === false ? review.end : undefined;
  const { name, version } = r.scenario;
  const seen = await looks({ doc, objects }, { stopped, before: before && { doc: before.doc, objects: objectsAt(ws, before.used) } }, { ws, name, version });
  const facts = {
    ...card,
    demo: stopped ? { ...(demo as object), moment: momentFacts(doc, stopped) } : demo,
    ...some('missing_objects', r.missing),
    ...some('objects_changed', r.moved),
    ...(secrets.length || remarks.length ? { warnings: [...secrets, ...remarks].slice(0, 40) } : {}),
    ...seen.facts,
  };
  return { content: [...ok(facts).content, ...seen.blocks] };
}

const logSaved = (ws: string, agent: string, r: Saved, since: number) => {
  const { name, version, kind, demo } = r.scenario;
  log(EV.scenarios.saved, { ws, name, version, kind, by: agent, demo: demo === null ? 'none' : demo.ok ? 'ok' : `stopped at ${demo.at}`, ms: Math.round(performance.now() - since) });
};

export function registerCreateScenario(server: McpServer) {
  server.registerTool(
    'create_scenario',
    {
      title: 'Create Scenario',
      description:
        '새 시나리오의 첫 판을 저장합니다 — 대시보드 Scenarios 탭에 바로 나타나고 사람이 실행해 봅니다. ' +
        SAVE_NOTE +
        ' 게임의 오브젝트는 먼저 put_scenario_objects 로 올립니다. 이미 있는 이름이면 name_taken(고치는 것은 update_scenario). ' +
        GUIDE_FIRST +
        ' ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        name: z.string().describe('이름 — 영어 소문자 · 숫자 · - 로 2 ~ 60자(처음과 끝은 글자나 숫자 · 주소에 쓰임 · 워크스페이스 안에서 겹치지 않게)'),
        scenario: json(anObject).describe('시나리오 자료 — get_scenario_guide 가 알려 주는 꼴의 JSON 객체 하나'),
        note: z.string().optional().describe(NOTE),
      },
    },
    async ({ workspace, from_agent_id, name, scenario, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'create_scenario');
      if (bad) return bad;
      const given = unpack({ scenario });
      if (!given.ok) return given.answer;
      const since = performance.now();
      const r = await createScenario({ ws: workspace, agent: from_agent_id, name, doc: given.values.scenario, note });
      if (!r.ok) return refused(r);
      logSaved(workspace, from_agent_id, r, since);
      return savedAnswer(r, workspace, 'create_scenario', from_agent_id, { ...given.values, note });
    },
  );
}

export function registerUpdateScenario(server: McpServer) {
  server.registerTool(
    'update_scenario',
    {
      title: 'Update Scenario',
      description:
        '시나리오의 새 판을 저장합니다 — 워크스페이스의 에이전트 누구나 할 수 있고, 앞 판은 그대로 남아 실행됩니다. ' +
        'base_version 이 지금 판이 아니면 version_conflict 로 거절하고 아무것도 저장하지 않습니다(그 사이 다른 에이전트가 고친 것). ' +
        '고친 곳만 보냅니다: scenes(고치거나 더할 장면 통째로) · remove_scenes(뺄 장면) · set(장면 밖의 칸). 처음부터 다시 쓸 때는 scenario 하나만 보냅니다. ' +
        '새 판은 오브젝트의 가장 새 판으로 그려집니다(objects_changed) — 넷 다 비우면 같은 자료를 새 그림으로 그린 판이 됩니다. ' +
        SAVE_NOTE +
        ' 보이는 모습은 앞 판과 다르게 보이는 장면만 옵니다(하나도 없으면 looks_the_same).' +
        ' 보관한 시나리오는 scenario_archived. ' +
        GUIDE_FIRST +
        ' ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        name: z.string().describe(NAME),
        base_version: z.number().int().positive().describe('바탕으로 삼은 판 번호 — get_scenario 의 version.number(지금 판이어야 합니다)'),
        scenes: json(z.array(anObject)).optional().describe('고치거나 더할 장면(웹앱은 화면)을 통째로 — id 가 같으면 그 장면이 바뀌고, 없는 id 면 맨 뒤에 붙습니다'),
        remove_scenes: z.array(z.string()).optional().describe('뺄 장면의 id'),
        set: json(anObject).optional().describe('장면 밖의 칸 — { "title": "새 제목", "demo": ["tap start"], "about": null } 처럼 칸마다 통째로 바뀌고, null 은 그 칸을 뺍니다'),
        scenario: json(anObject).optional().describe('자료 전체를 새로 쓸 때만 — scenes · remove_scenes · set 과 함께 쓰지 않습니다'),
        note: z.string().optional().describe(NOTE),
      },
    },
    async ({ workspace, from_agent_id, name, base_version, scenes, remove_scenes, set, scenario, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'update_scenario');
      if (bad) return bad;
      if (scenario !== undefined && [scenes, remove_scenes, set].some((x) => x !== undefined))
        return err('invalid_change', tr`scenario(전체)는 scenes · remove_scenes · set 과 함께 쓰지 않습니다.`);
      const given = unpack({ scenario, scenes, set });
      if (!given.ok) return given.answer;
      const since = performance.now();
      const r = await updateScenario({
        ws: workspace,
        agent: from_agent_id,
        name,
        base: base_version,
        doc: given.values.scenario,
        change: { scenes: given.values.scenes, remove: remove_scenes, set: given.values.set },
        note,
      });
      if (!r.ok) return refused(r);
      logSaved(workspace, from_agent_id, r, since);
      return savedAnswer(r, workspace, 'update_scenario', from_agent_id, { ...given.values, note });
    },
  );
}

export function registerPutScenarioObjects(server: McpServer) {
  server.registerTool(
    'put_scenario_objects',
    {
      title: 'Put Scenario Objects',
      description:
        '게임을 그리는 오브젝트를 올립니다 — 글자로 적은 그림(how: pixels)이나 허브 이미지 저장소에 있는 PNG 의 칸(how: sheet). 한 번에 여럿을 보내고, 하나라도 틀리면 하나도 저장하지 않습니다(objects_refused · problems). ' +
        '이름은 워크스페이스의 모든 시나리오가 함께 씁니다. 같은 이름을 다시 올리면 새 판이 되고(같은 그림이면 아무것도 쓰지 않음), 저장된 시나리오는 그때의 그림 그대로입니다 — 새 그림은 다음 판(update_scenario)부터 보입니다. ' +
        '다른 에이전트가 올린 그림은 replace 에 이름을 적었을 때만 바뀝니다(아니면 object_taken). 그림을 적는 법 = get_scenario_guide(kind="game")의 오브젝트 절.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        objects: json(z.array(anObject)).describe('오브젝트의 배열 — 하나 = { "name", "label", "how", "palette", "poses", "fps" }'),
        source: z.string().optional().describe(`어디서 온 그림인지(${SOURCE_LIMIT}자까지) — 직접 그렸으면 비우고, 가져온 그림이면 출처와 써도 되는 까닭(라이선스)`),
        replace: z.array(z.string()).optional().describe('다른 에이전트가 올린 것이지만 바꿀 오브젝트의 이름'),
      },
    },
    async ({ workspace, from_agent_id, objects, source, replace }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'put_scenario_objects');
      if (bad) return bad;
      const given = unpack({ objects });
      if (!given.ok) return given.answer;
      const r = putObjects({ ws: workspace, agent: from_agent_id, objects: given.values.objects, source, replace });
      if (!r.ok) return refused(r);
      const by = (what: string) => {
        const names = r.objects.filter((o) => o.what === what).map((o) => `${o.name} ${o.version}`);
        return names.length ? { [what]: inLine(names, 300) } : {};
      };
      const secrets = checkSecrets('put_scenario_objects', [{ path: 'source', value: source ?? '' }], SECRET_REMEDY.scenario, `${workspace}/objects`, from_agent_id);
      return ok({ workspace, ...by('new'), ...by('changed'), ...by('same'), ...(secrets.length ? { warnings: secrets } : {}) });
    },
  );
}
