// The moment a person captures on the dashboard: a file of the hub, so that it can be told by its number, and the state beside it, so that an
// agent can open the scene as it was (get_scenario with capture). The file is the picture; where a browser cannot make one, the moment as JSON.
//
// The file belongs to the agent that wrote the captured version, and its note says that a person captured it. What a person typed into an app is
// in the state: the page shows it before it is sent, and the row goes when they delete the file (src/files/store.ts).
import { readFile } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import { processImage } from '../api/routes/images';
import { db } from '../db';
import { hubFiles, scenarioCaptures, scenarios } from '../db/schema';
import { filesConfig, getVersion, keepFile, sanitizeFileName, versionBytesPath } from '../files/store';
import { inHubLang, tr } from '../i18n';
import { appStatus, gameStatus, placesOf, tell, type AppState, type GameState, type ScenarioDoc } from './engine';
import { outline } from './outline';
import { no, type Refusal } from './refusal';
import { blank, drawMoment, POINTS } from './still';
import { versionOf } from './store';
import { CAPTURE_MAX_BYTES, type CaptureReply } from './wire';

/** Letters of a state. An ordinary one has a few thousand; lists that were filled to the brim have more. */
const MAX_STATE = 1_000_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const invalid = (why: string) => no(400, 'invalid_capture', why);
export const tooLarge = () => no(413, 'capture_too_large', tr`캡처가 너무 큽니다 — 그림과 상태를 합쳐 ${CAPTURE_MAX_BYTES / 1024 / 1024}MB, 상태는 글자 ${MAX_STATE}자까지입니다.`);

type Kind = 'number' | 'string' | 'boolean' | 'list' | 'object' | 'string or null' | 'object or null';
/** What a moment consists of. A field the engine gets one day has to be written down here too: the types see to it. */
const GAME: Record<keyof GameState, Kind> = {
  t: 'number',
  seed: 'number',
  scene: 'string',
  seen: 'list',
  has: 'object',
  hero: 'object',
  foes: 'list',
  shots: 'list',
  things: 'list',
  gone: 'object',
  placed: 'object',
  looks: 'object',
  opened: 'object',
  done: 'object',
  count: 'object',
  near: 'object',
  say: 'object or null',
  queue: 'list',
  move: 'object or null',
  over: 'object or null',
  log: 'list',
  fx: 'list',
  demo: 'boolean',
  miss: 'number',
  waits: 'list',
  used: 'object',
  rest: 'object',
  clear: 'boolean',
};
const APP: Record<keyof AppState, Kind> = {
  screen: 'string',
  seen: 'list',
  data: 'object',
  toast: 'string or null',
  taps: 'number',
  log: 'list',
  seed: 'number',
  demo: 'boolean',
  miss: 'number',
  waits: 'list',
};
/** What the engine got later. A page that was opened before the hub was brought up to date sends moments without it, and so are those that were
 *  captured before — the types see to it that every such field is in here. */
type Later<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];
const LATER: { game: Record<Later<GameState>, true>; app: Record<Later<AppState>, true> } = {
  game: { demo: true, miss: true, waits: true, used: true, rest: true, clear: true },
  app: { seed: true, demo: true, miss: true, waits: true },
};
const isA = (v: unknown, kind: Kind): boolean =>
  v === null ? kind.endsWith('or null') : Array.isArray(v) ? kind === 'list' : kind.startsWith(typeof v);

/** The state as the engine knows it, without anything else that came with it — or null when it is none */
function momentOf(doc: ScenarioDoc, v: unknown): GameState | AppState | null {
  if (!isObject(v)) return null;
  const fields = Object.entries<Kind>(doc.kind === 'game' ? GAME : APP);
  if (!fields.every(([k, kind]) => (Object.hasOwn(v, k) ? isA(v[k], kind) : Object.hasOwn(LATER[doc.kind], k)))) return null;
  const st = Object.fromEntries(fields.filter(([k]) => Object.hasOwn(v, k)).map(([k]) => [k, v[k]])) as unknown as GameState | AppState;
  try {
    // what opening it does — a state that cannot be read now could not be read by any agent later
    for (const l of st.log) tell(l.note);
    if (doc.kind === 'game') {
      gameStatus(doc, st as GameState);
      drawMoment(blank(doc.size[0] * POINTS, doc.size[1] * POINTS), 0, 0, POINTS, doc, st as GameState, new Map());
    } else {
      appStatus(doc, st as AppState);
      outline(doc, st as AppState);
    }
  } catch {
    return null;
  }
  return st;
}

/** Keeps a moment. `size` = bytes of the file. */
export async function saveCapture(ws: string, name: string, body: unknown): Promise<{ ok: true; reply: CaptureReply; size: number } | Refusal> {
  if (!isObject(body) || !Number.isInteger(body.version)) return invalid(tr`본문은 { version, place, state, png } 입니다 — version 은 판 번호입니다.`);
  const v = versionOf(ws, name, body.version);
  if (!v.ok) return v;
  const { place, png } = body;
  if (typeof place !== 'string' || !placesOf(v.doc).some((p) => p.id === place)) return invalid(tr`place 는 이 판에 있는 장면(웹앱은 화면)의 id 입니다.`);
  if (png !== null && typeof png !== 'string') return invalid(tr`png 는 base64 로 적은 PNG 이거나 null 입니다.`);
  if (JSON.stringify(body.state ?? null).length > MAX_STATE) return tooLarge();
  const state = momentOf(v.doc, body.state);
  if (!state || ('scene' in state ? state.scene : state.screen) !== place) return invalid(tr`state 가 그 장면의 순간이 아닙니다.`);

  const createdAt = new Date().toISOString();
  const title = `${name}-v${v.number}-${place}`;
  let bytes: Buffer = Buffer.from(JSON.stringify({ scenario: name, version: v.number, place, capturedAt: createdAt, state }, null, 2));
  if (png !== null) {
    // written anew like every other picture: only the points survive
    const p = await processImage(Buffer.from(png, 'base64'));
    if (!p.ok) return p.status === 413 ? tooLarge() : p.status >= 500 ? no(500, 'capture_not_saved', p.reason) : invalid(tr`png 를 그림으로 읽을 수 없습니다 — ${p.reason}`);
    if (p.img.mime !== 'image/png') return invalid(tr`png 는 base64 로 적은 PNG 이거나 null 입니다.`);
    bytes = p.img.bytes;
  }
  const kept = await keepFile(
    {
      workspace: ws,
      name: sanitizeFileName(`${title}.${png === null ? 'json' : 'png'}`),
      scope: 'workspace',
      by: v.agent,
      // read by agents later: the language of the hub, not that of the person's browser
      note: (id) => inHubLang(() => tr`사람이 대시보드에서 캡처했습니다 — 시나리오 ${name} · ${v.number}판 · 장면 ${place}. 그 순간의 장면과 상태 = get_scenario(capture="${id}")`),
      bytes,
    },
    filesConfig(),
    (tx, fileId) => tx.insert(scenarioCaptures).values({ fileId, scenarioId: v.scenarioId, version: v.number, place, createdAt, state: JSON.stringify(state) }).run(),
  );
  return kept.ok ? { ok: true, reply: { fileId: kept.fileId, fileName: kept.name, version: v.number, place, createdAt }, size: bytes.length } : kept;
}

export interface Captured {
  fileId: string;
  fileName: string;
  /** the scenario, its version, and the scene or screen */
  name: string;
  version: number;
  place: string;
  createdAt: string;
  state: GameState | AppState;
  /** what the person saw — null where their browser could not make a picture */
  png: Buffer | null;
}

const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** A captured moment by the number a person was given */
export async function openCapture(ws: string, fileId: string): Promise<({ ok: true } & Captured) | Refusal> {
  const c = db
    .select({ name: scenarios.name, version: scenarioCaptures.version, place: scenarioCaptures.place, createdAt: scenarioCaptures.createdAt, state: scenarioCaptures.state, fileName: hubFiles.name })
    .from(scenarioCaptures)
    .innerJoin(scenarios, eq(scenarios.id, scenarioCaptures.scenarioId))
    .innerJoin(hubFiles, eq(hubFiles.id, scenarioCaptures.fileId))
    .where(and(eq(scenarioCaptures.fileId, fileId), eq(scenarios.workspaceId, ws)))
    .get();
  if (!c) return no(404, 'capture_not_found', tr`워크스페이스 ${ws} 에 캡처 "${fileId.slice(0, 40)}" 가 없습니다 — 사람이 지웠거나, 캡처가 아닌 파일입니다(파일은 request_file_download).`);
  // the first version of the file is what was captured, whatever an agent has put on top of it
  const first = getVersion(fileId, 1);
  const path = first && versionBytesPath(filesConfig(), first.id);
  const bytes = path ? await readFile(path).catch(() => null) : null;
  return { ok: true, ...c, fileId, state: JSON.parse(c.state) as GameState | AppState, png: bytes?.subarray(0, 4).equals(PNG_HEAD) ? bytes : null };
}
