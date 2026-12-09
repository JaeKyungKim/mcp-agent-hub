// 실험용 preload(격리 허브에만 · NODE_OPTIONS=--import) — 다국어 2단계 앞 조건(리포트 #2374 D6 · test/i18n-exp).
// 허브 소스는 그대로 두고, 클라이언트로 나가는 JSON-RPC 응답 둘만 EXP_I18N_EN(tools.en.json)으로 바꿔 내보낸다:
//   tools/list 의 title · annotations.title · description · 인자 설명(schema-walk.mjs 경로)  /  initialize 의 instructions(틀을 그 세션 주소로 채움)
// ⛔ 툴 응답 · 오류 글(본문 JSON 의 message · note · hint)은 한국어 그대로 — 실험의 한계로 보고에 적는다.
// 바꾸는 자리 = SDK StreamableHTTPServerTransport.prototype.send — 허브(tsx · CJS)가 require 하는 같은 모듈을 createRequire 로 잡는다.
// 기록 = EXP_I18N_LOG(JSONL · 바꾼 수 · 영어 초안에 없던 툴/인자 이름만 · 글 값은 남기지 않는다).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fillInstructions, instructionSlots, walkDescriptions } from './schema-walk.mjs';

const EN = JSON.parse(fs.readFileSync(process.env.EXP_I18N_EN, 'utf8'));
const LOG = process.env.EXP_I18N_LOG;
const note = (o) => {
  if (LOG) fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, ...o }) + '\n');
};

const require = createRequire(path.join(process.cwd(), 'package.json'));
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');

function rewriteTools(tools) {
  let changed = 0;
  const missing = [];
  for (const t of tools) {
    const en = EN.tools[t.name];
    if (!en) {
      missing.push(t.name);
      continue;
    }
    if (typeof t.title === 'string' && en.title) t.title = en.title;
    if (t.annotations && typeof t.annotations.title === 'string' && en.title) t.annotations.title = en.title;
    if (typeof t.description === 'string' && en.description) {
      t.description = en.description;
      changed++;
    }
    walkDescriptions(t.inputSchema, (p, node) => {
      const v = en.args ? en.args[p] : undefined;
      if (typeof v === 'string') {
        node.description = v;
        changed++;
      } else missing.push(`${t.name}:${p}`);
    });
  }
  return { changed, missing };
}

const send = StreamableHTTPServerTransport.prototype.send;
StreamableHTTPServerTransport.prototype.send = function (message, options) {
  try {
    const r = message && message.result;
    if (r && Array.isArray(r.tools)) {
      const m = structuredClone(message);
      const { changed, missing } = rewriteTools(m.result.tools);
      note({ ev: 'tools/list', tools: m.result.tools.length, changed, missing });
      return send.call(this, m, options);
    }
    if (r && typeof r.instructions === 'string' && r.serverInfo) {
      const slots = instructionSlots(r.instructions);
      if (slots) {
        const m = structuredClone(message);
        m.result.instructions = fillInstructions(EN.instructions, slots);
        note({ ev: 'initialize', ok: true });
        return send.call(this, m, options);
      }
      note({ ev: 'initialize', ok: false });
    }
  } catch (e) {
    note({ ev: 'error', message: String(e && e.message) });
  }
  return send.call(this, message, options);
};
note({ ev: 'loaded' });
