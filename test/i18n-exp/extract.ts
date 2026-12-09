// 원문 뽑기 — 격리 허브(한국어 · preload 없음)의 initialize 안내문과 tools/list 를 tools.ko.json 으로(손으로 옮기지 않는다).
//   npx tsx test/i18n-exp/extract.ts
// 결과 = test/i18n-exp/tools.ko.json(원문 스냅샷 · 영어 초안 tools.en.json 의 키 정본) + results/extract/tools-list.raw.json(받은 그대로).
// 안내문은 세션마다 주소가 들어가므로 틀로 남긴다 — `{rest}` = REST 바탕 · `{cacert}` = https 일 때 `--cacert <CA> `(채운 것이 원문과 같은지 왕복 검사).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KO_JSON, REPO, RESULTS, loadWalk, probe, startHub, type Strings } from './common';

async function main(): Promise<void> {
  const dir = join(RESULTS, 'extract');
  const { walkDescriptions, instructionSlots, fillInstructions } = await loadWalk();
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: REPO,
    encoding: 'utf8',
  }).trim();
  const dirty =
    execFileSync('git', ['status', '--porcelain', '--', 'src'], {
      cwd: REPO,
      encoding: 'utf8',
    }).trim() !== '';
  const h = await startHub(dir, 'ko', 'extract');
  try {
    const p = await probe('i18n-exp-extract');
    try {
      const instr = p.client.getInstructions() ?? '';
      const tools: any[] = [];
      let cursor: string | undefined;
      do {
        const page = await p.client.listTools(cursor ? { cursor } : undefined);
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor);
      writeFileSync(
        join(dir, 'tools-list.raw.json'),
        JSON.stringify({ instructions: instr, tools }, null, 2),
      );

      const slots = instructionSlots(instr);
      if (!slots) throw new Error('안내문에서 REST 바탕 주소를 못 읽었다(GET …/agents/)');
      const template = instr
        .replace(`curl -fsS ${slots.cacert}${slots.rest}`, `curl -fsS {cacert}${slots.rest}`)
        .replaceAll(slots.rest, '{rest}');
      if (!template.includes('{cacert}'))
        throw new Error('안내문에서 대기 스크립트 curl 줄을 못 찾았다');
      if (fillInstructions(template, slots) !== instr)
        throw new Error('안내문 틀을 채운 것이 원문과 다르다');

      const out: Strings = {
        _meta: {
          source:
            'isolated hub initialize.instructions + tools/list (test/i18n-exp/extract.ts) — do not edit by hand',
          commit: dirty ? `${commit}+dirty-src` : commit,
          extracted: new Date().toISOString().slice(0, 10),
        },
        instructions: template,
        tools: {},
      };
      let argCount = 0;
      for (const t of tools) {
        const args: Record<string, string> = {};
        walkDescriptions(t.inputSchema, (path, node) => {
          args[path] = node.description as string;
          argCount++;
        });
        out.tools[t.name] = { title: t.title ?? null, description: t.description ?? null, args };
      }
      writeFileSync(KO_JSON, JSON.stringify(out, null, 2) + '\n');
      const chars = (s: string | null) => (s ? [...s].length : 0);
      const descChars = Object.values(out.tools).reduce((a, t) => a + chars(t.description), 0);
      const argChars = Object.values(out.tools).reduce(
        (a, t) => a + Object.values(t.args).reduce((b, s) => b + chars(s), 0),
        0,
      );
      console.log(
        `tools=${tools.length} args=${argCount} instructions=${chars(instr)}자 descriptions=${descChars}자 arg_descriptions=${argChars}자 → ${KO_JSON}`,
      );
    } finally {
      await p.close();
    }
  } finally {
    await h.hub.stop();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
