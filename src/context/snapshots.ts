// shared_context 스냅샷 커널 — 파괴적 쓰기 직전 값 보관 + 키당 상한 유지.
//
// shared_context는 (key, workspace) upsert 단일 행이라 덮어쓰면 이전 값이 영구 소멸한다.
// 실사용 사고: "압축" 중 살아있는 3건(데이터 보존 지시 포함) 유실 → 복구 수단이 없었다.
// 구조 인식 읽기(keys_only·paths)는 사고 **확률**을 낮추지만 쓸 줄 알아야 효과가 나고,
// 스냅샷은 **아무도 아무것도 안 해도** 사고 **비용**을 0으로 만든다. 둘은 대체재가 아니다.
import { db, sqlite } from '../db';
import { sharedContext, contextSnapshots } from '../db/schema';
import { and, eq } from 'drizzle-orm';

/** 키당 유지할 스냅샷 수. 사고는 늦게 발견되므로(침묵은 필요해질 때까지 안 보임) N=1로는 부족하다. */
export const SNAPSHOT_KEEP = 5;

// 지금 쓰기가 가능한 사유만 나열한다. **읽기는 이 유니온으로 좁히지 않는다**(SnapshotMeta.reason: string) —
// 2026-08-04 롤백으로 사라진 툴들이 남긴 행이 실제로 있다(set_context_item 44 · patch_context 27 ·
// delete_context_item 14, 실측). 과거 행을 사실대로 읽으려면 읽기 타입이 느슨해야 한다.
//
// ⚠️ 호출부는 **자기 툴 이름**을 넣어라. reason 은 스냅샷 행의 유일한 출처 컬럼이라
// (owner_id·updated_at 은 덮이기 전 *값*의 것이지 쓴 사람의 것이 아니다) 다른 툴 이름을 넣으면
// 사고 후 "이 값이 어떤 경로로 바뀌었나"의 유일한 근거가 거짓이 된다.
// patch_context 는 위 27건과 같은 이름을 쓰므로 옛 이력과 새 이력이 갈라지지 않는다.
export type SnapshotReason = 'set_context' | 'delete_context' | 'patch_context';

/**
 * 값이 바뀌기 **직전**에 호출한다. 기존 행이 없으면(최초 생성) 잃을 값이 없으므로 아무것도 안 한다.
 * 보관 후 키당 최근 SNAPSHOT_KEEP개만 남기고 정리한다.
 *
 * 호출자의 트랜잭션 안에서 불려도 안전하도록 별도 트랜잭션을 열지 않는다(중첩 방지).
 */
export function captureSnapshot(workspace: string, key: string, reason: SnapshotReason): boolean {
  const prev = db
    .select()
    .from(sharedContext)
    .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
    .get();
  if (!prev) return false; // 최초 생성 — 잃을 이전 값이 없음

  db.insert(contextSnapshots)
    .values({
      workspaceId: workspace,
      key,
      value: prev.value,
      summary: prev.summary,
      ownerId: prev.ownerId,
      updatedAt: prev.updatedAt,
      snapshotAt: new Date().toISOString(),
      reason,
    })
    .run();

  // 키당 상한 유지 — 최신 N개를 제외하고 삭제(저장 비용 유계).
  sqlite
    .prepare(
      `DELETE FROM context_snapshots
        WHERE workspace_id = ? AND key = ?
          AND id NOT IN (
            SELECT id FROM context_snapshots
             WHERE workspace_id = ? AND key = ?
             ORDER BY id DESC LIMIT ?
          )`,
    )
    .run(workspace, key, workspace, key, SNAPSHOT_KEEP);

  return true;
}

export interface SnapshotMeta {
  id: number;
  size: number;
  summary: string | null;
  owner_id: string | null;
  updated_at: string | null;
  snapshot_at: string;
  reason: string;
}

/**
 * 키의 스냅샷 목록(최신순) — **응답에 값은 넣지 않는다**(목록이 다시 한도를 넘지 않도록).
 *
 * ⚠️ size 는 **JS 문자열 길이(UTF-16 단위)** 로 센다. SQL `length(value)` 를 쓰면 안 된다 —
 * SQLite 의 length()는 **코드포인트**를 세는데 이 저장소의 다른 모든 크기 표기
 * (get_context.total_size · patch_context 의 old_size/new_size · set_context.size)는 JS `.length` 다.
 * 두 단위가 섞이면 **BMP 밖 문자(이모지 등) 개수만큼 숫자가 어긋난다**.
 *
 * 2026-08-13 라이브 테스트에서 실제로 발생: 86,952자 문서를 patch 한 뒤 스냅샷 목록은 86,947 을,
 * patch 응답은 old_size 86,952 를 보고했다(차이 5 = 서로게이트 쌍 5개 🔧🔑🔬🔗). 값은 sha256 으로
 * 온전함을 확인했지만, **복구가 제대로 됐는지 크기로 검증하려는 호출자에게는 "5자 잃었다"는 거짓 경보**다.
 * 스냅샷은 사고 직후에 쓰는 도구라 그 순간의 거짓 경보가 특히 나쁘다.
 *
 * 값을 SELECT 하지만 반환하지는 않는다 — 길이를 재려면 텍스트가 필요하고(SQLite 로는 UTF-16 길이를
 * 계산할 수 없다: 코드포인트 수와 UTF-8 바이트 수만으로는 4바이트 문자 개수가 유일하게 정해지지 않는다),
 * 키당 최대 SNAPSHOT_KEEP(5)개라 비용이 유계다.
 */
export function listSnapshots(workspace: string, key: string): SnapshotMeta[] {
  const rows = sqlite
    .prepare(
      `SELECT id, value, summary, owner_id, updated_at, snapshot_at, reason
         FROM context_snapshots
        WHERE workspace_id = ? AND key = ?
        ORDER BY id DESC`,
    )
    .all(workspace, key) as (Omit<SnapshotMeta, 'size'> & { value: string | null })[];
  return rows.map(({ value, ...meta }) => ({ ...meta, size: (value ?? '').length }));
}

/** 스냅샷 1건의 전체 값 — 복구용. 없으면 null. */
export function getSnapshot(workspace: string, key: string, id: number) {
  return (
    db
      .select()
      .from(contextSnapshots)
      .where(
        and(
          eq(contextSnapshots.workspaceId, workspace),
          eq(contextSnapshots.key, key),
          eq(contextSnapshots.id, id),
        ),
      )
      .get() ?? null
  );
}
