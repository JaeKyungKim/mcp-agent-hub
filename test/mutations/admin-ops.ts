// 관리 탭 C 운영 카드(11-18 · 기획 #2411 1단계 · src/admin/ops.ts · docs/claude/admin.md) — 시험 test/admin-page.test.ts ①.
// 지키는 것: /health 와 같은 값 · 인증서 파일 자리 안 옮김 · .env 키만(빈 값 = 없음) · 빨강 규칙 = 배포가 멈추는 키 · .env 없음 = 빨강 ·
//   프로세스 HUB_TOKEN = principal 판정 · node_modules ↔ lock(optional · integrity · 설치에만 · 설치 없음) · 기동 차례 · 표 없음만 skipped · 판정 문턱.
//   11-28 설치 꾸러미 갈래(AO17 ~ AO33 · 시험 ①') — 꾸러미 .env 규칙(진짜 꾸러미 ecosystem 과 대조) · 자리 규칙 · 꾸러미 파일 ↔ 도장(sha256 · 다시 쓰기 ·
//   이름 = 도장의 것만) · 이 PC · dirty · 갈래 스위치(OPS_MODE = IN_PACKAGE — 묶은 판에서만 참이라 test/package-build.test.ts ③ 이 본다).
// 돌리기 = npm run mutate -- admin-ops
import type { MutationBundle } from './types';

const OPS = 'src/admin/ops.ts';
const ROUTE = 'src/api/routes/admin.ts';

export default {
  about: '관리 탭 운영 카드 — /health 와 같은 값 · .env 키 규칙 · node_modules ↔ lock · 기동 · 판정',
  tests: ['test/admin-page.test.ts'],
  mutations: [
    {
      id: 'AO1',
      name: '빈 값(HUB_TOKEN=)도 "있음"으로 센다',
      edits: [{ file: OPS, from: "out.set(m[1], m[2].replace(/^[\"']|[\"']$/g, '').trim() !== '');", to: 'out.set(m[1], true);' }],
      expect: [/빈 값 = 없음/],
    },
    {
      id: 'AO2',
      name: 'HUB_TOKEN 을 "있어야" 로 뒤집는다',
      edits: [{ file: OPS, from: "{ key: 'HUB_TOKEN', want: 'absent', miss: 'bad' },", to: "{ key: 'HUB_TOKEN', want: 'present', miss: 'bad' }," }],
      expect: [/빈 값 = 없음/],
    },
    {
      id: 'AO3',
      name: 'DB_PATH 없음을 노랑으로(배포는 멈추는데)',
      edits: [{ file: OPS, from: "{ key: 'DB_PATH', want: 'present', miss: 'bad' },", to: "{ key: 'DB_PATH', want: 'present', miss: 'warn' }," }],
      expect: [/빨강 규칙 = 배포가 멈추는 줄/],
    },
    {
      id: 'AO4',
      name: '.env 가 없어도 빨강이 아니다',
      edits: [{ file: OPS, from: "const tones: Tone[] = [keys === null ? 'bad' : 'ok', ", to: "const tones: Tone[] = ['ok', " }],
      expect: [/\.env 가 없으면 빨강/],
    },
    // 옛 AO5 · AO6(프로세스 env 의 HUB_TOKEN 을 판정에 넣나)은 11-23 사람 로그인 3단계 ② B 에서 그 칸을 걷어 지켜야 할 것이 없어졌다
    {
      id: 'AO7',
      name: '다른 OS 용 optional 꾸러미가 없는 것도 빠짐으로 센다',
      edits: [{ file: OPS, from: '        if (!v.optional) {\n          missing++;', to: '        if (true) {\n          missing++;' }],
      expect: [/node_modules ↔ package-lock/],
    },
    {
      id: 'AO8',
      name: '같은 판이면 integrity 가 달라도 같다고 본다',
      edits: [{ file: OPS, from: ' || (h.integrity && v.integrity && h.integrity !== v.integrity)', to: '' }],
      expect: [/node_modules ↔ package-lock/],
    },
    {
      id: 'AO9',
      name: '설치에만 있는 꾸러미를 못 본다',
      edits: [{ file: OPS, from: ": extra.length > 0 ? 'drift' : 'match';", to: ": 'match';" }],
      expect: [/node_modules ↔ package-lock/],
    },
    {
      id: 'AO10',
      name: '설치가 없어도 빨강이 아니다',
      edits: [{ file: OPS, from: "return { ...base, state: 'no_install', tone: 'bad' };", to: "return { ...base, state: 'no_install', tone: 'ok' };" }],
      expect: [/node_modules ↔ package-lock/],
    },
    {
      id: 'AO11',
      name: '실행 폴더 dirty 를 정상으로',
      edits: [{ file: OPS, from: "  if (dirty) return 'bad';", to: "  if (dirty) return 'ok';" }],
      expect: [/판정 — 실행 폴더 dirty/],
    },
    {
      id: 'AO12',
      name: '인증서 문턱 날 당일을 정상으로(기동 경고와 어긋남)',
      edits: [{ file: OPS, from: "return daysLeft <= TLS_EXPIRY_WARN_DAYS ? 'warn' : 'ok';", to: "return daysLeft < TLS_EXPIRY_WARN_DAYS ? 'warn' : 'ok';" }],
      expect: [/판정 — 실행 폴더 dirty/],
    },
    {
      id: 'AO13',
      name: '최근 기동을 옛것부터 싣는다',
      edits: [{ file: OPS, from: 'const recent = rows.slice(-RECENT_BOOTS).reverse().map(bootView);', to: 'const recent = rows.slice(0, RECENT_BOOTS).map(bootView);' }],
      expect: [/기동 — 새것부터/],
    },
    {
      id: 'AO14',
      name: '모든 오류를 표 없음으로 삼킨다',
      edits: [{ file: OPS, from: '    if (/no such table/i.test(String((err as Error)?.message))) skipped = true;\n    else throw err;', to: '    skipped = true;' }],
      expect: [/기동 — 새것부터/],
    },
    {
      id: 'AO15',
      name: '인증서 파일 자리(/health 의 tls_expiry.file)를 옮긴다',
      edits: [{ file: OPS, from: '{ what: h.tls_expiry.what, at: h.tls_expiry.at, daysLeft: h.tls_expiry.days_left }', to: '{ ...h.tls_expiry, daysLeft: h.tls_expiry.days_left }' }],
      expect: [/\/health 와 같은 값/],
    },
    {
      id: 'AO16',
      name: '운영 카드가 /health 와 다른 값(같은 함수를 안 부른다)',
      edits: [{ file: ROUTE, from: 'opsView({ health: restHealthBody(portApi) })', to: 'opsView({ health: { ...restHealthBody(portApi), commit: null } })' }],
      expect: [/\/health 와 같은 값/],
    },
    // ─── 설치 꾸러미 갈래(11-28) ───
    {
      id: 'AO17',
      name: '꾸러미 HUB_DATA_DIR 없음을 노랑으로(꾸러미 ecosystem 은 던지는데)',
      edits: [{ file: OPS, from: "{ key: 'HUB_DATA_DIR', want: 'present', miss: 'bad' },", to: "{ key: 'HUB_DATA_DIR', want: 'present', miss: 'warn' }," }],
      expect: [/꾸러미 \.env 규칙/],
    },
    {
      id: 'AO18',
      name: '꾸러미 PORT_UI 없음을 빨강으로(기본 포트로 뜨는데)',
      edits: [{ file: OPS, from: "{ key: 'PORT_UI', want: 'present', miss: 'warn' },", to: "{ key: 'PORT_UI', want: 'present', miss: 'bad' }," }],
      expect: [/꾸러미 \.env 규칙/],
    },
    {
      id: 'AO19',
      name: '꾸러미 규칙에서 HUB_TOKEN(없어야)을 뺀다',
      edits: [{ file: OPS, from: "  { key: 'HUB_TOKEN', want: 'absent', miss: 'warn' },\n", to: '' }],
      expect: [/꾸러미 \.env 규칙/],
    },
    {
      id: 'AO20',
      name: '설치기가 쓴 .env 를 꾸러미에만 있는 파일로 센다',
      edits: [{ file: OPS, from: "new Set(['stamp.json', '.env'])", to: "new Set(['stamp.json'])" }],
      expect: [/꾸러미 갈래 — 꾸러미 규칙/],
    },
    {
      id: 'AO21',
      name: 'sha256 을 한 번 재면 파일이 바뀌어도 다시 안 잰다',
      edits: [{ file: OPS, from: 'if (hit && hit.mark === mark) return hit.hash;', to: 'if (hit) return hit.hash;' }],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO22',
      name: '파일이 있기만 하면 도장과 같다고 본다(sha256 을 견주지 않는다)',
      edits: [{ file: OPS, from: '} else if (sha256Of(path.join(dir, f), cache) !== want) {', to: '} else if (dir === "") {' }],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO23',
      name: '꾸러미에만 있는 파일의 이름을 응답에 싣는다',
      edits: [{ file: OPS, from: 'if (!(f in stamp.files) && !PACKAGE_OWN_FILES.has(f)) extra++;', to: 'if (!(f in stamp.files) && !PACKAGE_OWN_FILES.has(f)) {\n      extra++;\n      bad.push(f);\n    }' }],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO24',
      name: '빠진 파일을 세지 않는다',
      edits: [{ file: OPS, from: '      if (!here.has(f)) {\n        missing++;\n', to: '      if (!here.has(f)) {\n' }],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO25',
      name: '꾸러미 파일 이름에 node_modules/ 를 남긴다',
      edits: [{ file: OPS, from: ".map((k) => k.replace(/^.*node_modules\\//, '')),", to: '.map((k) => k),' }],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO26',
      name: '꾸러미에만 있는 파일을 정상으로',
      edits: [
        {
          file: OPS,
          from: "      sample: bad.slice(0, SAMPLE_MAX).map((k) => k.replace(/^.*node_modules\\//, '')),\n      tone: state === 'mismatch' ? 'bad' : state === 'drift' ? 'warn' : 'ok',",
          to: "      sample: bad.slice(0, SAMPLE_MAX).map((k) => k.replace(/^.*node_modules\\//, '')),\n      tone: state === 'mismatch' ? 'bad' : 'ok',",
        },
      ],
      expect: [/꾸러미 파일 ↔ 도장/],
    },
    {
      id: 'AO27',
      name: '자리 규칙(start.cjs settingsProblem)을 보지 않는다',
      edits: [{ file: OPS, from: ": kit.settingsProblem(vals, runDir) === null ? 'ok' : 'bad';", to: ": 'ok';" }],
      expect: [/꾸러미 판정 — 자리 규칙/],
    },
    {
      id: 'AO28',
      name: '자리 규칙이 어긋나도 .env 칸의 판정에 안 들어간다',
      edits: [{ file: OPS, from: ", ...rows.map((r) => r.tone), places ?? 'ok'];", to: ', ...rows.map((r) => r.tone)];' }],
      expect: [/꾸러미 판정 — 자리 규칙/],
    },
    {
      id: 'AO29',
      name: '이 PC 와 안 맞는 꾸러미를 빨강으로 안 본다',
      edits: [{ file: OPS, from: "  if (p.machine === false) return 'bad';\n", to: '' }],
      expect: [/이 PC 와 안 맞음/],
    },
    {
      id: 'AO30',
      name: '개발 확인용(dirty) 꾸러미를 빨강으로(실행 폴더 규칙)',
      edits: [{ file: OPS, from: "return dirty ? 'warn' : 'ok';", to: "return dirty ? 'bad' : 'ok';" }],
      expect: [/dirty = 노랑/],
    },
    {
      id: 'AO31',
      name: '꾸러미 갈래를 타지 않는다(mode 를 보지 않는다)',
      edits: [{ file: OPS, from: "const p = mode === 'package' ? packageParts(runDir) : null;", to: 'const p = mode === OPS_MODE ? null : null;' }],
      expect: [/꾸러미 갈래 — 꾸러미 규칙/],
    },
    {
      id: 'AO32',
      name: '꾸러미의 start.cjs 를 못 싣는다(검사를 못 부른다)',
      edits: [{ file: OPS, from: "    return typeof k.readStamp === 'function' &&", to: "    return typeof k.readStamp === 'number' &&" }],
      expect: [/꾸러미 갈래 — 꾸러미 규칙/],
    },
    {
      id: 'AO33',
      name: '묶은 꾸러미 판도 실행 폴더 갈래로(IN_PACKAGE 를 보지 않는다)',
      edits: [{ file: OPS, from: "export const OPS_MODE: OpsMode = IN_PACKAGE ? 'package' : 'run';", to: "export const OPS_MODE: OpsMode = IN_PACKAGE ? 'run' : 'run';" }],
      tests: ['test/package-build.test.ts'],
      expect: [/③/],
    },
  ],
} satisfies MutationBundle;
