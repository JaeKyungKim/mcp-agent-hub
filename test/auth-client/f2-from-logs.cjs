// F2 리뷰 9-1 절(docs/DESIGN-auth-2a.md) — 허브 로그로 로그인 유지 규칙마다 머신(주소)별 다시 로그인 횟수 · 때를 센다
// 쓰기 0 · 허브 무변화 · 라이브 로그에 대고 돌려도 된다.
//   node test/auth-client/f2-from-logs.cjs [시작 날짜=2026-10-14]      # LOG_DIR 없으면 저장소 logs/
// 활동 = OAuth 를 쓸 클라이언트(Claude Code · mcp-remote)의 세션 시작 + 요청이 있던 세션의 끝 — 주소별 툴 호출 시각은 로그에 없어
//   실제 활동보다 성기다(→ 유휴 규칙의 다시 로그인은 이 수보다 적거나 같다). 127.0.0.1(운영 스크립트)은 뺀다.
// 규칙: A 로그인부터 24시간 · B/D 매일 04:00 마감(04:00 을 넘긴 뒤 첫 사용마다) · E′ 마지막 사용 + 24시간 · 로그인 + 13일 뒤 첫 04:00.
// "일하던 중 멈춤" = 끝나는 시각 앞 60분 안에 활동이 있었다.
const fs = require('fs');
const path = require('path');
const dir = process.env.LOG_DIR || path.join(__dirname, '../../logs');
const since = process.argv[2] || '2026-10-14';
if (!/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error(`시작 날짜는 YYYY-MM-DD: ${since}`);
const files = fs.readdirSync(dir).filter((f) => /^mcp-hub-out.*\.log$/.test(f)).map((f) => path.join(dir, f));
const H = 3600e3;
const D = 24 * H;
const ts = (line) => Date.parse(line.slice(0, 19).replace(' ', 'T') + '+09:00');
const kst = (ms) => new Date(ms + 9 * H).toISOString().slice(5, 16).replace('T', ' ');
const sid2ip = new Map();
const act = new Map(); // ip → [ms]
const push = (ip, t) => (act.get(ip) ?? act.set(ip, []).get(ip)).push(t);
for (const f of files) {
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (line.slice(0, 10) < since || !/^\d{4}-\d\d-\d\d /.test(line)) continue;
    let m = line.match(/Session initialized: (\S+) \(ip=([^,]+), client=(.*?), ua=/);
    if (m) {
      if (!/^claude-code|via mcp-remote/.test(m[3]) || m[2] === '127.0.0.1') continue;
      sid2ip.set(m[1], m[2]);
      push(m[2], ts(line));
      continue;
    }
    m = line.match(/Session ended: (\S+) \(reason=\w+, duration=[^,]+, requests=(\d+)/);
    if (m && +m[2] > 0 && sid2ip.has(m[1])) push(sid2ip.get(m[1]), ts(line));
  }
}
// ⛔ 빈 결과는 던진다 — 자리 · 형식이 바뀌어 0 을 세면 "다시 로그인 0"으로 읽힌다
if (act.size === 0) throw new Error(`${dir} 에서 ${since} 이후 Claude Code · mcp-remote 세션 0 — LOG_DIR · 날짜 · 로그 형식을 보라`);

/** t 뒤 처음 오는 04:00(KST) */
const next4 = (t) => {
  const d = new Date(t + 9 * H);
  d.setUTCHours(4, 0, 0, 0);
  const x = d.getTime() - 9 * H;
  return x <= t ? x + D : x;
};
const rules = {
  A: (s) => ({ at: s + D, why: '로그인부터 24h' }),
  'E′': (s, l) => {
    const abs = next4(s + 13 * D);
    return l + D < abs ? { at: l + D, why: '유휴 24h' } : { at: abs, why: '14일째 04:00' };
  },
};
function sim(arr, rule) {
  const out = [];
  let start = arr[0];
  let exp = rule(start, start);
  for (const t of arr.slice(1)) {
    if (t >= exp.at) {
      out.push({ stop: exp.at, relogin: t, why: exp.why, mid: arr.some((x) => x <= exp.at && x > exp.at - H), life: exp.at - start });
      start = t;
    }
    exp = rule(start, t);
  }
  return out;
}
const tot = { A: 0, 'A 일하던 중': 0, 'B/D': 0, 'E′': 0, 'E′ 일하던 중': 0, 'E′ 14일': 0 };
for (const [ip, arr] of [...act].sort()) {
  arr.sort((a, b) => a - b);
  const a = sim(arr, rules.A);
  const e = sim(arr, rules['E′']);
  const days = new Set(arr.map((t) => new Date(t + 5 * H).toISOString().slice(0, 10))); // 04:00(KST) 에 날이 바뀐다
  const longest = Math.max(...e.map((x) => x.life), arr[arr.length - 1] - (e.length ? e[e.length - 1].relogin : arr[0]));
  tot.A += a.length;
  tot['A 일하던 중'] += a.filter((x) => x.mid).length;
  tot['B/D'] += days.size - 1;
  tot['E′'] += e.length;
  tot['E′ 일하던 중'] += e.filter((x) => x.mid).length;
  tot['E′ 14일'] += e.filter((x) => x.why !== '유휴 24h').length;
  console.log(`\n== ${ip} 활동 ${arr.length} · ${kst(arr[0])} ~ ${kst(arr[arr.length - 1])}`);
  console.log(`  A 다시 로그인 ${a.length}(일하던 중 ${a.filter((x) => x.mid).length}) · B/D 다시 승인 ${days.size - 1} · E′ 다시 로그인 ${e.length} · E′ 가장 오래 산 로그인 ${(longest / D).toFixed(1)}일`);
  for (const x of e) console.log(`  E′ 끝 ${kst(x.stop)}(${x.why}${x.mid ? ' · 일하던 중' : ''}) → 다시 로그인 ${kst(x.relogin)}`);
}
console.log('\n합계', tot);
