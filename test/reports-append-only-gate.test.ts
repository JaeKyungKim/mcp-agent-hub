// reports 는 append-only 다 — **소스를 직접 훑어 강제한다**.
//
// ■ 왜 정적 게이트인가
// 2026-08-26 실측: `src` 전체에서 reports 에 대한 쓰기는 `insert` 한 곳뿐이고 UPDATE·DELETE 는
// 없다. 그런데 그건 **아무도 안 썼기 때문**이지 무언가가 막아서가 아니었다 — 테스트도 트리거도
// 없었다. 지금은 둘 다 있다(drizzle/0023 의 reports_no_update · reports_no_delete).
//
// ■ 왜 트리거만으로 부족한가
// 트리거는 **런타임에** 던진다. 즉 누가 UPDATE 경로를 추가하면 코드는 병합되고 테스트도
// (그 경로를 밟지 않는 한) 초록인 채로 배포된 뒤, 라이브에서 처음 터진다. 이 게이트는 그것을
// **병합 전에** 잡는다. 둘은 대체재가 아니다 — 하나는 사고 확률을, 하나는 사고 시점을 다룬다.
//
// ■ 무엇을 지키나
// `/reports/:id` 는 **영구 고정 주소**다. 라이브 문서가 이 주소를 수백 건 참조하고 있어, 내용이
// 움직이면 그 참조들이 조용히 다른 것을 가리키게 된다. 내용을 바꾸려면 같은 name 으로 새 판을
// 발행한다 — 그러면 새 id 가 생기고 옛 주소는 그대로다.
//
// ⚠️ **참조 개수를 여기 적지 않는다.** 계속 늘어나고, 무엇보다 단위를 틀리기 쉽다 — 나는 한 번
// "문서 101개"라고 적었는데 그건 **행 수**였다(같은 name 의 여러 판을 각각 셌다. 문서로는 49개).
// 지금 값은 `npx tsx scripts/verify-live-reports.ts` 가 실행할 때마다 다시 센다.
//
// ■ 예외가 필요해지면
// 이 파일을 고쳐라 — 다만 "왜 예외인지"를 여기 적고 나서 고쳐라. 조용히 늘리면 규칙이 없어진다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** reports 를 UPDATE 해도 되는 자리 — **없다**. 늘리려면 위 주석에 이유를 먼저 적을 것. */
const ALLOWED_UPDATE: string[] = [];

/** 스캐너가 조용히 고장 나 0곳을 찾고 초록이 되는 것을 막는 하한(= 반드시 존재하는 INSERT 자리).
 *  2026-10-16: register_report 핸들러 안의 insert 를 src/reports/register.ts 로 옮겼다(로직 복제 금지). INSERT 자리는 여전히 하나다. */
const REQUIRED_INSERT = 'src/reports/register.ts';

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

interface Hit { file: string; line: number; text: string }

/**
 * `reports` 테이블에 대한 쓰기를 찾는다. drizzle 표기와 생 SQL 을 **둘 다** 본다 —
 * 이 저장소는 두 방식을 섞어 쓰므로(sqlite.prepare 와 db.update) 한쪽만 보면 절반을 놓친다.
 *
 * ⚠️ `report_favorites` · `report_closed` · `report_images` 는 **다른 테이블**이다.
 * 단어 경계를 안 쓰면 그것들이 전부 위반으로 잡힌다(추론이 아니라 실제로 잡혔다).
 */
function writeHits(kind: 'update' | 'delete'): Hit[] {
  const drizzle = new RegExp(`\\.${kind}\\(\\s*reports\\s*\\)`);
  const rawSql = kind === 'update'
    ? /UPDATE\s+`?reports`?\b/i
    : /DELETE\s+FROM\s+`?reports`?\b/i;

  const hits: Hit[] = [];
  for (const f of tsFiles('src')) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (drizzle.test(text) || rawSql.test(text)) {
        hits.push({ file: f.replace(/\\/g, '/'), line: i + 1, text: text.trim().slice(0, 90) });
      }
    });
  }
  return hits;
}

function insertHits(): Hit[] {
  const hits: Hit[] = [];
  for (const f of tsFiles('src')) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (/\.insert\(\s*reports\s*\)/.test(text) || /INSERT\s+INTO\s+`?reports`?\b/i.test(text)) {
        hits.push({ file: f.replace(/\\/g, '/'), line: i + 1, text: text.trim().slice(0, 90) });
      }
    });
  }
  return hits;
}

describe('reports append-only 게이트 — 쓰기 경로는 셀 수 있어야 한다', () => {
  test('스캐너가 실제로 소스를 읽는다 (빈손 초록 방지)', () => {
    const ins = insertHits();
    assert.ok(
      ins.some((h) => h.file === REQUIRED_INSERT),
      `${REQUIRED_INSERT} 의 insert 를 못 찾았다(찾은 것: ${JSON.stringify(ins)}). ` +
        '스캐너가 고장 났거나 파일이 옮겨졌다 — 이 상태의 초록은 아무것도 보장하지 않는다.',
    );
  });

  test('⭐ reports UPDATE 는 허용된 자리에만 있다', () => {
    const unexpected = writeHits('update').filter((h) => !ALLOWED_UPDATE.includes(h.file));
    assert.deepEqual(
      unexpected.map((h) => `${h.file}:${h.line}  ${h.text}`),
      [],
      'reports 를 고치는 경로가 생겼다. /reports/:id 는 영구 고정 주소이고 라이브 문서가 그 주소를 ' +
        '수백 건 참조한다 — 내용이 움직이면 그 참조들이 조용히 다른 것을 가리킨다.',
    );
  });

  test('⭐ reports DELETE 는 어디에도 없다', () => {
    assert.deepEqual(
      writeHits('delete').map((h) => `${h.file}:${h.line}  ${h.text}`),
      [],
      'reports 행을 지우는 코드가 생겼다. 목록에서 감추는 것은 종료(report_closed)로 한다.',
    );
  });

  test('허용 목록에 죽은 경로가 없다 (오타로 게이트가 무력화되지 않게)', () => {
    // 지금은 비어 있어 이 루프가 안 돈다. 나중에 예외를 추가할 때, 그 경로에 실제 UPDATE 가
    // 없으면(오타·이동) 게이트는 통과하지만 아무것도 안 지킨다 — 그 상태를 여기서 잡는다.
    const updates = writeHits('update');
    for (const allowed of ALLOWED_UPDATE) {
      assert.ok(
        updates.some((h) => h.file === allowed),
        `허용 목록의 ${allowed} 에 실제 UPDATE 가 없다 — 경로가 바뀌었거나 오타다.`,
      );
    }
  });
});
