// F2 리뷰(docs/DESIGN-auth-2a.md 9 절) — 머신(주소)별로 언제 MCP 를 쓰나: 시간대 · 날마다 첫 · 마지막 · 밤(00 ~ 07시) · 가장 긴 연속 사용
// 허브 로그만 읽는다(쓰기 0 · 라이브 로그에 대고 돌려도 된다) · 127.0.0.1(허브 PC 운영 스크립트)은 뺀다 · 시각 = 허브 현지(KST +09)
//   node test/auth-client/hours-from-logs.cjs [시작 날짜=2026-10-27]      # LOG_DIR 없으면 저장소 logs/
const fs = require('fs');
const path = require('path');
const dir = process.env.LOG_DIR || path.join(__dirname, '../../logs');
const since = process.argv[2] || '2026-10-27';
const files = fs.readdirSync(dir).filter((f) => /^mcp-hub-out.*\.log$/.test(f)).map((f) => path.join(dir, f));
const byIp = new Map(); // ip → [ms...]
for (const f of files) {
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (line.slice(0, 10) < since || !/^\d{4}-\d\d-\d\d /.test(line)) continue;
    const m = line.match(/Session initialized: \S+ \(ip=([^,]+), client=(.*?), ua=/);
    if (!m || m[1] === '127.0.0.1') continue;
    const t = Date.parse(line.slice(0, 19).replace(' ', 'T') + '+09:00');
    if (!byIp.has(m[1])) byIp.set(m[1], []);
    byIp.get(m[1]).push(t);
  }
}
// ⛔ 빈 결과는 던진다 — 자리 · 형식이 바뀌어 0 을 세면 "아무도 안 쓴다"로 읽힌다
if (byIp.size === 0) throw new Error(`${dir} 에서 ${since} 이후 Session initialized 줄 0 — LOG_DIR · 날짜 · 로그 형식을 보라`);
const kst = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
for (const [ip, ts] of byIp) {
  ts.sort((a, b) => a - b);
  const hours = Array(24).fill(0);
  const days = new Map();
  for (const t of ts) {
    const d = kst(t);
    hours[+d.slice(11, 13)]++;
    const day = d.slice(0, 10);
    if (!days.has(day)) days.set(day, [d, d]);
    days.get(day)[1] = d;
  }
  // 연속 사용 = 세션 시작 사이 빈틈이 2시간 이하인 구간
  let best = [ts[0], ts[0]];
  let cur = [ts[0], ts[0]];
  for (const t of ts.slice(1)) {
    if (t - cur[1] <= 2 * 3600e3) cur[1] = t;
    else cur = [t, t];
    if (cur[1] - cur[0] > best[1] - best[0]) best = [...cur];
  }
  const night = hours.slice(0, 7).reduce((a, b) => a + b, 0);
  console.log(`\n${ip} 세션 ${ts.length} · 밤(00~07시) ${night} · 가장 긴 연속(빈틈 2시간 이하) ${((best[1] - best[0]) / 3600e3).toFixed(1)}시간 ${kst(best[0])} ~ ${kst(best[1])}`);
  console.log('  시간대(0~23시):', hours.map((n, h) => (n ? `${h}=${n}` : '')).filter(Boolean).join(' '));
  for (const [day, [a, b]] of days) console.log(`  ${day} ${a.slice(11)} ~ ${b.slice(11)}`);
}
