// 2a-0 조사 — 허브 로그만 읽어 머신별 MCP 클라이언트 · 스크립트가 부르는 툴 · 셸 REST 쓰기를 센다 (docs/DESIGN-auth-2a.md 1 절)
// 쓰기 0 · 허브 무변화 · 라이브 로그에 대고 돌려도 된다.
//   node test/auth-client/clients-from-logs.cjs [시작 날짜=2026-10-27]      # LOG_DIR 없으면 저장소 logs/
// 읽는 줄 = Session initialized(client · ua) · Session bound · Session ended · [MCP] Calls(5m) · [HTTP] Clients(5m) — 형식은 docs/claude/commands.md.
// 스크립트 툴 = 5분 창 안의 새 MCP 세션이 모두 같은 스크립트일 때만 그 창의 Calls(5m) 를 그 스크립트에 센다(섞인 창은 버린다 — 어림이 아니라 하한).
const fs = require('fs');
const path = require('path');
const dir = process.env.LOG_DIR || path.join(__dirname, '../../logs');
const since = process.argv[2] || '2026-10-27';
if (!/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error(`시작 날짜는 YYYY-MM-DD: ${since}`);
const files = fs.readdirSync(dir).filter((f) => /^mcp-hub-out.*\.log$/.test(f)).map((f) => path.join(dir, f));
const sessions = new Map(); // sid → { ip, client, ua, day, agents, ended }
const shell = new Map(); // ip → Map(경로 → n)
const ev = []; // 창 대조용 { t, kind, who | tools }
const SHELL = /^(POST|PUT|DELETE) \/(machines|images)/;
const ts = (line) => Date.parse(line.slice(0, 19).replace(' ', 'T') + '+09:00');
const isPy = (ua, client) => /python|urllib/i.test(ua) || /python/i.test(client);
for (const f of files) {
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const day = line.slice(0, 10);
    if (day < since || !/^\d{4}-\d\d-\d\d /.test(line)) continue;
    let m = line.match(/Session initialized: (\S+) \(ip=([^,]+), client=(.*?), ua=(.*)\)$/);
    if (m) {
      const [, sid, ip, client, ua] = m;
      sessions.set(sid, { ip, client, ua, day, agents: new Set(), ended: [] });
      const name = client.replace(/ [^ ]+$/, '');
      ev.push({ t: ts(line), kind: 'init', who: isPy(ua, client) ? `${ip} py:${name}` : /^claude-code/.test(client) ? 'claude-code' : `${ip} ${name}` });
      continue;
    }
    m = line.match(/Session bound: (\S+) -> (\S+)/);
    if (m && sessions.has(m[1])) sessions.get(m[1]).agents.add(m[2]);
    m = line.match(/Session ended: (\S+) \(reason=(\w+), duration=([^,]+), requests=(\d+)/);
    if (m && sessions.has(m[1])) sessions.get(m[1]).ended.push({ reason: m[2], dur: m[3], req: +m[4] });
    m = line.match(/\[MCP\] Calls\(5m\): total=\d+ — (.*)$/);
    if (m) ev.push({ t: ts(line), kind: 'calls', tools: m[1] });
    m = line.match(/\[HTTP\] Clients\(5m\): total=\d+ — (.*?)(?: · Origin:| · 자기신고|$)/);
    if (m) {
      for (const part of m[1].split(/, (?=\d+\.\d+\.\d+\.\d+=)/)) {
        const pm = part.match(/^([\d.:a-f]+)=\d+\((.*)\)$/);
        if (!pm) continue;
        for (const e of pm[2].split(', ')) {
          const em = e.match(/^(.*)=(\d+)$/);
          if (!em || !SHELL.test(em[1])) continue;
          if (!shell.has(pm[1])) shell.set(pm[1], new Map());
          const s = shell.get(pm[1]);
          s.set(em[1], (s.get(em[1]) || 0) + +em[2]);
        }
      }
    }
  }
}
// ⛔ 빈 결과는 던진다 — 자리 · 형식이 바뀌어 0 을 세면 "클라이언트 없음"으로 읽힌다
if (sessions.size === 0) throw new Error(`${dir} 에서 ${since} 이후 Session initialized 줄 0 — LOG_DIR · 날짜 · 로그 형식을 보라`);

const kind = (s) => {
  if (/^claude-code/.test(s.client)) return /claude-desktop/.test(s.ua) ? 'claude-code(데스크톱 Code 탭)' : 'claude-code(CLI)';
  if (/via mcp-remote/.test(s.client)) return 'mcp-remote(데스크톱 채팅)';
  if (/mcp-remote-fallback-test/.test(s.client)) return 'mcp-remote 탐침';
  if (isPy(s.ua, s.client)) return `스크립트 python(${s.client.split(' ')[0]})`;
  return `기타(${s.client.split(' ')[0]} · ${s.ua.split('/')[0]})`;
};
const byKey = new Map();
const days = new Set();
for (const s of sessions.values()) {
  days.add(s.day);
  const k = `${s.ip}\t${kind(s)}`;
  if (!byKey.has(k)) byKey.set(k, { n: 0, agents: new Set(), vers: new Set(), req: [], durMs: [], reasons: new Map(), days: new Set() });
  const b = byKey.get(k);
  b.n++;
  b.days.add(s.day);
  s.agents.forEach((a) => b.agents.add(a));
  b.vers.add(s.client.replace(/^.*? (?=[\d.]+$)/, ''));
  const real = s.ended.find((e) => e.dur !== '?') || s.ended[0];
  if (real) {
    b.req.push(real.req);
    const d = real.dur.match(/^([\d.]+)(ms|s|m|h)$/);
    if (d) b.durMs.push(+d[1] * { ms: 1, s: 1e3, m: 6e4, h: 36e5 }[d[2]]);
    b.reasons.set(real.reason, (b.reasons.get(real.reason) || 0) + 1);
  }
}
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const fmt = (ms) => (ms == null ? '-' : ms < 1e3 ? `${ms}ms` : ms < 6e4 ? `${(ms / 1e3).toFixed(1)}s` : `${(ms / 6e4).toFixed(1)}m`);
console.log(`기간 ${since} ~ · 날짜 ${[...days].sort().join(' ')} · 세션 ${sessions.size}`);
for (const [k, b] of [...byKey].sort((a, b) => b[1].n - a[1].n)) {
  const [ip, kd] = k.split('\t');
  console.log(
    [ip, kd, `세션 ${b.n}`, `날 ${b.days.size}`, `요청 중앙 ${med(b.req) ?? '-'}`, `길이 중앙 ${fmt(med(b.durMs))}`,
      `끝 ${[...b.reasons].map(([r, n]) => `${r}=${n}`).join(',')}`, `판 ${[...b.vers].slice(0, 4).join(',')}`,
      `ID ${b.agents.size}: ${[...b.agents].slice(0, 6).join(', ')}`].join(' | '),
  );
}

console.log('--- 스크립트가 부르는 툴(그 스크립트만 있던 5분 창)');
ev.sort((a, b) => a.t - b.t);
const tally = new Map();
const pure = new Map();
let windowWho = new Set();
for (const e of ev) {
  if (e.kind === 'init') {
    windowWho.add(e.who);
    continue;
  }
  if (windowWho.size === 1) {
    const who = [...windowWho][0];
    if (!tally.has(who)) tally.set(who, new Map());
    pure.set(who, (pure.get(who) || 0) + 1);
    for (const part of e.tools.split(', ')) {
      const pm = part.match(/^([a-z_]+)=(\d+)/);
      if (pm) tally.get(who).set(pm[1], (tally.get(who).get(pm[1]) || 0) + +pm[2]);
    }
  }
  windowWho = new Set();
}
for (const [who, m] of [...tally].filter(([w]) => / py:| node| curl/.test(w))) {
  console.log(who, `(창 ${pure.get(who)})`, [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}`).join(', '));
}

console.log('--- 셸 REST 쓰기(Clients(5m) 합)');
for (const [ip, m] of shell) console.log(ip, [...m].map(([p, n]) => `${p}=${n}`).join(', '));
