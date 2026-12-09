// 리포트 블록 계약은 **세 곳에 따로 선언돼 있다.** 이 게이트는 셋이 갈라지는 것을 막는다.
//
//   ① 받아들이는 것  src/reports/schema.ts        — register_report 의 zod 판별 유니온
//   ② 알려주는 것    src/reports/catalog.ts       — list_report_templates 가 에이전트에게 주는 목록
//   ③ 그리는 것      hub-ui/.../blocks.tsx        — BlockNode 의 switch 분기
//
// 왜 게이트가 필요한가 — **셋이 갈라지면 전부 조용하다**:
//   ①에 있는데 ③에 없다  → 허브는 200 을 주고 저장까지 하는데 **화면만 빈다**. 쓴 사람은
//                          성공했다고 믿고, 보는 사람은 리포트가 원래 그런 줄 안다.
//   ①에 있는데 ②에 없다  → 에이전트가 그 블록의 **존재 자체를 모른다**. 아무도 안 쓰니
//                          아무도 신고하지 않는다(기능이 있는데 없는 것과 같아진다).
//   ②에 있는데 ①에 없다  → 카탈로그를 믿고 보낸 에이전트가 **거부만 당한다**.
//
// 블록 하나 추가는 파일 셋을 고치는 일이고, 하나를 빠뜨려도 지금까지는 아무도 안 알려줬다.
//
// ⚠️ ③은 텍스트로 읽는다 — blocks.tsx 는 JSX+react 라 루트 스위트에서 import 할 수 없다
//    (react 는 hub-ui/node_modules 에만 있다). 그래서 **파서가 헛돌면 조용히 0이 되는** 위험이
//    있고, 아래 §0 이 그것만 따로 막는다(스캐너가 빈손으로 초록이 되는 것을 금지).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { blockSchema } from '../src/reports/schema';
import { REPORT_CATALOG } from '../src/reports/catalog';

const FE_PATH = join(process.cwd(), 'hub-ui', 'src', 'components', 'reports', 'blocks.tsx');

/** 하한 — 블록을 지우는 일은 사실상 없으므로, 이보다 적게 나오면 **세는 쪽이 고장난 것**이다. */
const MIN_BLOCKS = 15;

const sortUniq = (a: string[]): string[] => [...new Set(a)].sort();

/** ① zod 판별 유니온에서 실제 리터럴을 꺼낸다(정규식이 아니라 런타임 구조를 읽는다). */
function acceptedTypes(): string[] {
  const u = blockSchema as unknown as { options?: unknown[] };
  assert.ok(Array.isArray(u.options), 'blockSchema.options 가 배열이 아니다 — zod 판별 유니온 구조가 바뀌었다');
  const names = u.options.map((opt) => {
    const shape = (opt as { shape?: Record<string, { value?: unknown }> }).shape;
    const v = shape?.['type']?.value;
    assert.equal(typeof v, 'string', `판별자 리터럴을 못 읽었다: ${JSON.stringify(opt).slice(0, 120)}`);
    return v as string;
  });
  return sortUniq(names);
}

/** ② 카탈로그가 광고하는 목록. */
function advertisedTypes(): string[] {
  const blocks = REPORT_CATALOG.blocks as ReadonlyArray<{ type?: unknown }>;
  assert.ok(Array.isArray(blocks), 'REPORT_CATALOG.blocks 가 배열이 아니다');
  return sortUniq(blocks.map((b) => {
    assert.equal(typeof b.type, 'string', `카탈로그 항목에 type 이 없다: ${JSON.stringify(b).slice(0, 120)}`);
    return b.type as string;
  }));
}

/** ③ BlockNode 의 switch 분기. blocks.tsx 에 switch 는 하나뿐임을 §0 에서 확인한다. */
function renderedTypes(): string[] {
  const src = readFileSync(FE_PATH, 'utf8');
  return sortUniq([...src.matchAll(/^\s*case '([a-zA-Z]+)':/gm)].map((m) => m[1]!));
}

/** 사람이 읽을 수 있는 차집합 문장. */
function diff(a: string[], b: string[]): string {
  const only = a.filter((x) => !b.includes(x));
  return only.length ? only.join(', ') : '';
}

describe('§0 스캐너 자체가 살아 있는가 (빈손으로 초록이 되는 것을 금지)', () => {
  test('세 목록 모두 하한 이상을 세었다', () => {
    for (const [label, list] of [
      ['schema(받는 것)', acceptedTypes()],
      ['catalog(알리는 것)', advertisedTypes()],
      ['blocks.tsx(그리는 것)', renderedTypes()],
    ] as const) {
      assert.ok(
        list.length >= MIN_BLOCKS,
        `${label} 에서 ${list.length}종만 세었다(하한 ${MIN_BLOCKS}) — 파일이 이동했거나 파서가 소스와 안 맞는다. ` +
          '이 상태로는 아래 비교가 전부 무의미하다.',
      );
    }
  });

  test('blocks.tsx 에 switch 는 하나뿐이다 (case 파싱의 전제)', () => {
    const src = readFileSync(FE_PATH, 'utf8');
    const n = [...src.matchAll(/switch\s*\(/g)].length;
    assert.equal(
      n, 1,
      `switch 가 ${n}개다 — case 를 파일 전체에서 긁으면 블록이 아닌 분기가 섞인다. ` +
        '파싱을 BlockNode 함수 본문으로 좁혀야 한다.',
    );
  });
});

describe('§1 세 선언이 일치한다', () => {
  test('⭐ 받는 것 ≡ 그리는 것 (저장되는데 화면에 안 나오는 블록이 없다)', () => {
    const accepted = acceptedTypes();
    const rendered = renderedTypes();
    assert.deepEqual(accepted, rendered,
      `저장은 되는데 **화면에 안 나오는** 블록: [${diff(accepted, rendered)}] / ` +
      `화면에만 있고 **등록이 거부되는** 블록: [${diff(rendered, accepted)}]`);
  });

  test('⭐ 받는 것 ≡ 알리는 것 (에이전트가 못 배우는 블록이 없다)', () => {
    const accepted = acceptedTypes();
    const advertised = advertisedTypes();
    assert.deepEqual(accepted, advertised,
      `카탈로그에 **없어서 아무도 못 쓰는** 블록: [${diff(accepted, advertised)}] / ` +
      `카탈로그가 광고하는데 **등록이 거부되는** 블록: [${diff(advertised, accepted)}]`);
  });
});

describe('§2 카탈로그 샘플이 스키마를 통과한다 (예제가 거짓이면 따라 쓴 에이전트가 거부당한다)', () => {
  test('samples 의 모든 블록이 blockSchema 를 통과한다', () => {
    const samples = REPORT_CATALOG.samples as ReadonlyArray<unknown>;
    assert.ok(Array.isArray(samples) && samples.length > 0, 'REPORT_CATALOG.samples 가 비었다 — 이 시험은 판별력이 없다');
    const failed: string[] = [];
    for (const s of samples) {
      const r = blockSchema.safeParse(s);
      if (!r.success) {
        const t = (s as { type?: string }).type ?? '(type 없음)';
        failed.push(`${t}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(' | ')}`);
      }
    }
    assert.deepEqual(failed, [], `카탈로그 샘플이 스키마를 통과하지 못한다:\n  ${failed.join('\n  ')}`);
  });
});
