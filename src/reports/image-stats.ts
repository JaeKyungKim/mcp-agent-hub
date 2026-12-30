// 리포트 이미지 저장소(report_images) — 총량 상한 설정 · 읽기 전용 통계(2026-10-23 · 백로그 hub-backlog #1435 §08).
//
// 왜: 장당 상한(저장 3MB)만 있고 총량 상한이 없었다 — 그림은 hub.db 안의 BLOB 이라 쌓이는 만큼 DB · WAL · 배포마다 뜨는
//   백업(hub.db.pre-*)이 같이 부푼다. 그리고 어느 리포트도 가리키지 않는 그림(고아)을 볼 길이 없었다.
// 무엇을: (1) 업로드(POST /images · src/api/routes/images.ts)가 새 그림이면 총량을 재고 넘으면 507 `storage_full`
//   (이미 있는 그림 = 같은 id 는 자리를 새로 차지하지 않으니 그대로 통과). (2) 통계 `imageStats` — 장 수 · 총 바이트 ·
//   고아 · 옛 판만 가리키는 그림 · 없는 그림을 가리키는 ref. 스크립트 `scripts/report-images-stats.ts` 가 읽기 전용 DB 로 부른다.
// ⛔ 지우는 기능은 두지 않는다 — 리포트는 append-only 라 옛 판이 가리키는 그림을 지우면 그 판이 영영 깨진다. 정리는 소유자 몫.
//   그래서 고아 판정도 **모든 판**을 본다 — 옛 판에서 한 번이라도 가리켰으면 고아가 아니다.
// 순수 모듈 — src/db 를 끌어오지 않는다(스크립트가 이것을 import 해도 라이브 hub.db 를 열지 않게). 핸들은 부르는 쪽이 준다.
import type Database from 'better-sqlite3';
import { tr } from '../i18n';

const MB = 1024 * 1024;
const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);

/**
 * 총량 상한 기본값 256MB. 근거(10-23 라이브 읽기 전용): 그림 8장 · 987,167B(약 0.94MB · 넉 달) · 가장 큰 것 310,651B ·
 * hub.db 약 229MB. 지금의 약 270배이고 장당 상한(3MB)으로도 85장 넘게 들어간다. 다 차면 DB 가 두 배쯤 되고 배포 백업마다
 * 그만큼 커진다 — 그 전에 멈추는 선이다. ⚠️ env 로 바꾸려면 ecosystem.config.js 의 passThrough 에 더하고 pm2 delete + start
 * (src/files/store.ts 의 filesConfig 주석) — 그래서 기본값으로 충분하게 잡았다.
 */
export const REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES = 256 * MB;

export interface ReportImagesConfig {
  maxTotalBytes: number;
}

/** 설정은 부를 때마다 env 에서 읽는다(filesConfig 와 같은 결 — 모듈 로드 때 얼리면 시험이 import 순서에 흔들린다). */
export function reportImagesConfig(env: NodeJS.ProcessEnv = process.env): ReportImagesConfig {
  return { maxTotalBytes: num(env.REPORT_IMAGES_MAX_TOTAL_BYTES, REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES) };
}

/** 총량을 넘을 때의 안내 — 지울 수 있는 길이 없다는 것까지 */
export function storageFullMessage(used: number, image: number, limit: number): string {
  return (
    tr`리포트 이미지 저장소가 찼습니다 — 지금 ${used}B 에 이 그림 ${image}B 를 더하면 총량 상한 ${limit}B 를 넘습니다. ` +
    tr`이미 올린 그림(같은 바이트)은 그대로 쓸 수 있습니다. 정리는 허브 소유자가 합니다` +
    tr`(에이전트 · REST 로는 지울 수 없습니다 — 옛 리포트 판이 가리키는 그림을 지우면 그 판이 깨집니다).`
  );
}

/** 리포트 데이터에서 image 블록의 ref 를 모은다 — 섹션 안 · 어디에 묻혀 있든(블록 스키마가 재귀다) */
export function imageRefs(data: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(data)) {
    for (const v of data) imageRefs(v, out);
  } else if (data !== null && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    if (o.type === 'image' && typeof o.ref === 'string') out.add(o.ref);
    for (const v of Object.values(o)) imageRefs(v, out);
  }
  return out;
}

export interface ImageRow {
  id: string;
  byteSize: number;
  storedBytes: number;
  mime: string;
  width: number;
  height: number;
  workspaceId: string | null;
  createdAt: string | null;
  /** 이 그림을 ref 로 가리키는 판 id(오름차순) */
  refVersions: number[];
  /** 그중 최신본(같은 workspace · name 의 마지막 판 · name 없는 리포트는 그 판 자체)인 것 */
  latestRefVersions: number[];
  /** 이 그림이 붙은 칸반 카드 번호(kanban_cards.images · 0053) */
  cards: number[];
  /** The scenario objects drawn from this picture, "<workspace>/<name>" — any version of them: old versions of a scenario still use theirs (0055) */
  objects: string[];
  /** The web apps that show it, "<workspace>/<name>" — any version of them, for the same reason */
  apps: string[];
  /** ref 는 아니지만 글 어딘가에 id 가 적힌 판(예: 본문에 /images/<id> 링크) — 고아 판정과 별개로 보여 준다 */
  mentionedIn: number[];
}

export interface ImageStats {
  images: number;
  /** SUM(byte_size) — 업로드 상한이 재는 값 */
  totalBytes: number;
  /** SUM(length(bytes)) — 위와 다르면 표가 어긋난 것 */
  storedBytes: number;
  limitBytes: number;
  reportsScanned: number;
  /** data 가 JSON 으로 안 읽힌 판(있으면 그 판의 ref 는 못 셌다) */
  unparsedReports: number[];
  rows: ImageRow[];
  /** 어느 판도 ref 로 가리키지 않고 칸반 카드 · 시나리오(오브젝트 · 웹앱)에도 없는 그림 */
  orphans: string[];
  /** 옛 판만 가리키는 그림(최신본에서는 빠졌다 — 고아가 아니다) */
  onlyOldVersions: string[];
  /** 저장소에 없는 그림을 가리키는 ref(register_report 는 ref 를 확인하지 않는다) */
  brokenRefs: { ref: string; versions: number[] }[];
}

/**
 * 장 수 · 총 바이트(SUM(byte_size) — 업로드 상한이 재는 값) · 상한 — 싼 길(관리 탭 저장 공간 · 기획 #2411 D · 11-18).
 * imageStats 의 images · totalBytes · limitBytes 와 같은 값이다(test/admin-page.test.ts 가 대조) — 그쪽은 모든 판의 data 를 훑어
 * 라이브에서 1.3 ~ 3.2초(11-18 읽기 전용 실측 · 2,517 판)라 60초마다 부르지 않는다. 읽기만.
 */
export function imageTotals(sqlite: Database.Database, cfg: ReportImagesConfig = reportImagesConfig()): Pick<ImageStats, 'images' | 'totalBytes' | 'limitBytes'> {
  const r = sqlite.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(byte_size), 0) AS b FROM report_images').get() as { n: number; b: number };
  return { images: r.n, totalBytes: r.b, limitBytes: cfg.maxTotalBytes };
}

const IMAGE_ID_RE = /img_[0-9a-f]{24}/g;
const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
};

/** 읽기만 한다 — SELECT 뿐. 핸들은 부르는 쪽이 연다(스크립트 = readonly). */
export function imageStats(sqlite: Database.Database, cfg: ReportImagesConfig = reportImagesConfig()): ImageStats {
  const imgs = sqlite
    .prepare(
      `SELECT id, byte_size AS byteSize, length(bytes) AS storedBytes, mime, width, height,
              workspace_id AS workspaceId, created_at AS createdAt
         FROM report_images ORDER BY created_at, id`,
    )
    .all() as Omit<ImageRow, 'refVersions' | 'latestRefVersions' | 'mentionedIn' | 'cards' | 'objects' | 'apps'>[];
  const latest = new Set(
    (
      sqlite
        .prepare(
          `SELECT MAX(id) AS id FROM reports WHERE name IS NOT NULL GROUP BY workspace_id, name
           UNION ALL SELECT id FROM reports WHERE name IS NULL`,
        )
        .all() as { id: number }[]
    ).map((r) => r.id),
  );

  const known = new Set(imgs.map((i) => i.id));
  const refs = new Map<string, number[]>();
  const mentions = new Map<string, number[]>();
  const unparsed: number[] = [];
  let scanned = 0;
  for (const r of sqlite.prepare('SELECT id, data FROM reports ORDER BY id').iterate() as Iterable<{ id: number; data: string }>) {
    scanned++;
    let found = new Set<string>();
    try {
      found = imageRefs(JSON.parse(r.data));
    } catch {
      unparsed.push(r.id);
    }
    for (const ref of found) push(refs, ref, r.id);
    // 글에 적힌 id — 판마다 한 번 훑는다(그림 수 × 판 수로 늘지 않게) · id 꼴 = 'img_' + sha256 앞 24자
    for (const id of new Set(r.data.match(IMAGE_ID_RE) ?? [])) {
      if (known.has(id) && !found.has(id)) push(mentions, id, r.id);
    }
  }

  // 칸반 카드에 붙은 그림(0053) — 그 칸이 없는 옛 DB(백업 사본)도 읽는다
  const cards = new Map<string, number[]>();
  const hasCards = (sqlite.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('kanban_cards') WHERE name = 'images'").get() as { n: number }).n > 0;
  if (hasCards)
    for (const r of sqlite.prepare("SELECT id, images FROM kanban_cards WHERE images <> '[]' ORDER BY id").iterate() as Iterable<{ id: number; images: string }>)
      for (const id of new Set(r.images.match(IMAGE_ID_RE) ?? [])) push(cards, id, r.id);

  // The PNG sheets of scenario objects (0055) — a copy of an older DB has no such table
  const objects = new Map<string, string[]>();
  if (sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'scenario_objects'").get())
    for (const r of sqlite
      .prepare("SELECT DISTINCT workspace_id || '/' || name AS name, json_extract(data, '$.image') AS image FROM scenario_objects WHERE json_extract(data, '$.how') = 'sheet' ORDER BY 1")
      .iterate() as Iterable<{ name: string; image: string }>)
      push(objects, r.image, r.name);

  // What a web app shows, or may show later: a number anywhere in one of its versions — a value can hold it as well as a part
  const apps = new Map<string, Set<string>>();
  if (sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'scenario_versions'").get())
    for (const r of sqlite
      .prepare(
        `SELECT s.workspace_id || '/' || s.name AS name, v.doc AS doc FROM scenario_versions v JOIN scenarios s ON s.id = v.scenario_id
          WHERE s.kind = 'app' AND instr(v.doc, 'img_') > 0 ORDER BY 1`,
      )
      .iterate() as Iterable<{ name: string; doc: string }>)
      for (const id of new Set(r.doc.match(IMAGE_ID_RE) ?? [])) apps.set(id, (apps.get(id) ?? new Set()).add(r.name));

  const rows: ImageRow[] = imgs.map((i) => {
    const v = refs.get(i.id) ?? [];
    return {
      ...i,
      refVersions: v,
      latestRefVersions: v.filter((id) => latest.has(id)),
      mentionedIn: mentions.get(i.id) ?? [],
      cards: cards.get(i.id) ?? [],
      objects: objects.get(i.id) ?? [],
      apps: [...(apps.get(i.id) ?? [])],
    };
  });
  const elsewhere = (r: ImageRow): boolean => r.cards.length > 0 || r.objects.length > 0 || r.apps.length > 0;
  return {
    images: rows.length,
    totalBytes: rows.reduce((s, r) => s + r.byteSize, 0),
    storedBytes: rows.reduce((s, r) => s + r.storedBytes, 0),
    limitBytes: cfg.maxTotalBytes,
    reportsScanned: scanned,
    unparsedReports: unparsed,
    rows,
    orphans: rows.filter((r) => r.refVersions.length === 0 && !elsewhere(r)).map((r) => r.id),
    onlyOldVersions: rows.filter((r) => r.refVersions.length > 0 && r.latestRefVersions.length === 0 && !elsewhere(r)).map((r) => r.id),
    brokenRefs: [...refs]
      .filter(([ref]) => !known.has(ref))
      .map(([ref, versions]) => ({ ref, versions }))
      .sort((a, b) => a.ref.localeCompare(b.ref)),
  };
}
