// 설치 꾸러미의 압축 한 파일(Linux · macOS) — .tar.gz 쓰기 · 읽기(Node 기본 모듈만 · 새 의존성 없음 · 공개 계획 #3452 2단계 · scripts/build-package.ts 가 쓴다).
// 왜 tar.gz: Linux · macOS 의 기본 tar 가 그대로 푼다 · 실행 비트를 싣는다(zip.ts 는 바깥 속성 0 — 실행 비트가 없다). Windows 꾸러미는 zip 그대로.
// 꼴: POSIX ustar — 이름이 ustar 칸(이름 100 · 앞자리 155 바이트)에 안 들어가면 그 항목 앞에 pax 머리('x')의 path 한 줄 ·
//   폴더 항목(0755)을 그 안 파일보다 먼저 · 차례 = 이름순 · 파일 = 0644 또는 0755(준 값) · 소유자 0/0 · 소유자 이름 칸 비움 ·
//   시각 = 준 값 하나(커밋 시각) · 끝 = 빈 블록 둘 · gzip(level 9 · 머리의 시각 0 · OS 칸 = 3 Unix 로 고정 — zlib 은 만드는 OS 를 적는다) →
//   **같은 입력이면 같은 바이트**(만드는 OS 가 달라도 · 항목 차례가 달라도). 심링크 · 하드 링크 · 장치 파일은 쓰지 않는다(꾸러미에 없다 — 위생 게이트가 본다).
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;
const DIR_MODE = 0o755;

export interface TarEntry {
  /** 압축 안 이름(슬래시 · 폴더는 쓰지 않는다 — 파일의 부모 폴더 항목은 이 파일이 만든다) */
  name: string;
  /** 디스크의 파일 */
  file: string;
  /** 0o644(기본) · 0o755(실행) */
  mode?: number;
}

export interface TarRead {
  /** 이름 → 내용 · 모드(권한 비트만) */
  files: Map<string, { data: Buffer; mode: number }>;
  /** 폴더 이름(끝 / 없이) */
  dirs: string[];
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function badName(name: string): boolean {
  return !name || name.startsWith('/') || name.endsWith('/') || name.includes('\\') || name.includes('\0') || name.split('/').some((p) => p === '' || p === '.' || p === '..');
}

/** 숫자 칸 — 8진수 · 앞을 0 으로 채우고 끝 NUL(칸 너비 = width) */
function octal(n: number, width: number): string {
  const s = Math.trunc(n).toString(8);
  if (s.length > width - 1) throw new Error(`tar 숫자 칸(${width})에 안 들어간다: ${n}`);
  return `${s.padStart(width - 1, '0')}\0`;
}

/** ustar 이름 칸 둘로 — 이름(≤100 바이트) · 앞자리(≤155 바이트 · / 로 자른다) · 안 되면 null(pax) */
function splitName(name: string): { name: string; prefix: string } | null {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: '' };
  for (let i = name.indexOf('/'); i > 0; i = name.indexOf('/', i + 1)) {
    const prefix = name.slice(0, i);
    const rest = name.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100 && rest !== '') return { name: rest, prefix };
  }
  return null;
}

function header(o: { name: string; prefix: string; mode: number; size: number; mtime: number; type: string }): Buffer {
  const h = Buffer.alloc(BLOCK);
  h.write(o.name, 0, 100, 'utf8');
  h.write(octal(o.mode, 8), 100, 'ascii');
  h.write(octal(0, 8), 108, 'ascii');
  h.write(octal(0, 8), 116, 'ascii');
  h.write(octal(o.size, 12), 124, 'ascii');
  h.write(octal(o.mtime, 12), 136, 'ascii');
  h.write('        ', 148, 'ascii'); // 검사합 자리 = 빈칸 여덟으로 센다
  h.write(o.type, 156, 'ascii');
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  h.write(o.prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

/** pax 'x' 머리의 한 줄 — "<길이> path=<이름>\n"(길이는 그 줄 전체 바이트 · 자기 자리수 포함) */
function paxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len = String(len).length + Buffer.byteLength(body);
  return Buffer.from(`${len}${body}`, 'utf8');
}

const pad = (n: number) => Buffer.alloc((BLOCK - (n % BLOCK)) % BLOCK);

/** 한 항목(폴더 · 파일)의 머리(+ 필요하면 pax 머리) */
function entryHead(name: string, mode: number, size: number, mtime: number, type: '0' | '5'): Buffer[] {
  const full = type === '5' ? `${name}/` : name;
  const split = splitName(full);
  if (split) return [header({ ...split, mode, size, mtime, type })];
  const rec = paxRecord('path', full);
  // pax 머리 이름 = 고정(같은 바이트) · 진짜 항목의 이름 칸 = 이름의 끝 100 바이트 안쪽(pax 를 모르는 tar 가 보는 것)
  const tail = full.slice(-Math.min(full.length, 99));
  return [header({ name: 'PaxHeader', prefix: '', mode: 0o644, size: rec.length, mtime, type: 'x' }), rec, pad(rec.length), header({ name: tail, prefix: '', mode, size, mtime, type })];
}

/** entries 를 tar.gz 로 쓴다 — 돌려주는 것 = 쓴 바이트 수(압축 뒤) */
export function writeTarGz(tgzPath: string, entries: TarEntry[], mtime: Date): number {
  const t = Math.floor(mtime.getTime() / 1000);
  const files = [...entries].sort((a, b) => byName(a.name, b.name));
  const seen = new Set<string>();
  const dirs = new Set<string>();
  for (const e of files) {
    if (badName(e.name)) throw new Error(`tar 안 이름이 이상하다: ${e.name}`);
    if (seen.has(e.name)) throw new Error(`tar 안 이름이 겹친다: ${e.name}`);
    seen.add(e.name);
    const parts = e.name.split('/');
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
  }
  for (const d of dirs) if (seen.has(d)) throw new Error(`tar 안 이름이 폴더이자 파일이다: ${d}`);
  // 차례 = 폴더 · 파일을 섞어 이름순(폴더 "a" 는 "a/…" 보다 먼저 — "a" < "a/")
  const items: { name: string; dir: boolean; e?: TarEntry }[] = [...[...dirs].map((name) => ({ name, dir: true })), ...files.map((e) => ({ name: e.name, dir: false, e }))];
  items.sort((a, b) => byName(a.dir ? `${a.name}/` : a.name, b.dir ? `${b.name}/` : b.name));
  const out: Buffer[] = [];
  for (const it of items) {
    if (it.dir) {
      out.push(...entryHead(it.name, DIR_MODE, 0, t, '5'));
      continue;
    }
    const e = it.e as TarEntry;
    const mode = e.mode ?? 0o644;
    if (mode !== 0o644 && mode !== 0o755) throw new Error(`tar 모드는 0644 · 0755 만: ${e.name} ${mode.toString(8)}`);
    const data = readFileSync(e.file);
    out.push(...entryHead(e.name, mode, data.length, t, '0'), data, pad(data.length));
  }
  out.push(Buffer.alloc(BLOCK * 2));
  const gz = gzipSync(Buffer.concat(out), { level: 9 });
  gz[9] = 3; // OS 칸 = Unix(만드는 OS 와 상관없이 같은 바이트)
  writeFileSync(tgzPath, gz);
  return gz.length;
}

const field = (h: Buffer, at: number, len: number) => {
  const raw = h.subarray(at, at + len);
  const z = raw.indexOf(0);
  return (z < 0 ? raw : raw.subarray(0, z)).toString('utf8');
};
const num = (h: Buffer, at: number, len: number) => {
  const s = field(h, at, len).trim();
  if (!/^[0-7]*$/.test(s)) throw new Error(`tar 숫자 칸이 깨졌다: ${JSON.stringify(s)}`);
  return s ? parseInt(s, 8) : 0;
};

/** tar.gz 를 읽는다(이 파일이 쓴 꼴 + 흔한 ustar · pax path) — 검사합 · 크기가 틀리면 던진다 */
export function readTarGz(tgzPath: string): TarRead {
  const buf = gunzipSync(readFileSync(tgzPath));
  const files = new Map<string, { data: Buffer; mode: number }>();
  const dirs: string[] = [];
  let p = 0;
  let paxPath: string | null = null;
  for (;;) {
    if (p + BLOCK > buf.length) throw new Error('tar 끝 블록이 없다');
    const h = buf.subarray(p, p + BLOCK);
    if (h.every((b) => b === 0)) break;
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (sum !== num(h, 148, 8)) throw new Error(`tar 머리 검사합이 다르다(${p} 바이트 자리)`);
    const type = String.fromCharCode(h[156] || 0x30);
    const size = num(h, 124, 12);
    const mode = num(h, 100, 8) & 0o7777;
    const prefix = field(h, 345, 155);
    const base = field(h, 0, 100);
    const start = p + BLOCK;
    if (start + size > buf.length) throw new Error(`tar 항목이 잘렸다: ${base}`);
    const body = buf.subarray(start, start + size);
    p = start + size + ((BLOCK - (size % BLOCK)) % BLOCK);
    if (type === 'x') {
      for (const line of body.toString('utf8').split('\n')) {
        const m = /^\d+ path=(.*)$/.exec(line);
        if (m) paxPath = m[1];
      }
      continue;
    }
    const name = paxPath ?? (prefix ? `${prefix}/${base}` : base);
    paxPath = null;
    if (type === '5') dirs.push(name.replace(/\/$/, ''));
    else if (type === '0') {
      if (files.has(name)) throw new Error(`tar 안 이름이 겹친다: ${name}`);
      files.set(name, { data: Buffer.from(body), mode });
    } else throw new Error(`${name} — 모르는 항목 종류 ${JSON.stringify(type)}`);
  }
  return { files, dirs };
}
