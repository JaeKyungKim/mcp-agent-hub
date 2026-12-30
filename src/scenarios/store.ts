// Scenarios — the one set of functions that the agents' tools (src/tools/scenarios.ts) and the dashboard's REST (src/api/routes/scenarios.ts)
// both call. What a document may say and how it plays is the engine's (./engine); this file keeps the versions and the objects.
// What an agent gets to see after saving is in ./shown.
//
// ⛔ Every write is one immediate transaction. A review plays for up to a few seconds while the hub goes on answering others, so what a save
//    was judged by — the name is free, the base version is the newest one — is looked at again inside the transaction.
import { isDeepStrictEqual } from 'node:util';
import { and, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { scenarioObjects, scenarios, scenarioVersions } from '../db/schema';
import { workspaceExists } from '../files/store';
import { currentLang, tr } from '../i18n';
import { applyChange, type Change } from './change';
import { check, checkLooks, MOST, placesOf, tellProblem, type LookObject, type Problem, type Review, type ScenarioDoc, type Series } from './engine';
import { pictureMissing, picturesHere, sizesOf } from './pictures';
import { no, type Refusal } from './refusal';
import { reviewInTurns } from './review-in-turns';
import { SCENARIO_NAME, type DemoResult, type HubScenarios, type ScenarioCard, type ScenarioDetail, type ScenarioList, type VersionLine } from './wire';

export type { Refusal } from './refusal';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;

export const NOTE_LIMIT = 500;
export const SOURCE_LIMIT = 500;

const now = () => new Date().toISOString();

/** Which version of each object a scenario is drawn with; null = nobody had drawn it. The key is what the document calls it. */
export type Used = Record<string, number | null>;
const usedOf = (json: string): Used => JSON.parse(json) as Used;
const drawn = (used: Used): number => Object.values(used).filter((v) => v !== null).length;

// ─── refusals ─────────────────────────────────────────────

const noWorkspace = (ws: string) => no(404, 'workspace_not_found', tr`워크스페이스 ${ws} 가 없습니다.`);
const noScenario = (ws: string, name: string) => no(404, 'scenario_not_found', tr`워크스페이스 ${ws} 에 시나리오 "${name.slice(0, 80)}" 가 없습니다.`);
const noVersion = (name: string, version: unknown, newest: number) =>
  no(404, 'version_not_found', tr`시나리오 ${name} 에 판 ${String(version).slice(0, 20)} 이 없습니다 — 지금 판은 ${newest} 입니다.`, { newestVersion: newest });
const isArchived = (name: string) => no(409, 'scenario_archived', tr`시나리오 ${name} 는 보관되어 있습니다 — 사람이 대시보드에서 꺼내면 고칠 수 있습니다.`);

/** What the checker found, as text in the language of whoever asked · `missing` = the names nobody has drawn yet: the agent has to draw them all
 *  the same, so it hears of them now and not only when the scenario is saved */
const refused = (error: 'scenario_refused' | 'objects_refused', problems: string[], missing: string[] = []) =>
  no(
    400,
    error,
    error === 'scenario_refused' ? tr`시나리오에 틀린 곳이 있어 저장하지 않았습니다 — problems 에 어디가 왜 틀렸는지 있습니다.` : tr`오브젝트에 틀린 곳이 있어 하나도 저장하지 않았습니다 — problems 에 어디가 왜 틀렸는지 있습니다.`,
    { problems, ...(missing.length ? { missingObjects: missing } : {}) },
  );
const told = (bad: Problem[]) => bad.map((p) => tellProblem(p, currentLang()));

// ─── reading ─────────────────────────────────────────────

const rowOf = (tx: Reader, ws: string, name: string) =>
  tx
    .select()
    .from(scenarios)
    .where(and(eq(scenarios.workspaceId, ws), eq(scenarios.name, name)))
    .get();

/** A scenario with what its newest version says about itself — without the document */
const cardRows = (tx: Reader) =>
  tx
    .select({
      workspace: scenarios.workspaceId,
      versionId: scenarioVersions.id,
      name: scenarios.name,
      kind: scenarios.kind,
      device: scenarioVersions.device,
      title: scenarioVersions.title,
      about: scenarioVersions.about,
      version: scenarios.version,
      agent: scenarioVersions.agentId,
      places: scenarioVersions.places,
      objects: scenarioVersions.objects,
      demo: scenarioVersions.demo,
      createdAt: scenarios.createdAt,
      updatedAt: scenarios.updatedAt,
      archivedAt: scenarios.archivedAt,
    })
    .from(scenarios)
    .innerJoin(scenarioVersions, and(eq(scenarioVersions.scenarioId, scenarios.id), eq(scenarioVersions.number, scenarios.version)));

const demoOf = (json: string | null): DemoResult | null => (json === null ? null : (JSON.parse(json) as DemoResult));

type CardRow = NonNullable<ReturnType<ReturnType<typeof cardRows>['get']>>;

/** What each of these versions says about the series it belongs to. It stands in the document only, and a version never changes: a list of a
 *  hundred scenarios reads a hundred documents once and not every time. What a transaction has written may still be taken back, so what is read
 *  inside of one is not kept. */
const seriesRead = new Map<number, Series | null>();
function seriesIn(tx: Reader, versions: number[]): Map<number, Series | null> {
  const found = new Map<number, Series | null>();
  const todo = versions.filter((id) => {
    const had = seriesRead.get(id);
    if (had !== undefined) found.set(id, had);
    return had === undefined;
  });
  if (!todo.length) return found;
  const rows = tx.all<{ id: number; series: string | null }>(
    sql`SELECT id, CASE WHEN instr(doc, '"series"') > 0 THEN json_extract(doc, '$.series') END AS series FROM scenario_versions WHERE id IN (SELECT value FROM json_each(${JSON.stringify(todo)}))`,
  );
  for (const r of rows) {
    const series = r.series === null ? null : (JSON.parse(r.series) as Series);
    found.set(r.id, series);
    if (tx === db) seriesRead.set(r.id, series);
  }
  return found;
}
const cardsOf = (tx: Reader, rows: CardRow[]): ScenarioCard[] => {
  const series = seriesIn(tx, rows.map((r) => r.versionId));
  return rows.map((r) => cardOf(r, series.get(r.versionId) ?? null));
};

const cardOf = (r: CardRow, series: Series | null): ScenarioCard => ({
  name: r.name,
  kind: r.kind as ScenarioCard['kind'],
  ...(r.device === null ? {} : { device: r.device as ScenarioCard['device'] }),
  title: r.title,
  ...(r.about === null ? {} : { about: r.about }),
  ...(series === null ? {} : { series }),
  version: r.version,
  agent: r.agent,
  places: r.places,
  objects: drawn(usedOf(r.objects)),
  demo: demoOf(r.demo),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  archivedAt: r.archivedAt,
});

const cardByName = (tx: Reader, ws: string, name: string): ScenarioCard | null => {
  const r = cardRows(tx)
    .where(and(eq(scenarios.workspaceId, ws), eq(scenarios.name, name)))
    .get();
  return r ? cardsOf(tx, [r])[0] : null;
};

/** What a list holds and in which order: the last one saved first; the archived ones after them, when asked for */
function listed(which: SQL | undefined, withArchived = false) {
  const all = cardRows(db).where(which).orderBy(desc(scenarios.updatedAt), desc(scenarios.id)).all();
  const put = all.filter((r) => r.archivedAt !== null).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
  return { rows: [...all.filter((r) => r.archivedAt === null), ...(withArchived ? put : [])], archived: put.length };
}

/** The scenarios of a workspace */
export function listScenarios(ws: string, o: { archived?: boolean } = {}): ({ ok: true } & ScenarioList) | Refusal {
  if (!workspaceExists(ws)) return noWorkspace(ws);
  const { rows, archived } = listed(eq(scenarios.workspaceId, ws), o.archived);
  return { ok: true, scenarios: cardsOf(db, rows), archived };
}

/** The scenarios of every workspace, each saying which one it is of — for the person's dashboard; the tools of agents ask for one workspace */
export function hubScenarios(o: { archived?: boolean } = {}): HubScenarios {
  const { rows, archived } = listed(undefined, o.archived);
  return { scenarios: cardsOf(db, rows).map((card, i) => ({ workspace: rows[i].workspace, ...card })), archived };
}

/** The rows of the objects a version is drawn with, exactly those versions of them, in the order the document names them */
const rowsAt = (ws: string, used: Used) =>
  db.all<{ name: string; agent: string; source: string | null; data: string }>(
    sql`SELECT o.name AS name, o.agent_id AS agent, o.source AS source, o.data AS data FROM json_each(${JSON.stringify(used)}) j JOIN scenario_objects o ON o.workspace_id = ${ws} AND o.name = j.key AND o.version = j.value ORDER BY j.id`,
  );
const lookIn = (r: { data: string }): LookObject => JSON.parse(r.data) as LookObject;
export const objectsAt = (ws: string, used: Used): LookObject[] => rowsAt(ws, used).map(lookIn);

/** The newest version of each of these objects. `used` names them all: those nobody has drawn with null. */
function newestObjects(ws: string, names: string[]): { objects: LookObject[]; used: Used } {
  const rows = db.all<{ name: string; version: number; data: string }>(
    sql`SELECT o.name AS name, o.version AS version, o.data AS data FROM json_each(${JSON.stringify(names)}) j JOIN scenario_objects o ON o.workspace_id = ${ws} AND o.name = j.value
        AND o.version = (SELECT MAX(version) FROM scenario_objects WHERE workspace_id = ${ws} AND name = j.value) ORDER BY j.id`,
  );
  const version = new Map(rows.map((r) => [r.name, r.version]));
  return { objects: rows.map((r) => JSON.parse(r.data) as LookObject), used: Object.fromEntries(names.map((n) => [n, version.get(n) ?? null])) };
}

const missingIn = (used: Used): string[] => Object.keys(used).filter((n) => used[n] === null);

/** Which version is asked for: the newest unless there is a number (as text, when it comes from an address). It is looked up without being read. */
export function findVersion(ws: string, name: string, version?: unknown): { ok: true; scenarioId: number; number: number; newest: number } | Refusal {
  if (!workspaceExists(ws)) return noWorkspace(ws);
  const s = rowOf(db, ws, name);
  if (!s) return noScenario(ws, name);
  const number = version === undefined || version === null ? s.version : /^[1-9]\d{0,8}$/.test(String(version)) ? Number(version) : 0;
  // they are numbered without a gap, and none is ever deleted
  return number >= 1 && number <= s.version ? { ok: true, scenarioId: s.id, number, newest: s.version } : noVersion(name, version, s.version);
}

/** One version, whole — what its objects look like is asked for separately (objectsAt) */
export interface VersionFull {
  scenarioId: number;
  number: number;
  newest: number;
  agent: string;
  note: string | null;
  createdAt: string;
  demo: DemoResult | null;
  doc: ScenarioDoc;
  used: Used;
  /** the names nobody had drawn when it was saved */
  missing: string[];
}

export function versionOf(ws: string, name: string, version?: unknown): ({ ok: true } & VersionFull) | Refusal {
  const at = findVersion(ws, name, version);
  if (!at.ok) return at;
  const v = db
    .select()
    .from(scenarioVersions)
    .where(and(eq(scenarioVersions.scenarioId, at.scenarioId), eq(scenarioVersions.number, at.number)))
    .get() as typeof scenarioVersions.$inferSelect;
  const used = usedOf(v.objects);
  return { ...at, agent: v.agentId, note: v.note, createdAt: v.createdAt, demo: demoOf(v.demo), doc: JSON.parse(v.doc) as ScenarioDoc, used, missing: missingIn(used) };
}

/** The versions of a scenario, the newest first */
export function versionLines(scenarioId: number): VersionLine[] {
  return db
    .select({ number: scenarioVersions.number, agent: scenarioVersions.agentId, note: scenarioVersions.note, createdAt: scenarioVersions.createdAt, demo: scenarioVersions.demo })
    .from(scenarioVersions)
    .where(eq(scenarioVersions.scenarioId, scenarioId))
    .orderBy(desc(scenarioVersions.number))
    .all()
    .map(({ demo, ...line }) => ({ ...line, demoOk: demoOf(demo)?.ok ?? null }));
}

/** Everything the page needs to run one version */
export function scenarioDetail(ws: string, name: string, version?: unknown): ({ ok: true } & ScenarioDetail) | Refusal {
  const v = versionOf(ws, name, version);
  if (!v.ok) return v;
  const { number, agent, note, createdAt, doc, used, missing, demo } = v;
  const rows = rowsAt(ws, used);
  const origins = Object.fromEntries(rows.map((r) => [r.name, { agent: r.agent, source: r.source }]));
  return { ok: true, scenario: cardByName(db, ws, name) as ScenarioCard, version: { number, agent, note, createdAt, doc, objects: rows.map(lookIn), origins, missing, pictures: sizesOf(doc), demo }, versions: versionLines(v.scenarioId) };
}

// ─── saving ─────────────────────────────────────────────

/** An object that a new version draws in another way than the version before it */
export interface ObjectMoved {
  name: string;
  from: number | null;
  to: number | null;
}

export interface Saved {
  ok: true;
  scenario: ScenarioCard;
  doc: ScenarioDoc;
  objects: LookObject[];
  /** the names nobody has drawn yet */
  missing: string[];
  review: Review;
  /** compared with the version before; empty for the first one */
  moved: ObjectMoved[];
  /** the version it was written on */
  before?: { doc: ScenarioDoc; used: Used };
}

export interface SaveInput {
  ws: string;
  name: string;
  /** who writes it */
  agent: string;
  note?: unknown;
}

function noteOf(v: unknown): { ok: true; note: string | null } | Refusal {
  if (v === undefined || v === null) return { ok: true, note: null };
  const s = typeof v === 'string' ? v.trim() : null;
  if (s === null || s.length > NOTE_LIMIT) return no(400, 'invalid_note', tr`note 는 ${NOTE_LIMIT}자까지의 글입니다.`);
  return { ok: true, note: s || null };
}

type Reviewed = { ok: true; doc: ScenarioDoc; review: Review; objects: LookObject[]; used: Used };

/** Checked, and its demo played. The first look is without the objects: it says which ones the document is drawn with, and which pictures an app
 *  shows — all that is wrong comes in one answer. */
async function reviewed(ws: string, doc: unknown): Promise<Reviewed | Refusal> {
  const { bad, missing: names, pictures } = check(doc);
  const { objects, used } = newestObjects(ws, names);
  const here = picturesHere(pictures.map((p) => p.image));
  const lost = pictures.filter((p) => !here.has(p.image)).map((p) => pictureMissing(p.at, p.image));
  if (bad.length || lost.length) return refused('scenario_refused', [...told(bad), ...lost.slice(0, MOST.answers)], missingIn(used));
  const d = doc as ScenarioDoc;
  const review = await reviewInTurns(d, objects);
  return review.ok ? { ok: true, doc: d, review, objects, used } : refused('scenario_refused', told(review.bad), missingIn(used));
}

/** The engine's result without its log, as it is kept and shown */
function resultOf(review: Review): DemoResult | null {
  if (!review.demo) return null;
  const { log: _log, ...result } = review.demo;
  return result;
}

const nameTaken = (r: typeof scenarios.$inferSelect) =>
  no(
    409,
    'name_taken',
    r.archivedAt === null
      ? tr`시나리오 "${r.name}" 는 이미 있습니다(지금 판 ${r.version}) — 고치려면 update_scenario, 다른 이야기면 다른 이름으로 만듭니다.`
      : tr`시나리오 "${r.name}" 는 이미 있고 보관되어 있습니다 — 다른 이름으로 만듭니다.`,
    { version: r.version, archived: r.archivedAt !== null },
  );

function conflict(tx: Reader, r: typeof scenarios.$inferSelect, base: number): Refusal {
  const newest = tx
    .select({ agent: scenarioVersions.agentId, note: scenarioVersions.note, createdAt: scenarioVersions.createdAt })
    .from(scenarioVersions)
    .where(and(eq(scenarioVersions.scenarioId, r.id), eq(scenarioVersions.number, r.version)))
    .get();
  return no(
    409,
    'version_conflict',
    tr`시나리오 ${r.name} 의 지금 판은 ${r.version} 입니다(${newest?.agent ?? '-'} 가 씀) — base_version ${base} 를 바탕으로는 저장하지 않습니다. 지금 판을 get_scenario 로 읽고 그 위에 고칩니다.`,
    { newestVersion: r.version, ...newest },
  );
}

/** The new row of the version, and the scenario pointing at it */
function commit(input: SaveInput, note: string | null, r: Reviewed, base: { version: number; doc: ScenarioDoc; used: Used } | null): Saved | Refusal {
  const at = now();
  const { doc } = r;
  return db.transaction(
    (tx): Saved | Refusal => {
      const had = rowOf(tx, input.ws, input.name);
      let id: number;
      let number = 1;
      if (base === null) {
        if (had) return nameTaken(had);
        id = tx.insert(scenarios).values({ workspaceId: input.ws, name: input.name, kind: doc.kind, version: 1, createdAt: at, updatedAt: at }).returning({ id: scenarios.id }).get().id;
      } else {
        if (!had) return noScenario(input.ws, input.name);
        if (had.archivedAt !== null) return isArchived(input.name);
        if (had.version !== base.version) return conflict(tx, had, base.version);
        id = had.id;
        number = had.version + 1;
        tx.update(scenarios).set({ version: number, updatedAt: at }).where(eq(scenarios.id, id)).run();
      }
      const demo = resultOf(r.review);
      tx.insert(scenarioVersions)
        .values({
          scenarioId: id,
          number,
          agentId: input.agent,
          createdAt: at,
          title: doc.title,
          about: doc.about ?? null,
          device: doc.kind === 'app' ? (doc.device ?? 'window') : null,
          places: placesOf(doc).length,
          note,
          demo: demo && JSON.stringify(demo),
          objects: JSON.stringify(r.used),
          doc: JSON.stringify(doc),
        })
        .run();
      return {
        ok: true,
        scenario: cardByName(tx, input.ws, input.name) as ScenarioCard,
        doc,
        objects: r.objects,
        missing: missingIn(r.used),
        review: r.review,
        moved: base === null ? [] : movedFrom(base.used, r.used),
        ...(base && { before: base }),
      };
    },
    { behavior: 'immediate' },
  );
}

const movedFrom = (before: Used, after: Used): ObjectMoved[] =>
  Object.keys(after)
    .filter((n) => Object.hasOwn(before, n) && before[n] !== after[n])
    .map((name) => ({ name, from: before[name], to: after[name] }));

/** The first version of a new scenario */
export async function createScenario(input: SaveInput & { doc: unknown }): Promise<Saved | Refusal> {
  if (!SCENARIO_NAME.test(input.name))
    return no(400, 'invalid_name', tr`이름은 영어 소문자 · 숫자 · - 로 2 ~ 60자이고 처음과 끝은 글자나 숫자입니다(주소에 쓰입니다) — "${input.name.slice(0, 80)}".`);
  const n = noteOf(input.note);
  if (!n.ok) return n;
  if (!workspaceExists(input.ws)) return noWorkspace(input.ws);
  const had = rowOf(db, input.ws, input.name);
  if (had) return nameTaken(had);
  const r = await reviewed(input.ws, input.doc);
  return r.ok ? commit(input, n.note, r, null) : r;
}

export interface UpdateInput extends SaveInput {
  /** the version the change was made on — it has to be the newest one */
  base: number;
  /** the whole document … */
  doc?: unknown;
  /** … or only what is different. Neither = the same document drawn with the newest objects. */
  change?: Change;
}

/** The next version. It is drawn with the newest version of every object. */
export async function updateScenario(input: UpdateInput): Promise<Saved | Refusal> {
  const n = noteOf(input.note);
  if (!n.ok) return n;
  if (!workspaceExists(input.ws)) return noWorkspace(input.ws);
  const had = rowOf(db, input.ws, input.name);
  if (!had) return noScenario(input.ws, input.name);
  if (had.archivedAt !== null) return isArchived(input.name);
  if (had.version !== input.base) return conflict(db, had, input.base);
  const before = versionOf(input.ws, input.name, input.base);
  if (!before.ok) return before;

  let doc = input.doc;
  if (doc === undefined) {
    const changed = applyChange(before.doc, input.change ?? {});
    if (!changed.ok) return changed;
    doc = changed.doc;
  }
  const r = await reviewed(input.ws, doc);
  if (!r.ok) return r;
  if (r.doc.kind !== before.doc.kind) return no(400, 'kind_changed', tr`종류(kind)는 바꿀 수 없습니다 — 새 이름으로 만듭니다.`);
  if (isDeepStrictEqual(r.doc, before.doc) && isDeepStrictEqual(r.used, before.used))
    return no(409, 'nothing_changed', tr`판 ${input.base} 와 다른 곳이 없어 새 판을 만들지 않았습니다.`, { version: input.base });
  return commit(input, n.note, r, { version: input.base, doc: before.doc, used: before.used });
}

/** A person puts a scenario away or takes it out again. Nothing is lost, and it can still be run. */
export function setArchived(ws: string, name: string, archived: unknown): { ok: true; scenario: ScenarioCard } | Refusal {
  if (typeof archived !== 'boolean') return no(400, 'invalid_request', tr`archived 는 true 나 false 입니다.`);
  return db.transaction(
    (tx): { ok: true; scenario: ScenarioCard } | Refusal => {
      if (!workspaceExists(ws)) return noWorkspace(ws);
      const r = rowOf(tx, ws, name);
      if (!r) return noScenario(ws, name);
      if ((r.archivedAt !== null) !== archived)
        tx.update(scenarios)
          .set({ archivedAt: archived ? now() : null })
          .where(eq(scenarios.id, r.id))
          .run();
      return { ok: true, scenario: cardByName(tx, ws, name) as ScenarioCard };
    },
    { behavior: 'immediate' },
  );
}

// ─── objects ─────────────────────────────────────────────

export interface ObjectPut {
  name: string;
  version: number;
  /** new = the first drawing under this name · changed = a new version · same = it was there like this, nothing is written */
  what: 'new' | 'changed' | 'same';
}

/** A drawing of cells: the picture is in the hub's image store, is a PNG and holds every cell — the engine knows only its number */
function sheetProblems(objects: LookObject[]): string[] {
  const sheets = objects.filter((o) => o.how === 'sheet');
  const images = picturesHere(sheets.map((o) => o.image));
  return sheets.flatMap((o) => {
    const img = images.get(o.image);
    if (!img) return [pictureMissing(`${o.name}.image`, o.image)];
    if (img.mime !== 'image/png') return [tr`${o.name}.image: PNG 여야 한다 — 이 이미지는 ${img.mime}`];
    const [w, h] = o.cell;
    return Object.entries(o.poses).flatMap(([pose, frames]) =>
      frames.flatMap(([x, y], i) => ((x + 1) * w <= img.width && (y + 1) * h <= img.height ? [] : [tr`${o.name}.${pose}[${i}]: 칸 [${x}, ${y}] 이 그림 밖이다 — 그림은 ${img.width}×${img.height}점`])),
    );
  });
}

const newestObject = (tx: Reader, ws: string, name: string) =>
  tx
    .select()
    .from(scenarioObjects)
    .where(and(eq(scenarioObjects.workspaceId, ws), eq(scenarioObjects.name, name)))
    .orderBy(desc(scenarioObjects.version))
    .limit(1)
    .get();

/**
 * Puts drawings into the workspace — all of them or none. The name is what documents call them by, and every scenario of the workspace that is
 * saved from now on is drawn with the newest one; so a drawing of another agent is only replaced when its name is in `replace`.
 * `source` = where they come from; left out, a changed drawing keeps what was said about the one before.
 */
export function putObjects(input: { ws: string; agent: string; objects: unknown; source?: unknown; replace?: string[] }): { ok: true; objects: ObjectPut[] } | Refusal {
  const { ws, agent } = input;
  if (!workspaceExists(ws)) return noWorkspace(ws);
  const source = typeof input.source === 'string' ? input.source.trim() || null : null;
  if ((source ?? '').length > SOURCE_LIMIT) return no(400, 'invalid_source', tr`source 는 ${SOURCE_LIMIT}자까지의 글입니다.`);
  const { bad } = checkLooks(input.objects);
  if (bad.length) return refused('objects_refused', told(bad));
  const objects = input.objects as LookObject[];
  if (!objects.length) return no(400, 'objects_required', tr`objects 가 비었습니다.`);
  const wrong = sheetProblems(objects);
  if (wrong.length) return refused('objects_refused', wrong.slice(0, MOST.answers));

  const at = now();
  return db.transaction(
    (tx): { ok: true; objects: ObjectPut[] } | Refusal => {
      const had = objects.map((o) => newestObject(tx, ws, o.name));
      const same = objects.map((o, i) => had[i] !== undefined && isDeepStrictEqual(JSON.parse(had[i].data), o) && (source === null || source === had[i].source));
      const others = had.filter((h, i) => h !== undefined && !same[i] && h.agentId !== agent && !input.replace?.includes(h.name)) as (typeof scenarioObjects.$inferSelect)[];
      if (others.length)
        return no(
          409,
          'object_taken',
          tr`다른 에이전트가 올린 오브젝트와 이름이 같습니다 — 하나도 저장하지 않았습니다. 다른 그림이면 다른 이름을 쓰고, 그 그림을 고치는 것이면 replace 에 이름을 적습니다: ${others.map((o) => `${o.name}(${o.agentId})`).join(' · ')}`,
          { taken: others.map((o) => ({ name: o.name, agent: o.agentId, version: o.version })) },
        );
      return {
        ok: true,
        objects: objects.map((o, i): ObjectPut => {
          const version = same[i] ? (had[i]?.version ?? 1) : (had[i]?.version ?? 0) + 1;
          if (!same[i])
            tx.insert(scenarioObjects)
              .values({ workspaceId: ws, name: o.name, version, agentId: agent, createdAt: at, source: source ?? had[i]?.source ?? null, data: JSON.stringify(o) })
              .run();
          return { name: o.name, version, what: same[i] ? 'same' : version === 1 ? 'new' : 'changed' };
        }),
      };
    },
    { behavior: 'immediate' },
  );
}

/** What an agent sees of an object before it uses it */
export interface ObjectLine {
  name: string;
  label: string | null;
  how: LookObject['how'];
  /** points across and down */
  size: [number, number];
  /** pose → how many pictures it has */
  poses: Record<string, number>;
  version: number;
  agent: string;
  source: string | null;
  createdAt: string;
}

const lineOf = (r: typeof scenarioObjects.$inferSelect, o: LookObject): ObjectLine => ({
  name: r.name,
  label: o.label ?? null,
  how: o.how,
  size: o.how === 'sheet' ? o.cell : sizeOfDrawing(o.poses),
  poses: Object.fromEntries(Object.entries(o.poses).map(([p, frames]) => [p, frames.length])),
  version: r.version,
  agent: r.agentId,
  source: r.source,
  createdAt: r.createdAt,
});
function sizeOfDrawing(poses: Record<string, string[][]>): [number, number] {
  const [first] = Object.values(poses)[0];
  return [first[0].length, first.length];
}

/** The newest version of the objects of a workspace, by name. `find` = part of a name or a label, `after` = go on behind this name. */
export function listObjects(ws: string, o: { names?: string[]; find?: string; after?: string; limit: number }): { ok: true; total: number; objects: { line: ObjectLine; object: LookObject }[]; more: boolean } | Refusal {
  if (!workspaceExists(ws)) return noWorkspace(ws);
  const newest = sql`${scenarioObjects.version} = (SELECT MAX(version) FROM scenario_objects x WHERE x.workspace_id = ${scenarioObjects.workspaceId} AND x.name = ${scenarioObjects.name})`;
  const rows = db
    .select()
    .from(scenarioObjects)
    .where(and(eq(scenarioObjects.workspaceId, ws), newest, o.names ? inArray(scenarioObjects.name, o.names) : undefined, o.after === undefined ? undefined : gt(scenarioObjects.name, o.after)))
    .orderBy(scenarioObjects.name)
    .all()
    .map((r) => {
      const object = JSON.parse(r.data) as LookObject;
      return { line: lineOf(r, object), object };
    });
  const want = o.find?.trim().toLowerCase();
  const found = want ? rows.filter(({ line }) => line.name.toLowerCase().includes(want) || line.label?.toLowerCase().includes(want)) : rows;
  const total = db
    .select({ n: sql<number>`COUNT(DISTINCT ${scenarioObjects.name})` })
    .from(scenarioObjects)
    .where(eq(scenarioObjects.workspaceId, ws))
    .get();
  return { ok: true, total: total?.n ?? 0, objects: found.slice(0, o.limit), more: found.length > o.limit };
}
