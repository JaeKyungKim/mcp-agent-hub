// Locks the tool-registry single-source contract (Phase 2b): the live server,
// the manifest, and /health all derive from TOOL_REGISTRARS, so they cannot drift.
//
// `./setup-testdb` first: importing the tool modules pulls in `../db`, which
// would otherwise open the real hub.db.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { TOOL_REGISTRARS } from '../src/tools/registry';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { sqlite } from '../src/db';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('tool registry / manifest single source', () => {
  test('manifest covers every registrar with unique, non-empty names', () => {
    assert.equal(TOOL_MANIFEST.length, TOOL_REGISTRARS.length, 'manifest must cover all registrars');
    const names = TOOL_MANIFEST.map((t) => t.name);
    assert.ok(names.every((n) => typeof n === 'string' && n.length > 0), 'names must be non-empty');
    assert.equal(new Set(names).size, names.length, 'tool names must be unique');
    assert.ok(names.length >= 32, 'tool-count floor — catches accidental mass-deletion; bump when the set intentionally shrinks');
  });

  test('every field has a type a person can read — a choice names its options', () => {
    assert.deepEqual(TOOL_MANIFEST.flatMap((t) => t.params.filter((p) => p.type.includes('unknown')).map((p) => `${t.name}.${p.name}`)), []);
    const images = (tool: string) => {
      const p = TOOL_MANIFEST.find((t) => t.name === tool)?.params.find((x) => x.name === 'images');
      return [p?.type, p?.required];
    };
    assert.deepEqual(images('submit_kanban_card'), ['"none"|array', false]);
    assert.deepEqual(images('update_kanban_card'), ['"none"|array', false]);
  });

  // 도구 설명은 MCP 전송을 거치며 **NFKC 정규화**된다. 2026-08-12 라이브에서 실측: 설명에 쓴
  // 원문자 ①②③가 클라이언트에는 1/2/3으로 도착해 "①②를 쓰는 편이 낫습니다"가
  // "12를 쓰는 편이 낫습니다"라는 뜻 없는 문장이 됐다. 값 손실이 아니라 **안내문이 뜻을 잃는** 실패다.
  //
  // 그래서 NFKC로 모양이 바뀌는 문자는 설명에 쓰지 않는다. 이건 신고용 탐지기가 아니라 게이트다 —
  // 여기서 막히면 그런 설명은 애초에 배포되지 않는다(원문자 대신 "(1)" 또는 모드 이름을 쓸 것).
  test('설명·파라미터 문구가 NFKC 정규화를 견딘다 (전송 중 뜻이 바뀌지 않는다)', () => {
    const offenders: string[] = [];
    const check = (tool: string, label: string, s: string | null) => {
      if (!s || s.normalize('NFKC') === s) return;
      // 바뀌는 문자만 뽑는다 — 긴 설명을 통째로 던지면 어디가 문제인지 안 보인다.
      const changed = [...new Set([...s])].filter((ch) => ch.normalize('NFKC') !== ch);
      offenders.push(
        `${tool} ${label}: ` +
          changed.map((c) => `${JSON.stringify(c)}→${JSON.stringify(c.normalize('NFKC'))}`).join(', '),
      );
    };
    for (const t of TOOL_MANIFEST) {
      check(t.name, 'title', t.title);
      check(t.name, 'description', t.description);
      for (const p of t.params) check(t.name, `param(${p.name})`, p.description);
    }
    assert.deepEqual(offenders, [], `NFKC로 뜻이 바뀌는 문자가 설명에 있다:\n  ${offenders.join('\n  ')}`);
  });
});
