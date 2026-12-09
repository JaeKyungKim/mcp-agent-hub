// 판정기 자기 검사 — 모델 0 · 헤드리스 0. 과제 × 프롬프트 언어마다 새 격리 허브 → 씨앗 → 판정(실패여야) → 이상적 호출(solve) → 판정(성공이어야).
//   npx tsx test/i18n-exp/selftest.ts [과제 id …]
// 판정기가 아무것도 안 해도 성공이라 하거나(가르지 못함) 맞게 해도 실패라 하면(틀린 판정) 종료 1.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  KO_JSON,
  RESULTS,
  call,
  openReadonly,
  probe,
  startHub,
  verifyLang,
  type Lang,
  type Strings,
} from './common';
import { TASKS, seedSanity } from './tasks';

/**
 * preload 기계 시험 — 원문의 모든 글 앞에 표식을 붙인 가짜 초안으로 영어 칸 허브를 띄워, 클라이언트가 받는 글이 전부 바뀌었는지(verifyLang en = 0)
 * 와 한국어로 견주면 전부 다른지(ko ≠ 0)를 본다. 진짜 초안(tools.en.json)이 없어도 돈다.
 */
async function preloadCheck(): Promise<boolean> {
  const ko = JSON.parse(readFileSync(KO_JSON, 'utf8')) as Strings;
  const fake: Strings = {
    instructions: `EN ${ko.instructions}`,
    tools: Object.fromEntries(
      Object.entries(ko.tools).map(([n, t]) => [
        n,
        {
          title: t.title === null ? null : `EN ${t.title}`,
          description: t.description === null ? null : `EN ${t.description}`,
          args: Object.fromEntries(Object.entries(t.args).map(([p, s]) => [p, `EN ${s}`])),
        },
      ]),
    ),
  };
  const dir = join(RESULTS, 'selftest', 'preload');
  mkdirSync(dir, { recursive: true });
  const fakePath = join(dir, 'fake-en.json');
  writeFileSync(fakePath, JSON.stringify(fake));
  const h = await startHub(join(dir, 'hub'), 'en', 'self-preload', fakePath);
  try {
    const p = await probe('i18n-exp-selftest');
    try {
      const asEn = await verifyLang(p.client, 'en', ko, fake);
      const asKo = await verifyLang(p.client, 'ko', ko, fake);
      const r = await call(p.client, 'list_agents', {});
      const ok = asEn.length === 0 && asKo.length > Object.keys(ko.tools).length && !r.isError;
      console.log(
        `${ok ? 'OK ' : 'BAD'} preload en-mismatch=${asEn.length} ko-mismatch=${asKo.length} tool-call=${r.isError ? 'error' : 'ok'} ${asEn.slice(0, 5).join(' ')}`,
      );
      return ok;
    } finally {
      await p.close();
    }
  } finally {
    await h.hub.stop();
  }
}

async function main(): Promise<void> {
  const only = process.argv.slice(2).filter((a) => a !== '--preload');
  let bad = 0;
  if (!(await preloadCheck())) bad++;
  if (process.argv.includes('--preload')) {
    if (bad) process.exit(1);
    return;
  }
  for (const lang of ['ko', 'en'] as Lang[]) {
    for (const task of TASKS.filter((t) => only.length === 0 || only.includes(t.id))) {
      const dir = join(RESULTS, 'selftest', `${task.id}-${lang}`);
      const h = await startHub(dir, 'ko', `self-${task.id}-${lang}`);
      try {
        const p = await probe('i18n-exp-selftest');
        try {
          const seed = await task.seed(p.client, lang);
          const sane = await seedSanity(p.client, task, seed);
          if (sane) throw new Error(sane);
          let db = openReadonly(h.dbPath);
          const before = task.judge(db, lang, seed, '');
          db.close();
          await task.solve(p.client, lang, seed);
          db = openReadonly(h.dbPath);
          const after = task.judge(db, lang, seed, 'db.host = db-a.internal');
          db.close();
          const ok = !before.ok && after.ok;
          if (!ok) bad++;
          console.log(
            `${ok ? 'OK ' : 'BAD'} ${task.id}/${lang} before=${before.ok} after=${after.ok} ${JSON.stringify(after.checks)} ${after.note ?? ''}`,
          );
        } finally {
          await p.close();
        }
      } catch (e) {
        bad++;
        console.log(`ERR ${task.id}/${lang}: ${(e as Error).message}`);
      } finally {
        await h.hub.stop();
      }
    }
  }
  console.log(bad ? `판정기 문제 ${bad}` : '판정기 모두 가름');
  if (bad) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
